import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react';
import type { AtlasNodeDto } from '@arpg/game-protocol';
import { SEED_DUNGEONS, TERRACES } from '@arpg/game-content';
import type { AuthorChain } from '@arpg/game-domain';

type Point = { x: number; y: number };
type Size = { width: number; height: number };
type Camera = Point & { zoom: number };

const world: Size = { width: 1200, height: 800 };
const home: Camera = { x: world.width / 2, y: world.height / 2, zoom: 1 };
const officialLocations = new Map<string, Point>([
  ...TERRACES.map(({ plan }) => [plan.id, { x: plan.atlas[0], y: plan.atlas[1] }] as const),
  ['royal-tomb', { x: 851, y: 198 }],
  ['eclipse-court', { x: 473, y: 670 }],
  ['frost-reliquary', { x: 261, y: 233 }],
  ['hollow-vestibule', { x: 661, y: 230 }],
  ['crypt-of-ashes', { x: 304, y: 539 }],
  ['ember-vault', { x: 946, y: 469 }],
  ['rime-causeway', { x: 392, y: 306 }],
  ['cinder-foundry', { x: 765, y: 520 }],
  ['drowned-cloister', { x: 584, y: 508 }],
]);

const officialRoutes = [
  ['hollow-vestibule', 'royal-tomb', 'C715 208 778 265'],
  ['drowned-cloister', 'eclipse-court', 'C571 567 485 565'],
  ...TERRACES.map(
    ({ plan }) =>
      ['cinder-foundry', plan.id, 'Q' + (plan.atlas[0] - 60) + ' ' + plan.atlas[1]] as const,
  ),
  [
    'frost-reliquary',
    'hollow-vestibule',
    'C312 222 334 207 376 218 S439 242 481 234 S545 233 582 242 S630 237',
  ],
  [
    'crypt-of-ashes',
    'hollow-vestibule',
    'C346 522 365 473 421 460 S486 472 516 434 S518 370 563 348 S606 277',
  ],
  ['hollow-vestibule', 'ember-vault', 'C716 247 712 314 756 342 S814 333 833 376 S867 435'],
  ['frost-reliquary', 'rime-causeway', 'C283 240 325 299 356 308 Q373 312'],
  ['crypt-of-ashes', 'drowned-cloister', 'C347 545 378 575 432 562 S481 528 515 532 Q555 538'],
  ['drowned-cloister', 'cinder-foundry', 'C607 514 637 558 660 550 S729 516'],
  ['cinder-foundry', 'ember-vault', 'C821 522 841 499 868 492 S911 478'],
] as const;

// Secondary paths on the terrain, without dungeon destinations.
const terrainPaths = [
  'M111 305 Q152 293 180 316 T253 362 Q316 375 392 306',
  'M261 233 Q236 285 253 362 T236 464 Q223 505 304 539',
  'M142 620 Q175 572 232 582 T304 539',
  'M236 464 Q273 427 323 441 T421 460',
  'M392 306 Q409 363 477 384 L516 434',
  'M421 460 Q429 542 475 554 T548 608 T678 650',
  'M516 434 Q567 458 584 508 T660 550 Q704 559 727 600 T775 642',
  'M563 348 Q618 365 641 402 T695 427 Q752 421 756 342',
  'M584 508 Q617 465 695 427 T833 376 Q865 332 923 317 T1055 259',
  'M756 342 Q791 293 798 254 T856 197',
  'M946 469 Q1000 454 1041 406',
  'M853 496 Q888 531 882 570 T955 627',
];

const districts = [
  { x: 243, y: 140, name: 'Ледяной кряж' },
  { x: 667, y: 145, name: 'Заброшенные ворота' },
  { x: 300, y: 650, name: 'Пепельный низ' },
  { x: 997, y: 335, name: 'Жаровни' },
] as const;

const officialAuthors = new Map(SEED_DUNGEONS.map(({ id, authorId }) => [id, authorId]));

export function isOfficialLocation(node: AtlasNodeDto): boolean {
  return officialAuthors.get(node.id) === node.dungeon.authorId;
}

