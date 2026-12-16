export type WasteTag =
  | 'Organic'
  | 'Combustible'
  | 'Recyclable'
  | 'Reusable'
  | 'Dirty'
  | 'Sharp'
  | 'Toxic'
  | 'Metallic'
  | 'Precious'
  | 'Hard'
  | 'Synthetic';

export type WasteGroup = 'A' | 'B' | 'C' | 'D' | 'E';

export type BagId =
  | 'bag_organic'
  | 'bag_paper_textile'
  | 'bag_plastic'
  | 'bag_metal_glass'
  | 'bag_hazmat';

export type ToolId =
  | 'rubber_gloves'
  | 'cutproof_gloves'
  | 'safety_boots'
  | 'sorting_hook'
  | 'hand_magnet'
  | 'handcart'
  | 'motor_cart'
  | 'apd_full';

export type MachineId = 'washer' | 'composter' | 'crusher' | 'thrift' | 'press_rdf';

export type ComposterMode = 'compost' | 'maggot';

export type QualityPreset = 'low' | 'medium' | 'high';

export type Language = 'id' | 'en';

export type ToolRackId = 'rack_bags' | 'rack_ppe' | 'rack_tools' | 'rack_carts';

export type PadId =
  | 'lapak_loak'
  | 'warung_p3k'
  | 'book_podium'
  | 'rack_bags'
  | 'rack_ppe'
  | 'rack_tools'
  | 'rack_carts'
  | 'washer'
  | 'composter'
  | 'crusher'
  | 'thrift'
  | 'press_rdf'
  | 'pos_bot_preview';

export type HealingItemId =
  | 'heal_es_teh'
  | 'heal_kopi_jamu'
  | 'heal_plester'
  | 'heal_p3k_full';

export interface HealingItemDef {
  id: HealingItemId;
  nameId: string;
  nameEn: string;
  descId: string;
  descEn: string;
  costRp: number;
  clearFatigue: number;
  clearInjury: number;
  restoreStamina: number;
  accentHex: string;
}

export interface WasteTagDef {
  id: WasteTag;
  nameId: string;
  nameEn: string;
  descId: string;
  descEn: string;
  penaltyId: string;
  penaltyEn: string;
  counterGearId: string;
  counterGearEn: string;
  machineRuleId: string;
  machineRuleEn: string;
  colorHex: string;
  iconKey: string;
}

export interface WorldTuningConfig {
  truckIntervalSec: number;
  truckDumpTons: number;
  initialMountainKg: number;
  /** Base real seconds per 24 in-game hours at start (shrinks with progression toward minDayDurationSec). */
  baseDayDurationSec?: number;
  /** Minimum real seconds per 24 in-game hours at high progression. */
  minDayDurationSec?: number;
  /** Progression speed factor controlling how quickly 24h cycle accelerates. */
  daySpeedProgressionScale?: number;
  /** Gravity acceleration in m/s^2 (negative, e.g. -38). */
  gravity?: number;
  /** Number of procedural shape variants per waste type (default 4). */
  variantCount?: number;
  /** Minimum random visual/physics size multiplier (default 1.0). */
  sizeScaleMin?: number;
  /** Maximum random visual/physics size multiplier (default 4.0). */
  sizeScaleMax?: number;
  fatiguePerPickup: number;
  fatiguePerMoveMeter: number;
  fatigueMaxCapPenalty: number;
  minEffectiveMaxStamina: number;
  sharpInjuryPenalty: number;
  sharpLockedInjuryPenalty: number;
  maxInjuryPenalty: number;
  sinkTriggerChancePerSec: number;
  sinkMinDepthMeters: number;
  sinkBasePressesNeeded: number;
  sinkInjuryPerSec: number;
  sinkSharpMultiplier: number;
  sinkCooldownSec: number;
  spatialGridCellSize: number;
  verletSubsteps: number;
  particleRadius: number;
  sleepVelocityThreshold: number;
  activePileTargetCount: number;
  /** Culling toggles (all OFF by default — configurable from Admin Control Panel). */
  enableFrustumCulling?: boolean;
  enableOcclusionCulling?: boolean;
  enableDistanceCulling?: boolean;
  enableBackfaceCulling?: boolean;
  enablePhysicsCulling?: boolean;
  enableTickThrottling?: boolean;
  distanceCullRadius?: number;
  physicsCullRadius?: number;
}

