# 05 — Roadmap Implementasi & Checklist Eksekusi untuk Coding Agent

Dokumen ini memecah seluruh riset menjadi **5 Fase Implementasi (Phase A → Phase E)** yang berurutan, modular, dan terukur. Coding agent dapat mengeksekusi setiap fase sebagai PR/commit terpisah sambil menjaga `pnpm lint`, `pnpm test`, dan `pnpm build` selalu hijau.

---

## Aturan Emas Sebelum Mulai Coding

1. **Jaga Batas Headless `src/sim/`:** DILARANG mengimpor `three`, `react`, `window`, `document`, atau Supabase SDK di dalam `src/sim/`. Verifikasi selalu dengan `pnpm lint`.
2. **Zero Per-Frame GC Allocations:** Di dalam `stepFacilityEcs()` dan `src/scene/`, gunakan preallocated TypedArrays / scratch `THREE.Matrix4` / `THREE.Vector3` — jangan buat objek baru di dalam loop 60 FPS.
3. **Backward Compatibility Save:** Naikkan `SAVE_VERSION` dari `1` ke `2` di `src/sim/types.ts` dan tulis fungsi migrasi deterministik `migrateSaveV1ToV2()` di `src/adapters/persistence.ts` agar save lama pemain tidak hilang.
4. **Draw-Call Budget:** Pertahankan total draw calls `< 80` dengan menggunakan `THREE.InstancedMesh` untuk seluruh output pad props (`bale`, `sack`, `drum`, `ingot`, dll.) dan seluruh pekerja/gerobak.

---

## Phase A — Fondasi Katalog Material, Resep & 16 Stasiun (`src/sim/config/`)

**Tujuan:** Mendaftarkan 100% dari 23 jenis sampah + 13 material antara + 31 produk akhir + 16 mesin realistis sebagai data deklaratif murni.

- [ ] **A1. Buat `src/sim/config/materialCatalog.ts`**
  - Implementasikan `MaterialDef` (lihat `03-ecs-architecture-and-data-structures.md §2.1`).
  - Re-export / sinkronkan 23 item mentah dari `wasteCatalog.ts` agar ID lama (`plastic_pet_clear`, `organic_veg`, dll.) tidak berubah.
  - Tambahkan 13 `mat_*` (intermediate) dan 31 `prod_*` (final) sesuai tabel di `01-waste-value-chains-and-recipes.md`.
- [ ] **A2. Buat `src/sim/config/recipeCatalog.ts`**
  - Implementasikan `StationRecipeDef` untuk seluruh rantai:
    - Plastik: Wash → Bale (25 kg) → Shred (Flakes) → Extrude (Pellets); Sachet → RDF/Paving; Styrofoam → Densifier; Ban → Thrift/Crumb.
    - Organik: Shred → Compost (+POC) / BSF Biopond (+Kasgot) → BSF Dryer (+Minyak BSF) → Biodiesel; Biodigester (Bio-CNG + Digestate); Biomass Briquette.
    - Kertas/Tekstil, Logam/Kaca, dan **100% Grup E B3** (`hazmat_battery`, `hazmat_neon`, `hazmat_ewaste`, `hazmat_medical`).
- [ ] **A3. Buat `src/sim/config/stationCatalog.ts`**
  - Definisikan 16 `StationDef` dengan koordinat compound pada Koridor Barat–Selatan (`02-equipment-io-and-floorplans.md §4`), offset `inboundAnchor` & `outboundAnchor`, kapasitas `inMaxKg`/`outMaxKg`, dan biaya upgrade Lv.1–5.
  - Sediakan tabel mapping migrasi dari 5 `MachineId` lama (`washer`, `composter`, `crusher`, `thrift`, `press_rdf`) ke `StationId` baru.
