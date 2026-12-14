// Run from voxkera-arpg with node --import tsx. The plan is trusted project code.
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const { TERRACE_PLANS } = await import(
  pathToFileURL(resolve('packages/game-content/src/terrace-plans.ts')).href
);
const matches = TERRACE_PLANS.filter((p) => p.id === process.argv[2]);
if (matches.length !== 1) throw Error('Expected one plan for the specified id');
const { floors, stairs } = matches[0];
const rooms = new Map();
for (const [index, floor] of floors.entries()) {
  for (const [id, [x, z]] of Object.entries(floor.rooms)) {
    if (rooms.has(id)) throw Error('Duplicate room ' + id);
    rooms.set(id, { index, x, z, links: [] });
  }
}
function connect([a, b], floor) {
  const u = rooms.get(a),
    v = rooms.get(b);
  if (!u || !v) throw Error('Unknown room in ' + a + '/' + b);
  const stair = floor === undefined;
  if (
    stair
      ? v.index !== u.index + 1 || u.x !== v.x
      : u.index !== floor ||
        v.index !== floor ||
        (u.x === v.x) === (u.z === v.z)
  )
    throw Error('Invalid connection ' + a + '/' + b);
  const key = stair
    ? 'S'
    : u.x !== v.x
      ? u.x < v.x
        ? 'D'
        : 'A'
      : u.z < v.z
        ? 'W'
        : 'S';
  const edge = { a, b };
  u.links.push({ to: b, key, edge });
  v.links.push({ to: a, key: { W: 'S', S: 'W', A: 'D', D: 'A' }[key], edge });
  return edge;
}
floors.forEach((f, index) => f.paths.forEach((p) => connect(p, index)));
const descents = stairs.map((s) => connect(s));
function reachable(skip) {
  const routes = new Map([['start', []]]);
  for (const [name, path] of routes) {
    for (const { to, key, edge } of rooms.get(name).links) {
      if (edge !== skip && !routes.has(to))
        routes.set(to, [...path, key + '→' + to]);
    }
  }
  return routes;
}
if (!rooms.has('start') || !rooms.has('gate'))
  throw Error('Missing start or gate');
const routes = reachable();
const lost = [...rooms.keys()].filter((k) => !routes.has(k));
if (lost.length) throw Error('Unreachable from start: ' + lost.join(', '));
const exits = descents.filter((e) => rooms.get(e.a).index === 0);
const required = descents.filter((e) => !reachable(e).has('gate'));
console.log(
  'Rooms',
  rooms.size,
  'floors',
  floors.length,
  'stairs',
  stairs.length,
);
console.log(
  'Required stairs to gate:',
  required.map((e) => e.a + '→' + e.b).join(', ') || 'none',
);
for (const { a, b } of exits)
  console.log(['start', ...routes.get(a), 'S↓' + b].join(' · '));
