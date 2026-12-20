# Project Master Checklist — Bantar Gebang Trash Tycoon (`slop-trash-maxxing`)

> **Governance:** Dikelola bersama oleh **Owner**, **PM & Game Researcher (Gemini)**, dan **Builder / Coding Agent**.
> **Aturan Status:**
> - `[x]` **PM-Verified Done** — Sudah diimplementasi, lolos test/lint/build, dan diverifikasi oleh PM/Researcher. *(Builder Agent dilarang mencentang `[x]` sendiri tanpa review PM).*
> - `[/]` **In Progress / PoW Submitted (Awaiting PM Review)** — Sedang dikerjakan atau sudah selesai dikerjakan oleh Builder Agent dan menunggu verifikasi Proof of Work oleh PM.
> - `[ ]` **Planned / Ready** — Siap diambil oleh Builder Agent sesuai urutan fase.
> - `[!]` **Changes Requested / Blocked** — Ditemukan regresi atau celah saat PM Review (lihat Bagian 4).
>
> **Referensi Teknis Wajib:** Lihat folder [`research/`](./research/README.md) dan [`GEMINI.md`](./GEMINI.md) sebelum mulai mengerjakan task apa pun.

---

## Ringkasan Progres Proyek

| Fase / Milestone | Status | Cakupan Utama |
| :--- | :---: | :--- |
| **Milestone 1:** Phase 1 Core Prototype & CI/CD | `[x]` Done | Headless `src/sim/`, 11-Tag × 23-Item (10 aktif), 5 Mesin Tier 2, Bilingual HUD, Cloudflare Workers CI/CD |
| **Milestone 2:** Spatial/Diegetic UI & v2.1 Mechanics | `[x]` Done | Chase cam, `[F]` manual sorting, Tempat Singgah, Warung P3K, Encyclopedia, Terjeblos QTE, Supabase Config |
| **Milestone 3:** 1:1 Scale 1.6km × 1.1km Map & 550K Verlet Pile | `[x]` Done | `PhysicalPileStore` SoA 550K objek nyata ZONA 1, 2× tall facilities, 24h cycle, HLOD proxy scaffolding |
| **Milestone 4:** Realistic Value-Chain & No-Conveyor ECS Research | `[x]` Done | 5 dokumen riset teknis + 4 denah peralatan Nano Banana (`research/`) untuk 23/23 sampah & 16 mesin |
| **Milestone 5:** Depletable Heightfield & Surface-Shell HLOD (Phase H) | `[x]` Done | `DepletableHeightfield` 5-Zona, Chunk-Ring Surface Shell, GPU/CPU/UI fixes, `SAVE_VERSION = 2` (10g deltas) |
| **Milestone 6 (ACTIVE):** Realistic Value-Chain & Hybrid SoA-ECS (Phase A–E) | `[/]` Phase A–C Done | Katalog + Facility ECS + Static NavGraph & Worker SoA Logistics selesai; lanjut Phase D (3D Facilities, Output Props & Workers) |
| **Milestone 7 (Later):** Mid-Range Impostors & 5-Zone Worker Excavation (Phase F) | `[ ]` Backlog | Option C mid-range impostors (jika dibutuhkan), admin culling sync, galian pekerja ZONA 2–5 |
| **Milestone 8 (Later):** Phase 2 Online, Power Grid & QRIS (Phase G) | `[ ]` Backlog | Tier 3–4 PLTSa Power Grid, Cloudflare Workers sync, Supabase Auth/DB, QRIS & Leaderboard |

---

## BAGIAN 1: PROGRES YANG SUDAH SELESAI (PM-Verified Baseline: `720131d` → `06e2b9c`)