export function arrangeAtlas(nodes: readonly AtlasNodeDto[]): ReadonlyMap<string, Point> {
  const points = new Map<string, Point>();
  const published = nodes.filter((node) => !isOfficialLocation(node));
  for (const node of nodes) {
    const point = isOfficialLocation(node) && officialLocations.get(node.id);
    if (point) points.set(node.id, point);
  }

  // Assign nearby free spots from the server's regional coordinates. Filters never affect placement.
  const columns = Math.max(10, Math.ceil(Math.sqrt((published.length + 16) * 1.5)));
  const rows = Math.max(7, Math.ceil((published.length + 16) / columns));
  const landmarks = [...points.values()];
  const slots = Array.from({ length: columns * rows }, (_, i) => ({
    x: 95 + ((i % columns) + (Math.floor(i / columns) % 2) * 0.35) * (1000 / columns),
    y: 105 + Math.floor(i / columns) * (575 / rows),
  }));
  const openSlots = slots.filter((spot) =>
    landmarks.every((p) => Math.hypot(p.x - spot.x, p.y - spot.y) > 40),
  );
  const candidates = openSlots.length >= published.length ? openSlots : slots;
  published.sort((a, b) => a.id.localeCompare(b.id));
  for (const node of published) {
    const target = { x: (node.x * world.width) / 100, y: (node.y * world.height) / 100 };
    let closest = 0;
    let best = Infinity;
    candidates.forEach((point, index) => {
      const distance = (point.x - target.x) ** 2 + (point.y - target.y) ** 2;
      if (distance < best) {
        best = distance;
        closest = index;
      }
    });
    const [point] = candidates.splice(closest, 1);
    if (point) points.set(node.id, point);
  }
  return points;
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(value, max));
}

const glyphs = {
  frost:
    'M12 2v20M3.34 7l17.32 10M3.34 17 20.66 7M8 4l4 3 4-3M8 20l4-3 4 3M3 11l4-2V5m14 8-4 2v4M3 13l4 2v4m14-8-4-2V5',
  gate: 'M3 21h18M5 20V9l7-6 7 6v11m-10 0v-8l3-3 3 3v8M3 8l9-7 9 7',
  crypt: 'M5 21h14M6 21V9h12v12M4 9l8-6 8 6M12 11v7m-3-4h6',
  grove: 'M12 2v20m0-14 3-3m-3 6L7 6m5 9 6-5m-6 7-6-5m3 10 3-3 3 3',
  flame:
    'M12 22c-6 0-8-4-7-8 1-3 3-4 3-7 2 2 3 4 3 6 4-4 4-7 3-11 5 4 7 9 6 14-1 4-4 6-8 6Zm0 0c-3-2-3-5 0-8 0 2 2 3 2 5 0 1-1 2-2 3Z',
  crown: 'M3 7l5 4 4-8 4 8 5-4-2 10H5ZM6 21h12M12 12v2',
  eclipse:
    'M12 1v3m0 16v3M1 12h3m16 0h3M6 6l-2-2m14 2 2-2M6 18l-2 2m14-2 2 2M19 12a7 7 0 1 1-14 0 7 7 0 1 1 14 0ZM10 6a6 6 0 0 0 7 10',
  marker: 'M12 2 22 12 12 22 2 12Z M12 8 16 12 12 16 8 12Z',
  center: 'M12 2v4m0 12v4M2 12h4m12 0h4M8 8h8v8H8z',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
};

export function AtlasGlyph({ name }: { name: keyof typeof glyphs }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={glyphs[name]} />
    </svg>
  );
}

export function locationGlyph(id: string): keyof typeof glyphs {
  if (TERRACES.some((l) => l.plan.id === id)) return 'crypt';
  switch (id) {
    case 'royal-tomb':
      return 'crown';
    case 'eclipse-court':
      return 'eclipse';
    case 'rime-causeway':
    case 'frost-reliquary':
      return 'frost';
    case 'hollow-vestibule':
      return 'gate';
    case 'crypt-of-ashes':
      return 'crypt';
    case 'drowned-cloister':
      return 'grove';
    case 'cinder-foundry':
    case 'ember-vault':
      return 'flame';
    default:
      return 'marker';
  }
}

