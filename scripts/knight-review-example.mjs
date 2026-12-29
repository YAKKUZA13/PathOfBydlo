import { readFile, writeFile } from 'node:fs/promises';

const output = process.argv[2];
if (!output) throw new Error('Usage: node scripts/knight-review-example.mjs <new-file.json>');
const recipe = JSON.parse(
  await readFile(new URL('../assets/characters/knight.json', import.meta.url), 'utf8'),
);
for (const [id, color] of Object.entries({
  armor: [0.08, 0.4, 0.53],
  facet: [0.22, 0.65, 0.73],
  cloth: [0.65, 0.08, 0.04],
  fold: [0.93, 0.21, 0.09],
  gold: [0.7, 0.85, 0.95],
  goldLight: [0.94, 1, 1],
  goldShade: [0.2, 0.39, 0.55],
}))
  recipe.palette.find((entry) => entry.id === id).color = color;
await writeFile(output, JSON.stringify(recipe, null, 2) + '\n', { flag: 'wx' });
