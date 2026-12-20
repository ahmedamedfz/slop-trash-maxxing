# 06 — Refleksi Progres Part 1 (Menuju Tier 2.5) & Rencana Ekspansi Phase F–K

> **Peran:** Project Manager & Game Researcher (`slop-trash-maxxing`)  
> **Posisi Baseline:** Milestone 1–6 Selesai (`Phase H` + `Phase A–E`, 75/75 unit test lulus, `68–75` draw calls)  
> **Target Dokumen:** Mengaudit celah nyata yang **belum terimplementasikan** pada **Part 1 (Tier 1 → Tier 2 → Tier 2.5)**, lalu merancang **5 Phase Lanjutan Part 1 (`Phase F`, `Phase G`, `Phase I`, `Phase J`, `Phase K`)** yang memadukan **edukasi teknologi pengelolaan limbah mutakhir 2025–2026**, **absurditas *nguli* khas Bantar Gebang (tetap 0 conveyor belt!)**, dan **pemeliharaan Admin Panel (`slop-trash-admin`) + Supabase**.

---

## 1. Refleksi Jujur: Apa yang Sudah Jadi vs. Celah Nyata Part 1 (Tier 2.5)

Secara fondasi *engine*, Milestone 6 (Phase A–E) sudah sangat kuat: 79 material, 60 resep, 22 stasiun, Hybrid SoA-ECS, NavGraph Floyd-Warshall, Worker SoA 200 pekerja `< 0.072 ms/tick`, 3D instanced compounds, dan modal logistik. **Namun jika dimainkan dari awal sampai akhir sebagai Part 1 (Tier 2.5), ada 6 celah besar yang BELUM terimplementasikan:**

| # | Celah Nyata di Codebase Saat Ini | Bukti di Kode | Dampaknya ke Gameplay & Edukasi |
| :-: | :--- | :--- | :--- |
| **1** | **Pemain belum bisa *nguli* fisik di 22 stasiun baru** | `GameScene` & `App.tsx` baru mendeteksi 5 pad legacy (`washer`, `composter`, `crusher`, `thrift`, `press_rdf`). `onPickupPort` langsung menjual via `SELL_AT_OFFTAKER` alih-alih digendong/didorong pemain! | Hilang sensasi absurd memanggul **1 Bal PET 25 kg** sambil sempoyongan ke mesin cacah atau ke timbangan Pengepul. Pemain juga belum bisa unlock/deposit langsung di Zona Hijau 22 stasiun baru. |
| **2** | **13 dari 23 jenis sampah (termasuk seluruh Grup E B3) belum spawn di gunung** | `wasteCatalog.ts` masih menyetel `enabledInPhase1: false` pada 13 item & `bag_hazmat.enabledInPhase1: false`. `PhysicalPileStore` hanya me-spawn 10 item Phase 1. | 40+ resep di `recipeCatalog.ts` (HDPE, Styrofoam, Ban, Daun, Kayu, Kertas Kotor, Perca, Aerosol, Botol Kaca, Baterai, Neon, E-Waste, Medis) tidak bisa diakses dari galian nyata! |
| **3** | **Pekerja `landfill_zone` belum menggali gunung fisik sungguhan** | `src/App.tsx` belum menancapkan `LandfillPileAdapter` milik `PhysicalPileStore` ke `workerCtxRef.current.pileStore`. | Pekerja di rute ZONA 1 memakai *isolated fallback* sehingga gunung `DepletableHeightfield` belum benar-benar tergerus fisik oleh pekerja. |
| **4** | **Belum ada absurditas *nguli*, dinamika pekerja, & ekonomi operasional** | Pekerja saat ini gratis setelah direkrut, tidak pernah *slacking*, tidak butuh APD B3, tidak ada cuaca/becek, tidak ada *manual mini-effort* (*nguli* fisik), & tidak ada negosiasi pengepul. | Terasa terlalu "steril/spreadsheet" — padahal daya tarik utama *Bantar Gebang Trash Tycoon* adalah **satir absurd *nguli* di tengah krisis sampah raksasa**. |
| **5** | **Teknologi daur ulang terhenti di generasi konvensional (mekanis/kompos/biogas)** | Belum ada teknologi mutakhir 2025–2026: **Enzim PETase**, **Pirolisis Katalitik BBM Plastik**, **HTC Biochar & Kredit Karbon**, **Meja Sortir NIR AI**, dan **Bioleaching Urban Mining**. | Belum mencapai puncak edukasi teknologi limbah terkini kelas dunia sebagai *payoff* Tier 2.5. |
| **6** | **Admin Panel (`slop-trash-admin`) & Supabase tertinggal di skema Phase 1** | `loadValueChainCatalogs()` masih fallback lokal; tabel `material_catalog`, `recipe_catalog`, `station_catalog`, & tuning pekerja/event belum ada di Supabase & Admin Panel. | Desainer/Owner belum bisa menyetel harga Rp/kg, durasi proses, *spawn weight* 23 item, atau knob absurd event secara *live* tanpa deploy ulang. |