export function AtlasMap({
  nodes,
  points,
  chains,
  activeChain,
  selected,
  focus,
  onSelect,
}: {
  nodes: readonly AtlasNodeDto[];
  points: ReadonlyMap<string, Point>;
  chains: readonly AuthorChain[];
  activeChain: string;
  selected?: string;
  focus?: Point;
  onSelect: (id: string) => void;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, Point>());
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });
  const [camera, setCamera] = useState(home);
  const [dragging, setDragging] = useState(false);
  const baseScale = Math.min(size.width / world.width, size.height / world.height);
  const minZoom = 1;
  const maxZoom = 3;

  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      setSize({ width: element.clientWidth, height: element.clientHeight });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (focus) setCamera((current) => ({ ...current, ...focus }));
  }, [focus]);

  const withinBounds = useCallback(
    (view: Camera): Camera => {
      const zoom = clamp(view.zoom, minZoom, maxZoom);
      const scale = baseScale * zoom;
      const halfX = Math.min(world.width / 2, size.width / (2 * scale));
      const halfY = Math.min(world.height / 2, size.height / (2 * scale));
      return {
        zoom,
        x: clamp(view.x, halfX, world.width - halfX),
        y: clamp(view.y, halfY, world.height - halfY),
      };
    },
    [baseScale, minZoom, size],
  );
  const view = baseScale ? withinBounds(camera) : home;
  const scale = baseScale * view.zoom;
  const offset = { x: size.width / 2 - view.x * scale, y: size.height / 2 - view.y * scale };

  const moveCamera = useCallback(
    (from: Point, to: Point, factor = 1) => {
      if (!baseScale) return;
      setCamera((current) => {
        const previous = withinBounds(current);
        const zoom = clamp(previous.zoom * factor, minZoom, maxZoom);
        return withinBounds({
          zoom,
          x:
            previous.x +
            (from.x - size.width / 2) / (baseScale * previous.zoom) -
            (to.x - size.width / 2) / (baseScale * zoom),
          y:
            previous.y +
            (from.y - size.height / 2) / (baseScale * previous.zoom) -
            (to.y - size.height / 2) / (baseScale * zoom),
        });
      });
    },
    [baseScale, minZoom, size, withinBounds],
  );
  const center = { x: size.width / 2, y: size.height / 2 };

  useEffect(() => {
    const element = viewport.current;
    if (!element || !baseScale) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = element.getBoundingClientRect();
      const spot = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? size.height : 1);
      moveCamera(spot, spot, Math.exp(-clamp(delta, -240, 240) * 0.002));
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, [baseScale, moveCamera, size.height]);

  const pointAt = (e: PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };
  const endPointer = (e: PointerEvent<HTMLDivElement>) => {
    pointers.current.delete(e.pointerId);
    if (!pointers.current.size) setDragging(false);
  };
  const shown = new Set(nodes.map((node) => node.id));
  const shownOfficial = new Set(nodes.filter(isOfficialLocation).map((node) => node.id));
  const visiblePoint = (id: string) => (shown.has(id) ? points.get(id) : undefined);

  return (
    <div className="atlas-viewport">
      <div
        ref={viewport}
        className="atlas-surface"
        role="region"
        aria-label="Карта подземелий"
        tabIndex={0}
        data-dragging={dragging || undefined}
        onPointerDown={(e) => {
          if (
            e.button !== 0 ||
            pointers.current.size === 2 ||
            (e.target as Element).closest('.atlas-node')
          )
            return;
          pointers.current.set(e.pointerId, pointAt(e));
          e.currentTarget.setPointerCapture(e.pointerId);
          setDragging(true);
        }}
        onPointerMove={(e) => {
          const previous = pointers.current.get(e.pointerId);
          if (!previous) return;
          const next = pointAt(e);
          const other = [...pointers.current].find(([id]) => id !== e.pointerId)?.[1];
          pointers.current.set(e.pointerId, next);
          if (other) {
            const midpoint = (p: Point) => ({ x: (p.x + other.x) / 2, y: (p.y + other.y) / 2 });
            const oldDistance = Math.hypot(previous.x - other.x, previous.y - other.y);
            moveCamera(
              midpoint(previous),
              midpoint(next),
              oldDistance > 4
                ? Math.max(4, Math.hypot(next.x - other.x, next.y - other.y)) / oldDistance
                : 1,
            );
          } else moveCamera(previous, next);
        }}
        onPointerUp={endPointer}
        onPointerCancel={endPointer}
        onLostPointerCapture={endPointer}
        onKeyDown={(e) => {
          if (e.currentTarget !== e.target) return;
          const steps: Record<string, Point> = {
            ArrowLeft: { x: 56, y: 0 },
            ArrowRight: { x: -56, y: 0 },
            ArrowUp: { x: 0, y: 56 },
            ArrowDown: { x: 0, y: -56 },
          };
          const step = steps[e.key];
          if (step) moveCamera(center, { x: center.x + step.x, y: center.y + step.y });
          else if (e.key === '+' || e.key === '=') moveCamera(center, center, 1.25);
          else if (e.key === '-') moveCamera(center, center, 0.8);
          else if (e.key === 'Home') setCamera(home);
          else return;
          e.preventDefault();
        }}
      >
        {Boolean(scale) && (
          <>
            <div
              className="atlas-terrain"
              style={{
                width: world.width,
                height: world.height,
                transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})`,
              }}
            >
              <svg
                className="atlas-edges"
                viewBox={`0 0 ${world.width} ${world.height}`}
                aria-hidden="true"
              >
                <g className="atlas-trails">
                  {terrainPaths.map((path) => (
                    <path key={path} d={path} />
                  ))}
                </g>
                {districts.map(({ x, y, name }) => (
                  <text key={name} x={x} y={y} className="atlas-region-name" textAnchor="middle">
                    {name}
                  </text>
                ))}
                {officialRoutes.map(([from, to, curve]) => {
                  if (!shownOfficial.has(from) || !shownOfficial.has(to)) return null;
                  const a = officialLocations.get(from)!;
                  const b = officialLocations.get(to)!;
                  const path = `M${a.x} ${a.y} ${curve} ${b.x} ${b.y}`;
                  const active = selected === from || selected === to;
                  return (
                    <g key={from + to} className={active ? 'atlas-route is-active' : 'atlas-route'}>
                      <path className="atlas-road-bed" d={path} />
                      <path className="atlas-road" d={path} />
                    </g>
                  );
                })}
                {chains.map((chain) => (
                  <g
                    key={chain.id}
                    className={`atlas-chain ${activeChain === chain.id ? 'is-active' : ''}`}
                  >
                    {chain.dungeonIds.slice(1).map((id, index) => {
                      const a = visiblePoint(chain.dungeonIds[index]!);
                      const b = visiblePoint(id);
                      if (!a || !b) return null;
                      const bend = Math.min(66, Math.hypot(b.x - a.x, b.y - a.y) / 5);
                      return (
                        <path
                          key={id}
                          d={`M${a.x},${a.y} Q${(a.x + b.x) / 2 + bend},${(a.y + b.y) / 2 - bend} ${b.x},${b.y}`}
                        />
                      );
                    })}
                  </g>
                ))}
              </svg>
            </div>
            {nodes.map((node) => {
              const point = points.get(node.id);
              if (!point) return null;
              const x = point.x * scale + offset.x;
              const y = point.y * scale + offset.y;
              // Keep offscreen locations available through the catalog rather than tabbing to clipped buttons.
              if (x < 24 || y < 24 || x > size.width - 24 || y > size.height - 24) return null;
              return (
                <button
                  className={`atlas-node ${node.dungeon.difficultyTier}`}
                  data-landmark={isOfficialLocation(node) || undefined}
                  data-site={isOfficialLocation(node) ? locationGlyph(node.id) : undefined}
                  data-size={node.size}
                  data-label-edge={x < 76 ? 'left' : x > size.width - 76 ? 'right' : undefined}
                  key={node.id}
                  style={{ left: x, top: y }}
                  onClick={() => onSelect(node.id)}
                  aria-label={node.dungeon.title}
                  aria-pressed={selected === node.id}
                >
                  <span className="atlas-marker">
                    <AtlasGlyph
                      name={isOfficialLocation(node) ? locationGlyph(node.id) : 'marker'}
                    />
                  </span>
                  <span className="atlas-marker-name">{node.dungeon.title}</span>
                </button>
              );
            })}
          </>
        )}
      </div>
      <div className="atlas-compass" aria-hidden="true">
        <span>С</span>
        <i />
      </div>
      <div className="atlas-map-legend" aria-hidden="true">
        <span>
          <i /> Маршрут выбранной карты
        </span>
      </div>
      <div className="atlas-map-controls">
        <button
          type="button"
          onClick={() => moveCamera(center, center, 1.25)}
          disabled={view.zoom >= maxZoom}
          aria-label="Приблизить карту"
          title="Приблизить"
        >
          <AtlasGlyph name="plus" />
        </button>
        <button
          type="button"
          onClick={() => moveCamera(center, center, 0.8)}
          disabled={view.zoom <= minZoom}
          aria-label="Отдалить карту"
          title="Отдалить"
        >
          <AtlasGlyph name="minus" />
        </button>
        <button
          type="button"
          onClick={() => setCamera(home)}
          aria-label="Вернуть общий вид карты"
          title="Общий вид"
        >
          <AtlasGlyph name="center" />
        </button>
      </div>
    </div>
  );
}