### 1.1 Phase 1 Core Prototype & Infrastruktur
- [x] **M1.1** Scaffold Vite 6 + TypeScript 5.8 + React 19 + Tailwind v4 + Three.js + Vitest + ESLint batas ketat `src/sim/` (`720131d`)
- [x] **M1.2** Implementasi 11-Tag × 23-Item schema (`wasteCatalog.ts`, `tagCatalog.ts`, `tagEngine.ts`, `engine.ts`) dengan 10 item aktif Phase 1 (`d2d244d`)
- [x] **M1.3** Implementasi 5 mesin Tier 2 dasar (`washer`, `composter`, `crusher`, `thrift`, `press_rdf`), 5 tas kelompok, 8 tool/APD, dan Truk Oranye inflow (`d2d244d`)
- [x] **M1.4** Implementasi Bilingual `i18n` (`id.ts`, `en.ts`), Procedural Web Audio (`audio.ts`), dan `LocalStoragePersistenceAdapter` (`d2d244d`)
- [x] **M1.5** Konfigurasi Cloudflare Workers Static Assets (`wrangler.jsonc`) & GitHub Actions CI (`lint` + `test` + `build`) (`1f1631e`)

### 1.2 Spatial / Diegetic UI Overhaul & v2.1 Mechanics
- [x] **M2.1** Locked Third-Person Chase Camera + Manual `[F]` Proximity Sorting List (menampilkan item terkunci/bahaya) (`603b7ab`)
- [x] **M2.2** Diegetic Hub **Tempat Singgah** (`toolHub.ts`: 4 rak fisik `rack_bags`, `rack_ppe`, `rack_tools`, `rack_carts` + `book_podium`) (`603b7ab`)
- [x] **M2.3** **Warung Kopi & Pos P3K** + Two-Layer Stamina (Cumulative Fatigue + Injury Max Stamina Cap) (`26f750b`)
- [x] **M2.4** **Diegetic Waste Encyclopedia** (`WasteEncyclopedia.tsx` / `[B]`) & Centralized Themeable UI (`src/ui/theme.ts`) (`26f750b`)
- [x] **M2.5** Mekanik **Terjeblos Struggle QTE** & integrasi **Supabase REST `configLoader.ts`** dengan fallback lokal (`26f750b`)

### 1.3 Skala 1:1 TPST Bantar Gebang (1,6 km × 1,1 km) & 550K Real Verlet Pile
- [x] **M3.1** Hapus bukit palsu; bangun `PhysicalPileStore` SoA TypedArrays uncapped + streaming dump truk 7 ton (`56df696`, `22b3460`)
- [x] **M3.2** Siklus 24 jam persisten (24h → 16h adaptif), *Daily Market Surge*, lampu kerja malam, & 4× varian ukuran (`de53f88`)
- [x] **M3.3** Peta topografi 1:1 5-Zona (`1.600 m × 1.100 m`, 110,3 Ha), fasilitas 2× tall open-front (`FACILITY_YAW` + `FacilityFasciaSignboardAtlas`), kolam IPL & `ROAD_POLYLINES` (`90c1d55`, `a6cce2a`, `f829284`)
- [x] **M3.4** Perbaikan fisika *Zero-Float*, *Zero-Spin*, anti-ledakan separasi Verlet, & stabilisasi pijakan karakter (`1c26f93`, `64e95b6`, `0e5e494`, `3912f43`)
- [x] **M3.5** Isi ZONA 1 dengan **550.000 objek Verlet nyata** (600k pool cap, 0 occlusion/culling default) + ZONA 2–5 *solid mounds* + scaffolding `hlodProxy.ts` (`858ad8a`, `3333625`, `06e2b9c`)
- [x] **M3.6** Unit test baseline hijau: `engine.test.ts`, `tagEngine.test.ts`, `pileStore.test.ts`, `persistence.test.ts` (`419a156`)

### 1.4 Riset Rantai Nilai Edukatif & Arsitektur Hybrid SoA-ECS
- [x] **M4.1** Riset rantai nilai realistis 23/23 jenis sampah (Plastik PET/HDPE Cuci→Bal→Cacah→Pelet, Organik Kompos/BSF/Biofuel, Kertas/Tekstil, Logam/Kaca, B3/E-Waste) (`research/01-waste-value-chains-and-recipes.md`)
- [x] **M4.2** Spesifikasi 16 peralatan, kontrak Input/Output fisik tanpa conveyor belt, & 4 denah Nano Banana (`research/02-equipment-io-and-floorplans.md`, `research/diagrams/*`)
- [x] **M4.3** Desain arsitektur Hybrid SoA-ECS, TypeScript interfaces, `stepFacilityEcs()`, & optimasi memori/draw-call (`research/03-ecs-architecture-and-data-structures.md`)
- [x] **M4.4** Desain sistem Assign Pekerja tanpa conveyor belt, FSM, anti-deadlock, & Static Road NavGraph (`research/04-worker-logistics-no-conveyor-design.md`)
- [x] **M4.5** Roadmap eksekusi coding agent & sinkronisasi commit `06e2b9c` (`research/05-implementation-roadmap-for-coding-agent.md`)

