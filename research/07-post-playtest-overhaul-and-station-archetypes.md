# 07 — Post-Playtest 2-Jam Overhaul: Semi-Diegetic Port Hub, Tata Letak 6 Klaster, 7 Archetype Siluet 27 Stasiun & Visual Upgrade Lv.1–Lv.5

> **Status:** Draft Rancangan PM & Game Researcher — Menunggu Review Product Owner (PO) sebelum diturunkan ke Work Order Builder Agent.
> **Referensi Gambar Konsep (Nano Banana — Future Polish Art Bible):**
> - [`diagrams/station_ref_01_plastic_and_nir.jpg`](./diagrams/station_ref_01_plastic_and_nir.jpg) — Rantai Plastik, NIR Optical AI, PETase Bioreactor, & Progresi Aksesoris Lv.1–Lv.5
> - [`diagrams/station_ref_02_organic_and_biochar.jpg`](./diagrams/station_ref_02_organic_and_biochar.jpg) — Rantai Organik, BSF, Biodigester, Biodiesel, HTC Biochar, & Progresi Aksesoris Lv.1–Lv.5
> - [`diagrams/station_ref_03_paper_metal_glass_hazmat.jpg`](./diagrams/station_ref_03_paper_metal_glass_hazmat.jpg) — Thrift, Pulper, Crusher/Smelter, Glass Sterilizer, Hazmat B3, Bioleaching, Pirolisis Katalitik
> - [`diagrams/station_ref_04_pos_mandor_and_dag_hub.jpg`](./diagrams/station_ref_04_pos_mandor_and_dag_hub.jpg) — Pos Mandor Semi-Diegetic, Cluster Gate Kiosk, Production DAG Node Editor, Karakter Pekerja Bercaping + APD & Progresi Kendaraan

---

## 1. Prinsip Desain Semi-Diegetic (Akses Menu via Port/Kios Fisik)

Untuk menjaga imersi dunia TPST Bantar Gebang, menu non-diegetic skala besar (DAG Produksi & Manajemen Armada Pekerja) **tidak lagi diakses dari tombol HUD mengambang sembarangan**, melainkan **harus melalui Port/Kios Fisik di dunia 3D**:

1. **Pos Mandor & Logistik Utama (`pos_mandor_booth`)** — terletak di dekat persimpangan Koridor Barat–Selatan & Gudang Antara Pusat (`-448, 80` atau dekat gerbang utama fasilitas agar mudah dijangkau dari Lapak & Tempat Singgah):
   - Wujud fisik: pos jaga atap seng bergelombang dengan papan nama `POS MANDOR // LOGISTIK`, meja monitor blueprint, rak papan klip, galon air, dan palang portal kuning-hitam.
   - Interaksi `[F]` membuka **Production & Logistics DAG Studio** (tampilan penuh semua 6 klaster + tab **Armada Pekerja**).
2. **6 Kios Terminal Gerbang Klaster (`cluster_kiosk_<clusterId>`)** — 1 tiang kios layar blueprint di pintu masuk tiap klaster (Cluster 1–6):
   - Interaksi `[F]` di kios klaster langsung membuka **DAG Studio yang ter-zoom ke klaster tersebut** sehingga pemain bisa melihat alur input→output, status buffer, upgrade stasiun, dan rute pekerja untuk klaster itu tanpa berjalan jauh ke Pos Mandor Utama.
3. **Interaksi Langsung ke Pekerja di Dunia 3D (`[F]` dalam radius 3m):**
   - Mendekati pekerja manusia bercaping mana saja memunculkan kartu cepat: nama lokal (*Kang Ujang*, *Bang Mamat*, dsb.), status FSM, stamina, muatan, tombol **Kasih Kopi**, **Tambal Ban**, **Ganti Rute**, dan **Upgrade APD & Kendaraan Individu**.

*(Catatan: tombol pil sudut kanan bawah dapat diubah menjadi indikator pasif status armada + petunjuk jarak ke Pos Mandor/Kios terdekat, bukan tombol buka modal gratis dari mana saja.)*

---

## 2. Tata Letak Ulang 6 Klaster (27 Stasiun) — Rapi, Lega & Mengikuti Alur Proses

### Masalah Tata Letak Lama
- Jarak antar bay di Cluster 1 & 2 hanya `9–10m` (bahkan `biomass_briquette_press` cuma `6m` dari `biofuel_reactor`), sehingga pad depan baris belakang hampir menabrak dinding belakang baris depan.
- Semua bay menghadap arah yang sama tanpa lorong kerja (*processing lane*) dan tidak mencerminkan urutan proses **Tahap 1 → Tahap 2 → Tahap 3**.

