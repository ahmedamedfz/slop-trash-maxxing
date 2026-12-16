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

### 5.1 Camera, Controls, Manual `[F]` Sorting & Meta Feedback
- **Locked Third-Person Chase Camera (Behind Character):**
  - Camera locks behind the player character (`follow/chase camera`) looking over the character's back toward the towering Bantar Gebang trash mounds (gentle horizontal steering/orbit around back with clamped chase pitch `18°`–`48°` and zoom range `6.5`–`14`, never free-roaming diorama).
  - **Back-View Character Design Priority:** Because the camera stays behind the character, facial expressions are deprioritized in favor of a rich, readable back silhouette: traditional woven sun hat (*caping*) / work cap, visibly filling sacks/compartments on the back/waist, equipped APD vest & gloves, hanging sorting hook/magnet, and towed/pushed handcart or motor-cart that physically piles up with colorful cargo.
- **Manual Sorting Mechanic (`[F]` + Scrollable Proximity List — "Needle in a Haystack"):**
  - **Walk-over auto-pickup is DISABLED.** Picking trash is an intentional manual act using **`[F]`** (desktop) or tapping the highlighted row (mobile).
  - When near trash heaps, a **Spatial vertical loot list** (Genshin Impact style) floats to the right of the character showing **ALL** nearby trash items returned by pure-TS `getNearbyTrashItems(state, x, z, radius)`.
  - **Critical Friction Rule:** Unpickable/locked/hazardous/bag-full items **MUST remain visible in the list** (never auto-filtered out), rendered dimmed with lock or hazard (`Sharp`/`Dirty`) badges. Pressing `[F]` on a locked item displays immediate localized feedback (and still triggers `Sharp` stamina injury if unprotected). Early on, players must actively scroll (Mouse Wheel / Arrow Up-Down / mobile swipe-tap) through dozens of locked items to fish out a single clear PET bottle!
  - **QoL Upgrade Synergy:** Upgrading `Pengait Sortir` (Lv.2+) and `Magnet Tangan` elevates eligible pickable items / `Metallic` items to the top of the `[F]` list.
- **Minimalist 2D HUD + Spatial, Diegetic, Themeable & Meta UI:**
  - **Ultra-Minimalist 2D HUD:** Removes all large top metric cards, the static bottom 5-bag bar, and the floating `Toko Upgrade` button. Retains ONLY a compact corner pill for **Rupiah (`Rp`)** + **Compact Progress** (`Total Olah` / `Sisa Gunung` + mini truck countdown) and minimal icon toggles (Language `ID/EN`, Quality, Audio, Pocket Encyclopedia `[B]`, Reset).
  - **Centralized Themeable UI Layer (`src/ui/theme.ts`):** All React/Tailwind presentation tokens (surfaces, borders, colors, typography, keycaps) live in one centralized theme module so future total visual reskins never touch `src/sim/` or `src/scene/`.
  - **Two-Layer Stamina (Cumulative Fatigue + Injury Max Stamina Cap):**
    - `Effective Max Stamina = max(minCap, 100 - fatiguePenalty - injuryPenalty)`.
    - **Cumulative Fatigue:** Picking, carrying load, and walking on trash piles gradually accumulates `fatiguePenalty` (shrinking Effective Max Stamina down to ~35–40%).
    - **Injury Cap Penalty:** Touching `Sharp` waste without `cutproof_gloves` or taking damage while stuck (`Terjeblos`) permanently cuts `Effective Max Stamina` by `-15%` to `-25%` per incident until treated!
    - **Spatial Stamina Arc:** Floating Genshin-style curved SVG arc beside the character clearly renders **grey segments for Fatigue** and **striped-red segments for Injury** alongside live current stamina.
  - **Paid Healing / Rest (`Warung Kopi & Pos P3K`):** Physical diegetic stall near Tempat Singgah / Lapak Loak where players spend in-game Rupiah (`Rp`) on **Es Teh / Kopi + Jamu Tolak Pegal** (clears Fatigue) and **Plester / Obat Merah / Paket P3K** (heals Injury), delivering Tier 1 Indonesian satire (*working without PPE drains your profits into bandages and coffee!*).
  - **Diegetic Waste Encyclopedia (`Buku Catatan Lapangan`):** Physical binder on a podium at Tempat Singgah (`[F]`) + portable pocket book (`[B]` or tiny book icon). Styled as an open field journal with paper texture, 5 colored group tabs, and collection kg stamps — 100% data-driven from `GameConfig` covering the **11-Tag Dictionary** and **23-Item Catalog**.
  - **Meta UI (Character & Screen-Edge Status):** Red pulse edge vignette + recoil shake on `Sharp` injury; grime/sweat droplets + slowed walk cadence when handling `Dirty` without rubber gloves; panting/slouched posture + soft breathing vignette at `0` stamina exhaustion; pulsing struggle prompt when `Terjeblos`.

