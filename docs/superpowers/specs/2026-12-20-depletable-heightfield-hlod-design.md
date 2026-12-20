# Bantar Gebang Trash Tycoon — Depletable Heightfield & Surface-Shell HLOD Optimization Design

**Date:** 2026-12-20  
**Baseline Commit:** `06e2b9c` (`slop-trash-maxxing`)  
**Status:** Final Draft (Ready for User Approval — Builder Check Completed)

---

## 1. Intent & Why

Recent experiments pushed ZONA 1 to 550,000 simultaneously drawn Verlet objects with all culling, occlusion, and HLOD disabled (`06e2b9c`), after earlier dynamic-stride HLOD attempts caused visible object swapping/popping (`< 858ad8a`) and Verlet depenetration explosions launched the player skyward (`< 0e5e494`).

That reset exposed three concrete problems:
1. **Severe FPS drop even in a single loaded pile (ZONA 1):** ~369,000 non-indexed multi-part objects drawn per frame (~23.6M triangles / ~70.9M vertices), `DoubleSide`, `logarithmicDepthBuffer: true` (disabling Early-Z), `receiveShadow` on all 40 pools, full 550k CPU rebuild + 38.4 MB GPU matrix upload on any dirty frame, string/Map bloat (550k `uidList` + 550k `uidToIndex` + 600k `instanceUids`), per-frame array allocations + `Map.get()` inside `stepPhysics`, and 10Hz React state updates recomputing `nearbyCandidates`. Meanwhile ~181,000 spawned objects (`organic_veg`, `plastic_pet_dirty`, `plastic_sachet`) were already silently dropped by `MAX_INSTANCES_PER_POOL = 15,000`.
2. **Lingering physics & layout bugs in `06e2b9c`:**
   - The anti-ratchet clamp in `src/sim/pileStore.ts:1874-1878` reads `sampleZoneElevation(...).height` without the `zoneIdx === 0 ? 0 : elev.height` check used elsewhere (allowing up to 42.5m instead of 0m inside ZONA 1).
   - `MAX_WALKABLE_PILE_OFFSET = 28.0` weakens `getSurfaceAt()` airborne filtering.
   - `populateInitialPile` packs layers vertically by `radiusVal * 0.16` (~84% overlap) while sleeping neighbors receive zero pushback.
   - `ROAD_POLYLINES` in `src/sim/pileStore.ts` diverges from `src/scene/mountain.ts:462-533` and stops the ZONA 1 truck spur mask at `(-468, -12)`, leaving `(-452, -32)` at `1.25m` height (burying the orange truck and end of asphalt once ZONA 1 HLOD renders).
3. **Static far mounds break core fantasy:** The player wants **only the nearest pile area loaded** as real 3D objects while distant piles remain lightweight **HLOD placeholders** — AND **waste must genuinely be able to run out (`habis`)**, meaning HLOD mounds must visibly shrink, crater, and eventually flatten to bare ground (`y = 0`) as waste is excavated (and grow again when dump trucks arrive).

This design performs a clean ground-zero reset to **Option B: Depletable Heightfield Core + Surface-Shell Real Objects**, paired with baseline GPU, CPU, React, and **bonus** WebGL/V8 optimization tactics (§5.8).

---

## 2. Goals, Non-Goals, and Anti-Goals

### Goals
- **One authoritative volume model (`DepletableHeightfield`)** covering all 5 zones (`ZONA 1–5` plus `ZONA 1` front spill toe) uniformly, eliminating the ZONA 1 special-case terrain mismatch.
- **Dynamic, depletable HLOD meshes** for all 5 zones (`GRID_SEGS = 96`, ~4.7–5.4m quads matching the `4m` heightfield) whose vertices displace directly from `DepletableHeightfield` — shrinking at exact excavation coordinates down to bare earth (`cellHeight === 0`) and rising when truck dumps compact.
- **Deterministic chunk-ring surface shell:** Only chunks within a fixed radius around the player (`loadRadius = 28m`, `unloadRadius = 38m` hysteresis; max 12 loaded / 14 held chunks = 686 `4m × 4m` cells) materialize a thin exposed surface shell (`10–12` objects/cell → ~`4,000–8,232` max active objects; `organic_veg` worst-case ~`751`/variant, safely inside `MAX_INSTANCES_PER_POOL = 1,024` = `40,960` max pool slots with zero silent drops).
- **Target performance budget:**
  - Real trash + visible HLOD triangles: **~200k–340k tris/frame** (down from ~23.6M).
  - Instance matrix VRAM: **~2.62 MB max** (down from 38.4 MB); **0 bytes uploaded when idle**.
  - Draw calls: **< 80** total across the scene (and **0 shadow-pass draw calls** on idle frames via manual shadow invalidation).
  - Smooth 60 FPS target on desktop laptops / iGPUs, playable on mid-range mobile (backed by an adaptive pixel-ratio governor).