### 1.1 Audit Struktural Mendalam: 6 Bug "Dual-World & Disconnected Plumbing" pada Implementasi Saat Ini!

Inspeksi kode langsung (`App.tsx`, `ContextualTray.tsx`, `facilities.ts`, `GameScene.ts`) mengungkap **6 celah kritis yang HARUS dibereskan di awal Phase F (`F0`) sebelum menambah fitur baru**:

1. **Dual-World Overlap (5 Mesin Legacy vs. 22 Stasiun ECS Saling Menimpa & Terpisah!):**
   - Secara 3D, `FacilitiesManager` masih merender 5 gedung legacy (`composter`, `washer`, `thrift`, `crusher`, `press_rdf`) **tepat di atas koordinat yang sama** dengan 22 bay `StationCompoundsManager`!
   - Secara UI/Gameplay, **`BUY_STATION_UPGRADE` dan `DEPOSIT_PORT` belum dipanggil di satu tempat pun di `src/ui/` atau `src/App.tsx`** — artinya pemain yang main dari awal **tidak punya cara sama sekali untuk membuka atau menyetor ke 22 stasiun baru** (`level` terkunci di `0` selamanya)!
2. **Double-Step Bug di `App.tsx` + `engine.ts`:**
   - `App.tsx` memanggil `stepSimulation()` (yang ikut menjalankan `stepMachines()` pada `state.facilityWorld`) **DAN** memanggil `stepMachines(liveWorld)` lagi di tick yang sama! Saat stasiun aktif, produksi & Rupiah bisa terhitung ganda dan *desync*.
3. **Desync Beacon 3D 10 Detik (`facilities.ts:1079`):**
   - `stationCompounds.sync(dt, null, state.facilityWorld)` membaca snapshot `state.facilityWorld` yang hanya diperbarui tiap 10 detik saat autosave — bukan `liveFacilityWorld`! Akibatnya status `PROCESSING` / `OUTPUT_BLOCKED` di atap mesin tertinggal 10 detik.
4. **Tier Pacing Bocor (`Pekerja` Terbuka dari Frame 1 & Lebih Murah dari Mesin!):**
   - Tombol HUD `Pekerja` di kanan-bawah langsung bisa diklik sejak detik pertama (Tier 1 bare-hands!) dengan harga rekrut `Rp 12.000` (lebih murah dari `plastic_washer` `Rp 18.000`). Ini merusak eskalasi **Tier 1 (Nguli Tangan Kosong) → Tier 2 (Mesin Value-Add) → Tier 2.5 (Rekrut Pekerja)**.
5. **Disorientasi Peta 1,6 km × 1,1 km (Belum Ada Minimap / Kompas / Objective Tracker):**
   - Dengan 22+ stasiun, 5 zona gunung, Warung P3K, Tempat Singgah, & Pengepul di peta 110 Ha, pemain baru tidak tahu harus jalan ke mana atau stasiun mana yang sedang `OUTPUT_BLOCKED` 200 meter jauhnya.
6. **Belum Ada End-to-End Progression Smoke Test:**
   - Seluruh 75 unit test menguji modul terisolasi; belum ada 1 tes integrasi yang menyimulasikan pemain dari `Rp 0` → tas → APD → bangun stasiun → olah 4 tahap → rekrut pekerja → Tier 2.5 tanpa *soft-lock*.