---

## BAGIAN 2: PEKERJAAN BERIKUTNYA — HEIGHTFIELD HLOD (PRIORITAS AKTIF) & VALUE-CHAIN ECS

> **Catatan untuk Builder Agent:** Kerjakan **Phase H** terlebih dahulu (mengacu pada [`docs/superpowers/specs/2026-12-20-depletable-heightfield-hlod-design.md`](./docs/superpowers/specs/2026-12-20-depletable-heightfield-hlod-design.md) + 4 catatan Conditional GO di Bagian 4), baru lanjut berurutan ke **Phase A → B → C → D → E**. Jangan lompat fase sebelum fase sebelumnya lolos `pnpm lint && pnpm test && pnpm build` dan di-submit Proof of Work-nya.

### Phase H — Depletable Heightfield & Surface-Shell HLOD Optimization (PM-VERIFIED DONE)
- [x] **H1** Ekstrak `ROAD_POLYLINES` ke `src/sim/worldLayout.ts` (shared `heightfield.ts`, `mountain.ts`, & future `navGraph.ts`), perluas mask jalan truk ZONA 1 sampai `(-452, -32)`, dan bangun `src/sim/heightfield.ts` (`4m × 4m`, `700 kg/m³`, 10g sparse deltas, **smooth ramp** pada rentang tipis `0..0.55m` tanpa cliff/snap, serta fallback/offset `addMassAt` di dekat apron truk agar 7 ton tidak pernah ter-drop).
- [x] **H2** Refactor `src/sim/pileStore.ts` ke Chunk-Ring Surface Shell (`28m` load / `38m` unload hysteresis, deterministik tanpa respawn item terambil), konservasi massa ketat tanpa double-counting, zero-alloc `stepPhysics` + `Int32Array` awake lookup, lazy UID `gen: Uint32Array`, serta formula eksplisit `Terjeblos` (`depth >= 1.15m`) di `getSurfaceAt()`.
- [x] **H3** Update `src/scene/hlodProxy.ts` (`GRID_SEGS = 96` dari `32`, 5 zona dinamis + smooth thin-cell recess), `src/scene/trashInstances.ts` (indexed low-poly, `FrontSide`, pool `1,024`, direct `Float32Array` + `addUpdateRange`), `src/scene/mountain.ts` (offset vertikal + surface-tracked `#22 E-Waste` teasers), & `src/scene/GameScene.ts` (`logarithmicDepthBuffer: false`, on-demand shadow map `autoUpdate = false` termasuk trigger init/preset, adaptive pixel-ratio governor).
- [x] **H4** Decouple `src/App.tsx` (hindari recompute `nearbyCandidates` di 10Hz tick, lazy `WasteEncyclopedia`, bundle split `three-vendor` di `vite.config.ts`), bump `SAVE_VERSION = 2` (`heightfieldDeltas`) dengan `migrateSaveV1ToV2()` di `src/adapters/persistence.ts`, serta safeguard `world_tuning` Supabase (pertahankan `activePileTargetCount` untuk kompatibilitas `engine.ts`).
- [x] **H5** Tambah/update unit test (`heightfield.test.ts`, `pileStore.test.ts` termasuk tes `addMassAt(-452, -32, 7000) === 7000` & `Terjeblos`, `persistence.test.ts`), verifikasi visual browser (`< 80` draw calls, 0 z-fighting, 0 popping, 0 sky launch), dan lulus `pnpm lint && pnpm test && pnpm build`.

