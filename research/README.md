# Research & Architecture Plan: Realistic Educational Waste Value-Chain (`slop-trash-maxxing`)

> **Status:** Research & Technical Specification (Ready for Coding Agent Execution)
> **Scope:** Pure Research & System Design — **No game source code modified**
> **Target Codebase:** `Bantar Gebang Trash Tycoon` (`src/sim/`, `src/scene/`, `src/ui/`, `src/adapters/`)
> **Core Constraint:** **STRICTLY NO CONVEYOR BELTS.** All inter-station material transfer is physical (Player manual hauling in Tier 1–2, then Assignable Workers with handcarts/trolleys/motor-carts in Phase 1.5 / Tier 2.5+).

---

## 1. Tujuan Riset

Dokumen dalam folder `research/` ini dirancang sebagai **blueprint lengkap siap-eksekusi** untuk coding agent agar dapat meningkatkan game **Bantar Gebang Trash Tycoon** dari sistem pengolahan 1-tahap (*auto-payout* di Phase 1) menjadi **simulasi rantai nilai (*value-chain upcycling*) yang edukatif, realistis, dan teroptimasi**, mencakup:

1. **Rantai Nilai Bertingkat & Realistis (Multi-Stage Value-Add):**
   - **Plastik PET/HDPE:** Mulai dari *raw* kotor → **Cuci & Lepas Label** → **Press/Baling Kiloan** (bisa langsung dijual ke Pengepul sebagai Bal 25 kg) → **Cacah & Cuci Gesek** (*rPET/HDPE Flakes* berharga lebih tinggi/kg) → **Ekstrusi & Peletisasi** (*Bijih Plastik / Pelet* standar pabrik).
   - **Organik & Bioenergi:** Mulai dari jalur dasar **Komposter Aerobik** (Kompos Biasa + POC) → jalur protein **Budidaya Maggot BSF** (Maggot Kering + Kasgot + Minyak BSF) → jalur energi **Biodigester Anaerobik & Reaktor Biofuel** (Biogas/Bio-CNG + Digestate + Biodiesel dari fraksi minyak BSF/lemak organik) serta **Briket Biomassa**.
   - **Cakupan 100% dari 23 Jenis Sampah (Grup A–E):** Seluruh 23 item pada `src/sim/config/wasteCatalog.ts` — termasuk 4 item Grup E (`hazmat_battery`, `hazmat_neon`, `hazmat_ewaste`, `hazmat_medical`) yang saat ini masih memiliki `recipes: []` — kini memiliki jalur pengolahan, produk antara (*intermediate materials*), produk akhir (*commodities*), dan nilai edukasi penuh.
2. **Mekanisme Input–Output Fisik Tanpa Conveyor Belt:**
   - Setiap mesin memiliki **Inbound Hopper (Zona Input Hijau)** dan **Outbound Staging Pad / Output Pile (Zona Output Oranye)** dengan aturan kapasitas kg/slot, *batch threshold*, dan *output blocking* (tidak langsung berubah jadi uang secara gaib).
   - Pemain (dan di fase berikutnya **Pekerja yang di-assign**) mengambil barang fisik dari **Gunung Sampah / Output Mesin / Staging Pile** lalu mengantarnya ke **Input Mesin berikutnya** atau ke **Gerbang Pengepul / Offtaker**.
3. **Arsitektur Data & Hybrid SoA-ECS Siap Coding:**
   - Mempertahankan batas ketat **100% pure headless TypeScript** pada `src/sim/` (nol import `three`/`react`/DOM, kompatibel penuh dengan Cloudflare Workers & Supabase di Phase 2) serta pola **Struct-of-Arrays (SoA)** dari `PhysicalPileStore` untuk menjaga `< 80` draw calls dan `60 FPS` pada peta 1:1 `1,6 km × 1,1 km`.

---

## 2. Daftar Dokumen & Denah Peralatan

