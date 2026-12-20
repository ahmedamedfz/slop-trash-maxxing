# 04 — Desain Sistem Logistik Pekerja Tanpa Conveyor Belt (Phase 1.5 / Tier 2.5+)

Game ini secara sadar **menolak mekanik conveyor belt ala Factorio**. Di Indonesia (TPS3R, Bank Sampah, dan pelapak Bantar Gebang), perpindahan sampah antar-tahap dilakukan oleh **tenaga manusia menggunakan gerobak dorong, troli karung, hand-pallet, dan becak motor**.

Dokumen ini merinci mekanik **Assign Pekerja** agar coding agent dapat membangunnya secara bersih, bebas deadlock, dan memuaskan secara visual.

---

## 1. Filosofi Desain: Mengapa Tanpa Conveyor Belt Lebih Baik?

1. **Realistis & Edukatif:** Pemain melihat langsung mengapa *baling* (memadatkan botol lepas jadi bal 25 kg) sangat penting — pekerja dengan gerobak dorong yang membawa botol lepas hanya muat sedikit per perjalanan, tetapi setelah dipress jadi Bal 25 kg, 1 perjalanan mengangkut berkali-kali lipat nilai Rupiah!
2. **Keputusan Manajemen Nyata:** Pemain tidak sibuk memecahkan teka-teki *belt spaghetti*, melainkan mengatur **alokasi tenaga kerja**, **upgrade kendaraan pekerja**, dan **penempatan staging pile** agar mesin tidak macet (`OUTPUT_BLOCKED`) dan mesin hilir tidak kelaparan bahan (`IDLE`).
3. **Sangat Ringan di Browser Mobile:** Tidak ada ribuan item individu yang harus di-update posisinya sepanjang spline belt; cukup 10–100 pekerja instanced yang bergerak di jalan angkut utama.

---

## 2. Model Penugasan Rute (`LogisticsRoute`)

Setiap pekerja dapat di-assign ke **1 Rute Tetap (`Dedicated Route`)** ATAU dimasukkan ke **Flexible Pool** (otomatis membantu rute mana pun yang sedang antre/macet).

```ts
export type PortRef =
  | { kind: 'landfill_zone'; zoneIdx: number; targetItemIds: readonly string[] }
  | { kind: 'machine_out'; stationId: StationId }
  | { kind: 'machine_in'; stationId: StationId }
  | { kind: 'staging_pile'; pileId: string }
  | { kind: 'offtaker'; buyerId: 'lapak_loak' | 'pengepul_besar' | 'pabrik_offtaker' | 'pemda_b3' };

export interface LogisticsRoute {
  routeId: string;
  label: string;                       // e.g. "Bal PET -> Shredder" atau "Pelet rPET -> Pengepul"
  source: PortRef;
  destination: PortRef;
  /** Kosong = angkut semua material yang valid bagi destination; diisi = filter spesifik (mis. hanya 'mat_bsf_oil'). */
  materialFilter: readonly string[];
  /** Prioritas 1 (tertinggi) .. 5 (terendah) untuk Flexible Pool & pemecah seri. */
  priority: 1 | 2 | 3 | 4 | 5;
  /** Batas minimal kg di source sebelum pekerja berangkat (mencegah jalan bolak-balik bawa 0.5 kg!). */
  minDispatchKg: number;
  enabled: boolean;
}
```

### Contoh Rute Nyata yang Dibuat Pemain (Kasus Plastik PET & Organik Biofuel)