### Phase A — Katalog Material, Resep Multi-Output & 22 Stasiun (`src/sim/config/`) — PM-VERIFIED DONE
- [x] **A1** Buat `src/sim/config/materialCatalog.ts` — unifikasi 23 raw waste + 18 intermediate (`mat_*`) + 38 final (`prod_*`) = 79 material lengkap dengan `unitWeightKg`, `marketRpPerKg`, `formFactor`, `buyerTier`, dense `MATERIAL_INDEX_BY_ID`, & `eduNoteId/En`.
- [x] **A2** Buat `src/sim/config/recipeCatalog.ts` — 60 resep multi-input/multi-output (Plastik 4 tahap, Organik 3 jalur termasuk Bio-CNG & Biodiesel, Kertas/Tekstil, Logam/Kaca, dan **100% Grup E B3**).
- [x] **A3** Buat `src/sim/config/stationCatalog.ts` — definisi 22 stasiun di 5 Compound Klaster Koridor Barat–Selatan, `FACILITY_YAW` + offset `inboundAnchor`/`outboundAnchor`, kapasitas kg Lv.1–5, & `LEGACY_MACHINE_TO_STATION`.
- [x] **A4** Buat `src/sim/__tests__/valueChainCatalog.test.ts` — 7 unit test deterministik (23/23 cakupan, valid refs, konservasi massa, profitabilitas positif, producer+consumer `mat_*`, & bounds port).

### Phase B — Facility ECS Core & Physical Machine I/O (`src/sim/ecs/`) — PM-VERIFIED DONE
- [x] **B1** Buat `src/sim/ecs/types.ts` & `src/sim/ecs/facilityWorld.ts` — `PortBuffer`, `MachineInstance`, `StagingPileInstance`, `FacilityEcsWorld`, serializer sparse, & `transferMass()` atomik.
- [x] **B2** Buat `src/sim/ecs/machineSystem.ts` — `stepMachines()` dengan state `LOCKED | IDLE | PROCESSING | OUTPUT_BLOCKED`, *batch threshold* (25 kg Baler), multi-output + byproducts, `autoSellOutput` fallback, & `environmentScoreDelta` / `subsidyRpPerBatch`.
- [x] **B3** Integrasikan ke `src/sim/engine.ts`, `src/sim/types.ts` (`SAVE_VERSION = 3`), & update `src/adapters/persistence.ts` dengan migrasi berantai (`v1 → v2 → v3`) tanpa menghapus save lama.
- [x] **B4** Buat `src/sim/__tests__/machineIO.test.ts` — 7 unit test (rantai 4-tahap PET + 25 kg Baler, `OUTPUT_BLOCKED` + recovery, Organik BSF → Biodiesel, Grup E B3 subsidi, `autoSellOutput`, & integrasi engine).

### Phase C — Static Road NavGraph & Worker SoA Logistics Tanpa Conveyor Belt (`src/sim/ecs/`) — PM-VERIFIED DONE
- [x] **C1** Buat `src/sim/ecs/navGraph.ts` — ekstrak waypoint dari `ROAD_POLYLINES` (`src/sim/worldLayout.ts`) + anchor 5 klaster + Pengepul + Warung + Staging + ZONA 1, precompute `nextHop` Floyd-Warshall (`O(1)` lookup).
- [x] **C2** Buat `src/sim/ecs/logisticsSystem.ts` — `LogisticsRoute`, reservasi atomik (`reservedOutKg`/`reservedInKg`), Dedicated + Flexible Pool `dispatchIdleWorkers()`, & *mid-transit reroute* ke `staging_yard_central`.
- [x] **C3** Buat `src/sim/ecs/workerSystem.ts` — `WorkerSoAStore` (TypedArrays zero-GC), `stepWorkerLocomotion()` (±1.2m right-hand lane), `stepWorkerTransfers()`, `LandfillPileAdapter`, & sparse serializer.
- [x] **C4** Buat `src/sim/__tests__/workerLogistics.test.ts` — 6 unit test (NavGraph, anti-thundering-herd, mid-transit reroute, LandfillPileAdapter, 10 pekerja × 4 rute × 300s, & benchmark 200 pekerja `< 0.5 ms/tick`).

