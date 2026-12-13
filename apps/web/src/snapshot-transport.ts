import type { EntitySnapshot, FrameSnapshot } from '@arpg/game-domain';

export type SnapshotTransportMode = 'clone' | 'transfer' | 'shared';
export type CompactDecodePolicy = 'fresh' | 'share-unchanged';
export const SNAPSHOT_VERSION = 1;
const MAX_CAPACITY = 8192;
const HEADER_WORDS = 14;
const PAGE_ROWS = 16;
const ROW_VALUES = 10;
const SLOT_COUNT = 3;
const FREE = 0, WRITING = 1, PUBLISHED = 2, READING = 3;
const locomotion = ['idle', 'walk', 'sprint', 'dodge', 'knockback'] as const;
const headerBytes = HEADER_WORDS * Uint32Array.BYTES_PER_ELEMENT;
const rowBytes = ROW_VALUES * Float64Array.BYTES_PER_ELEMENT;
const emptyStatuses = Object.freeze([] as string[]);
const emptyRecord = Object.freeze({} as Record<string, number>);

type MobStatic = Pick<EntitySnapshot, 'archetypeId' | 'faction' | 'radius' | 'maxHp' | 'maxMana'
  | 'maxSecondary' | 'energyShieldMax' | 'encounterId'>;
type RosterEntry = MobStatic & { id: string };
type MobExtras = Pick<EntitySnapshot, 'action' | 'statusIds' | 'statusStacks' | 'cooldowns' | 'dodgeStartTick'>;
type SlotViews = ReturnType<typeof viewsOf>;
type Backing = ArrayBuffer | SharedArrayBuffer;
type StateLocation =
  | { kind: 'transfer'; epoch: number; capacity: number; index: number; buffer: ArrayBuffer }
  | { kind: 'shared'; epoch: number; capacity: number; index: number;
      arena?: { states: SharedArrayBuffer; buffers: SharedArrayBuffer[] } };
export type ReturnedSnapshot = Extract<StateLocation, { kind: 'transfer' }> & { sequence: number };
export type CompactState = {
  location: StateLocation;
  sequence: number;
  revision: number;
  eventThrough: number;
  binaryBytes: number;
  roster?: RosterEntry[];
  frame: Omit<FrameSnapshot, 'entities'>;
  generic: [number, Readonly<EntitySnapshot>][];
  extras: [number, MobExtras][];
};

function viewsOf(buffer: Backing, capacity: number) {
  return {
    header: new Uint32Array(buffer, 0, HEADER_WORDS),
    rows: new Float64Array(buffer, headerBytes, capacity * ROW_VALUES),
    pages: new Uint32Array(buffer, headerBytes + capacity * rowBytes),
  };
}

function capacityFor(count: number, current: number): number {
  let capacity = Math.max(128, current);
  while (capacity < count && capacity < MAX_CAPACITY) capacity *= 2;
  if (capacity < count) throw new RangeError('Compact snapshot capacity exhausted');
  return capacity;
}

function backingBytes(capacity: number): number {
  return headerBytes + capacity * rowBytes + Math.ceil(capacity / PAGE_ROWS) * 4;
}

function supportsMob(entity: Readonly<EntitySnapshot>): boolean {
  return entity.kind === 'mob' && entity.form === undefined && entity.aim === undefined
    && entity.healCharges === undefined && entity.boss === undefined && entity.summonOwnerId === undefined
    && entity.summonRemainingTicks === undefined && entity.zone === undefined && entity.projectile === undefined
    && entity.destructible === undefined && entity.cooldowns !== undefined;
}

function rosterMatches(entry: RosterEntry | undefined, entity: Readonly<EntitySnapshot>): boolean {
  return Boolean(entry && entry.id === entity.id && entry.archetypeId === entity.archetypeId
    && entry.faction === entity.faction && Object.is(entry.radius, entity.radius)
    && Object.is(entry.maxHp, entity.maxHp) && Object.is(entry.maxMana, entity.maxMana)
    && Object.is(entry.maxSecondary, entity.maxSecondary) && Object.is(entry.energyShieldMax, entity.energyShieldMax)
    && entry.encounterId === entity.encounterId);
}

function rosterEntry(entity: Readonly<EntitySnapshot>): RosterEntry {
  const { id, archetypeId, faction, radius, maxHp, maxMana, maxSecondary, energyShieldMax, encounterId } = entity;
  return { id, archetypeId, faction, radius, maxHp, maxMana, maxSecondary, energyShieldMax, encounterId };
}

