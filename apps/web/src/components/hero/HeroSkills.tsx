import { useRef, useState } from 'react';
import {
  modifierTargets,
  validateBuild,
  type PlayerBuildV1,
  type ResolvedBuild,
} from '@arpg/game-domain';
import { CATALOG } from '../../content';
import { SkillArt, SigilArt } from './HeroArt';
import {
  weaponDetails,
  activeSkills,
  describeOp,
  getStats,
  nameOf,
  number,
  spentPoints,
} from './hero-model';

const effects: Record<string, string> = {
  'knight.cleave': 'Шаг в сторону прицела и широкий взмах с кровотечением.',
  'knight.verdict':
    'Отбрасывает врагов и сбивает стойку. Начните Приговор в течение 0,5 с после парирования. Первый ответ быстрее и наносит на 25% больше урона.',
  'knight.whirl':
    'Тратит 18 решимости, чтобы ударить всех врагов вокруг. Базовое попадание даёт 6 решимости.',
  'witch.blood_sigil':
    'Печать ставит по метке каждые 0,5 с, пока враг в круге. Максимум три. Ставьте её на пути врагов.',
  'witch.abyss_detonation':
    'Бьёт по области. Ближайший к точке прицела отмеченный враг взрывается даже при гибели. Каждая из трёх меток добавляет 24 базового урона по области.',
  'witch.summon_wisp': 'Призывает огонька, который атакует противников.',
  'druid.entangling_roots': 'Выращивает корни в выбранной области, мешая движению врагов.',
  'druid.form_bear':
    'На 10 с снижает входящий урон на 30%, скорость движения на 15%. Удары лапой отбрасывают врагов. Корни доступны в этом облике.',
  'druid.form_wolf':
    'На 10 с повышает скорость движения на 25%. Быстрые укусы дают заряд для Корней.',
  'ranger.shrapnel_volley':
    'Веер стрел. Каждая цель получает не более одного прямого попадания за весь залп.',
  'ranger.pinning_arrow':
    'Пробивает до трёх целей на линии. Снижает скорость движения на 65% на 1,5 с. Враги могут атаковать.',
  'ranger.spear_sweep':
    'Отбрасывает до четырёх врагов и вызывает кровотечение. С копьём охват 360°, с другим оружием 200°.',
};
const supports = Object.values(CATALOG.modifiers).filter((mod) => mod.kind === 'skill');
const indices = [0, 1, 2] as const;
const resourceNames = {
  essence: 'Эссенция',
  focus: 'Фокус',
  resolve: 'Решимость',
  primalCharge: 'Первобытный заряд',
};

