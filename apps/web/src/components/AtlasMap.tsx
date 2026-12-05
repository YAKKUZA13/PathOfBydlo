import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react';
import type { AtlasNodeDto } from '@arpg/game-protocol';
import type { AuthorChain } from '@arpg/game-domain';

type Point = { x: number; y: number };
type Size = { width: number; height: number };
type Camera = Point & { zoom: number };

const world: Size = { width: 1200, height: 800 };
const home: Camera = { x: world.width / 2, y: world.height / 2, zoom: 1 };
const officialLocations = new Map<string, Point>([
  ['frost-reliquary', { x: 289, y: 226 }],
  ['hollow-vestibule', { x: 642, y: 272 }],
  ['crypt-of-ashes', { x: 416, y: 478 }],
  ['ember-vault', { x: 912, y: 469 }],
]);
const officialRoutes = [
  ['frost-reliquary', 'hollow-vestibule', 'C366 217 385 241 435 249 S545 237 590 246 S624 260'],
  ['crypt-of-ashes', 'hollow-vestibule', 'C457 450 483 459 516 422 S534 353 583 334 S620 322'],
  ['hollow-vestibule', 'ember-vault', 'C685 285 684 328 738 345 S836 374 864 412 S898 447'],
] as const;
const districts = [
  { x: 254, y: 112, name: 'Ледяной кряж' },
  { x: 672, y: 150, name: 'Заброшенные ворота' },
  { x: 325, y: 593, name: 'Пепельный низ' },
  { x: 973, y: 298, name: 'Жаровни' },
] as const;

export function isOfficialLocation(id: string): boolean {
  return officialLocations.has(id);
}

export function arrangeAtlas(nodes: readonly AtlasNodeDto[]): ReadonlyMap<string, Point> {
  const points = new Map<string, Point>();
  const published = nodes.filter((node) => !officialLocations.has(node.id));
  for (const node of nodes) {
    const point = officialLocations.get(node.id);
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
  flame:
    'M12 22c-6 0-8-4-7-8 1-3 3-4 3-7 2 2 3 4 3 6 4-4 4-7 3-11 5 4 7 9 6 14-1 4-4 6-8 6Zm0 0c-3-2-3-5 0-8 0 2 2 3 2 5 0 1-1 2-2 3Z',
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
  switch (id) {
    case 'frost-reliquary':
      return 'frost';
    case 'hollow-vestibule':
      return 'gate';
    case 'crypt-of-ashes':
      return 'crypt';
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
                {districts.map(({ x, y, name }) => (
                  <text key={name} x={x} y={y} className="atlas-region-name" textAnchor="middle">
                    {name}
                  </text>
                ))}
                {officialRoutes.map(([from, to, curve]) => {
                  const a = visiblePoint(from);
                  const b = visiblePoint(to);
                  return (
                    a &&
                    b && (
                      <g key={`${from}-${to}`}>
                        <path
                          className="atlas-road-bed"
                          d={`M${a.x} ${a.y} ${curve} ${b.x} ${b.y}`}
                        />
                        <path className="atlas-road" d={`M${a.x} ${a.y} ${curve} ${b.x} ${b.y}`} />
                      </g>
                    )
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
                  data-landmark={officialLocations.has(node.id) || undefined}
                  data-site={locationGlyph(node.id)}
                  data-size={node.size}
                  data-label-edge={x < 76 ? 'left' : x > size.width - 76 ? 'right' : undefined}
                  key={node.id}
                  style={{ left: x, top: y }}
                  onClick={() => onSelect(node.id)}
                  aria-label={node.dungeon.title}
                  aria-pressed={selected === node.id}
                >
                  <span className="atlas-marker">
                    <AtlasGlyph name={locationGlyph(node.id)} />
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