---

## 2. Peta Ekspansi Part 1 (Phase F → Phase K)

> **Catatan Penomoran:** `Phase H` (Depletable Heightfield) dan `Phase A–E` (Value-Chain Core) sudah `[x] Done` dan **tidak diubah nomornya**. Sisa Part 1 (Tier 2.5 Lengkap) disusun menjadi **5 Phase Berurutan: `Phase F` → `Phase G` → `Phase I` → `Phase J` → `Phase K`**, sedangkan **Part 2 (Phase 2 Online: Cloudflare Workers, Auth, Power Grid Tier 3–4, QRIS & Leaderboard)** masuk ke `Phase L+`.

---

### Phase F — Full 23-Item Awakening, Group E Hazmat & Physical "Nguli" Hauling (`F1`–`F5`)
**Tujuan:** Menutup Celah #1, #2, dan #3 agar seluruh 23 sampah, 22 stasiun, dan kerja *nguli* fisik benar-benar hidup di dunia 3D.

- **`F1` — Aktivasi 23/23 Sampah & Grup E B3 di Gunung Fisik (`src/sim/config/`, `pileStore.ts`, `trashInstances.ts`):**
  - Aktifkan seluruh 13 item sisa (`plastic_hdpe`, `plastic_styrofoam`, `plastic_tire`, `organic_leaves`, `organic_wood`, `paper_dirty`, `textile_scrap`, `metal_aerosol`, `glass_bottle`, `hazmat_battery`, `hazmat_neon`, `hazmat_ewaste`, `hazmat_medical`) dengan *strata depth weighting* realistis (Grup E lebih sering muncul saat menggali lebih dalam atau saat truk datang).
  - Aktifkan `bag_hazmat` (`Kontainer B3`) + tambah APD baru **`respirator_mask`** (Masker Respirator Karbon, Tier 2) dan **`hazmat_suit`** (Baju Hazmat Kuning, Tier 2.5) di Rak APD Tempat Singgah.
  - Aktifkan **`EnvironmentHazardSystem`** live: membiarkan item `Toxic` (`hazardousIfStored`) menumpuk tanpa netralisasi menurunkan `environmentScore`, memicu **Denda Sidak DLH** bila skor `< 50` (satir: *"Lindi rembes ke kali! Kena teguran & denda Rp 25.000!"*).
- **`F2` — Interaksi Langsung 22 Stasiun (`activePort` Proximity) & Sistem Kargo Fisik Pemain (*Nguli Encumbrance*):**
  - Perluas deteksi kedekatan di `GameScene.ts` ke seluruh **45 pad I/O** (22 Zona Hijau Input + 22 Zona Oranye Output + `staging_yard_central` + `offtaker_gate`).
  - Tambah **Player Physical Cargo Slot (`carriedCargo: { materialId, kg } | null`)** terpisah dari tas pungut:
    - Saat pemain tekan `[F]` di **Zona Oranye (Output)**, barang fisik (mis. **1 Bal PET 25 kg**, **1 Karung Flakes 50 kg**, atau **1 Drum Biodiesel 25 kg**) **benar-benar naik ke pundak karakter atau ke bak gerobak** (`playerMesh.ts` menampilkan mesh bal/drum di punggung/gerobak!).
    - **Fisika *Nguli* (Encumbrance):** Memanggul bal 25 kg tanpa gerobak membuat karakter jalan miring-miring lambat (`-45%` speed, stamina *fatigue* naik 2× lipat, suara napas terengah!). Membeli Gerobak Dorong / Becak Motor memulihkan kecepatan dan melipatgandakan kapasitas kargo fisik.
    - Pemain membawa kargo fisik itu lalu tekan `[F]` di **Zona Hijau (Input)** mesin berikutnya untuk menyetor, atau ke **Pengepul / Offtaker Gate** untuk ditimbang & dibayar!
