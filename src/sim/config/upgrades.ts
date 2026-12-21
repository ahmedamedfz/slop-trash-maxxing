import type { BagId, ToolId, WasteGroup } from '../types';

export interface BagDef {
  id: BagId;
  group: WasteGroup;
  nameId: string;
  nameEn: string;
  descId: string;
  descEn: string;
  enabledInPhase1: boolean;
  /** Capacities per level: Lv.1..Lv.6 (Tier 1: 2->4->6->8->10, Tier 2 Max: 25). */
  capacitiesByLevel: readonly number[];
  costsByLevelRp: readonly number[];
  accentHex: string;
}

export interface ToolDef {
  id: ToolId;
  tier: 1 | 2;
  nameId: string;
  nameEn: string;
  descId: string;
  descEn: string;
  maxLevel: number;
  costsByLevelRp: readonly number[];
  requiresToolId?: ToolId;
}

export interface MilestoneDef {
  kg: number;
  titleId: string;
  titleEn: string;
  factId: string;
  factEn: string;
  isPhase1Finale?: boolean;
}

export const BAG_DEFS: Record<BagId, BagDef> = {
  bag_plastic: {
    id: 'bag_plastic',
    group: 'C',
    nameId: 'Karung Plastik & Polimer',
    nameEn: 'Plastic & Polymer Sack',
    descId: 'Menampung Botol PET, Botol Kotor & Sachet (awal tangan kosong cuma muat 1 botol!).',
    descEn: 'Holds PET Bottles, Dirty Bottles & Sachets (bare hands only hold 1 bottle!).',
    enabledInPhase1: true,
    capacitiesByLevel: [2, 4, 6, 8, 10, 25],
    costsByLevelRp: [1_500, 3_500, 7_500, 14_000, 25_000, 120_000],
    accentHex: '#38bdf8',
  },
  bag_paper_textile: {
    id: 'bag_paper_textile',
    group: 'B',
    nameId: 'Tas Kertas & Tekstil',
    nameEn: 'Paper & Textile Bag',
    descId: 'Wadah terpisah wajib untuk Kardus Kering & Pakaian Bekas Layak.',
    descEn: 'Separate bag required for Dry Cardboard & Wearable Clothes.',
    enabledInPhase1: true,
    capacitiesByLevel: [2, 4, 6, 8, 10, 25],
    costsByLevelRp: [2_500, 5_500, 11_000, 20_000, 36_000, 140_000],
    accentHex: '#d4a373',
  },
  bag_organic: {
    id: 'bag_organic',
    group: 'A',
    nameId: 'Ember / Tas Organik',
    nameEn: 'Waterproof Organic Bucket',
    descId: 'Wadah kedap air untuk Sisa Sayur & Tulang (harus diolah di Komposter/Crusher!).',
    descEn: 'Waterproof bin for Veg Scraps & Bones (must be processed at Composter/Crusher!).',
    enabledInPhase1: true,
    capacitiesByLevel: [2, 4, 6, 8, 10, 25],
    costsByLevelRp: [4_500, 9_500, 18_000, 32_000, 55_000, 165_000],
    accentHex: '#52b788',
  },
  bag_metal_glass: {
    id: 'bag_metal_glass',
    group: 'D',
    nameId: 'Wadah Logam & Kaca',
    nameEn: 'Reinforced Metal & Glass Crate',
    descId: 'Wadah kokoh untuk Kaleng Aluminium, Besi Tua & Beling.',
    descEn: 'Reinforced crate for Aluminum Cans, Rusty Iron & Broken Glass.',
    enabledInPhase1: true,
    capacitiesByLevel: [2, 4, 6, 8, 10, 25],
    costsByLevelRp: [6_500, 13_000, 24_000, 44_000, 75_000, 210_000],
    accentHex: '#e63946',
  },
  bag_hazmat: {
    id: 'bag_hazmat',
    group: 'E',
    nameId: 'Kontainer B3 & Elektronik',
    nameEn: 'Hazmat & E-Waste Container',
    descId: 'Wadah khusus bersegel untuk Baterai Bekas, Lampu Neon, E-Waste & Residu Medis.',
    descEn: 'Sealed hazmat bin for Used Batteries, Fluorescent Tubes, E-Waste & Medical Residue.',
    enabledInPhase1: true,
    capacitiesByLevel: [2, 4, 6, 8, 10, 25],
    costsByLevelRp: [45_000, 95_000, 185_000, 340_000, 620_000, 1_200_000],
    accentHex: '#6366f1',
  },
};

