# 02 — Katalog Peralatan, Kontrak Input–Output Fisik & Denah Fasilitas

Dokumen ini menjelaskan **bagaimana setiap alat/mesin menerima input, memprosesnya, dan menghasilkan output secara fisik** dalam dunia tanpa conveyor belt, dilengkapi 4 denah peralatan visual yang dibuat menggunakan **Nano Banana**.

---

## 1. Denah Master Kawasan (No Conveyor Belt Architecture)

![Denah Master Kawasan Tanpa Conveyor Belt](./diagrams/diagram_01_master_site_layout.jpg)

### Prinsip Tata Letak Tanpa Conveyor Belt
1. **Setiap Stasiun Mandiri (Self-Contained Pad):** Mesin **tidak** tersambung langsung lewat ban berjalan. Setiap stasiun berdiri di atas pondasi beton dengan **2 zona lantai berwarna kontras** yang langsung terbaca oleh pemain dan pekerja:
   - **Zona Hijau (`INPUT HOPPER`):** Titik setor bahan baku (keranjang masukan / *hopper* / bak penampung).
   - **Zona Oranye (`OUTPUT PALLET / PILE`):** Titik keluaran produk jadi atau produk setengah jadi (palet bal, karung jumbo, drum cair, rak peti).
2. **Jalur Angkut Kuning (*Manual Handcart Walkways*):** Seluruh klaster dihubungkan oleh jalan angkut gerobak yang sejajar dengan `ROAD_POLYLINES` pada `src/sim/pileStore.ts`. Di Tier 1–2, pemain mendorong gerobak/becak motor di jalur ini; di Phase 1.5+, **Pekerja yang di-assign** mondar-mandir memindahkan barang dari **Zona Oranye (Output / Pile)** ke **Zona Hijau (Input Mesin berikutnya / Gerbang Pengepul)**.

---

## 2. Kontrak Mekanik Input & Output Mesin (Machine I/O Contract)

Berbeda dengan Phase 1 saat ini (`src/sim/engine.ts` di mana `stepSimulation` langsung menambahkan `payoutRp` ke `state.rupiah` dan `washer` melakukan *auto-teleport* ke `chainToMachineId`), arsitektur baru menggunakan **3-Stage Physical Buffer Model**:

```
[Pemain / Pekerja]
        │  (Deposit fisik via [F] atau Worker UNLOADING)
        ▼
┌──────────────────────────────────────────────────────────┐
│  1. INBOUND PORT (Zona Hijau — Input Hopper)             │
│     • anchorPos: (x, z)  • maxKg: number                 │
│     • acceptedMaterials / acceptedTags filter            │
│     • stacks: Record<MaterialId, { kg, quality }>        │
└───────────────────────────┬──────────────────────────────┘
                            │  Batch siap? (inputKg >= recipe.batchInputKg)
                            ▼
┌──────────────────────────────────────────────────────────┐
│  2. PROCESSING CHAMBER (Ruang Proses Deterministik)      │
│     • status: IDLE | PROCESSING | OUTPUT_BLOCKED | JAMMED│
│     • activeRecipeId, remainingSec, totalSec             │
│     • multi-output support (primary + byproducts[])      │
└───────────────────────────┬──────────────────────────────┘
                            │  Selesai? Cek ruang Outbound >= totalOutputKg
                            ▼
┌──────────────────────────────────────────────────────────┐
│  3. OUTBOUND PORT (Zona Oranye — Output Pallet / Pile)   │
│     • anchorPos: (x, z)  • maxKg: number                 │
│     • stacks: Record<MaterialId, { kg, units, form }>    │
│     • Visual 3D: tumpukan bal/karung/drum di atas palet! │
└───────────────────────────┬──────────────────────────────┘
                            │  (Pickup fisik via [F] atau Worker LOADING)
                            ▼
     [Input Mesin Berikutnya]  ATAU  [Staging Pile]  ATAU  [Gerbang Pengepul]
```

### Aturan Penting I/O Mesin (Untuk Coding Agent)
1. **Validasi Input (`canAcceptInput`):**
   - Mesin mengecek apakah `materialId` cocok dengan minimal 1 `RecipeDef` yang aktif di mesin tersebut (termasuk mode mesin seperti `compost` vs `bsf` atau `rdf` vs `paving`), dan apakah `inbound.usedKg + depositKg <= inbound.maxKg`.
   - **Auto-Select Mode (Opsional):** Jika mesin hanya punya 1 resep cocok untuk material yang disetor, mesin otomatis memilih resep tersebut. Jika multi-cabang (mis. Sachet di `rdf_thermal_press` → RDF atau Paving), pemain memilih mode mesin di panel kontekstual `[F]`.
