import { RunSummary } from '../components/RunSummary';
import { CourtyardTutorial, finished } from '../courtyardTutorial';
import { collectFeedback, type Feedback } from '../combatFeedback';
import { isTrainingTarget, trainingDungeon } from '@arpg/game-content';
import { CombatTrace } from '../combat-trace';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import {
  compileDungeon,
  dungeonRevisionHash,
  generateExpedition,
  type ExpeditionTheme,
} from '@arpg/game-dungeon';
import { Simulation, type SimulationSetup } from '@arpg/game-simulation';
import {
  ATTEMPTS_PER_RUN,
  catalogIssue,
  validateBuild,
  SIM_HZ,
  detourXpFor,
  defaultBuildFor,
  resolveBuild,
  type CombatEvent,
  type CompiledDungeon,
  type DungeonDefinitionV1,
  type FrameSnapshot,
  type ResolvedBuild,
} from '@arpg/game-domain';
import {
  CompositeInput,
  DEFAULT_PAVING_RESIDENCY,
  GamepadInput,
  GameRenderer,
  KeyboardMouseInput,
  TouchInput,
  resolveSkillSlots,
  readBindings,
  readPadBindings,
} from '@arpg/game-client';
import type { RunResultDto, StartRunResponse } from '@arpg/game-protocol';
import { api } from '../api';
import { RemoteInput, releaseControls } from '../remote-input';
import type { Session } from '../App';
import { CATALOG, CHARACTER_RECIPES } from '../content';
import { Hud } from '../components/Hud';
import { TouchControls } from '../components/TouchControls';
import { ExpeditionMap } from '../components/ExpeditionMap';
import { playCombatAudio } from '../combatAudio';
import { readPreferences } from './Settings';
import { atlasLink, dungeonLink, loginLink } from '../dungeonLinks';
import { createLocalSimulation } from '../local-simulation';
import type { Workshop } from '../frame-changes';
import './Play.css';

const FrameReview = import.meta.env.DEV ? lazy(() => import('../frame-review')) : null;