- **`F3` — Live `PhysicalPileStore` ↔ `LandfillPileAdapter` Bridge (`src/App.tsx`, `workerSystem.ts`):**
  - Sambungkan `LandfillPileAdapter` sungguhan ke `PhysicalPileStore` di `src/App.tsx` sehingga setiap pekerja pada rute `landfill_zone` benar-benar mencabut item 3D fisik dari ZONA 1, menggerus `DepletableHeightfield`, memicu partikel debu/longsoran kecil, dan memperbarui `mountainRemainingKg` secara akurat.
- **`F4` — Stasiun Baru Unlockable In-World & Mode Switcher (`ContextualTray.tsx`, `engine.ts`):**
  - Berdiri di pad stasiun mana pun yang masih `LOCKED` menampilkan blueprint panel `[F] Bangun Stasiun (Rp ...)` lengkap dengan daftar input/output & margin edukatifnya.
  - Stasiun aktif menampilkan bar *batch threshold* (`10 / 25 kg — butuh 15 kg lagi untuk 1 Bal`), tombol *Switch Mode* (`RDF` vs `Paving`, dll.), dan tombol upgrade Lv.1–5.
- **`F5` — Unit Test & Verifikasi (`nguliCargo.test.ts`):**
  - Uji beban *encumbrance* (kecepatan & fatigue saat panggul 25 kg vs gerobak), uji aktifnya 23/23 sampah + `EnvironmentHazardSystem`, dan uji galian fisik pekerja pada `PhysicalPileStore` real.

---

### Phase G — Absurd "Nguli" Satire, Worker Micro-Drama & Mandor Mechanics (`G1`–`G4`)
**Tujuan:** Menjaga jiwa komedi & absurditas *nguli* Indonesia yang membuat game ini tak terlupakan — bahkan saat pemain sudah punya 20+ pekerja dan mesin canggih!

- **`G1` — Manual *Nguli* Micro-Effort (Bonus Kecepatan Tanpa Memaksa Grind):**
  - Saat mesin sedang `PROCESSING` (mis. `hydraulic_baler`, `rotary_composter`, `bsf_biopond`), pemain bisa berdiri di sampingnya dan menahan/tap **`[E]` ("Bantu Pompa / Aduk / Goyang Ayakan")** untuk mempercepat siklus **+60%** dengan animasi karakter berkeringat/mengayun tuas + efek suara foley komedi (derit hidrolik, dengung lalat BSF, klakson gerobak).
- **`G2` — Drama Mikro Pekerja & Peluit Mandor (`[V]` Whistle / Tap-to-Nudge):**
  - Pekerja bukan robot tanpa jiwa — mereka punya *quirk* realistis-satir yang memicu *event* acak terkendali (bisa di-tuning dari Admin Panel):
    1. **Ngopi Kelamaan (`SLACKING_WARUNG`):** Pekerja istirahat di Warung Kopi terlalu lama sambil main HP (ikon gelembung ☕📱 di atas kepala).
    2. **Ban Gerobak Kempes / As Patah (`CART_FLAT_TIRE`):** Gerobak miring mengeluarkan asap tipis di jalan servis; butuh ditepuk/diperbaiki `[F]` atau bayar Rp 1.500 tambal ban.
    3. **Pekerja Tanpa APD B3 (`HAZMAT_REFUSAL`):** Pekerja menolak rute Grup E (`Toxic`) sambil melambaikan tangan panik sampai pemain membelikan **Upgrade APD Pekerja** di Pos Pekerja!
  - **Alat Baru — Peluit Mandor (`mandor_whistle`, Tier 2.5):** Tekan **`[V]`** untuk meniup peluit *"PRIIIT!"* dalam radius 35 m → langsung membangunkan pekerja yang *slacking* dan memberi buff kecepatan **+25% selama 15 detik** (*"Ayo semangat, truk DKI bentar lagi datang!"*).
  - **Upah & Jatah Kopi Harian (`dailyWageRp`):** Biaya operasional ringan di akhir hari in-game (tidak pernah membuat bangkrut/negatif; bila saldo kurang, pekerja mogok santai di Warung sampai dibayar).
