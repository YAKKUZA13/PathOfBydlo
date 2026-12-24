import {
  NavGrid,
  sweepObstacleContact,
  type Vec2,
  type FrameSnapshot,
  type CompiledDungeon,
} from '@arpg/game-domain';
import { compiledToObstacle } from '@arpg/game-simulation';

// Use a navigable waypoint when a straight arrow would point through a wall.
export function waveGuide(dungeon: CompiledDungeon) {
  const court = dungeon.templateId === 'ash-courtyard-v1' && dungeon.exploration;
  if (dungeon.expedition || (dungeon.exploration && !court)) return () => undefined;
  const required = new Set(dungeon.encounters.filter((e) => !e.optional).map((e) => e.encounterId));
  const geometry = dungeon.obstacles.map(compiledToObstacle);
  let grid: NavGrid | undefined;
  let topology = '';
  let previous: { wave: number; index: number } | undefined;
  return (snapshot: FrameSnapshot, alpha: number, beta: number) => {
    if (snapshot.outcome || (!court && !snapshot.nextWaveId)) return;
    if (court && (!snapshot.exploration || snapshot.entities.some((e) => e.kind === 'boss')))
      return;
    const wave = dungeon.encounters.findIndex((e) => e.encounterId === snapshot.nextWaveId);
    const player = snapshot.entities.find((e) => e.kind === 'player');
    if ((!court && wave < 0) || !player || player.hp <= 0) return;
    const from = player.pose.position;
    const distance = (p: Vec2) => Math.hypot(p.x - from.x, p.z - from.z);
    const mob = snapshot.entities
      .filter(
        (e) =>
          e.kind === 'mob' &&
          e.hp > 0 &&
          (court ? required.has(e.encounterId ?? '') : e.encounterId === snapshot.nextWaveId),
      )
      .sort((a, b) => distance(a.pose.position) - distance(b.pose.position))[0];
    const remaining = snapshot.exploration?.requiredGroupsRemaining;
    const goal =
      mob?.pose.position ??
      (court
        ? remaining === 0
          ? dungeon.arenas.find((a) => a.id === dungeon.boss.arenaId)
          : undefined
        : dungeon.encounters[wave]?.spawnZone);
    if (!goal) return;
    const label = court
      ? remaining
        ? 'Групп во дворе · ' + remaining
        : 'Ворота открыты'
      : 'Волна ' + (wave + 1) + ' из ' + dungeon.encounters.length;
    if (!court && mob && distance(goal) < 4) return label;
    const broken = new Set(
      snapshot.entities.filter((e) => e.destructible?.broken).map((e) => e.id),
    );
    const obstacles = geometry.filter(
      (o, i) => o.blocksNav && !broken.has('destructible_' + dungeon.obstacles[i]!.placementId),
    );
    // A rounded snapshot can put the player exactly tangent to a wall.
    const clear = (to: Vec2) =>
      !obstacles.some((o) =>
        sweepObstacleContact(from, to, court ? player.radius - 0.001 : player.radius, o),
      );
    let target: Vec2 | undefined = goal;
    // Limit courtyard lookahead so rounding to eight directions does not steer into the gallery wall.
    if ((court && distance(goal) > 3) || !clear(goal)) {
      const key = JSON.stringify([...broken]);
      if (!grid || key !== topology) {
        topology = key;
        grid = NavGrid.build(dungeon.bounds, 0.75, obstacles, player.radius + 0.08);
      }
      target = grid
        .pathBetween(from, goal)
        .reverse()
        .find((p) => distance(p) > 0.35 && (!court || distance(p) <= 3) && clear(p));
    }
    if (!target || distance(target) < 0.1) return label;
    const dx = target.x - from.x,
      dz = target.z - from.z;
    // Orthographic ArcRotateCamera right and downward axes on the XZ plane.
    const right = -Math.sin(alpha) * dx + Math.cos(alpha) * dz;
    const down = Math.cos(beta) * (Math.cos(alpha) * dx + Math.sin(alpha) * dz);
    // Leave a small dead band between sectors so a straight walk does
    // not flicker between two arrows near a 22.5 degree boundary.
    const sector = (Math.atan2(down, right) * 4) / Math.PI + 8;
    let index = Math.round(sector) % 8;
    if (
      !court &&
      previous?.wave === wave &&
      Math.abs(((sector - previous.index + 12) % 8) - 4) < 2 / 3
    )
      index = previous.index;
    previous = { wave, index };
    return ['→', '↘', '↓', '↙', '←', '↖', '↑', '↗'][index] + ' ' + label;
  };
}