### Phase D — 3D Facilities, Output Piles & Instanced Workers (`src/scene/`)
- [ ] **D1** Update `src/scene/facilities.ts` — bangun 5 Compound Klaster (16 stasiun) mengikuti `FACILITY_YAW` (2× tall open-front), perluas `FacilityFasciaSignboardAtlas` & `lockedMachinesInst`, dan render zona lantai Hijau (Input) & Oranye (Output).
- [ ] **D2** Buat `src/scene/portPropsInstanced.ts` — 1 `THREE.InstancedMesh` per `MaterialFormFactor` (`bale`, `sack`, `bag_25kg`, `drum`, `cylinder`, `ingot`, `crate`, `pallet`) tersinkron via `PortBuffer.visualDirty`.
- [ ] **D3** Buat `src/scene/workerInstanced.ts` — rigid multi-part `InstancedMesh` untuk pekerja + kendaraan (`handcart`, `pallet_jack`, `motor_cart`) + muatan, serta garis rute 3D saat panel Pos Pekerja terbuka. Verifikasi total draw calls `< 80`.

### Phase E — Diegetic UI, Encyclopedia Edukatif & Supabase Config (`src/ui/`, `src/adapters/`)
- [ ] **E1** Update `src/ui/WasteEncyclopedia.tsx` & `src/i18n/{id,en}.ts` — tampilkan rantai nilai bertingkat (Raw → Cuci → Bal → Flakes → Pelet; Organik → Kompos / BSF / Biofuel), rasio susut massa, & fakta industri Indonesia.
- [ ] **E2** Update `src/ui/ContextualTray.tsx` — aksi `[F] Setor ke Hopper` (Zona Hijau, indikator `kg / batchMinKg`), `[F] Ambil Output` (Zona Oranye), pemilih mode resep, & gerbang jual Pengepul/Offtaker.
- [ ] **E3** Buat `src/ui/WorkerLogisticsModal.tsx` — UI 3-klik buat `LogisticsRoute`, assign jumlah pekerja, upgrade kendaraan, preset rute edukatif, & peringatan `OUTPUT_BLOCKED`.
- [ ] **E4** Update `src/adapters/configLoader.ts` (best-effort load tabel baru + fallback lokal di `validateGameConfig()`) dan jalankan full verification (`pnpm lint && pnpm test && pnpm build`).

---

## BAGIAN 3: BACKLOG LANJUTAN (OPTIMASI HLOD & PHASE 2 ONLINE)

### Phase F — Mid-Range Impostors & 5-Zone Worker Excavation (Pasca Phase H & C)
- [ ] **F1** Evaluasi & (jika dibutuhkan) tambahkan Option C mid-range impostors (`~40–120m`) di atas sistem Depletable Heightfield Phase H.
- [ ] **F2** Sinkronkan admin panel (`slop-trash-admin`) dengan knob `world_tuning` baru & buka rute galian pekerja ke ZONA 2–5 via `DepletableHeightfield`.

### Phase G — Phase 2 Cloud Backend, Power Grid & QRIS
- [ ] **G1** Tier 3–4 Power Grid operasional (Genset Solar → Panel Surya → PLTSa Gas Metana dari Biodigester/Landfill).
- [ ] **G2** Cloudflare Workers (Hono + TS mengimpor `src/sim/`) untuk batched validation, capped offline progress, & edge-cached Leaderboard.
- [ ] **G3** Supabase Auth + Postgres ledger + Modular `PaymentProvider` Adapter (QRIS) + tracker donasi sosial transparan.

---

## BAGIAN 4: PROOF OF WORK (PoW) & PM REVIEW LOG

> **Cara Kerja:** Setiap Builder Agent yang menyelesaikan satu atau beberapa task wajib menambahkan baris baru di tabel bawah ini dengan status `AWAITING PM REVIEW` beserta bukti kerja lengkap. PM/Researcher akan memeriksa kode aktual & hasil test sebelum mengubah status menjadi `APPROVED` dan mencentang `[x]` pada checklist di atas.

