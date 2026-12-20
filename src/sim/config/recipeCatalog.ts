import { STATION_IDS, type StationId } from './stationCatalog';

export interface RecipeIngredient {
  materialId: string;
  /** Mass consumed per 1 batch cycle (kg). */
  kg: number;
}

export interface RecipeProduct {
  materialId: string;
  /** Mass produced per 1 batch cycle (kg). */
  kg: number;
  /** True for secondary outputs (POC, Kasgot, BSF Oil, Digestate, Tire Steel Wire, etc.). */
  isByproduct?: boolean;
}

export interface StationRecipeDef {
  id: string;
  stationId: StationId;
  mode?: string;
  inputs: readonly RecipeIngredient[];
  outputs: readonly RecipeProduct[];
  baseDurationSec: number;
  /** Environmental score delta per completed batch (positive for B3 neutralization / biogas). */
  environmentScoreDelta?: number;
  /** Municipal tipping subsidy per batch (Rp) for non-recyclable B3/medical waste. */
  subsidyRpPerBatch?: number;
  /** Net energy kWh per batch (positive = consumed, negative = generated for Tier 3-4 Power Grid). */
  energyKwhPerBatch?: number;
  eduProcessSummaryId: string;
  eduProcessSummaryEn: string;
}

/**
 * Complete multi-input / multi-output recipe catalog covering 23/23 raw waste items
 * across Groups A-E (including 100% of Group E B3/E-Waste) per research/01 & research/02.
 */
