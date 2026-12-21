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
  - **WAJIB Delegasi Berpikir via `/thinking-delegation`:** Untuk seluruh urusan **per-PM-an** (prioritas, scope, review PoW), **Research & Game Design**, **Review Decision** (trade-off arsitektur/bug/balancing), **DAN Desain Aset Three.js** (struktur geometri procedural/low-poly, siluet 7 archetype stasiun, aksesoris upgrade Lv.1–5, karakter pekerja manusia bercaping, kendaraan baru, serta Pos Mandor & Kios Klaster agar selaras dengan referensi Nano Banana di `research/diagrams/` & budget `< 80` draw calls), Builder Agent **WAJIB** mendelegasikan pemikiran ke **PM & Game Researcher (Gemini)** menggunakan agent skill `/thinking-delegation` sebelum mengeksekusi desain baru atau mengambil keputusan desain sendiri.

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

### Langkah 3 — Setelah Selesai Coding (Submit Proof of Work + WebGL Playtest Evidence)
1. **JANGAN mencentang `[x]` sendiri!** Biarkan status task di `PROJECT_CHECKLIST.md` tetap `[/]` (*Awaiting PM Review*).
2. Jalankan seluruh gerbang verifikasi otomatis:
   ```bash
   pnpm lint
   pnpm test
   pnpm build
   ```
3. **Wajib WebGL Gameplay Playtest & Bukti Visual (untuk setiap task yang menyentuh gameplay, `src/scene/`, `src/ui/`, atau `src/App.tsx`):**
   - Jalankan build nyata di browser ber-WebGL (`pnpm build && pnpm preview` via Playwright/Chromium dengan WebGL aktif) dan uji alur gameplay utamanya secara langsung (bukan hanya unit test!).
   - Simpan **screenshot** (`.png`/`.jpg` untuk momen kunci: spawn, interaksi 3D, UI/HUD, kondisi aktif) dan **rekaman video gameplay singkat** (`.webm`/`.mp4`) ke folder lokal `qa_artifacts/<phase_id>/` *(sudah masuk `.gitignore` agar tidak membebani git)*.
   - Verifikasi live: `0` WebGL/console error, `0` HTTP 404, dan `renderer.info.render.calls < 80` pada kualitas `High`.
4. Tambahkan baris baru pada **Bagian 4: Proof of Work (PoW) & PM Review Log** di `PROJECT_CHECKLIST.md` dengan status `AWAITING PM REVIEW` yang memuat **Proof of Work** berikut:
   - **Task ID & Commit Hash** (atau ringkasan diff jika belum di-commit).
   - **Daftar file** yang dibuat / diubah.
   - **Output aktual** dari `pnpm lint`, `pnpm test` (jumlah test lulus & durasi), dan `pnpm build`.
   - **Bukti WebGL Playtest & Path Artefak:** daftar path screenshot + rekaman di `qa_artifacts/<phase_id>/`, angka live `drawCalls` (`< 80`), FPS/console status, dan temuan jujur bila ada glitch visual.
   - **Bukti kepatuhan constraint:** 0 forbidden imports di `src/sim/`, 0 conveyor belts, konservasi massa / benchmark tick, bilingual `ID`/`EN` & token `src/ui/theme.ts`.

---

## 3. Protokol Wajib PM Review & Eskalasi Product Owner / Manual QA

Setiap kali Builder Agent men-submit Proof of Work (atau Owner meminta review hasil kerjaan Builder Agent), PM/Researcher **WAJIB**:

1. **Inspeksi Independen (Kode + Test + Visual WebGL):**
   - Baca langsung file yang diubah / dibuat menggunakan `client:view_file` atau `git diff`.
   - Verifikasi hasil `pnpm lint`, `pnpm test`, dan `pnpm build` (jalankan ulang jika perlu).
   - **Tinjau langsung screenshot & rekaman gameplay WebGL** di `qa_artifacts/<phase_id>/` untuk memastikan 0 overlap 3D, 0 clipping/z-fighting, UI terbaca, dan *game feel* sesuai arah desain.
2. **Audit Kesesuaian Spesifikasi & Kualitas:**
   - Cocokkan dengan kontrak data & gameplay di `research/01..06` (23/23 sampah terkelola, batch threshold, `OUTPUT_BLOCKED`, anti-deadlock worker, no conveyor belts, *nguli* pacing).
   - Cek *edge cases*: migrasi save berantai, fallback offline Supabase, zero GC di hot-loop, dan draw-call budget `< 80`.
3. **Keputusan, Eskalasi & Update `PROJECT_CHECKLIST.md`:**
   - **`APPROVED` (`[/]` → `[x]`):** Jika seluruh kriteria teknis, test, dan bukti WebGL lulus bersih tanpa ambiguitas.
   - **`ESCALATED TO PO / MANUAL QA` (`[/]` tetap):** Jika implementasi lolos teknis tetapi menyangkut keputusan subjektif *game feel*, visual/layout, balancing ekonomi/satir, atau ada *trade-off* minor yang perlu diuji langsung oleh **Product Owner + Manual QA (Ahmad)**. PM wajib melampirkan ringkasan + link screenshot/rekaman untuk review Owner.
   - **`CHANGES REQUESTED` (`[/]` → `[!]`):** Jika ditemukan bug, exploit, kekurangan test, glitch WebGL, atau pelanggaran arsitektur — sertakan daftar perbaikan konkret sebelum submit ulang.

---

## 4. Peta Dokumen Referensi Cepat

- **Master Checklist & PoW Log:** `PROJECT_CHECKLIST.md`
- **Riset Rantai Nilai 23 Sampah:** `research/01-waste-value-chains-and-recipes.md`
- **Peralatan, Kontrak I/O & Denah Nano Banana:** `research/02-equipment-io-and-floorplans.md` (`research/diagrams/*.jpg`)
- **Arsitektur Hybrid SoA-ECS & Optimasi:** `research/03-ecs-architecture-and-data-structures.md`
- **Logistik Pekerja Tanpa Conveyor Belt:** `research/04-worker-logistics-no-conveyor-design.md`
- **Roadmap Eksekusi Coding Agent (Phase A–E):** `research/05-implementation-roadmap-for-coding-agent.md`
- **Refleksi Celah Part 1 (Tier 2.5) & Ekspansi Phase F–K:** `research/06-part1-tier25-gap-reflection-and-expansion-plan.md`
- **Post-Playtest Overhaul, Pos Mandor Semi-Diegetic, Relayout 6 Klaster & 7 Archetype Stasiun (`Phase M1–M3`):** `research/07-post-playtest-overhaul-and-station-archetypes.md` (`research/diagrams/station_ref_01..04*.jpg`)
- **Desain Spec Awal (Phase 1–2):** `docs/superpowers/specs/2026-12-15-bantar-gebang-trash-tycoon-design.md`
