import { makeSim } from './packages/game-simulation/test/helpers';
import { resolveHitAttempt } from './packages/game-simulation/src/combat';
import { spawnMobEntity } from './packages/game-simulation/src/state';

const sim = makeSim();
const world = sim.debug.world();
const player = sim.debug.player();
console.log('player hp', player.hp, player.maxHp, 'shield', player.energyShield, 'armor', player.armor);
const mob = spawnMobEntity(world, 'ash-stalker', 'test', 2, 0);
const attempt = { sourceId: mob.id, targetId: player.id, actionInstanceId: 'test-action', skillId: 'mob.ash_stalker_claw', hitSequence: 1, damage: [{type:'physical',baseAmount:30,tags:[]}], avoidance:'dodgeableStrike', blockable:true, parryable:true, staggerPower:0, knockbackDistance:0, hitPoint:{x:0,z:0}, damageMultiplier:1, critChance:0, critMultiplier:1.5 } as any;
resolveHitAttempt(world, attempt);
console.log('after hit', player.hp, player.energyShield, 'events', world.events.length);
resolveHitAttempt(world, attempt);
console.log('after dup', player.hp, player.energyShield, 'events', world.events.length);

const sim2 = makeSim();
const w2 = sim2.debug.world();
const p2 = sim2.debug.player();
p2.hp = 40; p2.energyShield = 0;
const m2 = spawnMobEntity(w2, 'ash-stalker', 'test', 2, 0);
const a2 = { ...attempt, sourceId: m2.id, targetId: p2.id, hitSequence: 7 };
resolveHitAttempt(w2, a2);
console.log('p2 hp after first', p2.hp, 'dead', p2.dead, 'pending', [...w2.pendingDeaths]);
resolveHitAttempt(w2, { ...a2, hitSequence: 8 });
console.log('p2 hp after second', p2.hp, 'dead', p2.dead, 'pending', [...w2.pendingDeaths]);
sim2.step();
console.log('attempts', w2.attemptsRemaining, 'outcome', w2.outcome, 'events', w2.events.map(e=>e.kind));