- **`G3` — Cuaca Tropis Bantar Gebang & Event Satir Dinamis (`weatherSystem.ts`):**
  - **Hujan Deras Bekasi (Tropical Downpour):** Jalan tanah & lereng gunung jadi licin/becek (`-20%` kecepatan gerobak non-motor, peluang `Terjeblos` naik, bau lindi naik), namun **bonus air gratis +25% kecepatan `plastic_washer` & `textile_washer`**!
  - **Sidak Dinas Lingkungan Hidup (DLH Inspection):** Terjadi tiap 3 hari in-game. Jika `environmentScore >= 85` → dapat **Piagam Adipura Mini + Hibah Rp 50.000**; jika `< 60` (banyak B3 terbengkalai) → **Denda Administratif + Berita Satir Koran Lokal**!
  - **Pengepul Nakal vs. Kontrak Offtaker Pabrik (`offtakerContracts.ts`):**
    - *Lapak Loak Bang Udin* mau beli apa saja tapi potong harga keras pada barang kotor/lepas.
    - *Kontrak Offtaker Pabrik* (mis. *"Kirim 200 kg Bal PET Bening dalam 2 hari in-game — Bonus +35% + Reputasi Hijau!"*) memberi target jangka pendek yang adiktif.
- **`G4` — Unit Test (`satireAndEvents.test.ts`):**
  - Uji deterministik `mandor_whistle`, `CART_FLAT_TIRE` recovery, `HAZMAT_REFUSAL`, hujan tropis, Sidak DLH, dan penyelesaian kontrak offtaker.

---

### Phase I — Cutting-Edge Waste-Tech Showcase: Tier 2.5 Pinnacle (`I1`–`I5`)
**Tujuan:** Edukasi **teknologi pengelolaan limbah terdepan dunia (2025–2026)** yang tetap **dioperasikan secara absurd tanpa conveyor belt** — pekerja tetap mendorong gerobak penuh karung plastik/drum lumpur ke mesin sekelas laboratorium Nobel!

| Station ID Baru | Teknologi Nyata 2025–2026 | Input → Output Realistis | Nilai Edukasi & Absurditas *Nguli* |
| :--- | :--- | :--- | :--- |
| **`nir_optical_table`** | **Meja Sortir Spektroskopi NIR + AI Vision** | `mixed_plastic_sack` / `plastic_pet_dirty` + `plastic_hdpe` + `plastic_sachet` → otomatis memisahkan dengan kemurnian **99,5%** ke 3 output tumpukan bersih (`mat_pet_washed`, `mat_hdpe_washed`, `mat_sachet_clean`) tanpa salah sortir! | Mengajarkan cara sensor *Near-Infrared* membaca sidik jari spektrum polimer dalam milidetik — namun tetap diisi oleh pekerja yang menumpahkan karung secara manual ke corong meja! |
| **`petase_bioreactor`** | **Bioreaktor Enzim PETase / MHETase** *(terinspirasi Carbios C-ZYME 2025–2026)* | `mat_pet_flakes` (atau bahkan `textile_scrap` poliester!) → **`prod_rpet_monomer`** (*Monomer PTA/MEG Virgin-Grade*, yield 90%, **Rp 28.000/kg**, `-92%` CO₂ vs virgin PET!). | Mengajarkan perbedaan **daur ulang mekanis** (kualitas turun setelah 1–2 siklus) vs **biorecycling enzimatik** (*infinite circularity* setara plastik baru). Kontras komedi: enzim rekayasa bioteknologi dicampur sambil pekerja ngelap keringat pakai handuk leher. |
| **`catalytic_pyrolysis`** | **Reaktor Pirolisis Katalitik Plastik-ke-BBM** *(pilot Indonesia 2025–2026)* | `mat_sachet_clean` / `plastic_styrofoam` / `prod_rdf_briquette` → **`prod_pyro_syncrude`** (*Minyak Pirolisis / BBM Sintetis*, 72%, **Rp 22.000/kg** + `prod_carbon_char` 15% + wajib scrubber sulfur!). | Mengajarkan *chemical recycling* untuk plastik residu multilayer yang tidak bisa dipeletisasi — plus edukasi kritis soal **kadar sulfur & emisi** (kalau lupa upgrade scrubber, skor lingkungan turun saat Sidak DLH!). |
| **`htc_biochar_reactor`** | **Reaktor *Hydrothermal Carbonization* (HTC) Biochar** *(2026 Carbon Credit boom)* | `prod_digestate` / `prod_basic_compost` / `organic_veg` basah → **`prod_activated_biochar`** (*Biochar / Karbon Aktif*, 45%, **Rp 19.500/kg**) + **`carbon_credit_tco2e`** (**Sertifikat Kredit Karbon**, jual ~Rp 2.400.000/ton CO₂e eq.!). | Mengajarkan bagaimana HTC mengolah limbah organik **basah tanpa dikeringkan** menjadi karbon stabil ratusan tahun yang menghasilkan **Kredit Karbon** bernilai tinggi di pasar ESG global. |
| **`bioleaching_lab`** | **Lab *Urban Mining* Bioleaching Bakteri** | `mat_black_mass` / `hazmat_ewaste` → memulihkan **+30% lebih banyak** `prod_gold_copper_conc` & `prod_lithium_zinc` dibanding ekstraksi asam keras, dengan **0 polusi asam** (`+4 Environment Score`!). | Mengajarkan bagaimana bakteri *Acidithiobacillus* melarutkan emas, tembaga, & litium dari PCB bekas secara ramah lingkungan. |

