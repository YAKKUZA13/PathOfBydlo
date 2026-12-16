import type { CharacterRecipeV1 } from '@voxkera/engine-recipe';
import { DODGE_RULES, SIM_HZ } from '@arpg/game-domain';

type Clip = CharacterRecipeV1['clips'][number];
type Track = Clip['tracks'][number];

export function playerLocomotion(
  recipe: CharacterRecipeV1,
): { walk: Clip; sprint?: Clip; roll: Clip } | undefined {
  if (recipe.id === 'knight') {
    const walk = recipe.clips.find((c) => c.id === 'walk');
    const charge = recipe.clips.find((c) => c.id === 'charge');
    const roll = recipe.clips.find((c) => c.id === 'dodge');
    if (walk && charge && roll) return { walk, sprint: { ...charge, id: 'sprint' }, roll };
    return;
  }
  if (!['witch', 'ranger', 'druid', 'druid-bear', 'druid-wolf'].includes(recipe.id)) return;
  const parts = new Set(recipe.parts.map((part) => part.id));
  const beast = recipe.id.startsWith('druid-');
  const lich = parts.has('panelL');
  const elder = parts.has('pelt');
  const archer = parts.has('cloak');
  const units = lich || elder || archer ? 2 : 1;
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
        translation: [0, height * units, forward * units],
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
  for (const [part, pitch, amplitude] of [
    ['cloak', 0.24, 0.13],
    ['scarf', 0.49, 0.21],
    ['pelt', 0.16, 0.09],
    ['beard', -0.18, -0.12],
    ['quiver', 0, 0.025],
  ] as const) {
    add(walk, part, walkDuration, [
      [0, pitch, 0, 0, 0.06],
      [0.16, pitch + amplitude],
      [0.36, pitch - amplitude * 0.6],
      [0.5, pitch, 0, 0, -0.06],
      [0.66, pitch + amplitude],
      [0.86, pitch - amplitude * 0.6],
      [1, pitch, 0, 0, 0.06],
    ]);
  }
  for (const [side, sign] of [
    ['L', 1],
    ['R', -1],
  ] as const) {
    const carrying = (elder && side === 'R') || (archer && side === 'L');
    const swing = lich || carrying ? 0.13 : 0.32;
    const rest = lich || carrying ? -0.24 : 0;
    add(walk, `upperArm${side}`, walkDuration, [
      [0, rest + sign * swing],
      [0.19, rest + sign * swing * 0.48],
      [0.5, rest - sign * swing],
      [0.69, rest - sign * swing * 0.48],
      [1, rest + sign * swing],
    ]);
    const bend = lich ? (side === 'L' ? -1.26 : -0.83) : carrying ? -0.67 : -0.24;
    add(walk, `forearm${side}`, walkDuration, [
      [0, bend],
      [0.16, bend + sign * 0.12],
      [0.5, bend],
      [0.66, bend - sign * 0.12],
      [1, bend],
    ]);
    add(walk, elder ? `kilt${side}` : `panel${side}`, walkDuration, [
      [0, -0.17 - sign * 0.22],
      [0.13, -0.22 - sign * 0.27],
      [0.5, -0.17 + sign * 0.22],
      [0.63, -0.22 + sign * 0.27],
      [1, -0.17 - sign * 0.22],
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

  add(walk, 'head', walkDuration, [
    [0, -0.15, 0, 0, -0.08],
    [0.5, -0.15, 0, 0, 0.08],
    [1, -0.15, 0, 0, -0.08],
  ]);
  const angles: Record<string, number> = lich
    ? { upperArmL: -0.76, upperArmR: 0.38 }
    : elder
      ? { upperArmL: -0.23, upperArmR: 0.42 }
      : archer
        ? { upperArmL: -0.36, upperArmR: 0.18, quiver: -0.27, scarf: -0.16 }
        : {};
  for (const track of walk) for (const key of track.keys) key.rotation[2] = angles[track.part] ?? 0;
  // Longer stride, forward lean and trailing cloth.
  const sprint = walk.map((track) => ({
    ...track,
    keys: track.keys.map((key) => {
      const [pitch, yaw, roll] = key.rotation;
      const [x, y, z] = key.translation;
      const part = track.part;
      const angle =
        part === 'spine'
          ? pitch + 0.29
          : part === 'head'
            ? pitch - 0.17
            : ['skirt', 'cloak', 'scarf', 'pelt'].includes(part)
              ? pitch + 0.32
              : part.startsWith('panel') || part.startsWith('kilt')
                ? pitch * 1.35
                : part.startsWith('forearm') &&
                    !lich &&
                    !(elder && part === 'forearmR') &&
                    !(archer && part === 'forearmL')
                  ? pitch - 0.75
                  : /^(thigh|shin|upperArm)/.test(part)
                    ? pitch * 1.32
                    : pitch;
      return {
        ...key,
        rotation: [angle, yaw * 1.38, roll] as [number, number, number],
        translation: [x, y * 1.65, z * 1.15] as [number, number, number],
      };
    }),
  }));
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
    sprint: beast
      ? undefined
      : { id: 'sprint', duration: walkDuration, loop: true, tracks: sprint },
    roll: { id: 'player-roll', duration, loop: false, tracks: roll },
  };
}
