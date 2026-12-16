// The palette is converted before the shared albedo lift in finish().
export function heroParts(colors, glow) {
  const palette = Object.entries(colors).map(([id, hex]) => ({
    id,
    color: hex.match(/../g).map((c) => parseInt(c, 16) / 310),
    ...(id === 'eye' && { surface: { emissive: glow, emissiveStrength: 1.6 } }),
  }));
  const parts = [];
  function layer(id, parent, pivot) {
    const shapes = [];
    parts.push({ id, parent, pivot, shapes });
    // Bounds are exclusive on the far face. Mirror local bands for paired pieces.
    return (color, x, y, z, w, h, d, side = 1) =>
      shapes.push({
        kind: 'box',
        color,
        min: [side < 0 ? -x - w : x, y, z],
        max: [side < 0 ? -x : x + w, y + h, z + d],
      });
  }

  const sockets = [-1, 1].map((side) => ({
    id: side < 0 ? 'hand_l' : 'hand_r',
    part: side < 0 ? 'forearmL' : 'forearmR',
    position: [side * 10, 26, 2],
  }));
  return { parts, palette, sockets, layer };
}
