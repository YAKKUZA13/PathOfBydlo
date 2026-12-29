# Local knight asset review

Use Node 24 and the installed workspace packages. The input is one UTF-8
`CharacterRecipeV1` file. The CLI reads it once, hashes the original bytes
(including whitespace, line endings and a possible BOM) and passes the parsed
candidate to the client. It does not write to the source, install the candidate
or change the roster.

## Run

From the repository root, check any local file without starting a browser.

```sh
node_modules/.bin/tsx scripts/knight-asset-review.ts /path/to/knight.json
```

To reproduce the palette variant and compare both characters in the same fight,
use fresh output paths. The generator changes only palette colors and refuses
to overwrite a file. Each capture creates one directory under an existing parent.

```sh
out=$(mktemp -d)
node scripts/knight-review-example.mjs "$out/azure.json"
node_modules/.bin/tsx scripts/knight-asset-review.ts "$out/azure.json" --capture "$out/azure"
node_modules/.bin/tsx scripts/knight-asset-review.ts assets/characters/knight.json --capture "$out/stock"
sha256sum "$out/azure.json" assets/characters/knight.json
```

Capture requires a working Playwright Chromium with WebGL. The runner uses
SwiftShader. Set `CHROME_PATH` or `BROWSER_CHANNEL` to select an existing browser.
On minimal Linux hosts the Chromium shared libraries must be available to the
loader, for example via `LD_LIBRARY_PATH`. Vite bundles the fixture in memory.
No server or external uploads are involved.

The JSON on stdout includes `file`, `bytes`, `sha256`, `ok`, `stage` and
`issues`. Exit status 0 means the requested checks passed. With `--capture`
the same JSON goes to `report.json`. Invalid candidates exit with status 1
before browser launch. For example, removing the complete charge clip produces
`{"path":"/clips","code":"MissingClip","message":"Missing 'charge'"}`.
File I/O and command-line usage errors are reported by Node on stderr.

## What gets checked

- **Input and engine.** Invalid UTF-8 fails at `input`. The public Voxkera
  `compileCharacterAssetText` handles JSON, schema, references, cost ceilings
  and voxel compilation. Failures at `engine` keep the original paths, codes
  and messages. Only successfully compiled assets reach the role check.
- **Knight.** `reviewKnightAsset(source)` in `@arpg/game-client` checks the
  game profile. The recipe ID selects `playerLocomotion`. It must be `knight`
  even when the filename differs. The visible `greatsword` subtree supports
  weapon swaps and hiding the blade on a roll. `hand_l` and `hand_r` support
  cross-class equipment and projectile presentation. The combat presentation
  tests and this fixture measure reach with `grip` and `blade-tip`. They must
  be distinct, with the grip on the carrying chain and the tip on the blade
  subtree. The game does not require `helmet-top`, `watch` or cosmetic part IDs.
- **Clips.** Loop `idle`, `walk` and `charge`. The client derives sprint from
  `charge`. Supply one-shot `dodge`, `hurt` and `die` (or `death`).
  The four one-shot strikes `knight-cut`, `knight-cleave`, `knight-verdict`,
  `knight-whirl` and the cross-class `cast` use duration 1 so
  `CharacterPresentationAnimator` samples phase 0.5 on the active tick.
- **Motion.** Sixteen samples are compared with the initial pose, capped at
  the 0.22 s hurt window and the simulation dodge duration. A visible part or
  ancestor must change by more than 0.01 rad or 0.1 grid units on one axis.
  Strikes must move the sword chain. When the stock `left-leg` and `right-leg`
  joints exist, walk and charge must animate each corresponding subtree.
  These are review heuristics. They can miss short movements and cannot judge
  foot sliding, artistic quality or all alternative joint layouts.

## Game-camera evidence

The browser fixture in `tests/e2e/knight-review/main.ts` uses a private copy of
the character map and the production `GameRenderer`, `CharacterLibrary` and
`Simulation`. By default it runs Crypt of Ashes with seed 42 and the default knight build.
It pins interpolation to each snapshot and advances presentation at 60 Hz.
The 960 × 720 canvas uses the game camera at view height 8 and low quality.

The fixture saves `idle.png`, `walk.png`, `windup.png`, `strike.png`, `hurt.png`
and `recovered.png`. It walks the player, spawns one ash stalker through the
simulation test helper, aims along +X and sends a basic attack. Both hits come
from real `DamageDealt` events. The report records poses as maximum local
component deltas, world-space sword travel and reach, HP, hit tint and scene
counts after disposal. Contact requires a swing over 0.3 world units, reach
over 1.5 and a forward tip offset over 1.7. Visual markers do not deal damage.

In the reference run both variants hit at tick 26, took damage at tick 54 and
returned to shared materials by tick 70. All tracked resource counts returned
to zero. The palette variant SHA-256 was
`8a8a87e4ab4bc9d14fa1bd1d1a3e482a589bda4a6eeff56fb2e04e068e1af140`.
Review the images manually. PNG bytes can vary by browser and GPU. This smoke
covers one encounter and one attack, with no upload UI, persistence, multiplayer
or performance acceptance.

## Review inside a generated dungeon

Use the [dungeon generator](dungeon-authoring.md) to create a local file and pass
it through the same client and simulation. From the game repository root run

```sh
out=$(mktemp -d)
node scripts/knight-review-example.mjs "$out/azure.json"
echo '{"title":"Ледяной дозор","seed":42,"theme":"glacier","encounterCount":3,"packSize":3,"maxBudget":80}' |
  node_modules/.bin/tsx scripts/generate-dungeon.ts > "$out/dungeon.json" &&
  node_modules/.bin/tsx scripts/knight-asset-review.ts "$out/azure.json" --dungeon "$out/dungeon.json" --capture "$out/combat"
```

Omit `--capture` to check both files without a browser. The CLI validates
the supplied DungeonDefinitionV1 against the game catalog before launch and
records the original file hash and compiled revision. The renderer uses that
definition and its environment seed. A revision mismatch fails the run.
The controlled ash stalker encounter near the entrance tests character
presentation. Full waves, boss progression and a dungeon clear require
separate gameplay checks. In this example the knight hit on tick 26 and took
damage on tick 57 with revision `aeb5fcb4af94db8a`.

## Regression checks

```sh
node_modules/.bin/vitest run tests/integration/knight-dungeon-review.test.ts packages/game-client/test packages/game-simulation/test/knight.test.ts tests/integration/gameplay-knight.test.ts
npm run typecheck
npm run lint:boundaries
```
