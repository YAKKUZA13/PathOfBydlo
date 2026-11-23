import { useCallback, useEffect, useRef, useState } from 'react';
import {
  hashData,
  templateForDungeon,
  DAMAGE_TYPES,
  type DungeonDefinitionV1,
  type DamageType,
} from '@arpg/game-domain';
import {
  EditorSession,
  createStarterDraft,
  addPlacementCommand,
  nextEncounterId,
  normalizeRotation,
  type EditorCommand,
} from '@arpg/game-editor';
import { CATALOG, buildForClass } from '../content';
import { api, type DraftDto } from '../api';
import type { Session } from '../App';
import { EditorScene } from '../editor/EditorScene';
export function EditorView({ session, draftId }: { session: Session | null; draftId?: string }) {
  if (!session)
    return (
      <section className="empty-state">
        <h1>Редактор подземелий</h1>
        <p>Войдите, чтобы создавать и публиковать карты.</p>
        <a className="button primary" href="#/login">
          Войти
        </a>
      </section>
    );
  return draftId ? <DraftEditor session={session} draftId={draftId} /> : <DraftList />;
}
function DraftList() {
  const [drafts, setDrafts] = useState<DraftDto[]>([]),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    api
      .drafts()
      .then(setDrafts)
      .catch((e) => setError(String(e)));
  }, []);
  const create = async (copy: boolean) => {
    setBusy(true);
    try {
      const d = await api.createDraft({
        title: copy ? 'Копия Crypt of Ashes' : 'Новое подземелье',
        ...(copy ? { sourceDungeonId: 'crypt-of-ashes' } : {}),
      });
      location.hash = `/editor/${d.id}`;
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section>
      <div className="page-heading">
        <div>
          <h1>Мои черновики</h1>
          <p className="muted">Соберите карту, пройдите её проверку и опубликуйте.</p>
        </div>
        <div className="button-row">
          <button disabled={busy} onClick={() => void create(true)}>
            Копировать тестовую карту
          </button>
          <button className="primary" disabled={busy} onClick={() => void create(false)}>
            Новая карта
          </button>
        </div>
      </div>
      {error && <p className="notice error">{error}</p>}
      <div className="draft-grid">
        {drafts.map((d) => (
          <a className="draft-card" href={`#/editor/${d.id}`} key={d.id}>
            <h2>{d.definition.title}</h2>
            <p>
              {d.definition.placements.length} объектов ·{' '}
              {d.definition.encounters.reduce((n, e) => n + e.count, 0)} врагов
            </p>
            <small>
              {d.publishedRevision
                ? `Опубликована версия ${d.publishedRevision}`
                : 'Не опубликовано'}
            </small>
          </a>
        ))}
      </div>
      {!drafts.length && (
        <p className="muted">Пока нет черновиков. Создайте новую карту или скопируйте тестовую.</p>
      )}
    </section>
  );
}
function DraftEditor({ session, draftId }: { session: Session; draftId: string }) {
  const editor = useRef<EditorSession | null>(null),
    scene = useRef<EditorScene | null>(null),
    canvas = useRef<HTMLCanvasElement>(null),
    host = useRef<HTMLDivElement>(null),
    tool = useRef({ selected: null as string | null, palette: null as string | null, rotation: 0 });
  const [definition, setDefinition] = useState<DungeonDefinitionV1 | null>(null),
    [selected, setSelected] = useState<string | null>(null),
    [palette, setPalette] = useState<string | null>(null),
    [rotation, setRotation] = useState(0),
    [tab, setTab] = useState('map'),
    [savedHash, setSavedHash] = useState(''),
    [testHash, setTestHash] = useState<string | null>(null),
    [busy, setBusy] = useState(''),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [classId, setClass] = useState('witch'),
    [trials, setTrials] = useState<
      { classId: string; seed: number; outcome: string; ticks: number }[]
    >([]);
  const sync = () => {
    if (editor.current) setDefinition(editor.current.getDraft());
  };
  const run = useCallback((command: EditorCommand) => {
    editor.current?.execute(command);
    if (editor.current) setDefinition(editor.current.getDraft());
  }, []);
  useEffect(() => {
    let cancelled = false;
    api
      .getDraft(draftId)
      .then((d) => {
        if (cancelled) return;
        editor.current = new EditorSession(d.definition, {
          catalog: CATALOG,
          authorId: session.user.id,
        });
        setDefinition(d.definition);
        setSavedHash(hashData(d.definition));
        setTestHash(d.lastPlaytestHash);
      })
      .catch((e) => setError(String(e)));
    return () => {
      cancelled = true;
    };
  }, [draftId, session.user.id]);
  const loaded = !!definition;
  useEffect(() => {
    if (!loaded || !canvas.current || !host.current || !editor.current) return;
    const view = new EditorScene({
      canvas: canvas.current,
      catalog: CATALOG,
      definition: editor.current.getDraft(),
      onPickPlacement: (id) => {
        if (id) {
          setSelected(id);
          setPalette(null);
          tool.current = { ...tool.current, selected: id, palette: null };
        }
      },
      onPlace: (x, z) => {
        const t = tool.current;
        if (t.selected)
          run({ kind: 'move-placement', placementId: t.selected, position: [x, 0, z] });
        else if (t.palette && editor.current)
          run(addPlacementCommand(editor.current.getDraft(), t.palette, x, z, t.rotation));
      },
    });
    scene.current = view;
    view.engine.runRenderLoop(() => view.render());
    const resize = new ResizeObserver(() => {
      if (host.current) {
        const r = host.current.getBoundingClientRect();
        view.engine.setSize(r.width, r.height);
        view.resize();
      }
    });
    resize.observe(host.current);
    return () => {
      resize.disconnect();
      view.engine.stopRenderLoop();
      view.dispose();
      scene.current = null;
    };
  }, [loaded, run, draftId]);
  useEffect(() => {
    tool.current = { selected, palette, rotation };
    if (definition) scene.current?.update(definition, selected, palette, rotation);
  }, [definition, selected, palette, rotation]);
  const patch = (value: Partial<DungeonDefinitionV1>) => run({ kind: 'patch-draft', patch: value });
  const clearTool = () => {
    setSelected(null);
    setPalette(null);
    tool.current = { selected: null, palette: null, rotation: 0 };
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).matches('input,select,textarea')) return;
      if (e.code === 'Escape') clearTool();
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') {
        e.preventDefault();
        if (e.shiftKey) editor.current?.redo();
        else editor.current?.undo();
        sync();
      }
      if (e.code === 'Delete' && tool.current.selected) {
        run({ kind: 'remove-placement', placementId: tool.current.selected });
        clearTool();
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [run]);
  const save = async () => {
    if (!editor.current) throw new Error('Карта не загружена');
    const d = editor.current.getDraft();
    const response = await api.saveDraft(draftId, d);
    const hash = hashData(response.draft.definition);
    setSavedHash(hash);
    return hash;
  };
  const action = async (kind: 'save' | 'test' | 'validate' | 'publish') => {
    setBusy(kind);
    setError('');
    setNotice('');
    try {
      const hash = await save();
      if (kind === 'save') setNotice('Черновик сохранён.');
      if (kind === 'test') {
        const response = await api.playtestDraft(draftId, hash, buildForClass(classId).build);
        sessionStorage.setItem(
          'arpg.playtest',
          JSON.stringify({
            definition: editor.current!.getDraft(),
            draftId,
            draftHash: hash,
            run: response.run,
          }),
        );
        location.hash = `/play/draft?mode=playtest&class=${classId}`;
      }
      if (kind === 'validate' || kind === 'publish') {
        if (kind === 'publish') {
          const fresh = await api.getDraft(draftId);
          setTestHash(fresh.lastPlaytestHash);
          if (fresh.lastPlaytestHash !== hash)
            throw new Error('Сначала победите босса в проверке этой версии карты.');
        }
        const assessment = await api.combatValidation(draftId);
        setTrials(assessment.trials);
        if (!assessment.valid)
          throw new Error('Боевые лимиты превышены. Уменьшите количество врагов или зон.');
        if (kind === 'publish') {
          const result = await api.publishDraft(draftId, hash);
          setNotice(`Опубликована версия ${result.revision}. Карта доступна в атласе.`);
        } else
          setNotice(
            'Проверка по трём классам и двум seed завершена. Результаты — во вкладке проверки.',
          );
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy('');
    }
  };
  if (!definition)
    return (
      <section>
        <h1>Редактор</h1>
        <p>{error || 'Загрузка карты…'}</p>
      </section>
    );
  const template = templateForDungeon(definition, CATALOG)!,
    boss = CATALOG.bosses[definition.boss.archetypeId]!,
    validation = editor.current!.validate(),
    dirty = hashData(definition) !== savedHash,
    current = definition.placements.find((p) => p.id === selected);
  const combat = definition.combat ?? {
    schemaVersion: 1 as const,
    combatRulesetVersion: CATALOG.combatRulesetVersion,
    boss: definition.boss,
    enemyOverrides: {},
    mapRules: [],
  };
  const bossPatch = (value: Partial<DungeonDefinitionV1['boss']>) =>
    patch({ boss: { ...definition.boss, ...value } });
  return (
    <section className="workshop-view" aria-busy={!!busy}>
      <div className="workshop-bar">
        <div className="workshop-title">
          <a href="#/editor">← Черновики</a>
          <input
            className="title-input"
            aria-label="Название карты"
            value={definition.title}
            onChange={(e) => patch({ title: e.target.value })}
            maxLength={80}
          />
          <span className="save-pill">{dirty ? 'Есть изменения' : 'Сохранено'}</span>
        </div>
        <div className="workshop-actions">
          <button
            disabled={!editor.current?.canUndo() || !!busy}
            onClick={() => {
              editor.current?.undo();
              sync();
            }}
          >
            Отменить
          </button>
          <button
            disabled={!editor.current?.canRedo() || !!busy}
            onClick={() => {
              editor.current?.redo();
              sync();
            }}
          >
            Повторить
          </button>
          <button disabled={!!busy} onClick={() => void action('save')}>
            Сохранить
          </button>
          <label>
            Класс
            <select value={classId} onChange={(e) => setClass(e.target.value)}>
              {Object.keys(CATALOG.classes).map((id) => (
                <option key={id} value={id}>
                  {CATALOG.classes[id]!.title}
                </option>
              ))}
            </select>
          </label>
          <button disabled={!!busy || !validation.valid} onClick={() => void action('test')}>
            Проверить в игре
          </button>
          <button
            className="primary"
            disabled={!!busy || !validation.valid}
            onClick={() => void action('publish')}
          >
            {busy === 'publish' ? 'Проверка перед публикацией…' : 'Опубликовать'}
          </button>
        </div>
      </div>
      {error && (
        <p className="notice error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}
      {busy === 'validate' && <p className="notice">Симуляция шести боевых сценариев…</p>}
      <div className="workshop-grid">
        <aside className="palette">
          <h2>Объекты</h2>
          <p>Выберите объект и укажите место на карте.</p>
          <div className="palette-grid">
            {template.allowedPrefabIds.map((id) => {
              const p = CATALOG.prefabs[id]!;
              return (
                <button
                  className={`palette-item ${palette === id ? 'active' : ''}`}
                  key={id}
                  onClick={() => {
                    setPalette(id);
                    setSelected(null);
                  }}
                >
                  <img src={p.thumbnail.dataUri} alt="" />
                  <span>{p.title}</span>
                </button>
              );
            })}
          </div>
          <label>
            Поворот
            <select value={rotation} onChange={(e) => setRotation(Number(e.target.value))}>
              {[0, 90, 180, 270].map((v) => (
                <option key={v} value={v}>
                  {v}°
                </option>
              ))}
            </select>
          </label>
          <button onClick={clearTool}>Снять выбор</button>
          <p className="muted">Escape — снять выбор. Delete — убрать объект. Ctrl+Z — отменить.</p>
        </aside>
        <div className="editor-stage" ref={host} style={busy ? { pointerEvents: 'none' } : {}}>
          <canvas className="editor-canvas" ref={canvas} aria-label="Редактор карты" />
          <div className="editor-hint">
            {current
              ? `Перемещение: ${current.id}`
              : palette
                ? 'Щёлкните, чтобы разместить объект'
                : 'Выберите объект на карте'}{' '}
            · сетка 0,5 · колесо: масштаб · СКМ: сдвиг · ПКМ: поворот
          </div>
          {current && (
            <div className="selection-bar">
              <button
                onClick={() =>
                  run({
                    kind: 'rotate-placement',
                    placementId: current.id,
                    rotationY: normalizeRotation(current.rotationY + 90),
                  })
                }
              >
                Повернуть 90°
              </button>
              <button
                onClick={() => {
                  run({ kind: 'remove-placement', placementId: current.id });
                  clearTool();
                }}
              >
                Удалить
              </button>
            </div>
          )}
        </div>
        <aside className="inspector">
          <div className="inspector-tabs" role="tablist">
            {[
              ['map', 'Карта'],
              ['encounters', 'Враги'],
              ['boss', 'Босс'],
              ['rules', 'Правила'],
              ['checks', 'Проверки'],
            ].map(([id, label]) => (
              <button
                key={id}
                aria-selected={tab === id}
                className={tab === id ? 'active' : ''}
                onClick={() => setTab(id!)}
              >
                {label}
              </button>
            ))}
          </div>
          <fieldset disabled={!!busy}>
            {tab === 'map' && (
              <>
                <label>
                  Шаблон
                  <select
                    value={definition.templateId}
                    onChange={(e) => {
                      const fresh = createStarterDraft(
                        CATALOG,
                        session.user.id,
                        definition.id,
                        definition.title,
                        e.target.value,
                      );
                      patch(fresh);
                      clearTool();
                    }}
                  >
                    {Object.values(CATALOG.templates).map((t) => (
                      <option value={t.id} key={t.id}>
                        {t.title} ({t.bounds.maxX - t.bounds.minX}×{t.bounds.maxZ - t.bounds.minZ})
                      </option>
                    ))}
                  </select>
                </label>
                <p className="muted">
                  Смена шаблона создаёт новую геометрию. Изменение можно отменить.
                </p>
                <h3>Вход и выход</h3>
                {(['spawn', 'exit'] as const).map((key) => (
                  <div className="coord-grid" key={key}>
                    {([0, 2] as const).map((axis) => (
                      <label key={axis}>
                        {key === 'spawn' ? 'Вход' : 'Выход'} {axis === 0 ? 'X' : 'Z'}
                        <input
                          type="number"
                          step={0.5}
                          value={definition[key].position[axis]}
                          onChange={(e) => {
                            const p = [...definition[key].position] as [number, number, number];
                            p[axis] = Number(e.target.value);
                            patch({ [key]: { position: p } });
                          }}
                        />
                      </label>
                    ))}
                  </div>
                ))}
                <label>
                  Награда
                  <select
                    value={definition.rewardTier}
                    onChange={(e) =>
                      run({ kind: 'set-reward-tier', tier: e.target.value as 'standard' })
                    }
                  >
                    <option value="standard">Обычная коллекционная</option>
                    <option value="greater">Редкая коллекционная</option>
                    <option value="cosmetic">Косметическая</option>
                  </select>
                </label>
                <p className="muted">Сервер проверит допустимость награды по сложности.</p>
                <h3>Зоны появления врагов</h3>
                {template.spawnZones.map((z, i) => (
                  <div key={z.id}>
                    <strong>{z.id}</strong>
                    <div className="coord-grid">
                      {(['x', 'z', 'radius'] as const).map((axis) => (
                        <label key={axis}>
                          {axis}
                          <input
                            type="number"
                            step={0.5}
                            value={z[axis]}
                            onChange={(e) =>
                              patch({
                                spawnZones: template.spawnZones.map((v, index) =>
                                  index === i ? { ...v, [axis]: Number(e.target.value) } : v,
                                ),
                              })
                            }
                          />
                        </label>
                      ))}
                    </div>
                  </div>
                ))}
              </>
            )}
            {tab === 'encounters' && (
              <>
                {definition.encounters.map((e) => (
                  <section key={e.id} className="encounter-row">
                    <h3>{e.id}</h3>
                    <label>
                      Враг
                      <select
                        value={e.mobId}
                        onChange={(v) =>
                          run({
                            kind: 'update-encounter',
                            encounterId: e.id,
                            patch: { mobId: v.target.value },
                          })
                        }
                      >
                        {Object.values(CATALOG.mobs).map((m) => (
                          <option value={m.id} key={m.id}>
                            {m.title}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="coord-grid">
                      <label>
                        Количество
                        <input
                          type="number"
                          min={1}
                          max={25}
                          value={e.count}
                          onChange={(v) =>
                            run({
                              kind: 'update-encounter',
                              encounterId: e.id,
                              patch: { count: Number(v.target.value) },
                            })
                          }
                        />
                      </label>
                      <label>
                        Зона
                        <select
                          value={e.spawnZoneId}
                          onChange={(v) =>
                            run({
                              kind: 'update-encounter',
                              encounterId: e.id,
                              patch: { spawnZoneId: v.target.value },
                            })
                          }
                        >
                          {template.spawnZones.map((z) => (
                            <option key={z.id}>{z.id}</option>
                          ))}
                        </select>
                      </label>
                    </div>
                    {(['healthMultiplier', 'damageMultiplier', 'speedMultiplier'] as const).map(
                      (key, i) => (
                        <NumberField
                          key={key}
                          label={['Здоровье ×', 'Урон ×', 'Скорость ×'][i]!}
                          value={e[key] ?? 1}
                          min={key === 'speedMultiplier' ? 0.85 : 0.8}
                          max={
                            key === 'healthMultiplier'
                              ? 1.6
                              : key === 'damageMultiplier'
                                ? 1.35
                                : 1.2
                          }
                          onChange={(value) =>
                            run({
                              kind: 'update-encounter',
                              encounterId: e.id,
                              patch: { [key]: value },
                            })
                          }
                        />
                      ),
                    )}
                    <button onClick={() => run({ kind: 'remove-encounter', encounterId: e.id })}>
                      Удалить встречу
                    </button>
                  </section>
                ))}
                <button
                  disabled={definition.encounters.length >= template.maxEncounters}
                  onClick={() =>
                    run({
                      kind: 'add-encounter',
                      encounter: {
                        id: nextEncounterId(definition),
                        mobId: 'ash-stalker',
                        count: 2,
                        spawnZoneId: template.spawnZones[0]!.id,
                      },
                    })
                  }
                >
                  Добавить встречу
                </button>
                <h3>Типы урона и сопротивления</h3>
                {[...new Set(definition.encounters.map((e) => e.mobId))].map((id) => {
                  const override = combat.enemyOverrides[id] ?? {};
                  const change = (value: Partial<typeof override>) =>
                    patch({
                      combat: {
                        ...combat,
                        enemyOverrides: {
                          ...combat.enemyOverrides,
                          [id]: { ...override, ...value },
                        },
                      },
                    });
                  return (
                    <section key={id}>
                      <strong>{CATALOG.mobs[id]?.title}</strong>
                      <label>
                        Урон
                        <select
                          value={override.damageType ?? ''}
                          onChange={(e) =>
                            change({
                              damageType: e.target.value
                                ? (e.target.value as DamageType)
                                : undefined,
                            })
                          }
                        >
                          <option value="">Исходный</option>
                          {DAMAGE_TYPES.map((t) => (
                            <option key={t}>{t}</option>
                          ))}
                        </select>
                      </label>
                      {DAMAGE_TYPES.map((t) => (
                        <NumberField
                          key={t}
                          label={`${t} сопротивление Δ`}
                          value={override.resistanceDelta?.[t] ?? 0}
                          min={-0.15}
                          max={0.2}
                          onChange={(v) =>
                            change({ resistanceDelta: { ...override.resistanceDelta, [t]: v } })
                          }
                        />
                      ))}
                    </section>
                  );
                })}
              </>
            )}
            {tab === 'boss' && (
              <>
                <label>
                  Босс
                  <select
                    value={boss.id}
                    onChange={(e) => {
                      const b = CATALOG.bosses[e.target.value]!;
                      bossPatch({
                        archetypeId: b.id,
                        selectedAbilityIds: b.abilities.slice(0, 3).map((a) => a.abilityId) as [
                          string,
                          string,
                          string,
                        ],
                        damageOverrides: {},
                      });
                    }}
                  >
                    {Object.values(CATALOG.bosses).map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.title}
                      </option>
                    ))}
                  </select>
                </label>
                {([0, 1, 2] as const).map((i) => (
                  <label key={i}>
                    Способность {i + 1}
                    <select
                      value={definition.boss.selectedAbilityIds[i]}
                      onChange={(e) =>
                        run({ kind: 'set-boss-ability', slot: i, abilityId: e.target.value })
                      }
                    >
                      {boss.abilities.map((a) => (
                        <option key={a.abilityId} value={a.abilityId}>
                          {a.title}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
                {definition.boss.selectedAbilityIds.map((id) => {
                  const a = boss.abilities.find((v) => v.abilityId === id);
                  return (
                    a && (
                      <label key={id}>
                        {a.title}: тип урона
                        <select
                          value={definition.boss.damageOverrides[id] ?? a.allowedDamageTypes[0]}
                          onChange={(e) =>
                            run({
                              kind: 'set-boss-damage',
                              abilityId: id,
                              damageType: e.target.value,
                            })
                          }
                        >
                          {a.allowedDamageTypes.map((t) => (
                            <option key={t}>{t}</option>
                          ))}
                        </select>
                      </label>
                    )
                  );
                })}
                {(['healthMultiplier', 'damageMultiplier', 'speedMultiplier'] as const).map(
                  (key, i) => (
                    <NumberField
                      key={key}
                      label={['Здоровье ×', 'Урон ×', 'Скорость ×'][i]!}
                      value={definition.boss[key] ?? 1}
                      min={
                        key === 'healthMultiplier' ? 0.9 : key === 'speedMultiplier' ? 0.85 : 0.8
                      }
                      max={
                        key === 'healthMultiplier' ? 1.35 : key === 'speedMultiplier' ? 1.15 : 1.25
                      }
                      onChange={(value) => bossPatch({ [key]: value })}
                    />
                  ),
                )}
                {DAMAGE_TYPES.map((t) => (
                  <NumberField
                    key={t}
                    label={`${t} сопротивление Δ`}
                    value={definition.boss.resistanceDelta?.[t] ?? 0}
                    min={-0.15}
                    max={0.2}
                    onChange={(v) =>
                      bossPatch({ resistanceDelta: { ...definition.boss.resistanceDelta, [t]: v } })
                    }
                  />
                ))}
              </>
            )}
            {tab === 'rules' &&
              Object.values(CATALOG.mapRules).map((rule) => {
                const instance = combat.mapRules.find((r) => r.ruleId === rule.ruleId);
                return (
                  <section className="rule-card" key={rule.ruleId}>
                    <label className="check-label">
                      <input
                        type="checkbox"
                        checked={!!instance}
                        onChange={(e) =>
                          e.target.checked
                            ? run({
                                kind: 'set-rule',
                                rule: {
                                  ruleId: rule.ruleId,
                                  version: rule.version,
                                  parameters: Object.fromEntries(
                                    rule.params.map((p) => [p.name, p.default]),
                                  ),
                                },
                              })
                            : run({ kind: 'remove-rule', ruleId: rule.ruleId })
                        }
                      />
                      {rule.title}
                    </label>
                    <p className="muted">{rule.description}</p>
                    {instance &&
                      rule.params.map((p) => (
                        <NumberField
                          key={p.name}
                          label={p.name}
                          min={p.min}
                          max={p.max}
                          step={p.kind === 'int' ? 1 : 0.05}
                          value={instance.parameters[p.name] ?? p.default}
                          onChange={(v) =>
                            run({
                              kind: 'set-rule',
                              rule: {
                                ...instance,
                                parameters: { ...instance.parameters, [p.name]: v },
                              },
                            })
                          }
                        />
                      ))}
                  </section>
                );
              })}
            {tab === 'checks' && (
              <>
                <h3>{validation.valid ? 'Ошибок нет' : 'Исправьте ошибки'}</h3>
                <p>
                  Испытание текущей версии:{' '}
                  {testHash === hashData(definition) ? 'Пройдено' : 'Не пройдено'}
                </p>
                <button disabled={!validation.valid} onClick={() => void action('validate')}>
                  Проверить боевые сценарии
                </button>
                {validation.diagnostics.map((d, i) => (
                  <p className={d.severity === 'error' ? 'error-text' : 'muted'} key={i}>
                    {d.message}
                  </p>
                ))}
                {trials.length > 0 && (
                  <table>
                    <thead>
                      <tr>
                        <th>Класс / seed</th>
                        <th>Результат</th>
                      </tr>
                    </thead>
                    <tbody>
                      {trials.map((t) => (
                        <tr key={t.classId + t.seed}>
                          <td>
                            {t.classId} / {t.seed}
                          </td>
                          <td>
                            {t.outcome} · {Math.round(t.ticks / 60)} c
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </>
            )}
          </fieldset>
        </aside>
      </div>
      <div className="workshop-status">
        <strong>
          {validation.valid
            ? 'Карта валидна'
            : `${validation.diagnostics.filter((d) => d.severity === 'error').length} ошибок`}
        </strong>
        <span>
          {definition.placements.length} / {template.maxPlacements} объектов
        </span>
        <span>
          {definition.encounters.reduce((n, e) => n + e.count, 0)} / {template.maxMobs} врагов
        </span>
        <span>Бюджет сложности: {validation.difficulty?.budget}</span>
      </div>
    </section>
  );
}
function NumberField({
  label,
  value,
  min,
  max,
  step = 0.05,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (n: number) => void;
}) {
  return (
    <label>
      {label}
      <input
        type="number"
        value={value}
        min={min}
        max={max}
        step={step}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  );
}