### 5.2 Pre-Mapped TPA Spatial Layout & Depletable Physical Pile (Zona 1)
All stations occupy pre-mapped structured zones integrated seamlessly into a dense, physically depletable landfill:
1. **Depletable Physical Trash Pile (Verlet + Environment SDF + 3D Spatial Hash Grid + Sleep/Wake):**
   - **No fake brown dirt hills & no black jagged mountain seam:** The active work zone sits directly on flat compacted landfill ground with layered physical trash particles resting on top of each other. Picking items continuously depletes the pile, triggers local mini-avalanches, and can clear all the way down to the bare floor!
   - **Lightweight Physics Architecture (`< 80` draw calls, 60fps mobile/desktop):**
     - *Verlet Point Particles:* Active physical trash nodes act as simple point particles (no heavy rigid-body rotational inertia) with distance/overlap constraints rendered via `THREE.InstancedMesh`.
     - *Environment SDF:* Ground floor, truck lane boundaries, and facility perimeters are evaluated via a lightweight analytical Signed Distance Field so particles never clip into terrain or stalls.
     - *3D Spatial Hash Grid + Sleep/Wake:* Divides the active pile into local 3D cells for O(1) neighbor collision checks; settled particles enter **Sleep (0 CPU)** and local cells **Wake** briefly when the player picks an item, walks across them, or when the Orange Truck dumps fresh waste.
   - **Walkable Pile & "Terjeblos" Struggle QTE:**
     - Player height tracks the local Spatial Grid surface so the scavenger climbs and walks directly atop deep trash piles.
     - Walking across deep/loose pile cells has a chance to trigger **Terjeblos** (foot sinks into trash gap, movement temporarily locked). A spatial prompt beside the character instructs spamming **`[F]` / `[Space]`** (or rapid tap on mobile) to pull free.
     - **Time-Scaled Injury:** Faster escape = smaller `injuryPenalty`; lingering longer — especially in cells containing `Sharp` items — inflicts heavier Max Stamina injury. `Sepatu Boot` and `APD Lengkap` sharply reduce sink chance and injury.
   - **Macro Background Mountain:** Seamless terraced `64×64` Bantar Gebang backdrop with fixed base skirt (zero black seam) that recedes deterministically with `totalClearedKg` and feeds fresh layers as the foreground pile empties.
2. **Jalur Truk Inflow (West Road → Dumping Edge):**
   - Every **90 seconds** (config-driven via `world_tuning`), the vibrant orange **Truk Sampah DKI** drives in along the spline road, tips its bed, wakes local physics cells, spawns a fresh physical burst of Verlet trash particles, adds **+8,000 kg (8 tons)** to the remaining TPA counter, and drives out with a satirical toast.
3. **Lapak Loak "Bang Udin" (South-West — Scrap Dealer & Scale):**
   - Weathered corrugated-metal stall, hanging scale, vibrant blue tarp; stepping onto the scale pad opens `[F]` Selective Sell (`Jual Bersih Saja` / `Jual Semua` / per-group).
4. **Tempat Singgah / Pos Alat & Buku Panduan (South-West/Center — Diegetic Upgrade Hub):**
   - Physical bamboo/corrugated-tin shelter housing **4 physical diegetic racks/bays** (`rack_bags`, `rack_ppe`, `rack_tools`, `rack_carts`) plus the **Podium Buku Ensiklopedia (`book_podium`)** readable via `[F]`.