- **`I1`–`I3`:** Tambah 5 stasiun Cutting-Edge + 5 material puncak (`prod_rpet_monomer`, `prod_pyro_syncrude`, `prod_carbon_char`, `prod_activated_biochar`, `mixed_plastic_sack`) + 10 resep ke `materialCatalog.ts`, `stationCatalog.ts`, `recipeCatalog.ts` (total **27 stasiun, 84 material, 70 resep**) + sistem **`ImpactTelemetry`** (`co2eAvoidedKg`, `carbonCreditsEarned`, `landfillVolumeSavedM3`, `eprCertificates`).
- **`I4`:** Visual 3D **Cluster 6: Lab Teknologi Hijau (Tier 2.5 Pinnacle)** di ujung Selatan Koridor Industri (`(-388, 326)`) tetap memakai batching `StationCompoundsManager` (**+0 draw call tambahan!** karena masuk `InstancedMesh` yang sama!).
- **`I5`:** Tab baru **"Teknologi Mutakhir & Dampak Iklim"** di `WasteEncyclopedia.tsx` dengan diagram perbandingan *Mekanis vs Enzim PETase*, *Kompos vs HTC Biochar*, & *Dampak Karbon Kamu*.

---

### Phase J — 5-Zone Excavation, Visual Polish & Draw-Call Hygiene (`J1`–`J3`)
**Tujuan:** Menyempurnakan kualitas visual & performa Part 1 sebelum masuk Part 2 Online.

- **`J1` — Buka Galian Pekerja ZONA 2–5:** Perluas `landfill_zone` & `StaticRoadNavGraph` dengan connector node untuk ZONA 2, 3, 4, dan 5 (masing-masing punya profil strata sampah unik: ZONA 2 kaya plastik, ZONA 3 kaya organik, ZONA 4 kaya logam/konstruksi, ZONA 5 kaya *deep e-waste* Grup E!).
- **`J2` — Perbaikan 3 Defect Visual Pre-Existing (Temuan Audit Phase H):**
  1. Perbaiki balok gerbang masuk yang memotong papan nama (*gate beam clipping signboard*).
  2. Rapikan pertemuan jalan IPL kanan-atas dengan kanal air (*upper-right IPL road meeting canal*).
  3. Atur posisi z-index/offset badge `Tangan Penuh` agar tidak tertindih pil `[F]` di layar kecil.
- **`J3` — Audit Performa Final Part 1:** Verifikasi live browser di `/` (`High`, DPR 2): total draw calls tetap **`< 80`**, 0 console error, 0 memory leak saat 200 pekerja + 27 stasiun + hujan tropis aktif bersamaan.

---