| Nama Rute | Source (`Ambil Dari`) | Destination (`Antar Ke`) | Filter Material | Efek Gameplay |
| :--- | :--- | :--- | :--- | :--- |
| **Rute 1: Pungut PET** | `landfill_zone (Zona 1)` | `machine_in (plastic_washer)` | `plastic_pet_dirty`, `plastic_pet_clear` | Pekerja memungut botol dari kaki gunung ke Mesin Cuci. |
| **Rute 2: Cuci → Bal** | `machine_out (plastic_washer)` | `machine_in (hydraulic_baler)` | `mat_pet_washed` | Mengosongkan bak cuci ke Press Bal Kiloan. |
| **Rute 3A: Jual Bal** | `machine_out (hydraulic_baler)` | `offtaker (pengepul_besar)` | `mat_pet_bale` | *Cashflow* cepat jual bal 25 kg ke Pengepul! |
| **Rute 3B: Bal → Cacah** | `machine_out (hydraulic_baler)` | `machine_in (plastic_shredder)` | `mat_pet_bale` | Alternatif *refining* untuk margin lebih tinggi. |
| **Rute 4: Cacah → Pelet** | `machine_out (plastic_shredder)` | `machine_in (plastic_extruder)` | `mat_pet_flakes` | Membawa Jumbo Sack *rPET Flakes* ke Extruder. |
| **Rute 5: Jual Pelet** | `machine_out (plastic_extruder)` | `offtaker (pabrik_offtaker)` | `prod_pet_pellets` | Menjual Bijih Plastik rPET ke Pabrik (margin puncak!). |
| **Rute 6: Minyak BSF → Biodiesel** | `machine_out (bsf_processor)` | `machine_in (biofuel_reactor)` | `mat_bsf_oil` | Mengambil *byproduct* Minyak BSF untuk dijadikan Biodiesel B100. |
| **Rute 7: Jual Maggot & Kasgot** | `machine_out (bsf_processor)` | `offtaker (pengepul_besar)` | `prod_dried_maggot`, `prod_kasgot` | Memastikan *output pad* BSF tidak pernah macet oleh produk sampingan. |

---

## 3. Finite State Machine (FSM) Pekerja & Anti-Deadlock

```
                   ┌──────────────────────────────────────────┐
                   ▼                                          │
              ┌─────────┐  Rute valid (src > min && dst free) │
              │  IDLE   ├─────────────────────────────────┐   │
              └────┬────┘                                 │   │
                   │ stamina < 15%                        ▼   │
                   ▼                              ┌────────────────┐
             ┌───────────┐                        │ MOVE_TO_SOURCE │
             │  RESTING  │ (ke Warung Kopi, 4s)   └───────┬────────┘
             └─────┬─────┘                                │ tiba di anchor source
                   │ stamina = 100%                       ▼
                   │                                ┌───────────┐
                   │                                │  LOADING  │ (1.2s + reservasi massa)
                   │                                └─────┬─────┘
                   │                                      │ muatan masuk gerobak
                   │                                      ▼
                   │                              ┌──────────────┐
                   │                              │ MOVE_TO_DEST │
                   │                              └───────┬──────┘
                   │                                      │ tiba di anchor dest
                   │                                      ▼
                   │                                ┌───────────┐
                   └────────────────────────────────┤ UNLOADING │ (1.0s → setor/jual)
                                                    └───────────┘
```

### 4 Aturan Anti-Deadlock (Wajib Diimplementasikan Coding Agent)
1. **Atomic Reservation (`reservedOutKg` & `reservedInKg`):**
   - Jika 3 pekerja sekaligus melihat `10 kg` di *Output Pad* dan semuanya berjalan ke sana, 2 pekerja akan pulang dengan tangan kosong (*thundering herd*).
   - **Solusi:** Tambahkan field `reservedOutKg` dan `reservedInKg` di `PortBuffer` (memori runtime, tidak perlu disave). Saat `LogisticsDispatchSystem` menugaskan pekerja membawa `Q kg`, sistem langsung memesan `source.reservedOutKg += Q` dan `dest.reservedInKg += Q`, lalu melepaskannya saat `LOADING` / `UNLOADING` selesai (atau saat rute dibatalkan).
2. **Penanganan Multi-Output (`byproducts[]`):**
   - Mesin seperti `bsf_processor` menghasilkan 2 output berbeda (`prod_dried_maggot` + `mat_bsf_oil`). Jika pemain hanya membuat rute untuk `prod_dried_maggot`, `mat_bsf_oil` lama-lama akan memenuhi Outbound Pad dan memicu `OUTPUT_BLOCKED`.
   - **Solusi UI & Sim:** Tampilkan peringatan spesifik di HUD mesin: *"Output Penuh: Minyak BSF belum ada rute angkut!"* dan sediakan tombol cepat 1-klik **"Auto-Buat Rute Jual ke Pengepul"** di panel Pos Pekerja.