export interface WorldClockState {
  dayNumber: number;
  /** 0..24 in-game hours (6.0 = 06:00 sunrise, 12.0 = noon, 18.0 = sunset). */
  timeOfDayHours: number;
  /** Current real seconds required for 1 full 24h in-game cycle (shrinks with progression). */
  currentDayDurationSec: number;
  /** Last real wall-clock timestamp (Date.now()) so 24h cycle keeps running when app is closed. */
  lastWallClockMs: number;
  /** Tier 2 Surprise: Daily Market Surge group receiving bonus Rp/kg at Lapak Loak today. */
  dailySurgeGroup: WasteGroup;
  /** Multiplier (e.g. 1.55 = +55% bonus Rp/kg today). */
  dailySurgeMultiplier: number;
}

export interface AssetOverrideConfig {
  id: string;
  kind: 'procedural' | 'glb';
  animationContract: 'rigid-instanced' | 'hero-mixer';
  publicUrl?: string | null;
  scaleXyz?: [number, number, number];
  offsetXyz?: [number, number, number];
  rotationXyz?: [number, number, number];
}

export interface GameConfig {
  version: number;
  source: 'local' | 'supabase';
  wasteTags: readonly WasteTagDef[];
  wasteItems: readonly WasteItemDef[];
  healingItems: readonly HealingItemDef[];
  worldTuning: WorldTuningConfig;
  assetOverrides: readonly AssetOverrideConfig[];
}

export interface SinkTrapState {
  active: boolean;
  pressesDone: number;
  pressesNeeded: number;
  elapsedSec: number;
  hasSharpInCell: boolean;
  accumulatedInjury: number;
}

export type HazardWarning = 'sharp' | 'dirty' | 'toxic' | null;

export interface NearbyTrashCandidate {
  node: WorldTrashNode;
  item: WasteItemDef;
  distance: number;
  canPick: boolean;
  blockReason?: PickupRejectReason;
  hazardWarning: HazardWarning;
  /** True when elevated by Sorting Hook Pro or Hand Magnet QoL. */
  prioritized: boolean;
}

export interface ProcessingRecipe {
  machineId: MachineId;
  /** Optional sub-mode (e.g. composter 'compost' vs 'maggot'). */
  mode?: ComposterMode;
  outputId: string;
  outputNameId: string;
  outputNameEn: string;
  /** Multiplier applied to baseRawRpPerKg * unitWeightKg. */
  rpMultiplier: number;
  /** Base cycle duration in seconds at machine Lv.1. */
  durationSec: number;
  /** Optional downstream machine auto-forwarding when unlocked (used by Washer). */
  chainToMachineId?: MachineId;
  /** Bonus multiplier applied when arriving washed from Washer. */
  washedSynergyMultiplier?: number;
}

export interface WasteItemDef {
  id: string;
  catalogNumber: number;
  group: WasteGroup;
  bagId: BagId;
  nameId: string;
  nameEn: string;
  encyclopediaId?: string;
  encyclopediaEn?: string;
  tags: readonly WasteTag[];
  unitWeightKg: number;
  baseRawRpPerKg: number;
  spawnWeight?: number;
  enabledInPhase1: boolean;
  /** Visual color hex for procedural stylized-PBR rendering and UI badges. */
  colorHex: string;
  accentHex: string;
  recipes: readonly ProcessingRecipe[];
}

export interface InventoryEntry {
  itemId: string;
  count: number;
  /** Tracked for items cleaned in Washer or clean pickups. */
  washedCount: number;
}

export interface MachineQueueItem {
  itemId: string;
  washed: boolean;
  remainingSec: number;
  totalSec: number;
  recipeOutputId: string;
  payoutRp: number;
  chainToMachineId?: MachineId;
}

export interface MachineState {
  id: MachineId;
  level: number; // 0 = locked, 1..5 = active
  mode?: ComposterMode;
  queue: MachineQueueItem[];
  pendingPayoutRp: number;
  totalProcessedCount: number;
}

export interface WorldTrashNode {
  uid: string;
  itemId: string;
  x: number;
  /** Optional physical resting elevation (managed by Verlet/Spatial Grid in 3D). */
  y?: number;
  z: number;
  rotY: number;
  scale: number;
}

export interface ActionBatchEntry {
  ts: number;
  type: SimAction['type'];
  deltaRp: number;
  deltaKg: number;
}