2. **Batch Threshold (*Pack Kiloan*):**
   - Mesin seperti **Hydraulic Baler Press** membutuhkan minimal **25 kg** botol bersih untuk memproduksi **1 Bal PET (25 kg)**. Jika baru masuk 10 kg, status mesin tetap `IDLE` dengan indikator diegetik `10 / 25 kg` di atas *hopper* — mengajarkan konsep pengemasan kiloan secara visual!
3. **Output Blocking (*Backpressure* Alami):**
   - Jika `outbound.usedKg + totalOutputKg > outbound.maxKg`, mesin tidak membuang barang melainkan masuk status **`OUTPUT_BLOCKED`** (lampu indikator kuning berkedip).
   - Ini menciptakan kebutuhan alami akan **manajemen logistik**: pemain harus mengosongkan output (mengangkut ke mesin berikutnya / Pengepul) atau **meng-assign Pekerja** pada rute `Output Mesin A → Input Mesin B`!
4. **Transisi Halus dari Phase 1 (`autoSellFallback`):**
   - Untuk menjaga *onboarding* awal tetap ramah, `Lapak Loak` tetap menerima jual langsung bahan mentah/olahan. Flag konfigurasi `worldTuning.physicalMachineOutputs` (default `true` pada Mode Realistis) mengontrol apakah output mesin ditaruh di Outbound Pad atau langsung dijual.

---

## 3. Denah & Spesifikasi Detail Per Klaster Peralatan

### 3.1 Klaster Plastik (Plastic Upcycling Plant — Grup C)

![Denah Rantai Nilai Plastik](./diagrams/diagram_02_plastic_value_chain.jpg)

| Station ID | Nama Mesin (ID / EN) | Tier | Input Diterima | Batch Min | Durasi (Lv.1) | Output Dihasilkan (Zona Oranye) | Kapasitas In / Out (Lv.1) |
| :--- | :--- | :-: | :--- | :-: | :-: | :--- | :-: |
| `plastic_washer` | **Mesin Cuci & Lepas Label Plastik** / Label Stripper & Hot Washer | 2 | `plastic_pet_dirty`, `plastic_pet_clear`, `plastic_hdpe`, `plastic_sachet` | 5 kg | 5 dtk | `mat_pet_washed` (85%/96%), `mat_hdpe_washed` (90%), `mat_sachet_clean` (80%) | 60 kg / 60 kg |
| `hydraulic_baler` | **Mesin Press Bal Kiloan** / Hydraulic Baler Press | 2 | `mat_pet_washed`, `plastic_pet_clear`, `mat_hdpe_washed`, `paper_cardboard`, `metal_aluminum` | **25 kg** *(1 Bal)* | 6 dtk | `mat_pet_bale`, `mat_hdpe_bale`, `mat_cardboard_bale`, `mat_alu_bale` (100%) | 100 kg / 150 kg *(6 bal)* |
| `plastic_shredder` | **Mesin Cacah & Cuci Gesek** / Rotary Shredder & Friction Washer | 2 | `mat_pet_washed`, `mat_pet_bale`, `mat_hdpe_washed`, `mat_hdpe_bale` | 10 kg | 7 dtk | `mat_pet_flakes` (94%), `mat_hdpe_flakes` (93%) dalam Jumbo Sack | 100 kg / 100 kg |
| `plastic_extruder` | **Mesin Ekstrusi & Peletisasi** / Extruder & Pelletizer | 2.5 | `mat_pet_flakes`, `mat_hdpe_flakes` | 20 kg | 9 dtk | `prod_pet_pellets` (95%), `prod_hdpe_pellets` (95%) dalam Karung 25 kg | 120 kg / 150 kg |
| `rdf_thermal_press` | **Press Termal RDF & Paving** / Thermal RDF & Paving Press | 2 | `mat_sachet_clean`, `paper_dirty`, `textile_scrap` | 10 kg | 6 dtk | Mode RDF: `prod_rdf_briquette`, `prod_paper_rdf`, `prod_textile_rdf`<br>Mode Paving: `prod_plastic_paving` | 80 kg / 100 kg |
| `styrofoam_densifier` | **Pelebur & Densifier Styrofoam** / EPS Thermal Densifier | 2.5 | `plastic_styrofoam` | 5 kg | 7 dtk | `prod_ps_ingot` (92%) | 40 kg / 60 kg |

---

### 3.2 Klaster Organik & Biofuel (Organic & Biofuel Hub — Grup A)

![Denah Organik dan Biofuel](./diagrams/diagram_03_organic_biofuel_chain.jpg)

