import type { CommandReceipt } from './simulation-worker';
import { SKILL_BUFFER_TICKS } from '@arpg/game-domain';
import type { CombatCommand, CombatEvent, FrameSnapshot } from '@arpg/game-domain';

type Press = {
  key: string;
  pressedMs?: number;
  sampledMs?: number;
  command?: CombatCommand;
  status: string;
  appliedTick?: number;
  bufferedTick?: number;
  instanceId?: string;
  request?: number;
  firstFrameMs?: number;
  firstFrameTick?: number;
};
type Encounter = {
  id: string;
  startTick: number;
  firstContactTick?: number;
  lastContactTick?: number;
  endTick?: number;
};
type Damage = Extract<CombatEvent, { kind: 'DamageDealt' }> & { skill: string };
type Action = {
  start: Extract<CombatEvent, { kind: 'ActionStarted' }>;
  activatedTick?: number;
  cancellation?: Pick<
    Extract<CombatEvent, { kind: 'ActionCancelled' }>,
    'tick' | 'reason' | 'spent'
  >;
  hits: Extract<CombatEvent, { kind: 'HitResolved' }>[];
  firstFrameMs?: number;
  firstFrameTick?: number;
};
type Request = {
  sentMs: number;
  expectedTick?: number;
  commandCount: number;
  appliedMs?: number;
  responseMs?: number;
  roundTripMs?: number;
  error?: boolean;
  firstFrameMs?: number;
};
const label = (c: CombatCommand) => (c.kind === 'action-start' ? c.actionId : c.kind);

// Per run, opt-in. No timestamps or identifiers are added to game commands.
export class CombatTrace {
  private presses: Press[] = [];
  private pending = new Map<string, Press>();
  private ids = new WeakMap<Press, number>();
  private commands = new WeakMap<CombatCommand, Press>();
  private actions = new Map<string, Action>();
  private incoming: Damage[] = [];
  private totals = new Map<string, number>();
  private requests: Request[] = [];
  private awaitingFrame: Request[] = [];
  private encounters: Encounter[] = [];
  private active = new Map<string, Encounter>();
  private groups = new Map<string, string>();
  private previous?: FrameSnapshot;
  private firstContact: number | null = null;
  private lastContact: number | null = null;
  private lastTick = -1;
  private peakWindups = 0;
  private chaseTicks = 0;
  private idleTicks = 0;
  private gaps = 0;
  private lastFrame?: number;
  private frameGaps: { atMs: number; durationMs: number }[] = [];
  private guard = false;
  private sprint = false;
  private dodge?: Press;
  constructor(
    private now = () => performance.now(),
    private targetHz: 30 | 60 = 60,
  ) {}

