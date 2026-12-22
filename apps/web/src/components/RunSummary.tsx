import type { AvoidanceClass } from '@arpg/game-domain';
import type { RunResultDto } from '@arpg/game-protocol';
import { CATALOG } from '../content';
import { enemyNames } from './combatHud';

const attacks: Record<string, string> = {
  'mob.ash_stalker_claw': 'Пепельные когти',
  'mob.crypt_channeler_bolt': 'Снаряд крипты',
  arc_slam: 'Удар по дуге',
  sector_slam: 'Удар по дуге',
  void_burst: 'Взрыв Бездны',
  radial_shards: 'Кольцо осколков',
  miasma: 'Миазма',
  beam_sweep: 'Луч',
  aimed_volley: 'Прицельный залп',
  crush: 'Обрушение',
  nova: 'Вспышка Хаоса',
  rupture: 'Разлом',
};

const effects: Record<string, string> = {
  burning: 'Горение',
  bleeding: 'Кровотечение',
  corrupted: 'Порча',
  poisoned: 'Отравление',
};

const counters: Record<AvoidanceClass, string> = {
  dodgeableProjectile: 'Шагните в сторону или сделайте перекат в момент контакта.',
  dodgeableStrike: 'Выйдите из подсвеченной зоны или сделайте перекат в момент удара.',
  groundHazard: 'Выйдите за край круга до взрыва. Перекат внутри зоны не защитит.',
  persistentArea: 'Покиньте зону до следующего импульса. Перекат внутри зоны не защитит.',
  undodgeable: 'Заранее выйдите из зоны удара. Перекат не защитит.',
};

export function RunSummary({ result }: { result: RunResultDto }) {
  const { defeatSource: cause, progression, rewards } = result;
  if (result.outcome === 'defeat') {
    if (!cause) return <p>Источник последнего удара не зафиксирован.</p>;
    const enemy =
      enemyNames[cause.archetypeId] ??
      CATALOG.mobs[cause.archetypeId]?.title ??
      CATALOG.bosses[cause.archetypeId]?.title ??
      'Противник';
    const nameKey = CATALOG.bosses[cause.archetypeId]
      ? cause.skillId.split('.').at(-1)!
      : cause.skillId;
    const attack = attacks[nameKey] ?? CATALOG.skills[cause.skillId]?.title ?? 'Атака';
    return (
      <section className="run-summary">
        <strong>Последний урон</strong>
        <p>
          {enemy} · {attack}
        </p>
        {cause.statusId && (
          <p>{effects[cause.statusId] ?? 'Эффект'} продолжает наносить урон после попадания.</p>
        )}
        <strong>В следующей попытке</strong>
        <p>{counters[cause.avoidance]}</p>
      </section>
    );
  }
  if (!progression && !rewards.length) return null;
  return (
    <section className="run-summary">
      {progression && (
        <>
          <strong>Опыт героя +{progression.baseXp + progression.detourXp}</strong>
          {progression.detourXp > 0 && <p>Из них за обход +{progression.detourXp}</p>}
          <p>{progression.key ? 'Получен ключ карты' : 'Ключ карты уже получен'}</p>
        </>
      )}
      {rewards.map((r) => (
        <p key={r.rewardId}>Награда · {r.title}</p>
      ))}
      {progression && !rewards.length && <p>Новых косметических наград нет</p>}
    </section>
  );
}
