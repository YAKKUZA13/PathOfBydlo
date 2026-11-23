import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readJson = (filename) => JSON.parse(fs.readFileSync(filename, 'utf8').replace(/^\uFEFF/, ''));
const manifestPath = process.argv[2];
if (!manifestPath)
  throw new Error('Usage: node scripts/link-voxkera-artifacts.mjs <manifest.json>');
const manifest = readJson(manifestPath);
if (manifest.schemaVersion !== 1 || !Array.isArray(manifest.packages))
  throw new Error('Invalid package manifest');
const vendor = path.join(root, 'vendor', 'voxkera');
fs.mkdirSync(vendor, { recursive: true });
const packages = new Map();
for (const entry of manifest.packages) {
  if (!/^@voxkera\/[a-z-]+$/.test(entry.name) || path.basename(entry.filename) !== entry.filename)
    throw new Error('Unsafe package entry');
  const bytes = fs.readFileSync(
    path.join(path.dirname(path.resolve(manifestPath)), entry.filename),
  );
  const hash = createHash('sha256').update(bytes).digest('hex');
  if (hash !== entry.sha256) throw new Error(`Integrity mismatch: ${entry.name}`);
  const filename = entry.filename.replace(/\.tgz$/, `-${hash.slice(0, 16)}.tgz`);
  const target = path.join(vendor, filename);
  if (fs.existsSync(target)) {
    if (createHash('sha256').update(fs.readFileSync(target)).digest('hex') !== hash)
      throw new Error('Immutable artifact filename collision');
  } else fs.writeFileSync(target, bytes, { flag: 'wx' });
  packages.set(entry.name, { ...entry, filename, sha256: hash });
}
let changed = 0;
for (const parent of ['packages', 'apps'])
  for (const name of fs.readdirSync(path.join(root, parent))) {
    const filename = path.join(root, parent, name, 'package.json');
    if (!fs.existsSync(filename)) continue;
    const json = readJson(filename);
    let update = false;
    for (const kind of ['dependencies', 'devDependencies', 'peerDependencies']) {
      for (const [name, entry] of packages)
        if (json[kind]?.[name] !== undefined) {
          json[kind][name] = `file:../../vendor/voxkera/${entry.filename}`;
          update = true;
        }
    }
    if (update) {
      fs.writeFileSync(filename, JSON.stringify(json, null, 2) + '\n');
      changed++;
    }
  }
fs.writeFileSync(
  path.join(vendor, 'manifest.json'),
  JSON.stringify(
    {
      schemaVersion: 1,
      distribution: 'local-unreleased-artifacts',
      packages: [...packages.values()],
    },
    null,
    2,
  ) + '\n',
);
// Force npm to resolve engine entries again even when the development version
// equals the currently published version. Other dependency locks stay intact.
const lockPath = path.join(root, 'package-lock.json');
if (fs.existsSync(lockPath)) {
  const lock = readJson(lockPath);
  for (const key of Object.keys(lock.packages ?? {})) {
    if (key.includes('node_modules/@voxkera/') || /(?:^|\/)Voxkera\/packages\//i.test(key))
      delete lock.packages[key];
    else if (/^(packages|apps)\/[^/]+$/.test(key)) {
      const file = path.join(root, key, 'package.json');
      if (!fs.existsSync(file)) continue;
      const json = readJson(file);
      for (const kind of ['dependencies', 'devDependencies', 'peerDependencies']) {
        if (json[kind]) lock.packages[key][kind] = json[kind];
      }
    }
  }
  fs.writeFileSync(lockPath, JSON.stringify(lock, null, 2) + '\n');
}
console.log(
  `Linked ${packages.size} verified local artifacts in ${changed} workspace manifests; run npm install --ignore-scripts.`,
);
