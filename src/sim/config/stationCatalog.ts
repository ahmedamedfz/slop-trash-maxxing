import type { MachineId } from '../types';

export type StationClusterId =
  | 'organic_biofuel'
  | 'plastic_upcycling'
  | 'paper_textile'
  | 'metal_glass'
  | 'hazmat_ewaste'
  | 'green_tech_lab';

export type StationId =
  // Cluster 1: Organic & Biofuel Hub (7)
  | 'organic_shredder'
  | 'rotary_composter'
  | 'bsf_biopond'
  | 'bsf_processor'
  | 'anaerobic_biodigester'
  | 'biofuel_reactor'
  | 'biomass_briquette_press'
  // Cluster 2: Plastic Upcycling Plant (6)
  | 'plastic_washer'
  | 'hydraulic_baler'
  | 'plastic_shredder'
  | 'plastic_extruder'
  | 'rdf_thermal_press'
  | 'styrofoam_densifier'
  // Cluster 3: Paper & Textile Workshop (3)
  | 'textile_washer'
  | 'paper_pulper'
  | 'thrift_repair'
  // Cluster 4: Metal & Glass Smelter (3)
  | 'heavy_crusher'
  | 'induction_smelter'
  | 'glass_sterilizer'
  // Cluster 5: Hazmat B3 & E-Waste Lab (3)
  | 'hazmat_neutralizer'
  | 'ewaste_extractor'
  | 'rotary_incinerator'
  // Cluster 6: Lab Teknologi Hijau (5 — Tier 2.5 Pinnacle 2025-2026 Tech)
  | 'nir_optical_table'
  | 'petase_bioreactor'
  | 'catalytic_pyrolysis'
  | 'htc_biochar_reactor'
  | 'bioleaching_lab';

export interface StationClusterDef {
  id: StationClusterId;
  nameId: string;
  nameEn: string;
  centerX: number;
  centerZ: number;
  radius: number;
  accentHex: string;
}

export interface LocalPortOffset {
  x: number;
  y: number;
  z: number;
}

export type StationArchetype =
  | 'WASHER_DRUM'
  | 'PRESS_FRAME'
  | 'SHREDDER_HOPPER'
  | 'WORKSHOP_RACK'
  | 'TANK_REACTOR'
  | 'FURNACE_STACK'
  | 'TECH_LAB_BAY';

export interface StationDef {
  id: StationId;
  clusterId: StationClusterId;
  archetype: StationArchetype;
  tier: 2 | 2.5 | 3;
  nameId: string;
  nameEn: string;
  descId: string;
  descEn: string;
  /** World XZ position within its West-South Industrial Corridor compound. */
  x: number;
  z: number;
  /** FACILITY_YAW convention: back wall at local -Z, open front & fascia signboard at local +Z. */
  facingYaw: number;
  /** Local offset for the Green Input Hopper pad relative to station center. */
  inboundAnchor: LocalPortOffset;
  /** Local offset for the Orange Output Pallet/Pile pad relative to station center. */
  outboundAnchor: LocalPortOffset;
  /** Optional selectable recipe modes (e.g. ['rdf', 'paving']). */
  modes?: readonly string[];
  /** Base capacities at Lv.1 (scale with level). */
  inMaxKgLv1: number;
  outMaxKgLv1: number;
  /** Capacity added per level above Lv.1. */
  inMaxKgPerLevel: number;
  outMaxKgPerLevel: number;
  /** Costs for Lv.1 (unlock) through Lv.5. */
  upgradeCostsRp: readonly [number, number, number, number, number];
  maxLevel: number;
  accentHex: string;
  /** Legacy Phase 1 machine ID if this station directly replaces/inherits it. */
  legacyMachineId?: MachineId;
}

/** Standard open-front port offsets per research/02 §4. */
const DEFAULT_IN_OFFSET: LocalPortOffset = { x: -2.2, y: 0, z: 2.8 };
const DEFAULT_OUT_OFFSET: LocalPortOffset = { x: 2.2, y: 0, z: 2.8 };

/**
 * 5 Industrial Compound Clusters along the West-South Service Road Corridor.
 * Coordinates match research/02-equipment-io-and-floorplans.md §4.
 */
