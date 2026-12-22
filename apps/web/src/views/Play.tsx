import { collectFeedback, type Feedback } from '../combatFeedback';
import { CombatTrace } from '../combat-trace';
import { useEffect, useRef, useState } from 'react';
import { compileDungeon, generateExpedition, type ExpeditionTheme } from '@arpg/game-dungeon';
import { Simulation, type SimulationSetup } from '@arpg/game-simulation';
import {
  SIM_HZ,
  defaultBuildFor,
  resolveBuild,
  type CombatCommand,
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
} from '@arpg/game-client';
import type { RunResultDto, StartRunResponse } from '@arpg/game-protocol';
import { api, ApiError } from '../api';
import type { Session } from '../App';
import { CATALOG, CHARACTER_RECIPES } from '../content';
import { Hud } from '../components/Hud';
import { TouchControls } from '../components/TouchControls';
import { ExpeditionMap } from '../components/ExpeditionMap';
import { playCombatAudio } from '../combatAudio';
import { readPreferences } from './Settings';
import { atlasLink, loginLink } from '../dungeonLinks';
import { createLocalSimulation } from '../local-simulation';
import './Play.css';
export type PlayMode = 'sandbox' | 'ranked' | 'playtest';
interface PlaytestPayload {
  definition: DungeonDefinitionV1;
  draftId: string;
  draftHash: string;
  run?: StartRunResponse;
}
const hints = [
  'WASD или левый стик — движение',
  'Мышь или правый стик — прицеливание',
  'Попадите базовой атакой, чтобы восстановить ресурс',
  'Space — бесплатный перекат',
  '1, 2, 3 — активные навыки. Кровавая печать усиливает взрыв Бездны',
];
const touchHints = [
  'Левый стик — движение',
  'Потяните кнопку атаки, чтобы прицелиться',
  'Попадите атакой, чтобы восстановить ресурс',
  'Двойная стрелка — перекат',
  'Круглые кнопки слева от атаки — навыки',
];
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
  const debugEnabled = useRef(false);
  const [bindings] = useState(readBindings);
  const canvas = useRef<HTMLCanvasElement>(null),
    host = useRef<HTMLDivElement>(null),
    touch = useRef<TouchInput | null>(null),
    rendererRef = useRef<GameRenderer | null>(null),
    pause = useRef(false),
    reset = useRef(() => {}),
    done = useRef(false),
    tutorialStep = useRef(0);
  const feedback = useRef<Feedback[]>([]);
  const [snapshot, setSnapshot] = useState<FrameSnapshot | null>(null),
    [dungeon, setDungeon] = useState<CompiledDungeon | null>(null),
    [build, setBuild] = useState<ResolvedBuild | null>(null),
    [result, setResult] = useState<RunResultDto | null>(null),
    [error, setError] = useState(''),
    [paused, setPaused] = useState(false),
    [retry, setRetry] = useState(0),
    [showTouch, setTouch] = useState(() => matchMedia('(pointer: coarse)').matches),
    [banner, setBanner] = useState(''),
    [debug, setDebug] = useState(false),
    [diagnostics, setDiagnostics] = useState(''),
    [tutorial, setTutorial] = useState(0);
  const togglePause = () => {
    if (done.current) return;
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
      timer: number | undefined,
      inputTimer: number | undefined,
      runId: string | undefined,
      remoteDone = false,
      clearOnSend = false,
      inFlight = false,
      serverTick = 0,
      accumulator = 0,
      lastHud = 0,
      latest: Readonly<FrameSnapshot> | null = null,
      buffer: CombatCommand[] = [],
      lastBanner = 0;
    const playQuery = new URLSearchParams(location.hash.split('?')[1]);
    const trace = import.meta.env.DEV && playQuery.get('combatTrace') === '1'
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
    const observe = (events: readonly CombatEvent[]) => {
      if (sound) playCombatAudio(sound, events, latest, activeSkills);
      for (const e of events) {
        recent.push(e);
        if (recent.length > 10) recent.shift();
        if (e.kind === 'AttemptConsumed') {
          trace?.dropped(buffer, 'death');
          trace?.reset();
          buffer = [];
          input?.reset();
          setBanner(`Потеряна попытка. Осталось: ${e.attemptsRemaining}`);
          lastBanner = performance.now();
        }
        if (e.kind === 'ComboTriggered') {
          setBanner('Комбо: метка поглощена');
          lastBanner = performance.now();
        }
        if (e.kind === 'HitResolved' && e.sourceId === 'player' && tutorialStep.current === 2) {
          tutorialStep.current = 3;
          setTutorial(3);
        }
        if (e.kind === 'DodgeStarted' && e.actorId === 'player' && tutorialStep.current === 3) {
          tutorialStep.current = 4;
          setTutorial(4);
        }
        if (
          e.kind === 'ActionStarted' &&
          e.actorId === 'player' &&
          !e.actionId.includes('basic') &&
          tutorialStep.current === 4
        ) {
          tutorialStep.current = 5;
          setTutorial(5);
          localStorage.setItem('arpg.tutorial.done', '1');
        }
      }
    };
    const update = (s: Readonly<FrameSnapshot>, events: readonly CombatEvent[]) => {
      trace?.observe(s, events);
      latest = s;
      renderer?.pushSnapshot(s);
      renderer?.applyEvents(events);
      if (events.length || feedback.current.length) feedback.current = collectFeedback(feedback.current, events, s.tick);
      observe(events);
      if (performance.now() - lastHud > 80) {
        setSnapshot(s as FrameSnapshot);
        lastHud = performance.now();
      }
    };
    pause.current = false;
    done.current = false;
    setPaused(false);
    setError('');
    setSnapshot(null);
    setResult(null);
    setBanner('');
    setDebug(false);
    debugEnabled.current = false;
    tutorialStep.current = !prefs.tutorial || localStorage.getItem('arpg.tutorial.done') ? 5 : 0;
    setTutorial(tutorialStep.current);
    reset.current = () => {
      accumulator = 0;
      trace?.dropped(buffer, 'reset');
      trace?.reset();
      buffer = [];
      input?.reset();
      if (!sim && !local && runId) clearOnSend = true;
      if (sim || local) {
        const tick = local?.currentTick ?? sim!.currentTick;
        const commands: CombatCommand[] = [
          { kind: 'clear-input', tick, actorId: 'player' },
          { kind: 'move', tick, actorId: 'player', dir: { x: 0, z: 0 } },
          { kind: 'guard', tick, actorId: 'player', enabled: false },
          { kind: 'sprint', tick, actorId: 'player', enabled: false },
        ];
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
        if (mode !== 'sandbox' && !session) {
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
        }
        if (started) runId = started.runId;
        if (cancelled) {
          if (runId) void api.abandonRun(runId).catch(() => {});
          return;
        }
        compiled ??= compileDungeon(definition!, catalog);
        activeSkills = catalog.skills;
        setDungeon(compiled);
        const saved = session ? await api.hero() : null;
        const candidate = mode === 'ranked' ? saved?.builds[classId] : null;
        const resolved = resolveBuild(
          catalog,
          started?.build ?? candidate ?? defaultBuildFor(catalog, classId),
        );
        setBuild(resolved);
        if (cancelled) {
          if (runId) void api.abandonRun(runId).catch(() => {});
          return;
        }
        if (!canvas.current) throw new Error('Не удалось открыть игровой экран.');
        const simMode = playQuery.get('sim');
        const sandboxWorker = mode === 'sandbox' && typeof Worker === 'function' &&
          (simMode === 'worker' || (!import.meta.env.DEV && simMode !== 'main'));
        const typedGeometry = sandboxWorker && playQuery.get('architectureGeometry') === 'typed';
        renderer = GameRenderer.create({
          canvas: canvas.current,
          catalog,
          dungeon: compiled,
          characterRecipes: CHARACTER_RECIPES,
          quality: prefs.quality,
          diagnostics: import.meta.env.DEV,
          reducedMotion: prefs.reducedMotion,
          cosmeticId: saved?.equippedCosmetic,
          basicSkillId: resolved.basicSkillId,
          characterBounds: sandboxWorker && playQuery.get('bounds') === 'affine' ? 'affine' : undefined,
          reuseAnimationPose: sandboxWorker && playQuery.get('animationPose') === 'borrowed',
          reuseShaderDefines: sandboxWorker && playQuery.get('shaderDefines') === 'reuse',
          architectureGeometry: typedGeometry ? 'typed' : undefined,
          pavingResidency: typedGeometry && playQuery.get('pavingResidency') === 'paged'
            ? DEFAULT_PAVING_RESIDENCY : undefined,
          assetPreparation: playQuery.get('asset-policy') === 'hybrid'
            ? { playerCharacterId: catalog.classes[resolved.classId]?.characterId ?? 'witch' }
            : undefined,
        });
        rendererRef.current = renderer;
        const keyboard = new KeyboardMouseInput({
          canvas: canvas.current,
          toWorld: (x, y) => renderer?.screenToWorld(x, y) ?? null,
          bindings,
          onPress: trace ? key => trace.press(key) : undefined,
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
        const pad = new GamepadInput({ onPause: togglePause });
        touch.current = new TouchInput();
        input = new CompositeInput([keyboard, pad, touch.current]);
        const skillIds = resolved.skills.map(skill => skill.id);
        const sampleCommands = (tick: number) => {
          const raw = input!.sample(tick, 'player');
          // A gamepad pause can fire synchronously during sample().
          if (pause.current) return [];
          const commands = resolveSkillSlots(raw, skillIds);
          trace?.sample(commands, raw);
          if (tutorialStep.current === 0 && commands.some(c => c.kind === 'move' && Math.hypot(c.dir.x, c.dir.z) > .2)) {
            tutorialStep.current = 1;
            setTutorial(1);
          } else if (tutorialStep.current === 1 && commands.some(c => c.kind === 'aim')) {
            tutorialStep.current = 2;
            setTutorial(2);
          }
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
              const session = createLocalSimulation(setup, frame => {
                if (cancelled || done.current) return;
                if (frame.snapshot.tick !== latest?.tick || frame.events.length) update(frame.snapshot, frame.events);
                if (frame.snapshot.outcome) {
                  done.current = true;
                  if (frame.result) setResult({ ...frame.result, rewards: [] });
                  setSnapshot(frame.snapshot);
                }
              }, error => {
                if (!cancelled) { done.current = true; setError(error.message); }
              }, undefined, playQuery.get('snapshotTransport') === 'transfer' ? 'transfer' : 'clone',
              playQuery.get('snapshotDecode') === 'share-unchanged' ? 'share-unchanged' : 'fresh');
              local = session;
              latest = (await session.initial).snapshot;
              session.setPaused(pause.current);
              inputTimer = window.setInterval(() => {
                if (cancelled || done.current || pause.current) return;
                session.enqueue(sampleCommands(session.currentTick));
              }, 1000 / SIM_HZ);
            } catch (error) {
              local?.dispose();
              local = null;
              if (cancelled) return;
              console.warn('Using main-thread simulation after worker initialization failed', error);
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
          timer = window.setInterval(() => {
            if (cancelled || inFlight || remoteDone || pause.current || !runId) return;
            inFlight = true;
            if (clearOnSend) {
              buffer.unshift({ kind: 'clear-input', tick: serverTick, actorId: 'player' });
              clearOnSend = false;
            }
            const batch = buffer.splice(0, 72);
            const expected = serverTick;
            const commands = batch.map((c) => ({
              ...c,
              tick: expected + Math.min(5, Math.max(0, c.tick - expected)),
            }));
            const request = trace?.send(batch, commands);
            void api
              .stepRun(runId, { expectedTick: expected, steps: 6, commands })
              .then((r) => {
                if (cancelled) return;
                if (request !== undefined) trace?.response(request, r.events);
                serverTick = r.serverTick;
                update(r.snapshot, r.events);
                if (r.finished) {
                  remoteDone = true;
                  done.current = true;
                  setSnapshot(r.snapshot);
                  setResult(r.result ?? null);
                  window.clearInterval(timer);
                }
              })
              .catch(async (e) => {
                if (cancelled) return;
                if (request !== undefined) trace?.response(request, [], true);
                if (e instanceof ApiError && (e.code === 'TICK_MISMATCH' || e.code === 'NETWORK')) {
                  try {
                    const state = await api.runStatus(runId!);
                    serverTick = state.serverTick;
                    clearOnSend = true;
                    trace?.dropped(buffer, 'resync');
                    buffer = [];
                    update(state.snapshot, []);
                  } catch (reason) {
                    setError(String(reason));
                  }
                } else {
                  setError(e instanceof Error ? e.message : String(e));
                  window.clearInterval(timer);
                }
              })
              .finally(() => {
                inFlight = false;
              });
          }, 100);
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
          if (cancelled || !renderer || !input) return;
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
              const tick =
                sim?.currentTick ?? serverTick + Math.min(5, Math.floor(buffer.length / 6));
              const commands = sampleCommands(tick);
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
                buffer.push(...commands);
                if (buffer.length > 144) {
                  trace?.dropped(buffer.slice(0, -144), 'buffer-overflow');
                  buffer = buffer.slice(-144);
                }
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
      window.clearInterval(timer);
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
    bindings,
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
        : atlasLink(dungeonId);
  if (error)
    return (
      <section className="empty-state">
        <h1>Не удалось продолжить забег</h1>
        <p role="alert">{error}</p>
        <button onClick={() => setRetry((v) => v + 1)}>Повторить</button>
        <a className="button" href={leave}>
          Вернуться
        </a>
      </section>
    );
  const player = snapshot?.entities.find((entity) => entity.kind === 'player');
  const activeHint = tutorial < 5 && snapshot && !paused && !result && (
    <div className={showTouch ? 'touch-hint' : 'tutorial'}>
      <span>{(showTouch ? touchHints : hints)[tutorial]}</span>
      <button
        aria-label="Скрыть подсказки"
        onClick={() => {
          tutorialStep.current = 5;
          setTutorial(5);
          localStorage.setItem('arpg.tutorial.done', '1');
        }}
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
                : 'Атлас'}
          </a>
        )}
        {!snapshot && <div className="play-loading">Загрузка подземелья…</div>}
        {snapshot && build && (
          <Hud
            feedback={feedback.current}
            snapshot={snapshot}
            build={build}
            mode={mode}
            location={rendererRef.current?.floorName ?? dungeon?.title}
            floorHint={rendererRef.current?.floorHint(snapshot)}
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
            hint={showTouch ? activeHint : undefined}
          />
        )}
        {snapshot && rendererRef.current?.floorName && !paused && !result && (
          <div className="floor-change" key={rendererRef.current.floorName}>
            <span>{rendererRef.current.floorName}</span>
          </div>
        )}
        {!showTouch && activeHint}
        {dungeon?.expedition && snapshot?.expedition && player && !paused && !result && (
          <ExpeditionMap
            dungeon={dungeon}
            progress={snapshot.expedition}
            player={player.pose.position}
          />
        )}
        {paused && !result && (
          <div className="game-dialog">
            <h2>Пауза</h2>
            <button className="button primary" onClick={togglePause}>
              Продолжить
            </button>
            <button onClick={() => setRetry((v) => v + 1)}>Начать заново</button>
            {showTouch && <button onClick={toggleTouch}>Скрыть сенсорное управление</button>}
            <a className="button" href={leave}>
              Выйти из забега
            </a>
          </div>
        )}
        {result && (
          <div className="game-dialog">
            <h1>{result.outcome === 'victory' ? 'Подземелье пройдено' : 'Попытки закончились'}</h1>
            <p>
              {Math.floor(result.durationTicks / 3600)} мин{' '}
              {Math.floor(result.durationTicks / 60) % 60} с · потеряно попыток:{' '}
              {result.attemptsUsed}
            </p>
            {result.rewards.map((r) => (
              <p key={r.rewardId}>Награда: {r.title}</p>
            ))}
            {mode === 'playtest' && result.outcome === 'victory' && (
              <p>
                Проверка этой версии завершена. Можно вернуться в редактор и опубликовать карту.
              </p>
            )}
            <a className="button primary" href={leave}>
              {expeditionSeed !== undefined
                ? 'Новая экспедиция'
                : mode === 'playtest'
                  ? 'Вернуться в редактор'
                  : 'Вернуться в атлас'}
            </a>
            <button onClick={() => setRetry((v) => v + 1)}>Пройти ещё раз</button>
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