function writeRow(rows: Float64Array, offset: number, entity: Readonly<EntitySnapshot>): void {
  rows[offset] = entity.pose.position.x;
  rows[offset + 1] = entity.pose.position.y;
  rows[offset + 2] = entity.pose.position.z;
  rows[offset + 3] = entity.pose.facing.x;
  rows[offset + 4] = entity.pose.facing.z;
  rows[offset + 5] = entity.hp;
  rows[offset + 6] = entity.mana;
  rows[offset + 7] = entity.secondary;
  rows[offset + 8] = entity.energyShield;
  rows[offset + 9] = locomotion.indexOf(entity.locomotion);
}

function readRow(rows: Float64Array, offset: number, entry: RosterEntry,
  extras?: MobExtras, pose?: EntitySnapshot['pose']): EntitySnapshot {
  return {
    ...entry, kind: 'mob',
    form: undefined, aim: undefined, healCharges: undefined,
    pose: pose ?? {
      position: { x: rows[offset]!, y: rows[offset + 1]!, z: rows[offset + 2]! },
      facing: { x: rows[offset + 3]!, z: rows[offset + 4]! },
    },
    hp: rows[offset + 5]!, mana: rows[offset + 6]!, secondary: rows[offset + 7]!,
    energyShield: rows[offset + 8]!, locomotion: locomotion[rows[offset + 9]!]!,
    dodgeStartTick: extras?.dodgeStartTick, action: extras?.action,
    statusIds: extras?.statusIds ?? emptyStatuses, statusStacks: extras?.statusStacks ?? emptyRecord,
    cooldowns: extras?.cooldowns ?? emptyRecord,
  };
}

function shareRow(rows: Float64Array, offset: number, entry: RosterEntry, extras: MobExtras | undefined,
  previous: Readonly<EntitySnapshot>): Readonly<EntitySnapshot> {
  const { position, facing } = previous.pose;
  const x = rows[offset]!, y = rows[offset + 1]!, z = rows[offset + 2]!;
  const facingX = rows[offset + 3]!, facingZ = rows[offset + 4]!;
  const samePosition = Object.is(position.x, x) && Object.is(position.y, y) && Object.is(position.z, z);
  const sameFacing = Object.is(facing.x, facingX) && Object.is(facing.z, facingZ);
  if (samePosition && sameFacing) {
    if (!extras && !previous.action && previous.dodgeStartTick === undefined
      && previous.statusIds === emptyStatuses && previous.statusStacks === emptyRecord && previous.cooldowns === emptyRecord
      && Object.is(previous.hp, rows[offset + 5]) && Object.is(previous.mana, rows[offset + 6])
      && Object.is(previous.secondary, rows[offset + 7]) && Object.is(previous.energyShield, rows[offset + 8])
      && previous.locomotion === locomotion[rows[offset + 9]!]) return previous;
    return readRow(rows, offset, entry, extras, previous.pose);
  }
  return readRow(rows, offset, entry, extras, {
    position: samePosition ? position : { x, y, z },
    facing: sameFacing ? facing : { x: facingX, z: facingZ },
  });
}

function nextU32(value: number, name: string): number {
  if (value >= 0xffff_ffff) throw new RangeError(`Compact snapshot ${name} exhausted`);
  return value + 1;
}

export function resolveSnapshotMode(requested: SnapshotTransportMode, isolated: boolean,
  sharedSupported: boolean): SnapshotTransportMode {
  return requested === 'shared' && (!isolated || !sharedSupported) ? 'transfer' : requested;
}

/** Every epoch has its own slots. A released old epoch cannot free a new slot. */
export class CompactSnapshotWriter {
  private capacity = 0;
  private epoch = 0;
  private sequence = 0;
  private revision = 0;
  private lastRun = '';
  private roster: RosterEntry[] = [];
  private slots: (SlotViews | undefined)[] = [];
  private buffers: (Backing | undefined)[] = [];
  private readonly leasedSequences = new Uint32Array(SLOT_COUNT);
  private states?: Int32Array<SharedArrayBuffer>;
  private previous = new Float64Array(0);
  private pageVersions = new Uint32Array(0);
  private lastAnnouncedEpoch = 0;
  private acknowledgedRevision = 0;
  private acknowledgedEpoch = 0;

  readonly mode: Exclude<SnapshotTransportMode, 'clone'>;

