import { describe, expect, it } from 'vitest';
import { classify, runTactic } from '../../scripts/gameplay-tactics';

describe('offline combat tactics', () => {
  it('verifies successful defenses rather than counting button presses', () => {
    expect(runTactic('parry').parries).toBeGreaterThan(0);
    expect(runTactic('guard').blocked).toBeGreaterThan(0);
    expect(runTactic('dodge').avoids).toBeGreaterThan(0);
  });
  it.each(['bear', 'wolf'] as const)('reaches %s using the standard starting build', (form) => {
    const run = runTactic(form);
    expect(run.forms.some((e) => e.form === form)).toBe(true);
    expect(run.attacks.some((e) => e.actionId === 'druid.form_' + form)).toBe(true);
  });
  it('distinguishes held melee from ranged openings and records a resolved combo', () => {
    const melee = runTactic('close'),
      ranged = runTactic('range');
    expect(melee.held).toBeGreaterThan(1);
    expect(melee.attacks[0]?.distance).toBeLessThanOrEqual(2);
    expect(ranged.attacks[0]?.distance).toBeGreaterThan(5);
    expect(runTactic('combo').comboEvents).toContainEqual(
      expect.objectContaining({ comboId: 'combo.blood_mark_detonation' }),
    );
  });
  it('reports the obstruction and destination of a reproducible stalled approach', () => {
    const run = runTactic('barrier');
    expect(run.outcome).toBe('suspected-nav-stall');
    expect(run.end).toMatchObject({
      target: 'cloister-waypoint',
      barrier: 'placement:cloister-column-west',
    });
    expect(run.end.distance).toBeGreaterThan(0);
    expect(run.deaths).toBe(0);
    expect(runTactic('barrier').stateHash).toBe(run.stateHash);
  });
  it('does not infer a wall from a death, silence, or a brief stop', () => {
    expect(classify('defeat', 500, 'mob', 0, 'wall', true)).toBe('defeat');
    expect(classify(null, 500, 'mob', 0, null, true)).toBe('no-contact');
    expect(classify(null, 500, null, 0, null, true)).toBe('no-target');
    expect(classify(null, 80, 'mob', 0, 'wall', true)).toBe('time-limit');
    expect(classify(null, 500, 'mob', 2, 'wall', true)).toBe('no-contact');
  });
});
