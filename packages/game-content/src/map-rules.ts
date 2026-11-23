import type { MapRuleDefinitionV1 } from '@arpg/game-domain';

/**
 * Versioned safe-rule catalog (COMBAT_SYSTEM В§13.3).
 * Only declared numeric parameters are accepted; there is no expression,
 * callback, URL, import or script field anywhere in this contract.
 */
export const MAP_RULES: Record<string, MapRuleDefinitionV1> = {
  hazard_periodic_pulse: {
    schemaVersion: 1,
    ruleId: 'hazard_periodic_pulse',
    version: 1,
    title: 'Periodic Hazard Pulse',
    description:
      'Every N ticks a bounded ground zone at a fixed point pulses damage. Only one instance may be active.',
    budgetCost: 3,
    repeatable: false,
    params: [
      { name: 'periodTicks', kind: 'int', min: 180, max: 900, step: 30, default: 300 },
      { name: 'durationTicks', kind: 'int', min: 30, max: 180, step: 10, default: 60 },
      { name: 'radius', kind: 'float', min: 1, max: 4, step: 0.1, default: 2.5 },
      { name: 'damage', kind: 'int', min: 2, max: 15, step: 1, default: 6 },
      { name: 'centerX', kind: 'float', min: -22, max: 22, step: 0.5, default: 0 },
      { name: 'centerZ', kind: 'float', min: -16, max: 16, step: 0.5, default: 0 },
    ],
  },

  mob_elemental_affinity: {
    schemaVersion: 1,
    ruleId: 'mob_elemental_affinity',
    version: 1,
    title: 'Elemental Affinity',
    description:
      'Mobs gain one resistance and lose another, bounded by the global resistance budget.',
    budgetCost: 2,
    repeatable: false,
    params: [
      { name: 'fireDelta', kind: 'int', min: -15, max: 20, step: 1, default: 10 },
      { name: 'coldDelta', kind: 'int', min: -15, max: 20, step: 1, default: -10 },
    ],
  },

  on_kill_zone: {
    schemaVersion: 1,
    ruleId: 'on_kill_zone',
    version: 1,
    title: 'Blood on the Floor',
    description:
      'Killing a mob spawns a bounded danger zone. Hard caps on spawn count and interval prevent farming.',
    budgetCost: 4,
    repeatable: false,
    params: [
      { name: 'radius', kind: 'float', min: 1, max: 3, step: 0.1, default: 1.8 },
      { name: 'damage', kind: 'int', min: 2, max: 10, step: 1, default: 5 },
      { name: 'durationTicks', kind: 'int', min: 30, max: 120, step: 10, default: 60 },
      { name: 'maxSpawnsPerEncounter', kind: 'int', min: 1, max: 6, step: 1, default: 3 },
      { name: 'minIntervalTicks', kind: 'int', min: 30, max: 180, step: 10, default: 60 },
    ],
  },

  boss_phase_modifier: {
    schemaVersion: 1,
    ruleId: 'boss_phase_modifier',
    version: 1,
    title: 'Enraged Construct',
    description: 'From phase 2 the boss acts faster within a capped haste budget.',
    budgetCost: 3,
    repeatable: false,
    params: [{ name: 'hastePct', kind: 'int', min: 5, max: 25, step: 1, default: 12 }],
  },

  limited_healing: {
    schemaVersion: 1,
    ruleId: 'limited_healing',
    version: 1,
    title: 'Faded Mercy',
    description: 'Limits available healing charges. Cannot raise the default allowance.',
    budgetCost: 1,
    repeatable: false,
    params: [{ name: 'maxCharges', kind: 'int', min: 0, max: 2, step: 1, default: 1 }],
  },

  breakable_cover: {
    schemaVersion: 1,
    ruleId: 'breakable_cover',
    version: 1,
    title: 'Breakable Cover',
    description:
      'Declares that destructible placements are the intended cover/progress objects. Reachability is checked both intact and fully destroyed.',
    budgetCost: 2,
    repeatable: false,
    params: [],
  },
};