  constructor(mode: Exclude<SnapshotTransportMode, 'clone'>) {
    this.mode = mode;
  }

  get retainedBytes(): number {
    return this.capacity * rowBytes + this.pageVersions.byteLength + SLOT_COUNT * backingBytes(this.capacity)
      + (this.states?.byteLength ?? 0);
  }

  acknowledge(epoch: number, revision: number): void {
    if (epoch !== this.epoch || revision > this.revision) return;
    this.acknowledgedEpoch = epoch;
    this.acknowledgedRevision = Math.max(this.acknowledgedRevision, revision);
  }

  release(returned: ReturnedSnapshot): boolean {
    if (this.mode !== 'transfer' || returned.epoch !== this.epoch || returned.capacity !== this.capacity
      || returned.index < 0 || returned.index >= SLOT_COUNT || this.buffers[returned.index]
      || returned.sequence !== this.leasedSequences[returned.index]
      || returned.buffer.byteLength !== backingBytes(this.capacity)) return false;
    this.buffers[returned.index] = returned.buffer;
    this.slots[returned.index] = viewsOf(returned.buffer, this.capacity);
    return true;
  }

  write(snapshot: Readonly<FrameSnapshot>, eventThrough: number, forceTopology = false): CompactState | undefined {
    const capacity = capacityFor(snapshot.entities.length, this.capacity);
    if (this.lastRun !== snapshot.runId || capacity !== this.capacity) this.reset(snapshot.runId, capacity);
    const index = this.acquire();
    if (index < 0) return undefined;
    try {
      const { header, rows, pages } = this.slots[index]!;
      const sequence = this.sequence = nextU32(this.sequence, 'sequence');
      let topologyChanged = forceTopology || this.revision === 0;
      if (!topologyChanged) {
        let hotOrdinal = 0;
        topologyChanged = snapshot.entities.some(entity =>
          supportsMob(entity) && !rosterMatches(this.roster[hotOrdinal++], entity)) || hotOrdinal !== this.roster.length;
      }
      if (topologyChanged) {
        const roster: RosterEntry[] = [];
        for (const entity of snapshot.entities) if (supportsMob(entity)) roster.push(rosterEntry(entity));
        this.roster = roster;
        this.revision = nextU32(this.revision, 'map revision');
      }

      const generic: CompactState['generic'] = [];
      const extras: CompactState['extras'] = [];
      let hotCount = 0;
      for (let ordinal = 0; ordinal < snapshot.entities.length; ordinal++) {
        const entity = snapshot.entities[ordinal]!;
        if (this.roster[hotCount]?.id !== entity.id) {
          generic.push([ordinal, entity]);
          continue;
        }
        const offset = hotCount * ROW_VALUES;
        writeRow(rows, offset, entity);
        let changed = topologyChanged;
        for (let component = offset; component < offset + ROW_VALUES; component++) {
          if (!Object.is(this.previous[component], rows[component])) changed = true;
          this.previous[component] = rows[component]!;
        }
        if (changed) this.pageVersions[Math.floor(hotCount / PAGE_ROWS)] = sequence;
        const { action, dodgeStartTick, statusIds, statusStacks, cooldowns } = entity;
        if (action || dodgeStartTick !== undefined || statusIds.length || hasEntries(statusStacks) || hasEntries(cooldowns!)) {
          extras.push([hotCount, { action, dodgeStartTick, statusIds, statusStacks, cooldowns }]);
        }
        hotCount++;
      }
      const pageCount = Math.ceil(hotCount / PAGE_ROWS);
      for (let page = 0; page < pageCount; page++) pages[page] = this.pageVersions[page]!;
      header[0] = SNAPSHOT_VERSION;
      header[1] = this.epoch;
      header[2] = sequence;
      header[3] = snapshot.tick;
      header[4] = hotCount;
      header[5] = this.capacity;
      header[6] = this.revision;
      header[7] = snapshot.eventSequence;
      header[8] = headerBytes;
      header[9] = headerBytes + this.capacity * rowBytes;
      header[10] = pageCount;
      header[11] = snapshot.entities.length;
      header[12] = eventThrough;
      header[13] = 0;

      const { entities: _entities, ...frame } = snapshot;
      const announce = this.lastAnnouncedEpoch !== this.epoch;
      const includeRoster = this.acknowledgedEpoch !== this.epoch || this.acknowledgedRevision !== this.revision;
      const location: StateLocation = this.states
        ? { kind: 'shared', epoch: this.epoch, capacity: this.capacity, index, ...(announce && {
            arena: { states: this.states.buffer, buffers: this.buffers as SharedArrayBuffer[] },
          }) }
        : { kind: 'transfer', epoch: this.epoch, capacity: this.capacity, index, buffer: this.buffers[index] as ArrayBuffer };
      if (this.states) Atomics.store(this.states, index, PUBLISHED);
      else {
        this.leasedSequences[index] = sequence;
        this.slots[index] = undefined;
        this.buffers[index] = undefined;
      }
      this.lastAnnouncedEpoch = this.epoch;
      return { location, sequence, revision: this.revision, eventThrough,
        binaryBytes: headerBytes + hotCount * rowBytes + pageCount * 4,
        roster: includeRoster ? this.roster : undefined, frame, generic, extras };
    } catch (error) {
      if (this.states) Atomics.store(this.states, index, FREE);
      throw error;
    }
  }