- **Structural elimination of sky launches and popping:** No camera-angle-dependent stride, no 84%-overlapped buried stacks, `prevY`-neutral Verlet depenetration, and hard `playerY` bounds anchored to the heightfield.
- **Baseline GPU/CPU/UI fixes:** Indexed lower-poly trash variant geometries, `THREE.FrontSide` default, standard 24-bit depth buffer (removing `logarithmicDepthBuffer: true` with safe road/canal vertical offsets), partial `addUpdateRange` GPU matrix uploads, direct `Float32Array` matrix writes, integer-slot rendering, zero-allocation `stepPhysics` with `Int32Array` awake lookup, decoupled React 10Hz HUD updates, and code-splitting for bundle startup.
- **Save persistence & backward compatibility:** Bump `SAVE_VERSION` `1 → 2` with `migrateSaveV1ToV2()` to persist sparse **10g-precision mass deltas** across reloads without losing existing v1 player saves. Keep `configLoader.ts` backward-compatible with local defaults when Supabase fields are absent.

### Non-Goals
- Conveyor belts, autonomous worker logistics, or Phase 2 multiplayer/backend sync.
- 3-tier LOD with mid-range octahedral impostors (Option C — deferred until after Option B is validated).
- Changing the 11-Tag × 23-Item economy, bags, tools, machines, Warung P3K, or 24-hour day-night cycle mechanics.
- Modifying the separate `slop-trash-admin` repository UI in this task (documented as an optional follow-up).

### Anti-Goals (Failure Conditions)
- Any camera-rotation- or screen-density-dependent object stride that swaps/pops visible items while looking around or walking.
- Fake static mounds that never shrink or vanish when all waste is removed.
- Visible trash height disagreeing with walkable `playerY` (floating feet, sinking into ground, or launching skyward).
- Mass jumping when walking across chunk boundaries (double-counting shell mass) or silently dropping picked items on save/reload.
- Introducing `three`, `react`, `react-dom`, `window`, `document`, `localStorage`, or Supabase imports inside `src/sim/`.
- Losing or rejecting existing `SAVE_VERSION = 1` saves.

---

## 3. Constraints

- **Headless simulation boundary:** `src/sim/**` remains 100% pure TypeScript with zero browser/rendering/storage imports (enforced by ESLint).
- **World layout & coordinates:** True 1:1 `1600m × 1100m` TPST Bantar Gebang footprint (`x ∈ [-800, 800]`, `z ∈ [-550, 550]`). All 5 `FIVE_ZONES_1600M` peaks, `ZONA1_FRONT_TOE`, clear player spawn (`-460, -20`), clear haul roads (including ZONA 1 spur to `(-452, -32)`), and clear `WORLD_ZONES` facility pads stay intact.
- **Existing interaction contracts:** Manual `[F]` proximity pickup (`getNearbyTrashFromPile`), `Terjeblos` sink-trap depth (`depth >= sinkMinDepthMeters`), `queueTruckDump(kg, dumpX, dumpZ)`, orange truck tipping animation, clickable `#22 E-Waste` depth teasers (placed visibly on the mound surface/rim per user choice), `RESET_SAVE`, and bilingual (`ID`/`EN`) UI must continue working seamlessly.
- **Three.js version:** `three@^0.176.0` (supports `BufferAttribute.clearUpdateRanges()` / `addUpdateRange(start, count)`).
- **Verification gates:** `pnpm lint`, `pnpm test`, and `pnpm build` must pass.

---

## 4. Approaches Considered

| Approach | Summary | Trade-offs | Decision |
| :--- | :--- | :--- | :--- |
| **A. Per-Zone Active + Mass-Scaled HLOD** | Load real objects for 1 whole zone; scale other 4 zones uniformly by `remainingKg / initialKg`. | Simplest, no intra-zone seam. **Rejected:** 1 full zone still holds hundreds of thousands of objects (FPS still drops unless count is drastically cut), and HLOD shrinks uniformly instead of cratering where the player digs. | Rejected |
| **B. Depletable Heightfield Core + Surface-Shell Real Objects** | Shared `4m × 4m` heightfield grid stores remaining mass/height for all 5 zones. HLOD meshes (`GRID_SEGS = 96`) displace vertices from it. Only active chunks near the player (`28m` load / `38m` unload) spawn a thin surface shell resting on it. Combined with GPU/CPU/UI fixes and bonus tactics (§5.8). | Requires careful seam/thin-cell handling and sparse mass-delta saving (`SAVE_VERSION = 2`). Delivers ~70–100× fewer triangles, true localized cratering down to `y = 0`, zero camera-rotation popping, zero double-counting, and structurally eliminates buried-overlap sky launches. | **Selected by user** |
| **C. 3-Tier (Near Real + Mid Impostors + Far Depletable HLOD)** | Same core as B plus a middle ring (`~40–120m`) of impostors or async merged chunk meshes. | Best mid-range visual silhouette, **but** highest complexity and highest glitch risk right after a ground-zero reset. Better as a follow-up if needed after B is stable. | Deferred |