export function HeroSkills({
  build,
  stats,
  update,
}: {
  build: PlayerBuildV1;
  stats: ResolvedBuild | null;
  update: (patch: Partial<PlayerBuildV1>) => void;
}) {
  const [slot, setSlot] = useState<(typeof indices)[number]>(0);
  const [id, setId] = useState(build.skillIds[0]);
  const inspector = useRef<HTMLElement>(null);
  const skill = CATALOG.skills[id];
  const occupied = build.skillIds.indexOf(id);
  const skillIds = [...build.skillIds] as [string, string, string];
  if (occupied >= 0 && occupied !== slot) skillIds[occupied] = skillIds[slot];
  skillIds[slot] = id;
  const candidate = { ...build, skillIds };
  const resolvedSkill = getStats(candidate)?.skills[slot] ?? skill;
  const issue = validateBuild(CATALOG, candidate).find((d) => d.path === `/skillIds/${slot}`);
  const available = build.level * 2 - spentPoints(build);
  const manaGain = stats?.basicSkill.effects.find(
    (e) => e.kind === 'grantResource' && e.resource === 'mana',
  );
  const isCurrent = occupied === slot;

  return (
    <div className="hero-skills">
      <section className="hero-box hero-skill-loadout">
        <div className="hero-section-head">
          <h2>Панель навыков</h2>
        </div>
        <div className="hero-skill-slots" role="group" aria-label="Ячейки активных навыков">
          {indices.map((index) => {
            const id = build.skillIds[index];
            return (
              <button
                key={index}
                aria-pressed={slot === index}
                onClick={() => {
                  setSlot(index);
                  setId(id);
                }}
              >
                <SkillArt id={id} />
                <kbd>{index + 1}</kbd>
                <span>{nameOf(id, CATALOG.skills[id]?.title)}</span>
              </button>
            );
          })}
        </div>
        {stats && (
          <p className="hero-basic hero-muted">
            Базовая атака <strong>{nameOf(stats.basicSkillId, stats.basicSkill.title)}</strong>
            {weaponDetails[stats.basicSkillId] && (
              <>
                <br />
                {weaponDetails[stats.basicSkillId]}
              </>
            )}
            {manaGain?.kind === 'grantResource' && (
              <>
                <br />
                Бесплатная атака. Мана за попадание +{manaGain.amount}.
              </>
            )}
          </p>
        )}
        <details className="hero-supports">
          <summary>
            Модификаторы <span>{build.modifierIds.length} / 3</span>
          </summary>
          <p className="hero-muted">
            Свободно очков {available}. Под каждым эффектом указаны подходящие навыки.
          </p>
          {supports.map((mod) => {
            const targets = modifierTargets(CATALOG, build, mod.id);
            const enabled = build.modifierIds.includes(mod.id);
            const blocked =
              !enabled &&
              (!targets.length || build.modifierIds.length >= 3 || mod.budgetCost > available);
            return (
              <button
                key={mod.id}
                aria-pressed={enabled}
                disabled={blocked}
                onClick={() =>
                  update({
                    modifierIds: enabled
                      ? build.modifierIds.filter((id) => id !== mod.id)
                      : [...build.modifierIds, mod.id],
                  })
                }
              >
                <SigilArt name="shard" />
                <span>
                  <strong>{nameOf(mod.id, mod.title)}</strong>
                  <small>
                    {mod.ops.length
                      ? mod.ops.map(describeOp).join(' · ')
                      : 'Преобразует классовый ресурс'}
                  </small>
                  <small>
                    {targets.length
                      ? targets.map((s) => nameOf(s.id, s.title)).join(' · ')
                      : 'Нет подходящих навыков в наборе'}
                  </small>
                </span>
                <span>{mod.budgetCost} очк.</span>
              </button>
            );
          })}
        </details>
      </section>
      <section className="hero-box hero-skill-library">
        <div className="hero-section-head">
          <h2>Доступные навыки</h2>
          <span>Ячейка {slot + 1}</span>
        </div>
        <div className="hero-skill-grid">
          {activeSkills.map((entry) => {
            const index = build.skillIds.indexOf(entry.id);
            return (
              <button
                key={entry.id}
                aria-pressed={id === entry.id}
                onClick={() => {
                  setId(entry.id);
                  if (window.matchMedia('(max-width: 760px)').matches)
                    requestAnimationFrame(() =>
                      inspector.current?.scrollIntoView({ block: 'nearest' }),
                    );
                }}
              >
                <SkillArt id={entry.id} />
                <span>{nameOf(entry.id, entry.title)}</span>
                {index >= 0 && <kbd>{index + 1}</kbd>}
              </button>
            );
          })}
        </div>
      </section>
      <aside className="hero-box hero-inspector" ref={inspector} aria-label="Сведения о навыке">
        {resolvedSkill && (
          <>
            <header className="hero-inspect-title">
              <SkillArt id={id} />
              <div>
                <span>Ячейка {slot + 1}</span>
                <h2>{nameOf(id, resolvedSkill.title)}</h2>
              </div>
            </header>
            {effects[id] && <p>{effects[id]}</p>}
            <dl className="hero-comparison">
              <div>
                <dt>Мана</dt>
                <dd>{resolvedSkill.cost.mana ?? 0}</dd>
              </div>
              {!!resolvedSkill.cost.secondary && (
                <div>
                  <dt>
                    {resolvedSkill.secondaryResource
                      ? resourceNames[resolvedSkill.secondaryResource]
                      : 'Ресурс'}
                  </dt>
                  <dd>{resolvedSkill.cost.secondary}</dd>
                </div>
              )}
              <div>
                <dt>Перезарядка</dt>
                <dd>{number.format(resolvedSkill.cooldownTicks / 60)} с</dd>
              </div>
            </dl>
            {issue && (
              <p className="hero-warning">
                {issue.code === 'RESOURCE_GENERATION_UNSATISFIED'
                  ? 'Для этого расхода может понадобиться «Слияние», «Зверь внутри» или Призматический фокус.'
                  : issue.code === 'RESOURCE_COST_UNSATISFIED'
                    ? 'Герою может не хватить запаса маны.'
                    : issue.message}
              </p>
            )}
            <button
              className="primary"
              disabled={isCurrent || issue?.severity === 'error'}
              onClick={() => update({ skillIds })}
            >
              {isCurrent
                ? 'Уже в ячейке'
                : occupied >= 0
                  ? `Поменять с ячейкой ${occupied + 1}`
                  : 'Поставить навык'}
            </button>
          </>
        )}
      </aside>
    </div>
  );
}