3. **Destinasi Penuh di Tengah Jalan (*Mid-Transit Reroute*):**
   - Jika pemain mengisi penuh `dest` secara manual saat pekerja sedang membawa barang ke sana, saat pekerja tiba di `UNLOADING`:
     1. Setor sebanyak `dest.freeKg` yang tersisa.
     2. Jika masih ada sisa di gerobak, pekerja otomatis menunggu singkat (maks `5 dtk`) atau mengalihkan sisa muatan ke `staging_yard_central` terdekat agar pekerja tidak pernah *stuck* permanen!
4. **Landfill Source Integration (`PhysicalPileStore`):**
   - Saat rute memiliki `source.kind === 'landfill_zone'`, pekerja berjalan ke tepi aktif zona (`ZONA 1` front toe atau zona terbuka), memanggil `pileStore.queryNearbyIndices()` untuk mencari `targetItemIds`, memanggil `pileStore.removeItem(idx)` (sehingga gunung benar-benar berkurang fisik & memicu longsoran kecil Verlet!), dan menaikkan `state.totalClearedKg` persis seperti aksi pemain.

---

## 4. Navigasi Pekerja: Static Road NavGraph (Zero A* Per Frame)

Alih-alih membangun *NavMesh* 3D berat atau *grid A** di peta `1.600 m × 1.100 m`, coding agent memanfaatkan langsung `ROAD_POLYLINES` yang sudah ada di `src/sim/pileStore.ts`:

1. **Node Graph (~45 node total):**
   - Semua titik sudut dan persimpangan pada `ROAD_POLYLINES` (Jalan Gerbang Barat, Jalur ZONA 1, Jalan Tengah, Koridor Industri Barat–Selatan).
   - 1 *connector node* untuk setiap gerbang Compound Klaster, Pengepul Gate, Warung Kopi, dan Staging Yard.
2. **Precomputation saat Startup (`buildStaticNavGraph`):**
   - Hitung bobot *edge* = jarak Euclidean antar-node terhubung.
   - Jalankan **Floyd-Warshall** sekali saat inisialisasi (`nextHop: Int16Array(N * N)`).
   - Memori untuk `N = 64` node: `64 × 64 × 2 byte = 8 KB`!
3. **Runtime Path Query (`getWaypointPath(fromNode, toNode)`):**
   - Rekonstruksi jalur hanya membaca `nextHop[cur * N + dest]` dalam 2–8 langkah — **O(pathLength)** tanpa heap allocation (tulis ke *scratch buffer* atau baca langsung per langkah dari `nextHop`!).
4. **Lane Offset Ringan:**
   - Tambahkan *lateral offset* `±1.2 m` berdasarkan arah perjalanan (*right-hand traffic*) agar pekerja yang berpapasan di jalan servis tidak saling tumpang tindih secara visual.

---

## 5. UX Penugasan Pekerja (Diegetic & Cepat di Desktop + Mobile)

Di **Pos Pekerja (`pos_worker_hub`)** atau lewat tombol cepat HUD setelah Tier 2.5 terbuka:
1. **Tab 1 — Rekrut & Upgrade Kendaraan:**
   - Rekrut Pekerja baru (biaya bertingkat dalam Rupiah + upah operasional ringan opsional atau *one-time hire* sesuai desain Phase 1.5).
   - Upgrade armada pekerja: `Jalan Kaki (15 kg)` → `Gerobak Dorong (60 kg)` → `Troli Karung / Hand-Pallet (150 kg)` → `Becak Motor (350 kg)`.
2. **Tab 2 — Papan Rute Logistik (3-Klik):**
   - Klik **`+ Rute Baru`** → Pilih **Ambil Dari** *(dropdown/chip: Gunung Zona 1 / Output Mesin / Staging Pile)* → Pilih **Antar Ke** *(Input Mesin / Staging Pile / Pengepul)* → Pilih **Jumlah Pekerja** (`- [ 2 ] +`).
   - Tersedia **Preset Rute Edukatif** (mis. *"Preset Rantai PET Lengkap"*, *"Preset Biofuel Organik"*) yang otomatis mengisi daftar rute untuk mesin-mesin yang sudah di-unlock pemain.
3. **Visualisasi Jalur di Dunia 3D:**
   - Saat panel Rute dibuka, render garis panah melengkung tipis (warna sesuai Grup A–E) dari `source.anchor` ke `dest.anchor` di atas tanah sehingga pemain langsung paham alur pabrik tanpa conveyor belt-nya!
