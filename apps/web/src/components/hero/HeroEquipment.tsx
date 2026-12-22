import { useRef, useState } from 'react';
import type { HeroProgression, PlayerBuildV1, ResolvedBuild } from '@arpg/game-domain';
import { CATALOG } from '../../content';
import { ItemArt, SigilArt } from './HeroArt';
import { HeroFigure } from '../TouchArtwork';
import {
  classes,
  equip,
  getStats,
  itemChanges,
  weaponDetails,
  items,
  nameOf,
  describeOp,
  number,
  slots,
  slotNames,
  type GearSlot,
} from './hero-model';

const slotIcons = { weapon: 'arrow', armor: 'shield', charm: 'shard' } as const;

export function HeroEquipment({
  hero,
  build,
  stats,
  update,
}: {
  hero: HeroProgression;
  build: PlayerBuildV1;
  stats: ResolvedBuild | null;
  update: (patch: Partial<PlayerBuildV1>) => void;
}) {
  const [filter, setFilter] = useState<GearSlot | ''>('');
  const [selectedId, select] = useState('');
  const inspector = useRef<HTMLElement>(null);
  const pack = useRef<HTMLElement>(null);
  const equipment = build.equipmentIds ?? [];
  const equipped = (slot: GearSlot) => equipment.find((id) => items[id]?.slot === slot);
  const inventory = hero.inventory.filter((id) => !filter || items[id]?.slot === filter);
  const selected = inventory.includes(selectedId) ? selectedId : inventory[0];
  const item = selected ? items[selected] : undefined;
  const wearing = !!selected && equipment.includes(selected);
  const previous = item && equipped(item.slot);
  const locked = !!item && item.requiredLevel > hero.level;
  const preview =
    item && !locked && !wearing
      ? getStats({ ...build, equipmentIds: equip(build, item.slot, item.id) })
      : null;
  const changes = itemChanges(stats, preview);

  function inspect(id: string) {
    select(id);
    if (window.matchMedia('(max-width: 760px)').matches) {
      requestAnimationFrame(() => inspector.current?.scrollIntoView({ block: 'nearest' }));
    }
  }

  return (
    <div className="hero-equipment">
      <section className="hero-box hero-armory" aria-label="Надетые предметы">
        <div className="hero-section-head">
          <h2>Экипировка</h2>
          <span>
            {equipment.length} / {slots.length}
          </span>
        </div>
        <div className={`hero-figure ${build.classId}`}>
          <HeroFigure classId={build.classId} />
          <div className="hero-figure-name">{classes[build.classId] ?? build.classId}</div>
        </div>
        <div className="hero-slot-row">
          {slots.map((slot) => {
            const id = equipped(slot);
            return (
              <button
                key={slot}
                className="hero-gear-slot"
                aria-pressed={filter === slot}
                onClick={() => {
                  setFilter(slot);
                  if (id) inspect(id);
                  else {
                    select('');
                    if (window.matchMedia('(max-width: 760px)').matches)
                      requestAnimationFrame(() =>
                        pack.current?.scrollIntoView({ block: 'nearest' }),
                      );
                  }
                }}
              >
                {id ? (
                  <ItemArt id={id} />
                ) : (
                  <span className="hero-empty-slot">
                    <SigilArt name={slotIcons[slot]} />
                  </span>
                )}
                <span>{slotNames[slot]}</span>
                <small>{id ? nameOf(id, items[id]?.title) : 'Пусто'}</small>
              </button>
            );
          })}
        </div>
        {stats && (
          <dl className="hero-stats">
            {(
              [
                ['heart', 'Здоровье', stats.stats.maxHp],
                ['drop', 'Мана', stats.stats.maxMana],
                ['shield', 'Броня', stats.stats.armor],
                ['shard', 'Щит', stats.stats.energyShieldMax],
              ] as const
            ).map(([icon, label, value]) => (
              <div key={label}>
                <dt>
                  <SigilArt name={icon} />
                  {label}
                </dt>
                <dd>{number.format(value)}</dd>
              </div>
            ))}
          </dl>
        )}
      </section>

      <section className="hero-box hero-pack" ref={pack}>
        <div className="hero-section-head">
          <h2>Инвентарь</h2>
          <span>{hero.inventory.length}</span>
        </div>
        <div className="hero-chips" role="group" aria-label="Тип предметов">
          {(['', ...slots] as const).map((slot) => (
            <button key={slot} aria-pressed={filter === slot} onClick={() => setFilter(slot)}>
              {slot ? slotNames[slot] : 'Все'}
            </button>
          ))}
        </div>
        <div className="hero-item-grid">
          {inventory.map((id) => (
            <button
              className="hero-item-tile"
              key={id}
              aria-pressed={selected === id}
              onClick={() => inspect(id)}
            >
              <div className="hero-tile-image">
                <ItemArt id={id} />
                {equipment.includes(id) && <span className="hero-item-mark">Надето</span>}
                {(items[id]?.requiredLevel ?? 0) > hero.level && (
                  <span className="hero-item-mark">Ур. {items[id]?.requiredLevel}</span>
                )}
              </div>
              <span>{nameOf(id, items[id]?.title)}</span>
            </button>
          ))}
        </div>
        {!inventory.length && <p className="hero-muted">В этой категории пока пусто.</p>}
      </section>

      <aside className="hero-box hero-inspector" ref={inspector} aria-label="Сведения о предмете">
        {item ? (
          <>
            <header className="hero-inspect-title">
              <ItemArt id={item.id} />
              <div>
                <span>
                  {slotNames[item.slot]} · ур. {item.requiredLevel}
                </span>
                <h2>{nameOf(item.id, item.title)}</h2>
              </div>
            </header>
            <ul className="hero-effects">
              {item.ops.map((op, i) => (
                <li key={i}>{describeOp(op)}</li>
              ))}
              {item.basicSkillId && (
                <li>
                  Базовая атака ·{' '}
                  {nameOf(item.basicSkillId, CATALOG.skills[item.basicSkillId]?.title)}
                </li>
              )}
              {item.basicSkillId && weaponDetails[item.basicSkillId] && (
                <li>{weaponDetails[item.basicSkillId]}</li>
              )}
              {item.id === 'charm.focus' && <li>Преобразует классовый ресурс</li>}
              {!item.ops.length && !item.basicSkillId && <li>{item.description}</li>}
            </ul>
            <div className="hero-comparison">
              <h3>В этом слоте</h3>
              <p>{previous ? nameOf(previous, items[previous]?.title) : 'Пусто'}</p>
              {changes.length > 0 && (
                <dl>
                  {changes.map((entry) => (
                    <div className="hero-stat-delta" key={entry.label}>
                      <dt>{entry.label}</dt>
                      <dd className={entry.positive ? 'gain' : 'loss'}>
                        {entry.value}
                        <small>{entry.comparison}</small>
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
              {stats && preview && stats.basicSkillId !== preview.basicSkillId && (
                <p className="hero-muted">
                  Базовая атака станет «{nameOf(preview.basicSkillId, preview.basicSkill.title)}».
                </p>
              )}
              {stats && preview && stats.convertsResources !== preview.convertsResources && (
                <p className="hero-muted">
                  {preview.convertsResources
                    ? 'Добавит преобразование классового ресурса.'
                    : 'Снимет преобразование классового ресурса.'}
                </p>
              )}
            </div>
            {locked && <p className="hero-muted">Доступно с {item.requiredLevel}-го уровня.</p>}
            <button
              className={wearing ? undefined : 'primary'}
              disabled={locked}
              onClick={() =>
                update({ equipmentIds: equip(build, item.slot, wearing ? undefined : item.id) })
              }
            >
              {wearing ? 'Снять' : 'Надеть'}
            </button>
          </>
        ) : (
          <p className="hero-muted">
            {selected ? 'Не удалось загрузить описание предмета.' : 'Выберите предмет в инвентаре.'}
          </p>
        )}
      </aside>
    </div>
  );
}