| Station ID | Nama Mesin (ID / EN) | Tier | Input Diterima | Batch Min | Durasi (Lv.1) | Output Dihasilkan (Zona Oranye) | Kapasitas In / Out (Lv.1) |
| :--- | :--- | :-: | :--- | :-: | :-: | :--- | :-: |
| `organic_shredder` | **Pencacah Organik & Slurry Mixer** / Organic Shredder | 2 | `organic_veg`, `organic_leaves` | 10 kg | 4 dtk | `mat_organic_chopped` (98% — siap masuk Komposter / BSF / Biodigester) | 100 kg / 100 kg |
| `rotary_composter` | **Drum Komposter Aerobik & Ayakan** / Rotary Composter | 2 | `organic_veg`, `mat_organic_chopped`, `organic_leaves`, `paper_cardboard`, `paper_dirty` | 20 kg | 8 dtk | `prod_basic_compost` (35%) + `prod_poc_liquid` (15%), atau `prod_carbon_compost` (45%), `prod_brown_compost` (55%) | 150 kg / 120 kg |
| `bsf_biopond` | **Rak Biopond Maggot BSF** / BSF Maggot Farm | 2 | `organic_veg`, `mat_organic_chopped` | 20 kg | 10 dtk | `mat_fresh_larvae` (28%) + `prod_kasgot` (25%) | 150 kg / 120 kg |
| `bsf_processor` | **Oven Pengering & Screw Press BSF** / BSF Dryer & Oil Press | 2.5 | `mat_fresh_larvae` | 10 kg | 7 dtk | `prod_dried_maggot` (43%) + `mat_bsf_oil` (15%) | 80 kg / 80 kg |
| `anaerobic_biodigester` | **Biodigester Anaerobik & Scrubber H₂S** / Biogas Plant | 2.5 | `mat_organic_chopped`, `organic_veg` | 30 kg | 12 dtk | `prod_biocng` (18% eq., Tabung Gas) + `prod_digestate` (40%, Drum Pupuk) | 200 kg / 180 kg |
| `biofuel_reactor` | **Reaktor Transesterifikasi Biodiesel** / Biodiesel Reactor | 3 | `mat_bsf_oil` | 10 kg | 10 dtk | `prod_biodiesel` (90%, Drum B100) + `prod_glycerol` (10%) | 80 kg / 100 kg |
| `biomass_briquette_press` | **Mesin Briket & Wood Pellet** / Biomass Briquette Press | 2 | `organic_leaves`, `mat_organic_chopped`, `mat_sawdust` | 15 kg | 6 dtk | `prod_biomass_briquette` (65%), `prod_wood_pellets` (88%) | 100 kg / 120 kg |

---

### 3.3 Klaster Kertas/Tekstil, Logam/Kaca, & Hazmat B3/E-Waste (Grup B, D, E)

![Denah Kertas Logam Kaca dan B3](./diagrams/diagram_04_paper_metal_glass_hazmat.jpg)