---

## 5. Technical Design (Option B)

### 5.1 Shared World Layout & `ROAD_POLYLINES` (`src/sim/worldLayout.ts`, pure TS)

Extract `ROAD_POLYLINES` (the 6 TPST internal haul roads) into a single pure-TS module shared by **both** `src/sim/heightfield.ts` / `pileStore.ts` (blocked heightfield mask) and `src/scene/mountain.ts` (rendered asphalt decks & curbs) so visual roads and heightfield cuts can never diverge:
- Extend the **ZONA 1 truck spur** blocked mask all the way to **`(-452, -32)`** (plus a small unloading apron radius matching the rendered spur end), keeping the orange truck (`truck.ts`) and end of asphalt cleanly on flat `y = 0` ground instead of buried under `1.25m` of HLOD.
- Update `src/sim/__tests__/pileStore.test.ts:75-77` to assert the truck stop `(-452, -32)` is clear (`height === 0`) while the adjacent ZONA 1 front-toe flank (e.g., `(-446, -42)`) has `height > 0.5m` and `zoneIdx === 0`.

### 5.2 Shared Data Model: `DepletableHeightfield` (`src/sim/heightfield.ts`, pure TS)

- **Bounds & resolution:**
  - World bounds: `x ∈ [-800, 800]`, `z ∈ [-550, 550]` (`1600m × 1100m`).
  - Cell size: **`4.0m × 4.0m`** (`cellArea = 16 m²`).
  - Grid dimensions: `400 × 275 = 110,000` cells.
  - Arrays (preallocated once):
    - `massKg: Float32Array(110_000)` (~440 KB): **authoritative remaining mass (kg)** per cell (owns core + resting shell mass; **never** double-counted with materialized shell items!).
    - `baseMassKg: Float32Array(110_000)` (~440 KB): initial immutable baseline computed from `sampleZoneElevation(x, z) * cellArea * heightfieldDensityKgPerM3`.
    - `heights: Float32Array(110_000)` (~440 KB): cached `massKg[i] / (cellArea * heightfieldDensityKgPerM3)` updated O(1) whenever a cell's mass changes (avoids dividing per bilinear read).
    - `zoneMask: Int8Array(110_000)` (~110 KB): owning zone index (`0..4`, or `-1` outside waste footprints / blocked road & facility cells).
    - `dirtyZones: Uint8Array(5)`: flags any zone whose HLOD mesh needs vertex displacement re-upload.
    - `zoneRemainingKg: Float64Array(5)` & `zoneInitialKg: Float64Array(5)`: O(1) aggregate mass per zone.
- **Density (`700 kg/m³`, confirmed by user):**
  - Default `WorldTuningConfig.heightfieldDensityKgPerM3 = 700` (realistic compacted municipal waste bulk density; ~3.65M tons total across the simplified 5-zone geometry, ~448 tons per `4m × 4m × 40m` cell). Tunable via one config knob without code changes.
- **Exact mass conservation invariant (NO double-counting):**
  - `heightfield.massKg[c]` always represents **core + resting surface-shell mass** inside cell `c`.
  - Materializing or unloading a resting shell chunk **does NOT mutate `massKg[c]` or `heights[c]`**.
  - Truck-dumped items track `isDumped: Uint8Array` per particle + store-wide `uncompactedDumpedMassKg: number`.
  - **`totalWeightKg = sum(zoneRemainingKg) + uncompactedDumpedMassKg + pendingDumpKg`** (exact to the gram, zero jump when walking across chunk boundaries!).
- **Sparse 10g-precision save deltas (fixes `1 cm = 112 kg` quantization loss):**
  - `exportSparseDeltas(): Array<[number, number]>` exports only cells where `Math.round((massKg[i] - baseMassKg[i]) * 100) !== 0`, storing **`[cellIndex, Math.round(massKg[i] * 100)]`** (10-gram precision — even picking a single `0.15 kg` PET bottle persists cleanly across reloads!). An untouched world serializes to `[]` (0 bytes!).
  - `applySparseDeltas(deltas)` restores exact `massKg[i]` (clamped `>= 0`), recomputes `heights[i]`, updates `zoneRemainingKg`, and marks touched `dirtyZones`.