  private acquire(): number {
    if (!this.states) return this.slots.findIndex(Boolean);
    for (let index = 0; index < SLOT_COUNT; index++) {
      if (Atomics.compareExchange(this.states, index, FREE, WRITING) === FREE) return index;
    }
    return -1;
  }

  private reset(run: string, capacity: number): void {
    this.lastRun = run;
    this.capacity = capacity;
    this.epoch = nextU32(this.epoch, 'epoch');
    this.revision = this.acknowledgedEpoch = this.acknowledgedRevision = 0;
    this.sequence = 0;
    this.roster = [];
    this.previous = new Float64Array(capacity * ROW_VALUES);
    this.pageVersions = new Uint32Array(Math.ceil(capacity / PAGE_ROWS));
    const shared = this.mode === 'shared';
    this.states = shared ? new Int32Array(new SharedArrayBuffer(SLOT_COUNT * 4)) : undefined;
    this.buffers = Array.from({ length: SLOT_COUNT }, () => shared
      ? new SharedArrayBuffer(backingBytes(capacity)) : new ArrayBuffer(backingBytes(capacity)));
    this.slots = this.buffers.map((buffer) => viewsOf(buffer!, capacity));
  }
}

function hasEntries(values: Readonly<Record<string, number>>): boolean {
  for (const key in values) if (Object.hasOwn(values, key)) return true;
  return false;
}

export type SnapshotRead = {
  snapshot: FrameSnapshot;
  bytes: number;
  dirtyRows: number;
  fullResync: boolean;
  /** Exact JS object construction counts for hot decoded rows. */
  hotObjectAllocations?: { entities: number; poses: number; positions: number; facings: number };
};

export class CompactSnapshotReader {
  private epoch = 0;
  private sequence = 0;
  private revision = 0;
  private roster: RosterEntry[] = [];
  private states?: Int32Array<SharedArrayBuffer>;
  private sharedSlots: SlotViews[] = [];
  private previousEntities?: readonly Readonly<EntitySnapshot>[];
  private readonly policy: CompactDecodePolicy;
  private readonly countHotObjects: boolean;

  constructor(options: { policy?: CompactDecodePolicy; countHotObjects?: boolean } = {}) {
    this.policy = options.policy ?? 'fresh';
    this.countHotObjects = options.countHotObjects ?? false;
  }

  clearReuseCache(): void {
    this.previousEntities = undefined;
  }

