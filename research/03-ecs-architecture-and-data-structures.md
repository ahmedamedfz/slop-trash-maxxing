# 03 — Rekomendasi Arsitektur Hybrid SoA-ECS, Struktur Data & Optimasi

Dokumen ini merancang **arsitektur data dan ECS (*Entity-Component-System*)** yang menyatu langsung dengan codebase `slop-trash-maxxing` tanpa perlu merombak ulang `src/sim/pileStore.ts` atau melanggar batas *pure headless TypeScript* (`eslint.config.js`).

---

## 1. Mengapa Hybrid SoA-ECS (Bukan Library ECS Eksternal)?

Codebase saat ini memiliki dua kebutuhan yang sangat berbeda:
1. **Entitas Berjumlah Masif & Hot-Loop 60 FPS:** `550.000+` partikel sampah (`PhysicalPileStore`) dan `1–200+` pekerja/gerobak + ratusan tumpukan bal/karung/drum di *output pad*. Ini membutuhkan **Struct-of-Arrays (SoA) TypedArrays** agar *zero GC allocation per frame* dan *cache-friendly*.
2. **Entitas Berjumlah Sedikit & Kaya Relasi/Serialisasi:** `~20` stasiun mesin, `~30` rute logistik, `~50` definisi resep/material, dan *save state* JSON untuk `LocalStorage` → **Supabase / Cloudflare Workers (Phase 2)**.

**Rekomendasi Arsitektur:** Gunakan **Hybrid SoA-ECS 2-Lapis** di dalam `src/sim/` (zero external runtime dependency):
- **Lapis A — `PhysicalPileStore` (Sudah Ada, Dipertahankan):** Tetap menangani `550.000+` sampah mentah gunung TPA dengan TypedArrays + 28m Chunks + 3D Spatial Hash Grid.
- **Lapis B — `FacilityEcsWorld` (Baru, `src/sim/ecs/`):**
  - **Component Tables berbasis SoA TypedArrays** untuk data *hot-path* (posisi pekerja, kecepatan, state FSM, timer proses mesin, dirty flags).
  - **Declarative Registry & Compact Record Maps** untuk metadata statis (`MATERIAL_CATALOG`, `RECIPE_CATALOG`, `STATION_CATALOG`) dan buffer massa per port (`BufferPort`).
  - **100% Serializable** via fungsi `serializeFacilityWorld()` / `hydrateFacilityWorld()` agar Phase 2 *batched server validation* di Cloudflare Workers tetap deterministik.

---

## 2. Struktur Data TypeScript Lengkap (Siap Copy-Paste ke `src/sim/types.ts` & `src/sim/ecs/types.ts`)

### 2.1 Unifikasi Material (Raw Waste + Intermediate + Final Commodities)

