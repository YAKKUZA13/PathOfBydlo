# GR-IDEA-8 on the PathOfBydlo combat arena

The scalability page accepts gr8=stock (default), cpu, gpu or verify. Use terrain=mass to rebuild 16 patches twice per second. Regular gameplay is unchanged. The shader and bounds assume the fixed 12 × 4 × 12 fixture. Context restoration and general-purpose terrain are outside this probe.

The stock path uses buildVoxelMeshGreedy. Both experimental paths still run the shipped CPU greedy mesher, including per-corner AO, and keep the triangle indices on the CPU. They normalize directly into one interleaved buffer and avoid the stock intermediate uploads. The GPU path repacks the existing CPU arrays into 84-byte quad descriptors and uses WebGL 2 transform feedback to produce 160 bytes per quad for Babylon. This tests the shared-output idea with the game backend. It does not measure the WebGPU prototype or remove the initial CPU expansion.

## Reproduce

~~~sh
node scripts/benchmark-scalability.mjs --channel msedge --case enemies=100,terrain=mass,seconds=3,gr8=verify --output artifacts/scalability/gr8-verify.json
node scripts/benchmark-scalability.mjs --channel msedge --blocks 4 --case enemies=100,terrain=mass,seconds=10,gr8=stock --case enemies=100,terrain=mass,seconds=10,gr8=cpu --case enemies=100,terrain=mass,seconds=10,gr8=gpu --output artifacts/scalability/gr8-arena.json
~~~

Verification reads the output back separately. On 2026-12-22 all 176 patch builds matched the CPU vertex data and stock positions, normals, colors and indices. The other modes do no readback. The timed runs used Edge on an RTX 5070 Ti Laptop, ANGLE D3D11, 1280 × 720, worker clock, seed 1348, two seconds of warmup and 20 measured rebuilds per run. Each run ended with zero meshes, materials and live instances. A separate coupled-clock replay produced identical JPEGs in 360 frame pairs.

Block order alternated. The last block was repeated in full in GPU, CPU, stock order because verification jobs could overlap its last sample (original stock 177.38 FPS, frame p95 15.10 ms). Only the isolated repeat is included below. The repeat build also included additional assertions confined to verify mode.

FPS is frame samples divided by elapsed seconds. Frame and edit columns are milliseconds. Edit time covers synchronous work through command submission, excluding GPU completion.

|Block|Mode|FPS|Frame p95|Frame p99|Edit p50|Edit p95|
|---|---|---:|---:|---:|---:|---:|
|1|stock|201.865|7.22|13.42|11.03|13.74|
|1|cpu|207.287|7.26|11.855|7.69|9.37|
|1|gpu|222.753|6.145|11.015|6.95|8.77|
|2|gpu|210.677|7.205|11.44|7.09|8.725|
|2|cpu|197.925|8.09|12.9|7.32|9.53|
|2|stock|219.162|6.3|14.415|10.09|12.235|
|3|stock|224.798|5.85|9.935|10.325|12.125|
|3|cpu|226.044|6|10.82|7.07|7.94|
|3|gpu|220.765|6.455|11.37|7.32|8.815|
|4|gpu|225.146|6.025|10.685|6.475|7.96|
|4|cpu|216.784|6.78|11.13|7.375|8.6|
|4|stock|215.214|6.625|13.695|10.72|11.98|

Across four runs the median edit p50 was 10.52 ms stock, 7.35 ms CPU and 7.02 ms GPU. Most of the saving is shared with the CPU control. GPU beat stock on FPS in only two blocks. Median FPS was 217.2 stock, 212.0 CPU and 221.8 GPU. Keep this opt-in until longer tests establish an advantage in real workloads.