export interface PlayerState {
  x: number;
  z: number;
  /** Character facing yaw in radians (0 = facing -Z toward the trash mountain). */
  facingYaw?: number;
  targetX: number | null;
  targetZ: number | null;
  stamina: number;
  maxStamina: number;
  /** Cumulative fatigue (0..fatigueMaxCapPenalty), shown as grey cut on Spatial Stamina Arc. */
  fatiguePenalty?: number;
  /** Cumulative injury cap (0..maxInjuryPenalty), shown as red striped cut on Spatial Stamina Arc. */
  injuryPenalty?: number;
  /** Active Terjeblos struggle QTE state, or null when free. */
  sinkTrap?: SinkTrapState | null;
  /** Cooldown seconds before Terjeblos can trigger again. */
  sinkCooldownSec?: number;
  exhaustedTimerSec: number;
  recoilTimerSec: number;
  /** > 0 briefly after touching Dirty waste without rubber gloves (Meta UI). */
  dirtyFeedbackTimerSec?: number;
}

export interface TruckState {
  countdownSec: number;
  intervalSec: number;
  dumpTonPerArrival: number;
  arrivalCount: number;
  activeAnimationSec: number; // > 0 while truck is driving/tipping
}

export interface GameState {
  saveVersion: number;
  rupiah: number;
  totalEarnedRp: number;
  /** Strictly monotonic cleared weight (kg). Drives deterministic mountain recession. */
  totalClearedKg: number;
  /** Live TPA remaining weight in kg (~55,000,000,000 kg = 55M tons). */
  mountainRemainingKg: number;
  /** Rolling cleared kg over recent 60s window for Laju Net TPA calculation. */
  recentClearedSamples: Array<{ t: number; kg: number }>;
  elapsedSec: number;
  /** Stubbed in Phase 1 (activates in Phase 1.5 with Group E Toxic items). */
  environmentScore: number;
  player: PlayerState;
  /** Level per BagId: 0 = locked (bare hands allows 1 plastic bottle), 1..maxLevel. */
  bags: Record<BagId, number>;
  /** Level per ToolId: 0 = locked, 1..maxLevel. */
  tools: Record<ToolId, number>;
  /** Carried items grouped by itemId. */
  inventory: Record<string, InventoryEntry>;
  machines: Record<MachineId, MachineState>;
  worldTrash: WorldTrashNode[];
  truck: TruckState;
  /** Persistent 24-hour day-night cycle & Daily Market Surge state. */
  clock?: WorldClockState;
  claimedMilestonesKg: number[];
  /** Cumulative kg picked per waste itemId for Diegetic Waste Encyclopedia stamps. */
  pickedKgByItem?: Record<string, number>;
  /** Action delta log ready for Phase 2 Cloudflare Workers batched sync. */
  actionBatch: ActionBatchEntry[];
}

export type SimAction =
  | { type: 'PICK_TRASH'; uid: string }
  | { type: 'SELL_AT_LOAK'; mode: 'clean_only' | 'all' | 'group'; group?: WasteGroup }
  | { type: 'DEPOSIT_MACHINE'; machineId: MachineId; itemId?: string }
  | { type: 'COLLECT_MACHINE'; machineId: MachineId }
  | { type: 'SET_COMPOSTER_MODE'; mode: ComposterMode }
  | { type: 'BUY_BAG_UPGRADE'; bagId: BagId }
  | { type: 'BUY_TOOL_UPGRADE'; toolId: ToolId }
  | { type: 'BUY_MACHINE_UPGRADE'; machineId: MachineId }
  | { type: 'BUY_HEALING'; healingId: HealingItemId }
  | { type: 'TRIGGER_SINK_TRAP'; hasSharpInCell: boolean; depthMeters: number }
  | { type: 'STRUGGLE_SINK_TRAP' }
  | { type: 'TRIGGER_TRUCK_INFLOW' }
  | { type: 'SET_PLAYER_POS'; x: number; z: number }
  | { type: 'RESET_SAVE' };