export const STATION_CLUSTERS: Record<StationClusterId, StationClusterDef> = {
  organic_biofuel: {
    id: 'organic_biofuel',
    nameId: 'Klaster Organik & Biofuel',
    nameEn: 'Organic & Biofuel Hub',
    centerX: -435,
    centerZ: 102,
    radius: 28,
    accentHex: '#22c55e',
  },
  plastic_upcycling: {
    id: 'plastic_upcycling',
    nameId: 'Klaster Daur Ulang Plastik',
    nameEn: 'Plastic Upcycling Plant',
    centerX: -425,
    centerZ: 162,
    radius: 24,
    accentHex: '#0ea5e9',
  },
  paper_textile: {
    id: 'paper_textile',
    nameId: 'Klaster Kertas & Tekstil',
    nameEn: 'Paper & Textile Workshop',
    centerX: -415,
    centerZ: 207,
    radius: 18,
    accentHex: '#ec4899',
  },
  metal_glass: {
    id: 'metal_glass',
    nameId: 'Klaster Logam & Kaca',
    nameEn: 'Metal & Glass Smelter',
    centerX: -400,
    centerZ: 245,
    radius: 18,
    accentHex: '#f97316',
  },
  hazmat_ewaste: {
    id: 'hazmat_ewaste',
    nameId: 'Klaster Hazmat B3 & E-Waste',
    nameEn: 'Hazmat B3 & E-Waste Lab',
    centerX: -365,
    centerZ: 275,
    radius: 18,
    accentHex: '#eab308',
  },
  green_tech_lab: {
    id: 'green_tech_lab',
    nameId: 'Lab Teknologi Hijau',
    nameEn: 'Green Tech Lab',
    centerX: -320,
    centerZ: 286,
    radius: 24,
    accentHex: '#10b981',
  },
};

/**
 * Full 22-station catalog spanning all 5 industrial clusters from research/02 §3.1–§3.3.
 * (Note: earlier roadmap headers referred to "16 stations"; research/02 §3 expanded to 22
 * distinct specialized stations so every value chain has authentic physical separation.)
 */
