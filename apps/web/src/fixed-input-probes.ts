import type { SimulationFrame } from './simulation-worker';

export const fixedInputLeadTicks = 6;
export const fixedInputTargetTick = (id: number) => 200 + (id - 1) * 12;

type InputAck = NonNullable<SimulationFrame['stageIvAudit']>['inputAcks'][number];
type Probe = {
  id: number;
  targetTick: number;
  direction: number;
  armedAtTick: number | null;
  keyAtMs: number | null;
  enqueuedAtMs: number | null;
  acknowledged: InputAck | null;
  observedAtMs: number | null;
  observationTick: number | null;
  submittedAtMs: number | null;
  overwrittenById: number | null;
};

/** Tracks trusted input dispatch separately from authoritative acknowledgement and presentation. */
export function createFixedInputProbes(count: number) {
  const probes: Probe[] = Array.from({ length: count }, (_, index) => {
    const id = index + 1;
    return { id, targetTick: fixedInputTargetTick(id), direction: id % 2 ? 1 : -1,
      armedAtTick: null, keyAtMs: null, enqueuedAtMs: null, acknowledged: null,
      observedAtMs: null, observationTick: null, submittedAtMs: null, overwrittenById: null };
  });
  let armed: Probe | undefined, active: Probe | undefined;
  return {
    arm(id: number, currentTick: number) {
      const probe = probes[id - 1];
      if (!probe || probe.armedAtTick !== null) return false;
      if (armed) armed.overwrittenById = id;
      probe.armedAtTick = currentTick;
      armed = probe;
      return true;
    },
    dispatch(keyAtMs: number, enqueuedAtMs: number) {
      const probe = armed;
      armed = undefined;
      if (!probe) return;
      probe.keyAtMs = keyAtMs;
      probe.enqueuedAtMs = enqueuedAtMs;
      return probe;
    },
    acknowledge(acknowledgements: readonly InputAck[]) {
      for (const ack of acknowledgements) {
        const probe = probes[ack.id - 1];
        if (!probe || probe.acknowledged) continue;
        if (active && active.observedAtMs === null) active.overwrittenById = probe.id;
        probe.acknowledged = ack;
        active = probe;
      }
    },
    observe(tick: number, direction: number, now: () => number) {
      if (!active || active.observedAtMs !== null || active.direction !== direction ||
          tick < active.acknowledged!.appliedTick) return;
      active.observationTick = tick;
      active.observedAtMs = now();
    },
    submit(now: () => number) {
      if (!active || active.observedAtMs === null || active.submittedAtMs !== null) return;
      active.submittedAtMs = now();
      if (active.acknowledged!.tick === active.targetTick &&
          active.acknowledged!.appliedTick === active.targetTick && active.keyAtMs !== null)
        return active.submittedAtMs - active.keyAtMs;
    },
    report() {
      return {
        planned: probes.length,
        armed: probes.filter(probe => probe.armedAtTick !== null).length,
        dispatched: probes.filter(probe => probe.keyAtMs !== null).length,
        acknowledged: probes.filter(probe => probe.acknowledged).length,
        lateAccepted: probes.filter(probe => probe.acknowledged && probe.acknowledged.tick > probe.targetTick).length,
        lateApplied: probes.filter(probe => probe.acknowledged && probe.acknowledged.appliedTick > probe.targetTick).length,
        unobserved: probes.filter(probe => probe.acknowledged && probe.observedAtMs === null).length,
        overwritten: probes.filter(probe => probe.overwrittenById !== null).length,
        submitted: probes.filter(probe => probe.submittedAtMs !== null).length,
        probes: probes.map(probe => ({
          ...probe,
          commandDeliveryMs: probe.acknowledged && probe.enqueuedAtMs !== null
            ? probe.acknowledged.receivedAtMs - probe.enqueuedAtMs : null,
          receiptToTickEndMs: probe.acknowledged
            ? probe.acknowledged.tickFinishedAtMs - probe.acknowledged.receivedAtMs : null,
          tickEndToPositionObservedMs: probe.acknowledged && probe.observedAtMs !== null
            ? probe.observedAtMs - probe.acknowledged.tickFinishedAtMs : null,
          positionObservedToSubmitMs: probe.submittedAtMs !== null && probe.observedAtMs !== null
            ? probe.submittedAtMs - probe.observedAtMs : null,
          inputToSubmitMs: probe.submittedAtMs !== null && probe.keyAtMs !== null
            ? probe.submittedAtMs - probe.keyAtMs : null,
        })),
      };
    },
  };
}
