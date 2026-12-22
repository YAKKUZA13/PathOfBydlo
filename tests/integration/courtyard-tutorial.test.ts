import { expect, it } from 'vitest';
import { CONTENT_CATALOG as catalog } from '@arpg/game-content';
import { Simulation, spawnMobEntity } from '@arpg/game-simulation';
import { DEFAULT_BINDINGS } from '../../packages/game-client/src/input/types';
import { DEFAULT_PAD_BINDINGS } from '../../packages/game-client/src/input/gamepad';
import { waveGuide } from '../../packages/game-client/src/presentation/wave-hint';
import { CourtyardTutorial, finished } from '../../apps/web/src/courtyardTutorial';
import { baselineCases } from '../../scripts/gameplay-baseline';

const cases = [...baselineCases()].filter((c) => c.dungeon.exploration && c.seed === 42);
function setup(id: string) {
  const c = cases.find((c) => c.classId === id)!;
  const sim = new Simulation({ ...c, catalog, rulesetVersion: catalog.combatRulesetVersion });
  const data = new Map<string, string>();
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
  const guide = new CourtyardTutorial(c.build, storage);
  function advance(n: number) {
    for (let i = 0; i < n; i++) {
      const { events, snapshot } = sim.step();
      guide.observe(snapshot, events);
    }
  }
  return { sim, storage, guide, advance, ...c };
}

it.each([
  ['witch', 'witch.blood_sigil', 'witch.abyss_detonation', 'Кровавая печать'],
  ['knight', 'knight.cleave', 'knight.verdict', 'Рассечение'],
  ['druid', 'druid.form_wolf', 'basic', 'Облик волка'],
  ['ranger', 'ranger.pinning_arrow', 'basic', 'Сковывающая стрела'],
] as const)('teaches %s with actual combat events', (id, first, second, name) => {
  const { sim, guide, advance } = setup(id);
  try {
    const world = sim.debug.world();
    world.obstacles = [];
    sim.debug.teleportPlayer(-18, 0);
    sim.debug.setPlayerResource(90, 60);
    const target = spawnMobEntity(world, 'grove-guardian', 'test', -16.5, 0);
    target.ai = null;
    target.hp = 1000;
    const cast = (actionId: string) => {
      sim.debug.player().aim = { kind: 'worldPoint', value: { x: -16.5, z: 0 } };
      sim.enqueue({ tick: sim.currentTick, actorId: 'player', kind: 'action-start', actionId });
      advance(65);
    };
    guide.next();
    expect(
      guide.hint(
        sim.getSnapshot().entities.find((e) => e.kind === 'player')!,
        DEFAULT_BINDINGS,
        DEFAULT_PAD_BINDINGS,
        'keys',
        2,
      ),
    ).toContain(name);
    cast(first);
    expect(guide.step).toBe(1);
    cast(second);
    expect(guide.step).toBe(2);
  } finally {
    sim.dispose();
  }
});
it('resumes a class checkpoint with current slots and respects global skip', () => {
  const { sim, build, guide, storage } = setup('witch');
  try {
    const player = sim.getSnapshot().entities.find((e) => e.kind === 'player')!;
    guide.next();
    const resumed = new CourtyardTutorial(
      { ...build, skills: [...build.skills].reverse() },
      storage,
    );
    const text = (device: 'keys' | 'pad' | 'touch') =>
      resumed.hint(
        player,
        { ...DEFAULT_BINDINGS, skill3: 'KeyQ', heal: 'KeyJ' },
        { ...DEFAULT_PAD_BINDINGS, skill3: 4 },
        device,
        2,
      );
    expect(text('keys')).toContain('печать (Q)');
    expect(text('touch')).toContain('печать (3)');
    expect(text('pad')).toContain('печать (LB)');
    resumed.next();
    expect(text('keys')).toContain('J');
    const knight = cases.find((c) => c.classId === 'knight')!.build;
    expect(new CourtyardTutorial(knight, storage).step).toBe(0);
    resumed.next(true);
    expect(new CourtyardTutorial(knight, storage).step).toBe(finished);
  } finally {
    sim.dispose();
  }
});
it('points past optional enemies to the open gate and stops at the boss', () => {
  const { sim, dungeon, advance, guide } = setup('knight');
  try {
    const direction = waveGuide(dungeon);
    const hint = () => direction(sim.getSnapshot(), -Math.PI / 4, 0.94);
    advance(1);
    expect(hint()).toMatch(/^. Групп во дворе · 2/);
    for (const m of sim.getSnapshot().entities)
      if (
        m.kind === 'mob' &&
        dungeon.encounters.some((g) => g.encounterId === m.encounterId && !g.optional)
      )
        sim.debug.kill(m.id);
    advance(2);
    expect(sim.getSnapshot().entities.some((e) => e.kind === 'mob' && e.hp > 0)).toBe(true);
    expect(hint()).toMatch(/^. Ворота открыты/);
    // Follow only the screen-space arrow, updating direction every six ticks.
    for (let i = 0; i < 120 && guide.step !== finished; i++) {
      const index = '→↘↓↙←↖↑↗'.indexOf(hint()?.[0] ?? '?');
      expect(index).toBeGreaterThanOrEqual(0);
      const angle = (index * Math.PI) / 4;
      const right = Math.cos(angle),
        down = Math.sin(angle) / Math.cos(0.94);
      sim.enqueue({
        kind: 'move',
        actorId: 'player',
        tick: sim.currentTick,
        dir: { x: (right + down) / Math.SQRT2, z: (right - down) / Math.SQRT2 },
      });
      advance(6);
    }
    expect(hint()).toBeUndefined();
    expect(guide.step).toBe(finished);
  } finally {
    sim.dispose();
  }
});

it('advances on leaving a real sector, spending a heal and starting a roll', () => {
  const { sim, guide, advance } = setup('knight');
  try {
    sim.debug.teleportPlayer(-8, 0);
    let sector = false;
    for (let i = 0; i < 120 && !sector; i++) {
      const { events, snapshot } = sim.step();
      guide.observe(snapshot, events);
      sector = events.some((e) => e.kind === 'TelegraphStarted' && e.shape === 'sector');
    }
    expect(sector).toBe(true);
    expect(guide.step).toBe(0);
    sim.debug.teleportPlayer(-18, 0);
    advance(45);
    expect(guide.step).toBe(1);
    guide.next();
    sim.enqueue({ kind: 'use-heal', actorId: 'player', tick: sim.currentTick });
    advance(1);
    expect(guide.step).toBe(2);
    sim.debug.player().hp = 30;
    sim.enqueue({ kind: 'use-heal', actorId: 'player', tick: sim.currentTick });
    advance(10);
    expect(guide.step).toBe(3);
    sim.enqueue({ kind: 'dodge', actorId: 'player', tick: sim.currentTick, dir: { x: 1, z: 0 } });
    advance(2);
    expect(guide.step).toBe(4);
  } finally {
    sim.dispose();
  }
});