export const RECIPE_CATALOG: readonly StationRecipeDef[] = [
  // ==================== GROUP C: PLASTIK (4-STAGE PET/HDPE + SACHET + EPS + TIRE) ====================
  {
    id: 'rec_pet_wash_dirty',
    stationId: 'plastic_washer',
    inputs: [{ materialId: 'plastic_pet_dirty', kg: 5 }],
    outputs: [{ materialId: 'mat_pet_washed', kg: 4.25 }], // 85% yield (-15% label/cap/dirt)
    baseDurationSec: 5,
    energyKwhPerBatch: 0.4,
    eduProcessSummaryId: 'Lepas label, cuci air hangat & bilas membuang ~15% lumpur dan tutup beda jenis.',
    eduProcessSummaryEn: 'Label stripping & hot wash removes ~15% dirt, labels, and mixed caps.',
  },
  {
    id: 'rec_pet_wash_clear',
    stationId: 'plastic_washer',
    inputs: [{ materialId: 'plastic_pet_clear', kg: 5 }],
    outputs: [{ materialId: 'mat_pet_washed', kg: 4.8 }], // 96% yield
    baseDurationSec: 4,
    energyKwhPerBatch: 0.3,
    eduProcessSummaryId: 'Sterilisasi ringan botol PET bening dengan penyusutan hanya ~4%.',
    eduProcessSummaryEn: 'Light rinse sterilization of clear PET bottles with minimal ~4% loss.',
  },
  {
    id: 'rec_pet_bale_washed',
    stationId: 'hydraulic_baler',
    inputs: [{ materialId: 'mat_pet_washed', kg: 25 }],
    outputs: [{ materialId: 'mat_pet_bale', kg: 25 }], // 100% packed 25 kg bale
    baseDurationSec: 6,
    energyKwhPerBatch: 0.5,
    eduProcessSummaryId: 'Press hidrolik memadatkan 25 kg botol bersih menjadi 1 Bal standar Pengepul Besar.',
    eduProcessSummaryEn: 'Hydraulic press compacts 25 kg washed bottles into 1 standard collector bale.',
  },
  {
    id: 'rec_pet_bale_clear',
    stationId: 'hydraulic_baler',
    inputs: [{ materialId: 'plastic_pet_clear', kg: 25 }],
    outputs: [{ materialId: 'mat_pet_bale', kg: 25 }],
    baseDurationSec: 6,
    energyKwhPerBatch: 0.5,
    eduProcessSummaryId: 'Botol PET bening yang sudah bersih langsung dipress menjadi bal 25 kg.',
    eduProcessSummaryEn: 'Clean clear PET bottles pressed directly into 25 kg bales.',
  },
  {
    id: 'rec_pet_shred_washed',
    stationId: 'plastic_shredder',
    inputs: [{ materialId: 'mat_pet_washed', kg: 10 }],
    outputs: [{ materialId: 'mat_pet_flakes', kg: 9.4 }], // 94% yield
    baseDurationSec: 7,
    energyKwhPerBatch: 1.0,
    eduProcessSummaryId: 'Pencacahan rotari, pemisah float-sink & friction wash menghasilkan flakes rPET.',
    eduProcessSummaryEn: 'Rotary shredding, float-sink separation & friction washing produce rPET flakes.',
  },
  {
    id: 'rec_pet_shred_bale',
    stationId: 'plastic_shredder',
    inputs: [{ materialId: 'mat_pet_bale', kg: 25 }],
    outputs: [{ materialId: 'mat_pet_flakes', kg: 23.5 }], // 94% yield
    baseDurationSec: 12,
    energyKwhPerBatch: 2.0,
    eduProcessSummaryId: 'Membongkar 1 bal PET 25 kg langsung menjadi Jumbo Sack serpih rPET.',
    eduProcessSummaryEn: 'Processes a full 25 kg PET bale into washed rPET flakes.',
  },
  {
    id: 'rec_pet_extrude',
    stationId: 'plastic_extruder',
    inputs: [{ materialId: 'mat_pet_flakes', kg: 20 }],
    outputs: [{ materialId: 'prod_pet_pellets', kg: 19 }], // 95% yield
    baseDurationSec: 9,
    energyKwhPerBatch: 2.4,
    eduProcessSummaryId: 'Ekstrusi 260–280°C + filtrasi lelehan mengubah flakes menjadi bijih plastik rPET.',
    eduProcessSummaryEn: '260–280°C extrusion and melt filtration turns flakes into rPET pellets.',
  },

  // HDPE
  {
    id: 'rec_hdpe_reuse',
    stationId: 'thrift_repair',
    inputs: [{ materialId: 'plastic_hdpe', kg: 5 }],
    outputs: [{ materialId: 'prod_patched_bucket', kg: 4.75 }], // 95% yield
    baseDurationSec: 5,
    energyKwhPerBatch: 0.1,
    eduProcessSummaryId: 'Menambal & membersihkan ember HDPE layak pakai tanpa energi peleburan.',
    eduProcessSummaryEn: 'Patching and cleaning intact HDPE buckets avoids melting energy.',
  },
  {
    id: 'rec_hdpe_wash',
    stationId: 'plastic_washer',
    inputs: [{ materialId: 'plastic_hdpe', kg: 5 }],
    outputs: [{ materialId: 'mat_hdpe_washed', kg: 4.5 }], // 90% yield
    baseDurationSec: 5,
    energyKwhPerBatch: 0.4,
    eduProcessSummaryId: 'Cuci serpih ember/jeriken keras HDPE dari residu sabun dan tanah.',
    eduProcessSummaryEn: 'Washes rigid HDPE bucket and jerrycan scrap free of residue.',
  },
  {
    id: 'rec_hdpe_bale',
    stationId: 'hydraulic_baler',
    inputs: [{ materialId: 'mat_hdpe_washed', kg: 25 }],
    outputs: [{ materialId: 'mat_hdpe_bale', kg: 25 }],
    baseDurationSec: 6,
    energyKwhPerBatch: 0.5,
    eduProcessSummaryId: 'Memadatkan plastik HDPE bersih menjadi bal 25 kg standar industri.',
    eduProcessSummaryEn: 'Compacts clean HDPE scrap into 25 kg industrial bales.',
  },
  {
    id: 'rec_hdpe_shred_washed',
    stationId: 'plastic_shredder',
    inputs: [{ materialId: 'mat_hdpe_washed', kg: 10 }],
    outputs: [{ materialId: 'mat_hdpe_flakes', kg: 9.3 }], // 93% yield
    baseDurationSec: 7,
    energyKwhPerBatch: 1.1,
    eduProcessSummaryId: 'Pencacahan keras menghasilkan flakes HDPE seragam siap ekstrusi.',
    eduProcessSummaryEn: 'Heavy shredding yields uniform HDPE flakes ready for extrusion.',
  },
  {
    id: 'rec_hdpe_shred_bale',
    stationId: 'plastic_shredder',
    inputs: [{ materialId: 'mat_hdpe_bale', kg: 25 }],
    outputs: [{ materialId: 'mat_hdpe_flakes', kg: 23.25 }], // 93% yield
    baseDurationSec: 12,
    energyKwhPerBatch: 2.2,
    eduProcessSummaryId: 'Mencacah 1 bal HDPE 25 kg menjadi serpih kering berkualitas.',
    eduProcessSummaryEn: 'Shreds one 25 kg HDPE bale into dry flakes.',
  },
  {
    id: 'rec_hdpe_extrude',
    stationId: 'plastic_extruder',
    inputs: [{ materialId: 'mat_hdpe_flakes', kg: 20 }],
    outputs: [{ materialId: 'prod_hdpe_pellets', kg: 19 }], // 95% yield
    baseDurationSec: 9,
    energyKwhPerBatch: 2.4,
    eduProcessSummaryId: 'Peleburan dan pemotongan pelet HDPE untuk pipa dan kontainer daur ulang.',
    eduProcessSummaryEn: 'Melts and pelletizes HDPE flakes for pipes and molded containers.',
  },

  // Sachet, Styrofoam, Tire
  {
    id: 'rec_sachet_wash',
    stationId: 'plastic_washer',
    inputs: [{ materialId: 'plastic_sachet', kg: 5 }],
    outputs: [{ materialId: 'mat_sachet_clean', kg: 4.0 }], // 80% yield
    baseDurationSec: 5,
    energyKwhPerBatch: 0.4,
    eduProcessSummaryId: 'Membilas sisa kopi/bumbu dari kemasan multilayer (-20% kotoran).',
    eduProcessSummaryEn: 'Rinses coffee and food residues from multilayer sachets (-20% mass).',
  },
  {
    id: 'rec_sachet_rdf',
    stationId: 'rdf_thermal_press',
    mode: 'rdf',
    inputs: [{ materialId: 'mat_sachet_clean', kg: 10 }],
    outputs: [{ materialId: 'prod_rdf_briquette', kg: 9.0 }], // 90% yield
    baseDurationSec: 6,
    energyKwhPerBatch: 1.2,
    eduProcessSummaryId: 'Press termal memadatkan multilayer jadi briket RDF bahan bakar tanur semen.',
    eduProcessSummaryEn: 'Thermal pressing turns sachets into RDF briquettes for cement kilns.',
  },
  {
    id: 'rec_sachet_paving',
    stationId: 'rdf_thermal_press',
    mode: 'paving',
    inputs: [{ materialId: 'mat_sachet_clean', kg: 10 }],
    outputs: [{ materialId: 'prod_plastic_paving', kg: 9.5 }], // 95% yield
    baseDurationSec: 7,
    energyKwhPerBatch: 1.4,
    eduProcessSummaryId: 'Pelelehan terkontrol sachet menghasilkan paving block plastik tahan air.',
    eduProcessSummaryEn: 'Controlled molding converts sachets into durable plastic paving blocks.',
  },
  {
    id: 'rec_styrofoam_densify',
    stationId: 'styrofoam_densifier',
    inputs: [{ materialId: 'plastic_styrofoam', kg: 5 }],
    outputs: [{ materialId: 'prod_ps_ingot', kg: 4.6 }], // 92% yield
    baseDurationSec: 7,
    energyKwhPerBatch: 1.1,
    eduProcessSummaryId: 'Kompaksi termal non-bakar mengurangi volume EPS ~90% menjadi ingot PS.',
    eduProcessSummaryEn: 'Safe non-burning compaction shrinks EPS foam ~90% into solid PS ingots.',
  },
  {
    id: 'rec_tire_thrift',
    stationId: 'thrift_repair',
    inputs: [{ materialId: 'plastic_tire', kg: 5 }],
    outputs: [{ materialId: 'prod_tire_planter', kg: 4.75 }], // 95% yield
    baseDurationSec: 8,
    energyKwhPerBatch: 0.1,
    eduProcessSummaryId: 'Pemotongan & pengecatan ban bekas jadi pot & kursi taman tahan cuaca.',
    eduProcessSummaryEn: 'Upcycles discarded tires into weatherproof garden planters and seating.',
  },
  {
    id: 'rec_tire_crumb',
    stationId: 'heavy_crusher',
    inputs: [{ materialId: 'plastic_tire', kg: 15 }],
    outputs: [
      { materialId: 'prod_rubber_crumb', kg: 12.75 }, // 85% crumb rubber
      { materialId: 'mat_steel_wire', kg: 1.5, isByproduct: true }, // 10% steel bead wire
    ],
    baseDurationSec: 8,
    energyKwhPerBatch: 1.8,
    eduProcessSummaryId: 'Mencacah ban bekas & memisahkan kawat baja sampingan (10%) dari crumb rubber (85%).',
    eduProcessSummaryEn: 'Shreds tires and recovers 10% steel bead wire alongside 85% crumb rubber.',
  },

  // ==================== GROUP A: ORGANIK & BIOFUEL (3 JALUR) ====================
  {
    id: 'rec_veg_shred',
    stationId: 'organic_shredder',
    inputs: [{ materialId: 'organic_veg', kg: 10 }],
    outputs: [{ materialId: 'mat_organic_chopped', kg: 9.8 }], // 98% yield
    baseDurationSec: 4,
    energyKwhPerBatch: 0.5,
    eduProcessSummaryId: 'Pencacahan memperluas permukaan mikroba agar kompos, BSF & biodigester lebih cepat.',
    eduProcessSummaryEn: 'Shredding increases surface area to accelerate compost, BSF, and biogas reactors.',
  },
  {
    id: 'rec_leaves_shred',
    stationId: 'organic_shredder',
    inputs: [{ materialId: 'organic_leaves', kg: 10 }],
    outputs: [{ materialId: 'mat_organic_chopped', kg: 9.5 }],
    baseDurationSec: 4,
    energyKwhPerBatch: 0.4,
    eduProcessSummaryId: 'Daun & ranting dicacah halus agar mudah dicampur atau dipress menjadi briket.',
    eduProcessSummaryEn: 'Dry leaves and twigs chipped finely for composting or briquetting.',
  },
  {
    id: 'rec_compost_chopped',
    stationId: 'rotary_composter',
    mode: 'compost',
    inputs: [{ materialId: 'mat_organic_chopped', kg: 20 }],
    outputs: [
      { materialId: 'prod_basic_compost', kg: 7.0 }, // 35%
      { materialId: 'prod_poc_liquid', kg: 3.0, isByproduct: true }, // 15%
    ],
    baseDurationSec: 8,
    energyKwhPerBatch: 0.6,
    environmentScoreDelta: 0.5,
    eduProcessSummaryId: 'Fermentasi aerob drum menghasilkan 35% kompos padat + 15% Pupuk Organik Cair.',
    eduProcessSummaryEn: 'Aerobic rotary fermentation yields 35% bulk compost plus 15% liquid POC.',
  },
  {
    id: 'rec_compost_raw_veg',
    stationId: 'rotary_composter',
    mode: 'compost',
    inputs: [{ materialId: 'organic_veg', kg: 20 }],
    outputs: [
      { materialId: 'prod_basic_compost', kg: 7.0 },
      { materialId: 'prod_poc_liquid', kg: 3.0, isByproduct: true },
    ],
    baseDurationSec: 10,
    energyKwhPerBatch: 0.7,
    environmentScoreDelta: 0.5,
    eduProcessSummaryId: 'Pengomposan langsung sayur/buah menghasilkan kompos dan POC (lebih lama dari cacahan).',
    eduProcessSummaryEn: 'Direct composting of unshredded scraps yields compost and liquid POC.',
  },
  {
    id: 'rec_bsf_biopond_chopped',
    stationId: 'bsf_biopond',
    inputs: [{ materialId: 'mat_organic_chopped', kg: 20 }],
    outputs: [
      { materialId: 'mat_fresh_larvae', kg: 5.6 }, // 28% fresh larvae
      { materialId: 'prod_kasgot', kg: 5.0, isByproduct: true }, // 25% frass
    ],
    baseDurationSec: 10,
    energyKwhPerBatch: 0.4,
    environmentScoreDelta: 0.8,
    eduProcessSummaryId: 'Larva BSF melahap bubur organik menjadi 28% larva segar + 25% pupuk kasgot.',
    eduProcessSummaryEn: 'BSF larvae bioconvert organic slurry into 28% fresh larvae plus 25% frass.',
  },
  {
    id: 'rec_bsf_biopond_raw',
    stationId: 'bsf_biopond',
    inputs: [{ materialId: 'organic_veg', kg: 20 }],
    outputs: [
      { materialId: 'mat_fresh_larvae', kg: 5.6 },
      { materialId: 'prod_kasgot', kg: 5.0, isByproduct: true },
    ],
    baseDurationSec: 12,
    energyKwhPerBatch: 0.4,
    environmentScoreDelta: 0.8,
    eduProcessSummaryId: 'Biokonversi langsung sayur mentah oleh maggot BSF menghasilkan larva & kasgot.',
    eduProcessSummaryEn: 'Direct BSF larval feeding converts raw veg scraps into larvae and frass.',
  },
  {
    id: 'rec_bsf_process',
    stationId: 'bsf_processor',
    inputs: [{ materialId: 'mat_fresh_larvae', kg: 10 }],
    outputs: [
      { materialId: 'prod_dried_maggot', kg: 4.3 }, // 43% (≈12% of original veg)
      { materialId: 'mat_bsf_oil', kg: 1.5, isByproduct: true }, // 15% (≈4.2% of original veg)
    ],
    baseDurationSec: 7,
    energyKwhPerBatch: 1.5,
    eduProcessSummaryId: 'Oven & screw press memisahkan maggot kering protein tinggi dan minyak BSF.',
    eduProcessSummaryEn: 'Drying & screw pressing separates high-protein dried maggots and BSF oil.',
  },
  {
    id: 'rec_biodigester_chopped',
    stationId: 'anaerobic_biodigester',
    inputs: [{ materialId: 'mat_organic_chopped', kg: 30 }],
    outputs: [
      { materialId: 'prod_biocng', kg: 5.4 }, // 18% eq Bio-CNG
      { materialId: 'prod_digestate', kg: 12.0, isByproduct: true }, // 40% digestate
    ],
    baseDurationSec: 12,
    energyKwhPerBatch: -3.5, // Net energy producer!
    environmentScoreDelta: 1.5,
    eduProcessSummaryId: 'Fermentasi anaerob menangkap metana (Bio-CNG) + pupuk digestate ramah lingkungan.',
    eduProcessSummaryEn: 'Anaerobic digestion captures methane as Bio-CNG plus clean digestate fertilizer.',
  },
  {
    id: 'rec_biodigester_raw',
    stationId: 'anaerobic_biodigester',
    inputs: [{ materialId: 'organic_veg', kg: 30 }],
    outputs: [
      { materialId: 'prod_biocng', kg: 5.4 },
      { materialId: 'prod_digestate', kg: 12.0, isByproduct: true },
    ],
    baseDurationSec: 14,
    energyKwhPerBatch: -3.2,
    environmentScoreDelta: 1.5,
    eduProcessSummaryId: 'Biodigester menerima organik mentah menghasilkan tabung Bio-CNG & digestate.',
    eduProcessSummaryEn: 'Raw organics anaerobically digested into Bio-CNG cylinders and digestate.',
  },
  {
    id: 'rec_biodiesel_b100',
    stationId: 'biofuel_reactor',
    inputs: [{ materialId: 'mat_bsf_oil', kg: 10 }],
    outputs: [
      { materialId: 'prod_biodiesel', kg: 9.0 }, // 90% biodiesel
      { materialId: 'prod_glycerol', kg: 1.0, isByproduct: true }, // 10% glycerol
    ],
    baseDurationSec: 10,
    energyKwhPerBatch: 1.8,
    environmentScoreDelta: 1.0,
    eduProcessSummaryId: 'Transesterifikasi mengubah minyak larva BSF menjadi Biodiesel B100 & gliserol.',
    eduProcessSummaryEn: 'Transesterification refines BSF oil into B100 biodiesel and glycerol.',
  },
  {
    id: 'rec_bone_meal',
    stationId: 'heavy_crusher',
    inputs: [{ materialId: 'organic_bone', kg: 15 }],
    outputs: [{ materialId: 'prod_bone_meal', kg: 13.2 }], // 88% yield
    baseDurationSec: 6,
    energyKwhPerBatch: 1.2,
    eduProcessSummaryId: 'Penghancuran berat menggiling tulang & cangkang jadi tepung kalsium.',
    eduProcessSummaryEn: 'Heavy jaw crushing mills bones and hard shells into calcium bone meal.',
  },
  {
    id: 'rec_leaves_compost',
    stationId: 'rotary_composter',
    mode: 'compost',
    inputs: [{ materialId: 'organic_leaves', kg: 20 }],
    outputs: [{ materialId: 'prod_carbon_compost', kg: 9.0 }], // 45% yield
    baseDurationSec: 8,
    energyKwhPerBatch: 0.5,
    eduProcessSummaryId: 'Pengomposan daun kering kaya karbon sebagai mulsa tanah alami.',
    eduProcessSummaryEn: 'Dry leaves composted into carbon-rich agricultural humus mulch.',
  },
  {
    id: 'rec_leaves_briquette',
    stationId: 'biomass_briquette_press',
    inputs: [{ materialId: 'organic_leaves', kg: 15 }],
    outputs: [{ materialId: 'prod_biomass_briquette', kg: 9.75 }], // 65% yield
    baseDurationSec: 6,
    energyKwhPerBatch: 0.9,
    eduProcessSummaryId: 'Memadatkan daun & ranting kering menjadi briket biomassa pengganti kayu bakar.',
    eduProcessSummaryEn: 'Compacts dry leaves into high-density biomass fuel briquettes.',
  },
  {
    id: 'rec_wood_thrift',
    stationId: 'thrift_repair',
    inputs: [{ materialId: 'organic_wood', kg: 5 }],
    outputs: [{ materialId: 'prod_repaired_furniture', kg: 4.5 }], // 90% yield
    baseDurationSec: 9,
    energyKwhPerBatch: 0.2,
    eduProcessSummaryId: 'Rekondisi palet & kayu layak pakai menjadi mebel fungsional.',
    eduProcessSummaryEn: 'Reclaims discarded pallets into refurbished wooden furniture.',
  },
  {
    id: 'rec_wood_sawdust',
    stationId: 'heavy_crusher',
    inputs: [{ materialId: 'organic_wood', kg: 15 }],
    outputs: [{ materialId: 'mat_sawdust', kg: 13.8 }], // 92% yield
    baseDurationSec: 6,
    energyKwhPerBatch: 1.2,
    eduProcessSummaryId: 'Menggiling kayu rusak menjadi serbuk kayu industri siap press pellet.',
    eduProcessSummaryEn: 'Grinds scrap wood into industrial sawdust for wood pellet fuel.',
  },
  {
    id: 'rec_wood_pellets',
    stationId: 'biomass_briquette_press',
    inputs: [{ materialId: 'mat_sawdust', kg: 15 }],
    outputs: [{ materialId: 'prod_wood_pellets', kg: 13.2 }], // 88% yield
    baseDurationSec: 6,
    energyKwhPerBatch: 1.0,
    eduProcessSummaryId: 'Ekstrusi serbuk kayu menjadi wood pellet biofuel standar co-firing.',
    eduProcessSummaryEn: 'Densifies sawdust into export-grade co-firing wood pellets.',
  },

  // ==================== GROUP B: KERTAS & TEKSTIL ====================
  {
    id: 'rec_cardboard_bale',
    stationId: 'hydraulic_baler',
    inputs: [{ materialId: 'paper_cardboard', kg: 25 }],
    outputs: [{ materialId: 'mat_cardboard_bale', kg: 25 }], // 100%
    baseDurationSec: 5,
    energyKwhPerBatch: 0.5,
    eduProcessSummaryId: 'Kardus kering dipress bal 25 kg agar mudah diangkut ke pabrik kertas.',
    eduProcessSummaryEn: 'Bales dry cardboard into 25 kg stacks ready for paper mills.',
  },
  {
    id: 'rec_cardboard_pulp_raw',
    stationId: 'paper_pulper',
    inputs: [{ materialId: 'paper_cardboard', kg: 20 }],
    outputs: [{ materialId: 'prod_paper_pulp', kg: 17.0 }], // 85%
    baseDurationSec: 7,
    energyKwhPerBatch: 1.3,
    eduProcessSummaryId: 'Hydro-pulper mengurai kardus menjadi bubur serat pulp daur ulang.',
    eduProcessSummaryEn: 'Hydro-pulping breaks cardboard into clean recycled paper fiber pulp.',
  },
  {
    id: 'rec_cardboard_pulp_bale',
    stationId: 'paper_pulper',
    inputs: [{ materialId: 'mat_cardboard_bale', kg: 25 }],
    outputs: [{ materialId: 'prod_paper_pulp', kg: 21.25 }], // 85%
    baseDurationSec: 8,
    energyKwhPerBatch: 1.5,
    eduProcessSummaryId: 'Mengolah 1 bal kardus penuh menjadi bal pulp siap cetak karton baru.',
    eduProcessSummaryEn: 'Pulps a full 25 kg cardboard bale into recycled packaging fiber.',
  },
  {
    id: 'rec_cardboard_compost',
    stationId: 'rotary_composter',
    mode: 'compost',
    inputs: [{ materialId: 'paper_cardboard', kg: 20 }],
    outputs: [{ materialId: 'prod_brown_compost', kg: 11.0 }], // 55%
    baseDurationSec: 7,
    energyKwhPerBatch: 0.5,
    eduProcessSummaryId: 'Serat selulosa kardus diurai menjadi kompos coklat penyeimbang karbon.',
    eduProcessSummaryEn: 'Cellulose cardboard fiber decomposes into high-carbon brown compost.',
  },
  {
    id: 'rec_paper_dirty_compost',
    stationId: 'rotary_composter',
    mode: 'compost',
    inputs: [{ materialId: 'paper_dirty', kg: 20 }],
    outputs: [{ materialId: 'prod_paper_compost', kg: 10.0 }], // 50%
    baseDurationSec: 7,
    energyKwhPerBatch: 0.5,
    eduProcessSummaryId: 'Kertas bungkus nasi berminyak dialihkan ke kompos alih-alih menumpuk di TPA.',
    eduProcessSummaryEn: 'Oil-soiled paper composted instead of rejected into open landfill.',
  },
  {
    id: 'rec_paper_dirty_rdf',
    stationId: 'rdf_thermal_press',
    mode: 'rdf',
    inputs: [{ materialId: 'paper_dirty', kg: 10 }],
    outputs: [{ materialId: 'prod_paper_rdf', kg: 7.5 }], // 75%
    baseDurationSec: 6,
    energyKwhPerBatch: 1.0,
    eduProcessSummaryId: 'Kertas kotor kering dipadatkan menjadi pelet RDF berkalor tinggi.',
    eduProcessSummaryEn: 'Densifies soiled paper into high-calorific RDF fuel pellets.',
  },
  {
    id: 'rec_clothes_wash',
    stationId: 'textile_washer',
    inputs: [{ materialId: 'textile_clothes', kg: 10 }],
    outputs: [{ materialId: 'mat_clean_clothes', kg: 9.5 }], // 95%
    baseDurationSec: 5,
    energyKwhPerBatch: 0.6,
    eduProcessSummaryId: 'Pencucian industri menghapus bau & kotoran sebelum kurasi Thrift.',
    eduProcessSummaryEn: 'Industrial wash strips odor and grime prior to Thrift curation.',
  },
  {
    id: 'rec_clothes_thrift_clean',
    stationId: 'thrift_repair',
    inputs: [{ materialId: 'mat_clean_clothes', kg: 5 }],
    outputs: [{ materialId: 'prod_thrift_fashion', kg: 4.5 }], // 90% @ Rp 18.500/kg
    baseDurationSec: 7,
    energyKwhPerBatch: 0.2,
    eduProcessSummaryId: 'Pakaian bersih dikurasi menjadi busana thrift bernilai puncak.',
    eduProcessSummaryEn: 'Cleaned garments curated into peak-margin thrift apparel.',
  },
  {
    id: 'rec_textile_scrap_mat',
    stationId: 'thrift_repair',
    inputs: [{ materialId: 'textile_scrap', kg: 5 }],
    outputs: [{ materialId: 'prod_woven_mat', kg: 4.25 }], // 85%
    baseDurationSec: 6,
    energyKwhPerBatch: 0.1,
    eduProcessSummaryId: 'Kain perca dijahit menjadi keset & kain majun industri bengkel.',
    eduProcessSummaryEn: 'Fabric scraps stitched into woven mats and industrial oil wipers.',
  },
  {
    id: 'rec_textile_scrap_rdf',
    stationId: 'rdf_thermal_press',
    mode: 'rdf',
    inputs: [{ materialId: 'textile_scrap', kg: 10 }],
    outputs: [{ materialId: 'prod_textile_rdf', kg: 9.0 }], // 90%
    baseDurationSec: 6,
    energyKwhPerBatch: 1.0,
    eduProcessSummaryId: 'Serat sintetis rusak dipress menjadi briket bahan bakar RDF tekstil.',
    eduProcessSummaryEn: 'Non-repairable textiles compacted into industrial RDF fuel bales.',
  },

  // ==================== GROUP D: LOGAM & KACA ====================
  {
    id: 'rec_alu_bale',
    stationId: 'hydraulic_baler',
    inputs: [{ materialId: 'metal_aluminum', kg: 25 }],
    outputs: [{ materialId: 'mat_alu_bale', kg: 25 }], // 100%
    baseDurationSec: 5,
    energyKwhPerBatch: 0.6,
    eduProcessSummaryId: 'Kaleng aluminium dipress bal padat 25 kg sebelum masuk tungku smelter.',
    eduProcessSummaryEn: 'Aluminum cans baled into dense 25 kg packs ready for smelting.',
  },
  {
    id: 'rec_alu_smelt',
    stationId: 'induction_smelter',
    inputs: [{ materialId: 'mat_alu_bale', kg: 25 }],
    outputs: [{ materialId: 'prod_alu_ingot', kg: 23.0 }], // 92%
    baseDurationSec: 10,
    energyKwhPerBatch: 3.5,
    eduProcessSummaryId: 'Smelter induksi melebur bal aluminium menjadi ingot murni (hemat 95% energi).',
    eduProcessSummaryEn: 'Induction smelting turns baled cans into pure ingots (95% energy saved).',
  },
  {
    id: 'rec_iron_shred',
    stationId: 'heavy_crusher',
    inputs: [{ materialId: 'metal_iron', kg: 15 }],
    outputs: [{ materialId: 'mat_iron_shred', kg: 14.4 }], // 96%
    baseDurationSec: 6,
    energyKwhPerBatch: 1.5,
    eduProcessSummaryId: 'Penghancuran berat menyeragamkan besi tua menjadi serpihan siap lebur.',
    eduProcessSummaryEn: 'Heavy crusher sizes scrap iron into uniform furnace-ready shreds.',
  },
  {
    id: 'rec_iron_smelt',
    stationId: 'induction_smelter',
    inputs: [{ materialId: 'mat_iron_shred', kg: 25 }],
    outputs: [{ materialId: 'prod_steel_ingot', kg: 22.5 }], // 90%
    baseDurationSec: 10,
    energyKwhPerBatch: 4.0,
    eduProcessSummaryId: 'Peleburan serpihan besi menjadi ingot baja konstruksi.',
    eduProcessSummaryEn: 'Smelts shredded scrap iron into recycled steel ingots.',
  },
  {
    id: 'rec_wire_smelt',
    stationId: 'induction_smelter',
    inputs: [{ materialId: 'mat_steel_wire', kg: 25 }],
    outputs: [{ materialId: 'prod_steel_ingot', kg: 22.5 }], // 90%
    baseDurationSec: 10,
    energyKwhPerBatch: 4.0,
    eduProcessSummaryId: 'Kawat baja sampingan ban bekas didaur ulang jadi ingot baja.',
    eduProcessSummaryEn: 'Tire bead steel wire melted down into structural steel ingots.',
  },
  {
    id: 'rec_aerosol_neutralize',
    stationId: 'hazmat_neutralizer',
    inputs: [{ materialId: 'metal_aerosol', kg: 5 }],
    outputs: [{ materialId: 'mat_neutral_tin', kg: 4.0 }], // 80%
    baseDurationSec: 8,
    energyKwhPerBatch: 1.4,
    environmentScoreDelta: 1.0,
    eduProcessSummaryId: 'Depressurize & pembersihan residu cat/propelan B3 sebelum peleburan aman.',
    eduProcessSummaryEn: 'Depressurizes and strips paint/propellant residue before safe smelting.',
  },
  {
    id: 'rec_tin_smelt',
    stationId: 'induction_smelter',
    inputs: [{ materialId: 'mat_neutral_tin', kg: 25 }],
    outputs: [{ materialId: 'prod_tin_ingot', kg: 23.0 }], // 92%
    baseDurationSec: 10,
    energyKwhPerBatch: 3.6,
    eduProcessSummaryId: 'Logam kaleng netral dilebur menjadi ingot timah/kaleng bersih.',
    eduProcessSummaryEn: 'Neutralized aerosol tin scrap smelted into clean ingots.',
  },
  {
    id: 'rec_glass_sterilize',
    stationId: 'glass_sterilizer',
    inputs: [{ materialId: 'glass_bottle', kg: 10 }],
    outputs: [{ materialId: 'prod_refill_bottle', kg: 9.5 }], // 95%
    baseDurationSec: 5,
    energyKwhPerBatch: 0.7,
    eduProcessSummaryId: 'Sterilisasi suhu tinggi & inspeksi retak botol kaca siap isi ulang.',
    eduProcessSummaryEn: 'High-heat sterilization and crack screening for refillable glass bottles.',
  },
  {
    id: 'rec_glass_cullet',
    stationId: 'heavy_crusher',
    inputs: [{ materialId: 'glass_shards', kg: 15 }],
    outputs: [{ materialId: 'prod_glass_cullet', kg: 14.4 }], // 96%
    baseDurationSec: 6,
    energyKwhPerBatch: 1.2,
    eduProcessSummaryId: 'Jaw crusher & ayak trommel menghasilkan cullet kaca untuk fiberglass.',
    eduProcessSummaryEn: 'Jaw crusher and trommel sieve refine glass shards into furnace cullet.',
  },

  // ==================== GROUP E: B3 & E-WASTE (100% TERKELOLA!) ====================
  {
    id: 'rec_battery_neutralize',
    stationId: 'hazmat_neutralizer',
    inputs: [{ materialId: 'hazmat_battery', kg: 5 }],
    outputs: [{ materialId: 'mat_black_mass', kg: 3.5 }], // 70%
    baseDurationSec: 8,
    energyKwhPerBatch: 1.6,
    environmentScoreDelta: 1.0,
    eduProcessSummaryId: 'Discharge & pencacahan aman menghasilkan serbuk black mass kaya mineral.',
    eduProcessSummaryEn: 'Safe discharge and shredding yields lithium/zinc-rich black mass.',
  },
  {
    id: 'rec_battery_extract',
    stationId: 'ewaste_extractor',
    inputs: [{ materialId: 'mat_black_mass', kg: 5 }],
    outputs: [{ materialId: 'prod_lithium_zinc', kg: 3.9 }], // 78% (~55% total from raw)
    baseDurationSec: 12,
    energyKwhPerBatch: 2.8,
    environmentScoreDelta: 2.0,
    eduProcessSummaryId: 'Hidrometalurgi memulihkan konsentrat litium & seng bernilai tinggi.',
    eduProcessSummaryEn: 'Hydrometallurgy recovers strategic lithium & zinc concentrate.',
  },
  {
    id: 'rec_neon_neutralize',
    stationId: 'hazmat_neutralizer',
    inputs: [{ materialId: 'hazmat_neon', kg: 5 }],
    outputs: [
      { materialId: 'prod_glass_cullet', kg: 3.75 }, // 75% cullet
      { materialId: 'prod_rare_phosphor', kg: 0.75, isByproduct: true }, // 15% rare phosphor
    ],
    baseDurationSec: 8,
    energyKwhPerBatch: 1.5,
    environmentScoreDelta: 2.0,
    eduProcessSummaryId: 'Penangkapan vakum merkuri memisahkan 75% kaca cullet + 15% fosfor netral.',
    eduProcessSummaryEn: 'Vacuum mercury capture separates 75% clean cullet plus 15% rare phosphor.',
  },
  {
    id: 'rec_ewaste_repair',
    stationId: 'thrift_repair',
    inputs: [{ materialId: 'hazmat_ewaste', kg: 5 }],
    outputs: [{ materialId: 'prod_refurbished_elec', kg: 4.25 }], // 85%
    baseDurationSec: 10,
    energyKwhPerBatch: 0.5,
    environmentScoreDelta: 1.0,
    eduProcessSummaryId: 'Servis & kanibalisasi komponen menghidupkan kembali elektronik bekas.',
    eduProcessSummaryEn: 'Diagnostics and repair restore discarded electronics for reuse.',
  },
  {
    id: 'rec_ewaste_urban_mining',
    stationId: 'ewaste_extractor',
    inputs: [{ materialId: 'hazmat_ewaste', kg: 5 }],
    outputs: [
      { materialId: 'prod_gold_copper_conc', kg: 1.0 }, // 20% precious metals
      { materialId: 'mat_hdpe_flakes', kg: 2.25, isByproduct: true }, // 45% casing flakes
    ],
    baseDurationSec: 12,
    energyKwhPerBatch: 3.0,
    environmentScoreDelta: 2.0,
    eduProcessSummaryId: 'Urban mining mengekstrak 20% konsentrat emas/tembaga + 45% casing HDPE.',
    eduProcessSummaryEn: 'Urban mining extracts 20% gold/copper concentrate plus 45% HDPE flakes.',
  },
  {
    id: 'rec_medical_incinerate',
    stationId: 'rotary_incinerator',
    inputs: [{ materialId: 'hazmat_medical', kg: 10 }],
    outputs: [{ materialId: 'prod_inert_ash', kg: 1.5 }], // 15% inert ash
    baseDurationSec: 10,
    energyKwhPerBatch: -2.0, // Generates credit electricity!
    subsidyRpPerBatch: 80_000, // Rp 8.000/kg municipal tipping fee
    environmentScoreDelta: 3.0,
    eduProcessSummaryId: 'Insinerasi >1.000°C + scrubber memusnahkan patogen, menghasilkan abu netral & subsidi Pemda.',
    eduProcessSummaryEn: '>1,000°C scrubbed incineration destroys pathogens, yielding inert ash and municipal subsidy.',
  },
  // ==================== PHASE I: 10 CUTTING-EDGE RECIPES (CLUSTER 6) ====================
  {
    id: 'rec_nir_pet_dirty',
    stationId: 'nir_optical_table',
    inputs: [{ materialId: 'plastic_pet_dirty', kg: 10 }],
    outputs: [{ materialId: 'prod_nir_pet_grade_a', kg: 8.8 }],
    baseDurationSec: 4,
    energyKwhPerBatch: 0.6,
    environmentScoreDelta: 1.0,
    eduProcessSummaryId: 'Sensor NIR AI memisahkan 88% PET Grade-A murni langsung dari aliran campur.',
    eduProcessSummaryEn: 'NIR AI optics recover 88% Grade-A pure PET directly from mixed streams.',
  },
  {
    id: 'rec_nir_pet_clear',
    stationId: 'nir_optical_table',
    inputs: [{ materialId: 'plastic_pet_clear', kg: 10 }],
    outputs: [{ materialId: 'prod_nir_pet_grade_a', kg: 9.6 }],
    baseDurationSec: 3,
    energyKwhPerBatch: 0.4,
    environmentScoreDelta: 1.0,
    eduProcessSummaryId: 'Pemindaian optik cepat botol PET bening dengan efisiensi pemulihan 96%.',
    eduProcessSummaryEn: 'High-speed optical sorting of clear PET bottles with 96% recovery yield.',
  },
  {
    id: 'rec_petase_flakes',
    stationId: 'petase_bioreactor',
    inputs: [{ materialId: 'mat_pet_flakes', kg: 10 }],
    outputs: [{ materialId: 'prod_rpet_monomer_virgin', kg: 9.0 }],
    baseDurationSec: 12,
    energyKwhPerBatch: 1.4,
    environmentScoreDelta: 4.5,
    eduProcessSummaryId: 'Enzim PETase/MHETase memecah flakes PET menjadi monomer murni (-92% CO₂).',
    eduProcessSummaryEn: 'PETase/MHETase enzymes depolymerize flakes into virgin-grade monomer (-92% CO₂).',
  },
  {
    id: 'rec_petase_polyester',
    stationId: 'petase_bioreactor',
    inputs: [{ materialId: 'textile_scrap', kg: 10 }],
    outputs: [{ materialId: 'prod_rpet_monomer_virgin', kg: 6.5 }],
    baseDurationSec: 14,
    energyKwhPerBatch: 1.8,
    environmentScoreDelta: 4.0,
    eduProcessSummaryId: 'Enzim mengurai poliester kain perca menjadi bahan baku botol rPET baru.',
    eduProcessSummaryEn: 'Enzymatic hydrolysis turns polyester textile scraps into new rPET feedstock.',
  },
  {
    id: 'rec_pyrolysis_sachet_scrubbed',
    stationId: 'catalytic_pyrolysis',
    mode: 'pyrolysis_scrubbed',
    inputs: [{ materialId: 'plastic_sachet', kg: 10 }],
    outputs: [{ materialId: 'prod_pyrolysis_syncrude', kg: 5.5 }],
    baseDurationSec: 10,
    energyKwhPerBatch: 2.2,
    environmentScoreDelta: 1.5,
    eduProcessSummaryId: 'Pirolisis katalitik + scrubber sulfur mengubah sachet residu jadi BBM bersih.',
    eduProcessSummaryEn: 'Catalytic pyrolysis with sulfur scrubber converts sachets into clean syncrude.',
  },
  {
    id: 'rec_pyrolysis_sachet_raw',
    stationId: 'catalytic_pyrolysis',
    mode: 'pyrolysis_raw',
    inputs: [{ materialId: 'plastic_sachet', kg: 10 }],
    outputs: [{ materialId: 'prod_pyrolysis_syncrude', kg: 6.2 }],
    baseDurationSec: 7,
    energyKwhPerBatch: 1.5,
    environmentScoreDelta: -3.5, // Sulfur emission penalty when scrubber is bypassed!
    eduProcessSummaryId: 'Pirolisis cepat tanpa scrubber: hasil sedikit lebih tinggi namun memicu emisi sulfur (-3,5 skor lingkungan).',
    eduProcessSummaryEn: 'Unscrubbed fast pyrolysis: slightly higher yield but triggers sulfur emission penalty (-3.5 env score).',
  },
  {
    id: 'rec_htc_biochar_veg',
    stationId: 'htc_biochar_reactor',
    inputs: [{ materialId: 'organic_veg', kg: 20 }],
    outputs: [{ materialId: 'prod_htc_biochar', kg: 6.0 }],
    baseDurationSec: 11,
    energyKwhPerBatch: 1.6,
    environmentScoreDelta: 5.0,
    eduProcessSummaryId: 'Karbonisasi hidrotermal biomassa basah mengunci karbon & menghasilkan Kredit Karbon.',
    eduProcessSummaryEn: 'Hydrothermal carbonization locks wet biomass carbon and earns Carbon Credits.',
  },
  {
    id: 'rec_htc_biochar_leaves',
    stationId: 'htc_biochar_reactor',
    inputs: [{ materialId: 'organic_leaves', kg: 15 }],
    outputs: [{ materialId: 'prod_htc_biochar', kg: 7.5 }],
    baseDurationSec: 9,
    energyKwhPerBatch: 1.2,
    environmentScoreDelta: 5.5,
    eduProcessSummaryId: 'Daun kering berkarbon tinggi diubah menjadi Biochar HTC penyubur tanah.',
    eduProcessSummaryEn: 'High-carbon dry leaves convert cleanly into soil-enriching HTC Biochar.',
  },
  {
    id: 'rec_bioleach_ewaste',
    stationId: 'bioleaching_lab',
    inputs: [{ materialId: 'hazmat_ewaste', kg: 10 }],
    outputs: [{ materialId: 'prod_bioleached_metals', kg: 2.2 }],
    baseDurationSec: 16,
    energyKwhPerBatch: 2.0,
    environmentScoreDelta: 5.0,
    subsidyRpPerBatch: 45_000,
    eduProcessSummaryId: 'Bakteri Acidithiobacillus melarutkan emas & tembaga dari PCB tanpa sianida.',
    eduProcessSummaryEn: 'Acidithiobacillus bacteria recover gold & copper from PCBs without cyanide.',
  },
  {
    id: 'rec_bioleach_battery',
    stationId: 'bioleaching_lab',
    inputs: [{ materialId: 'hazmat_battery', kg: 10 }],
    outputs: [{ materialId: 'prod_bioleached_metals', kg: 1.8 }],
    baseDurationSec: 15,
    energyKwhPerBatch: 1.9,
    environmentScoreDelta: 4.5,
    subsidyRpPerBatch: 40_000,
    eduProcessSummaryId: 'Bioleaching mengekstrak kobalt & nikel dari baterai bekas secara aman.',
    eduProcessSummaryEn: 'Bioleaching safely recovers cobalt and nickel from spent batteries.',
  },
];

export const RECIPE_BY_ID: Readonly<Record<string, StationRecipeDef>> = Object.fromEntries(
  RECIPE_CATALOG.map((r) => [r.id, r]),
);

export const RECIPES_BY_STATION_ID: Readonly<Record<StationId, readonly StationRecipeDef[]>> = (() => {
  const map = Object.fromEntries(
    STATION_IDS.map((id) => [id, [] as StationRecipeDef[]]),
  ) as Record<StationId, StationRecipeDef[]>;
  for (const r of RECIPE_CATALOG) {
    map[r.stationId].push(r);
  }
  return map;
})();

export const RECIPES_BY_INPUT_ID: Readonly<Record<string, readonly StationRecipeDef[]>> = (() => {
  const map: Record<string, StationRecipeDef[]> = {};
  for (const r of RECIPE_CATALOG) {
    for (const ing of r.inputs) {
      if (!map[ing.materialId]) map[ing.materialId] = [];
      map[ing.materialId].push(r);
    }
  }
  return map;
})();
