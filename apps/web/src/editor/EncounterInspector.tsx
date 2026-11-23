import {
  DAMAGE_TYPES,
  type DamageType,
  type DungeonDefinitionV1,
  type TemplateDefinitionV1,
} from '@arpg/game-domain';
import { nextEncounterId, SPAWN_ZONE_LIMIT, type EditorCommand } from '@arpg/game-editor';
import { CATALOG } from '../content';
import type { MapSelection } from './EditorScene';
import { NumberField } from './EditorFields';

export const zoneLabel = (index: number) => `Зона ${index + 1}`;

export function EncounterInspector({
  definition,
  template,
  combat,
  selection,
  run,
  select,
  relocate,
  placingZone,
  addZone,
}: {
  definition: DungeonDefinitionV1;
  template: TemplateDefinitionV1;
  combat: NonNullable<DungeonDefinitionV1['combat']>;
  selection: MapSelection | null;
  run: (command: EditorCommand) => void;
  select: (selection: MapSelection | null) => void;
  relocate: (selection: MapSelection) => void;
  placingZone: boolean;
  addZone: () => void;
}) {
  const zones = template.spawnZones;
  const zoneIndex =
    selection?.kind === 'zone' ? zones.findIndex((zone) => zone.id === selection.id) : -1;
  const zone = zones[zoneIndex];
  const mobs = Object.values(CATALOG.mobs);
  const total = definition.encounters.reduce((sum, e) => sum + e.count, 0);
  const canAddGroup = Boolean(
    zones.length &&
      mobs.length &&
      definition.encounters.length < template.maxEncounters &&
      total < template.maxMobs,
  );
  return (
    <>
      <div className="editor-inspector-heading">
        <h2>Зоны врагов</h2>
        <span>
          {zones.length} / {SPAWN_ZONE_LIMIT}
        </span>
      </div>
      <div className="editor-segment" role="group" aria-label="Зоны появления врагов">
        {zones.map((entry, i) => (
          <button
            key={entry.id}
            aria-pressed={zone?.id === entry.id}
            onClick={() => select({ kind: 'zone', id: entry.id })}
          >
            {zoneLabel(i)}
          </button>
        ))}
      </div>
      <button
        className="editor-add-zone"
        disabled={zones.length >= SPAWN_ZONE_LIMIT}
        aria-pressed={placingZone}
        onClick={addZone}
      >
        + Зона
      </button>
      {zone && (
        <section className="editor-context" key={zone.id}>
          <h3>{zoneLabel(zoneIndex)}</h3>
          <div className="coord-grid">
            <NumberField
              label="X"
              value={zone.x}
              min={template.bounds.minX}
              max={template.bounds.maxX}
              step={0.5}
              onChange={(x) => run({ kind: 'update-spawn-zone', zoneId: zone.id, patch: { x } })}
            />
            <NumberField
              label="Z"
              value={zone.z}
              min={template.bounds.minZ}
              max={template.bounds.maxZ}
              step={0.5}
              onChange={(z) => run({ kind: 'update-spawn-zone', zoneId: zone.id, patch: { z } })}
            />
          </div>
          <NumberField
            label="Радиус"
            value={zone.radius}
            min={2}
            max={5}
            step={0.5}
            onChange={(radius) =>
              run({ kind: 'update-spawn-zone', zoneId: zone.id, patch: { radius } })
            }
          />
          <div className="editor-inline-actions">
            <button onClick={() => relocate({ kind: 'zone', id: zone.id })}>
              Указать на карте
            </button>
            <button
              className="editor-danger"
              disabled={definition.encounters.some((group) => group.spawnZoneId === zone.id)}
              onClick={() => {
                run({ kind: 'remove-spawn-zone', zoneId: zone.id });
                select(null);
              }}
            >
              Удалить зону
            </button>
          </div>
          {definition.encounters.some((group) => group.spawnZoneId === zone.id) && (
            <small className="muted">Чтобы удалить зону, перенесите её группы.</small>
          )}
        </section>
      )}

      <div className="editor-inspector-heading editor-group-heading">
        <h2>Группы врагов</h2>
        <button
          disabled={!canAddGroup}
          onClick={() =>
            run({
              kind: 'add-encounter',
              encounter: {
                id: nextEncounterId(definition),
                mobId: mobs[0]!.id,
                count: Math.min(2, template.maxMobs - total),
                spawnZoneId: zone?.id ?? zones[0]!.id,
              },
            })
          }
        >
          + Группа
        </button>
      </div>
      {definition.encounters.length === 0 && (
        <p className="muted">Добавьте группу и выберите её зону.</p>
      )}
      {definition.encounters.map((group, index) => {
        const currentZone = zones.findIndex((entry) => entry.id === group.spawnZoneId);
        const change = (patch: Partial<typeof group>) =>
          run({ kind: 'update-encounter', encounterId: group.id, patch });
        return (
          <details
            key={group.id}
            className={`editor-encounter ${zone?.id === group.spawnZoneId ? 'linked' : ''}`}
          >
            <summary>
              <strong>
                {index + 1}. {CATALOG.mobs[group.mobId]?.title ?? group.mobId} ×{group.count}
              </strong>
              <span>{currentZone < 0 ? 'Зона не найдена' : zoneLabel(currentZone)}</span>
            </summary>
            <label>
              Враг
              <select
                value={group.mobId}
                onChange={(e) => change({ mobId: e.currentTarget.value })}
              >
                {mobs.map((mob) => (
                  <option value={mob.id} key={mob.id}>
                    {mob.title}
                  </option>
                ))}
              </select>
            </label>
            <div className="coord-grid">
              <NumberField
                label="Количество"
                value={group.count}
                min={1}
                max={Math.min(25, template.maxAliveMobs, template.maxMobs - total + group.count)}
                step={1}
                onChange={(count) => change({ count })}
              />
              <label>
                Зона
                <select
                  value={group.spawnZoneId}
                  onChange={(e) => change({ spawnZoneId: e.currentTarget.value })}
                >
                  {currentZone < 0 && <option value={group.spawnZoneId}>Зона не найдена</option>}
                  {zones.map((entry, i) => (
                    <option key={entry.id} value={entry.id}>
                      {zoneLabel(i)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <details className="editor-advanced">
              <summary>Параметры группы</summary>
              {(['healthMultiplier', 'damageMultiplier', 'speedMultiplier'] as const).map(
                (key, i) => (
                  <NumberField
                    key={key}
                    label={['Здоровье ×', 'Урон ×', 'Скорость ×'][i]!}
                    value={group[key] ?? 1}
                    min={key === 'speedMultiplier' ? 0.85 : 0.8}
                    max={key === 'healthMultiplier' ? 1.6 : key === 'damageMultiplier' ? 1.35 : 1.2}
                    onChange={(value) => change({ [key]: value })}
                  />
                ),
              )}
            </details>
            <div className="editor-inline-actions">
              <button
                aria-label={`Поднять группу ${index + 1}`}
                disabled={index === 0}
                onClick={() => run({ kind: 'move-encounter', encounterId: group.id, offset: -1 })}
              >
                ↑
              </button>
              <button
                aria-label={`Опустить группу ${index + 1}`}
                disabled={index === definition.encounters.length - 1}
                onClick={() => run({ kind: 'move-encounter', encounterId: group.id, offset: 1 })}
              >
                ↓
              </button>
              <button
                disabled={currentZone < 0}
                onClick={() => select({ kind: 'zone', id: group.spawnZoneId })}
              >
                Выбрать зону
              </button>
              <button
                className="editor-danger"
                onClick={() => run({ kind: 'remove-encounter', encounterId: group.id })}
              >
                Удалить группу
              </button>
            </div>
          </details>
        );
      })}
      {definition.encounters.length > 0 && (
        <details className="editor-advanced">
          <summary>Типы урона и сопротивления</summary>
          {[...new Set(definition.encounters.map((group) => group.mobId))].map((id) => {
            const override = combat.enemyOverrides[id] ?? {};
            const change = (value: Partial<typeof override>) =>
              run({
                kind: 'patch-draft',
                patch: {
                  combat: {
                    ...combat,
                    enemyOverrides: { ...combat.enemyOverrides, [id]: { ...override, ...value } },
                  },
                },
              });
            return (
              <section key={id} className="editor-context">
                <strong>{CATALOG.mobs[id]?.title}</strong>
                <label>
                  Урон
                  <select
                    value={override.damageType ?? ''}
                    onChange={(e) =>
                      change({
                        damageType: (e.currentTarget.value || undefined) as DamageType | undefined,
                      })
                    }
                  >
                    <option value="">Исходный</option>
                    {DAMAGE_TYPES.map((type) => (
                      <option key={type}>{type}</option>
                    ))}
                  </select>
                </label>
                {DAMAGE_TYPES.map((type) => (
                  <NumberField
                    key={type}
                    label={`${type} сопротивление Δ`}
                    value={override.resistanceDelta?.[type] ?? 0}
                    min={-0.15}
                    max={0.2}
                    onChange={(v) =>
                      change({ resistanceDelta: { ...override.resistanceDelta, [type]: v } })
                    }
                  />
                ))}
              </section>
            );
          })}
        </details>
      )}
    </>
  );
}