export const STATION_CATALOG: readonly StationDef[] = [
  // ==================== CLUSTER 1: ORGANIC & BIOFUEL HUB (center -494, 96) ====================
  {
    id: 'organic_shredder',
    clusterId: 'organic_biofuel',
    archetype: 'SHREDDER_HOPPER',
    tier: 2,
    nameId: 'Pencacah Organik & Slurry Mixer',
    nameEn: 'Organic Shredder',
    descId: 'Mencacah sayur & daun menjadi bubur organik untuk mempercepat kompos, BSF, & biodigester.',
    descEn: 'Shreds veg scraps and dry leaves into slurry to accelerate composting, BSF, and biogas.',
    x: -446,
    z: 80,
    facingYaw: Math.PI / 2,
    inboundAnchor: DEFAULT_IN_OFFSET,
    outboundAnchor: DEFAULT_OUT_OFFSET,
    inMaxKgLv1: 100,
    outMaxKgLv1: 100,
    inMaxKgPerLevel: 40,
    outMaxKgPerLevel: 40,
    upgradeCostsRp: [18_000, 42_000, 95_000, 210_000, 460_000],
    maxLevel: 5,
    accentHex: '#65a30d',
  },
  {
    id: 'rotary_composter',
    clusterId: 'organic_biofuel',
    archetype: 'WORKSHOP_RACK',
    tier: 2,
    nameId: 'Drum Komposter Aerobik',
    nameEn: 'Rotary Composter',
    descId: 'Mengolah organik, daun, & kertas menjadi kompos curah serta Pupuk Organik Cair (POC).',
    descEn: 'Aerobically converts organics, leaves, and soiled paper into compost and liquid POC.',
    x: -446,
    z: 95,
    facingYaw: Math.PI / 2,
    inboundAnchor: DEFAULT_IN_OFFSET,
    outboundAnchor: DEFAULT_OUT_OFFSET,
    inMaxKgLv1: 150,
    outMaxKgLv1: 120,
    inMaxKgPerLevel: 50,
    outMaxKgPerLevel: 45,
    upgradeCostsRp: [22_000, 55_000, 130_000, 310_000, 680_000],
    maxLevel: 5,
    accentHex: '#22c55e',
    legacyMachineId: 'composter',
  },
  {
    id: 'bsf_biopond',
    clusterId: 'organic_biofuel',
    archetype: 'WORKSHOP_RACK',
    tier: 2,
    nameId: 'Rak Biopond Maggot BSF',
    nameEn: 'BSF Maggot Farm',
    descId: 'Biokonversi sampah organik oleh larva Black Soldier Fly menghasilkan larva segar & kasgot.',
    descEn: 'Bioconverts food scraps via Black Soldier Fly larvae into fresh larvae and frass.',
    x: -446,
    z: 110,
    facingYaw: Math.PI / 2,
    inboundAnchor: DEFAULT_IN_OFFSET,
    outboundAnchor: DEFAULT_OUT_OFFSET,
    inMaxKgLv1: 150,
    outMaxKgLv1: 120,
    inMaxKgPerLevel: 50,
    outMaxKgPerLevel: 45,
    upgradeCostsRp: [32_000, 75_000, 175_000, 390_000, 840_000],
    maxLevel: 5,
    accentHex: '#ca8a04',
  },
  {
    id: 'bsf_processor',
    clusterId: 'organic_biofuel',
    archetype: 'WORKSHOP_RACK',
    tier: 2.5,
    nameId: 'Oven & Screw Press BSF',
    nameEn: 'BSF Dryer & Oil Press',
    descId: 'Mengeringkan larva segar menjadi maggot protein kering & memeras minyak BSF untuk biodiesel.',
    descEn: 'Dries fresh larvae into protein feed meal and presses lipid oil for biodiesel.',
    x: -424,
    z: 87,
    facingYaw: -Math.PI / 2,
    inboundAnchor: DEFAULT_IN_OFFSET,
    outboundAnchor: DEFAULT_OUT_OFFSET,
    inMaxKgLv1: 80,
    outMaxKgLv1: 80,
    inMaxKgPerLevel: 30,
    outMaxKgPerLevel: 30,
    upgradeCostsRp: [55_000, 125_000, 280_000, 620_000, 1_350_000],
    maxLevel: 5,
    accentHex: '#d97706',
  },
  {
    id: 'anaerobic_biodigester',
    clusterId: 'organic_biofuel',
    archetype: 'TANK_REACTOR',
    tier: 2.5,
    nameId: 'Biodigester Anaerobik & Scrubber',
    nameEn: 'Biogas Plant',
    descId: 'Menangkap gas metana (CH₄) dari slurry organik menjadi Bio-CNG & pupuk digestate.',
    descEn: 'Captures methane via anaerobic fermentation into purified Bio-CNG and digestate.',
    x: -424,
    z: 102,
    facingYaw: -Math.PI / 2,
    inboundAnchor: DEFAULT_IN_OFFSET,
    outboundAnchor: DEFAULT_OUT_OFFSET,
    inMaxKgLv1: 200,
    outMaxKgLv1: 180,
    inMaxKgPerLevel: 65,
    outMaxKgPerLevel: 60,
    upgradeCostsRp: [85_000, 190_000, 420_000, 920_000, 1_950_000],
    maxLevel: 5,
    accentHex: '#0f766e',
  },
  {
    id: 'biofuel_reactor',
    clusterId: 'organic_biofuel',
    archetype: 'TANK_REACTOR',
    tier: 3,
    nameId: 'Reaktor Biodiesel B100',
    nameEn: 'Biodiesel Reactor',
    descId: 'Transesterifikasi minyak larva BSF menjadi Biodiesel B100 & gliserol industri.',
    descEn: 'Transesterifies BSF oil into B100 biodiesel and industrial glycerol co-product.',
    x: -424,
    z: 117,
    facingYaw: -Math.PI / 2,
    inboundAnchor: DEFAULT_IN_OFFSET,
    outboundAnchor: DEFAULT_OUT_OFFSET,
    inMaxKgLv1: 80,
    outMaxKgLv1: 100,
    inMaxKgPerLevel: 30,
    outMaxKgPerLevel: 35,
    upgradeCostsRp: [120_000, 270_000, 600_000, 1_300_000, 2_800_000],
    maxLevel: 5,
    accentHex: '#047857',
  },
  {
    id: 'biomass_briquette_press',
    clusterId: 'organic_biofuel',
    archetype: 'PRESS_FRAME',
    tier: 2,
    nameId: 'Mesin Briket & Wood Pellet',
    nameEn: 'Biomass Briquette Press',
    descId: 'Memadatkan daun kering & serbuk kayu menjadi briket biomassa atau wood pellet.',
    descEn: 'Compacts dry leaves and sawdust into biomass briquettes or export wood pellets.',
    x: -446,
    z: 125,
    facingYaw: Math.PI / 2,
    inboundAnchor: DEFAULT_IN_OFFSET,
    outboundAnchor: DEFAULT_OUT_OFFSET,
    inMaxKgLv1: 100,
    outMaxKgLv1: 120,
    inMaxKgPerLevel: 35,
    outMaxKgPerLevel: 40,
    upgradeCostsRp: [36_000, 82_000, 185_000, 410_000, 890_000],
    maxLevel: 5,
    accentHex: '#a16207',
  },

  // ==================== CLUSTER 2: PLASTIC UPCYCLING PLANT (center -484, 144) ====================
  {
    id: 'plastic_washer',
    clusterId: 'plastic_upcycling',
    archetype: 'WASHER_DRUM',
    tier: 2,
    nameId: 'Mesin Cuci & Lepas Label Plastik',
    nameEn: 'Label Stripper & Hot Washer',
    descId: 'Mencuci botol PET kotor, HDPE, & sachet untuk menghapus penalti kotor dan kontaminan.',
    descEn: 'Hot-washes dirty PET, HDPE, and sachets, removing labels and contamination penalties.',
    x: -436,
    z: 147,
    facingYaw: Math.PI / 2,
    inboundAnchor: DEFAULT_IN_OFFSET,
    outboundAnchor: DEFAULT_OUT_OFFSET,
    inMaxKgLv1: 60,
    outMaxKgLv1: 60,
    inMaxKgPerLevel: 25,
    outMaxKgPerLevel: 25,
    upgradeCostsRp: [18_000, 45_000, 110_000, 260_000, 580_000],
    maxLevel: 5,
    accentHex: '#0ea5e9',
    legacyMachineId: 'washer',
  },
  {
    id: 'hydraulic_baler',
    clusterId: 'plastic_upcycling',
    archetype: 'PRESS_FRAME',
    tier: 2,
    nameId: 'Mesin Press Bal Kiloan',
    nameEn: 'Hydraulic Baler Press',
    descId: 'Memadatkan botol bersih, kardus, & aluminium menjadi Bal 25 kg standar Pengepul Besar.',
    descEn: 'Compacts clean plastics, cardboard, and cans into standard 25 kg collector bales.',
    x: -436,
    z: 162,
    facingYaw: Math.PI / 2,
    inboundAnchor: DEFAULT_IN_OFFSET,
    outboundAnchor: DEFAULT_OUT_OFFSET,
    inMaxKgLv1: 100,
    outMaxKgLv1: 150,
    inMaxKgPerLevel: 40,
    outMaxKgPerLevel: 50,
    upgradeCostsRp: [35_000, 80_000, 185_000, 420_000, 920_000],
    maxLevel: 5,
    accentHex: '#0284c7',
  },
  {
    id: 'plastic_shredder',
    clusterId: 'plastic_upcycling',
    archetype: 'SHREDDER_HOPPER',
    tier: 2,
    nameId: 'Mesin Cacah & Cuci Gesek',
    nameEn: 'Rotary Shredder & Friction Washer',
    descId: 'Mencacah botol/bal PET & HDPE menjadi serpihan (flakes) bersih bebas tutup.',
    descEn: 'Shreds clean or baled PET/HDPE into washed, cap-free industrial flakes.',
    x: -436,
    z: 177,
    facingYaw: Math.PI / 2,
    inboundAnchor: DEFAULT_IN_OFFSET,
    outboundAnchor: DEFAULT_OUT_OFFSET,
    inMaxKgLv1: 100,
    outMaxKgLv1: 100,
    inMaxKgPerLevel: 40,
    outMaxKgPerLevel: 40,
    upgradeCostsRp: [48_000, 110_000, 250_000, 560_000, 1_220_000],
    maxLevel: 5,
    accentHex: '#0369a1',
  },
  {
    id: 'plastic_extruder',
    clusterId: 'plastic_upcycling',
    archetype: 'FURNACE_STACK',
    tier: 2.5,
    nameId: 'Mesin Ekstrusi & Peletisasi',
    nameEn: 'Extruder & Pelletizer',
    descId: 'Melebur flakes PET & HDPE menjadi bijih plastik / pelet siap cetak pabrik.',
    descEn: 'Extrudes clean PET and HDPE flakes into factory-ready recycled pellets.',
    x: -414,
    z: 147,
    facingYaw: -Math.PI / 2,
    inboundAnchor: DEFAULT_IN_OFFSET,
    outboundAnchor: DEFAULT_OUT_OFFSET,
    inMaxKgLv1: 120,
    outMaxKgLv1: 150,
    inMaxKgPerLevel: 45,
    outMaxKgPerLevel: 55,
    upgradeCostsRp: [95_000, 215_000, 480_000, 1_050_000, 2_250_000],
    maxLevel: 5,
    accentHex: '#1d4ed8',
  },
  {
    id: 'rdf_thermal_press',
    clusterId: 'plastic_upcycling',
    archetype: 'PRESS_FRAME',
    tier: 2,
    nameId: 'Press Termal RDF & Paving',
    nameEn: 'Thermal RDF & Paving Press',
    descId: 'Mengolah sachet bersih, kertas kotor, & perca menjadi briket RDF atau paving block.',
    descEn: 'Presses clean sachets, soiled paper, and scraps into RDF fuel or paving blocks.',
    x: -414,
    z: 162,
    facingYaw: -Math.PI / 2,
    inboundAnchor: DEFAULT_IN_OFFSET,
    outboundAnchor: DEFAULT_OUT_OFFSET,
    modes: ['rdf', 'paving'],
    inMaxKgLv1: 80,
    outMaxKgLv1: 100,
    inMaxKgPerLevel: 30,
    outMaxKgPerLevel: 40,
    upgradeCostsRp: [65_000, 150_000, 340_000, 750_000, 1_650_000],
    maxLevel: 5,
    accentHex: '#8b5cf6',
    legacyMachineId: 'press_rdf',
  },
  {
    id: 'styrofoam_densifier',
    clusterId: 'plastic_upcycling',
    archetype: 'PRESS_FRAME',
    tier: 2.5,
    nameId: 'Pelebur & Densifier Styrofoam',
    nameEn: 'EPS Thermal Densifier',
    descId: 'Kompaksi termal aman tanpa pembakaran terbuka untuk mengubah EPS jadi ingot PS.',
    descEn: 'Safe non-burning thermal compaction turning waste EPS foam into PS ingots.',
    x: -414,
    z: 177,
    facingYaw: -Math.PI / 2,
    inboundAnchor: DEFAULT_IN_OFFSET,
    outboundAnchor: DEFAULT_OUT_OFFSET,
    inMaxKgLv1: 40,
    outMaxKgLv1: 60,
    inMaxKgPerLevel: 20,
    outMaxKgPerLevel: 25,
    upgradeCostsRp: [72_000, 165_000, 370_000, 820_000, 1_780_000],
    maxLevel: 5,
    accentHex: '#64748b',
  },

  // ==================== CLUSTER 3: PAPER & TEXTILE WORKSHOP (center -474, 192) ====================
  {
    id: 'textile_washer',
    clusterId: 'paper_textile',
    archetype: 'WASHER_DRUM',
    tier: 2,
    nameId: 'Mesin Cuci Tekstil Industri',
    nameEn: 'Industrial Textile Washer',
    descId: 'Mencuci pakaian bekas layak agar bernilai puncak di meja kurasi Thrift.',
    descEn: 'Launders wearable clothes so they command peak curated Thrift pricing.',
    x: -426,
    z: 200,
    facingYaw: Math.PI / 2,
    inboundAnchor: DEFAULT_IN_OFFSET,
    outboundAnchor: DEFAULT_OUT_OFFSET,
    inMaxKgLv1: 80,
    outMaxKgLv1: 80,
    inMaxKgPerLevel: 30,
    outMaxKgPerLevel: 30,
    upgradeCostsRp: [28_000, 65_000, 145_000, 320_000, 700_000],
    maxLevel: 5,
    accentHex: '#f472b6',
  },
  {
    id: 'paper_pulper',
    clusterId: 'paper_textile',
    archetype: 'SHREDDER_HOPPER',
    tier: 2.5,
    nameId: 'Hydro-Pulper Kertas',
    nameEn: 'Paper Hydro-Pulper',
    descId: 'Mengurai kardus lepas atau bal kardus menjadi bubur serat pulp daur ulang.',
    descEn: 'Pulps loose or baled cardboard into clean recycled paper fiber bales.',
    x: -426,
    z: 215,
    facingYaw: Math.PI / 2,
    inboundAnchor: DEFAULT_IN_OFFSET,
    outboundAnchor: DEFAULT_OUT_OFFSET,
    inMaxKgLv1: 120,
    outMaxKgLv1: 120,
    inMaxKgPerLevel: 40,
    outMaxKgPerLevel: 40,
    upgradeCostsRp: [58_000, 130_000, 295_000, 650_000, 1_420_000],
    maxLevel: 5,
    accentHex: '#d4a373',
  },
  {
    id: 'thrift_repair',
    clusterId: 'paper_textile',
    archetype: 'WORKSHOP_RACK',
    tier: 2,
    nameId: 'Lapak Thrift & Meja Servis',
    nameEn: 'Thrift & Repair Bench',
    descId: 'Rekondisi pakaian, perca, kayu, ember HDPE, ban bekas, & elektronik layak pakai.',
    descEn: 'Refurbishes clothes, fabric, wood, HDPE buckets, tires, and repairable electronics.',
    x: -404,
    z: 207,
    facingYaw: -Math.PI / 2,
    inboundAnchor: DEFAULT_IN_OFFSET,
    outboundAnchor: DEFAULT_OUT_OFFSET,
    inMaxKgLv1: 60,
    outMaxKgLv1: 80,
    inMaxKgPerLevel: 25,
    outMaxKgPerLevel: 30,
    upgradeCostsRp: [35_000, 80_000, 185_000, 420_000, 920_000],
    maxLevel: 5,
    accentHex: '#ec4899',
    legacyMachineId: 'thrift',
  },

  // ==================== CLUSTER 4: METAL & GLASS SMELTER (center -460, 236) ====================
  {
    id: 'heavy_crusher',
    clusterId: 'metal_glass',
    archetype: 'SHREDDER_HOPPER',
    tier: 2,
    nameId: 'Heavy Jaw Crusher',
    nameEn: 'Heavy Crusher',
    descId: 'Menghancurkan tulang, kayu, ban bekas (+kawat baja), besi tua, & beling.',
    descEn: 'Crushes bones, wood, tires (+steel wire), scrap iron, and glass shards.',
    x: -411,
    z: 238,
    facingYaw: Math.PI / 2,
    inboundAnchor: DEFAULT_IN_OFFSET,
    outboundAnchor: DEFAULT_OUT_OFFSET,
    inMaxKgLv1: 150,
    outMaxKgLv1: 150,
    inMaxKgPerLevel: 50,
    outMaxKgPerLevel: 50,
    upgradeCostsRp: [42_000, 95_000, 220_000, 480_000, 1_050_000],
    maxLevel: 5,
    accentHex: '#f97316',
    legacyMachineId: 'crusher',
  },
  {
    id: 'induction_smelter',
    clusterId: 'metal_glass',
    archetype: 'FURNACE_STACK',
    tier: 2.5,
    nameId: 'Tungku Smelter Induksi',
    nameEn: 'Electric Induction Smelter',
    descId: 'Melebur aluminium, besi serpihan, kawat baja, & kaleng netral menjadi ingot murni.',
    descEn: 'Melts aluminum, shredded iron, tire bead wire, and tin scrap into pure ingots.',
    x: -389,
    z: 245,
    facingYaw: -Math.PI / 2,
    inboundAnchor: DEFAULT_IN_OFFSET,
    outboundAnchor: DEFAULT_OUT_OFFSET,
    inMaxKgLv1: 150,
    outMaxKgLv1: 150,
    inMaxKgPerLevel: 50,
    outMaxKgPerLevel: 50,
    upgradeCostsRp: [110_000, 250_000, 560_000, 1_250_000, 2_700_000],
    maxLevel: 5,
    accentHex: '#dc2626',
  },
  {
    id: 'glass_sterilizer',
    clusterId: 'metal_glass',
    archetype: 'WASHER_DRUM',
    tier: 2,
    nameId: 'Mesin Sterilisasi Botol Kaca',
    nameEn: 'Glass Bottle Sterilizer',
    descId: 'Mencuci suhu tinggi & inspeksi retak botol kaca utuh untuk pasar isi ulang.',
    descEn: 'High-heat washes and inspects intact glass bottles for premium refill markets.',
    x: -411,
    z: 253,
    facingYaw: Math.PI / 2,
    inboundAnchor: DEFAULT_IN_OFFSET,
    outboundAnchor: DEFAULT_OUT_OFFSET,
    inMaxKgLv1: 80,
    outMaxKgLv1: 80,
    inMaxKgPerLevel: 30,
    outMaxKgPerLevel: 30,
    upgradeCostsRp: [34_000, 78_000, 175_000, 390_000, 850_000],
    maxLevel: 5,
    accentHex: '#059669',
  },

  // ==================== CLUSTER 5: HAZMAT B3 & E-WASTE LAB (center -440, 282) ====================
  {
    id: 'hazmat_neutralizer',
    clusterId: 'hazmat_ewaste',
    archetype: 'TECH_LAB_BAY',
    tier: 2.5,
    nameId: 'Ruang Netralisasi B3',
    nameEn: 'Hazmat Neutralizer Chamber',
    descId: 'Menetralkan kaleng aerosol, baterai bekas (black mass), & uap merkuri lampu neon.',
    descEn: 'Safely neutralizes aerosol cans, batteries (black mass), and mercury fluorescent tubes.',
    x: -376,
    z: 268,
    facingYaw: Math.PI / 2,
    inboundAnchor: DEFAULT_IN_OFFSET,
    outboundAnchor: DEFAULT_OUT_OFFSET,
    inMaxKgLv1: 50,
    outMaxKgLv1: 60,
    inMaxKgPerLevel: 20,
    outMaxKgPerLevel: 25,
    upgradeCostsRp: [130_000, 290_000, 640_000, 1_400_000, 3_000_000],
    maxLevel: 5,
    accentHex: '#eab308',
  },
  {
    id: 'ewaste_extractor',
    clusterId: 'hazmat_ewaste',
    archetype: 'TECH_LAB_BAY',
    tier: 3,
    nameId: 'Lab Bongkar E-Waste & Ekstraksi',
    nameEn: 'E-Waste Recovery Lab',
    descId: 'Urban mining PCB elektronik & hidrometalurgi black mass baterai bernilai puncak.',
    descEn: 'Urban-mines e-waste PCBs and refines battery black mass for precious metals.',
    x: -354,
    z: 275,
    facingYaw: -Math.PI / 2,
    inboundAnchor: DEFAULT_IN_OFFSET,
    outboundAnchor: DEFAULT_OUT_OFFSET,
    inMaxKgLv1: 40,
    outMaxKgLv1: 50,
    inMaxKgPerLevel: 15,
    outMaxKgPerLevel: 20,
    upgradeCostsRp: [220_000, 480_000, 1_050_000, 2_250_000, 4_800_000],
    maxLevel: 5,
    accentHex: '#6366f1',
  },
  {
    id: 'rotary_incinerator',
    clusterId: 'hazmat_ewaste',
    archetype: 'FURNACE_STACK',
    tier: 3,
    nameId: 'Insinerator Rotary + Scrubber',
    nameEn: 'High-Heat Incinerator',
    descId: 'Membakar residu medis/popok >1.000°C dengan scrubber & subsidi retribusi Pemda.',
    descEn: 'Destroys medical/diaper waste at >1,000°C with scrubber and municipal subsidy.',
    x: -376,
    z: 283,
    facingYaw: Math.PI / 2,
    inboundAnchor: DEFAULT_IN_OFFSET,
    outboundAnchor: DEFAULT_OUT_OFFSET,
    inMaxKgLv1: 80,
    outMaxKgLv1: 60,
    inMaxKgPerLevel: 30,
    outMaxKgPerLevel: 25,
    upgradeCostsRp: [185_000, 410_000, 900_000, 1_950_000, 4_200_000],
    maxLevel: 5,
    accentHex: '#be123c',
  },
  // ==================== CLUSTER 6: LAB TEKNOLOGI HIJAU (center -388, 326) ====================
  {
    id: 'nir_optical_table',
    clusterId: 'green_tech_lab',
    archetype: 'TECH_LAB_BAY',
    tier: 2.5,
    nameId: 'Meja Sortasi Optik NIR AI',
    nameEn: 'NIR Optical AI Sorting Table',
    descId: 'Memindai spektrum inframerah-dekat untuk memisahkan polimer PET Grade-A secara presisi dengan susut minimal.',
    descEn: 'Near-infrared AI vision sorts Grade-A PET polymer cleanly with minimal yield loss.',
    x: -335,
    z: 275,
    facingYaw: 0,
    inboundAnchor: DEFAULT_IN_OFFSET,
    outboundAnchor: DEFAULT_OUT_OFFSET,
    inMaxKgLv1: 80,
    outMaxKgLv1: 80,
    inMaxKgPerLevel: 30,
    outMaxKgPerLevel: 30,
    upgradeCostsRp: [180_000, 260_000, 380_000, 540_000, 760_000],
    maxLevel: 5,
    accentHex: '#10b981',
  },
  {
    id: 'petase_bioreactor',
    clusterId: 'green_tech_lab',
    archetype: 'TANK_REACTOR',
    tier: 2.5,
    nameId: 'Bioreaktor Enzim PETase',
    nameEn: 'PETase/MHETase Bioreactor',
    descId: 'Depolimerisasi enzimatik rPET kualitas virgin (-92% CO₂ dibanding PET fosil baru).',
    descEn: 'Enzymatic depolymerization into virgin-grade rPET monomer (-92% CO₂ vs fossil PET).',
    x: -328,
    z: 297,
    facingYaw: Math.PI,
    inboundAnchor: DEFAULT_IN_OFFSET,
    outboundAnchor: DEFAULT_OUT_OFFSET,
    inMaxKgLv1: 75,
    outMaxKgLv1: 75,
    inMaxKgPerLevel: 25,
    outMaxKgPerLevel: 25,
    upgradeCostsRp: [280_000, 420_000, 620_000, 880_000, 1_200_000],
    maxLevel: 5,
    accentHex: '#06b6d4',
  },
  {
    id: 'catalytic_pyrolysis',
    clusterId: 'green_tech_lab',
    archetype: 'FURNACE_STACK',
    tier: 2.5,
    nameId: 'Reaktor Pirolisis Katalitik',
    nameEn: 'Catalytic Pyrolysis Reactor',
    descId: 'Mengolah sachet/residu plastik menjadi BBM Syncrude. Wajib mode scrubber agar bebas emisi sulfur!',
    descEn: 'Converts residual plastics into syncrude fuel. Enable scrubber mode to prevent sulfur penalty!',
    x: -320,
    z: 275,
    facingYaw: 0,
    inboundAnchor: DEFAULT_IN_OFFSET,
    outboundAnchor: DEFAULT_OUT_OFFSET,
    modes: ['pyrolysis_scrubbed', 'pyrolysis_raw'],
    inMaxKgLv1: 90,
    outMaxKgLv1: 90,
    inMaxKgPerLevel: 30,
    outMaxKgPerLevel: 30,
    upgradeCostsRp: [240_000, 360_000, 520_000, 740_000, 1_050_000],
    maxLevel: 5,
    accentHex: '#f59e0b',
  },
  {
    id: 'htc_biochar_reactor',
    clusterId: 'green_tech_lab',
    archetype: 'TANK_REACTOR',
    tier: 2.5,
    nameId: 'Reaktor HTC Biochar',
    nameEn: 'HTC Biochar Reactor',
    descId: 'Karbonisasi hidrotermal biomassa basah menjadi biochar permanen + Kredit Karbon tCO₂e.',
    descEn: 'Hydrothermal carbonization turns wet biomass into permanent biochar + tCO₂e carbon credits.',
    x: -305,
    z: 275,
    facingYaw: 0,
    inboundAnchor: DEFAULT_IN_OFFSET,
    outboundAnchor: DEFAULT_OUT_OFFSET,
    inMaxKgLv1: 100,
    outMaxKgLv1: 100,
    inMaxKgPerLevel: 35,
    outMaxKgPerLevel: 35,
    upgradeCostsRp: [220_000, 330_000, 480_000, 680_000, 950_000],
    maxLevel: 5,
    accentHex: '#84cc16',
  },
  {
    id: 'bioleaching_lab',
    clusterId: 'green_tech_lab',
    archetype: 'TECH_LAB_BAY',
    tier: 2.5,
    nameId: 'Lab Bioleaching Urban Mining',
    nameEn: 'Bioleaching Urban Mining Lab',
    descId: 'Ekstraksi logam kritis (emas/tembaga/kobalt) dari e-waste & baterai dengan bakteri Acidithiobacillus.',
    descEn: 'Eco-friendly extraction of critical metals from e-waste/batteries via Acidithiobacillus bacteria.',
    x: -312,
    z: 297,
    facingYaw: Math.PI,
    inboundAnchor: DEFAULT_IN_OFFSET,
    outboundAnchor: DEFAULT_OUT_OFFSET,
    inMaxKgLv1: 60,
    outMaxKgLv1: 60,
    inMaxKgPerLevel: 20,
    outMaxKgPerLevel: 20,
    upgradeCostsRp: [320_000, 480_000, 700_000, 980_000, 1_350_000],
    maxLevel: 5,
    accentHex: '#a855f7',
  },
];