| Station ID | Nama Mesin (ID / EN) | Tier | Input Diterima | Batch Min | Durasi (Lv.1) | Output Dihasilkan (Zona Oranye) | Kapasitas In / Out (Lv.1) |
| :--- | :--- | :-: | :--- | :-: | :-: | :--- | :-: |
| `textile_washer` | **Mesin Cuci Tekstil Industri** / Industrial Textile Washer | 2 | `textile_clothes` | 10 kg | 5 dtk | `mat_clean_clothes` (95%) | 80 kg / 80 kg |
| `paper_pulper` | **Hydro-Pulper Kertas** / Paper Hydro-Pulper | 2.5 | `paper_cardboard`, `mat_cardboard_bale` | 20 kg | 7 dtk | `prod_paper_pulp` (85%) | 120 kg / 120 kg |
| `thrift_repair` | **Lapak Thrift & Meja Servis** / Thrift & Repair Bench | 2 | `mat_clean_clothes`, `textile_clothes`, `textile_scrap`, `organic_wood`, `plastic_hdpe`, `plastic_tire`, `hazmat_ewaste` | 5 kg | 7 dtk | `prod_thrift_fashion`, `prod_woven_mat`, `prod_repaired_furniture`, `prod_patched_bucket`, `prod_tire_planter`, `prod_refurbished_elec` | 60 kg / 80 kg |
| `heavy_crusher` | **Heavy Jaw Crusher** / Penghancur Berat | 2 | `organic_bone`, `organic_wood`, `plastic_tire`, `metal_iron`, `glass_shards` | 15 kg | 6 dtk | `prod_bone_meal`, `mat_sawdust`, `prod_rubber_crumb` (+`mat_steel_wire`), `mat_iron_shred`, `prod_glass_cullet` | 150 kg / 150 kg |
| `induction_smelter` | **Tungku Smelter Induksi** / Electric Induction Smelter | 2.5 | `mat_alu_bale`, `metal_aluminum`, `mat_iron_shred`, `mat_neutral_tin`, `mat_steel_wire` | 25 kg | 10 dtk | `prod_alu_ingot` (92%), `prod_steel_ingot` (90%), `prod_tin_ingot` (92%) | 150 kg / 150 kg |
| `glass_sterilizer` | **Mesin Sterilisasi Botol Kaca** / Glass Bottle Sterilizer | 2 | `glass_bottle` | 10 kg | 5 dtk | `prod_refill_bottle` (95%) | 80 kg / 80 kg |
| `hazmat_neutralizer` | **Ruang Netralisasi B3** / Hazmat Neutralizer Chamber | 2.5 | `metal_aerosol`, `hazmat_battery`, `hazmat_neon` | 5 kg | 8 dtk | `mat_neutral_tin` (80%), `mat_black_mass` (70%), `prod_rare_phosphor` (15%) + `prod_glass_cullet` (75%) | 50 kg / 60 kg |
| `ewaste_extractor` | **Lab Bongkar E-Waste & Ekstraksi** / E-Waste Recovery Lab | 3 | `hazmat_ewaste`, `mat_black_mass` | 5 kg | 12 dtk | `prod_gold_copper_conc` (20%) + `mat_hdpe_flakes` (45%), atau `prod_lithium_zinc` (78%) | 40 kg / 50 kg |
| `rotary_incinerator` | **Insinerator Rotary + Scrubber** / High-Heat Incinerator | 3 | `hazmat_medical` | 10 kg | 10 dtk | `prod_inert_ash` (15%) + Kredit Energi & Retribusi Pemda + `+3 Environment Score` | 80 kg / 60 kg |

---

## 4. Pemetaan Koordinat Spasial ke Peta 1:1 (`WORLD_ZONES`)

Koridor Industri Barat–Selatan pada `src/sim/types.ts` saat ini membentang dari `(-494, 96)` hingga `(-414, 304)` di sisi Barat jalan servis `West-South Industrial Corridor`. Untuk menampung 5 klaster baru tanpa bertabrakan dengan jalan angkut (`ROAD_POLYLINES`), setiap klaster ditempatkan sebagai **Compound Sub-Grid** di sepanjang koridor tersebut:

| Klaster | Pusat Compound `(x, z)` | Radius Compound | Mesin di Dalamnya |
| :--- | :---: | :---: | :--- |
| **Pengepul / Offtaker Gate** *(Lapak Loak + Jembatan Timbang)* | `(-502, 54)` | `10 m` | `lapak_loak` (eksis) + `offtaker_gate` (pembeli bal/flakes/pelet/biofuel/ingot) |
| **Klaster 1: Organik & Biofuel Hub** | `(-494, 96)` | `18 m` | `organic_shredder`, `rotary_composter`, `bsf_biopond`, `bsf_processor`, `anaerobic_biodigester`, `biofuel_reactor`, `biomass_briquette_press` |
| **Klaster 2: Plastik Upcycling Plant** | `(-484, 144)` | `18 m` | `plastic_washer`, `hydraulic_baler`, `plastic_shredder`, `plastic_extruder`, `rdf_thermal_press`, `styrofoam_densifier` |
| **Klaster 3: Kertas & Tekstil Workshop** | `(-474, 192)` | `14 m` | `textile_washer`, `paper_pulper`, `thrift_repair` |
| **Klaster 4: Logam & Kaca Smelter** | `(-460, 236)` | `14 m` | `heavy_crusher`, `induction_smelter`, `glass_sterilizer` |
| **Klaster 5: Hazmat B3 & E-Waste Lab** | `(-440, 282)` | `16 m` | `hazmat_neutralizer`, `ewaste_extractor`, `rotary_incinerator` |
| **Pos Pekerja & Staging Yard Pusat** | `(-414, 314)` | `12 m` | `pos_worker_hub` (menggantikan `pos_bot_preview`) + `staging_yard_central` |

> **Aturan Offset Port:** Untuk setiap mesin berposisi `(mx, mz)` dengan orientasi `facingYaw` menghadap ke jalan servis (Timur/Utara), **Inbound Port (Hijau)** berada di offset lokal `(-2.2, 0, +2.8)` dan **Outbound Port (Oranye)** di `(+2.2, 0, +2.8)` sehingga baik pemain maupun pekerja dapat berhenti di sisi depan mesin tanpa menembus mesh mesin.
