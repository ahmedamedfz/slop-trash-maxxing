# Design Document: Bantar Gebang Trash Tycoon (Working Title: `slop-trash-maxxing`)

- **Date:** 2026-12-15
- **Status:** Ready for User Approval (Builder Check v2 Passed)
- **Target Repo:** `/Users/ahmadfariz/Projects/antigravity/slop-trash-maxxing`
- **Delivery Strategy:** Phased —
  - **Phase 1 (Core Gameplay Prototype — Tier 1 & Tier 2, Client-Only Three.js):** Full **11-Tag Data-Driven Engine** with all **23 Solid Waste Items** registered in schema; **10 representative items (Groups A–D)** actively spawning in-world; full **Tier 1 (Tools, PPE, 5 Group Bags, Manual Sorting)** + **Tier 2 (Value-Adding Processing Machines & Maxed Personal Tech Tree)** + periodic **Orange Truck Inflow** to validate fun factor, semi-realistic vibrant visuals, and 60fps desktop/mobile performance.
  - **Phase 1.5 (Tier 2.5 Expansion):** **Hiring Workers / Bots** (single flexible assignable pool) + activating all remaining **23 waste items** including **Group E (B3, E-Waste, Heavy Residue)** & high-tech neutralizers.
  - **Phase 2 (Full Online Launch — Tier 3–4 + Cloud Backend):** Industrial automation & power grid (Genset → Solar → PLTSa Methane), beating live Truck Inflow, Cloudflare + Supabase infra, Mandatory Login, Batched Server Validation, Capped Offline Progress, Leaderboard, F2P-Friendly Premium Currency + Daily Login + QRIS Modular Adapter, Social Donation Transparency, Multi-Map expansion, and Global Event hooks.

---

## 1. Intent & Why

Two proven web-game trends are converging:
1. **Absurd "Near-Infinite Grind" Games** (cleaning moon dust, digging a massive hole, draining a lake) whose comedy and satisfaction come from starting ridiculously small against an incomprehensibly huge task.
2. **Accessible Browser Freemium Games** monetized with daily-login retention and frictionless Indonesian **QRIS** microtransactions for progress accelerators.

This project fuses both with an urgent **Indonesian social issue**: towering urban waste landfills, starting with **TPA Bantar Gebang (~55,000,000 tons accumulated, ~7,500 tons/day inflow)**. Players start at literal rock bottom — picking up **one single clear plastic bottle with bare hands**, walking it to a local scrap dealer (*Lapak Loak*), and selling it by the kilo. Every realistic, hilariously tedious friction is driven by a clean **11-Tag Attribute System** (`Organic`, `Dirty`, `Sharp`, `Toxic`, `Hard`, `Reusable`, `Metallic`, etc.): touching sharp metal injures bare hands, dirty bottles sell for peanuts until washed, raw organic waste gets rejected by scrap dealers until composted or fed to BSF maggots, and separate bags are required for each waste group.

Once players master their personal tools and gear (**Tier 1**), they unlock value-multiplying processing machines and max out their personal tech tree (**Tier 2**), before finally earning the relief of hiring workers/bots (**Tier 2.5**) and building industrial waste-to-energy plants that outpace Jakarta's daily garbage truck inflow (**Tier 3–4**). Beyond satire and real Indonesian waste facts, the full launch ties QRIS revenue and milestones to transparent real-world donations to Indonesian waste banks (*bank sampah*) and environmental communities.

---

## 2. Goals, Non-Goals, and Anti-Goals

### Goals
- **Tag-Driven Realism & Absurdity:** Let the **11 System Tags** cleanly govern PPE/tool requirements, penalties (`Sharp`, `Dirty`, `Toxic`), buyer acceptance, and machine crafting branches across all **23 Solid Waste Items** without hardcoded one-off hacks.
- **Crystal-Clear Tier Pacing:**
  - **Tier 1:** Unlock all personal picking, sorting, safety (PPE), and carrying tools (5 separate group bags + handcart).
  - **Tier 2:** Multiply output value via processing stations (Washer, Komposter/Maggot, Heavy Crusher, Thrift/Repair, RDF/Press) and max out the personal tool/gear tech tree.
  - **Tier 2.5:** Hire workers/bots to automate hauling & processing.
  - **Tier 3–4:** Industrial power, magnetic/optical sorting, and overcoming live Truck Inflow.
- **Vibrant Semi-Realism in Browser:** Crisp sunlit tropical PBR aesthetic (not dull grey/brown mud) running smoothly on both desktop and mid-range mobile browsers (`< 80` draw calls).
- **Seamless Phase 1 → Phase 2 Architecture:** Keep the simulation headless pure TypeScript (`src/sim/`) so Phase 1 runs 100% locally while Phase 2 shares the exact same rules into Cloudflare Workers for server-side anti-cheat and offline calculation.
- **Bilingual & Socially Pointed from Day 1:** Default Bahasa Indonesia with live English toggle (`i18n`), weaving real Indonesian waste crisis statistics into satirical milestones and loading tips.

### Non-Goals (Phase 1 Prototype)
- No workers/bots yet (deferred cleanly to **Tier 2.5 / Phase 1.5** so Phase 1 nails the manual tool + value-processing loop first).
- No Group E active spawning/machines yet (schema-registered in Phase 1 with a depth-layer visual teaser; activated in Phase 1.5).
- No backend server, Supabase Auth/DB, live QRIS checkout, or online Leaderboard yet (Phase 2).
- No real-time multiplayer / shared world sync (Pure Solo + Leaderboard by design) and no freeform Factorio manual belt grids (facilities live in structured TPA zones).