export type SimEvent =
  | { type: 'PICKED_TRASH'; itemId: string; uid: string; kg: number; staminaHit?: number; injuryCapAdded?: number }
  | { type: 'PICKUP_REJECTED'; reason: PickupRejectReason; itemId: string; injuryCapAdded?: number }
  | { type: 'SOLD_AT_LOAK'; rp: number; kg: number; dirtyPenaltyApplied: boolean; rejectedOrganicCount: number }
  | { type: 'DEPOSITED_MACHINE'; machineId: MachineId; count: number }
  | { type: 'MACHINE_PAYOUT'; machineId: MachineId; rp: number; outputNameId: string; outputNameEn: string }
  | { type: 'MACHINE_CHAINED'; from: MachineId; to: MachineId; itemId: string }
  | { type: 'UPGRADE_PURCHASED'; kind: 'bag' | 'tool' | 'machine'; id: string; level: number }
  | { type: 'HEALED'; healingId: HealingItemId; costRp: number; clearedFatigue: number; clearedInjury: number }
  | { type: 'SINK_TRAPPED'; hasSharpInCell: boolean; pressesNeeded: number }
  | { type: 'SINK_ESCAPED'; totalInjuryAdded: number }
  | { type: 'TRUCK_ARRIVED'; arrivalCount: number; tonsAdded: number }
  | { type: 'NEW_DAY_SURGE'; dayNumber: number; group: WasteGroup; multiplier: number }
  | { type: 'MILESTONE_REACHED'; kg: number; factId: string };

export type PickupRejectReason =
  | 'BAG_LOCKED'
  | 'BAG_FULL'
  | 'BARE_HANDS_ONLY_PET'
  | 'SHARP_INJURY'
  | 'TOXIC_BLOCKED'
  | 'EXHAUSTED'
  | 'ITEM_NOT_FOUND';

export interface ZoneLayout {
  id: PadId;
  x: number;
  z: number;
  radius: number;
}

/**
 * 1:1 Hectare-Scale TPST Bantar Gebang Topographic Denah (~240m E-W × 160m N-S, North = -Z):
 * Character is ~1.8m tall × 0.6m wide for true monumental landfill scale.
 * - 5 Real Waste Mountain Zones: ZONA 1 (NW), ZONA 2 (SW-Center), ZONA 3 (NE-Center), ZONA 4 (SE-Center), ZONA 5 (Far East)
 * - West Entrance & Weighbridge (Jembatan Timbang) -> Lapak Loak "Bang Udin"
 * - West-South Industrial Corridor (exact N->S->E order from denah):
 *   Composting -> Waste Cleaning (Washer) -> Garment Center (Thrift) -> Scrap Metal Smelter (Crusher)
 *   -> B3 Neutralization Plant (Phase 1.5 Preview) -> Plastic Ore Plant (Press/RDF)
 * - Both IPL Leachate Pond Complexes: South (below ZONA 2) & East (between ZONA 3/4/5)
 */
export const WORLD_ZONES: Record<PadId, ZoneLayout> = {
  // Main Entrance & Weighbridge — Lapak Loak "Bang Udin" (South of West Entrance Road, facing NE inward)
  lapak_loak: { id: 'lapak_loak', x: -77, z: 10.5, radius: 4.0 },
  // Warung Kopi & Pos P3K (North of West Entrance Road, back wall outward West, open front East)
  warung_p3k: { id: 'warung_p3k', x: -82, z: -2, radius: 3.2 },
  // Tempat Singgah / Pos Alat + Buku Panduan (South of Central Haul Road with clear road margin, back wall South, open front North toward ZONA 1)
  book_podium: { id: 'book_podium', x: -66.5, z: 10.0, radius: 2.2 },
  rack_bags: { id: 'rack_bags', x: -62.5, z: 10.0, radius: 2.3 },
  rack_ppe: { id: 'rack_ppe', x: -58.5, z: 10.0, radius: 2.3 },
  rack_tools: { id: 'rack_tools', x: -54.5, z: 10.0, radius: 2.3 },
  rack_carts: { id: 'rack_carts', x: -50.0, z: 10.0, radius: 2.6 },
  // West-South Industrial Strip (clear of service road; back walls face outer boundary, fronts face inward!)
  composter: { id: 'composter', x: -74, z: 17, radius: 3.4 }, // Composting Facility
  washer: { id: 'washer', x: -71, z: 27, radius: 3.4 }, // Pusat Pembersihan Limbah
  thrift: { id: 'thrift', x: -68, z: 37, radius: 3.4 }, // Pusat Produksi Garmen
  crusher: { id: 'crusher', x: -64, z: 47, radius: 3.4 }, // Pusat Smelter Logam Bekas (Non-B3)
  pos_bot_preview: { id: 'pos_bot_preview', x: -54, z: 55, radius: 3.4 }, // Plant Netralisasi Zat B3 / Tier 2.5
  press_rdf: { id: 'press_rdf', x: -41, z: 57, radius: 3.6 }, // Plant Pengolahan Bijih Plastik
};

export const INITIAL_MOUNTAIN_KG = 55_000_000_000; // 55,000,000 tons
export const SAVE_VERSION = 1;
