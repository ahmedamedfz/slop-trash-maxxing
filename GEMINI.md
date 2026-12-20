# GEMINI.md — Project Governance, Architecture Rules & Agent Workflow (`slop-trash-maxxing`)

Dokumen ini adalah **aturan operasional wajib** bagi setiap AI Coding / Builder Agent maupun PM / Game Researcher Agent yang bekerja pada repository **Bantar Gebang Trash Tycoon (`slop-trash-maxxing`)**.

---

## 1. Struktur Peran & Sumber Kebenaran (Single Source of Truth)

- **Owner:** Ahmad Fariz (pemegang keputusan akhir produk & prioritas).
- **Project Manager & Game Researcher (Gemini):**
  - Menyusun dan menjaga dokumen riset di [`research/`](./research/README.md) serta checklist master di [`PROJECT_CHECKLIST.md`](./PROJECT_CHECKLIST.md).
  - **Wajib mereview secara menyeluruh setiap Proof of Work (PoW)** yang disubmit oleh Builder Agent sebelum mengubah status checklist dari `[/]` menjadi `[x]`.
- **Builder / Coding Agent:**
  - Mengeksekusi task secara berurutan dari [`PROJECT_CHECKLIST.md`](./PROJECT_CHECKLIST.md) mengikuti spesifikasi teknis di [`research/`](./research/README.md) dan [`docs/superpowers/specs/2026-12-15-bantar-gebang-trash-tycoon-design.md`](./docs/superpowers/specs/2026-12-15-bantar-gebang-trash-tycoon-design.md).
  - **Wajib memelihara `PROJECT_CHECKLIST.md`** di awal dan akhir setiap pekerjaan serta melampirkan Proof of Work lengkap.

---

## 2. Protokol Wajib Pemeliharaan Checklist (Untuk Builder Agent)

Setiap Builder Agent **WAJIB** mengikuti 4 langkah berikut tanpa terkecuali:

### Langkah 1 — Sebelum Mulai Coding
1. Baca [`PROJECT_CHECKLIST.md`](./PROJECT_CHECKLIST.md) dan dokumen riset yang relevan di `research/01..05`.
2. Pilih task berikutnya secara berurutan (misal `A1`–`A4` sebelum `B1`).
3. Ubah status task yang sedang dikerjakan di `PROJECT_CHECKLIST.md` dari `[ ]` menjadi `[/]`.

### Langkah 2 — Selama Coding (Guardrail Teknis Mutlak)
1. **Strict Headless Simulation (`src/sim/`):** DILARANG mengimpor `three`, `react`, `react-dom`, `window`, `document`, `localStorage`, atau Supabase SDK di dalam `src/sim/**`.
2. **NO CONVEYOR BELTS:** Seluruh perpindahan barang antar-mesin bersifat fisik melalui **Inbound Port (Hijau)** → **Processing** → **Outbound Port / Pile (Oranye)** yang diangkut manual oleh Pemain atau **Worker SoA Pool** (`LogisticsRoute`). Jangan pernah menambahkan ban berjalan (*conveyor belt*).
3. **Zero Per-Frame Heap Allocation:** Di dalam loop simulasi (`stepFacilityEcs`, `PhysicalPileStore`) dan loop render (`src/scene/`), gunakan preallocated TypedArrays dan scratch `THREE.Matrix4` / `THREE.Vector3` / `THREE.Color`.
4. **Draw-Call Budget `< 80`:** Gunakan `THREE.InstancedMesh` (rigid multi-part, tanpa `SkinnedMesh`) untuk prop output pad (`bale`, `sack`, `drum`, dll.) dan pekerja/gerobak. Pertahankan konvensi `FACILITY_YAW` 2× tall open-front & `FacilityFasciaSignboardAtlas` pada `src/scene/facilities.ts`.
5. **Save & Supabase Backward Compatibility:**
   - Saat menaikkan `SAVE_VERSION` (`1 → 2`), `src/adapters/persistence.ts` **wajib** tetap menerima save v1 dan memigrasikannya via `migrateSaveV1ToV2()` agar progres pemain lama tidak hilang.
   - Tabel baru pada `src/adapters/configLoader.ts` wajib bersifat *best-effort* dengan fallback lokal di `validateGameConfig()`.