- **Low-height / thin-cell rule (`SHELL_ONLY_HEIGHT = 0.55m`):**
  - **12.8% of waste cells (3,329 / 25,925)** start with `0 < heights[c] <= 0.55m` on frame 1 (holding up to `6,160 kg` per cell at `700 kg/m³`).
  - When `heights[c] > 0.55m`: HLOD renders at `heights[c]`; surface-shell items and `getSurfaceAt` sit directly on `heightfield.getHeightAt(x, z)`.
  - When `0 < heights[c] <= 0.55m`: HLOD vertex tucks to **`y = -0.08m`** (cleanly below `TPSTInteriorPad` at `y = 0.02`, zero z-fighting!). Surface-shell items and `getSurfaceAt` **clamp base terrain to `y = 0`** (preventing items/player feet from floating up to `0.55m` above hidden HLOD!), keeping the normal capped shell density (`10–12` objects/cell) with replenishment from `massKg[c]` until `massKg[c] <= remainingCellShellMassKg`, at which point replenishment stops and picking the final bottles drains `massKg[c]` strictly to **`0`**!
  - When `massKg[c] === 0` and no shell objects remain in cell `c`: bare flat ground (`y = 0`), 0 items spawned. **Waste is 100% gone.**
- **Bilinear sampling & modification API:**
  - `getHeightAt(wx, wz): number`: raw bilinearly interpolated height (`>= 0`); returns `0` outside bounds or on blocked road/facility cells.
  - `getSupportYAt(wx, wz): number`: returns `h <= SHELL_ONLY_HEIGHT ? 0 : h` (used by surface-shell placement & `getSurfaceAt` so thin cells rest flush on `y = 0`).
  - `addMassAt(wx, wz, kg): number`: adds mass to the cell (redirecting to nearest unblocked neighbor within 2 cells if landing on a blocked road/facility edge), updates `massKg`, `heights`, `zoneRemainingKg`, `dirtyZones`.
  - `removeMassAt(wx, wz, kg): { removedKg: number; newHeight: number }`: clamps `massKg[c]` strictly at `0`, updates `heights[c]`, `zoneRemainingKg`, `dirtyZones[z]`. Applies optional gentle local angle-of-repose relaxation only if neighbor height difference exceeds threshold (prevents razor spikes while preserving visible craters).
  - `getZoneDepletionRatio(zoneIdx): number`: `zoneRemainingKg[z] / zoneInitialKg[z]` (`0..1`).

### 5.3 Chunk-Ring Surface Shell Manager (`src/sim/pileStore.ts`, pure TS)

Keep `PhysicalPileStore` as the single headless store backed internally by `DepletableHeightfield`:

- **Chunk activation with hysteresis (zero camera-rotation dependence!):**
  - Reuse `28m × 28m` chunks (`58 × 40 = 2,320` chunks).
  - `activeChunkLoadRadius = 28m` (AABB closest-point distance from player `<= 28m` → max 12 loaded chunks).
  - `activeChunkUnloadRadius = 38m` (AABB closest-point distance from player `> 38m` → max 14 held chunks = 686 `4m × 4m` cells).
  - Verified worst-case active count at `10` objects/cell = **`~6,860`** (at `12`/cell: **`~8,232`**); `organic_veg` worst-case per variant = **`~626–751`** (`<< 1,024` pool cap!).
  - Track `chunkActive: Uint8Array(CHUNK_COUNT)` and `cellShellCount: Uint8Array(110_000)` + `cellShellMassKg: Float32Array(110_000)`.
  - Throttle activation to max **2 chunks per frame** (nearest-first) during movement to eliminate boundary spikes; initial mount activates all chunks around spawn synchronously so frame 1 is immediately populated.
- **Deterministic activation & no respawn of picked items:**
  - Each cell tracks a deterministic offset derived from removed mass (`excavatedItems = Math.floor((baseMassKg[c] - massKg[c]) / avgShellItemKg)`) when seeding `(cellIdx, slotIdx + excavatedItems)` — so leaving and re-entering a cell produces consistent, deterministic surface items without popping or resetting picked progress!
  - Front toe bias (`z > -65 && x < -420`): guarantee `plastic_pet_clear` (~30–35% bias) so bare-handed starter gameplay at `(-460, -20)` works immediately.
  - Only spawn up to `Math.min(targetPerCell, Math.ceil(massKg[c] / minItemKg))` so nearly empty cells visibly thin out to the last 1–2 bottles!
