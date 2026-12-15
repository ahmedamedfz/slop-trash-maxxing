import type { MachineId, WasteTag } from '../types';

export interface MachineDef {
  id: MachineId;
  nameId: string;
  nameEn: string;
  descId: string;
  descEn: string;
  /** Layer 1 tag constraints checked alongside item recipes[]. */
  requireAnyTags: readonly WasteTag[];
  excludeTags: readonly WasteTag[];
  maxLevel: number;
  /** Costs for Lv.1 (unlock) through Lv.5. */
  upgradeCostsRp: readonly number[];
  /** Base hopper queue capacity at Lv.1 (+3 per level). */
  baseHopperCapacity: number;
  accentHex: string;
}

export const MACHINE_DEFS: Record<MachineId, MachineDef> = {
  washer: {
    id: 'washer',
    nameId: 'Mesin Cuci Sampah (Washer)',
    nameEn: 'Waste Washer',
    descId: 'Menghilangkan penalti Kotor (-60%) & otomatis meneruskan ke Thrift/Press jika terbuka.',
    descEn: 'Strips the Dirty (-60%) penalty & auto-forwards to Thrift/Press when unlocked.',
    requireAnyTags: ['Dirty'],
    excludeTags: ['Toxic'],
    maxLevel: 5,
    upgradeCostsRp: [18_000, 45_000, 110_000, 260_000, 580_000],
    baseHopperCapacity: 6,
    accentHex: '#0ea5e9',
  },
  composter: {
    id: 'composter',
    nameId: 'Komposter & Kandang Maggot BSF',
    nameEn: 'Composter & BSF Maggot Farm',
    descId: 'Mengolah sampah Organik menjadi Kompos (cepat) atau Maggot BSF Kering (cuan tinggi).',
    descEn: 'Converts Organic waste into fast Compost or high-margin Dried BSF Maggots.',
    requireAnyTags: ['Organic'],
    excludeTags: ['Toxic', 'Hard'],
    maxLevel: 5,
    upgradeCostsRp: [22_000, 55_000, 130_000, 310_000, 680_000],
    baseHopperCapacity: 6,
    accentHex: '#22c55e',
  },
  crusher: {
    id: 'crusher',
    nameId: 'Heavy Crusher (Penghancur Berat)',
    nameEn: 'Heavy Crusher',
    descId: 'Memecah material Keras (Tulang, Besi Tua, Beling) menjadi bahan industri bernilai tinggi.',
    descEn: 'Crushes Hard items (Bones, Scrap Iron, Glass Shards) into high-value industrial feedstock.',
    requireAnyTags: ['Hard'],
    excludeTags: ['Toxic'],
    maxLevel: 5,
    upgradeCostsRp: [42_000, 95_000, 220_000, 480_000, 1_050_000],
    baseHopperCapacity: 5,
    accentHex: '#f97316',
  },
  thrift: {
    id: 'thrift',
    nameId: 'Lapak Thrift & Meja Servis',
    nameEn: 'Thrift & Repair Bench',
    descId: 'Menyulap barang Reusable (Pakaian Layak, dll.) menjadi barang bekas kurasi berharga tinggi.',
    descEn: 'Turns Reusable items (Wearable Clothes, etc.) into high-profit curated secondhand goods.',
    requireAnyTags: ['Reusable'],
    excludeTags: ['Toxic'],
    maxLevel: 5,
    upgradeCostsRp: [35_000, 80_000, 185_000, 420_000, 920_000],
    baseHopperCapacity: 5,
    accentHex: '#ec4899',
  },
  press_rdf: {
    id: 'press_rdf',
    nameId: 'Press & Pencacah RDF / Biji Plastik',
    nameEn: 'RDF & Plastic Pellet Press',
    descId: 'Mencacah PET, Sachet, Kardus & Aluminium menjadi Biji Plastik, Paving RDF & Ingot.',
    descEn: 'Turns PET, Sachets, Cardboard & Aluminum into Pellets, RDF Paving Blocks & Ingots.',
    requireAnyTags: ['Recyclable', 'Combustible', 'Synthetic'],
    excludeTags: ['Toxic', 'Hard'],
    maxLevel: 5,
    upgradeCostsRp: [65_000, 150_000, 340_000, 750_000, 1_650_000],
    baseHopperCapacity: 6,
    accentHex: '#8b5cf6',
  },
};

export const MACHINE_IDS: readonly MachineId[] = [
  'washer',
  'composter',
  'crusher',
  'thrift',
  'press_rdf',
];

export function getMachineHopperCapacity(id: MachineId, level: number): number {
  if (level <= 0) return 0;
  return MACHINE_DEFS[id].baseHopperCapacity + (level - 1) * 3;
}

export function getMachineSpeedMultiplier(level: number): number {
  if (level <= 0) return 1;
  return 1 + (level - 1) * 0.35;
}

export function getMachineValueMultiplier(level: number): number {
  if (level <= 0) return 1;
  return 1 + (level - 1) * 0.25;
}