| File | Fokus Utama | Untuk Siapa? |
| :--- | :--- | :--- |
| **[01-waste-value-chains-and-recipes.md](./01-waste-value-chains-and-recipes.md)** | Peta lengkap 23 jenis sampah (Grup A–E), katalog *Intermediate Materials* & *Final Commodities*, rasio konversi massa realistis, acuan harga pasar daur ulang Indonesia (Rp/kg), serta fakta edukatif untuk `WasteEncyclopedia.tsx`. | Game Designer & Coding Agent (`src/sim/config/`) |
| **[02-equipment-io-and-floorplans.md](./02-equipment-io-and-floorplans.md)** | Spesifikasi teknis 16 stasiun/mesin, kontrak Input/Output Port (`InboundBuffer` & `OutboundBuffer`), alur fisik tanpa conveyor belt, koordinat zona peta, dan **4 Denah Peralatan (Nano Banana)**. | 3D Scene Builder & Coding Agent (`src/sim/`, `src/scene/`) |
| **[03-ecs-architecture-and-data-structures.md](./03-ecs-architecture-and-data-structures.md)** | Rekomendasi struktur data TypeScript lengkap, arsitektur **Hybrid SoA-ECS**, urutan eksekusi sistem (`tickSimulation`), dirty-mask sync ke `InstancedMesh`, serta budget memori & CPU. | Coding Agent (`src/sim/`, `src/scene/`, `src/adapters/`) |
| **[04-worker-logistics-no-conveyor-design.md](./04-worker-logistics-no-conveyor-design.md)** | Desain sistem **Assign Pekerja** (Phase 1.5 / Tier 2.5+) tanpa conveyor belt: FSM Pekerja, model `LogisticsRoute` (*Source → Dest*), pencegahan deadlock multi-output, dan navigasi *Static Road NavGraph* berbasis `ROAD_POLYLINES`. | Coding Agent (`src/sim/workers/`, `src/ui/`) |
| **[05-implementation-roadmap-for-coding-agent.md](./05-implementation-roadmap-for-coding-agent.md)** | Checklist eksekusi bertahap (Phase A → Phase E) per file, migrasi `SAVE_VERSION: 1 → 2/3`, matriks unit test Vitest, dan kriteria penerimaan performa/ESLint. | Coding Agent (Eksekusi langsung) |
| **[06-part1-tier25-gap-reflection-and-expansion-plan.md](./06-part1-tier25-gap-reflection-and-expansion-plan.md)** | Refleksi jujur 6 celah Part 1 menuju Tier 2.5 + rencana ekspansi lengkap **Phase F → Phase K** (23/23 sampah, kargo fisik *nguli*, drama pekerja & Peluit Mandor, 5 teknologi limbah mutakhir 2025–2026, ZONA 2–5, & sinkronisasi Admin Panel `slop-trash-admin`). | Owner, PM & Builder Agent |

---

## 3. Galeri Denah Peralatan (Generated via Nano Banana)

1. **Denah Master Kawasan Tanpa Conveyor Belt (Worker-Haul Logistics):**
   ![Denah Master Kawasan](./diagrams/diagram_01_master_site_layout.jpg)
2. **Denah Peralatan Rantai Nilai Plastik (PET, HDPE, Sachet, Styrofoam):**
   ![Denah Rantai Nilai Plastik](./diagrams/diagram_02_plastic_value_chain.jpg)
3. **Denah Peralatan Pengolahan Organik, Maggot BSF & Biofuel:**
   ![Denah Organik dan Biofuel](./diagrams/diagram_03_organic_biofuel_chain.jpg)
4. **Denah Peralatan Kertas/Tekstil, Logam/Kaca, & Hazmat B3 / E-Waste:**
   ![Denah Kertas Logam Kaca dan B3](./diagrams/diagram_04_paper_metal_glass_hazmat.jpg)

---

## 4. Ringkasan Perubahan Kunci terhadap Codebase Saat Ini

| Aspek | Implementasi Saat Ini (Phase 1) | Target Arsitektur Baru (Riset Ini) |
| :--- | :--- | :--- |
| **Jumlah Mesin** | 5 mesin agregat (`washer`, `composter`, `crusher`, `thrift`, `press_rdf`) | **16 stasiun realistis** terkelompok dalam 5 klaster industri + Gerbang Pengepul/Offtaker (tetap bisa di-unlock bertahap dari Tier 2 → Tier 3). |
| **Output Mesin** | Langsung menambah `state.rupiah` saat selesai (atau *auto-teleport* dari `washer` ke `chainToMachineId`) | Menghasilkan **material fisik (`MaterialId` + `kg`)** ke **Output Pad / Pile** mesin. Pemain atau Pekerja mengambil dari Output Pad → Input Mesin lanjut atau ke Pengepul. *(Menyediakan flag `autoSellFallback` opsional untuk tutorial awal).* |
| **Cakupan 23 Sampah** | 10 aktif di Phase 1; 3 item Grup E (`battery`, `neon`, `medical`) punya `recipes: []` | **23/23 item memiliki rantai pengolahan lengkap** (termasuk netralisasi B3, ekstraksi PCB/litium, dan insinerator rotary + scrubber untuk residu medis). |
| **Satuan Ekonomi** | Per unit item (`count`) dikali `unitWeightKg` | Berbasis **massa (`kg`) & bentuk fisik (`formFactor`: loose, bale, sack, drum, ingot, cylinder)** sehingga konsep *pack kiloan / bal 25 kg* terasa nyata. |
| **Otomasi Logistik** | Belum ada (manual penuh oleh pemain) | **Zero Conveyor Belts.** Menggunakan **LogisticsRoute + SoA Worker Pool** yang mengangkut secara fisik melalui jaringan jalan `ROAD_POLYLINES`. |