### Phase K — Pemeliharaan Admin Panel (`slop-trash-admin`) & Supabase Full-Schema Sync (`K1`–`K4`)
**Tujuan:** Memastikan aplikasi pendamping `/Users/ahmadfariz/Projects/antigravity/slop-trash-admin` dan backend Supabase (`ekkjvogdpqzybvmsbmpj`, `ap-southeast-1`) **100% sinkron** dengan seluruh sistem baru Part 1 (Phase A–J).

- **`K1` — Migrasi SQL Supabase + RLS (`supabase/migrations/`):**
  - Buat tabel baru dengan RLS (`public read` untuk `is_published = true`, `authenticated admin write`):
    - `material_catalog` (84 material: raw/intermediate/final, `market_rp_per_kg`, `form_factor`, `buyer_tier`, `edu_note_id/en`)
    - `station_catalog` (27 stasiun: klaster, koordinat `x/z/facing_yaw`, kapasitas `in/out`, `upgrade_costs_rp`, `modes`)
    - `recipe_catalog` (70 resep: `inputs_json`, `outputs_json`, `base_duration_sec`, `subsidy_rp`, `env_delta`, `energy_kwh`)
    - `satire_and_worker_tuning` (biaya rekrut, upah harian, peluang *slacking*/ban kempes/hujan/sidak DLH, harga kredit karbon)
  - Seed seluruh data lokal Phase A–I ke Supabase sebagai `config_version` baru.
- **`K2` — Modul Baru Admin Panel (`slop-trash-admin`):**
  1. **Value-Chain & Margin Studio:** Editor visual tabel Material & Resep dengan **Validator Otomatis Real-Time** (otomatis menolak publish jika ada resep melanggar konservasi massa `out > in`, margin negatif, atau item dari 23 sampah kehilangan resep!).
  2. **27-Station Compound & Port Map Editor:** Peta 2D interaktif Koridor Barat–Selatan untuk mengedit koordinat stasiun, kapasitas hopper/output, dan biaya upgrade Lv.1–5 tanpa menyentuh kode.
  3. **Worker, Weather & Satire Event Studio:** Slider live untuk menyetel tingkat keabsurdan (frekuensi *Ngopi Kelamaan*, *Ban Kempes*, *Hujan Bekasi*, *Sidak DLH*, dan durasi *Peluit Mandor*) + tombol **1-Click Publish & Rollback**.
- **`K3` — Sinkronisasi `src/adapters/configLoader.ts`:**
  - Aktifkan pemuatan penuh `material_catalog`, `station_catalog`, `recipe_catalog`, dan `satire_and_worker_tuning` dengan validasi skema ketat + fallback lokal 100% aman saat offline.
- **`K4` — End-to-End Config Publish Test:**
  - Ubah 1 harga material & 1 parameter event di `slop-trash-admin` → klik Publish → reload game → verifikasi perubahan langsung aktif di game & `WasteEncyclopedia.tsx` tanpa rebuild kode!

---

## 3. Batas Tegas Part 1 vs. Part 2

| Bagian | Cakupan Phase | Definisi Selesai (Definition of Done) |
| :--- | :--- | :--- |
| **Part 1 (Client-First Full Experience — Tier 1 → Tier 2 → Tier 2.5)** | `Phase H` ✅, `Phase A–E` ✅, **`Phase F`**, **`Phase G`**, **`Phase I`**, **`Phase J`**, **`Phase K`** | 23/23 sampah hidup di 5 zona gunung; pemain bisa *nguli* fisik panggul bal 25 kg di 27 stasiun (termasuk 5 teknologi mutakhir 2025–2026); pekerja tanpa conveyor belt + drama mikro satir + Peluit Mandor + Hujan + Sidak DLH; `< 80` draw calls; Admin Panel `slop-trash-admin` 100% sinkron. |
| **Part 2 (Online Launch — Tier 3–4 Industrial & Cloud)** | **`Phase L+`** *(sebelumnya Phase G lama)* | Power Grid operasional (Genset → Surya → PLTSa Metana), Cloudflare Workers anti-cheat & capped offline progress, Supabase Auth + Postgres ledger, QRIS adapter, Leaderboard & Donasi Sosial transparan. |
