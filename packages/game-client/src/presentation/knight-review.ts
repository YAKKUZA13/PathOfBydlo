import { DODGE_RULES, SIM_HZ } from '@arpg/game-domain';
import type { CharacterAssetIssue, CharacterRecipeV1 } from '@voxkera/engine-recipe';
import { compileCharacterAssetText, sampleCharacterClip } from '@voxkera/voxel-core';
import { actionAnimationClip } from './animation';

const strikes = ['knight.basic_cut', 'knight.cleave', 'knight.verdict', 'knight.whirl'].map(
  actionAnimationClip,
);
const loops = ['idle', 'walk', 'charge'];

/** Opt-in review of a candidate. Never installs it in the game's roster. */
export function reviewKnightAsset(source: string) {
  const result = compileCharacterAssetText(source);
  if (!result.ok) return { ok: false, stage: 'engine', issues: result.errors } as const;
  const { recipe, metrics } = result.asset;
  const issues = knightIssues(recipe);
  if (issues.length) return { ok: false, stage: 'knight', issues, metrics } as const;
  return { ok: true, stage: 'knight', issues, metrics, recipe } as const;
}

function knightIssues(recipe: CharacterRecipeV1): CharacterAssetIssue[] {
  const issues: CharacterAssetIssue[] = [];
  const add = (path: string, code: string, message: string) => issues.push({ path, code, message });
  if (recipe.id !== 'knight')
    add('/id', 'RoleId', `Expected 'knight' for playerLocomotion, got '${recipe.id}'`);

  const parts = new Map(recipe.parts.map((part) => [part.id, part]));
  // Only the built-in blade is looked up by part name. The artist may rename joints.
  const chain = (id: string) => {
    const result = new Set<string>();
    for (let part = parts.get(id); part; part = part.parent ? parts.get(part.parent) : undefined)
      result.add(part.id);
    return result;
  };
  const blade = chain('greatsword');
  const visible = new Set<string>();
  for (const part of recipe.parts)
    if (part.shapes.length) for (const id of chain(part.id)) visible.add(id);
  if (!blade.size)
    add(
      '/parts',
      'MissingPart',
      "Missing 'greatsword' for blade visibility during rolls and weapon swaps",
    );
  else if (!visible.has('greatsword'))
    add('/parts', 'InvisibleBlade', "'greatsword' has no geometry in its subtree");

  const sockets = new Map(recipe.sockets.map((socket) => [socket.id, socket]));
  for (const [id, use] of Object.entries({
    hand_l: 'bow and projectile origin',
    hand_r: 'alternate weapons and bow draw',
    grip: 'blade reach measurement',
    'blade-tip': 'blade contact measurement',
  })) {
    if (!sockets.has(id)) add('/sockets', 'MissingSocket', `Missing '${id}' for ${use}`);
  }
  const tip = sockets.get('blade-tip');
  const grip = sockets.get('grip');
  if (tip && blade.size && !chain(tip.part).has('greatsword'))
    add(
      `/sockets/${recipe.sockets.indexOf(tip)}/part`,
      'DetachedTip',
      "'blade-tip' must follow 'greatsword'",
    );
  if (grip && blade.size && !blade.has(grip.part))
    add(
      `/sockets/${recipe.sockets.indexOf(grip)}/part`,
      'DetachedGrip',
      "'grip' must follow the sword or its carrying joint",
    );
  if (tip && grip && tip.position.every((value, i) => value === grip.position[i]))
    add(
      `/sockets/${recipe.sockets.indexOf(tip)}/position`,
      'ZeroReach',
      "'blade-tip' and 'grip' coincide at rest",
    );

  // When the shipped leg joints are present, a moving cape alone cannot
  // stand in for a stride. Other skeletons need no particular leg naming.
  const legs = ['left-leg', 'right-leg'].filter((id) => visible.has(id));
  const death =
    recipe.clips.some((c) => c.id === 'death') && !recipe.clips.some((c) => c.id === 'die')
      ? 'death'
      : 'die';
  for (const id of [...loops, 'dodge', 'hurt', death, ...strikes, 'cast']) {
    const index = recipe.clips.findIndex((c) => c.id === id);
    const clip = recipe.clips[index];
    if (!clip) {
      add('/clips', 'MissingClip', `Missing '${id}'` + (id === 'die' ? " (or 'death')" : ''));
      continue;
    }
    const path = '/clips/' + index;
    const loop = loops.includes(id);
    if (clip.loop !== loop) add(path + '/loop', 'ClipLoop', `'${id}' requires loop=${loop}`);
    const strike = strikes.includes(id);
    if ((strike || id === 'cast') && clip.duration !== 1)
      add(
        path + '/duration',
        'CombatTiming',
        `'${id}' needs duration 1 for tick-synchronized contact at 0.5`,
      );

    const targets = strike ? blade : visible;
    if (!targets.size) continue;
    const { moving, seconds } = sampleMotion(clip, targets);
    if (!moving.size)
      add(
        path + '/tracks',
        'NoMotion',
        `'${id}' has no sampled motion on ${strike ? 'the greatsword chain' : 'visible geometry'} within ${seconds}s`,
      );
    else if (id === 'walk' || id === 'charge') {
      for (const leg of legs) {
        if (![...moving].some((part) => chain(part).has(leg)))
          add(path + '/tracks', 'FrozenLeg', `'${id}' does not move the '${leg}' subtree`);
      }
    }
  }
  return issues;
}

function sampleMotion(clip: CharacterRecipeV1['clips'][number], targets: ReadonlySet<string>) {
  const { id } = clip;
  // Sample the playable interval. Counting keys accepts stationary copies, delayed
  // reactions and strikes which animate only a decorative part.
  const seconds = Math.min(
    clip.duration,
    id === 'hurt' ? 0.22 : id === 'dodge' ? DODGE_RULES.durationTicks / SIM_HZ : clip.duration,
  );
  const start = sampleCharacterClip(clip, 0);
  const moving = new Set<string>();
  for (let step = 1; step <= 16; step++) {
    for (const [i, pose] of sampleCharacterClip(clip, (seconds * step) / 16).entries()) {
      const rest = start[i]!;
      if (
        targets.has(pose.part) &&
        (pose.rotation.some((value, axis) => Math.abs(value - rest.rotation[axis]!) > 0.01) ||
          pose.translation.some((value, axis) => Math.abs(value - rest.translation[axis]!) > 0.1))
      )
        moving.add(pose.part);
    }
  }
  return { moving, seconds };
}
