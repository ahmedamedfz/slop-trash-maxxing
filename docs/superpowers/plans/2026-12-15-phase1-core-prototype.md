# Bantar Gebang Trash Tycoon — Phase 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the playable, client-only Phase 1 Core Gameplay Prototype (Tier 1 personal tools/PPE/5 group bags + Tier 2 value-add processing machines & maxed tool tech tree + periodic Orange Truck Inflow) on top of the full 11-Tag × 23-Item data-driven simulation engine in Three.js + React/Tailwind.

**Architecture:** Approach A — strict separation between `src/sim/` (100% pure TypeScript headless simulation with zero DOM/Three.js/React imports so Phase 2 shares it directly into Cloudflare Workers), `src/scene/` (Vanilla Three.js 60fps renderer using `InstancedMesh`, deterministic `totalClearedKg`-driven mountain heightfield, and `AssetRegistry` with procedural stylized-PBR fallbacks + `.glb` upgrade slots), `src/ui/` (React + Tailwind HUD, bilingual ID/EN `i18n`, selective contextual trays, and Upgrade Shop), and `src/adapters/` (`LocalStoragePersistenceAdapter` + Phase 2 event hooks).

**Tech Stack:** Vite 6, TypeScript 5.8+, React 19, Tailwind CSS v4, Three.js (`three` + `@types/three`), Vitest, ESLint 9, GitHub Actions → Cloudflare Pages.

**Spec:** `docs/superpowers/specs/2026-12-15-bantar-gebang-trash-tycoon-design.md`

---

## Global Constraints

- `src/sim/**` MUST NOT import from `three`, `react`, `react-dom`, or browser globals (`window`, `document`, `localStorage`). Enforced via ESLint `no-restricted-imports`.
- Total Three.js draw calls MUST stay `< 80` on `High` quality (`renderer.info.render.calls < 80`); `renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))`.
- Zero per-frame heap allocations inside `GameScene.update()` (use preallocated scratch `THREE.Matrix4`, `THREE.Vector3`, `THREE.Color`, `THREE.Quaternion`).
- Instanced entities (trash props, future bots) use strictly rigid multi-part `InstancedMesh` transforms (no `SkinnedMesh`); hero entities (player, truck, machines) support `AnimationMixer` `.glb` slots via `AssetRegistry`.
- All **11 System Tags** and all **23 Solid Waste Items** MUST exist in `src/sim/config/wasteCatalog.ts`; **10 curated items** have `enabledInPhase1: true` (plus `#22` E-Waste as a non-pickable depth teaser prop).
- Phase 1 upgrades cost **pure Rupiah (`Rp`)**; finished Tier 2 machine outputs **auto-sell** (with generalized Washer `chainToMachineId` auto-forwarding when the downstream station is unlocked).
- Default language is **Bahasa Indonesia (`id`)** with live **English (`en`)** toggle.
- Phase 1 `Laju Net TPA` intentionally stays **net-negative** (8 tons every 90s); HUD always separates `Total Kamu Olah` (monotonic), `Sisa Gunung` (~55,000,000+ ton), and `Laju Net TPA`.

## Review Focus

