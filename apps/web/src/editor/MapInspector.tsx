import { fitEditorPoint, normalizeRotation, type EditorCommand } from '@arpg/game-editor';
import {
  PLAYER_RADIUS,
  type DungeonDefinitionV1,
  type TemplateDefinitionV1,
} from '@arpg/game-domain';
import { CATALOG } from '../content';
import type { MapSelection } from './EditorScene';
import { NumberField } from './EditorFields';

export function MapInspector({
  definition,
  template,
  selection,
  run,
  select,
  relocate,
}: {
  definition: DungeonDefinitionV1;
  template: TemplateDefinitionV1;
  selection: MapSelection | null;
  run: (command: EditorCommand) => void;
  select: (selection: MapSelection | null) => void;
  relocate: (selection: MapSelection) => void;
}) {
  const { bounds } = template;
  const placement =
    selection?.kind === 'placement'
      ? definition.placements.find((p) => p.id === selection.id)
      : undefined;
  const pin =
    selection?.kind === 'exit' || selection?.kind === 'spawn' ? selection.kind : undefined;
  const point = placement?.position ?? (pin ? definition[pin].position : undefined);
  const useTemplate = (id: string) => {
    const next = CATALOG.templates[id];
    if (!next || id === template.id) return;
    const scale = (value: number, min: number, max: number, nextMin: number, nextMax: number) =>
      nextMin + ((value - min) * (nextMax - nextMin)) / (max - min);
    const coordinates = (x: number, z: number, margin: number) =>
      fitEditorPoint(
        scale(x, bounds.minX, bounds.maxX, next.bounds.minX, next.bounds.maxX),
        scale(z, bounds.minZ, bounds.maxZ, next.bounds.minZ, next.bounds.maxZ),
        next.bounds,
        margin,
      );
    const position = (v: readonly [number, number, number], margin: number) => {
      const { x, z } = coordinates(v[0], v[2], margin);
      return [x, next.floorY, z] as const;
    };
    const arenaId = next.arenas.some((arena) => arena.id === definition.boss.arenaId)
      ? definition.boss.arenaId
      : (next.arenas[0]?.id ?? definition.boss.arenaId);
    run({
      kind: 'patch-draft',
      patch: {
        templateId: id,
        environment: { ...definition.environment, themeId: next.themeId },
        spawn: { position: position(definition.spawn.position, PLAYER_RADIUS) },
        exit: { position: position(definition.exit.position, PLAYER_RADIUS) },
        placements: definition.placements.map((p) => ({ ...p, position: position(p.position, 0) })),
        spawnZones: definition.spawnZones?.map((zone) => ({
          ...zone,
          ...coordinates(zone.x, zone.z, zone.radius),
        })),
        boss: { ...definition.boss, arenaId },
      },
    });
  };
  return (
    <>
      <h2>Карта</h2>
      <div className="editor-segment" role="group" aria-label="Точки маршрута">
        {(['spawn', 'exit'] as const).map((kind) => (
          <button key={kind} aria-pressed={pin === kind} onClick={() => select({ kind })}>
            {kind === 'spawn' ? 'Вход' : 'Выход'}
          </button>
        ))}
      </div>
      {point && selection && (
        <section className="editor-context" key={placement?.id ?? pin}>
          <h3>
            {placement
              ? (CATALOG.prefabs[placement.prefabId]?.title ?? placement.id)
              : pin === 'spawn'
                ? 'Вход'
                : 'Выход'}
          </h3>
          <div className="coord-grid">
            {([0, 2] as const).map((axis) => (
              <NumberField
                key={axis}
                label={axis === 0 ? 'X' : 'Z'}
                value={point[axis]}
                step={0.5}
                min={axis === 0 ? bounds.minX : bounds.minZ}
                max={axis === 0 ? bounds.maxX : bounds.maxZ}
                onChange={(value) => {
                  const { x, z } = fitEditorPoint(
                    axis === 0 ? value : point[0],
                    axis === 2 ? value : point[2],
                    bounds,
                    pin ? PLAYER_RADIUS : 0,
                  );
                  const position = [x, template.floorY, z] as const;
                  if (placement)
                    run({ kind: 'move-placement', placementId: placement.id, position });
                  else if (pin) run({ kind: pin === 'spawn' ? 'set-spawn' : 'set-exit', position });
                }}
              />
            ))}
          </div>
          <div className="editor-inline-actions">
            <button onClick={() => relocate(selection)}>Указать на карте</button>
            {placement && (
              <>
                <button
                  onClick={() =>
                    run({
                      kind: 'rotate-placement',
                      placementId: placement.id,
                      rotationY: normalizeRotation(placement.rotationY + 90),
                    })
                  }
                >
                  Повернуть 90°
                </button>
                <button
                  className="editor-danger"
                  onClick={() => {
                    run({ kind: 'remove-placement', placementId: placement.id });
                    select(null);
                  }}
                >
                  Удалить объект
                </button>
              </>
            )}
          </div>
        </section>
      )}
      <details className="editor-advanced">
        <summary>Шаблон и награда</summary>
        <label>
          Шаблон
          <select value={template.id} onChange={(e) => useTemplate(e.currentTarget.value)}>
            {Object.values(CATALOG.templates).map((t) => (
              <option value={t.id} key={t.id}>
                {t.title} ({t.bounds.maxX - t.bounds.minX}×{t.bounds.maxZ - t.bounds.minZ})
              </option>
            ))}
          </select>
        </label>
        <label>
          Награда
          <select
            value={definition.rewardTier}
            onChange={(e) =>
              run({
                kind: 'set-reward-tier',
                tier: e.currentTarget.value as DungeonDefinitionV1['rewardTier'],
              })
            }
          >
            <option value="standard">Обычная коллекционная</option>
            <option value="greater">Редкая коллекционная</option>
            <option value="cosmetic">Косметическая</option>
          </select>
        </label>
      </details>
    </>
  );
}
