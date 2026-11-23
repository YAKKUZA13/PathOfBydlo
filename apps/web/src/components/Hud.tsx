import type { FrameSnapshot, ResolvedBuild } from '@arpg/game-domain';
import type { PlayMode } from '../views/Play';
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
  return (
    <div className={`hud ${touch ? 'touch-hud' : ''}`}>
      <div className="hud-player">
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
        <div className="hud-player-meta">
          <span>
            {p.form ? { bear: 'Медведь', wolf: 'Волк' }[p.form] : build.classId} · ур.{' '}
            {build.stats.level}
          </span>
          <button onClick={onHeal} disabled={!p.healCharges}>
            Лечение {p.healCharges ?? 0}
          </button>
        </div>
        {p.statusIds.length > 0 && (
          <div className="status-list">
            {p.statusIds.map((id) => (
              <span key={id}>{id}</span>
            ))}
          </div>
        )}
      </div>
      <div className="hud-run">
        {Boolean(snapshot.runBonuses?.length) && (
          <span title="Временный бонус этого забега за очищенные комнаты">
            Урон +{Math.min(3, snapshot.runBonuses?.length ?? 0) * 5}%
          </span>
        )}
        <span>
          {mode === 'ranked' ? 'Забег' : mode === 'playtest' ? 'Проверка карты' : 'Тренировка'}
        </span>
        <span>Попыток: {snapshot.attemptsRemaining} / 3</span>
        <button onClick={onPause}>{paused ? 'Продолжить' : 'Пауза'}</button>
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
      {banner && (
        <div className="hud-banner" role="status">
          {banner}
        </div>
      )}
      {!touch && (
        <div className="hud-actions">
          <button onClick={() => onAction?.('basic')}>
            <kbd>ЛКМ</kbd>
            <strong>{build.basicSkill.title}</strong>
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
