import type { ActionPhase } from '../contracts/commands';
import type { StageRules, SkillDefinitionV1 } from '../contracts/skills';
import type { Tick } from '../contracts/core';

export interface ActionTiming {
  readonly startTick: Tick;
  readonly activeStartTick: Tick;
  readonly activeEndTick: Tick;
  readonly endTick: Tick;
}

/**
 * [start, end) convention (COMBAT_SYSTEM §3.2):
 *  - windup occupies [startTick, activeStartTick)
 *  - active occupies [activeStartTick, activeEndTick), minimum 1 tick
 *  - recovery occupies [activeEndTick, endTick)
 */
export function computeActionTiming(skill: SkillDefinitionV1, startTick: Tick): ActionTiming {
  const windup = Math.max(0, Math.round(skill.phases.windupTicks));
  const active = Math.max(1, Math.round(skill.phases.activeTicks));
  const recovery = Math.max(0, Math.round(skill.phases.recoveryTicks));
  const activeStartTick = startTick + windup;
  const activeEndTick = activeStartTick + active;
  return {
    startTick,
    activeStartTick,
    activeEndTick,
    endTick: activeEndTick + recovery,
  };
}

const DEFAULT_STAGE_RULES: StageRules = {
  moveMultiplier: 1,
  allowRetarget: false,
  dodgeCancel: true,
  guardCancel: false,
  canStartOtherAction: false,
};

export function stageRulesFor(skill: SkillDefinitionV1, phase: ActionPhase): StageRules {
  const base: StageRules = {
    moveMultiplier: skill.movement.speedMultiplier,
    allowRetarget: skill.movement.allowRetarget && phase === 'windup',
    dodgeCancel: skill.movement.dodgeCancels,
    guardCancel: false,
    canStartOtherAction: phase === 'recovery',
  };
  const override = skill.stageOverrides?.[phase];
  return {
    moveMultiplier: override?.moveMultiplier ?? base.moveMultiplier,
    allowRetarget: override?.allowRetarget ?? base.allowRetarget,
    dodgeCancel: override?.dodgeCancel ?? base.dodgeCancel,
    guardCancel: override?.guardCancel ?? base.guardCancel,
    canStartOtherAction: override?.canStartOtherAction ?? base.canStartOtherAction,
  };
}

export function isDefaultStage(skill: SkillDefinitionV1, phase: ActionPhase): boolean {
  const rules = stageRulesFor(skill, phase);
  return (
    rules.moveMultiplier === DEFAULT_STAGE_RULES.moveMultiplier &&
    rules.canStartOtherAction === DEFAULT_STAGE_RULES.canStartOtherAction &&
    rules.dodgeCancel === DEFAULT_STAGE_RULES.dodgeCancel
  );
}
