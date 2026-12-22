import type { ReactNode } from 'react';
import type { KeyBindings } from '@arpg/game-client';
import { feedbackKey, type Feedback } from '../combatFeedback';
import {
  BOSS_STAGGER_DEFAULTS,
  SIM_HZ,
  type FrameSnapshot,
  type ResolvedBuild,
} from '@arpg/game-domain';
import type { PlayMode } from '../views/Play';
import { CATALOG } from '../content';
import { HeroPortrait, TouchIcon } from './TouchArtwork';
import { SigilArt, SkillArt } from './hero/HeroArt';
import { combatSkillName, keycap, shortSkillName, skillReadiness } from './combatHud';

const heroNames: Record<string, string> = {
  witch: 'Ведьма',
  druid: 'Друид',
  ranger: 'Следопыт',
  knight: 'Рыцарь',
};
const resourceNames: Record<string, string> = {
  essence: 'Эссенция',
  primalCharge: 'Заряд',
  focus: 'Фокус',
  resolve: 'Решимость',
};
const bossNames: Record<string, string> = {
  'chaos-construct': 'Конструкт Хаоса',
  'bone-tyrant': 'Костяной тиран',
  'frost-warden': 'Ледяной страж',
  'ember-widow': 'Пепельная вдова',
};
const conditions = {
  burning: ['Горение', 'flame'],
  chilled: ['Охлаждение', 'shard'],
  frozen: ['Заморозка', 'shard'],
  shocked: ['Шок', 'star'],
  corrupted: ['Порча', 'star'],
  bleeding: ['Кровотечение', 'drop'],
  bloodMark: ['Кровавая метка', 'drop'],
  voidExposure: ['Уязвимость к Бездне', 'circle'],
  entangled: ['Опутывание', 'roots'],
  poisoned: ['Отравление', 'drop'],
  wounded: ['Рана', 'heart'],
} as const;
const skillSlots = ['skill1', 'skill2', 'skill3'] as const;