### Tata Letak Baru: *Dual-Facing Processing Avenue*
Setiap klaster ditata sebagai **halaman kerja terstruktur** dengan:
- **Lorong tengah lega minimal `16m`** (cukup untuk 2 jalur kendaraan Pick-up / Mini Dump Truck + pekerja gerobak).
- **Jarak antar stasiun sepanjang koridor minimal `14m`** (0 overlap pad I/O, 0 tabrakan dinding, bersih dari kanal perimeter biru).
- **Kios Gerbang Klaster** di pintu masuk setiap klaster + penanda lantai garis warna klaster.
- **Alur visual kiri-kanan / depan-belakang mengikuti tahapan:**
  - **Sisi Timur (dekat jalan utama, menghadap ke Barat/dalam lorong atau menghadap jalan):** **Tahap 1 (Pra-Olah / Cuci / Cacah / Sortir)** — material mentah dari gunung masuk sini dulu.
  - **Sisi Barat (seberang lorong, menghadap ke Timur):** **Tahap 2 & 3 (Pemrosesan Lanjut / Baler / Pelet / Bioreaktor / Smelter / Lab)** — menerima produk setengah jadi dari seberangnya.

| Klaster | Pusat Baru (Area) | Sisi Tahap 1 (Masuk Mentah) | Sisi Tahap 2–3 (Nilai Puncak) |
| :--- | :--- | :--- | :--- |
| **C1: Organik & Biofuel (7)** | Koridor Utara (`z: 80..136`) | `organic_shredder`, `rotary_composter`, `bsf_biopond`, `biomass_briquette_press` | `bsf_processor`, `anaerobic_biodigester`, `biofuel_reactor` |
| **C2: Daur Ulang Plastik (6)** | Koridor Tengah-Utara (`z: 158..200`) | `plastic_washer`, `hydraulic_baler`, `plastic_shredder` | `plastic_extruder`, `rdf_thermal_press`, `styrofoam_densifier` |
| **C3: Kertas & Tekstil (3)** | Koridor Tengah (`z: 222..250`) | `textile_washer`, `paper_pulper` | `thrift_repair` (menghadap langsung seberang washer) |
| **C4: Logam & Kaca (3)** | Koridor Tengah-Selatan (`z: 270..298`) | `heavy_crusher`, `glass_sterilizer` | `induction_smelter` (seberang crusher) |
| **C5: Hazmat B3 & E-Waste (3)** | Koridor Selatan (`z: 318..346`) | `hazmat_neutralizer`, `rotary_incinerator` | `ewaste_extractor` (area tertutup kuning-hitam) |
| **C6: Lab Teknologi Hijau (5)** | Ujung Selatan-Timur (`x: -390..-350, z: 320..362`) | `nir_optical_table`, `catalytic_pyrolysis`, `htc_biochar_reactor` | `petase_bioreactor`, `bioleaching_lab` |

---

## 3. Rancangan 7 Archetype Placeholder 3D Distinctive (27 Stasiun) & Budget Draw Call

Agar pemain langsung mengenali fungsi stasiun dari jauh **tanpa harus menghampiri UI** — sambil tetap menjaga **total draw calls `< 80`** — ke-27 stasiun dikelompokkan ke dalam **7 Archetype Geometri Placeholder Distinctive** (masing-masing 1 merged `BufferGeometry` + 1 `InstancedMesh` = hanya **+7 draw calls total** untuk seluruh 27 mesin!).

| # | Archetype ID | Ciri Siluet Low-Poly Placeholder (Langsung Dikenali) | Stasiun yang Menggunakan (Total = 27) |
| :-: | :--- | :--- | :--- |
| **1** | `WASHER_DRUM` | Drum silinder horizontal berbingkai + tangki air biru vertikal di sisi + pipa L | `plastic_washer`, `textile_washer`, `glass_sterilizer` (3) |
| **2** | `PRESS_FRAME` | Rangka baja H-frame tinggi + kepala piston hidrolik vertikal kuning + blok tekan | `hydraulic_baler`, `rdf_thermal_press`, `biomass_briquette_press`, `styrofoam_densifier` (4) |
| **3** | `SHREDDER_HOPPER` | Corong piramida terbalik besar di atas + badan blok mesin + kotak motor samping | `organic_shredder`, `plastic_shredder`, `heavy_crusher`, `paper_pulper` (4) |
| **4** | `WORKSHOP_RACK` | Rak/meja terbuka berundak (bak biopond / meja jahit-gantungan / drum miring) | `rotary_composter`, `bsf_biopond`, `bsf_processor`, `thrift_repair` (4) |
| **5** | `TANK_REACTOR` | Tangki silinder/kubah tinggi + pipa lengkung + kerangka panggung atas | `anaerobic_biodigester`, `biofuel_reactor`, `petase_bioreactor`, `htc_biochar_reactor` (4) |
| **6** | `FURNACE_STACK` | Badan tungku/retort baja berat + cerobong tinggi + menara scrubber silinder | `induction_smelter`, `rotary_incinerator`, `catalytic_pyrolysis`, `plastic_extruder` (4) |
| **7** | `TECH_LAB_BAY` | Bilik/meja lab bersih + portal gantry scanner LED (biru/kuning-hitam) + hood | `nir_optical_table`, `hazmat_neutralizer`, `ewaste_extractor`, `bioleaching_lab` (4) |