export type PlayMode = 'sandbox' | 'ranked' | 'playtest';
interface PlaytestPayload {
  definition: DungeonDefinitionV1;
  draftId: string;
  draftHash: string;
  run?: StartRunResponse;
}
export function PlayView({
  session,
  dungeonId,
  mode,
  classId,
  revision,
  expeditionSeed,
  expeditionTheme,
}: {
  session: Session | null;
  dungeonId: string;
  mode: PlayMode;
  classId: string;
  revision?: number;
  expeditionSeed?: number;
  expeditionTheme?: ExpeditionTheme;
}) {
  const [query] = useState(() => new URLSearchParams(location.hash.split('?')[1]));
  const practice = mode === 'sandbox' && expeditionSeed === undefined;
  const savedTraining = practice && query.get('build') === 'saved';
  const target = practice ? query.get('target') : null;
  const training = isTrainingTarget(target) ? target : null;
  const debugEnabled = useRef(false);
  const [bindings] = useState(readBindings);
  const [padBindings] = useState(readPadBindings);
  const usingPad = useRef(false);
  const canvas = useRef<HTMLCanvasElement>(null),
    host = useRef<HTMLDivElement>(null),
    touch = useRef<TouchInput | null>(null),
    rendererRef = useRef<GameRenderer | null>(null),
    pause = useRef(false),
    inspecting = useRef(false),
    workshop = useRef<Workshop | null>(null),
    reset = useRef(() => {}),
    done = useRef(false),
    guide = useRef<CourtyardTutorial | null>(null);
  const feedback = useRef<Feedback[]>([]);
  const [snapshot, setSnapshot] = useState<FrameSnapshot | null>(null),
    [dungeon, setDungeon] = useState<CompiledDungeon | null>(null),
    [build, setBuild] = useState<ResolvedBuild | null>(null),
    [result, setResult] = useState<RunResultDto | null>(null),
    [error, setError] = useState(''),
    [paused, setPaused] = useState(false),
    [reviewing, setReviewing] = useState(false),
    [retry, setRetry] = useState(0),
    [showTouch, setTouch] = useState(() => matchMedia('(pointer: coarse)').matches),
    [banner, setBanner] = useState(''),
    [debug, setDebug] = useState(false),
    [diagnostics, setDiagnostics] = useState(''),
    [tutorial, setTutorial] = useState(finished);
  const review = useCallback((active: boolean) => {
    inspecting.current = active;
    setReviewing(active);
  }, []);
  const togglePause = () => {
    if (done.current || inspecting.current) return;
    pause.current = !pause.current;
    reset.current();
    setPaused(pause.current);
  };
  const toggleTouch = () => {
    reset.current();
    setTouch((v) => !v);
  };
  useEffect(() => {
    let cancelled = false,
      renderer: GameRenderer | null = null,
      sim: Simulation | null = null,
      local: ReturnType<typeof createLocalSimulation> | null = null,
      input: CompositeInput | null = null,
      observer: ResizeObserver | null = null,
      remote: RemoteInput | undefined,
      inputTimer: number | undefined,
      runId: string | undefined,
      remoteDone = false,
      serverTick = 0,
      accumulator = 0,
      lastHud = 0,
      latest: Readonly<FrameSnapshot> | null = null,
      lastBanner = 0;
    const playQuery = query;
    const trace =
      import.meta.env.DEV && playQuery.get('combatTrace') === '1'
        ? new CombatTrace(undefined, playQuery.get('traceHz') === '30' ? 30 : 60)
        : undefined;
    let payload: PlaytestPayload | undefined;
    const prefs = readPreferences();
    feedback.current = [];
    const recent: CombatEvent[] = [];
    let simMs = 0,
      lastDebug = 0;
    let sound: AudioContext | null = null;
    const enableSound = () => {
      if (prefs.sound) {
        sound ??= new AudioContext();
        void sound.resume();
      }
    };
    let activeSkills = CATALOG.skills;
    const sideRooms = new Map<string, number>();
    let clearedEnemies = 0;
    const observe = (events: readonly CombatEvent[]) => {
      if (sound) playCombatAudio(sound, events, latest, activeSkills);
      for (const e of events) {
        recent.push(e);
        if (recent.length > 10) recent.shift();
        if (e.kind === 'EncounterCleared' && sideRooms.has(e.encounterId)) {
          clearedEnemies += sideRooms.get(e.encounterId)!;
          sideRooms.delete(e.encounterId);
          const xp = detourXpFor(clearedEnemies);
          setBanner(
            'Боковой зал зачищен · до +10% маны' + (xp ? ' · +' + xp + ' опыта при победе' : ''),
          );
          lastBanner = performance.now();
        }
        if (e.kind === 'AttemptConsumed') {
          remote?.reset();
          trace?.reset();
          input?.reset();
          setBanner(`Потеряна попытка. Осталось: ${e.attemptsRemaining}`);
          lastBanner = performance.now();
        }
      }
    };
    const update = (s: Readonly<FrameSnapshot>, events: readonly CombatEvent[]) => {
      trace?.observe(s, events);
      latest = s;
      renderer?.pushSnapshot(s);
      renderer?.applyEvents(events);
      if (events.length || feedback.current.length)
        feedback.current = collectFeedback(feedback.current, events, s.tick);
      observe(events);
      const lesson = guide.current;
      if (lesson && lesson.step !== finished) {
        const before = lesson.step;
        lesson.observe(s, events);
        if (before !== lesson.step) setTutorial(lesson.step);
      }
      if (performance.now() - lastHud > 80) {
        setSnapshot(s as FrameSnapshot);
        lastHud = performance.now();
      }
    };
    pause.current = false;
    review(false);
    workshop.current = null;
    done.current = false;
    setPaused(false);
    setError('');
    setSnapshot(null);
    setResult(null);
    setBanner('');
    setDebug(false);
    debugEnabled.current = false;
    guide.current = null;
    usingPad.current = false;
    setTutorial(finished);
    reset.current = () => {
      accumulator = 0;
      remote?.reset();
      trace?.reset();
      input?.reset();
      if (sim || local) {
        const tick = local?.currentTick ?? sim!.currentTick;
        const commands = releaseControls(tick);
        if (local) {
          local.setPaused(pause.current);
          local.enqueue(commands);
        } else for (const command of commands) sim!.enqueue(command);
      }
    };
    const background = () => {
      if (!done.current) {
        pause.current = true;
        reset.current();
        setPaused(true);
      }
    };
    const overview = (event: KeyboardEvent) => {
      if (event.code === 'KeyM' && !event.repeat && !pause.current && !done.current)
        renderer?.toggleOverview();
    };
    window.addEventListener('keydown', overview);
    window.addEventListener('blur', background);
    document.addEventListener('visibilitychange', background);
    window.addEventListener('pointerdown', enableSound);
    window.addEventListener('keydown', enableSound);
    void (async () => {
      try {
        if ((mode !== 'sandbox' || savedTraining) && !session) {
          location.hash = loginLink(location.hash);
          return;
        }
        let definition: DungeonDefinitionV1 | undefined,
          compiled: CompiledDungeon | undefined,
          catalog = CATALOG,
          started: StartRunResponse | undefined;
        if (expeditionSeed !== undefined) {
          const generated = generateExpedition(expeditionSeed, catalog, expeditionTheme);
          catalog = generated.catalog;
          compiled = generated.dungeon;
        } else if (training) {
          definition = trainingDungeon(training);
        } else if (mode === 'playtest') {
          const raw = sessionStorage.getItem('arpg.playtest');
          if (!raw) throw new Error('Сначала откройте проверку карты из редактора.');
          payload = JSON.parse(raw) as PlaytestPayload;
          definition = payload.definition;
          started = payload.run;
          delete payload.run;
          sessionStorage.setItem('arpg.playtest', JSON.stringify(payload));
          if (!started) started = (await api.playtestDraft(payload.draftId, payload.draftHash)).run;
        } else {
          const detail = await api.dungeon(dungeonId, revision);
          definition = detail.definition;
          if (detail.catalogHash && detail.catalogHash !== CATALOG.catalogHash)
            catalog = await api.catalog(detail.catalogHash);
          const issue = catalogIssue(
            detail.catalogHash ?? '',
            detail.catalogHash ? catalog : undefined,
            CATALOG,
            detail.simulationVersion,
          );
          if (issue) throw new Error(issue.message);
          if (dungeonRevisionHash(definition, catalog) !== detail.summary.revisionHash)
            throw new Error(
              'Карта не совпадает с опубликованной ревизией. Выберите актуальную версию карты.',
            );
        }
        if (started) runId = started.runId;
        if (cancelled) {
          if (runId) void api.abandonRun(runId).catch(() => {});
          return;
        }
        compiled ??= compileDungeon(definition!, catalog);
        let recipes = CHARACTER_RECIPES;
        if (import.meta.env.DEV && mode === 'sandbox') {
          const { openWorkshop } = await import('../frame-changes');
          if (cancelled) return;
          const state = openWorkshop({ dungeon: compiled, catalog, recipes }, localStorage);
          workshop.current = state;
          compiled = state.dungeon;
          recipes = state.recipes;
        }
        activeSkills = catalog.skills;
        setDungeon(compiled);
        const saved = session ? await api.hero() : null;
        const eligible = mode === 'ranked' && !saved?.rewardedDetours?.includes(dungeonId);
        for (const group of compiled.encounters) {
          if (group.optional) sideRooms.set(group.encounterId, eligible ? group.count : 0);
        }
        const candidate = mode === 'ranked' || savedTraining ? saved?.builds[classId] : null;
        if (savedTraining && !candidate)
          throw new Error('Сохранённый набор этого класса не найден.');
        const selectedBuild = started?.build ?? candidate ?? defaultBuildFor(catalog, classId);
        if (validateBuild(catalog, selectedBuild).some((d) => d.severity === 'error'))
          throw new Error(
            'Сборка несовместима с картой. Проверьте навыки и снаряжение в профиле или выберите другого героя.',
          );
        const resolved = resolveBuild(catalog, selectedBuild);
        if (
          prefs.tutorial &&
          mode !== 'playtest' &&
          !training &&
          !savedTraining &&
          compiled.id === 'crypt-of-ashes' &&
          compiled.exploration &&
          !compiled.expedition
        ) {
          guide.current = new CourtyardTutorial(resolved, localStorage);
          setTutorial(guide.current.step);
        }
        setBuild(resolved);
        if (cancelled) {
          if (runId) void api.abandonRun(runId).catch(() => {});
          return;
        }
        if (!canvas.current) throw new Error('Не удалось открыть игровой экран.');
        const simMode = playQuery.get('sim');
        const sandboxWorker =
          mode === 'sandbox' &&
          typeof Worker === 'function' &&
          (simMode === 'worker' || (!import.meta.env.DEV && simMode !== 'main'));
        const typedGeometry = sandboxWorker && playQuery.get('architectureGeometry') === 'typed';
        renderer = GameRenderer.create({
          canvas: canvas.current,
          catalog,
          dungeon: compiled,
          characterRecipes: recipes,
          presentation: workshop.current?.presentation,
          quality: prefs.quality,
          diagnostics: import.meta.env.DEV,
          reducedMotion: prefs.reducedMotion,
          cosmeticId: saved?.equippedCosmetic,
          basicSkillId: resolved.basicSkillId,
          characterBounds:
            sandboxWorker && playQuery.get('bounds') === 'affine' ? 'affine' : undefined,
          reuseAnimationPose: sandboxWorker && playQuery.get('animationPose') === 'borrowed',
          reuseShaderDefines: sandboxWorker && playQuery.get('shaderDefines') === 'reuse',
          architectureGeometry: typedGeometry ? 'typed' : undefined,
          pavingResidency:
            typedGeometry && playQuery.get('pavingResidency') === 'paged'
              ? DEFAULT_PAVING_RESIDENCY
              : undefined,
          assetPreparation:
            playQuery.get('asset-policy') === 'hybrid'
              ? { playerCharacterId: catalog.classes[resolved.classId]?.characterId ?? 'witch' }
              : undefined,
        });
        rendererRef.current = renderer;
        const keyboard = new KeyboardMouseInput({
          canvas: canvas.current,
          toWorld: (x, y) => renderer?.screenToWorld(x, y) ?? null,
          bindings,
          onPress: trace ? (key) => trace.press(key) : undefined,
          isBlocked: () => pause.current,
          onPause: togglePause,
          onDebug: () => {
            if (import.meta.env.DEV)
              setDebug((v) => {
                debugEnabled.current = !v;
                return !v;
              });
          },
        });
        const pad = new GamepadInput({ onPause: togglePause, bindings: padBindings });
        touch.current = new TouchInput();
        input = new CompositeInput([keyboard, pad, touch.current]);
        const skillIds = resolved.skills.map((skill) => skill.id);
        const sampleCommands = (tick: number) => {
          const raw = input!.sample(tick, 'player');
          // A gamepad pause can fire synchronously during sample().
          if (pause.current) return [];
          const commands = resolveSkillSlots(raw, skillIds);
          trace?.sample(commands, raw);
          usingPad.current = input!.activeSource === pad;
          return commands;
        };
        observer = new ResizeObserver(() => {
          if (host.current && renderer) {
            const r = host.current.getBoundingClientRect();
            if (!r.width || !r.height) return;
            renderer.engine.setSize(r.width, r.height);
            const minHeight = compiled?.exploration ? 18 : 15;
            const minWidth = compiled?.exploration ? 18 : 11;
            renderer.setViewHeight(Math.max(minHeight, (minWidth * r.height) / r.width));
          }
        });
        if (host.current) observer.observe(host.current);
        if (mode === 'sandbox') {
          const setup: SimulationSetup = {
            runId: `sandbox-${Date.now()}`,
            seed: expeditionSeed ?? 42,
            finishAfterEncounters: !!training,
            catalog:
              catalog.dodgeTravelProfile === 'roll'
                ? catalog
                : { ...catalog, dodgeTravelProfile: 'roll' },
            dungeon: compiled,
            build: resolved,
            rulesetVersion: catalog.combatRulesetVersion,
          };
          if (sandboxWorker) {
            try {
              const session = createLocalSimulation(
                setup,
                (frame) => {
                  if (cancelled || done.current) return;
                  if (frame.receipts) trace?.receiveWorker(frame.receipts);
                  if (frame.snapshot.tick !== latest?.tick || frame.events.length)
                    update(frame.snapshot, frame.events);
                  if (frame.snapshot.outcome) {
                    done.current = true;
                    if (frame.result) setResult({ ...frame.result, rewards: [] });
                    setSnapshot(frame.snapshot);
                  }
                },
                (error) => {
                  if (!cancelled) {
                    done.current = true;
                    setError(error.message);
                  }
                },
                undefined,
                playQuery.get('snapshotTransport') === 'transfer' ? 'transfer' : 'clone',
                playQuery.get('snapshotDecode') === 'share-unchanged' ? 'share-unchanged' : 'fresh',
              );
              local = session;
              latest = (await session.initial).snapshot;
              session.setPaused(pause.current);
              inputTimer = window.setInterval(() => {
                if (cancelled || done.current || pause.current) return;
                const commands = sampleCommands(session.currentTick);
                session.enqueue(commands, undefined, trace?.workerIds(commands));
              }, 1000 / SIM_HZ);
            } catch (error) {
              local?.dispose();
              local = null;
              if (cancelled) return;
              console.warn(
                'Using main-thread simulation after worker initialization failed',
                error,
              );
            }
          }
          if (!local) {
            sim = new Simulation(setup);
            latest = sim.getSnapshot();
          }
        } else {
          started ??= await api.startRun({
            dungeonId,
            revision: compiled.revision,
            build: resolved.build,
            chainId: new URLSearchParams(location.hash.split('?')[1]).get('chain') ?? undefined,
          });
          runId = started.runId;
          serverTick = started.serverTick;
          latest = started.snapshot;
          remote = new RemoteInput(serverTick, {
            trace,
            step: (batch) => api.stepRun(runId!, batch),
            status: () => api.runStatus(runId!),
            apply: (r) => {
              serverTick = r.serverTick;
              update(r.snapshot, r.events);
              if (r.finished) {
                remoteDone = true;
                done.current = true;
                setSnapshot(r.snapshot);
                setResult(r.result ?? null);
              }
            },
            fail: (e) => setError(e instanceof Error ? e.message : String(e)),
          });
        }
        if (cancelled) {
          if (runId) void api.abandonRun(runId).catch(() => {});
          return;
        }
        renderer.pushSnapshot(latest!);
        setSnapshot(latest as FrameSnapshot);
        if (import.meta.env.DEV)
          (window as unknown as { __arpg?: unknown }).__arpg = {
            sim,
            renderer,
            combatTrace: () => trace?.report(),
            snapshot: () => latest,
            tick: () => local?.currentTick ?? sim?.currentTick ?? serverTick,
            inputs: input,
            touch: touch.current,
            keyboard,
            gamepad: pad,
          };
        renderer.engine.runRenderLoop(() => {
          if (cancelled || !renderer || !input || (import.meta.env.DEV && inspecting.current))
            return;
          const dt = Math.min(0.1, renderer.engine.getDeltaTime() / 1000);
          if (pause.current) {
            pad.sample(local?.currentTick ?? sim?.currentTick ?? serverTick, 'player');
            pad.reset();
          }
          if (local) local.pull();
          else if (!pause.current && !done.current) {
            accumulator += dt;
            let steps = 0;
            while (accumulator >= 1 / 60 && steps < 6) {
              if (remote && !remote.canSample) {
                accumulator = Math.min(accumulator, 0.1);
                break;
              }
              const tick = sim?.currentTick ?? remote!.tick;
              const commands = sampleCommands(tick);
              if (pause.current) break;
              if (sim) {
                for (const c of commands) sim.enqueue(c);
                const start = performance.now(),
                  step = sim.step({ checksum: false, onCommand: trace?.applied });
                simMs = performance.now() - start;
                update(step.snapshot, step.events);
                if (step.snapshot.outcome) {
                  done.current = true;
                  const r = sim.getResult();
                  if (r) setResult({ ...r, rewards: [] });
                  setSnapshot(step.snapshot);
                }
              } else {
                remote!.sample(commands);
              }
              accumulator -= 1 / 60;
              steps++;
              if (done.current) break;
            }
          }
          if (lastBanner && performance.now() - lastBanner > 2200) {
            setBanner('');
            lastBanner = 0;
          }
          if (import.meta.env.DEV && debugEnabled.current && performance.now() - lastDebug > 250) {
            lastDebug = performance.now();
            setDiagnostics(
              JSON.stringify(
                {
                  simulation: sim?.getDiagnostics(),
                  tick: local?.currentTick ?? sim?.currentTick ?? serverTick,
                  checksum: sim?.getStateHash(),
                  simStepMs: simMs,
                  entities: latest?.entities.length,
                  renderer: renderer.stats(),
                  events: recent,
                },
                null,
                2,
              ),
            );
          }
          const p = latest?.entities.find((e) => e.kind === 'player');
          const aim = p?.aim;
          let marker = renderer.getAimPoint();
          if (p && aim)
            marker =
              aim.kind === 'worldPoint'
                ? aim.value
                : {
                    x: p.pose.position.x + aim.value.x * (aim.distance ?? 7),
                    z: p.pose.position.z + aim.value.z * (aim.distance ?? 7),
                  };
          renderer.setAimMarker(p?.groundAim?.point ?? marker, !!p?.groundAim?.reason);
          renderer.render(pause.current);
          if (latest && !pause.current) trace?.submit(latest);
        });
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => {
      cancelled = true;
      remote?.stop();
      window.clearInterval(inputTimer);
      observer?.disconnect();
      renderer?.engine.stopRenderLoop();
      input?.dispose();
      touch.current = null;
      renderer?.dispose();
      rendererRef.current = null;
      sim?.dispose();
      local?.dispose();
      void sound?.close();
      if (runId && !remoteDone) void api.abandonRun(runId).catch(() => {});
      window.removeEventListener('blur', background);
      document.removeEventListener('visibilitychange', background);
      window.removeEventListener('pointerdown', enableSound);
      window.removeEventListener('keydown', overview);
      window.removeEventListener('keydown', enableSound);
      if (import.meta.env.DEV) delete (window as unknown as { __arpg?: unknown }).__arpg;
    };
  }, [
    session,
    dungeonId,
    mode,
    classId,
    revision,
    retry,
    expeditionSeed,
    expeditionTheme,
    training,
    savedTraining,
    query,
    bindings,
    review,
  ]);
  const leave =
    expeditionSeed !== undefined
      ? '#/expedition'
      : mode === 'playtest'
        ? (() => {
            try {
              const p = JSON.parse(
                sessionStorage.getItem('arpg.playtest') ?? '{}',
              ) as PlaytestPayload;
              return `#/editor/${p.draftId}`;
            } catch {
              return '#/editor';
            }
          })()
        : training || savedTraining
          ? dungeonLink(dungeonId, revision)
          : atlasLink(dungeonId);
  if (error)
    return (
      <section className="empty-state">
        <h1>Не удалось продолжить забег</h1>
        <p role="alert">{error}</p>
        {revision !== undefined && mode !== 'playtest' && (
          <a className="button primary" href={dungeonLink(dungeonId)}>
            Открыть актуальную версию карты
          </a>
        )}
        <button onClick={() => setRetry((v) => v + 1)}>Повторить</button>
        <a className="button" href={leave}>
          Вернуться
        </a>
      </section>
    );
  const player = snapshot?.entities.find((entity) => entity.kind === 'player');
  const lesson = guide.current;
  const activeHint = lesson &&
    tutorial < finished &&
    player &&
    snapshot?.exploration &&
    !paused &&
    !result && (
      <div className="tutorial">
        <b>
          {tutorial + 1}/{finished}
        </b>
        <span>
          {lesson.hint(
            player,
            bindings,
            padBindings,
            showTouch ? 'touch' : usingPad.current ? 'pad' : 'keys',
            snapshot.exploration.requiredGroupsRemaining,
          )}
        </span>
        <button onClick={() => setTutorial(lesson.next())}>
          {tutorial === finished - 1 ? 'Понятно' : 'Дальше'}
        </button>
        <button
          aria-label="Скрыть подсказки"
          title="Пропустить обучение"
          onClick={() => setTutorial(lesson.next(true))}
        >
          ×
        </button>
      </div>
    );
  return (
    <section className={`play-view ${showTouch ? 'has-touch' : ''}`}>
      <div className="play-stage" ref={host}>
        <canvas ref={canvas} className="play-canvas" aria-label="Игровое поле" tabIndex={0} />
        {!showTouch && (
          <a className="play-exit" href={leave}>
            ←{' '}
            {expeditionSeed !== undefined
              ? 'Экспедиции'
              : mode === 'playtest'
                ? 'Редактор'
                : training || savedTraining
                  ? 'Карта'
                  : 'Атлас'}
          </a>
        )}
        {!snapshot && <div className="play-loading">Загрузка подземелья…</div>}
        {snapshot && build && !result && (
          <Hud
            feedback={feedback.current}
            snapshot={snapshot}
            build={build}
            mode={mode}
            location={rendererRef.current?.floorName ?? dungeon?.title}
            floorHint={rendererRef.current?.floorHint(snapshot, tutorial < finished)}
            paused={paused}
            bindings={bindings}
            banner={banner}
            onOverview={
              rendererRef.current?.hasOverview
                ? () => rendererRef.current?.toggleOverview()
                : undefined
            }
            onPause={togglePause}
            onHeal={() => touch.current?.press('heal')}
            onAction={(action) => touch.current?.press(action)}
            touch={showTouch}
          />
        )}
        {snapshot && rendererRef.current?.floorName && !paused && !result && (
          <div className="floor-change" key={rendererRef.current.floorName}>
            <span>{rendererRef.current.floorName}</span>
          </div>
        )}
        {activeHint}
        {dungeon?.expedition && snapshot?.expedition && player && !paused && !result && (
          <ExpeditionMap
            dungeon={dungeon}
            progress={snapshot.expedition}
            player={player.pose.position}
          />
        )}
        {FrameReview &&
          reviewing &&
          paused &&
          !result &&
          rendererRef.current &&
          workshop.current && (
            <Suspense
              fallback={
                <button className="game-dialog" onClick={() => review(false)}>
                  К паузе
                </button>
              }
            >
              <FrameReview
                renderer={rendererRef.current}
                session={workshop.current}
                review={review}
                restart={() => setRetry((v) => v + 1)}
              />
            </Suspense>
          )}
        {paused && !reviewing && !result && (
          <div className="game-dialog">
            <h2>Пауза</h2>
            <button className="button primary" onClick={togglePause}>
              Продолжить
            </button>
            {FrameReview && mode === 'sandbox' && dungeon && rendererRef.current && (
              <button onClick={() => review(true)}>Разобрать кадр</button>
            )}
            <button onClick={() => setRetry((v) => v + 1)}>Начать заново</button>
            {showTouch && <button onClick={toggleTouch}>Скрыть сенсорное управление</button>}
            <a className="button" href={leave}>
              Выйти из забега
            </a>
          </div>
        )}
        {result && (
          <div className="game-dialog run-result" role="dialog" aria-labelledby="run-title">
            <h1 id="run-title">
              {result.outcome === 'victory'
                ? training
                  ? 'Цель побеждена'
                  : 'Подземелье пройдено'
                : result.defeatSource || result.attemptsUsed >= ATTEMPTS_PER_RUN
                  ? 'Попытки закончились'
                  : 'Забег завершён'}
            </h1>
            {practice && (
              <p>
                {savedTraining ? 'Мой герой' : 'Тестовый набор'} ·{' '}
                {(result.durationTicks / SIM_HZ).toFixed(2)} с · начато базовых атак{' '}
                {result.telemetry.basicUsage} · применений навыков{' '}
                {build?.skills.reduce((n, s) => n + (result.telemetry.skillUsage[s.id] ?? 0), 0)} ·
                без наград
              </p>
            )}
            <p>
              {!practice && (
                <>
                  {Math.floor(result.durationTicks / 3600)} мин{' '}
                  {Math.floor(result.durationTicks / 60) % 60} с ·{' '}
                </>
              )}
              Потеряно попыток {result.attemptsUsed}
            </p>
            <RunSummary result={result} />
            {expeditionSeed !== undefined && <p>Экспедиция · без постоянных наград</p>}
            {result.outcome === 'defeat' && (
              <button className="primary button" onClick={() => setRetry((v) => v + 1)}>
                Повторить забег
              </button>
            )}
            {mode === 'playtest' && result.outcome === 'victory' && (
              <p>
                Проверка этой версии завершена. Можно вернуться в редактор и опубликовать карту.
              </p>
            )}
            <a className={result.outcome === 'victory' ? 'button primary' : 'button'} href={leave}>
              {expeditionSeed !== undefined
                ? 'Новая экспедиция'
                : mode === 'playtest'
                  ? 'Вернуться в редактор'
                  : training || savedTraining
                    ? 'Вернуться к карте'
                    : 'Вернуться в атлас'}
            </a>
            {result.outcome === 'victory' && (
              <button onClick={() => setRetry((v) => v + 1)}>Пройти ещё раз</button>
            )}
          </div>
        )}
        {import.meta.env.DEV && debug && <pre className="debug-overlay">{diagnostics}</pre>}
        {showTouch && touch.current && build && player && !paused && !result && (
          <TouchControls
            input={touch.current}
            build={build}
            player={player}
            toWorld={(x, y) => rendererRef.current?.screenToWorld(x, y) ?? null}
          />
        )}
        {!showTouch && !result && (
          <button
            className="touch-toggle"
            aria-label="Включить сенсорное управление"
            onClick={toggleTouch}
          >
            Сенсор
          </button>
        )}
      </div>
    </section>
  );
}