export function Hud({
  feedback = [],
  snapshot,
  build,
  mode,
  location,
  floorHint,
  paused,
  banner,
  bindings,
  onOverview,
  onPause,
  onHeal,
  onAction,
  touch = false,
  hint,
}: {
  feedback?: readonly Feedback[];
  snapshot: FrameSnapshot;
  build: ResolvedBuild;
  mode: PlayMode;
  location?: string;
  floorHint?: string;
  paused: boolean;
  banner: string | null;
  bindings: KeyBindings;
  onOverview?: () => void;
  onPause: () => void;
  onHeal: () => void;
  onAction: (action: 'basic' | (typeof skillSlots)[number] | 'dodge') => void;
  touch?: boolean;
  hint?: ReactNode;
}) {
  const p = snapshot.entities.find((e) => e.kind === 'player');
  if (!p) return null;
  const boss = snapshot.entities.find((e) => e.kind === 'boss' && e.hp > 0);
  const breakTick = boss?.boss?.shieldBreakTick;
  const breakLeft = breakTick === undefined ? 0 : Math.max(0, breakTick + SIM_HZ - snapshot.tick);
  const stagger = boss?.boss?.staggeredTicksRemaining ?? 0;
  const marks = (
    [
      'bloodMark',
      'voidExposure',
      'shocked',
      'wounded',
      'poisoned',
      'burning',
      'bleeding',
      'chilled',
      'entangled',
    ] as const
  )
    .filter((id) => boss?.statusStacks[id])
    .slice(0, 3);
  const pin = build.skills.find((s) => s.id === 'ranger.pinning_arrow');
  const wolf = build.skills.some((s) => s.id === 'druid.form_wolf');
  const bear = build.skills.some((s) => s.id === 'druid.form_bear');
  const formTime =
    p.formUntilTick === undefined
      ? null
      : Math.ceil((Math.max(0, p.formUntilTick - snapshot.tick) * 10) / SIM_HZ) / 10;
  const verdict = build.skills.find((s) => s.id === 'knight.verdict');
  const burst = build.skills.find((s) => s.id === 'witch.abyss_detonation');
  const casting = burst && p.action?.actionId === burst.id ? p.action : undefined;
  const showBurst =
    burst && (casting || snapshot.entities.some((e) => e.hp > 0 && e.statusStacks?.bloodMark));
  const secondary = resourceNames[build.secondaryResource] ?? 'Ресурс';
  const bars = [
    ['Здоровье', p.hp, p.maxHp, 'hp'],
    ['Мана', p.mana, p.maxMana, 'mana'],
    [secondary, p.secondary, p.maxSecondary, 'secondary'],
    ['Щит', p.energyShield, p.energyShieldMax, 'shield'],
  ] as const;
  const heroName = p.form
    ? { bear: 'Медведь', wolf: 'Волк' }[p.form]
    : (heroNames[build.classId] ?? build.classId);
  const runMode = snapshot.expedition
    ? 'Экспедиция'
    : mode === 'ranked'
      ? 'Забег'
      : mode === 'playtest'
        ? 'Проверка карты'
        : 'Тренировка';
  const healCharges = p.healCharges ?? 0;
  const healDisabled = healCharges <= 0 || p.hp >= p.maxHp || p.hp <= 0;
  const basicId = p.form ? `druid.basic_${p.form}` : build.basicSkillId;
  const basicName = combatSkillName(basicId, build.basicSkill.title);
  const objective =
    floorHint ??
    (snapshot.exploration && !boss && !snapshot.outcome
      ? snapshot.exploration.requiredGroupsRemaining > 0
        ? `Зачистите двор · ${snapshot.exploration.requiredGroupsRemaining}`
        : 'Ворота открыты'
      : undefined);
  const bonus = Math.min(3, snapshot.runBonuses?.length ?? 0) * 5;

  return (
    <div className={`hud ${touch ? 'touch-hud' : ''}`} inert={paused || Boolean(snapshot.outcome)}>
      <div className="hud-player" aria-label="Состояние героя">
        <HeroPortrait classId={build.classId} form={p.form} />
        <div className="hud-vitals">
          <div className="hud-hero-name">
            {heroName} <span>ур. {build.stats.level}</span>
          </div>
          {bars
            .filter((bar) => bar[2] > 0)
            .map(([name, value, max, id]) => (
              <div className={`resource-bar ${id}`} key={id}>
                <span>{name}</span>
                <meter aria-label={name} value={value} min={0} max={max} />
                <b>
                  {Math.ceil(value)} / {Math.ceil(max)}
                </b>
              </div>
            ))}
        </div>
        {!touch && (
          <button className="hud-heal" onClick={onHeal} disabled={healDisabled}>
            <TouchIcon name="heal" />
            <span>
              Лечение <b>{healCharges}</b>
            </span>
            <kbd>{keycap(bindings.heal)}</kbd>
          </button>
        )}
        {pin && (
          <div className="hud-pin">
            <strong>Стрела · до {pin.hit?.maxTargets} целей</strong>
            <span>
              Мана {pin.cost.mana} · {secondary} {pin.cost.secondary}
            </span>
            <span>Скорость −65% · 1,5 с</span>
          </div>
        )}
        {(wolf || bear || p.form) && (
          <div className="hud-form" data-expiring={formTime !== null && formTime <= 2}>
            {p.form ? (
              <>
                <strong>
                  {heroName}{' '}
                  {formTime !== null && '· ' + formTime.toFixed(1).replace('.', ',') + ' с'}
                </strong>
                <span>{p.form === 'wolf' ? 'Скорость +25%' : 'Входящий урон −30%'}</span>
              </>
            ) : (
              <>
                {wolf && <span>Волк · скорость +25%</span>}
                {bear && <span>Медведь · урон по вам −30%</span>}
              </>
            )}
          </div>
        )}
        {verdict && (p.counterUntilTick !== undefined || p.action?.counter) && (
          <div className="hud-counter">
            <strong>{p.action?.counter ? 'Контрудар' : 'Парирование'}</strong>
            <span>
              {p.action?.counter
                ? 'Приговор +25%'
                : skillReadiness(verdict, p).reason ||
                  'Приговор · ' +
                    (((p.counterUntilTick ?? snapshot.tick) - snapshot.tick) / SIM_HZ)
                      .toFixed(2)
                      .replace('.', ',') +
                    ' с'}
            </span>
          </div>
        )}
        {showBurst && burst && (
          <div className="hud-detonation">
            <strong>
              Взрыв ·{' '}
              {casting
                ? snapshot.tick < casting.activeStartTick
                  ? 'через ' +
                    ((casting.activeStartTick - snapshot.tick) / SIM_HZ)
                      .toFixed(2)
                      .replace('.', ',') +
                    ' с'
                  : 'удар'
                : skillReadiness(burst, p).reason || 'готов'}
            </strong>
            <span>
              Мана {burst.cost.mana} · {secondary} {burst.cost.secondary}
            </span>
          </div>
        )}
        {p.statusIds.length > 0 && (
          <div className="status-list">
            {p.statusIds.map((id) => {
              const style = conditions[id as keyof typeof conditions];
              const count = p.statusStacks[id] ?? 0;
              return (
                <span key={id} data-condition={id}>
                  <SigilArt name={style?.[1] ?? 'circle'} />
                  {style?.[0] ?? CATALOG.statuses[id]?.title ?? id}
                  {count > 1 && <b>×{count}</b>}
                </span>
              );
            })}
          </div>
        )}
        {touch && (banner || hint) && (
          <div className="touch-notices">
            {banner && <div role="status">{banner}</div>}
            {hint}
          </div>
        )}
      </div>
      <div className="hud-run">
        <div className="hud-run-info">
          {location && (
            <strong className="hud-location" title={location}>
              {location}
            </strong>
          )}
          <div className="hud-run-caption">
            <span className="hud-run-mode">{runMode}</span>
            <span className="hud-attempts">Попытки {snapshot.attemptsRemaining} / 3</span>
            {bonus > 0 && <span className="hud-run-bonus">Урон +{bonus}%</span>}
          </div>
          {objective && (
            <span className="hud-objective" role="status">
              {objective}
            </span>
          )}
        </div>
        <div className={touch ? 'touch-toolbar' : 'hud-toolbar'}>
          {touch && (
            <button
              aria-label={`Лечение, зарядов ${healCharges}`}
              title="Лечение"
              onClick={onHeal}
              disabled={healDisabled}
            >
              <TouchIcon name="heal" />
              <b>{healCharges}</b>
            </button>
          )}
          {onOverview && (
            <button aria-label="Обзор ярусов" title="Обзор ярусов (M)" onClick={onOverview}>
              <svg
                width="22"
                height="22"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                aria-hidden="true"
              >
                <path d="M2 7 12 2 22 7 12 12Z M2 12 12 17 22 12 M2 17 12 22 22 17" />
              </svg>
            </button>
          )}
          <button aria-label={paused ? 'Продолжить' : 'Пауза'} title="Пауза" onClick={onPause}>
            <TouchIcon name="pause" />
          </button>
        </div>
      </div>
      {boss && (
        <div className="hud-boss">
          <header>
            <strong>
              {bossNames[boss.archetypeId] ??
                CATALOG.bosses[boss.archetypeId]?.title ??
                boss.archetypeId}
            </strong>
            <span>
              {boss.action?.actionId === 'frost-warden.skill.beam_sweep' &&
              snapshot.tick < boss.action.activeStartTick
                ? 'Луч ×1 · '
                : ''}
              {boss.action?.actionId === 'bone-tyrant.skill.arc_slam' &&
              snapshot.tick < boss.action.activeStartTick
                ? 'Замах · '
                : ''}
              Фаза {boss.boss?.phase ?? 1}
            </span>
          </header>
          <div className="hud-boss-health">
            <meter aria-label="Здоровье босса" value={boss.hp} max={boss.maxHp} />
            <b>
              {Math.ceil(boss.hp)} / {boss.maxHp}
            </b>
          </div>
          {boss.energyShieldMax > 0 && (
            <div className="hud-boss-health hud-boss-shield">
              <meter aria-label="Щит босса" value={boss.energyShield} max={boss.energyShieldMax} />
              <b>
                {boss.energyShield > 0
                  ? `Щит ${boss.energyShield.toLocaleString('ru-RU', { maximumFractionDigits: 1 })} / ${boss.energyShieldMax}`
                  : breakLeft > 0
                    ? `Щит пробит · Ответ ${(Math.ceil((breakLeft * 10) / SIM_HZ) / 10).toFixed(1).replace('.', ',')} с`
                    : 'Щит пробит'}
              </b>
            </div>
          )}
          {boss.boss &&
            (stagger > 0 ? (
              <strong className="hud-vulnerable">
                Оглушён · {(Math.ceil((stagger * 10) / SIM_HZ) / 10).toFixed(1).replace('.', ',')} с
                · урон +{Math.round((BOSS_STAGGER_DEFAULTS.damageTakenMultiplier - 1) * 100)}%
              </strong>
            ) : (
              <div className="hud-poise">
                Стойка
                <progress
                  aria-label="До оглушения босса"
                  value={boss.boss.staggerCurrent}
                  max={boss.boss.staggerThreshold}
                />
              </div>
            ))}
          {marks.length > 0 && (
            <div className="hud-boss-marks">
              {marks.map((id) => (
                <span key={id}>
                  {conditions[id][0]} ×{boss.statusStacks[id]}
                  {id === 'bloodMark' && ' / 3'}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
      {feedback.length > 0 && (
        <div className="hud-feedback">
          {feedback.map((item) => (
            <span key={feedbackKey(item)} data-cue={item.cue}>
              {item.text}
            </span>
          ))}
        </div>
      )}
      {banner && !touch && (
        <div className="hud-banner" role="status">
          {banner}
        </div>
      )}
      {!touch && (
        <div className="hud-actions" aria-label="Боевые навыки">
          <button
            onClick={() => onAction('basic')}
            aria-label={basicName}
            title={`${basicName} · восстанавливает ресурс`}
          >
            <SkillArt id={basicId} />
            <kbd>{keycap(bindings.basic)}</kbd>
            <span>{shortSkillName(basicId, basicName)}</span>
          </button>
          {skillSlots.map((slot, i) => {
            const skill = build.skills[i];
            if (!skill) return null;
            const state = skillReadiness(skill, p);
            const name = combatSkillName(skill.id, skill.title);
            const costs = [
              skill.cost.mana && `мана ${skill.cost.mana}`,
              skill.cost.secondary && `${secondary.toLowerCase()} ${skill.cost.secondary}`,
            ].filter(Boolean);
            return (
              <button
                key={slot}
                aria-label={state.reason ? `${name} · ${state.reason}` : name}
                data-state={
                  state.cooldown > 0 ? 'cooldown' : state.affordable ? 'ready' : 'unaffordable'
                }
                title={[name, ...costs, state.reason].filter(Boolean).join(' · ')}
                disabled={!state.available}
                onClick={() => onAction(slot)}
              >
                <SkillArt id={skill.id} />
                <kbd>{keycap(bindings[slot])}</kbd>
                <span>{shortSkillName(skill.id, name)}</span>
                {state.cooldown > 0 && <b className="hud-cooldown">{state.countdown}</b>}
              </button>
            );
          })}
          <button onClick={() => onAction('dodge')} title="Перекат">
            <span className="hud-action-art">
              <TouchIcon name="dodge" />
            </span>
            <kbd>{keycap(bindings.dodge)}</kbd>
            <span>Перекат</span>
          </button>
        </div>
      )}
    </div>
  );
}