1. **Accidental `-60%` Dirty Dump at Lapak Loak:** Player carrying both clean `#9 Botol PET` and dirty `#10 Botol Kotor` steps onto Lapak Loak after unlocking Washer — `SELL_AT_LOAK` with `mode: 'clean_only'` MUST sell only non-`Dirty` recyclables and preserve `Dirty` items in the bag.
2. **Bare-Hands & Separate-Bag Enforcement:** At Level 0 (`bag_plastic` Lv.0), player can hold at most 1 `#9 Botol PET`; attempting to pick a 2nd bottle, or `#5 Kardus` without `bag_paper_textile`, or `#1 Sisa Sayur` without `bag_organic` MUST reject cleanly with a localized reason code without mutating inventory.
3. **Sharp Hazard & Zero-Stamina Recovery:** Picking `#16 Besi Tua` or `#19 Beling` without `cutproof_gloves` MUST apply stamina penalty + recoil event; hitting `0` stamina MUST trigger brief exhaustion slowdown (~2s) and auto-recover without soft-locking.
4. **Washer Auto-Chain vs. Fallback Auto-Sell:** Processing `#10 Botol Kotor`, `#12 Sachet`, or `#7 Pakaian Bekas` in `Washer` MUST auto-sell at clean rate when downstream (`press_rdf` / `thrift`) is locked, and MUST auto-forward into the downstream machine's hopper (with `washed: true` synergy multiplier) when unlocked — and gracefully fall back to auto-sell if the downstream hopper is full.
5. **Corrupt / Stale LocalStorage Recovery:** Loading malformed JSON or an incompatible save version from `LocalStoragePersistenceAdapter` MUST safely fall back to `createInitialState()` without crashing the app.

---

## File Structure & Parallel Ownership Map

### Shared Foundation (Owned by Coordinator — Tasks 1–2)
- `package.json`, `tsconfig.json`, `vite.config.ts`, `eslint.config.js`, `index.html`, `src/index.css`
- `.github/workflows/ci.yml`, `.github/workflows/deploy-cloudflare-pages.yml`
- `src/sim/types.ts` — All canonical domain types (`WasteTag`, `WasteGroup`, `WasteItemDef`, `MachineId`, `BagId`, `ToolId`, `GameState`, `SimAction`, `SimEvent`, `WorldTrashNode`, `MachineState`)
- `src/sim/config/wasteCatalog.ts` — Full 23-item catalog (10 `enabledInPhase1: true`) + declarative `recipes[]`
- `src/sim/config/machines.ts` — 5 Tier 2 machine configs (`washer`, `composter`, `crusher`, `thrift`, `press_rdf`) with tag constraints, costs, Lv.1–5 scaling
- `src/sim/config/upgrades.ts` — Tier 1–2 bags (5 group bags), PPE/tools (`rubber_gloves`, `cutproof_gloves`, `safety_boots`, `sorting_hook`, `hand_magnet`, `handcart`, `motor_cart`, `apd_full`), milestones & Jakarta waste facts

### Track 1: Simulation Core & Adapters (Subagent `sim-engineer` — Task 3)
- `src/sim/tagEngine.ts` — `evaluatePickup`, `evaluateLapakSell`, `evaluateMachineCompatibility`, `getBagCapacity`
- `src/sim/engine.ts` — `createInitialState`, `dispatchAction`, `stepSimulation`, `spawnTrashBatch`, `getNetRateStats`
- `src/sim/offline.ts` — `calculateOfflineProgress` (Phase 2 ready stub)
- `src/adapters/persistence.ts` — `PersistenceAdapter` interface + `LocalStoragePersistenceAdapter`
- `src/adapters/eventHooks.ts` — `GameEventHooks` stub (Phase 2 GlobalEvents & ImpactCounter seam)
- `src/sim/__tests__/tagEngine.test.ts` & `src/sim/__tests__/engine.test.ts` & `src/adapters/__tests__/persistence.test.ts`

### Track 2: 3D Scene & Vibrant Semi-Realism Assets (Subagent `threejs-artist` — Task 4)
- `src/scene/assetRegistry.ts` — `AssetManifest` (`procedural` + `.glb` R2 slot contract)
- `src/scene/textures.ts` — Procedural canvas PBR textures (albedo, roughness, bump) for trash strata, corrugated iron, tarps, asphalt, cardboard
- `src/scene/mountain.ts` — `64×64` deterministic `totalClearedKg`-driven deformable Bantar Gebang slope + strata shading + `#22` E-Waste depth teaser props
- `src/scene/trashInstances.ts` — Rigid multi-part `InstancedMesh` manager for all 10 active waste types + raycast pickup hit-testing
- `src/scene/facilities.ts` — Lapak Loak "Bang Udin", 5 Tier 2 machine pads (locked signposts → animated active machines), and reserved Tier 2.5 Pos Bot pad
- `src/scene/truck.ts` — Vibrant orange DKI garbage truck spline drive-in, bed-tipping animation, debris burst
- `src/scene/playerMesh.ts` — Stylized-PBR scavenger character + visible equipped PPE/bags/handcart/motor-cart props + walk/pickup/recoil animations
- `src/scene/GameScene.ts` — Main Three.js controller: sunlit tropical lighting, zoomable orbit/follow camera, tap-to-move/WASD raycasting, zero-allocation update loop, quality presets (`Low/Medium/High`), draw-call monitor

