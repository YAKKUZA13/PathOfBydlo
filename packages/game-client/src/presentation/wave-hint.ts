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
  if (dungeon.expedition || dungeon.exploration) return () => undefined;
  const geometry = dungeon.obstacles.map(compiledToObstacle);
  let grid: NavGrid | undefined;
  let topology = '';
  let previous: { wave: number; index: number } | undefined;
  return (snapshot: FrameSnapshot, alpha: number, beta: number) => {
    if (snapshot.outcome || !snapshot.nextWaveId) return;
    const wave = dungeon.encounters.findIndex((e) => e.encounterId === snapshot.nextWaveId);
    const player = snapshot.entities.find((e) => e.kind === 'player');
    if (wave < 0 || !player || player.hp <= 0) return;
    const from = player.pose.position;
    const distance = (p: Vec2) => Math.hypot(p.x - from.x, p.z - from.z);
    const mob = snapshot.entities
      .filter((e) => e.kind === 'mob' && e.hp > 0 && e.encounterId === snapshot.nextWaveId)
      .sort((a, b) => distance(a.pose.position) - distance(b.pose.position))[0];
    const goal = mob?.pose.position ?? dungeon.encounters[wave]!.spawnZone;
    const label = 'Волна ' + (wave + 1) + ' из ' + dungeon.encounters.length;
    if (mob && distance(goal) < 4) return label;
    const broken = new Set(
      snapshot.entities.filter((e) => e.destructible?.broken).map((e) => e.id),
    );
    const obstacles = geometry.filter(
      (o, i) => o.blocksNav && !broken.has('destructible_' + dungeon.obstacles[i]!.placementId),
    );
    const clear = (to: Vec2) =>
      !obstacles.some((o) => sweepObstacleContact(from, to, player.radius, o));
    let target: Vec2 | undefined = goal;
    if (!clear(goal)) {
      const key = JSON.stringify([...broken]);
      if (!grid || key !== topology) {
        topology = key;
        grid = NavGrid.build(dungeon.bounds, 0.75, obstacles, player.radius + 0.08);
      }
      target = grid
        .pathBetween(from, goal)
        .reverse()
        .find((p) => distance(p) > 0.35 && clear(p));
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
    if (previous?.wave === wave && Math.abs(((sector - previous.index + 12) % 8) - 4) < 2 / 3)
      index = previous.index;
    previous = { wave, index };
    return ['→', '↘', '↓', '↙', '←', '↖', '↑', '↗'][index] + ' ' + label;
  };
}
