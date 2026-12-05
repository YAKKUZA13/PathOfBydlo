import type { CharacterRecipeV1 } from '@voxkera/engine-recipe';
import { DODGE_RULES, SIM_HZ } from '@arpg/game-domain';

type Clip = CharacterRecipeV1['clips'][number];
type Track = Clip['tracks'][number];

export function playerLocomotion(
  recipe: CharacterRecipeV1,
): { walk: Clip; roll: Clip } | undefined {
  if (!['witch', 'ranger', 'druid', 'druid-bear', 'druid-wolf'].includes(recipe.id)) return;
  const parts = new Set(recipe.parts.map((part) => part.id));
  const beast = recipe.id.startsWith('druid-');
  const walkDuration = 0.65;
  const walk: Track[] = [];
  const roll: Track[] = [];
  const add = (
    tracks: Track[],
    part: string,
    duration: number,
    frames: readonly (readonly [
      phase: number,
      pitch: number,
      height?: number,
      forward?: number,
      yaw?: number,
    ])[],
  ) => {
    if (!parts.has(part)) return;
    tracks.push({
      part,
      interpolation: 'linear',
      keys: frames.map(([phase, pitch, height = 0, forward = 0, yaw = 0]) => ({
        time: duration * phase,
        rotation: [pitch, yaw, 0],
        translation: [0, height, forward],
      })),
    });
  };
  add(walk, 'hips', walkDuration, [
    [0, 0.08, -0.35, 0, -0.08],
    [0.25, 0.05, 0.28],
    [0.5, 0.08, -0.35, 0, 0.08],
    [0.75, 0.05, 0.28],
    [1, 0.08, -0.35, 0, -0.08],
  ]);
  add(walk, 'spine', walkDuration, [
    [0, -0.07, 0, 0, 0.12],
    [0.5, -0.07, 0, 0, -0.12],
    [1, -0.07, 0, 0, 0.12],
  ]);
  add(walk, 'skirt', walkDuration, [
    [0, 0.12],
    [0.25, -0.08],
    [0.5, 0.12],
    [0.75, -0.08],
    [1, 0.12],
  ]);
  for (const [side, sign] of [
    ['L', 1],
    ['R', -1],
  ] as const) {
    add(walk, `upperArm${side}`, walkDuration, [
      [0, sign * 0.32],
      [0.5, -sign * 0.32],
      [1, sign * 0.32],
    ]);
    add(
      walk,
      `thigh${side}`,
      walkDuration,
      sign === 1
        ? [
            [0, -0.57],
            [0.25, 0],
            [0.5, 0.48],
            [0.75, -0.22],
            [1, -0.57],
          ]
        : [
            [0, 0.48],
            [0.25, -0.22],
            [0.5, -0.57],
            [0.75, 0],
            [1, 0.48],
          ],
    );
    add(
      walk,
      `shin${side}`,
      walkDuration,
      sign === 1
        ? [
            [0, 0.1],
            [0.24, 0.12],
            [0.5, 0.52],
            [0.72, 0.95],
            [1, 0.1],
          ]
        : [
            [0, 0.52],
            [0.22, 0.95],
            [0.5, 0.1],
            [0.74, 0.12],
            [1, 0.52],
          ],
    );
    add(
      walk,
      `foot${side}`,
      walkDuration,
      sign === 1
        ? [
            [0, -0.12, 0, 2.4],
            [0.5, 0.27, 0, -2.4],
            [0.74, -0.32, 1.55, 0],
            [1, -0.12, 0, 2.4],
          ]
        : [
            [0, 0.27, 0, -2.4],
            [0.24, -0.32, 1.55, 0],
            [0.5, -0.12, 0, 2.4],
            [1, 0.27, 0, -2.4],
          ],
    );
  }

  const duration = DODGE_RULES.durationTicks / SIM_HZ;
  const tucked = beast ? -2.2 : -3.6;
  // The pelvis is the rotation center. Curl the limbs toward it before turning over.
  add(roll, 'hips', duration, [
    [0, 0],
    [0.12, 0.4, tucked],
    [0.3, 1.6, tucked],
    [0.49, Math.PI, tucked],
    [0.68, 4.8, tucked],
    [0.85, Math.PI * 2 - 0.28, tucked / 2],
    [1, Math.PI * 2],
  ]);
  for (const [part, pitch] of [
    ['spine', 0.55],
    ['head', 0.38],
    ['upperArmL', -1.05],
    ['upperArmR', -1.05],
    ['forearmL', -1.05],
    ['forearmR', -1.05],
    ['thighL', -1.35],
    ['thighR', -1.35],
    ['shinL', 1.65],
    ['shinR', 1.65],
    ['footL', 0.75],
    ['footR', 0.75],
  ] as const) {
    add(roll, part, duration, [
      [0, 0],
      [0.24, pitch],
      [0.68, pitch],
      [1, 0],
    ]);
  }
  return {
    walk: (beast ? recipe.clips.find((clip) => clip.id === 'walk') : undefined) ?? {
      id: 'walk',
      duration: walkDuration,
      loop: true,
      tracks: walk,
    },
    roll: { id: 'player-roll', duration, loop: false, tracks: roll },
  };
}
