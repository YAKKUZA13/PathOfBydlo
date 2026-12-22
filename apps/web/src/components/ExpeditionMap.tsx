import type { CompiledDungeon, FrameSnapshot, Vec2 } from '@arpg/game-domain';

export function ExpeditionMap({
  dungeon,
  progress,
  player,
}: {
  dungeon: CompiledDungeon;
  progress: NonNullable<FrameSnapshot['expedition']>;
  player: Vec2;
}) {
  if (!dungeon.expedition) return null;
  const { minX, maxX, minZ, maxZ } = dungeon.bounds;
  const count = progress.roomsRemaining.length;
  const active = new Set(progress.activeRooms);
  const goal = progress.exitUnlocked
    ? 'Дойдите до выхода'
    : count
      ? active.size
        ? `В бою · ${active.size} / осталось ${count}`
        : `Любая комната · осталось ${count}`
      : 'Победите босса';
  return (
    <aside className="expedition-map" aria-label={dungeon.title}>
      <svg viewBox={`${minX} ${minZ} ${maxX - minX} ${maxZ - minZ}`} aria-hidden="true">
        {dungeon.expedition.floor.map((rect) => (
          <rect
            key={`${rect.x}:${rect.z}`}
            x={rect.x - rect.width / 2}
            y={rect.z - rect.depth / 2}
            width={rect.width}
            height={rect.depth}
            fill="#776957"
          />
        ))}
        <polyline
          points={dungeon.expedition.alternate.map(({ x, z }) => `${x},${z}`).join(' ')}
          stroke="#d0b586"
          strokeWidth="1.25"
          strokeLinecap="round"
          strokeDasharray="1.6 1.8"
          fill="none"
        />
        {dungeon.expedition.rooms.map(
          (room) =>
            progress.roomsRemaining.includes(room.id) && (
              <circle
                key={room.id}
                cx={room.x}
                cy={room.z}
                r={active.has(room.id) ? 2.8 : 2.0}
                fill={active.has(room.id) ? '#f0ce84' : '#bb9b83'}
              />
            ),
        )}
        {!count && !progress.exitUnlocked && (
          <circle cx={dungeon.arenas[0]!.x} cy={dungeon.arenas[0]!.z} r={3} fill="#f0ce84" />
        )}
        <rect
          x={dungeon.exit.x - 2.1}
          y={dungeon.exit.z - 2.1}
          width={4.2}
          height={4.2}
          fill={progress.exitUnlocked ? '#b9d4a0' : '#ac9cba'}
        />
        <circle
          cx={player.x}
          cy={player.z}
          r={2}
          fill="#fff6dc"
          stroke="#221c2e"
          strokeWidth={0.8}
        />
      </svg>
      <p role="status">{goal}</p>
    </aside>
  );
}