5. **Warung Kopi & Pos P3K (South-West — Diegetic Paid Healing/Rest Station):**
   - Small wooden roadside hut (`warung_p3k`) with coffee thermos, wooden bench, and red-cross P3K box where players buy Fatigue rest & Injury healing via `[F]`.
6. **Zona Pengolahan Value-Add (East — Tier 2 Structured Machine Slots):**
   Five pre-mapped build pads (`washer`, `composter`, `crusher`, `thrift`, `press_rdf`) with diegetic floating world-space progress & hopper gauges and `[F]` interaction.
7. **Reserved Pad: Pos Pekerja / Bot (South-East — Tier 2.5 Preview):**
   - Physical signpost pad previewing Tier 2.5 worker/bot hiring.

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
  - Holds `GameState`, deterministic `step(state, dt)`, tag evaluator (`evaluatePickup`, `evaluateLapakSell`, `evaluateMachineCompatibility`), proximity query `getNearbyTrashItems(state, x, z, radius)` (returning ALL items in range with `canPick`, `blockReason`, `hazardWarning`, and `sorting_hook`/`hand_magnet` QoL priority), action dispatcher (`PICK_TRASH`, `SELL_AT_LOAK`, `DEPOSIT_MACHINE`, `COLLECT_MACHINE`, `BUY_BAG_UPGRADE`, `BUY_TOOL_UPGRADE`, `BUY_MACHINE_UPGRADE`, `TRIGGER_TRUCK_INFLOW`), and an `ActionBatch` delta log for Phase 2 server validation.
  - Zero imports from `three`, `react`, or browser DOM (enforced via ESLint/TS boundaries).
- **Adapters (`src/adapters/`):**
  - `PersistenceAdapter` (`LocalStoragePersistenceAdapter` in Phase 1; `SupabaseBatchSyncAdapter` in Phase 2).
  - `GameEventHooks` stub for future `GlobalEvent` modifiers and `ImpactCounter`.

---

## 6. Phase 1.5 & Phase 2+ North Star Roadmap (Post-Prototype)

Documented now so Phase 1 lays exact architectural seams; **not implemented in Phase 1**.

### 6.0 Config-Driven Supabase Backend & Separate Developer Control Panel (Active in v2.1)
- **Supabase Live Backend (`ekkjvogdpqzybvmsbmpj`, `ap-southeast-1`):**
  - Tables: `waste_tags`, `waste_items`, `upgrade_routes` (bags/tools/machines/Warung P3K healing), `world_tuning`, `asset_manifest`, `config_versions` (draft/published/archived), and `admin_users` with strict RLS (public read-only for published config & `game-assets` Storage bucket; authenticated admin write).
  - **Architectural Boundary:** `src/sim/` remains 100% pure TypeScript with zero Supabase SDK imports and accepts a validated `GameConfig`. `src/adapters/configLoader.ts` fetches the latest published `GameConfig` from Supabase REST at startup and seamlessly falls back to the local snapshot when offline.
- **Standalone Developer Control Panel (`/Users/ahmadfariz/Projects/antigravity/slop-trash-admin`):**
  - Separate web application built in its own workspace & conversation, featuring Supabase Auth admin login + 4 modules: Waste Catalog & 11-Tag Manager, Upgrade Route & Warung P3K Editor, World & Physics Tuning Studio, and Asset Manager with interactive Three.js `.glb` 3D Previewer.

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
6. **Diegetic Upgrade Hub (Tempat Singgah), Warung P3K, Encyclopedia & Manual `[F]` Sorting:** All personal tool/bag/APD/cart upgrades happen in-world at Tempat Singgah (`rack_bags`, `rack_ppe`, `rack_tools`, `rack_carts`) via `[F]`; paid Fatigue/Injury healing happens at **Warung Kopi & Pos P3K** (`warung_p3k`); the data-driven Waste Encyclopedia is accessible via the physical podium (`book_podium`) or pocket key `[B]`. Trash pickup is strictly manual via `[F]` + scrollable Genshin-style proximity list showing ALL nearby items.
7. **Depletable Verlet/SDF/Spatial-Grid Pile & Terjeblos QTE:** Replaces fake brown dirt hills with real layered `InstancedMesh` Verlet point particles using an analytical Environment SDF + 3D Spatial Hash Grid with Sleep/Wake (0 CPU when settled) and walkable surface height queries, plus time-scaled Terjeblos struggle QTE.
8. **Config-Driven GameConfig + Themeable UI Layer:** `src/sim/` takes a pure validated `GameConfig` loaded from Supabase REST (`src/adapters/configLoader.ts`) with offline local fallback, and all React/Tailwind UI visual tokens live in `src/ui/theme.ts` for easy future reskinning.
7. **Phase 1 `Toxic` / `Skor Lingkungan` Scoping:** All 11 tags live in `src/sim/` from day 1, while `Toxic` spawning & the `Skor Lingkungan` fine meter activate in Phase 1.5 with Group E (`#22 E-Waste` appears as a depth-layer teaser in Phase 1).