- **Picking (`removeItem`):**
  - If `isDumped[idx] === 1`: decrement `uncompactedDumpedMassKg` by `weightKg` and **skip** `heightfield.removeMassAt` (prevents deducting core mass for uncompacted truck waste).
  - If `isDumped[idx] === 0`: call `heightfield.removeMassAt(rx, rz, weightKg)`. Decrement `cellShellCount[c]` and `cellShellMassKg[c]`. If `massKg[c] > cellShellMassKg[c]`, spawn **1** replacement object resting on `heightfield.getSupportYAt(sx, sz)` (using deterministic slot index `cellNextSlot[c]++`); otherwise **do NOT respawn**.
  - Wake nearby surface items within `1.85m` so local rubble settles naturally.
- **Truck dumps (`queueTruckDump`):**
  - Streams `7,000 kg` (default) at `dumpX, dumpZ` (`-452, -32`).
  - If target chunk is **active**: spawn real falling Verlet objects marked `isDumped[idx] = 1` and add their `weightKg` to `uncompactedDumpedMassKg`. Once a dumped object sleeps AND its cell exceeds `activeShellCapPerCell` (`~24` objects/cell), compact it into `heightfield.addMassAt(x, z, weightKg)`, subtract `weightKg` from `uncompactedDumpedMassKg`, and free its slot.
  - If target chunk is **inactive**: stream `kgBudget` directly into `heightfield.addMassAt(dumpX, dumpZ, kgBudget)` (0 particles, 0 wasted CPU) raising the HLOD mound directly.
  - On `deactivateChunk(cid)`: compact any remaining `isDumped === 1` objects inside chunk `cid` into `heightfield.addMassAt` and decrement `uncompactedDumpedMassKg` before freeing slots (zero lost mass when walking away!).
- **Eliminating buried 84% overlap & airborne player launches:**
  1. Surface-shell objects spawn horizontally spaced on `heightfield.getSupportYAt(x, z) + radius * FLOOR_Y_MULT` (no 84%-overlapped buried stacks!).
  2. All physics floor/ratchet checks read the unified `heightfield.getSupportYAt(x, z)` — eliminating the buggy `zoneIdx === 0 ? 0 : elev.height` mismatch permanently.
  3. Positional Verlet depenetration remains strictly `prevY`-neutral with `MAX_PUSH_PER_SUBSTEP = 0.06`.
  4. `getSurfaceAt(wx, wz)` starts at `terrainY = heightfield.getSupportYAt(wx, wz)`, restores `MAX_WALKABLE_PILE_OFFSET = 2.4m`, and ignores awake airborne particles high above `terrainY`.
  5. `Terjeblos` depth calculation: returns loose-shell `depth` plus counts active soft-trash underfoot so `sinkTrap` stays playable on active thick trash piles without false-triggering on bare ground or solid far HLOD.
- **Zero-allocation `stepPhysics` & compact storage:**
  - Preallocate growable `Int32Array` scratch buffers (`activeParticles`, `activeSlots`, `activeOldChunks`) — zero per-frame JS array allocations.
  - Replace `awakeSlotByParticle: Map<number, number>` with `awakeSlotByParticle: Int32Array` (`-1` when asleep, resized with `resizeCapacity`) → single typed-array read inside the 256-neighbor inner loop!
  - Replace 550k string `uidList` / `uidToIndex` with `gen: Uint32Array` and lazy UID formatting `p_${idx}_${gen[idx]}` (parsed O(1) in `removeByUid` / `getIndexByUid` / `getParticlePosition`). Keep an optional sparse `customUidToIndex` `Map` (empty in gameplay) solely for legacy tests passing explicit UIDs like `'iron_base'`.
  - Precompute `visScale: Float32Array` (`Math.pow(sizeMult, 0.48) * 1.15`) once per spawn (eliminates repeated `Math.pow` in render & `getSurfaceAt`).
  - Shrink `GRID_HASH_BUCKETS` to `1 << 16` (`65,536` buckets = 256 KB, L2-cache friendly for `~4k–8k` surface items) and bound `cy` scans in `getSurfaceAt` & `queryNearbyIndices` to `[worldToCellY(terrainY - 1.5), worldToCellY(terrainY + 4.5)]`.

### 5.3 Dynamic Depletable HLOD & Surface-Tracked E-Waste Teasers (`src/scene/hlodProxy.ts`, `src/scene/mountain.ts`)