```ts
export type MaterialStage = 'raw' | 'intermediate' | 'final';

export type MaterialFormFactor =
  | 'loose'      // Sampah mentah lepas dari gunung
  | 'crate'      // Keranjang / peti (botol bersih, serpihan besi, botol kaca)
  | 'bale'       // Bal padat 25 kg ikat kawat (PET, HDPE, Kardus, Aluminium)
  | 'sack'       // Karung / Jumbo Sack (Flakes, Kompos, Kasgot, Cullet, Abu)
  | 'bag_25kg'   // Karung standar industri 25 kg (Bijih Plastik / Pelet)
  | 'drum'       // Drum / Jeriken cair/kimia (POC, Minyak BSF, Biodiesel, Digestate, Konsentrat B3)
  | 'cylinder'   // Tabung gas bertekanan (Bio-CNG / Biogas Murni)
  | 'ingot'      // Batangan logam hasil smelter (Aluminium, Baja, Timah)
  | 'pallet';    // Palet barang jadi (Thrift Curated, Mebel, Paving Block, Elektronik Servisan)

export interface MaterialDef {
  id: string;                      // e.g. 'plastic_pet_dirty', 'mat_pet_bale', 'prod_pet_pellets'
  stage: MaterialStage;
  group: WasteGroup;               // 'A' | 'B' | 'C' | 'D' | 'E'
  bagId: BagId;                    // Wadah kelompok yang dibutuhkan jika dibawa manual
  formFactor: MaterialFormFactor;
  nameId: string;
  nameEn: string;
  tags: readonly WasteTag[];
  /** Berat standar 1 unit diskrit (mis. 25 kg untuk 1 Bal, 0.15 kg untuk 1 Botol PET). */
  unitWeightKg: number;
  /** Harga jual acuan di Pengepul / Offtaker Gate (Rp per kg). */
  marketRpPerKg: number;
  /** Apakah diterima di Lapak Loak kecil (Tier 1) atau wajib Offtaker Industri (Tier 2+). */
  buyerTier: 'lapak_loak' | 'pengepul_besar' | 'pabrik_offtaker' | 'pemda_b3';
  /** Jika true, dibiarkan menumpuk terlalu lama menurunkan environmentScore. */
  hazardousIfStored?: boolean;
  /** Visual 3D instanced mesh key & warna. */
  meshAssetKey: string;
  colorHex: string;
  accentHex: string;
  /** Teks edukasi singkat untuk Buku Catatan Lapangan (WasteEncyclopedia.tsx). */
  eduNoteId: string;
  eduNoteEn: string;
}
```

### 2.2 Multi-Input & Multi-Output Recipe Definition

```ts
export interface RecipeIngredient {
  materialId: string;
  kg: number;                      // Massa input yang dikonsumsi per 1 siklus batch
}

export interface RecipeProduct {
  materialId: string;
  kg: number;                      // Massa output yang dihasilkan per 1 siklus batch
  isByproduct?: boolean;           // true untuk POC, Kasgot, Minyak BSF, Digestate, Kawat Baja
}

export interface StationRecipeDef {
  id: string;                      // e.g. 'rec_pet_wash_dirty', 'rec_pet_bale', 'rec_bsf_bioconvert'
  stationId: StationId;
  mode?: string;                   // e.g. 'rdf' | 'paving' | 'compost' | 'maggot'
  inputs: readonly RecipeIngredient[];
  outputs: readonly RecipeProduct[];
  baseDurationSec: number;         // Durasi 1 siklus pada Lv.1
  /** Kredit lingkungan / energi sampingan (mis. Insinerator B3 & Biodigester). */
  environmentScoreDelta?: number;
  subsidyRpPerBatch?: number;      // e.g. Retribusi Pemda untuk netralisasi Popok/Medis
  energyKwhPerBatch?: number;      // Hook siap pakai untuk Power Grid Tier 3–4
  eduProcessSummaryId: string;
  eduProcessSummaryEn: string;
}
```

### 2.3 Machine Entity & Physical Buffer Ports (`InboundBuffer` / `OutboundBuffer`)

```ts
export type MachineRunStatus =
  | 'LOCKED'
  | 'IDLE'             // Menunggu bahan mencapai batchInputKg
  | 'PROCESSING'       // Sedang memproses 1 batch
  | 'OUTPUT_BLOCKED'   // Outbound Pad penuh; menunggu diambil Pemain/Pekerja!
  | 'NO_POWER';        // Hook Tier 3–4

export interface BufferSlotStack {
  materialId: string;
  kg: number;
}

export interface PortBuffer {
  /** Identitas unik port untuk referensi LogisticsRoute (e.g. 'plastic_washer:in', 'plastic_washer:out'). */
  portId: string;
  ownerType: 'machine' | 'staging_pile' | 'offtaker' | 'landfill_zone';
  ownerId: string;
  direction: 'in' | 'out' | 'both';
  /** Posisi dunia (x, z) tempat Pemain/Pekerja berdiri saat setor/ambil. */
  anchorX: number;
  anchorZ: number;
  maxKg: number;
  usedKg: number;
  /** Filter opsional (kosong = terima semua material valid milik mesin). */
  allowedMaterialIds?: readonly string[];
  /** Material yang tersimpan saat ini di hopper/palet. */
  stacks: Record<string, number>;  // materialId -> kg
  /** Dirty flag untuk memicu rebuild InstancedMesh visual tumpukan bal/karung di pad. */
  visualDirty: boolean;
}

export interface MachineInstance {
  stationId: StationId;
  level: number;                   // 0 = locked, 1..5 = active
  activeMode?: string;
  status: MachineRunStatus;
  activeRecipeId: string | null;
  progressSec: number;
  totalSec: number;
  inbound: PortBuffer;
  outbound: PortBuffer;
  totalProcessedKg: number;
  /** Fallback opsional Phase 1: jika true, output langsung terjual ke rupiah tanpa menumpuk. */
  autoSellOutput: boolean;
}
```