### Anti-Goals (Failure Conditions Even If Code Works)
- **Muddy/Depressing Visuals:** Low-contrast grey/brown mud violates the *vibrant semi-realism* mandate.
- **Mobile Lag / Draw-Call Explosion:** Uninstanced trash props or heavy unoptimized meshes dropping mobile browsers below playable FPS.
- **Pay-to-Win Paywalls (Phase 2):** Locking any core tool, machine, map, or tier behind real money.
- **Punishing Offline Inflow (Phase 2):** Letting trucks bury the player's TPA while offline.

---

## 3. Architectural Approaches Considered

| Approach | Description | Trade-offs |
| :--- | :--- | :--- |
| **A. Headless TS Simulation Core + Vanilla Three.js + React/Tailwind HUD (Selected)** | Pure TypeScript simulation (`src/sim`) with zero DOM/Three.js dependencies; Vanilla Three.js renderer (`src/scene`) driving `InstancedMesh`, pooling, and custom shaders at 60fps; lightweight React + Tailwind overlay (`src/ui`) for HUD, dialogs, and upgrade panels. | **Pros:** Maximum mobile FPS (no React overhead in render loop), deterministic simulation rules directly reusable in Cloudflare Workers (Phase 2 anti-cheat & offline calc), clean `PersistenceAdapter` swap (`LocalStorage` → `Supabase`). **Cons:** Requires a thin state/event bridge between `sim`, `scene`, and `ui`. |
| **B. React Three Fiber (R3F) + Zustand** | Declarative 3D scene components in React (`@react-three/fiber`, `@react-three/drei`) with Zustand store. | **Pros:** Fast initial prototyping and rich helper ecosystem. **Cons:** Instanced dynamic props/crowds and terrain deformation still force imperative `useFrame` code to avoid GC spikes; tighter React coupling makes sharing simulation logic with Workers awkward. |
| **C. Vanilla Three.js + Full ECS (`bitECS` / `Miniplex`)** | Typed-array Entity-Component-System from line 1. | **Pros:** Extreme CPU throughput for tens of thousands of entities. **Cons:** Over-engineered for validating Tier 1–2 fun factor; complicates JSON state serialization for server sync. |

**Selected Decision:** **Approach A** (User-approved).

---

## 4. Core Domain Model: 11 System Tags & 23 Solid Waste Items