- [ ] **A4. Unit Test (`src/sim/__tests__/valueChainCatalog.test.ts`)**
  - Verifikasi bahwa **setiap** dari 23 item pada `WASTE_CATALOG` memiliki minimal 1 resep aktif di `RECIPE_CATALOG`.
  - Verifikasi bahwa setiap `input.materialId` dan `output.materialId` pada `RECIPE_CATALOG` eksis di `MATERIAL_CATALOG`.
  - Verifikasi konservasi massa (`sum(outputs.kg) <= sum(inputs.kg)`) dan profitabilitas positif (nilai Rp output > nilai Rp input di setiap tahap!).

---

## Phase B — Facility ECS Core & Physical Machine I/O (`src/sim/ecs/`)

**Tujuan:** Mengganti sistem auto-payout mesin dengan `InboundBuffer` → `Processing` → `OutboundBuffer` (Output Pile fisik) + `StagingPile`.

- [ ] **B1. Buat `src/sim/ecs/types.ts` & `src/sim/ecs/facilityWorld.ts`**
  - Implementasikan `PortBuffer`, `MachineInstance`, `StagingPileInstance`, `FacilityEcsWorld`.
  - Tulis helper atomik `transferMass(srcPort, dstPort, materialId, reqKg)` yang selalu menjaga konsistensi `usedKg` dan `visualDirty = true`.
- [ ] **B2. Buat `src/sim/ecs/machineSystem.ts`**
  - Implementasikan `stepMachines(world, dtSec)` dengan state machine `LOCKED | IDLE | PROCESSING | OUTPUT_BLOCKED`.
  - Dukung `batchInputKg` (mis. Baler menunggu 25 kg sebelum press) dan multi-output (`outputs[]` primary + byproducts).
  - Dukung flag `autoSellOutput` (untuk kompatibilitas atau mode kasual) dan kredit `environmentScoreDelta` / `subsidyRpPerBatch` untuk Grup E.
- [ ] **B3. Integrasikan ke `src/sim/engine.ts` & `src/sim/types.ts`**
  - Tambah `SimAction`: `DEPOSIT_PORT`, `PICKUP_PORT`, `SELL_AT_OFFTAKER`, `SET_STATION_MODE`, `BUY_STATION_UPGRADE`.
  - Tambah `SimEvent`: `PORT_DEPOSITED`, `PORT_PICKED_UP`, `STATION_BATCH_COMPLETED`, `STATION_OUTPUT_BLOCKED`, `OFFTAKER_SOLD`.
  - Update `src/adapters/persistence.ts` dengan `migrateSaveV1ToV2()`.
- [ ] **B4. Unit Test (`src/sim/__tests__/machineIO.test.ts`)**
  - Uji rantai penuh PET: `plastic_pet_dirty` → `plastic_washer` → pickup `mat_pet_washed` → `hydraulic_baler` (uji tunggu 25 kg!) → pickup `mat_pet_bale` → jual Pengepul vs. lanjut ke `plastic_shredder` → `plastic_extruder` → `prod_pet_pellets`.
  - Uji `OUTPUT_BLOCKED` saat Outbound penuh, lalu verifikasi otomatis lanjut setelah pemain/pekerja mengambil output.
  - Uji multi-output Organik BSF (`mat_fresh_larvae` + `prod_kasgot` → `prod_dried_maggot` + `mat_bsf_oil` → `prod_biodiesel`).

---

## Phase C — Static Road NavGraph & Worker SoA Logistics (`src/sim/ecs/`)

**Tujuan:** Mengaktifkan sistem **Assign Pekerja Tanpa Conveyor Belt** berbasis `LogisticsRoute` dan `WorkerSoAStore`.

- [ ] **C1. Buat `src/sim/ecs/navGraph.ts`**
  - Ekstrak waypoint dari `ROAD_POLYLINES` (`src/sim/pileStore.ts`) + anchor 5 klaster industri + Pengepul Gate + Warung Kopi.
  - Precompute tabel `nextHop` dengan Floyd-Warshall (`O(1)` lookup runtime).
