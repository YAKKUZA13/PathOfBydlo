# PathOfBydlo scalability arena

`npm run benchmark:scalability` builds an isolated entry point and runs the real simulation and Babylon presentation against seeded resident encounters in Hollow Vestibule. It uses shipped character recipes, prefabs, combat events and interpolation. Benchmark rules reduce incoming mob damage, provide exact starting counts and allow larger bounds. “Visible” is the share initially placed near the camera. AI can subsequently move those actors. Prop visibility is set by two spatial batches.

```powershell
npm run benchmark:scalability -- --channel=msedge --case=enemies=300,props=5000,resolution=1080,animation=partial,visible=25,terrain=local,effects=heavy,seconds=30,budgetHz=60
```

| Option     | Values                                                                  |
| ---------- | ----------------------------------------------------------------------- |
| enemies    | 25, 100, 300, 500, 1000, 5000                                           |
| props      | 1000, 5000, 10000, 50000                                                |
| resolution | 720, 1080, 1440, 2160                                                   |
| animation  | static enemies, partial (near 30 Hz, far 10 Hz), full                   |
| visible    | 5, 25, 50, 100 percent                                                  |
| terrain    | static, local synchronous voxel rebuild (one patch), mass (16 patches)  |
| effects    | off, normal combat effects, heavy with supplemental presentation events |
| seconds    | 3, 10, 30, 300, 1800, 3600                                              |
| backend    | babylon                                                                 |
| budgetHz   | 60, 120, 144, 240                                                       |

Budgets are thresholds against observed frame intervals. The browser controls actual pacing. Input latency runs from a trusted key event through a simulation movement update to renderer submission. Missing timer queries and missed movement probes have zero samples or null values. Scene counters expose peak draw calls and approximate active triangles. Optional `--allocations` enables CDP sampling in a separate run and preserves the profile beside the JSON. JS heap, backing storage, and sampled allocations describe different quantities. GPU timings are GPU frame queries. Native WebGPU and VRAM telemetry are unavailable from this arena.

To compare with Stage I, create a checkout at `bc5d90c`, copy only `scalability.html`, `scalability.ts` and `benchmark-scalability.mjs` to the corresponding paths, install locked dependencies and run `node scripts/benchmark-scalability.mjs --build-only`. In the candidate checkout pass `--baseline-dist=<checkout>/apps/web/dist-scalability --blocks=7` with repeated `--case=...` arguments. The runner requires an identical fixture hash, alternates baseline and candidate in each scenario and checks render size, enemy count and scene cleanup. Use Chromium, Firefox or Playwright WebKit with the matching browser installed. Playwright WebKit is a separate target from Safari on Apple hardware.

`node --import tsx scripts/combat-trace-digest.ts` checks simulation semantics across revisions. Use the same script and dependencies in each checkout and compare the digests. Each digest includes per-tick authoritative state hashes and ordered combat events.

Use `--video-dir=artifacts/scalability/videos` to record a separate review run. The videos show live FPS and CPU/GPU timings. An end card shows first frame, p95 frame interval and simulation tick p95 for that recording. The results mark recorded runs because capture changes timing.