All waste items, tags, penalties, tool gates, and machine processing recipes are defined declaratively in `src/sim/config/` using a **Two-Layer Rule Engine**:
- **Layer 1 — Tag Engine (`evaluateTags`):** The 11 tags are authoritative for PPE/tool gates (`Sharp`, `Dirty`, `Toxic`, `Metallic`), penalties (`-60% Dirty` at Lapak Loak, `Sharp` stamina injury, `Toxic` environmental score), default Lapak Loak eligibility (`Recyclable && !Toxic`), and station-level tag constraints (`requireAny` / `excludeTags`).
- **Layer 2 — Declarative `recipes[]` per Item:** Each item in `wasteCatalog.ts` declares its exact valid `(machineId → outputId, rpPerKgMultiplier, durationSec, optional chainToMachineId)` recipes. `evaluateMachineCompatibility(item, machine)` checks both Layer 1 tag constraints and Layer 2 recipe availability — preventing unintended matches (e.g., `#15 Kaleng Aluminium` won't enter `Lapak Thrift` despite being `Reusable`, and `#16 Besi Tua` routes to `Heavy Crusher` rather than `Press/RDF`) while keeping unit tests strictly tag-validated for all 23 items.

### 4.1 The 11 System Attributes (Tags)

| # | Tag ID | Meaning | Gameplay Mechanics (Requirements, Penalties & Branching) |
| :-: | :--- | :--- | :--- |
| 1 | `Organic` | Biodegradable matter | Rejected raw at basic Lapak Loak (unless also `Recyclable` like dry cardboard); accepted by **Komposter** & **Kandang Maggot BSF** (provided not `Toxic`). |
| 2 | `Combustible` | Burnable / fuel potential | Eligible for **RDF / Briquette Press** (Tier 2) and **Incinerator / PLTSa** (Tier 3–4). |
| 3 | `Recyclable` | Meltable / shreddable raw feedstock | Accepted directly at **Lapak Loak** (subject to `Dirty` penalty if unwashed) and eligible for value-boosting crushing/shredding/smelting. |
| 4 | `Reusable` | Cleanable / repairable into secondhand goods | Eligible for **Lapak Thrift / Meja Servis** for high-margin resale. |
| 5 | `Dirty` | Grimy, sticky, or contaminated | Applies **sell-value penalty (-60%)** if sold unwashed; requires **Sarung Tangan Karet** for penalty-free handling; **Washer** strips the `Dirty` tag to unlock full/bonus value. |
| 6 | `Sharp` | Jagged edges / laceration hazard | Picking without **Sarung Tangan Anti-Sayat + Sepatu Boot** deals **stamina injury** (and blocks bare-hand pickup or slows player; damages unprotected conveyors in Tier 3–4). |
| 7 | `Toxic` | Hazardous chemicals / heavy metals | Requires **Masker Respirator / APD** to handle safely; leaving `Toxic` piles uncollected/unneutralized degrades **Skor Lingkungan** (environmental penalty/fine); requires Neutralizer or High-Heat Incinerator (Phase 1.5 / Tier 3–4). |
| 8 | `Metallic` | Contains ferrous/non-ferrous metal | Fast-turnaround scrap value; boosted pickup speed with **Magnet Tangan** (Tier 1–2) and auto-pulled by **Magnetic Separator** (Tier 3–4). |
| 9 | `Precious` | Rare/high-value elements (gold, copper, lithium) | High-margin extraction targets in Group E (`Baterai`, `Neon`, `E-Waste`) for Phase 1.5 / Tier 3–4. |
| 10 | `Hard` | Dense / rigid material | Cannot be hand-broken; requires **Heavy Crusher** to process into high-value forms (e.g., bone meal, crushed glass, scrap steel feedstock). |
| 11 | `Synthetic` | Dense polymer / non-biodegradable | Cannot be composted; routes into washing, shredding/extrusion, RDF/paving blocks, or high-heat incineration. |

### 4.2 Master Catalog: 23 Solid Waste Items (5 Groups)

All **23 items** exist in `src/sim/config/wasteCatalog.ts` from day 1. Each item carries `group` (`A`–`E`), `tags[]`, `unitWeightKg`, `baseRawRpPerKg`, `recipes[]`, and `enabledInPhase1` (`true` for the **10 curated Phase 1 items**, `false` for the remaining 13 activated in Phase 1.5).

#### Group A: Organik & Kayu (`bag_organic` — Ember/Tas Organik & Kayu)
| # | Item (ID / EN) | Tags | Phase 1 Active? | Processing Branches (Value-Add) |
| :-: | :--- | :--- | :-: | :--- |
| 1 | **Sisa Sayur & Buah** / Fruit & Veg Scraps | `Organic` | **Yes** | Kompos dasar (fast) · Pakan Maggot BSF (high value) |
| 2 | **Tulang & Cangkang Keras** / Bones & Hard Shells | `Organic`, `Hard` | **Yes** | Heavy Crusher → Tepung Tulang (pupuk kalsium mahal) |
| 3 | **Daun Kering & Ranting** / Dry Leaves & Twigs | `Organic`, `Combustible` | Phase 1.5 | Kompos karbon · Briket biomassa |
| 4 | **Kayu Palet / Furnitur Rusak** / Scrap Wood & Pallets | `Organic`, `Combustible`, `Reusable`, `Hard` | Phase 1.5 | Meja Servis (mebel bekas) · Crusher (serbuk kayu) · Bakar |

#### Group B: Kertas & Tekstil (`bag_paper_textile` — Tas Kertas & Tekstil)
| # | Item (ID / EN) | Tags | Phase 1 Active? | Processing Branches (Value-Add) |
| :-: | :--- | :--- | :-: | :--- |
| 5 | **Kardus Kering** / Dry Cardboard | `Recyclable`, `Organic`, `Combustible` | **Yes** | Loak langsung (stabil) · Press/Pulp (lebih mahal) · Campuran Kompos |
| 6 | **Kertas Kotor / Bungkus Nasi** / Soiled Food Paper | `Organic`, `Combustible`, `Dirty` | Phase 1.5 | Tidak laku loak kertas → Kompos · RDF/Bakar |
| 7 | **Pakaian Bekas Layak** / Wearable Used Clothes | `Reusable`, `Combustible`, `Dirty` *(needs wash for peak Thrift price)* | **Yes** | Lapak Thrift langsung (harga dasar) · **Washer → Lapak Thrift** (harga jual tinggi!) |
| 8 | **Kain Perca / Sepatu Rusak** / Scrap Fabric & Torn Shoes | `Synthetic`, `Combustible`, `Recyclable` | Phase 1.5 | Tenun keset/benang · RDF |

#### Group C: Plastik & Polimer (`bag_plastic` — Karung Plastik & Polimer)
| # | Item (ID / EN) | Tags | Phase 1 Active? | Processing Branches (Value-Add) |
| :-: | :--- | :--- | :-: | :--- |
| 9 | **Botol Plastik Bening (PET)** / Clear PET Bottle | `Recyclable`, `Synthetic`, `Combustible` | **Yes (Starter!)** | Loak langsung (tangan kosong!) · Cacah/Bijih Plastik Murni (nilai tinggi) |
| 10 | **Botol Plastik Kotor / Labelan** / Dirty Labeled Bottle | `Recyclable`, `Synthetic`, `Combustible`, `Dirty` | **Yes** | Loak langsung (-60% penalti!) · **Washer** → PET Bersih (nilai penuh/tinggi) |
| 11 | **Ember / Plastik Keras (HDPE)** / Hard Plastic Bucket | `Recyclable`, `Synthetic`, `Hard`, `Reusable` | Phase 1.5 | Meja Servis (ember tambalan) · Crusher (biji plastik tebal) |
| 12 | **Kemasan Sachet (Kopi/Mi)** / Multilayer Sachet | `Synthetic`, `Combustible`, `Dirty` | **Yes** | Ditolak loak biasa → **Washer / Press RDF** → Bahan bakar RDF / Paving Block Plastik |
| 13 | **Styrofoam** / Expanded Polystyrene | `Synthetic`, `Combustible`, `Toxic` *(low-temp burn)* | Phase 1.5 | Pelebur khusus → Lem industri / campuran batako ringan |
| 14 | **Ban Bekas / Karet** / Used Tires & Rubber | `Synthetic`, `Combustible`, `Reusable`, `Hard` | Phase 1.5 | Kerajinan pot/kursi taman · Crusher → Aspal karet |

#### Group D: Logam & Kaca (`bag_metal_glass` — Wadah Logam & Kaca)
| # | Item (ID / EN) | Tags | Phase 1 Active? | Processing Branches (Value-Add) |
| :-: | :--- | :--- | :-: | :--- |
| 15 | **Kaleng Aluminium** / Aluminum Can | `Recyclable`, `Metallic`, `Reusable` | **Yes** | Loak cepat (perputaran uang cepat) · Press/Leleh Ingot Aluminium (nilai tinggi) |
| 16 | **Besi Tua / Paku Karatan** / Rusty Scrap Iron & Nails | `Recyclable`, `Metallic`, `Hard`, `Sharp` | **Yes** | Wajib anti-sayat → Loak · Heavy Crusher → Serpihan/Ingot Baja *(jual Rp tinggi di Fase 1; bahan crafting mesin di Fase 2)* |
| 17 | **Kaleng Cat / Aerosol Bekas** / Aerosol & Paint Cans | `Metallic`, `Toxic`, `Hard` | Phase 1.5 | Netralisasi ruang khusus → Peleburan logam |
| 18 | **Botol Kaca Utuh** / Intact Glass Bottle | `Reusable`, `Recyclable`, `Hard` | Phase 1.5 | Washer → Botol isi ulang (jual mahal) |
| 19 | **Pecahan Kaca / Beling** / Broken Glass Shards | `Recyclable`, `Sharp`, `Hard` | **Yes** | Wajib anti-sayat → Crusher → Kulit kaca / bahan fiberglass |

#### Group E: B3, Elektronik, & Residu Berat (`bag_hazmat` — Kontainer B3 & Elektronik)
| # | Item (ID / EN) | Tags | Phase 1 Active? | Processing Branches (Value-Add) |
| :-: | :--- | :--- | :-: | :--- |
| 20 | **Baterai Bekas** / Used Batteries | `Toxic`, `Metallic`, `Precious` | Phase 1.5 | Pemisah kimia → Ekstraksi Litium/Seng |
| 21 | **Lampu Neon / Bohlam** / Fluorescent Tubes & Bulbs | `Toxic`, `Sharp`, `Precious` | Phase 1.5 | Netralisasi merkuri → Logam langka |
| 22 | **HP / Elektronik Rusak (E-Waste)** / Broken Electronics | `Precious`, `Toxic`, `Metallic`, `Reusable`, `Synthetic` | *Depth Teaser in P1* · Active P1.5 | Meja Servis (elektronik bekas mahal) · Ekstraksi Emas & Tembaga |
| 23 | **Popok / Residu Medis** / Diapers & Medical Residue | `Synthetic`, `Dirty`, `Toxic` | Phase 1.5 | High-Heat Incinerator → Abu netral + Listrik |

---

## 5. Phase 1 Detailed Specification (Core Gameplay Prototype — Tier 1 & Tier 2)

Phase 1 delivers a complete, playable, polished, client-only 3D prototype of **TPA Bantar Gebang (Zona 1)** covering **Tier 1 (All Personal Tools, PPE & 5 Separate Group Bags)** and **Tier 2 (Value-Adding Processing Machines & Maxed Tool Tech Tree)** plus periodic **Orange Truck Inflow**.

### 5.1 Camera, Controls & Stamina
- **Zoomable 3D Diorama / Third-Person Camera:**
  - Smooth orbit/pan/zoom camera following the player by default (with optional free-pan to inspect facilities and a 1-tap "Recenter" button).
  - Zooms from close third-person (tiny scavenger vs. colossal mountain) to wide Zona 1 overview.
  - Pitch clamped (`20°`–`75°`) so the camera never clips under terrain.
- **Desktop + Mobile Input:**
  - `Tap/Click-to-Move` on terrain, trash items, or facility pads + automatic trash pickup on contact.
  - Full `WASD` / Arrow keys support on desktop (with optional mobile virtual thumbstick toggle).
  - **Upgrade Shop Access:** Always accessible via a dedicated HUD Shop button (decoupled from the Lapak Loak selling pad so upgrading never accidentally triggers a sell).
- **Stamina & Tag Penalty Feedback (Hazard-Driven, No Consumables in Phase 1):**
  - Player has a lightweight **Stamina** bar that regenerates automatically when walking/resting (no consumable shop/items in Phase 1).
  - Standard pickups of unlocked safe items cost minimal stamina; picking a `Sharp` item without `cutproof_gloves` deals a sharp stamina hit + comedic recoil animation + clear localized hint (*"Aduh kena beling/paku! Beli Sarung Tangan Anti-Sayat dulu!"*). Picking `Dirty` items without `rubber_gloves` increases stamina drain and slows walking speed slightly.
  - At `0` stamina, the character briefly pauses/slows (~2 seconds) while stamina recovers rapidly (never hard-locks the player). Max Tier 2 gear (`APD Lengkap`) eliminates all tag-induced stamina drain and boosts recovery.
  - Selling `Dirty` items directly at Lapak Loak shows the visible `-60% Kotor` deduction to strongly incentivize building the **Washer**.

### 5.2 Pre-Mapped TPA Spatial Layout (Zona 1)
All stations occupy pre-mapped structured slots so the player focuses on absurd management, sorting, and value-processing rather than manual grid laying:
1. **Kaki Gunung Bantar Gebang (North/Back — Deformable Mountain):**
   - Towering landfill silhouette representing **55,000,000 tons**.
   - **Deterministic Excavation Heightfield:** A `64×64` excavation-face heightmap recedes smoothly as a magnified visual function of monotonic `totalClearedKg` (visibly carving the slope during early play while the HUD honestly displays the absurd real percentage like `0.00000002%`). Individual clickable trash props spawn along the foot-slope across the 10 Phase 1 active items and disappear immediately at their exact `(x, z)` pickup location. Deeper `totalClearedKg` thresholds reveal subtle strata color transitions and glinting **#22 E-Waste** depth teaser props (*"Elektronik terkubur! Butuh Kontainer B3 & APD di update berikutnya!"*). Because heightfield recession is derived purely from `totalClearedKg`, truck dumps never re-bury exposed strata and Phase 2 requires zero heightmap blob storage in Postgres.
2. **Jalur Truk Inflow (West Road → Dumping Edge):**
   - Every **90 seconds** (tunable config), a bright orange **Truk Sampah DKI** drives in along a spline road, tips its bed, spawns a fresh visual burst of pickable surface trash props, adds **+8,000 kg (8 tons)** to the remaining TPA tonnage counter, and drives out with a satirical toast (*"Truk Oranye #04 baru menurunkan 8 ton sampah segar!"*).
   - **Anti-Frustration Metric Split:** HUD clearly separates:
     - **Total Kamu Olah:** Strictly monotonically increasing (kg → ton).
     - **Sisa Gunung Bantar Gebang:** Live ~55,000,000-ton counter.
     - **Laju Net TPA:** Live inflow vs. player clearing rate. In **Phase 1 (Tier 1–2)**, `Laju Net TPA` intentionally stays **net-negative**, motivating players toward Tier 2.5 (Workers/Bots) and Tier 3–4 (Industrial Automation).
3. **Lapak Loak "Bang Udin" (South-West — Scrap Dealer & Scale):**
   - Weathered corrugated-metal stall, hanging/floor scale (*timbangan*), vibrant blue tarp.
   - **Tag-Driven Buying Rules:**
     - **Accepts:** Any item carrying `Recyclable` (pays full `baseRawRpPerKg` if clean; applies `-60%` penalty if `Dirty`!).
     - **Rejects:** Pure `Organic` (e.g. `Sisa Sayur`, `Tulang`), pure `Synthetic+Dirty` (`Kemasan Sachet`), and `Reusable` clothes (`Pakaian Bekas`) — showing a funny localized explanation pointing the player to the exact Tier 2 machine needed!
   - **Smart Selective Sell Tray (Prevents Accidental `-60%` Dumps):**
     - Before the Washer is unlocked, stepping onto the Lapak scale pad auto-sells eligible starter scrap smoothly (or 1-tap `Timbang & Jual`) so minute 1 feels ultra-snappy.
     - Once carrying mixed/branchable items (e.g., `Dirty` bottles you intend to wash or `Kardus` for Press), stepping onto the pad opens a compact contextual bottom tray with **`Jual Bersih Saja (+Rp)`** (skips `Dirty` items), **`Jual Semua (+Rp)`**, and per-group quick-sell pills.
   - Pays per kilogram in in-game currency (**Rupiah Loak / `Rp`**) with floating "+Rp" popups and scale animation. All Phase 1 upgrades cost **pure Rupiah (`Rp`)**.
4. **Zona Pengolahan Value-Add (East — Tier 2 Structured Machine Slots):**
   Five clearly marked build pads (locked signposts until unlocked in Tier 2). Stepping onto a machine pad opens a 1-tap **`Masukkan Item Cocok (N)`** contextual pill (or auto-deposits when only one matching group is carried and unambiguous), never touching incompatible bags. All stations **auto-sell finished outputs directly at the machine** (instant payout on cycle completion or 1-tap collect on output pad, floating `+Rp` — no extra player bag needed for processed goods):
   - **Slot 1: Washer (Mesin Cuci Sampah — Generalized Cleaning & Optional Auto-Chain):** Accepts any `Dirty` item (`#10 Botol Kotor`, `#12 Sachet`, `#7 Pakaian Bekas`). Strips `Dirty` on cycle finish:
     - If the item's downstream specialist station (`Press/RDF` for `#10`/`#12`, `Lapak Thrift` for `#7`) is **NOT yet unlocked**, Washer **auto-sells** the cleaned item directly at full clean value (removing the `-60%` penalty; `#12 Sachet` pays a modest washed-plastic rate).
     - Once the downstream specialist station **IS unlocked**, Washer automatically forwards cleaned items into that station's input hopper via a single generalized `chainToMachineId` recipe link (zero extra manual carrying!) to earn the peak washed + processed payout!
   - **Slot 2: Komposter Drum & Kandang Maggot BSF:** Accepts `Organic` (excluding `Toxic` & `Hard`; e.g., `#1 Sisa Sayur`, optional `#5 Kardus`): player selects mode between fast **Kompos** and higher-margin **Maggot Kering**.
   - **Slot 3: Heavy Crusher (Mesin Penghancur Berat):** Accepts `Hard` items (`#2 Tulang` → **Tepung Tulang**, `#16 Besi Tua` → **Serpihan/Ingot Baja**, `#19 Beling` → **Kulit Kaca/Fiberglass**) for dramatic Rupiah multipliers! *(In Phase 2 Tier 3–4, Steel Ingots also serve as industrial crafting feedstock; in Phase 1 they auto-sell for pure Rp.)*
   - **Slot 4: Lapak Thrift / Meja Servis:** Accepts `Reusable` items with Thrift/Repair recipes (`#7 Pakaian Bekas Layak` — accepted directly at base Thrift price, or via Washer chain for premium clean Thrift price; plus future `#4 Kayu`, `#11 Ember`, `#18 Botol Kaca`, `#22 E-Waste`).
   - **Slot 5: Press & Pencacah RDF/Biji Plastik:** Accepts items with Press/Shredder recipes (`#9 Botol PET Bening` & washed `#10` → **Bijih Plastik Murni**, `#12 Sachet` — directly or via Washer chain → **Briket RDF / Paving Block**, `#5 Kardus` → **Bal Pulp**, `#15 Kaleng Aluminium` → **Bal/Ingot Aluminium**) for peak Tier 2 value!
5. **Reserved Pad: Pos Pekerja / Bot (South-East — Locked Preview in Phase 1, Active in Tier 2.5):**
   - Visible as a "Segera Hadir — Tier 2.5: Rekrut Pekerja & Bot" signpost pad so players see the spatial footprint and progression arc ahead.

### 5.3 Exact Tier 1 → Tier 2 Progression Ladder

#### Tier 1 — Penguasaan Alat, APD & 5 Tas Kelompok (Manual Mastery)
1. **Start (Level 0):** Bare hands, carry capacity `1`, eligible ONLY for `#9 Botol Plastik Bening (PET)`. Walk to Lapak Loak → weigh & sell per kilo!
2. **Tas/Wadah Terpisah per Kelompok (4 active in Phase 1 + 1 preview for Group E):**
   - `bag_plastic` (Karung Plastik — Group C): unlocks carrying `2` → upgrades step-by-step `2 → 4 → 6 → 8 → 10`.
   - `bag_paper_textile` (Tas Kertas & Tekstil — Group B): separate compartment (`2 → 10`).
   - `bag_organic` (Ember/Tas Organik — Group A): waterproof separate compartment (`2 → 10`).
   - `bag_metal_glass` (Wadah Logam & Kaca — Group D): reinforced separate compartment (`2 → 10`).
   - *(Schema-ready `bag_hazmat` for Group E in Phase 1.5.)*
3. **Personal PPE & Manual Tools (Tag Unlocks):**
   - **Sarung Tangan Karet (`rubber_gloves`):** Removes handling drag on `Dirty` & `Organic` items.
   - **Sarung Tangan Anti-Sayat (`cutproof_gloves`) + Sepatu Boot (`safety_boots`):** Safely pick `Sharp` items (`Besi Tua`, `Beling`) without stamina injury + `+25%` walking speed on trash slopes.
   - **Pengait Sortir (`sorting_hook`):** Faster pickup cadence & wider pickup reach.
   - **Magnet Tangan (`hand_magnet`):** Bonus pickup speed & auto-pull radius for `Metallic` items (`Kaleng Aluminium`, `Besi Tua`).
   - **Gerobak Dorong (`handcart`):** Multiplies capacity across all unlocked group bags (`×2.5`) & adds visible pushcart behind character.

#### Tier 2 — Value-Add Processing & Maxing the Tool Tech Tree
1. **Unlock & Upgrade the 5 Value-Add Stations** (Washer, Komposter/Maggot BSF, Heavy Crusher, Lapak Thrift/Servis, Press/RDF/Cacah): each upgradable across **Lv.1 → Lv.5** (processing speed, hopper capacity, and output Rp multiplier).
2. **Branching Choice Gameplay:** Items with multiple tags let players choose their profit strategy (e.g., sell `Kardus Kering` quick at Loak vs. compress at Press/Pulp vs. mix into Komposter; sell `Botol Kotor` cheap raw vs. wash first in `Washer` → shred into `Bijih Plastik` for 5× total payout!).
3. **Max Out Personal Tool Tech Tree:**
   - Upgrade each of the 4 active Group Bags to **Lv.Max** (capacity `25` per group before vehicle multiplier).
   - Upgrade **Gerobak Dorong → Becak Sampah / Gerobak Motor** (`×5` carry multiplier + `+50%` speed).
   - Upgrade **Magnet Tangan Pro**, **Pengait Sortir Pro**, **APD Lengkap** (stamina drain eliminated, rapid multi-item pickup sweep).
4. **Phase 1 Cumulative Milestone Celebrations:**
   - Celebrate hitting **50 kg**, **250 kg**, **1 ton**, and **5 tons** cleared with satirical real-world Indonesian waste comparison facts (e.g., *"Kamu baru mengolah 1 ton = setara 11 detik sampah harian Jakarta!"*), plus an end-of-Tier-2 preview banner teasing **Tier 2.5 (Rekrut Bot/Pekerja)** while allowing unlimited continued play.

### 5.4 Art Direction (Semi-Realism Vibrant) & 3D Performance Budget
- **Visual Style:** Sunlit stylized-PBR semi-realism — warm tropical directional sun (`#FFF3D6`), sky-ground hemisphere fill (`#87CEEB` / `#A67B5B`), soft warm atmospheric perspective haze, ACES Filmic tone mapping. Strong color coding per waste group so players read all 10+ waste types at a glance even on small phone screens:
  - Group A (`Organic`): fresh leafy greens & warm ivory bone accents.
  - Group B (`Paper/Textile`): warm kraft ochre & bright thrifted fabrics.
  - Group C (`Plastic`): vivid translucent sky-blue/emerald PET, glossy colorful sachets.
  - Group D (`Metal/Glass`): gleaming silver/red aluminum cans, rusty iron, sparkling glass shards.
  - Landmarks: DKI signature orange garbage truck (`#FF6B1A`), electric blue Lapak tarps, clean metallic/industrial vibrant accents on Tier 2 machines.
- **Hybrid Asset Pipeline (`AssetRegistry` & Animation Contract):**
  - Every 3D entity maps to an `AssetManifest` slot supporting `{ type: 'procedural' | 'glb', url?: string }`.
  - Phase 1 ships with crafted multi-part procedural stylized-PBR geometries + procedurally generated canvas PBR textures (albedo, roughness, bump) so the prototype looks cohesive on day 1 with zero external blocking assets.
  - **`.glb` Upgrade Animation Contract:**
    - **Instanced Crowds (Trash Props & Future Tier 2.5/Phase 2 Bots):** Strictly **rigid multi-part meshes** rendered via `THREE.InstancedMesh` sub-parts and transform-animated in `src/scene/` (never `SkinnedMesh`), guaranteeing drop-in `.glb` upgrades from Cloudflare R2 keep draw calls `< 80` on mobile.
    - **Single Hero Entities (Player Character, Orange Garbage Truck, Machines):** Support full hierarchical or skeletal `AnimationMixer` `.glb` upgrades (Draco + WebP/KTX2 compressed).
- **Client Performance Budget:**
  - `< 80` total draw calls; `renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))`.
  - Zero per-frame heap allocations in the update/render loop (preallocated `Matrix4`/`Vector3`/`Color` scratch objects & object pools).
  - Quality preset toggle (`Low / Medium / High`) adjusting shadow map resolution, DPR cap, and decorative mountain clutter density.

### 5.5 Bilingual Support (`i18n`) & Architecture Seams
- **i18n:** `src/i18n/id.ts` (default) & `src/i18n/en.ts` toggleable live in HUD, including curated real Indonesian waste facts on loading/milestone screens.
- **Pure Simulation Core (`src/sim/`):**
  - Holds `GameState`, deterministic `step(state, dt)`, tag evaluator (`evaluatePickup`, `evaluateSell`, `evaluateMachineCompatibility`), action dispatcher (`PICK_TRASH`, `SELL_AT_LOAK`, `DEPOSIT_MACHINE`, `COLLECT_MACHINE`, `BUY_UPGRADE`, `TRIGGER_TRUCK_INFLOW`), and an `ActionBatch` delta log for Phase 2 server validation.
  - Zero imports from `three`, `react`, or browser DOM (enforced via ESLint/TS boundaries).
- **Adapters (`src/adapters/`):**
  - `PersistenceAdapter` (`LocalStoragePersistenceAdapter` in Phase 1; `SupabaseBatchSyncAdapter` in Phase 2).
  - `GameEventHooks` stub for future `GlobalEvent` modifiers and `ImpactCounter`.

---

## 6. Phase 1.5 & Phase 2+ North Star Roadmap (Post-Prototype)

Documented now so Phase 1 lays exact architectural seams; **not implemented in Phase 1**.

### 6.1 Phase 1.5 — Tier 2.5 (Workers/Bots) & Full 23-Item Activation
- **Pos Pekerja / Bot (Single Flexible Pool):** Hire general-purpose workers/bots (up to 30 in Tier 2.5) and freely assign them across unlocked roles (`Loak`, `Washer`, `Komposter`, `Maggot`, `Crusher`, `Thrift`, `Press/RDF`) via the Pos panel. Point-to-point instanced locomotion with visible carried cargo and stamina/battery recharge cycles (tap-to-nudge + battery upgrades).
- **Activate Remaining 13 Waste Items (Full 23-Item Catalog):** Flip `enabledInPhase1` items on across Groups A–D plus unlock **Group E (`bag_hazmat`)**: `Baterai Bekas`, `Lampu Neon`, `HP / Elektronik Rusak`, `Popok / Residu Medis` along with **Masker Respirator/APD**, **Skor Lingkungan** penalty system for lingering `Toxic` waste, **Ruang Netralisasi B3**, **Meja Bongkar E-Waste**, and **High-Heat Incinerator**.

### 6.2 Phase 2 — Tier 3–4 Industrial Scale & Full Online Infrastructure
- **Tier 3–4 Industrial Automation:**
  - Operational Power Chain: **Genset Solar → Panel Surya → PLTSa Gas Metana** (turning buried landfill methane into free electricity).
  - Tag-Powered Industrial Machines: **Magnetic Separator** (auto-pulls `Metallic`), **Optical Sorter Belt**, **Automated Hauling Trucks**, **Technician Bots** (auto-fix jams & recharge batteries).
  - **Tipping-Point Endgame:** Scaling processing throughput past **7,500 tons/day** to flip `Laju Net TPA` positive, plus visual tier-merging beyond `80` visible instanced bots.
- **Free-Tier-First Scalable Cloud Stack:**
  - **Cloudflare Pages** (Frontend SPA, unlimited free bandwidth) + **Cloudflare R2** (Draco/KTX2 `.glb` & audio, zero egress fees).
  - **Cloudflare Workers (Hono + TypeScript)** importing `src/sim/` directly for edge API & QRIS webhooks near Indonesia (100k req/day free, 1-click upgrade $5/mo).
  - **Supabase (Auth + Standard Postgres)** — 50k MAU free, 500MB Postgres free, 1-click Pro upgrade $25/mo, standard portable SQL.
  - **Edge-Cached Leaderboard:** Cached via Cloudflare KV / Cache API (30–60s TTL) to shield Postgres under viral load.
- **Auth, Security & Offline Rules:**
  - **Mandatory Google/Email Login** presented over a live 3D rotating diorama of Bantar Gebang (keeps DB clean of orphan guest rows).
  - **Split Persistence:** Vital progression (Rupiah, Premium Currency ledger, unlocks, tonnage, daily streak, QRIS transactions) on Postgres; local UI/camera/visual debris state in browser storage.
  - **Batched Server Validation:** Gameplay deltas synced every 30–60s (or on major upgrade/sale) and sanity-checked against max physically possible throughput from server-stored gear/machine/bot levels (`src/sim/`).
  - **Capped Offline Progress:** 4–8 hours of automated production calculated server-side on login (extendable via upgrades/boosters); **Truck Inflow pauses while offline**.
- **Monetization, QRIS & Social Impact:**
  - **F2P-Friendly Accelerator + Cosmetics:** Zero hard paywalls; 100% of tools, machines, tiers, and maps earnable free.
  - **Premium Currency:** Earned via Daily Login Streaks & milestones or bought via **QRIS**; spent on temporary boosters (2× speed/payout), instant-finish timers, battery recharge, offline cap extensions, and humorous cosmetics.
  - **Modular `PaymentProvider` Adapter:** Native in-game QRIS modal backed by idempotent, signature-verified webhooks; Sandbox/Mock in dev, targeting personal-KTP-friendly Indonesian gateways (Midtrans Personal / Tripay / Duitku / Mayar), swappable anytime.
  - **Leaderboard Fairness & Social Impact:** F2P badge/filter on Leaderboard + public in-game transparency tracker for real-world donations to Indonesian *bank sampah* & environmental communities.
  - **Multi-Map & Global Events:** Data-driven map expansion (TPA Suwung, TPA Piyungan, Sungai Citarum) + `GlobalEvent` hook table.

---

## 7. Decisions Made by Architect vs. Left to Builder

### Architect Calls (Check While Reviewing)
1. **Default Truck Inflow Interval in Phase 1 (`90 seconds`, +8 tons):** Fast enough to deliver the comedic arrival moment in the first 2 minutes without overwhelming the screen; easily tuned in config.
2. **Deterministic Heightmap Deformation (`totalClearedKg`-Driven):** The `64×64` excavation face recedes smoothly as a deterministic visual function of monotonic `totalClearedKg`, while individual surface props vanish at exact `(x, z)` pickup coordinates and trucks spawn fresh surface debris + increment numeric tonnage. Keeps Phase 2 DB clean and prevents trucks from re-burying exposed strata/teasers.
3. **Rigid Multi-Part `.glb` Contract for Instanced Entities:** Trash props and future Tier 2.5/Phase 2 instanced bots use rigid multi-part `InstancedMesh` transform animation (no `SkinnedMesh`), guaranteeing `< 80` draw calls on mobile when R2 `.glb` upgrades are added; hero entities (player, truck, machines) support `AnimationMixer` `.glb`s.
4. **Two-Layer Tag + Recipe Engine:** Tags govern PPE/tool gates, penalties, default Lapak acceptance, and station tag constraints, while declarative per-item `recipes[]` specify exact station outputs and optional `chainToMachineId` links (`#7 Pakaian Bekas` carries `Dirty` so Washer cleans it before Thrift).
5. **Generalized Washer Auto-Chain + Pure Rupiah in Phase 1:** Washer strips `Dirty` and either auto-sells at clean value (if the downstream station is locked) or auto-forwards cleanly into the unlocked downstream station (`Press/RDF` for `#10`/`#12`, `Lapak Thrift` for `#7`) with zero extra player bags. All Phase 1 upgrades cost **pure Rupiah (`Rp`)** (steel-ingot material crafting deferred to Phase 2 Tier 3–4).
6. **Smart Contextual Sell/Deposit Tray & Hazard-Only Stamina:** Stepping on Lapak Loak offers 1-tap `Jual Bersih Saja` / `Jual Semua` (plus per-group pills) so players don't accidentally dump `Dirty` items at `-60%` once they own a Washer; Upgrade Shop lives in the HUD (separate from the sell pad). Stamina is a self-regenerating hazard bar driven by `Sharp`/`Dirty` PPE penalties — no consumable shop in Phase 1.
7. **Phase 1 `Toxic` / `Skor Lingkungan` Scoping:** All 11 tags live in `src/sim/` from day 1, while `Toxic` spawning & the `Skor Lingkungan` fine meter activate in Phase 1.5 with Group E (`#22 E-Waste` appears as a depth-layer teaser in Phase 1).

### Explicitly Left to the Builder
- Exact procedural mesh geometries, vertex counts, and canvas texture generation details (meeting the vibrant semi-realism palette and `< 80` draw-call budget).
- Exact Rupiah prices, Rp/kg base rates, processing durations, and Tier 1 → Tier 2 cost curve (targeted so a playtester progresses smoothly from bare hands → 4 active group bags → PPE → handcart → all 5 Tier 2 value-add machines → max tool upgrades within a snappy ~15–20 minute prototype session).
- Exact HUD layout styling, Tailwind theme tokens, and icon set.
- Audio implementation (Web Audio API procedural foley vs. small CC0 SFX clips) with mute toggle.
- Deterministic unit test suite for `src/sim/` covering tag gates (`Sharp`, `Dirty`, `Organic`, `Hard`, `Reusable`), 5 group bag separation rules, Lapak Loak acceptance/rejection, machine value multipliers, and truck inflow.