- **All 5 zones (`ZONA 1–5`) render dynamically** from `DepletableHeightfield` (ZONA 1 is no longer hardcoded hidden!).
- **Resolution:** Raise `GRID_SEGS` from `48` → **`96`** (`~4.7–5.4m` quads matching the `4m` heightfield and road cuts cleanly; 18,432 tris/zone, ~92k tris total when all 5 zones are in frustum; `frustumCulled = true` skips off-screen zones!).
- **Vertex placement & anti-z-fighting:**
  - Rebuild a zone's vertex buffer + normals + bounding sphere **only** when `heightfield.consumeDirtyZone(zIdx)` is true (throttled to max 1 dirty zone/frame during rapid digging).
  - For each interior vertex `(wx, wz)`, sample `h = heightfield.getHeightAt(wx, wz)`:
    - If `h > SHELL_ONLY_HEIGHT (0.55m)`: set `y = h`, shade vertex color by elevation & waste patch tint.
    - If `h <= SHELL_ONLY_HEIGHT`: set `y = -0.08m` (cleanly recessed beneath `TPSTInteriorPad` at `y = 0.02`).
  - If every interior vertex in a zone is `<= SHELL_ONLY_HEIGHT`, set `entry.mesh.visible = false` (**0 draw calls for an empty zone!**).
  - ZONA 1 retains `southPad = 1.48` to wrap its front spill toe seamlessly.
- **`#22 E-Waste` depth teaser props (Option b — confirmed by user):**
  - The 3 clickable teaser props at `(-446, -42)`, `(-438, -48)`, `(-432, -38)` in `src/scene/mountain.ts` sit visibly on top of the mound surface by updating their `Y` position to **`heightfield.getSupportYAt(wx, wz) + 0.14`** on init and whenever ZONA 1's heightfield is marked dirty — clickable from frame 1 and descending naturally with the pile down to bare ground!

### 5.4 Fast GPU Trash Instance Renderer (`src/scene/trashInstances.ts`)

- **Pool capacity:** `VARIANTS_PER_TYPE = 4` (40 pools), **`MAX_INSTANCES_PER_POOL = 1,024`** (`40,960` max slots, **2.62 MB** VRAM — down from `38.4 MB`!). Zero `instanceUids` string array.
- **Indexed, leaner variant geometries:** Preserve triangle indices in `buildColoredMergedGeo` (no `toNonIndexed()`!) and reduce redundant radial segments on small bottles/cans (6–7 segments) → **~24–34 avg tris/object** (down from `60.9` non-indexed).
- **Materials & shadows:** Default `side: THREE.FrontSide` (backface culling ON). `castShadow = false` on all trash instances. `receiveShadow = true` on `high` quality preset only (off on `low`/`medium`). On `low` preset, disable `transparent` on `plastic_pet_clear` & `glass_shards` to kill alpha overdraw.
- **Direct `Float32Array` writes & partial dirty-range GPU uploads:**
  - When `pile.version` and `chunkEpoch` are unchanged: return immediately (**0 CPU work, 0 bytes uploaded**).
  - When dirty: loop dense `activeParticleList`, compose rotation/position/scale directly into `pool.mesh.instanceMatrix.array` at `slot * 16` (avoiding per-item `setMatrixAt` wrapper overhead).
  - Per pool, call `attr.clearUpdateRanges(); if (pool.activeCount > 0) { attr.addUpdateRange(0, pool.activeCount * 16); attr.needsUpdate = true; }` (only uploading active slots of dirty pools!).

### 5.5 Standard Depth Buffer & Z-Fighting Fix (`src/scene/GameScene.ts`, `src/scene/mountain.ts`)

- Set **`logarithmicDepthBuffer: false`** in `WebGLRenderer` (restores hardware **Early-Z / Hierarchical-Z**!).
- Adjust camera clip planes: `near = 0.4, far = 3400` → **`near = 0.6, far = 2600`**.
- Widen vertical offsets in `src/scene/mountain.ts` (using shared `ROAD_POLYLINES` from `src/sim/worldLayout.ts`):
  - `ground` plane: `y = 0.0`
  - `TPSTInteriorPad`: `y = 0.02` (`polygonOffset: true, factor: -1, units: -1`)
  - Haul road curbs: `y = 0.08 + i * 0.004`
  - Junction curb apron: `y = 0.095`
  - Asphalt decks: `y = 0.13 + i * 0.005`
  - Junction asphalt caps: `y = 0.16`
  - Drainage canals: `y = 0.18`
  - Red boundary ribbon: `y = 0.28`

### 5.6 React / HUD Decoupling (`src/App.tsx`)