export const TOOL_DEFS: Record<ToolId, ToolDef> = {
  rubber_gloves: {
    id: 'rubber_gloves',
    tier: 1,
    nameId: 'Sarung Tangan Karet',
    nameEn: 'Rubber Gloves',
    descId: 'Hilangkan efek lambat & kuras stamina saat pegang sampah Kotor (Dirty) & Organik.',
    descEn: 'Removes slow/stamina drag when handling Dirty & Organic waste.',
    maxLevel: 1,
    costsByLevelRp: [3_000],
  },
  cutproof_gloves: {
    id: 'cutproof_gloves',
    tier: 1,
    nameId: 'Sarung Tangan Anti-Sayat',
    nameEn: 'Cut-Proof Gloves',
    descId: 'Lindungi tangan dari luka stamina saat mungut sampah Tajam (Sharp: Besi Tua & Beling).',
    descEn: 'Prevents stamina injury when picking Sharp waste (Rusty Iron & Broken Glass).',
    maxLevel: 1,
    costsByLevelRp: [8_500],
    requiresToolId: 'rubber_gloves',
  },
  safety_boots: {
    id: 'safety_boots',
    tier: 1,
    nameId: 'Sepatu Boot Karet',
    nameEn: 'Heavy Safety Boots',
    descId: '+20% / +40% / +60% kecepatan jalan di lereng TPA Bantar Gebang.',
    descEn: '+20% / +40% / +60% walking speed across the Bantar Gebang landfill slope.',
    maxLevel: 3,
    costsByLevelRp: [7_000, 35_000, 95_000],
  },
  sorting_hook: {
    id: 'sorting_hook',
    tier: 1,
    nameId: 'Pengait Sortir',
    nameEn: 'Sorting Hook',
    descId: 'Jangkauan pungut lebih luas & pengambilan jauh lebih cepat (Lv.Max: Sapuan Pro).',
    descEn: 'Wider pickup reach & snappier scavenging cadence (Lv.Max: Pro Sweep).',
    maxLevel: 3,
    costsByLevelRp: [5_000, 28_000, 110_000],
  },
  hand_magnet: {
    id: 'hand_magnet',
    tier: 1,
    nameId: 'Magnet Tangan',
    nameEn: 'Hand Magnet',
    descId: 'Otomatis menarik sampah Metallic (Kaleng & Besi) dari jarak lebih jauh.',
    descEn: 'Auto-pulls Metallic waste (Cans & Iron) from a wider radius.',
    maxLevel: 3,
    costsByLevelRp: [12_000, 48_000, 160_000],
  },
  handcart: {
    id: 'handcart',
    tier: 1,
    nameId: 'Gerobak Dorong',
    nameEn: 'Push Handcart',
    descId: 'Kalikan kapasitas semua tas kelompok ×2.5 & munculkan gerobak di belakang karakter.',
    descEn: 'Multiplies all unlocked group bag capacities ×2.5 with a visible pushcart.',
    maxLevel: 1,
    costsByLevelRp: [24_000],
  },
  cargo_bike: {
    id: 'cargo_bike',
    tier: 1,
    nameId: 'Sepeda Bak / Onthel Sampah',
    nameEn: 'Cargo Waste Bicycle',
    descId: 'Gesit di jalan aspal (12 m/s) & kapasitas tas ×3.5!',
    descEn: 'Agile on asphalt (12 m/s) with ×3.5 bag capacity!',
    maxLevel: 1,
    costsByLevelRp: [85_000],
    requiresToolId: 'handcart',
  },
  motor_cart: {
    id: 'motor_cart',
    tier: 2,
    nameId: 'Becak Motor / Viar Roda 3',
    nameEn: 'Motorized Viar Trike',
    descId: 'Laju 18 m/s & kapasitas semua tas ×5!',
    descEn: 'Cruises at 18 m/s with ×5 bag capacity!',
    maxLevel: 1,
    costsByLevelRp: [280_000],
    requiresToolId: 'cargo_bike',
  },
  pickup_truck: {
    id: 'pickup_truck',
    tier: 2,
    nameId: 'Mobil Pick-up Bak Terbuka',
    nameEn: 'Open-Bed Pickup Truck',
    descId: 'Kapasitas tas ×10, laju 26 m/s, bebas penalti beban bal, & Ojek gratis!',
    descEn: '×10 bag capacity, 26 m/s speed, zero bale encumbrance, & free Ojek!',
    maxLevel: 1,
    costsByLevelRp: [950_000],
    requiresToolId: 'motor_cart',
  },
  mini_dump_truck: {
    id: 'mini_dump_truck',
    tier: 2,
    nameId: 'Mini Dump Truck / Truk Engkel TPA',
    nameEn: 'Mini Dump Truck',
    descId: 'Armada puncak: kapasitas tas ×20, laju 32 m/s, bebas beban & kebal Terjeblos!',
    descEn: 'Peak rig: ×20 bag capacity, 32 m/s speed, zero encumbrance & immune to mud sink!',
    maxLevel: 1,
    costsByLevelRp: [2_400_000],
    requiresToolId: 'pickup_truck',
  },
  respirator_mask: {
    id: 'respirator_mask',
    tier: 2,
    nameId: 'Masker Respirator Karbon',
    nameEn: 'Carbon Respirator Mask',
    descId: 'Mengurangi paparan uap merkuri/B3 & bau lindi hingga 60%.',
    descEn: 'Reduces mercury/hazmat fume exposure and leachate fatigue by 60%.',
    maxLevel: 1,
    costsByLevelRp: [32_000],
    requiresToolId: 'rubber_gloves',
  },
  hazmat_suit: {
    id: 'hazmat_suit',
    tier: 2,
    nameId: 'Baju Hazmat Kuning (B3)',
    nameEn: 'Yellow Hazmat Suit (B3)',
    descId: 'Perlindungan penuh Grup E (Baterai, Neon, E-Waste, Medis) tanpa penalti racun.',
    descEn: 'Full protection for Group E waste (Batteries, Neon, E-Waste, Medical) with zero toxic penalty.',
    maxLevel: 1,
    costsByLevelRp: [95_000],
    requiresToolId: 'respirator_mask',
  },
  apd_full: {
    id: 'apd_full',
    tier: 2,
    nameId: 'APD Lengkap Pro',
    nameEn: 'Full Pro PPE Suit',
    descId: 'Hilangkan total pengurasan stamina dari semua tag & +100% regenerasi stamina.',
    descEn: 'Eliminates all tag-induced stamina drain & doubles stamina recovery.',
    maxLevel: 1,
    costsByLevelRp: [220_000],
    requiresToolId: 'cutproof_gloves',
  },
};