- [ ] **C2. Buat `src/sim/ecs/logisticsSystem.ts`**
  - Implementasikan `LogisticsRoute`, `reservedOutKg`/`reservedInKg` (anti-thundering-herd), dan `dispatchIdleWorkers()`.
  - Implementasikan *mid-transit reroute* ke `staging_yard_central` jika destinasi penuh saat pekerja tiba.
- [ ] **C3. Buat `src/sim/ecs/workerSystem.ts`**
  - Implementasikan `WorkerSoAStore` (TypedArrays) dan 2 sistem: `stepWorkerLocomotion(world, dtSec)` + `stepWorkerTransfers(world, pileStore, state, dtSec)`.
  - Hubungkan `landfill_zone` source ke `PhysicalPileStore.removeItem()` agar pekerja benar-benar menggali gunung sampah fisik!
- [ ] **C4. Unit Test (`src/sim/__tests__/workerLogistics.test.ts`)**
  - Uji 10 pekerja pada 4 rute paralel selama 300 detik simulasi: verifikasi 0 pekerja *stuck*, 0 massa negatif/hilang (*mass conservation invariant*), dan total Rupiah meningkat sesuai konversi.
  - Uji stress 200 pekerja selama 1.000 tick: verifikasi rata-rata durasi tick `< 0.5 ms`.

---

## Phase D — Visualisasi 3D Facilities, Output Piles & Workers (`src/scene/`)

**Tujuan:** Merender 16 stasiun, zona lantai Hijau (Input) & Oranye (Output), tumpukan fisik bal/karung/drum, dan pekerja bergerobak di Three.js dalam budget `< 80` draw calls.

- [ ] **D1. Update `src/scene/facilities.ts`**
  - Susun 5 Compound Klaster di Koridor Barat–Selatan mengikuti denah Nano Banana di `research/diagrams/`.
  - Render lantai pad Hijau (`#22c55e`) untuk setiap `inboundAnchor` dan Oranye (`#f97316`) untuk `outboundAnchor` lengkap dengan indikator diegetik (`IDLE / PROCESSING / OUTPUT_BLOCKED`).
- [ ] **D2. Buat `src/scene/portPropsInstanced.ts`**
  - 1 `THREE.InstancedMesh` per `MaterialFormFactor` (`bale`, `sack`, `bag_25kg`, `drum`, `cylinder`, `ingot`, `crate`, `pallet`) yang membaca `PortBuffer.visualDirty` dan menumpuk prop secara grid rapi di atas palet mesin.
- [ ] **D3. Buat `src/scene/workerInstanced.ts`**
  - Rigid multi-part `InstancedMesh` untuk pekerja + kendaraan (`handcart`, `pallet_jack`, `motor_cart`) + muatan di atas gerobak.
  - Render *route visualization lines* (panah tipis di atas jalan) hanya ketika panel Pos Pekerja sedang terbuka.

---

## Phase E — Diegetic UI, Encyclopedia Edukatif & Supabase Config (`src/ui/`, `src/adapters/`)

**Tujuan:** Memberi pemain antarmuka yang jernih, edukatif, dan bilingual (`ID` / `EN`) tanpa merusak HUD minimalis.

- [ ] **E1. Update `src/ui/WasteEncyclopedia.tsx` & `src/i18n/{id,en}.ts`**
  - Tampilkan diagram alur nilai jual (*Raw → Cuci → Bal → Flakes → Pelet*; *Organik → Kompos / BSF / Biofuel*) lengkap dengan angka penyusutan massa dan fakta edukasi industri daur ulang Indonesia.
- [ ] **E2. Update `src/ui/ContextualTray.tsx`**
  - Saat pemain berdiri di Zona Hijau mesin: tombol `[F] Setor ke Hopper` + indikator `kg / batchMinKg`.
  - Saat berdiri di Zona Oranye mesin: tombol `[F] Ambil Output` (menampilkan daftar bal/karung/drum yang siap angkut) + pemilih mode resep mesin.