- Recompute `nearbyCandidates` only when quantized player position (`Math.round(x * 10)`, `Math.round(z * 10)`), `pile.nearbyVersion`, bag/tool levels, or `sinkTrap` change — **not** on every 10Hz clock tick!
- Skip `setPileObjectCount` when unchanged. Keep `mountainRemainingKg` synced to `pile.totalWeightKg`.

### 5.7 Save Persistence (`SAVE_VERSION = 2`) & Supabase Safeguards

- **`src/sim/types.ts`:** Bump `SAVE_VERSION = 2`, add `heightfieldDeltas?: Array<[number, number]>` (`[cellIndex, Math.round(massKg * 100)]`) on `GameState`, and add optional `activeChunkLoadRadius`, `activeChunkUnloadRadius`, `heightfieldDensityKgPerM3`, `enableDepletableHlod` on `WorldTuningConfig`.
- **`src/adapters/persistence.ts`:** Accept v1 and v2; `migrateSaveV1ToV2(v1)` returns a valid v2 save with `heightfieldDeltas: []` preserving rupiah, bags, tools, inventory, machines, milestones, clock, and player coords. Keep `save()` compact (sparse deltas only, `worldTrash: []`).
- **Supabase `world_tuning` safeguards (`src/sim/config/gameConfig.ts` & `src/scene/GameScene.ts`):**
  - Force **`enableBackfaceCulling: true`** and **`enableHlod: true`**, ignoring legacy `false` values from Supabase (prevents live DB row matching `slop-trash-admin/src/types/database.ts` from silently flipping all 40 pools back to `DoubleSide`!).
  - Ignore legacy `activePileTargetCount` (`550000`) on init / `RESET_SAVE` (shell count is driven by chunk ring).
  - Keep `GameScene` reading local `DEFAULT_WORLD_TUNING.sinkMinDepthMeters` (`1.15`) and `sinkTriggerChancePerSec` (`0.09`) so remote admin drift (`0.45` / `0.22`) does not unexpectedly alter `Terjeblos` frequency.
  - Honor safe numeric tuning knobs (`activeChunkLoadRadius`, `activeChunkUnloadRadius`, `heightfieldDensityKgPerM3`, `truckIntervalSec`, `truckDumpTons`, `gravity`).

### 5.8 Bonus Optimization Tactics (High ROI, Zero Popping)

1. **On-Demand Shadow Map Updates (`renderer.shadowMap.autoUpdate = false`):**
   - Currently `PCFSoftShadowMap` (1024–2048px) re-renders the entire shadow pass **every single frame**, even when the player stands still and the 24-hour sun barely moves!
   - Flip `renderer.shadowMap.autoUpdate = false` and set `renderer.shadowMap.needsUpdate = true` **only** when the player moves `> 0.35m`, the truck is animating, a facility visual changes, an HLOD zone rebuilds, or the sun angle shifts `> 0.25°`. Cuts **100% of shadow-pass draw calls on idle frames**!
2. **Adaptive Pixel-Ratio Governor (Zero-Popping FPS Safety Net):**
   - Track a rolling 30-frame EMA of frame time inside `GameScene.loop` (respecting the selected quality preset ceiling). If sustained frame time exceeds ~`24 ms` (`< 42 FPS`, e.g., on weak laptops/mobile or during heavy truck dumps), gently step down `renderer.setPixelRatio` in `0.25` increments down to `0.75` — and step back up smoothly once sustained `< 14 ms`. Zero object swapping, zero shader stalls, instant fill-rate relief!
3. **Zero-Texture-Tap HLOD Shading:**
   - Keep `HlodZoneProxyManager` strictly on vertex colors + single albedo map (`hlodTrashAlbedo`, no bump/normal map taps) so far mounds use minimal fragment bandwidth on integrated/mobile GPUs.
4. **Bundle Splitting & Lazy UI (`vite.config.ts`, `src/App.tsx`):**
   - Split `three` into a dedicated `three-vendor` chunk via Rollup `manualChunks` and `React.lazy`-load `WasteEncyclopedia` (closed on boot) to shrink initial JS parse/compile time from the current single `1.0 MB` bundle.
5. **Preallocated Particle & Beacon Buffers + `preserveDrawingBuffer: false` / Power Hint:**
   - Already largely pooled in `GameScene.ts`; verify `particleMesh` only marks `instanceMatrix.needsUpdate = true` with `addUpdateRange` for active bursts (already skips upload when `activeCount === 0`), and skip raycasting/pointer work when dragging UI overlays.

---

## 6. Performance Impact Comparison (Expected)