### 2.4 Staging Pile Entity (Tumpukan Antara / Gudang Terbuka)

Pemain dan pekerja juga dapat menggunakan **Staging Pile** (palet penyangga antar-klaster) jika output mesin penuh atau ingin menyortir karung sebelum diangkut ke Pengepul:

```ts
export interface StagingPileInstance {
  pileId: string;                  // e.g. 'staging_plastic_bales', 'staging_yard_central'
  labelId: string;
  labelEn: string;
  buffer: PortBuffer;              // direction: 'both', bisa jadi Source maupun Destination route!
}
```

### 2.5 SoA Worker Pool (`WorkerEcsStore`) — Zero-GC untuk 1–200+ Pekerja

```ts
export const enum WorkerStateCode {
  IDLE = 0,
  MOVE_TO_SOURCE = 1,
  LOADING = 2,
  MOVE_TO_DEST = 3,
  UNLOADING = 4,
  RESTING = 5,
}

export const enum WorkerVehicleTier {
  FOOT = 0,          // Kapasitas 15 kg, speed 4.5 m/s
  HANDCART = 1,      // Gerobak Dorong: kapasitas 60 kg, speed 5.5 m/s
  PALLET_JACK = 2,   // Troli Karung / Hand-Pallet: kapasitas 150 kg, speed 6.0 m/s
  MOTOR_CART = 3,    // Becak Motor Sampah: kapasitas 350 kg, speed 9.5 m/s
}

/**
 * Struct-of-Arrays (SoA) storage untuk Worker Pool.
 * 256 pekerja hanya memakan ~18 KB RAM & 0 alokasi objek per tick!
 */
export interface WorkerSoAStore {
  capacity: number;
  count: number;
  alive: Uint8Array;
  state: Uint8Array;               // WorkerStateCode
  vehicleTier: Uint8Array;         // WorkerVehicleTier
  x: Float32Array;
  z: Float32Array;
  facingYaw: Float32Array;
  speed: Float32Array;
  stamina: Float32Array;
  actionTimerSec: Float32Array;    // Timer LOADING / UNLOADING / RESTING
  carryMaterialIdx: Int16Array;    // -1 jika kosong, else index ke MATERIAL_LIST
  carryKg: Float32Array;
  carryMaxKg: Float32Array;
  assignedRouteIdx: Int16Array;    // -1 jika unassigned / floating pool
  waypointCursor: Uint16Array;     // Index node saat ini pada jalur precomputed NavGraph
  waypointCount: Uint16Array;
  targetX: Float32Array;
  targetZ: Float32Array;
  /** Bitmask dirty untuk RenderSyncBridge (hanya update InstancedMesh pekerja yang bergerak). */
  dirtyMask: Uint8Array;
}
```

---

## 3. Urutan Eksekusi ECS Systems (`stepFacilityEcs`)

Setiap *fixed timestep* (`dtSec`, di-clamp maks `0.05s` untuk stabilitas), `src/sim/engine.ts` memanggil `stepFacilityEcs(world, dtSec, config)` dengan urutan sistem yang deterministik dan bebas *race condition*:

```
┌─────────────────────────────────────────────────────────────────────────┐
│                    FIXED-TICK SIMULATION PIPELINE                       │
├─────────────────────────────────────────────────────────────────────────┤
│ 1. MachineIntakeSystem                                                  │
│    • Memproses antrean aksi pemain (DEPOSIT_PORT / PICKUP_PORT).        │
│    • Validasi tag/resep & kapasitas maxKg.                              │
│                                                                         │
│ 2. MachineProcessSystem                                                 │
│    • Untuk tiap mesin aktif (level >= 1):                               │
│      - Jika IDLE: cek apakah inbound.stacks memenuhi batchInputKg.      │
│        Jika ya → kurangi inbound, mulai PROCESSING.                     │
│      - Jika PROCESSING: progressSec += dtSec * speedMultiplier.         │
│        Jika selesai → cek outbound freeKg >= totalOutputKg.             │
│        • Cukup: tulis semua outputs[] (primary + byproducts) ke         │
│          outbound.stacks, set visualDirty = true, emit event.           │
│        • Penuh: transisi ke OUTPUT_BLOCKED (tidak membuang barang!).    │
│      - Jika OUTPUT_BLOCKED: cek ulang freeKg; jika sudah diambil        │
│        pemain/pekerja → flush output tertahan & kembali ke IDLE.        │
│                                                                         │
│ 3. LogisticsDispatchSystem (Throttle: jalankan tiap 0.25 dtk / dirty)   │
│    • Untuk tiap pekerja dengan state === IDLE:                          │
│      - Evaluasi assignedRouteIdx (atau cari rute prioritas tertinggi    │
│        jika pekerja berada di Flexible Pool).                           │
│      - Rute valid HANYA JIKA:                                           │
│        sourcePort.availableKg(filter) > 0  AND  destPort.freeKg > 0.    │
│      - Jika valid → set path dari static NavGraph, state = MOVE_TO_SRC. │
│                                                                         │
│ 4. WorkerLocomotionSystem (Hot-Loop SoA TypedArrays)                    │
│    • Gerakkan x[i], z[i] menuju waypoint berikutnya di NavGraph.        │
│    • Update facingYaw[i] & kurangi stamina[i] ringan.                   │
│    • Tiba di Source → transisi ke LOADING (actionTimerSec = 1.2s).      │
│    • Tiba di Dest   → transisi ke UNLOADING (actionTimerSec = 1.0s).    │
│                                                                         │
│ 5. WorkerTransferSystem                                                 │
│    • Saat LOADING selesai: pindahkan min(carryMaxKg, sourceKg, destCap) │
│      secara atomik dari Source (Landfill/OutputPort/Pile) ke worker.    │
│    • Saat UNLOADING selesai:                                            │
│      - Jika Dest = Machine Input / Pile → tambah ke destPort.stacks.    │
│      - Jika Dest = Offtaker / Pengepul  → hitung harga × DailySurge,    │
│        tambahkan ke state.rupiah, emit WORKER_SOLD event.               │
│    • Jika stamina < 15% → arahkan pekerja istirahat sebentar di Warung. │
│                                                                         │
│ 6. EnvironmentHazardSystem (Throttle: tiap 1.0 dtk)                     │
│    • Hitung total kg material `hazardousIfStored` (Grup E) yang belum   │
│      dinetralisasi. Terapkan decay halus pada `environmentScore` jika   │
│      melewati ambang batas.                                             │
│                                                                         │
│ 7. RenderSyncBridge (Di `src/scene/`, BUKAN di `src/sim/`)              │
│    • Baca `PortBuffer.visualDirty` → update `InstancedMesh` bal/karung  │
│      di atas palet oranye/hijau tiap mesin.                             │
│    • Baca `WorkerSoAStore` → update matriks `InstancedMesh` pekerja +   │
│      gerobak + muatan di atas gerobak (1 draw call per tipe muatan!).   │
└─────────────────────────────────────────────────────────────────────────┘
```

---

## 4. Strategi Optimasi Performa & Budget Memori

Agar seluruh sistem baru tetap berjalan mulus **60 FPS** di desktop & mobile browser bersama `550.000` objek gunung sampah:

