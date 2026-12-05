import type { ReactNode } from 'react';
import type { FrameSnapshot, ResolvedBuild } from '@arpg/game-domain';
import type { PlayMode } from '../views/Play';
import { HeroPortrait, TouchIcon } from './TouchArtwork';
import { skillName } from '../content';

const heroNames: Record<string, string> = {
  witch: 'Ведьма',
  druid: 'Друид',
  ranger: 'Следопыт',
};
export function Hud({
  snapshot,
  build,
  mode,
  paused,
  banner,
  onPause,
  onHeal,
  onAction,
  touch = false,
  hint,
}: {
  snapshot: FrameSnapshot;
  build: ResolvedBuild;
  mode: PlayMode;
  paused: boolean;
  banner: string | null;
  onPause: () => void;
  onHeal: () => void;
  onAction?: (action: 'basic' | 'skill1' | 'skill2' | 'skill3' | 'dodge') => void;
  touch?: boolean;
  hint?: ReactNode;
}) {
  const p = snapshot.entities.find((e) => e.kind === 'player'),
    boss = snapshot.entities.find((e) => e.kind === 'boss');
  if (!p) return null;
  const bars = [
    ['Здоровье', p.hp, p.maxHp, 'hp'],
    ['Мана', p.mana, p.maxMana, 'mana'],
    ['Ресурс', p.secondary, p.maxSecondary, 'secondary'],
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
  const basicName = p.form ? skillName(`druid.basic_${p.form}`) : build.basicSkill.title;
  return (
    <div
      className={`hud ${touch ? 'touch-hud' : ''}`}
      inert={touch && (paused || Boolean(snapshot.outcome))}
    >
      <div className="hud-player">
        {touch && <HeroPortrait classId={build.classId} form={p.form} />}
        <div className="hud-vitals">
          {touch && (
            <div className="touch-hero-name">
              {heroName} <span>· ур. {build.stats.level}</span>
            </div>
          )}
          {bars
            .filter((b) => b[2] > 0)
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
          <div className="hud-player-meta">
            <span>
              {p.form ? heroName : build.classId} · ур. {build.stats.level}
            </span>
            <button onClick={onHeal} disabled={!healCharges}>
              Лечение {healCharges}
            </button>
          </div>
        )}
        {p.statusIds.length > 0 && (
          <div className="status-list">
            {p.statusIds.map((id) => (
              <span key={id}>{id}</span>
            ))}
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
        {touch && (
          <div className="touch-toolbar">
            <button
              aria-label={`Лечение, зарядов ${healCharges}`}
              title="Лечение"
              onClick={onHeal}
              disabled={!healCharges}
            >
              <TouchIcon name="heal" />
              <b>{healCharges}</b>
            </button>
            <button aria-label={paused ? 'Продолжить' : 'Пауза'} title="Пауза" onClick={onPause}>
              <TouchIcon name="pause" />
            </button>
          </div>
        )}
        <span className="hud-run-mode">{runMode}</span>
        {snapshot.exploration && !boss && !snapshot.outcome && (
          <span className="hud-run-mode" role="status">
            {snapshot.exploration.requiredGroupsRemaining > 0
              ? `Зачистите двор · ${snapshot.exploration.requiredGroupsRemaining}`
              : 'Ворота открыты'}
          </span>
        )}
        <span className="hud-attempts">Попыток: {snapshot.attemptsRemaining} / 3</span>
        {Boolean(snapshot.runBonuses?.length) && (
          <span className="hud-run-bonus" title="Временный бонус этого забега за очищенные комнаты">
            Урон +{Math.min(3, snapshot.runBonuses?.length ?? 0) * 5}%
          </span>
        )}
        {!touch && <button onClick={onPause}>{paused ? 'Продолжить' : 'Пауза'}</button>}
      </div>
      {boss && (
        <div className="hud-boss">
          <strong>{boss.archetypeId}</strong>
          <meter aria-label="Здоровье босса" value={boss.hp} max={boss.maxHp} />
          <div>
            <span>Фаза {boss.boss?.phase ?? 1}</span>
            <span>
              {Math.ceil(boss.hp)} / {boss.maxHp}
            </span>
          </div>
          {boss.boss && (
            <progress
              aria-label="Оглушение босса"
              value={boss.boss.staggerCurrent}
              max={boss.boss.staggerThreshold}
            />
          )}
        </div>
      )}
      {banner && !touch && (
        <div className="hud-banner" role="status">
          {banner}
        </div>
      )}
      {!touch && (
        <div className="hud-actions">
          <button onClick={() => onAction?.('basic')}>
            <kbd>ЛКМ</kbd>
            <strong>{basicName}</strong>
            <small>Восстанавливает ресурс</small>
          </button>
          {build.skills.map((s, i) => {
            const cd = p.cooldowns?.[s.id] ?? 0,
              affordable = p.mana >= (s.cost.mana ?? 0) && p.secondary >= (s.cost.secondary ?? 0);
            return (
              <button
                key={s.id}
                disabled={cd > 0 || !affordable}
                onClick={() => onAction?.(`skill${i + 1}` as 'skill1')}
              >
                <kbd>{i + 1}</kbd>
                <strong>{s.title}</strong>
                <small>
                  {cd > 0
                    ? `${(cd / 60).toFixed(1)} с`
                    : `${s.cost.mana ?? 0} маны · ${s.cost.secondary ?? 0} ресурса`}
                </small>
              </button>
            );
          })}
          <button onClick={() => onAction?.('dodge')}>
            <kbd>Space</kbd>
            <strong>Перекат</strong>
            <small>Без затрат</small>
          </button>
        </div>
      )}
    </div>
  );
}