### Explicitly Left to the Builder
- Exact procedural mesh geometries, vertex counts, and canvas texture generation details (meeting the vibrant semi-realism palette and `< 80` draw-call budget).
- Exact Rupiah prices, Rp/kg base rates, processing durations, and Tier 1 → Tier 2 cost curve (targeted so a playtester progresses smoothly from bare hands → 4 active group bags → PPE → handcart → all 5 Tier 2 value-add machines → max tool upgrades within a snappy ~15–20 minute prototype session).
- Exact HUD layout styling, Tailwind theme tokens, and icon set.
- Audio implementation (Web Audio API procedural foley vs. small CC0 SFX clips) with mute toggle.
- Deterministic unit test suite for `src/sim/` covering tag gates (`Sharp`, `Dirty`, `Organic`, `Hard`, `Reusable`), 5 group bag separation rules, Lapak Loak acceptance/rejection, machine value multipliers, and truck inflow.


---

## 9. Roadmap Sesi Berikutnya (Minggu Depan): Skala Asli 1,6 km × 1,1 km + HLOD Proxy Mesh

Untuk membuat sistem optimasi & skala TPST Bantar Gebang benar-benar terasa 1:1 seperti dunia nyata tanpa *chunk popping*:

1. **Rescale Peta 1:1 Asli (`1.600 m × 1.100 m`, 110,3 Ha):**
   - Memperbesar seluruh footprint TPST dari `240 m × 160 m` ke ukuran survei topografi aslinya **`1,6 km × 1,1 km`** (`ZONA 1`–`ZONA 5`, jalan angkut antar-zona, koridor 6 fasilitas Barat–Selatan, dan 2 kompleks IPL).
2. **HLOD (Hierarchical Level of Detail) + Proxy Mesh:**
   - **Jarak `0–200 m` dari player (Detail Penuh):** Merender objek sampah 3D individual (`InstancedMesh` per chunk) yang interaktif & bisa dipungut `[F]`.
   - **Jarak `200–500 m` (Transisi / Clustered LOD):** Chunk jauh mulai diringkas secara deterministik (dengan *hysteresis* jarak agar tidak berkedip).
   - **Jarak `> 500 m` (HLOD Proxy Mesh):** Setiap zona/gunung sampah di kejauhan dibungkus menjadi **1 objek *Proxy Mesh* beresolusi rendah** (tekstur tumpukan sampah) sehingga **0 objek sampah kecil perlu digambar** di atas 500 m — memangkas ratusan ribu instance menjadi **1 draw call per gunung jauh**.
3. **Re-Aktivasi & Tuning 6 Toggle Culling dari Admin Panel:**
   - Seluruh 6 toggle culling (`enableFrustumCulling`, `enableOcclusionCulling`, `enableDistanceCulling`, `enableBackfaceCulling`, `enablePhysicsCulling`, `enableTickThrottling`) saat ini diset **`false` (OFF by default)** di kode, Supabase `world_tuning`, dan Admin Panel (`slop-trash-admin`) agar bebas glitch sambil menunggu arsitektur HLOD minggu depan.
