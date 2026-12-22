import { CONTENT_CATALOG } from './catalog';
import type { DungeonDefinitionV1 } from '@arpg/game-domain';
import { CRYPT_OF_ASHES } from './dungeons';

// Local practice only. These definitions are never added to the published atlas.
export const trainingTargets = {
  light: { title: 'Лёгкая цель', mobId: 'cinder-spider' },
  armored: { title: 'Бронированная цель', mobId: 'grove-guardian' },
  ranged: { title: 'Подвижный стрелок', mobId: 'crypt-channeler' },
  mixed: { title: 'Боец и стрелок', mobId: 'ash-stalker' },
};
export type TrainingTarget = keyof typeof trainingTargets;
export function isTrainingTarget(value: string | null): value is TrainingTarget {
  return value !== null && Object.hasOwn(trainingTargets, value);
}
export function trainingDungeon(target: TrainingTarget): DungeonDefinitionV1 {
  const { title, mobId } = trainingTargets[target];
  return {
    ...CRYPT_OF_ASHES,
    id: 'practice-' + target,
    title,
    placements: [],
    combat: {
      ...CRYPT_OF_ASHES.combat!,
      combatRulesetVersion: CONTENT_CATALOG.combatRulesetVersion,
      enemyOverrides: {},
      mapRules: [],
    },
    encounters: [
      {
        id: 'practice',
        spawnZoneId: 'zone-1',
        mobId,
        count: 1,
        ...(target === 'mixed'
          ? { reinforcements: [{ mobId: 'crypt-channeler', count: 1, delayTicks: 0 }] }
          : {}),
      },
    ],
  };
}