| Sumber Beban | Solusi Optimasi | Estimasi Budget |
| :--- | :--- | :--- |
| **Visual Output Pad (Bal/Karung/Drum di 16 Mesin)** | Gunakan **1 `THREE.InstancedMesh` per `MaterialFormFactor`** (9 bentuk: `bale`, `sack`, `bag_25kg`, `drum`, `cylinder`, `ingot`, `crate`, `pallet`, `loose`) dengan warna instance (`setColorAt`). Hanya di-update saat `port.visualDirty === true`. | **+9 draw calls** (maks), **0 CPU** saat idle |
| **Visual Pekerja & Gerobak (1–200 Pekerja)** | Sesuai *Rigid Multi-Part `.glb` Contract* pada desain spec: 1 `InstancedMesh` tubuh pekerja + 1 `InstancedMesh` gerobak/becak + 1 `InstancedMesh` muatan. Animasi berjalan menggunakan sinusoid *bobbing* di matriks instance (tanpa `SkinnedMesh`). | **+3–5 draw calls**, **~0.15 ms/frame** untuk 200 pekerja |
| **Pathfinding Pekerja di Peta 1,6 km × 1,1 km** | **JANGAN jalankan A* grid setiap frame!** Bangun **Static Road NavGraph** (~45 node waypoint dari `ROAD_POLYLINES` + anchor mesin) saat startup dan precompute matriks *All-Pairs Shortest Path* (`Floyd-Warshall` 45×45 = 2.025 sel, `< 0.5 ms` sekali saat boot!). Pencarian rute runtime = **O(1) array lookup**. | **< 16 KB RAM**, **O(1) runtime lookup** |
| **Memori `WorkerSoAStore` + `FacilityEcsWorld`** | 256 pekerja SoA (~18 KB) + 22 mesin & 10 staging pile (~25 KB JSON). Total overhead < 100 KB dibandingkan ~29 MB `PhysicalPileStore`. | **< 0.1 MB RAM** |
| **Offline Progress & Server Validation (Phase 2)** | Karena seluruh resep dan rute bersifat deterministik berbasis massa/detik, `offline.ts` dan Cloudflare Worker cukup menghitung *steady-state throughput* per rute (`min(machineRate, workerHaulRate)`) tanpa mensimulasikan frame satu per satu. | **< 2 ms** untuk 8 jam offline catch-up |

---

## 5. Penempatan Modul dalam Struktur Folder `src/`

Coding agent cukup menambahkan modul baru secara rapi tanpa mengotori file lama:

```text
src/sim/
├── config/
│   ├── materialCatalog.ts     # [BARU] Unifikasi 23 raw + 13 intermediate + 31 final materials
│   ├── recipeCatalog.ts       # [BARU] Seluruh resep multi-input & multi-output
│   ├── stationCatalog.ts      # [BARU] Definisi 16 mesin + koordinat compound + kapasitas port
│   ├── wasteCatalog.ts        # [PERTAHANKAN / RE-EXPORT] Kompatibilitas mundur Phase 1
│   └── machines.ts            # [BRIDGED] Mapping legacy 5 MachineId → StationId baru
├── ecs/
│   ├── types.ts               # [BARU] Interface PortBuffer, MachineInstance, LogisticsRoute, WorkerSoA
│   ├── facilityWorld.ts       # [BARU] Factory, serializer, & helper transfer massa atomik
│   ├── machineSystem.ts       # [BARU] MachineIntakeSystem + MachineProcessSystem
│   ├── navGraph.ts            # [BARU] Static Road NavGraph dari ROAD_POLYLINES + Floyd-Warshall
│   ├── logisticsSystem.ts     # [BARU] LogisticsDispatchSystem (anti-deadlock pull/push)
│   └── workerSystem.ts        # [BARU] WorkerLocomotionSystem + WorkerTransferSystem (SoA)
├── engine.ts                  # [UPDATE] Integrasikan stepFacilityEcs() + aksi DEPOSIT_PORT / ASSIGN_ROUTE
└── types.ts                   # [UPDATE] Tambah field opsional facilityWorld & SAVE_VERSION = 2
```