### Track 3: React/Tailwind HUD & Bilingual i18n (Subagent `ui-engineer` — Task 5)
- `src/i18n/id.ts` & `src/i18n/en.ts` & `src/i18n/index.ts` — Full bilingual dictionary + satirical Jakarta waste facts
- `src/ui/TopHud.tsx` — Rupiah counter, `Total Kamu Olah`, `Sisa Gunung (55M+ t)`, `Laju Net TPA`, Stamina bar, Lang toggle, Quality & Audio controls
- `src/ui/BagBar.tsx` — 5 Group Bag compartment pills with fill gauges, weight, and tag badges
- `src/ui/ContextualTray.tsx` — Smart Lapak Loak selective sell tray (`Jual Bersih Saja` / `Jual Semua` / per-group) & 1-tap Machine deposit/mode switcher (`Kompos` vs `Maggot BSF`)
- `src/ui/UpgradeShopModal.tsx` — Tabbed Tier 1 (Alat, APD & 5 Tas) + Tier 2 (5 Mesin & Max Tech Tree) shop with clear tag-benefit badges
- `src/ui/ToastAndMilestone.tsx` — Floating `+Rp` & satirical truck/rejection toasts + Cumulative Milestone modal (`50 kg`, `250 kg`, `1 t`, `5 t`) + Tier 2.5 preview banner
- `src/ui/audio.ts` — Lightweight procedural Web Audio API foley (pickup pop, cash register ching, recoil buzz, truck horn, machine hum) with mute toggle

### Integration & Verification (Coordinator — Task 6)
- `src/App.tsx`, `src/main.tsx` — Wire `GameScene` ↔ `Simulation` ↔ `LocalStoragePersistenceAdapter` ↔ `React HUD`
- Run `pnpm test`, `pnpm lint`, `pnpm build`, verify draw-call/bundle health, commit and push to `ahmedamedfz/slop-trash-maxxing`.

---

## Task Checklist

- [ ] **Task 1: Project Initialization & Shared Contracts** (`package.json`, Vite/TS/Tailwind/ESLint/Vitest, `src/sim/types.ts`, `src/sim/config/*`)
- [ ] **Task 2: GitHub Repo & Cloudflare Pages CI/CD Pipeline** (`gh repo create`, `.github/workflows/ci.yml`, `.github/workflows/deploy-cloudflare-pages.yml`, initial push)
- [ ] **Task 3 (Parallel Subagent — `sim-engineer`):** Implement `src/sim/tagEngine.ts`, `src/sim/engine.ts`, `src/sim/offline.ts`, `src/adapters/*`, and unit tests covering all 5 Review Focus cases
- [ ] **Task 4 (Parallel Subagent — `threejs-artist`):** Implement `src/scene/*` vibrant semi-realism 3D world, deformable mountain, instanced trash, 5 machines, orange truck, player mesh, camera & input
- [ ] **Task 5 (Parallel Subagent — `ui-engineer`):** Implement `src/i18n/*` and `src/ui/*` responsive desktop/mobile HUD, contextual trays, Upgrade Shop, milestone modals, and procedural Web Audio
- [ ] **Task 6 (Coordinator Integration):** Wire `src/App.tsx`, run full test/lint/build verification, push to GitHub, and deliver Cloudflare Pages setup checklist.