- [ ] **E3. Buat `src/ui/WorkerLogisticsModal.tsx`**
  - UI 3-klik untuk membuat `LogisticsRoute`, mengatur jumlah pekerja per rute, melihat peringatan `OUTPUT_BLOCKED`, dan meng-upgrade kendaraan pekerja.
- [ ] **E4. Verifikasi Akhir**
  - Jalankan `pnpm lint && pnpm test && pnpm build` — pastikan 0 error, 0 warning batas `src/sim/`, dan draw calls `< 80` pada build produksi.

---

## Catatan Sinkronisasi dengan Status Development Terkini (Commit `06e2b9c`)

Berdasarkan audit langsung terhadap repository saat ini (`git log` hingga `06e2b9c`):

1. **Fisika ZONA 1 (550.000 Real Verlet Objects, 0 Occlusion/Culling):**
   - Saat ini `PhysicalPileStore.populateInitialPile()` mengisi **550.000 objek nyata di ZONA 1** di atas tanah datar (`y = 0`) dengan `occluded = 0` dan `enableHlod / enable*Culling = false` (ZONA 2–5 berupa *solid mounds*).
   - **Implikasi untuk Pekerja (`landfill_zone`):** Pada fase awal Phase 1.5, seluruh rute `landfill_zone` cukup menargetkan **ZONA 1 front toe** (`x ≈ -450..-420, z ≈ -65..-30`) menggunakan `pileStore.queryNearbyIndices()` + `pileStore.removeItem(idx)` yang sudah aktif. ZONA 2–5 baru diaktifkan sebagai sumber galian pekerja setelah HLOD diaktifkan kembali.
2. **Konvensi Bangunan 2× Tall Open-Front (`src/scene/facilities.ts`):**
   - Seluruh bangunan yang sudah ada memakai konvensi **`FACILITY_YAW`** (dinding belakang solid di lokal `-Z` menghadap keluar, sisi depan terbuka + *fascia signboard* setinggi `y = 4.95` di lokal `+Z` menghadap ke jalan servis) dengan **1 draw call** `FacilityFasciaSignboardAtlas`, **1 draw call** `lockedMachinesInst`, dan **1 draw call** `beaconsInst`.
   - **Implikasi:** Saat memecah 5 pad koridor Barat–Selatan menjadi 5 Compound Klaster (16 stasiun), pertahankan orientasi `FACILITY_YAW` tersebut dan perluas `FacilityFasciaSignboardAtlas` serta `lockedMachinesInst` agar tetap mempertahankan budget `< 80` draw calls.
3. **Kompatibilitas `src/adapters/configLoader.ts` (Supabase REST):**
   - Game sudah menarik `waste_tags`, `waste_items`, `upgrade_routes`, `world_tuning`, `asset_manifest`, dan `config_versions` dari Supabase saat startup dengan fallback lokal.
   - **Implikasi:** Saat menambahkan `materialCatalog`, `recipeCatalog`, dan `stationCatalog`, muat tabel baru secara opsional (*best-effort*) dengan fallback ke katalog lokal di `validateGameConfig()` agar game tidak rusak sebelum panel admin (`slop-trash-admin`) ikut diperbarui.
4. **Guard `isValidGameState()` di `src/adapters/persistence.ts`:**
   - Saat ini `isValidGameState()` menolak mentah-mentah save jika `candidate.saveVersion !== SAVE_VERSION` (`return null`).
   - **Implikasi:** Sebelum menaikkan `SAVE_VERSION = 2`, ubah `load()` agar menerima `saveVersion === 1` dan meneruskannya ke `migrateSaveV1ToV2()` terlebih dahulu (memetakan level `state.machines.{washer,composter,crusher,thrift,press_rdf}` ke `StationId` baru) agar progres pemain lama tidak hilang.
