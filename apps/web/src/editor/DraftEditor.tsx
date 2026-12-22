import { useCallback, useEffect, useRef, useState } from 'react';
import {
  hashData,
  encounterCount,
  PLAYER_RADIUS,
  templateForDungeon,
  type DungeonDefinitionV1,
  type ValidationDiagnostic,
  type Vec2,
} from '@arpg/game-domain';
import {
  EditorSession,
  addPlacementCommand,
  fitEditorPoint,
  normalizeRotation,
  SPAWN_ZONE_LIMIT,
  type EditorCommand,
} from '@arpg/game-editor';
import { api } from '../api';
import type { Session } from '../App';
import { CATALOG, buildForClass } from '../content';
import { EditorScene, markerKey, type MapSelection, type MapTool } from './EditorScene';
import { MapInspector } from './MapInspector';
import { EncounterInspector, zoneLabel } from './EncounterInspector';
import { BossInspector, RulesInspector } from './CombatInspector';
import './Editor.css';

const tabs = [
  ['map', 'Карта'],
  ['encounters', 'Враги'],
  ['boss', 'Босс'],
  ['rules', 'Правила'],
  ['checks', 'Проверка'],
] as const;
type Tab = (typeof tabs)[number][0];
type Action = 'save' | 'test' | 'validate' | 'publish';
const actionLabels: Record<Action, string> = {
  save: 'Сохранение…',
  test: 'Подготовка испытания…',
  validate: 'Симуляция боёв…',
  publish: 'Публикация…',
};
const diagnosticNames: Record<string, string> = {
  SPAWN_ZONE_BOUNDS: 'Зона должна полностью помещаться на карте.',
  ENEMY_AT_PLAYER_SPAWN: 'Зона врагов слишком близко ко входу.',
  SPAWN_ZONE_UNREACHABLE: 'К зоне врагов нет прохода со входа.',
  SPAWN_ZONE_OBSTRUCTED: 'Объект перекрывает зону врагов.',
  SPAWN_OBSTRUCTED: 'Объект перекрывает вход.',
  EXIT_OBSTRUCTED: 'Объект перекрывает выход.',
  SPAWN_BLOCKED: 'Вход находится в непроходимом месте.',
  EXIT_UNREACHABLE: 'Между входом и выходом нет прохода.',
  ARENA_UNREACHABLE: 'Между входом и ареной босса нет прохода.',
  PLACEMENT_OUT_OF_BOUNDS: 'Объект выходит за границы карты.',
  TITLE_INVALID: 'Введите название карты.',
};