### Langkah 3 — Setelah Selesai Coding (Submit Proof of Work)
1. **JANGAN mencentang `[x]` sendiri!** Biarkan status task di `PROJECT_CHECKLIST.md` tetap `[/]` (*Awaiting PM Review*).
2. Jalankan seluruh gerbang verifikasi:
   ```bash
   pnpm lint
   pnpm test
   pnpm build
   ```
3. Tambahkan baris baru pada **Bagian 4: Proof of Work (PoW) & PM Review Log** di `PROJECT_CHECKLIST.md` dengan status `AWAITING PM REVIEW` yang memuat **Proof of Work** berikut:
   - **Task ID & Commit Hash** (atau ringkasan diff jika belum di-commit).
   - **Daftar file** yang dibuat / diubah.
   - **Output aktual** dari `pnpm lint`, `pnpm test` (jumlah test lulus & durasi), dan `pnpm build`.
   - **Bukti kepatuhan constraint:**
     - Untuk task `src/sim/`: bukti 0 import forbidden, hasil uji konservasi massa / benchmark tick.
     - Untuk task `src/scene/`: estimasi/pengukuran draw calls (`< 80`), konfirmasi `FACILITY_YAW` & 0 per-frame allocation.
     - Untuk task `src/ui/`: konfirmasi bilingual (`ID` & `EN`) & konsistensi token `src/ui/theme.ts`.

---

## 3. Protokol Wajib PM Review (Untuk PM & Game Researcher Agent)

Setiap kali Builder Agent men-submit Proof of Work (atau Owner meminta review hasil kerjaan Builder Agent), PM/Researcher **WAJIB**:

1. **Inspeksi Independen (Jangan Hanya Percaya Klaim Teks):**
   - Baca langsung file yang diubah / dibuat menggunakan `client:view_file` atau `git diff`.
   - Verifikasi hasil `pnpm lint`, `pnpm test`, dan `pnpm build` (jalankan ulang jika perlu).
2. **Audit Kesesuaian Spesifikasi & Kualitas:**
   - Cocokkan dengan kontrak data & gameplay di `research/01..05` (23/23 sampah terkelola, batch threshold, `OUTPUT_BLOCKED`, anti-deadlock worker, no conveyor belts).
   - Cek *edge cases*: migrasi save v1→v2, fallback offline Supabase, zero GC di hot-loop, dan draw-call budget `< 80`.
3. **Keputusan & Update `PROJECT_CHECKLIST.md`:**
   - Jika lolos semua kriteria → ubah status di **Bagian 4** menjadi `APPROVED`, tulis ringkasan review, dan ubah checkbox task terkait dari `[/]` menjadi `[x]`.
   - Jika ada bug, kekurangan test, atau pelanggaran arsitektur → ubah status di **Bagian 4** menjadi `CHANGES REQUESTED`, ubah checkbox task menjadi `[!]`, dan tulis daftar perbaikan konkret yang harus diselesaikan Builder Agent sebelum submit ulang.

---

## 4. Peta Dokumen Referensi Cepat

- **Master Checklist & PoW Log:** `PROJECT_CHECKLIST.md`
- **Riset Rantai Nilai 23 Sampah:** `research/01-waste-value-chains-and-recipes.md`
- **Peralatan, Kontrak I/O & Denah Nano Banana:** `research/02-equipment-io-and-floorplans.md` (`research/diagrams/*.jpg`)
- **Arsitektur Hybrid SoA-ECS & Optimasi:** `research/03-ecs-architecture-and-data-structures.md`
- **Logistik Pekerja Tanpa Conveyor Belt:** `research/04-worker-logistics-no-conveyor-design.md`
- **Roadmap Eksekusi Coding Agent:** `research/05-implementation-roadmap-for-coding-agent.md`
- **Desain Spec Awal (Phase 1–2):** `docs/superpowers/specs/2026-12-15-bantar-gebang-trash-tycoon-design.md`