export const BAG_IDS: readonly BagId[] = [
  'bag_plastic',
  'bag_paper_textile',
  'bag_organic',
  'bag_metal_glass',
  'bag_hazmat',
];

export const TOOL_IDS: readonly ToolId[] = [
  'rubber_gloves',
  'cutproof_gloves',
  'safety_boots',
  'sorting_hook',
  'hand_magnet',
  'handcart',
  'cargo_bike',
  'motor_cart',
  'pickup_truck',
  'mini_dump_truck',
  'respirator_mask',
  'hazmat_suit',
  'apd_full',
];

export const MILESTONES: readonly MilestoneDef[] = [
  {
    kg: 50,
    titleId: '50 kg Terkelola!',
    titleEn: '50 kg Processed!',
    factId: '50 kg baru setara sampah harian ~65 warga Jakarta — dan 1 truk oranye membawa 160 kali lipatnya!',
    factEn: '50 kg is only one day of waste from ~65 Jakarta residents — a single orange truck dumps 160× that!',
  },
  {
    kg: 250,
    titleId: '250 kg Terkelola!',
    titleEn: '250 kg Processed!',
    factId: 'Tahukah kamu? Bantar Gebang menerima ~7.500 ton sampah setiap hari. Kamu baru menahan ~3 detik pasokan!',
    factEn: 'Fun fact: Bantar Gebang receives ~7,500 tons every day. You just offset ~3 seconds of inflow!',
  },
  {
    kg: 1_000,
    titleId: '1 Ton Pertama!',
    titleEn: 'First 1 Ton Cleared!',
    factId: 'Kamu sudah mengolah 1 ton = setara 11 detik sampah harian Jakarta! Mesin Tier 2 mulai terasa manfaatnya.',
    factEn: 'You processed 1 ton = 11 seconds of Jakarta daily waste! Tier 2 value machines are paying off.',
  },
  {
    kg: 5_000,
    titleId: '5 Ton — Master Tier 2!',
    titleEn: '5 Tons — Tier 2 Master!',
    factId: '5 ton luar biasa untuk kerja solo, tapi truk masih unggul jauh! Siap rekrut pekerja & bot di Tier 2.5!',
    factEn: '5 tons solo is heroic, yet the trucks still outpace you! Get ready to hire workers & bots in Tier 2.5!',
    isPhase1Finale: true,
  },
];

export const SATIRICAL_FACTS_ID: readonly string[] = [
  'Bantar Gebang menampung ~55 juta ton sampah — tinggi gunungnya setara gedung 16 lantai!',
  'Setiap hari, ~1.200 rit truk sampah mengantar ~7.500 ton sampah Jakarta ke Bantar Gebang.',
  '1 botol plastik PET butuh ~450 tahun untuk terurai alami, tapi cuma butuh 3 detik untuk dibuang sembarangan.',
  'Lebih dari 50% sampah Indonesia adalah sampah organik yang sebenarnya bisa jadi kompos & pakan maggot BSF!',
  'Memilah sampah sejak dari rumah bisa memangkas beban TPA hingga lebih dari separuhnya.',
];

export const SATIRICAL_FACTS_EN: readonly string[] = [
  'Bantar Gebang holds ~55 million tons of waste — mountains as tall as a 16-story building!',
  'Every day, ~1,200 garbage truck trips haul ~7,500 tons of Jakarta waste into Bantar Gebang.',
  'A single PET bottle takes ~450 years to decompose, yet only 3 seconds to toss away.',
  'Over 50% of Indonesia’s waste is organic — perfect feedstock for compost and BSF maggot farms!',
  'Sorting waste at the source can cut landfill load by more than half.',
];