| Metric | Current (`06e2b9c`) | Option B Target | Improvement |
| :--- | :--- | :--- | :--- |
| Real 3D objects drawn | ~369,000 (~181k dropped) | ~4,000–8,232 max (40,960 pool) | ~45×–90× fewer (0 dropped) |
| Trash geometry tris/obj | 60.9 avg (non-indexed) | ~24–34 avg (indexed) | ~2×–2.5× leaner |
| Total tris/frame (trash + HLOD) | ~23.6M tris (~70.9M verts) | ~200k–340k tris | ~70×–100× fewer |
| Backface culling / Early-Z | `DoubleSide`, log-depth ON (Early-Z off) | `FrontSide`, 24-bit depth (Early-Z on) | ~2×–4× better fill-rate |
| Shadow pass on idle frames | Full 1024–2048px every frame | 0 draw calls (`autoUpdate = false`) | Eliminated when idle |
| `instanceMatrix` VRAM | 38.4 MB | 2.62 MB max | ~15× lower |
| GPU upload per dirty frame | 38.4 MB full pools | < 50–300 KB (`addUpdateRange`) | ~100×+ lower |
| Startup strings / Maps | 550k strings + 550k Map + 600k strings | Lazy `< 36` UIDs (`gen: Uint32Array`) | Near-zero GC pressure |
| `Heightfield` RAM (all 5 zones) | N/A | ~1.4 MB (`4m` cells + cache) | Tiny & exact |
| Depletion fidelity | ZONA 1 flat only; ZONA 2–5 static | All 5 zones crater & vanish at `y = 0` | Full gameplay fantasy |

---

## 7. Verification & Test Strategy

1. **Pure simulation tests (`src/sim/__tests__/`):**
   - `heightfield.test.ts`: baseline volume/mass matches `FIVE_ZONES_1600M` + `ZONA1_FRONT_TOE`; shared `ROAD_POLYLINES` clears truck stop `(-452, -32)` to `y = 0`; `removeMassAt` clamps strictly at `0` and marks `dirtyZones`; `addMassAt` raises height; `exportSparseDeltas`/`applySparseDeltas` round-trips at 10g precision (`0.15 kg` PET pick persists!).
   - Updated `pileStore.test.ts`:
     - Chunk activation/deactivation hysteresis (`28m` load / `38m` unload) produces zero churn at boundaries and does not respawn picked items on re-entry.
     - Full local depletion test: picking all reserve in a cell drains `massKg` to `0` and stops respawning.
     - Exact mass conservation: `totalWeightKg === sum(zoneRemainingKg) + uncompactedDumpedMassKg + pendingDumpKg` across walk in/out, picks of resting vs uncompacted dumped items, and truck dumps (active & inactive chunks).
     - Zero-spin, free-fall, airborne immunity (`MAX_WALKABLE_PILE_OFFSET = 2.4`), `getSupportYAt` thin-cell clamping (`0 < h <= 0.55m` → `y = 0`), and no-launch walk tests.
2. **Persistence migration tests (`src/adapters/__tests__/persistence.test.ts`):**
   - `SAVE_VERSION = 1` migrates cleanly to v2 with `heightfieldDeltas: []` and intact progress.
   - v2 save/reload preserves a single `0.15 kg` PET pick delta.
3. **Manual & visual browser verification:**
   - Check `?cam=aerial`, `?cam=side`, `?cam=facilities`, `?cam=ponds`, and default spawn chase view.
   - Verify zero z-fighting without `logarithmicDepthBuffer: true`, clear truck/spur at `(-452, -32)`, and 3 clickable `#22 E-Waste` teasers visible on the ZONA 1 surface.
   - Verify zero popping/swapping on 360° camera rotation and walking; zero sky launches.
   - Verify picking trash shrinks HLOD & drains thin cells to flat ground; truck dumps visibly grow the pile.
   - Verify live FPS, draw calls (`< 80`), triangles, and shadow-pass skip on idle via `renderer.info`.
4. **Build gates:** `pnpm lint`, `pnpm test`, `pnpm build`.

---

## 8. Left to the Builder

- Exact low-poly vertex/segment counts per waste variant (target ~24–34 avg tris, keeping recognizable silhouettes).
- Exact deterministic hash function used to seed shell item positions/types/variants per `(cellIdx, slotIdx)`.
- Exact angle-of-repose relaxation threshold when excavating deep pits.
- Exact rolling-window smoothing parameters for the adaptive pixel-ratio governor.
- Exact layout of `App.tsx` memoization guards and `vite.config.ts` manual chunk config.
- Whether `pileStore.ts` maintains `activeParticleList` as a swap-remove `Int32Array` or iterates active chunks directly.