export const STATION_BY_ID: Readonly<Record<StationId, StationDef>> = Object.fromEntries(
  STATION_CATALOG.map((s) => [s.id, s]),
) as Readonly<Record<StationId, StationDef>>;

export const STATION_IDS: readonly StationId[] = STATION_CATALOG.map((s) => s.id);

/**
 * Deterministic migration mapping from legacy Phase 1 MachineId (5) -> new StationId.
 * Used by migrateSaveV1ToV2()/V3 in Phase B.
 */
export const LEGACY_MACHINE_TO_STATION: Readonly<Record<MachineId, StationId>> = {
  washer: 'plastic_washer',
  composter: 'rotary_composter',
  crusher: 'heavy_crusher',
  thrift: 'thrift_repair',
  press_rdf: 'rdf_thermal_press',
};

export function getStationInMaxKg(stationId: StationId, level: number): number {
  if (level <= 0) return 0;
  const def = STATION_BY_ID[stationId];
  return def.inMaxKgLv1 + (level - 1) * def.inMaxKgPerLevel;
}

export function getStationOutMaxKg(stationId: StationId, level: number): number {
  if (level <= 0) return 0;
  const def = STATION_BY_ID[stationId];
  return def.outMaxKgLv1 + (level - 1) * def.outMaxKgPerLevel;
}

/** Transforms a station's local port offset into world XZ coordinates using FACILITY_YAW. */
export function getStationPortWorldPos(
  stationId: StationId,
  port: 'in' | 'out',
): { x: number; z: number } {
  const def = STATION_BY_ID[stationId];
  const off = port === 'in' ? def.inboundAnchor : def.outboundAnchor;
  const cos = Math.cos(def.facingYaw);
  const sin = Math.sin(def.facingYaw);
  return {
    x: def.x + off.x * cos + off.z * sin,
    z: def.z - off.x * sin + off.z * cos,
  };
}