  press(key: string) {
    const previous = this.pending.get(key);
    if (previous) previous.status = 'coalesced';
    const entry: Press = { key, pressedMs: this.now(), status: 'pending' };
    this.ids.set(entry, this.presses.push(entry) - 1);
    this.pending.set(key, entry);
  }
  reset() {
    for (const p of this.pending.values()) p.status = 'reset';
    this.pending.clear();
    this.lastFrame = undefined;
    this.guard = this.sprint = false;
  }
  sample(commands: readonly CombatCommand[], raw = commands) {
    const sampledMs = this.now();
    commands.forEach((command, i) => {
      if (command.kind === 'aim' || command.kind === 'move') return;
      if (command.kind === 'guard' || command.kind === 'sprint') {
        if (this[command.kind] === command.enabled) return;
        this[command.kind] = command.enabled;
      }
      const key = label(raw[i] ?? command);
      let entry = this.pending.get(key);
      if (!entry) {
        entry = { key, status: 'sampled' };
        this.ids.set(entry, this.presses.push(entry) - 1);
      }
      this.pending.delete(key);
      Object.assign(entry, { command, sampledMs, status: 'sampled' });
      this.commands.set(command, entry);
    });
    for (const [key, p] of this.pending) {
      if (key === 'basic') continue; // Mouse clicks can wait for the next repeat window.
      p.status = 'not-sampled';
      this.pending.delete(key);
    }
  }
  workerIds(batch: readonly CombatCommand[]) {
    return batch.map((c) => {
      const entry = this.commands.get(c);
      return entry ? this.ids.get(entry)! : -1;
    });
  }
  receiveWorker(receipts: readonly CommandReceipt[]) {
    for (const r of receipts) {
      const command = this.presses[r.id]?.command;
      if (command) this.applied(command, r.tick, r.reason, r.instanceId);
    }
  }
  applied = (command: CombatCommand, tick: number, reason?: string, instanceId?: string) => {
    const entry = this.commands.get(command);
    if (!entry) return;
    if (reason === 'buffered') entry.bufferedTick = tick;
    entry.appliedTick = tick;
    entry.status = reason ?? 'accepted';
    if (instanceId) entry.instanceId = instanceId;
    if (!reason && command.kind === 'dodge') this.dodge = entry;
  };
  dropped(batch: readonly CombatCommand[], reason: string) {
    for (const c of batch) {
      const entry = this.commands.get(c);
      if (entry) entry.status = reason;
    }
  }
  send(batch: readonly CombatCommand[], wire: readonly CombatCommand[], expectedTick?: number) {
    const request = this.requests.length;
    this.requests.push({ sentMs: this.now(), expectedTick, commandCount: wire.length });
    batch.forEach((c, i) => {
      const entry = this.commands.get(c);
      if (entry) Object.assign(entry, { request, command: wire[i], status: 'sent' });
    });
    return request;
  }
  arrived(id: number) {
    const request = this.requests[id]!;
    request.responseMs = this.now();
    request.roundTripMs = request.responseMs - request.sentMs;
  }
  response(id: number, events: readonly CombatEvent[], error = false) {
    const request = this.requests[id]!;
    if (request.responseMs === undefined) this.arrived(id);
    request.appliedMs = this.now();
    request.error = error;
    if (!error) this.awaitingFrame.push(request);
    // No per-command receipt in the server protocol. Only associate unambiguous starts.
    const entries = this.presses.filter((p) => p.request === id);
    for (const p of entries) p.status = error ? 'response-lost' : 'unconfirmed';
    for (const e of events) {
      if ((e.kind !== 'ActionStarted' && e.kind !== 'DodgeStarted') || e.actorId !== 'player')
        continue;
      const matches = this.presses.filter(
        ({ command: c, status }) =>
          status === 'unconfirmed' &&
          c &&
          (c.tick === e.tick ||
            (c.kind === 'action-start' &&
              c.buffered &&
              c.tick < e.tick &&
              e.tick - c.tick <= SKILL_BUFFER_TICKS)) &&
          (e.kind === 'DodgeStarted'
            ? c.kind === 'dodge'
            : c.kind === 'use-heal'
              ? e.actionId.endsWith('.heal')
              : c.kind === 'action-start' &&
                (c.actionId === e.actionId ||
                  (c.actionId === 'basic' && e.actionId.includes('basic')))),
      );
      if (matches.length !== 1) continue;
      const entry = matches[0]!;
      entry.status = 'observed-start';
      entry.appliedTick = e.tick;
      if (e.kind === 'ActionStarted') entry.instanceId = e.actionInstanceId;
      else this.dodge = entry;
    }
  }
  observe(snapshot: FrameSnapshot, events: readonly CombatEvent[]) {
    for (const entity of snapshot.entities) {
      if (entity.kind === 'boss') this.groups.set(entity.id, 'boss');
      else if (entity.encounterId) this.groups.set(entity.id, entity.encounterId);
    }
    for (const e of events) {
      if (e.kind === 'EncounterStarted') {
        const group = { id: e.encounterId, startTick: e.tick };
        this.active.set(group.id, group);
        this.encounters.push(group);
      }
      if (e.kind === 'EncounterCleared') {
        const group = this.active.get(e.encounterId);
        if (group) group.endTick = e.tick;
        this.active.delete(e.encounterId);
      }
      if (e.kind === 'ActionStarted') this.actions.set(e.actionInstanceId, { start: e, hits: [] });
      if (!('actionInstanceId' in e)) continue;
      const action = this.actions.get(e.actionInstanceId);
      if (e.kind === 'ActionActivated' && action) action.activatedTick = e.tick;
      if (e.kind === 'ActionCancelled' && action)
        action.cancellation = { tick: e.tick, reason: e.reason, spent: e.spent };
      if (e.kind === 'HitResolved') action?.hits.push(e);
      if (e.kind === 'DamageDealt' && e.targetId === 'player' && e.amount > 0) {
        const skill = action?.start.actionId ?? e.actionInstanceId;
        this.incoming.push({ ...e, skill });
        this.totals.set(skill, (this.totals.get(skill) ?? 0) + e.amount);
      }
      if (
        (e.kind === 'HitResolved' || e.kind === 'DamageDealt') &&
        (e.sourceId === 'player' || e.targetId === 'player')
      ) {
        this.firstContact ??= e.tick;
        this.lastContact = e.tick;
        const other = e.sourceId === 'player' ? e.targetId : e.sourceId;
        const group = this.active.get(this.groups.get(other) ?? '');
        if (group) {
          group.firstContactTick ??= e.tick;
          group.lastContactTick = e.tick;
        }
      }
    }
    const { tick, entities } = snapshot;
    if (tick <= this.lastTick) return;
    this.gaps += tick - this.lastTick - 1;
    const player = entities.find((e) => e.id === 'player');
    const enemies = entities.filter((e) => (e.kind === 'mob' || e.kind === 'boss') && e.hp > 0);
    const windups = enemies.filter((e) => e.action && e.action.activeStartTick > tick).length;
    this.peakWindups = Math.max(this.peakWindups, windups);
    if (player && player.hp > 0 && enemies.length) {
      if (!player.action && player.locomotion === 'idle' && this.lastContact !== tick)
        this.idleTicks++;
      // Count only consecutive samples where player and nearest enemy both move
      // along the player -> enemy axis. No inferred ticks across network gaps.
      if (this.previous && tick === this.lastTick + 1) {
        const before = this.previous.entities.find((e) => e.id === 'player')?.pose.position;
        const pos = player.pose.position;
        const distance = (q: typeof player) =>
          Math.hypot(q.pose.position.x - pos.x, q.pose.position.z - pos.z);
        const enemy = enemies.reduce((a, b) => (distance(a) < distance(b) ? a : b));
        const old = this.previous.entities.find((e) => e.id === enemy.id)?.pose.position;
        const end = enemy.pose.position;
        const along = (a: typeof pos, b: typeof pos) =>
          (a.x - b.x) * (end.x - pos.x) + (a.z - b.z) * (end.z - pos.z);
        if (before && old && along(pos, before) > 0 && along(end, old) > 0) this.chaseTicks++;
      }
    }
    this.previous = snapshot;
    this.lastTick = tick;
  }
  // Submitted snapshot, not GPU scanout. Never mark an action skipped between frames.
  submit(snapshot: FrameSnapshot) {
    const time = this.now();
    if (this.lastFrame !== undefined && time - this.lastFrame > 1500 / this.targetHz)
      this.frameGaps.push({ atMs: time, durationMs: time - this.lastFrame });
    this.lastFrame = time;
    for (const r of this.awaitingFrame) r.firstFrameMs = time;
    this.awaitingFrame = [];
    for (const e of snapshot.entities) {
      const action = e.action && this.actions.get(e.action.instanceId);
      if (action && action.firstFrameMs === undefined) {
        action.firstFrameMs = time;
        action.firstFrameTick = snapshot.tick;
      }
      if (e.id === 'player' && this.dodge && e.dodgeStartTick === this.dodge.appliedTick) {
        this.dodge.firstFrameMs = time;
        this.dodge.firstFrameTick = snapshot.tick;
        this.dodge = undefined;
      }
    }
  }
  report() {
    return structuredClone({
      runId: this.previous?.runId,
      dungeonRevisionHash: this.previous?.dungeonRevisionHash,
      targetHz: this.targetHz,
      encounters: this.encounters.map((group) => ({
        ...group,
        approachTicks:
          group.firstContactTick === undefined ? null : group.firstContactTick - group.startTick,
        combatSpanTicks:
          group.firstContactTick === undefined
            ? 0
            : group.lastContactTick! - group.firstContactTick + 1,
      })),
      presses: this.presses,
      actions: Object.fromEntries(this.actions),
      requests: this.requests,
      frameGaps: this.frameGaps,
      incoming: this.incoming,
      lastDamage: this.incoming.at(-1),
      incomingBySkill: Object.fromEntries(this.totals),
      firstContactTick: this.firstContact,
      lastContactTick: this.lastContact,
      combatSpanTicks: this.firstContact === null ? 0 : this.lastContact! - this.firstContact + 1,
      ticksSinceContact: this.lastContact === null ? null : this.lastTick - this.lastContact,
      chaseTicks: this.chaseTicks,
      idleTicks: this.idleTicks,
      peakWindups: this.peakWindups,
      unsampledTicks: this.gaps,
    });
  }
}