> **Status Visual Terkunci vs Aktif:**
> - **Lv.0 (Terkunci / Blueprint):** hanya menampilkan pelat fondasi datar + kerangka garis tipis transparan/abu gelap (tidak memblokir pandangan).
> - **Lv.1–Lv.5 (Aktif):** menampilkan siluet archetype penuh dengan warna aksen stasiun + papan ikon singkat di muka depan + **aksesoris progresi upgrade** di bawah.

---

## 4. Progresi Aksesoris Visual Saat Upgrade (`Lv.1` → `Lv.5`)

Setiap kali pemain meng-upgrade stasiun, bagian aksesoris baru muncul secara fisik di atas/samping mesin menggunakan **4 `InstancedMesh` Aksesoris Global** (**+4 draw calls total** untuk seluruh 27 stasiun, zero per-frame allocation):

- **Lv.1 (Dasar):** Unit archetype inti + pad I/O Hijau & Oranye.
- **Lv.2 (+Panel Kontrol):** Muncul **kabinet panel kontrol + lampu indikator** di sisi kanan mesin.
- **Lv.3 (+Kanopi Seng & Pipa):** Muncul **atap kanopi seng bergelombang miring** (khas bengkel/TPST Indonesia) melindungi unit dari Hujan Deras Bekasi.
- **Lv.4 (+Tangki Penyangga & Lampu Sorot):** Muncul **tangki cadangan / unit scrubber samping** + lampu kerja malam yang menyala otomatis saat senja/malam.
- **Lv.5 (+Menara Beacon Pro & Panel Surya Mini):** Muncul **beacon industri berputar/menyala + panel surya mini** di atap sebagai penanda stasiun puncak Tier 2.5.

---

## 5. Rencana Eksekusi Bertahap (Siap Direview PO)

1. **Phase M1 — Bugfix Kritis, Movement/Kendaraan, Port Validation & Karakter/Interaksi Pekerja:**
   - Fix `[F]` di 27 stasiun, fix galian jarak jauh ZONA 1–5 (heightfield fallback), fix multi-worker stacking & monopoli reservasi, fix `respirator_mask`/`hazmat_suit` di Rak Singgah, fix `safety_boots` Lv.2, sinkronisasi Kontrak Offtaker dengan penjualan pekerja, hapus sisa pad legacy.
   - **Hard-reject invalid input** pada semua 27 port `IN` + tombol **Kuras Input (`Retrieve`)** + tombol **Drop Kargo**.
   - **Movement & Kendaraan Baru:** Sprint `[Shift]`, bonus kecepatan di jalan aspal, `safety_boots` Lv.1–3, kendaraan baru (*Sepeda Bak → Becak Motor → Pick-up Bak → Mini Dump Truck*) & Fast Travel Ojek Pangkalan.
   - **Wujud Bot = Manusia Bercaping Seperti Player** + interaksi `[F]` langsung ke pekerja di 3D + **Upgrade APD & Kendaraan Per Individu** (+ tombol Upgrade Massal).

2. **Phase M2 — Tata Letak Ulang 6 Klaster, 7 Archetype Placeholder Distinctive + Aksesoris Lv.1–5:**
   - Relayout 27 stasiun dengan lorong tengah lega (`>= 16m`) & alur Tahap 1 → Tahap 2–3 (update `stationCatalog.ts` & `navGraph.ts`).
   - Implementasi 7 Archetype geometri placeholder distinctive + 4 layer aksesoris upgrade Lv.1→Lv.5 di `stationCompounds.ts` (tetap `< 80` draw calls).

3. **Phase M3 — Pos Mandor Semi-Diegetic, 6 Kios Klaster & Interactive Production DAG Studio:**
   - Bangun **Pos Mandor Utama** & **6 Kios Terminal Gerbang Klaster** di 3D (akses menu non-diegetic via `[F]` di port fisik).
   - Ganti daftar rute lama dengan **Interactive Directed Acyclic Graph (DAG) Node Editor** (pan/zoom, port Hijau/Oranye dengan auto-highlight kompatibilitas, garis rute + jumlah pekerja, serta Node Inspector untuk Unlock/Upgrade/Switch Mode/Kuras Port).
