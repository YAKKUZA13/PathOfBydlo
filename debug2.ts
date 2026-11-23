import { makeSim } from './packages/game-simulation/test/helpers';
import { spawnMobEntity } from './packages/game-simulation/src/state';

const sim = makeSim();
sim.debug.teleportPlayer(0,0);
sim.debug.setPlayerResource(90,60);
const world = sim.debug.world();
const mob = spawnMobEntity(world,'ash-stalker','test',2,0);
if (mob.ai) mob.ai.nextDecisionTick = 1000000;
mob.hp = 400; mob.maxHp = 400;
sim.debug.applyStatus(mob.id,'bloodMark',2,240);
console.log('statuses', mob.statuses);
sim.enqueue({kind:'aim',tick:0,actorId:'player',target:{kind:'worldPoint',value:{x:2,z:0}}});
sim.enqueue({kind:'action-start',tick:0,actorId:'player',actionId:'witch.abyss_detonation'});
for (let i=0;i<27;i++){
  const r = sim.step();
  const interesting = r.events.filter(e=>['ActionStarted','ActionActivated','HitResolved','ComboTriggered','DamageDealt','ActionCancelled'].includes(e.kind));
  if (interesting.length) console.log(i, JSON.stringify(interesting));
}
console.log('mob hp', mob.hp, 'statuses', mob.statuses, 'player action', sim.debug.player().action?.skillId);
console.log('records', [...world.actionRecords.entries()]);
console.log('all combos', world.catalog.combos.length, world.catalog.combos[0]?.sourceSkillId);