| Tanggal | Task ID | Agent / Commit | Ringkasan Proof of Work (Files, Lint/Test/Build, Perf/Draw Calls) | Status PM | Catatan Review PM |
| :--- | :--- | :--- | :--- | :---: | :--- |
| 2026-12-20 | M1–M3 | Baseline (`06e2b9c`) | 21 commits verified via `git log`; `src/sim/` headless, 550k Verlet ZONA 1, 2× tall facilities, Supabase `configLoader.ts`, 4 test suites present. | `APPROVED` | Baseline terkunci; seluruh Phase A–E mengacu pada commit `06e2b9c`. |
| 2026-12-20 | M4.1–M4.5 | PM/Researcher | 5 dokumen riset (`research/01..05`) + 4 denah peralatan Nano Banana (`research/diagrams/*`) tersimpan & terverifikasi sinkron dengan commit `06e2b9c`. | `APPROVED` | Baseline riset lengkap; eksekusi **Phase A–E** mengantre tepat setelah **Phase H** selesai. |
| 2026-12-20 | Phase H (Spec) | PM/Researcher | Review desain `docs/superpowers/specs/2026-12-20-depletable-heightfield-hlod-design.md` (Option B Depletable Heightfield + Surface-Shell HLOD). | `CONDITIONAL GO` | **GO** dengan 4 catatan wajib: (1) smooth ramp `0..0.55m` tanpa cliff/snap, (2) pastikan `addMassAt(-452, -32, 7000)` tidak ter-drop oleh apron jalan, (3) formula eksplisit `Terjeblos` (`>= 1.15m`) di `getSurfaceAt()`, (4) `SAVE_VERSION = 2` dikunci untuk Phase H & Phase B3 nanti naik ke v3/opsional. |
| 2026-12-20 | H1–H5 | Builder (uncommitted vs `06e2b9c`, +1850/-1987 + polish) | **Files created:** `src/sim/worldLayout.ts`, `src/sim/heightfield.ts`, `src/sim/__tests__/heightfield.test.ts`. **Files updated:** `src/sim/{pileStore,tagEngine,types,index}.ts`, `src/sim/config/gameConfig.ts`, `src/sim/__tests__/pileStore.test.ts`, `src/scene/{hlodProxy,trashInstances,mountain,GameScene}.ts`, `src/adapters/{persistence.ts,__tests__/persistence.test.ts}`, `src/App.tsx`, `src/ui/index.ts`, `vite.config.ts`, `index.html`. **Automated checks:** `pnpm lint` = **0 errors/warnings** (0 forbidden imports in `src/sim/`); `pnpm test` = **54/54 passed (5 files, 1.38s)** incl. smooth-ramp `0..0.55m`, `addMassAt(-452,-32,7000)===7000`, `Terjeblos >= 1.15m` / `0` on bare ground & far HLOD, exact truck-dump conservation (active & inactive chunks), depletion to `0 kg`, `v1→v2` migration & 10g deltas; `pnpm build` = **passed (1.50s)** split into `WasteEncyclopedia` (`25.08 kB`), `three-vendor` (`514.14 kB`), `index` (`530.71 kB`). **Live browser verification (`http://127.0.0.1:4173/`, `assets/index-CPffASy3.js`, DPR 2, High):** **Clean `/`:** `drawCalls: 64, triangles: 108963, activeTrash: 1710, activeChunks: 8, playerY: 0, totalMassKg: 3656450748`; **Clean `?cam=aerial`:** `drawCalls: 47, triangles: 126933, activeTrash: 0`; **`?cam=facilities`:** `drawCalls: 64, triangles: 109577`; **`?cam=ponds`:** `drawCalls: 53, triangles: 127575`; **Slope walk & `[F]` pick:** `drawCalls: 64–66, triangles: 148167–149347, activeTrash: 2946, activeChunks: 8–10, playerY: 0 → 4.019 → 3.512` (NO sky launch!), `Olah: 0 kg → 0,15 kg`, **0 console errors / 0 404s** (16/16 HTTP 200, inline SVG favicon added). **Visual polish applied & verified:** aerial `near=250, far=1900` + road `polygonOffset` eliminated ALL aerial z-fighting; domain-warped organic HLOD shading eliminated polka-dot pattern on ZONA 1–5; truck spur clear at `(-452, -32)`. **Honest minor notes:** `#22 E-Waste` boards (`0.95m` wide, `+0.62m`) sit off-right/small from spawn frustum so not prominent in default shot; minor aerial road-edge skirt notches remain along central/east mound rims; pre-existing non-Phase-H defects spotted (gate beam clipping signboard, upper-right IPL road meeting canal, `Tangan Penuh` badge slightly behind `[F]` pill). | `APPROVED` | PM independently inspected `heightfield.ts`, `worldLayout.ts`, `pileStore.ts`, `hlodProxy.ts`, `persistence.ts`, `GameScene.ts`, `trashInstances.ts` & re-ran `pnpm lint` (0 err), `pnpm test` (54/54 passed, 1.49s), `pnpm build` (passed, 1.98s). All 4 Conditional GO guardrails & `< 80` draw calls verified. Cleared for commit & push to `main`. |
| 2026-12-20 | A1–A4 | Builder (uncommitted) | **Files created:** `src/sim/config/materialCatalog.ts`, `src/sim/config/stationCatalog.ts`, `src/sim/config/recipeCatalog.ts`, `src/sim/__tests__/valueChainCatalog.test.ts`. **Files updated:** `src/sim/index.ts`, `PROJECT_CHECKLIST.md`. **Catalog counts:** `79` materials (`23` exact raw waste IDs from `WASTE_CATALOG`, `18` intermediate `mat_*`, `38` final `prod_*`), `60` multi-input/multi-output recipes (incl. 100% Group E B3), `22` specialized stations across `5` Koridor Barat–Selatan compound clusters (`LEGACY_MACHINE_TO_STATION` maps all 5 old `MachineId`s). **Automated checks:** `pnpm lint` = **0 errors/warnings** (0 forbidden imports in `src/sim/`); `pnpm test` = **61/61 passed (6 files, 1.27s)** incl. 7 new tests verifying 23/23 coverage, valid refs, mass conservation (`sum(out) <= sum(in)`), positive margin at every stage (incl. B3 municipal subsidy), producer+consumer completeness for all `mat_*`, & world-bounded port positions; `pnpm build` = **passed (1.35s)** (`dist/assets/index-BnVsJDrV.js` 598.73 kB). **Spec reconciliation notes:** (1) `research/02 §3.1–§3.3` defines `22` distinct stations & `18` `mat_*` / `38` `prod_*` across `research/01`+`02` (vs. earlier summary count "16 / 13 / 31"); (2) `prod_brown_compost` set to `Rp 5.600/kg` (vs `Rp 4.500/kg`) so `rec_cardboard_compost` maintains positive margin above `paper_cardboard` `Rp 2.800/kg` at 55% yield. | `APPROVED` | PM independently inspected `materialCatalog.ts`, `stationCatalog.ts`, `recipeCatalog.ts`, `valueChainCatalog.test.ts`, & `src/sim/index.ts`, and re-ran `pnpm lint` (0 err/warn), `pnpm test` (61/61 passed, 1.39s), `pnpm build` (passed, 1.63s). Both spec reconciliations (22 stations / 79 materials & `prod_brown_compost` margin) are sound and accepted. **Cleared to commit Phase A and proceed to PM Work Order #2 (Phase B: B1–B4).** |
| 2026-12-20 | B1–B4 | Builder (uncommitted; Phase A committed `8a7b9ca`) | **Files created:** `src/sim/ecs/types.ts`, `src/sim/ecs/facilityWorld.ts`, `src/sim/ecs/machineSystem.ts`, `src/sim/__tests__/machineIO.test.ts`. **Files updated:** `src/sim/types.ts` (`SAVE_VERSION = 3`, `facilityWorld?`, 5 `SimAction`s, 5 `SimEvent`s), `src/sim/engine.ts`, `src/sim/index.ts`, `src/adapters/persistence.ts` (chained `v1→v2→v3` & `v2→v3` migration mapping legacy `machines` via `LEGACY_MACHINE_TO_STATION`), `src/adapters/__tests__/persistence.test.ts`, `PROJECT_CHECKLIST.md`. **Design highlights:** compact sparse `SerializedFacilityWorld` (fresh save remains `< 4096` bytes); atomic `addMassToPort` / `removeMassFromPort` / `transferMass`; runtime `reservedOutKg`/`reservedInKg` reset to `0` on hydrate; `OUTPUT_BLOCKED` holds `pendingOutputs` + deferred subsidy/env deltas with zero mass loss; `stepSimulation()` skips ECS work when no stations are active. **Automated checks:** `pnpm lint` = **0 errors/warnings** (0 forbidden imports in `src/sim/`); `pnpm test` = **69/69 passed (7 files, 1.36s)** incl. `machineIO.test.ts` (7/7: atomic helpers + reservation reset, full 4-stage PET w/ 25 kg baler gate, `OUTPUT_BLOCKED` recovery, BSF→Oil→Biodiesel+Glycerol multi-output, `hazmat_medical` subsidy+envDelta, `autoSellOutput`, engine actions) & `persistence.test.ts` (6/6: v3 round-trip, `v1→v2→v3`, `v2→v3`); `pnpm build` = **passed (1.31s)** (`dist/assets/index-CTtx6YBv.js` 611.07 kB). | `APPROVED` | PM independently inspected `facilityWorld.ts`, `machineSystem.ts`, `machineIO.test.ts`, `persistence.ts`, & `engine.ts`, and re-ran `pnpm lint` (0 err/warn), `pnpm test` (69/69 passed, 1.47s), `pnpm build` (passed, 1.69s). Atomic mass invariants, `OUTPUT_BLOCKED` zero-loss recovery, sparse save `< 4096B`, & `v1→v2→v3` migration verified. **Cleared to commit Phase B and proceed to PM Work Order #3 (Phase C: C1–C4).** Note for Phase C: keep `WorkerSoAStore` + `FacilityEcsWorld` as a live runtime store during 60fps ticks (not re-hydrated per frame) for `< 0.5 ms/tick` zero-GC budget. |
| 2026-12-20 | C1–C4 | Builder (uncommitted; Phase B committed `bd1d024`) | **Files created:** `src/sim/ecs/navGraph.ts`, `src/sim/ecs/logisticsSystem.ts`, `src/sim/ecs/workerSystem.ts`, `src/sim/__tests__/workerLogistics.test.ts`. **Files updated:** `src/sim/ecs/types.ts` (`PortRef`, `LogisticsRoute`, `WorkerStateCode`, `WorkerVehicleTier`, `WORKER_VEHICLE_SPECS`, `WorkerSoAStore`, serializer types), `src/sim/index.ts`, `PROJECT_CHECKLIST.md`. **No conveyor belts.** Static Floyd-Warshall `navGraph` extracts `ROAD_POLYLINES` + 5 clusters + Pengepul + Warung + `staging_yard_central` + ZONA 1 front toe (`O(1)` `getNextWaypoint()`). `logisticsSystem` implements dedicated + Flexible Pool dispatch, atomic `reservedOutKg`/`reservedInKg` anti-thundering-herd reservations, and deterministic release. `workerSystem` implements pure TypedArray `WorkerSoAStore`, right-hand traffic `±1.2m` lane offset, Warung `RESTING` when `stamina < 15%`, mid-transit reroute to `staging_yard_central`, `LandfillPileAdapter` integration, live-runtime zero-GC `stepWorkerLogistics()`, and sparse serializer. **Automated checks:** `pnpm lint` = **0 errors/warnings** (0 forbidden imports in `src/sim/`); `pnpm test` = **75/75 passed (8 files, 1.34s)** incl. `workerLogistics.test.ts` (6/6, 55ms total — **200 workers × 1,000 ticks `< 0.072 ms/tick` avg**, well under `< 0.5 ms/tick` budget); `pnpm build` = **passed (1.37s)** (`dist/assets/index-BjKvAeeR.js` 611.26 kB). | `APPROVED` | PM independently inspected `navGraph.ts`, `logisticsSystem.ts`, `workerSystem.ts`, & `workerLogistics.test.ts`, and re-ran `pnpm lint` (0 err/warn), `pnpm test` (75/75 passed, 1.56s), `pnpm build` (passed, 1.65s). Connected NavGraph, atomic reservations, mid-transit staging reroute, LandfillPileAdapter, & 200-worker `< 0.5 ms/tick` zero-GC benchmark verified. **Cleared to commit Phase C and proceed to PM Work Order #4 (Phase D: D1–D3).** |