export function DraftEditor({ session, draftId }: { session: Session; draftId: string }) {
  const editor = useRef<EditorSession | null>(null);
  const scene = useRef<EditorScene | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const markers = useRef<HTMLDivElement>(null);
  const lock = useRef(false);
  const tool = useRef({
    selection: null as MapSelection | null,
    mode: 'select' as MapTool,
    palette: '',
    rotation: 0,
  });
  const saveShortcut = useRef<() => void>(() => {});
  const [definition, setDefinition] = useState<DungeonDefinitionV1 | null>(null);
  const [selection, setSelection] = useState<MapSelection | null>(null);
  const [mode, setMode] = useState<MapTool>('select');
  const [palette, setPalette] = useState('');
  const [rotation, setRotation] = useState(0);
  const [tab, setTab] = useState<Tab>('map');
  const [projection, setProjection] = useState<'plan' | 'iso'>('plan');
  const [blocked, showBlocked] = useState(false);
  const [savedHash, setSavedHash] = useState('');
  const [testHash, setTestHash] = useState<string | null>(null);
  const [busy, setBusy] = useState<Action | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [viewportError, setViewportError] = useState(false);
  const [classId, setClass] = useState('witch');
  const [trials, setTrials] = useState<
    { classId: string; seed: number; outcome: string; ticks: number }[]
  >([]);
  const [revision, setRevision] = useState<number | null>(null);

  const run = useCallback((command: EditorCommand) => {
    if (lock.current || !editor.current?.execute(command).changed) return false;
    setDefinition(editor.current.getDraft());
    setNotice('');
    setTrials([]);
    return true;
  }, []);
  const select = useCallback((next: MapSelection | null) => {
    setSelection(next);
    setMode('select');
    if (next) setTab(next.kind === 'zone' ? 'encounters' : 'map');
  }, []);
  const undo = useCallback((redo = false) => {
    if (lock.current || !editor.current) return;
    if (redo ? !editor.current.redo() : !editor.current.undo()) return;
    setDefinition(editor.current.getDraft());
    setMode('select');
    setNotice('');
    setTrials([]);
  }, []);
  const move = useCallback(
    (selected: MapSelection, point: Vec2) => {
      const draft = editor.current?.getDraft();
      const template = draft && templateForDungeon(draft, CATALOG);
      if (!template) return;
      if (selected.kind === 'zone') {
        run({ kind: 'update-spawn-zone', zoneId: selected.id, patch: point });
        return;
      }
      const { x, z } = fitEditorPoint(
        point.x,
        point.z,
        template.bounds,
        selected.kind === 'placement' ? 0 : PLAYER_RADIUS,
      );
      const position = [x, template.floorY, z] as const;
      if (selected.kind === 'placement') {
        const current = draft?.placements.find((item) => item.id === selected.id);
        if (current?.position[0] !== x || current?.position[2] !== z)
          run({ kind: 'move-placement', placementId: selected.id, position });
      } else {
        const current = draft?.[selected.kind].position;
        if (current?.[0] !== x || current?.[2] !== z)
          run({ kind: selected.kind === 'spawn' ? 'set-spawn' : 'set-exit', position });
      }
    },
    [run],
  );
  useEffect(() => {
    let current = true;
    void api
      .getDraft(draftId)
      .then((draft) => {
        if (!current) return;
        editor.current = new EditorSession(draft.definition, {
          catalog: CATALOG,
          authorId: session.user.id,
        });
        setDefinition(draft.definition);
        setSavedHash(hashData(draft.definition));
        setTestHash(draft.lastPlaytestHash);
        setRevision(draft.publishedRevision ?? null);
      })
      .catch((reason) => {
        if (current) setError(String(reason));
      });
    return () => {
      current = false;
    };
  }, [draftId, session.user.id]);

  const loaded = Boolean(definition);
  useEffect(() => {
    if (!loaded || !canvas.current || !host.current || !markers.current || !editor.current) return;
    let view: EditorScene;
    try {
      view = new EditorScene({
        canvas: canvas.current,
        markers: markers.current,
        catalog: CATALOG,
        definition: editor.current.getDraft(),
        onSelect: select,
        onMove: move,
        onPlace: (x, z) => {
          if (lock.current || !editor.current) return;
          const draft = editor.current.getDraft();
          const active = tool.current;
          if (active.mode === 'place' && active.palette) {
            const template = templateForDungeon(draft, CATALOG);
            if (template && draft.placements.length < template.maxPlacements)
              run(addPlacementCommand(draft, active.palette, x, z, active.rotation));
          } else if (active.mode === 'relocate' && active.selection) {
            move(active.selection, { x, z });
            setMode('select');
          } else if (active.mode === 'zone') {
            const zones = templateForDungeon(draft, CATALOG)?.spawnZones ?? [];
            let index = zones.length + 1;
            while (zones.some((zone) => zone.id === `zone-${index}`)) index++;
            const id = `zone-${index}`;
            if (run({ kind: 'add-spawn-zone', zone: { id, x, z, radius: 3 } }))
              select({ kind: 'zone', id });
          }
        },
      });
    } catch {
      setViewportError(true);
      return;
    }
    scene.current = view;
    view.engine.runRenderLoop(() => view.render());
    const resize = new ResizeObserver(() => view.resize());
    resize.observe(host.current);
    return () => {
      resize.disconnect();
      view.engine.stopRenderLoop();
      view.dispose();
      scene.current = null;
    };
  }, [loaded, move, run, select]);

  const template = definition && templateForDungeon(definition, CATALOG);
  const selected =
    selection &&
    (selection.kind === 'placement'
      ? definition?.placements.some((item) => item.id === selection.id)
      : selection.kind === 'zone'
        ? template?.spawnZones.some((zone) => zone.id === selection.id)
        : true)
      ? selection
      : null;
  useEffect(() => {
    tool.current = { selection: selected, mode, palette, rotation };
    if (definition) scene.current?.update(definition, selected, mode, palette, rotation, blocked);
    scene.current?.setProjection(projection);
  }, [definition, selected, mode, palette, rotation, blocked, projection]);

  useEffect(() => {
    const keyboard = (event: KeyboardEvent) => {
      if (lock.current) return;
      const command = event.ctrlKey || event.metaKey;
      const field =
        event.target instanceof HTMLElement &&
        event.target.matches('input,select,textarea,[contenteditable]');
      if (command && event.code === 'KeyS') {
        event.preventDefault();
        if (field) (event.target as HTMLElement).blur();
        queueMicrotask(() => saveShortcut.current());
        return;
      }
      if (field) return;
      if (event.code === 'Escape') select(null);
      if (command && (event.code === 'KeyZ' || event.code === 'KeyY')) {
        event.preventDefault();
        undo(event.shiftKey || event.code === 'KeyY');
      }
      const active = tool.current;
      if (event.code === 'Delete' && active.selection?.kind === 'placement') {
        run({ kind: 'remove-placement', placementId: active.selection.id });
        select(null);
      }
      if (event.code === 'KeyR' && !command) {
        if (active.mode === 'place') setRotation((value) => normalizeRotation(value + 90));
        else if (active.selection?.kind === 'placement') {
          const id = active.selection.id;
          const item = editor.current?.getDraft().placements.find((item) => item.id === id);
          if (item)
            run({ kind: 'rotate-placement', placementId: id, rotationY: item.rotationY + 90 });
        }
      }
    };
    window.addEventListener('keydown', keyboard);
    return () => window.removeEventListener('keydown', keyboard);
  }, [run, select, undo]);

  const hash = definition ? hashData(definition) : '';
  const dirty = !!definition && hash !== savedHash;
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const validation = editor.current?.validate();
  const tested = testHash === hash;
  async function action(kind: Action) {
    if (lock.current || !editor.current || (kind !== 'save' && !validation?.valid)) return;
    lock.current = true;
    setBusy(kind);
    setError('');
    setNotice('');
    try {
      const save = await api.saveDraft(draftId, editor.current.getDraft());
      const saved = save.draft.definition;
      const savedVersion = hashData(saved);
      setSavedHash(savedVersion);
      setTestHash(save.draft.lastPlaytestHash);
      if (kind === 'save') {
        setNotice('Черновик сохранён.');
        return;
      }
      if (kind === 'test') {
        const response = await api.playtestDraft(
          draftId,
          savedVersion,
          buildForClass(classId).build,
        );
        sessionStorage.setItem(
          'arpg.playtest',
          JSON.stringify({
            definition: saved,
            draftId,
            draftHash: savedVersion,
            run: response.run,
          }),
        );
        location.hash = `/play/draft?mode=playtest&class=${classId}`;
        return;
      }
      setTab('checks');
      if (kind === 'publish' && save.draft.lastPlaytestHash !== savedVersion)
        throw new Error('Победите босса в испытании этой версии карты.');
      const assessment = await api.combatValidation(draftId);
      setTrials(assessment.trials);
      if (!assessment.valid)
        throw new Error('Карта не прошла проверку боя. Результаты показаны ниже.');
      if (kind === 'publish') {
        const published = await api.publishDraft(draftId, savedVersion);
        setRevision(published.revision);
        setNotice(`Версия ${published.revision} опубликована в атласе.`);
      } else setNotice('Проверка боя завершена.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      lock.current = false;
      setBusy(null);
    }
  }
  saveShortcut.current = () => void action('save');

  if (!definition || !template || !validation)
    return (
      <section className="empty-state">
        <h1>Редактор</h1>
        <p role={error ? 'alert' : 'status'}>
          {error || (definition ? 'Шаблон карты недоступен.' : 'Загрузка карты…')}
        </p>
        <a className="button" href="#/editor">
          К черновикам
        </a>
      </section>
    );

  const blockers = validation.diagnostics.filter((item) => item.severity === 'error');
  const warnings = validation.diagnostics.filter((item) => item.severity === 'warning');
  const mobs = definition.encounters.reduce((sum, encounter) => sum + encounterCount(encounter), 0);
  const combat = definition.combat ?? {
    schemaVersion: 1,
    combatRulesetVersion: CATALOG.combatRulesetVersion,
    boss: definition.boss,
    enemyOverrides: {},
    mapRules: [],
  };
  const positionOnMap = (next: MapTool) => {
    setMode(next);
    if (window.matchMedia('(max-width: 860px)').matches)
      requestAnimationFrame(() => host.current?.scrollIntoView({ block: 'nearest' }));
  };
  const relocate = (target: MapSelection) => {
    setSelection(target);
    positionOnMap('relocate');
  };
  const describeIssue = (issue: ValidationDiagnostic) =>
    diagnosticNames[issue.code] ?? issue.message;
  const hint =
    mode === 'zone'
      ? 'Нажмите на карту, чтобы поставить зону.'
      : mode === 'place'
        ? 'Нажмите на карту, чтобы поставить объект.'
        : mode === 'relocate'
          ? 'Нажмите на новое место.'
          : mode === 'pan'
            ? 'Потяните карту, чтобы сдвинуть её.'
            : 'Перетащите объект, точку или центр зоны.';

  return (
    <section className="workshop-view" aria-busy={!!busy}>
      <header className="workshop-bar">
        <div className="workshop-title">
          <a href="#/editor">← Черновики</a>
          <input
            className="title-input"
            aria-label="Название карты"
            value={definition.title}
            maxLength={80}
            onChange={(e) => run({ kind: 'set-title', title: e.currentTarget.value })}
            disabled={!!busy}
          />
          <span className="save-pill" data-dirty={dirty}>
            {busy ? actionLabels[busy] : dirty ? 'Есть изменения' : 'Сохранено'}
          </span>
        </div>
        <div className="workshop-actions">
          <div className="editor-history">
            <button
              disabled={!editor.current?.canUndo() || !!busy}
              aria-label="Отменить"
              title="Отменить · Ctrl+Z"
              onClick={() => undo()}
            >
              ↶
            </button>
            <button
              disabled={!editor.current?.canRedo() || !!busy}
              aria-label="Повторить"
              title="Повторить · Ctrl+Shift+Z"
              onClick={() => undo(true)}
            >
              ↷
            </button>
          </div>
          <button disabled={!!busy} onClick={() => void action('save')}>
            Сохранить
          </button>
          <button className="primary" disabled={!!busy} onClick={() => setTab('checks')}>
            Испытание и публикация
          </button>
        </div>
      </header>
      {error && (
        <p className="notice error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="notice editor-notice" role="status">
          {notice}
        </p>
      )}

      <div className="workshop-grid">
        <div className="editor-canvas-column">
          <fieldset className="editor-toolbar" disabled={!!busy}>
            <div className="editor-segment" role="group" aria-label="Инструмент карты">
              <button aria-pressed={mode === 'select'} onClick={() => setMode('select')}>
                Выбор
              </button>
              <button aria-pressed={mode === 'pan'} onClick={() => setMode('pan')}>
                Камера
              </button>
              <button
                aria-pressed={mode === 'zone'}
                disabled={template.spawnZones.length >= SPAWN_ZONE_LIMIT}
                onClick={() => {
                  setMode('zone');
                  setTab('encounters');
                }}
              >
                + Зона
              </button>
            </div>
            <div className="editor-segment editor-camera" role="group" aria-label="Вид карты">
              <button aria-pressed={projection === 'plan'} onClick={() => setProjection('plan')}>
                План
              </button>
              <button aria-pressed={projection === 'iso'} onClick={() => setProjection('iso')}>
                3D
              </button>
              <button
                aria-label="Приблизить"
                title="Приблизить"
                onClick={() => scene.current?.zoomBy(0.82)}
              >
                +
              </button>
              <button
                aria-label="Отдалить"
                title="Отдалить"
                onClick={() => scene.current?.zoomBy(1.22)}
              >
                −
              </button>
              <button
                aria-label="Показать всю карту"
                title="Показать всю карту"
                onClick={() => scene.current?.frameMap()}
              >
                ↺
              </button>
            </div>
          </fieldset>
          <div className="editor-stage" ref={host} data-mode={mode} data-busy={!!busy}>
            <canvas className="editor-canvas" ref={canvas} aria-label="Редактор карты" />
            <div className="editor-markers" ref={markers} aria-hidden="true">
              {(
                [
                  ['spawn', 'Вход'],
                  ['exit', 'Выход'],
                  ...template.spawnZones.map(
                    (zone, index) =>
                      [`zone:${zone.id}`, zoneLabel(index), `З${index + 1}`] as const,
                  ),
                ] as const
              ).map(([id, label, compact]) => (
                <span
                  className="editor-marker"
                  key={id}
                  data-map-marker={id}
                  data-active={selected ? markerKey(selected) === id : false}
                  data-kind={id.startsWith('zone:') ? 'zone' : id}
                >
                  <i />
                  <span data-compact={compact}>{label}</span>
                </span>
              ))}
            </div>
            {viewportError ? (
              <p className="editor-view-error" role="alert">
                Не удалось открыть 3D-вид. Координаты можно изменить в панели справа.
              </p>
            ) : (
              <span className="editor-hint">{hint}</span>
            )}
          </div>
          <div className="editor-map-footer">
            <label className="check-label">
              <input
                type="checkbox"
                checked={blocked}
                onChange={(e) => showBlocked(e.currentTarget.checked)}
              />
              Препятствия
            </label>
            <span className="editor-arena-key">Арена босса</span>
          </div>
          <fieldset className="editor-palette" disabled={!!busy}>
            <div className="editor-inspector-heading">
              <h2>Объекты</h2>
              <span>
                {definition.placements.length} / {template.maxPlacements}
              </span>
              {mode === 'place' && (
                <button
                  onClick={() => setRotation(normalizeRotation(rotation + 90))}
                  title="Повернуть объект · R"
                >
                  Поворот {rotation}°
                </button>
              )}
            </div>
            <div className="palette-grid">
              {template.allowedPrefabIds.map((id) => {
                const prefab = CATALOG.prefabs[id];
                if (!prefab) return null;
                return (
                  <button
                    className="palette-item"
                    key={id}
                    aria-pressed={mode === 'place' && palette === id}
                    disabled={definition.placements.length >= template.maxPlacements}
                    onClick={() => {
                      setPalette(id);
                      setSelection(null);
                      positionOnMap('place');
                    }}
                  >
                    <img src={prefab.thumbnail.dataUri} alt="" />
                    <span>{prefab.title}</span>
                  </button>
                );
              })}
            </div>
          </fieldset>
        </div>

        <aside className="inspector">
          <div className="inspector-tabs" role="tablist" aria-label="Настройки карты">
            {tabs.map(([id, label]) => (
              <button
                key={id}
                role="tab"
                id={`editor-tab-${id}`}
                aria-controls="editor-inspector-panel"
                aria-selected={tab === id}
                onClick={() => setTab(id)}
              >
                {label}
              </button>
            ))}
          </div>
          <fieldset
            id="editor-inspector-panel"
            role="tabpanel"
            aria-labelledby={`editor-tab-${tab}`}
            disabled={!!busy}
          >
            {tab === 'map' && (
              <MapInspector
                definition={definition}
                template={template}
                selection={selected}
                run={run}
                select={select}
                relocate={relocate}
              />
            )}
            {tab === 'encounters' && (
              <EncounterInspector
                definition={definition}
                template={template}
                combat={combat}
                selection={selected}
                run={run}
                select={select}
                relocate={relocate}
                placingZone={mode === 'zone'}
                addZone={() => positionOnMap('zone')}
              />
            )}
            {tab === 'boss' && <BossInspector definition={definition} run={run} />}
            {tab === 'rules' && <RulesInspector definition={definition} run={run} />}
            {tab === 'checks' && (
              <>
                <h2>Испытание и публикация</h2>
                {blockers.length ? (
                  <ul className="editor-errors">
                    {blockers.map((issue, index) => (
                      <li key={index}>{describeIssue(issue)}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="editor-validation-ok">Геометрия и настройки готовы к испытанию.</p>
                )}
                {warnings.length > 0 && (
                  <details className="editor-advanced">
                    <summary>Предупреждения ({warnings.length})</summary>
                    <ul>
                      {warnings.map((issue, index) => (
                        <li key={index}>{describeIssue(issue)}</li>
                      ))}
                    </ul>
                  </details>
                )}
                <label>
                  Герой для испытания
                  <select value={classId} onChange={(e) => setClass(e.currentTarget.value)}>
                    {Object.values(CATALOG.classes).map((entry) => (
                      <option key={entry.id} value={entry.id}>
                        {entry.title}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="editor-check-actions">
                  <button disabled={!validation.valid} onClick={() => void action('test')}>
                    Проверить в игре
                  </button>
                  <button disabled={!validation.valid} onClick={() => void action('validate')}>
                    Проверить боевые сценарии
                  </button>
                  <button
                    className="primary"
                    disabled={!validation.valid || !tested}
                    onClick={() => void action('publish')}
                  >
                    Опубликовать
                  </button>
                </div>
                <p className="muted">
                  {tested
                    ? 'Испытание текущей версии пройдено.'
                    : 'Для публикации победите босса в испытании текущей версии.'}
                </p>
                {revision !== null && (
                  <p className="muted">В атласе опубликована версия {revision}.</p>
                )}
                {trials.length > 0 && (
                  <ul className="editor-trials">
                    {trials.map((trial) => (
                      <li key={`${trial.classId}:${trial.seed}`}>
                        {CATALOG.classes[trial.classId]?.title ?? trial.classId} · {trial.outcome} ·{' '}
                        {Math.round(trial.ticks / 60)} с
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </fieldset>
        </aside>
      </div>
      <div className="workshop-status">
        <button
          className={blockers.length ? 'editor-danger' : 'editor-validation-ok'}
          onClick={() => setTab('checks')}
        >
          {blockers.length ? `Ошибок: ${blockers.length}` : 'Карта проходит проверку'}
        </button>
        <span>
          {mobs} / {template.maxMobs} врагов
        </span>
        {validation.difficulty && <span>Бюджет сложности: {validation.difficulty.budget}</span>}
      </div>
    </section>
  );
}
