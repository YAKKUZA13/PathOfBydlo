// Blackened steel over mail, with restrained brass edging. Inclusive voxel bounds.
export function regalia(model) {
  const part = (id) => model.parts.find((p) => p.id === id);
  const plate = (color, x, y, z, w, h, d) => ({
    kind: 'box',
    color,
    min: [x, y, z],
    max: [x + w - 1, y + h - 1, z + d - 1],
  });
  model.palette.push(
    { id: 'steel', color: [0.31, 0.31, 0.34] },
    { id: 'ridge', color: [0.45, 0.44, 0.45] },
    { id: 'brass', color: [0.56, 0.39, 0.17] },
    { id: 'lining', color: [0.17, 0.105, 0.14] },
  );
  model.quality.criticalFeatures = [
    'Open iron crown',
    'Slotted visor',
    'Fluted cuirass and chain mail',
    'Gold-edged split mantle',
    'Long tapered steel greatsword',
  ];
  const helmet = part('helmet');
  helmet.shapes = [
    plate('armor', -5, 63, -4, 11, 11, 10),
    plate('facet', -4, 74, -3, 9, 2, 8),
    plate('abyss', -5, 65, 6, 11, 7, 1),
    plate('steel', -5, 72, 6, 11, 1, 1),
    plate('facet', -4, 63, 5, 9, 2, 2),
    plate('steel', -2, 62, 6, 5, 2, 1),
    plate('abyss', -4, 76, -4, 9, 1, 9),
  ];
  for (let i = -2; i <= 2; i++) {
    helmet.shapes.push(
      plate(i === 0 ? 'ridge' : 'steel', i * 2, 64 + Math.abs(i), 7, 1, 7 - Math.abs(i), 1),
    );
  }
  for (const s of [-1, 1]) {
    helmet.shapes.push(
      plate('eye', s * 3 - 1, 71, 7, 3, 1, 1),
      plate('facet', s * 6, 66, -3, 1, 7, 9),
    );
  }
  const crown = [];
  for (const z of [-5, 5]) crown.push(plate('steel', -5, 73, z, 11, 2, 1));
  for (const x of [-6, 6]) crown.push(plate('steel', x, 73, -4, 1, 2, 9));
  for (const [x, z, height] of [
    [-5, -4, 8],
    [0, -5, 9],
    [5, -4, 8],
    [-6, 0, 9],
    [6, 0, 9],
    [-5, 5, 7],
    [5, 5, 7],
    [-2, 6, 10],
    [2, 6, 10],
  ]) {
    const dx = Math.sign(x),
      dz = Math.sign(z);
    crown.push(
      plate('facet', x, 73, z, 2, 4, 2),
      plate('steel', x + dx, 76, z + dz, 2, 3, 2),
      plate('ridge', x + 2 * dx, 79, z + 2 * dz, 1, height - 5, 1),
    );
  }
  // Back half of the open circlet sits between the upright tines.
  crown.push(
    plate('facet', -5, 78, -6, 12, 1, 1),
    plate('steel', -6, 78, -5, 1, 1, 6),
    plate('steel', 7, 78, -5, 1, 1, 6),
  );
  model.parts.push({ id: 'crown', parent: 'helmet', pivot: [0, 73, 0], shapes: crown });
  model.sockets.find((s) => s.id === 'helmet-top').position = [0, 84, 0];
  const torso = part('torso');
  torso.shapes = torso.shapes.filter((p) => p.color === 'armor');
  torso.shapes.push(
    plate('facet', -10, 51, 5, 21, 9, 2),
    plate('steel', -8, 50, 6, 17, 8, 2),
    plate('armor', -4, 49, 7, 9, 7, 2),
    plate('facet', -6, 58, 5, 13, 3, 2),
  );
  for (let x = -8; x <= 8; x += 2) {
    torso.shapes.push(
      plate('ridge', x, 52, 8 - Math.floor(Math.abs(x) / 6), 1, 6 - Math.abs(x) / 2, 1),
    );
  }
  for (let x = -11; x <= 11; x++) {
    torso.shapes.push(plate('brass', x, 48 + Math.floor((x * x) / 24), 9, 1, 1, 1));
  }
  const mail = [];
  for (let i = -4; i <= 4; i++) {
    const y = 26 + Math.abs(i) + (i % 2);
    mail.push(plate(i % 2 ? 'armor' : 'facet', i * 2 - 1, y, 5, 2, 49 - y, 2));
    for (let j = 0; j < 4; j++)
      mail.push(plate(j % 2 ? 'steel' : 'facet', i * 2, 30 + 4 * j + Math.abs(i % 2), 7, 1, 1, 1));
    mail.push(plate('lining', i * 2 - 1, y - 6, 4, 2, 7, 2));
  }
  mail.push(
    plate('abyss', -9, 38, 7, 19, 3, 2),
    plate('brass', -2, 37, 9, 5, 4, 1),
    plate('armor', -1, 38, 10, 3, 2, 1),
  );
  model.parts.push({ id: 'mail', parent: 'hips', pivot: [0, 39, 4], shapes: mail });
  for (const [name, sign] of [
    ['left', 1],
    ['right', -1],
  ]) {
    const shoulder = part(name + '-pauldron');
    // Keep the stepped profile but pull the outside edge toward the arm.
    shoulder.shapes = shoulder.shapes.slice(0, 5);
    for (const shape of shoulder.shapes) {
      for (const bound of [shape.min, shape.max]) bound[0] = Math.round(bound[0] * 0.78);
      if (shape.color === 'gold') shape.color = 'brass';
    }
    const mirror = (c, x, y, z, w, h, d) => plate(c, sign > 0 ? x : 1 - x - w, y, z, w, h, d);
    shoulder.shapes.push(
      mirror('armor', 11, 50, -5, 10, 6, 12),
      mirror('facet', 12, 53, 7, 8, 5, 1),
      mirror('brass', 11, 50, 7, 10, 1, 1),
      mirror('steel', 11, 61, -4, 7, 1, 10),
    );
    for (let i = 0; i < 3; i++) {
      shoulder.shapes.push(
        mirror('goldShade', 12 + i * 4, 48 - (i % 2) * 2, 7, 1, 3 + (i % 2) * 2, 1),
        mirror('brass', 12 + i * 4, 47 - (i % 2) * 2, 7, 1, 1, 1),
        mirror('abyss', 11 + i * 3, 59 - i, 6, 2, 2, 2),
      );
    }
    const cloak = part(name + '-cloak');
    for (const shape of cloak.shapes) {
      for (const bound of [shape.min, shape.max]) {
        bound[0] = Math.round(bound[0] * 0.75);
        bound[1] = Math.round(60 - (60 - bound[1]) * 0.86);
      }
      if (shape.color === 'goldLight' || shape.color === 'gold') shape.color = 'brass';
    }
    cloak.shapes.push(mirror('cloth', 12, 10, -7, 4, 43, 9), mirror('brass', 12, 10, 2, 1, 42, 1));
    if (sign > 0) {
      cloak.shapes.push(
        mirror('cloth', 16, 10, -6, 4, 43, 9),
        mirror('fold', 18, 12, 2, 2, 39, 2),
        mirror('brass', 19, 10, 4, 1, 41, 1),
        mirror('goldShade', 13, 10, 3, 7, 1, 1),
      );
    }
    const boot = part(name + '-boot');
    for (const shape of boot.shapes) if (shape.color.startsWith('gold')) shape.color = 'facet';
  }
  // Articulate the sword arm at the elbow. Both hands now hang below the pauldrons at rest.
  const arm = part('raised-arm');
  arm.shapes = [plate('armor', -18, 42, -3, 8, 14, 9), plate('facet', -19, 40, -2, 8, 5, 9)];
  const hand = part('sword-hand');
  hand.pivot = [-15, 42, 2];
  hand.shapes = [
    plate('armor', -19, 31, -1, 8, 12, 8),
    plate('steel', -19, 35, 6, 8, 7, 2),
    plate('goldShade', -20, 40, -1, 10, 2, 9),
    plate('abyss', -19, 27, 0, 8, 7, 8),
  ];
  for (let y = 28; y < 34; y += 2) hand.shapes.push(plate('facet', -19, y, 8, 8, 1, 1));
  const grip = [-16, 30, 6];
  model.sockets.push({ id: 'blade-tip', part: 'greatsword', position: [-16, 93, 6] });
  for (const id of ['grip', 'hand_l']) model.sockets.find((s) => s.id === id).position = grip;
  for (const id of ['greatsword', 'sword-hilt', 'blade-inlay']) part(id).pivot = grip;
  part('greatsword').shapes = [
    plate('facet', -20, 37, 5, 9, 43, 3),
    plate('steel', -19, 80, 5, 7, 4, 3),
    plate('steel', -18, 84, 5, 5, 4, 3),
    plate('steel', -17, 88, 6, 3, 3, 1),
    plate('ridge', -16, 91, 6, 1, 2, 1),
    plate('ridge', -20, 38, 5, 1, 42, 3),
    plate('ridge', -12, 38, 5, 1, 42, 3),
  ];
  part('blade-inlay').shapes = [
    plate('armor', -17, 38, 8, 3, 41, 1),
    plate('steel', -16, 39, 9, 1, 44, 1),
    plate('armor', -17, 38, 4, 3, 41, 1),
    plate('steel', -16, 39, 3, 1, 44, 1),
  ];
  part('sword-hilt').shapes = [
    plate('abyss', -17, 17, 5, 3, 21, 3),
    plate('facet', -18, 15, 4, 5, 4, 5),
    plate('armor', -23, 35, 4, 15, 2, 5),
    plate('brass', -19, 36, 4, 7, 1, 5),
    plate('steel', -17, 35, 9, 3, 3, 1),
  ];
}