  read(message: CompactState): SnapshotRead {
    const { location, sequence, revision, frame, generic, extras } = message;
    if (location.epoch < this.epoch || (location.epoch === this.epoch && sequence <= this.sequence)) {
      if (location.epoch === this.epoch && location.kind === 'shared') this.discardShared(location.index, sequence);
      throw new Error('Stale compact snapshot');
    }
    const newEpoch = location.epoch !== this.epoch;
    if (location.kind === 'shared' && location.arena) {
      this.states = new Int32Array(location.arena.states);
      this.sharedSlots = location.arena.buffers.map(buffer => viewsOf(buffer, location.capacity));
    }
    if (location.kind === 'shared' && (!this.states || (newEpoch && !location.arena)
      || Atomics.compareExchange(this.states, location.index, PUBLISHED, READING) !== PUBLISHED)) {
      throw new Error('Shared snapshot slot is not published');
    }
    let ownsPublishedSlot = location.kind === 'shared';
    try {
      const { header, rows, pages } = location.kind === 'shared' ? this.sharedSlots[location.index]!
        : viewsOf(location.buffer, location.capacity);
      const count = header[4]!;
      const pageCount = header[10]!;
      // An old notification must never release the currently published generation.
      if (location.kind === 'shared' && (header[1] !== location.epoch || header[2] !== sequence)) {
        ownsPublishedSlot = false;
        throw new Error('Shared snapshot token mismatch');
      }
      if (header[0] !== SNAPSHOT_VERSION || header[1] !== location.epoch || header[2] !== sequence
        || header[3] !== frame.tick || header[5] !== location.capacity || header[6] !== revision
        || header[7] !== frame.eventSequence || header[8] !== headerBytes
        || header[9] !== headerBytes + location.capacity * rowBytes || count > location.capacity
        || pageCount !== Math.ceil(count / PAGE_ROWS) || header[12] !== message.eventThrough
        || message.binaryBytes !== headerBytes + count * rowBytes + pageCount * 4) {
        throw new Error('Invalid compact snapshot header');
      }

      const fullResync = newEpoch || this.revision !== revision;
      const roster = message.roster ?? this.roster;
      if ((fullResync && !message.roster) || roster.length !== count || roster.length + generic.length !== header[11]) {
        throw new Error('Unknown snapshot roster revision');
      }
      let dirtyRows = 0;
      for (let page = 0; page < pageCount; page++) {
        if (fullResync || pages[page]! > this.sequence) dirtyRows += Math.min(PAGE_ROWS, count - page * PAGE_ROWS);
      }
      let hot = 0, cold = 0, extra = 0;
      const reuse = this.policy === 'share-unchanged' && location.kind === 'transfer';
      // Generation boundaries and dense updates use the fresh path. Decode scans only pay off when pages stay clean.
      const previousEntities = reuse && !fullResync && !message.roster && dirtyRows < count
        ? this.previousEntities : undefined;
      let previousOrdinal = 0;
      let newEntities = 0, newPoses = 0, newPositions = 0, newFacings = 0;
      const entities = new Array<Readonly<EntitySnapshot>>(header[11]!);
      for (let ordinal = 0; ordinal < entities.length; ordinal++) {
        if (generic[cold]?.[0] === ordinal) {
          entities[ordinal] = generic[cold++]![1];
          continue;
        }
        const entry = roster[hot];
        if (!entry) throw new Error('Missing hot snapshot row');
        const sidecar = extras[extra]?.[0] === hot ? extras[extra++]![1] : undefined;
        let previous: Readonly<EntitySnapshot> | undefined;
        if (previousEntities) {
          while (previousOrdinal < previousEntities.length && previousEntities[previousOrdinal]!.id !== entry.id) {
            previousOrdinal++;
          }
          previous = previousEntities[previousOrdinal++];
        }
        const offset = hot * ROW_VALUES;
        const entity = previous ? shareRow(rows, offset, entry, sidecar, previous) : readRow(rows, offset, entry, sidecar);
        if (this.countHotObjects) {
          if (entity !== previous) newEntities++;
          if (entity.pose !== previous?.pose) newPoses++;
          if (entity.pose.position !== previous?.pose.position) newPositions++;
          if (entity.pose.facing !== previous?.pose.facing) newFacings++;
        }
        entities[ordinal] = entity;
        hot++;
      }
      if (hot !== count || cold !== generic.length || extra !== extras.length) throw new Error('Compact snapshot count mismatch');
      this.roster = roster;
      this.epoch = location.epoch;
      this.sequence = sequence;
      this.revision = revision;
      this.previousEntities = reuse && count ? entities : undefined;
      const result: SnapshotRead = { snapshot: { ...frame, entities }, bytes: message.binaryBytes, dirtyRows, fullResync };
      if (this.countHotObjects) result.hotObjectAllocations = {
        entities: newEntities, poses: newPoses, positions: newPositions, facings: newFacings,
      };
      return result;
    } finally {
      if (location.kind === 'shared') Atomics.store(this.states!, location.index, ownsPublishedSlot ? FREE : PUBLISHED);
    }
  }

  private discardShared(index: number, sequence: number): void {
    if (!this.states || Atomics.compareExchange(this.states, index, PUBLISHED, READING) !== PUBLISHED) return;
    const header = this.sharedSlots[index]!.header;
    Atomics.store(this.states, index, header[1] === this.epoch && header[2] === sequence ? FREE : PUBLISHED);
  }
}
