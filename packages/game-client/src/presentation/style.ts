import defaults from '../../../../assets/presentation.json';
import type { FixedWallDefinition } from '@arpg/game-domain';

/** Visual dimensions only. World collision and combat continue using the catalog. */
export interface Presentation {
  weapons: Record<string, number>;
  walls: Record<string, number[]>; // template/wall → [height multiplier, merlon height in world units]
}

export const DEFAULT_PRESENTATION: Presentation = defaults;

export function styledWalls(
  template: string,
  walls: readonly FixedWallDefinition[],
  style: Presentation,
) {
  return walls.map((wall) => {
    const [scale = 1, merlon = 0] = style.walls[template + '/' + wall.id] ?? [];
    return { ...wall, height: wall.height * scale, merlon };
  });
}
