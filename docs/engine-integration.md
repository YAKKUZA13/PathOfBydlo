# Voxkera integration

The engine upgrade adds named character handles, rest bounds/grounding, shared
and isolated material overrides, immutable pose composition, static voxel
templates and renderer-independent continuous XZ geometry. Character JSON and
gameplay content stay in this game. Existing public npm 0.1.0 does not contain
the new API; local vendored tarballs are explicitly unreleased.

## Ownership

- `game-client` uses public `CharacterTemplate` / `CharacterInstance` types.
  Templates use targetHeight and ground origin; actor roots sit at floorY.
  Material configuration uses the direct API, without probe instances. Hurt
  feedback owns isolated instance materials temporarily and then resumes sharing.
- `CharacterPresentationAnimator` keeps locomotion/action/hurt layers independent.
  Exact part masks compose poses; action instance ID controls restart, including
  consecutive uses of the same clip. Death/dodge use full-body poses. Animation
  markers never determine authoritative damage.
- `PrefabMeshCache` uses per-scene, recipe-sensitive static templates. Replacing
  content closes the old template but preserves existing instances.
- Only `game-domain/src/geometry` may import pure `@voxkera/engine-terrain`.
  Renderer/DOM imports remain prohibited in deterministic game packages.
  Game-owned wrappers retain obstacle flags, damage rules and game contracts.
- Movement sweeps the whole displacement, slides across up to four contacts and
  uses only navigation blockers. Projectiles compare real circle entry times to
  the earliest wall contact; walls win exact ties. Spatial queries supply stable
  candidates, with authoritative entities looked up again by ID.
- Navigation occupancy retains each obstacle owner independently. Removing a
  destructible cannot erase another overlapping obstruction.

## Local delivery

From Voxkera, build and pack first. Then, from this game:

```powershell
node scripts/link-voxkera-artifacts.mjs D:/projeckt/Voxkera/artifacts/packages/manifest.json
npm.cmd install --ignore-scripts --no-audit --no-fund
npm.cmd run smoke:engine
npm.cmd run verify
npm.cmd run build
node scripts/engine-browser-smoke.mjs
```

The linking script verifies SHA-256, writes immutable content-named archives and
updates workspace dependencies/engine lock entries. `smoke:engine` rejects
symlinked engine packages and checks installed public APIs. Preserve the vendor
archives with the lockfile until switching to a separately published npm version.

Voxkera's `npm run smoke:arpg` copies this real project to a temporary directory,
installs fresh engine tarballs, verifies boundaries/types/tests, builds the web
application and runs the production browser fixture. This guards against sibling
source imports and accidental reliance on workspace links.

## Acceptance and limits

Regression tests cover first-contact ordering, thin walls, exact rounded corners,
overlapping occupancy, split locomotion/action/hurt poses, action restart identity,
material isolation, content replacement, shared geometry and disposal.
The browser fixture exercises real renderer/simulation code on a software WebGL
backend. Its frame/actor data is diagnostic, not physical mobile/GPU acceptance
or a claim that the whole UGC product is finished.
