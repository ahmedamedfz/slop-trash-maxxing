import type {
  PickupRejectReason,
  QualityPreset,
  ToolRackId,
  WasteGroup,
  WasteTag,
} from '../sim/types';

export interface Translations {
  // General & App
  appTitle: string;
  shop: string;
  close: string;
  build: string;
  upgrade: string;
  buy: string;
  maxed: string;
  locked: string;
  comingSoonPhase15: string;
  comingSoonTier25: string;
  levelShort: string;
  tierLabel: string;
  requiresPrefix: string;
  confirmReset: string;
  resetSave: string;
  recenterCamera: string;
  muteAudio: string;
  unmuteAudio: string;
  qualityLabel: string;
  drawCallsLabel: string;

  // Top HUD metrics
  rupiahLabel: string;
  totalClearedLabel: string;
  ofMountainSuffix: string;
  mountainRemainingLabel: string;
  netRateLabel: string;
  truckInLabel: string;
  truckDumpingNow: string;
  staminaLabel: string;
  exhaustedBadge: string;

  // Quality presets
  quality: Record<QualityPreset, string>;
  qualityShort: Record<QualityPreset, string>;

  // Compact HUD & Spatial / Diegetic / Meta UI
  compactClearedShort: string;
  compactMountainShort: string;
  dayShort: string;
  marketSurgeBadge: string;
  nightShiftHint: string;
  pickupScrollHint: string;
  nearFullBagBadge: string;
  rackHubBadge: string;
  rackTitles: Record<ToolRackId, string>;
  rackScrollHint: string;
  rackBareHandCap: string;
  machineUpgradeShort: string;
  metaSharpWarning: string;
  metaDirtyWarning: string;
  metaExhaustedWarning: string;

  // Bag Bar
  bareHandsTitle: string;
  bareHandsHint: string;
  bagEmpty: string;
  bagFull: string;
  tapToUnlock: string;
  groupShort: Record<WasteGroup, string>;

  // 11 Waste Tags
  tags: Record<WasteTag, string>;

  // Pickup Rejection Messages
  rejectReasons: Record<PickupRejectReason, string>;

  // Lapak Loak Contextual Tray
  lapakTitle: string;
  lapakSubtitle: string;
  lapakNothingToSell: string;
  lapakCleanPreview: string;
  lapakDirtyPreview: string;
  lapakDirtyPenaltyBadge: string;
  lapakRejectedHint: string;
  lapakSellCleanBtn: string;
  lapakSellAllBtn: string;
  lapakSellGroupPrefix: string;
  lapakWasherTip: string;

  // Machine Contextual Tray
  machineLockedTitle: string;
  machineBuildCost: string;
  machineQueueLabel: string;
  machineProcessing: string;
  machineIdle: string;
  machineDepositBtn: string;
  machineNoMatchingItems: string;
  machineCollectBtn: string;
  machineHopperFull: string;
  machineAutoSellNote: string;
  machineWasherAutoChainNote: string;
  composterModeLabel: string;
  composterModeCompost: string;
  composterModeCompostSub: string;
  composterModeMaggot: string;
  composterModeMaggotSub: string;

  // Pos Bot Preview
  posBotTitle: string;
  posBotBadge: string;
  posBotDesc: string;

  // Depth Teaser Tooltip
  depthTeaserTitle: string;
  depthTeaserDesc: string;

  // Truck Toasts
  truckArrivedToast: string;

  // Upgrade Shop Modal
  shopTitle: string;
  shopTabTier1: string;
  shopTabTier2: string;
  shopSectionBags: string;
  shopSectionTools: string;
  shopSectionMachines: string;
  shopCapacityLabel: string;
  shopSpeedLabel: string;
  shopValueLabel: string;
  shopHopperLabel: string;
  shopNotEnoughRp: string;
  shopWasherChainBadge: string;
  shopAutoChainExplainer: string;

  // Milestone Modal
  milestoneBadge: string;
  milestoneFactHeading: string;
  milestoneContinueBtn: string;
  milestoneFinaleBannerTitle: string;
  milestoneFinaleBannerDesc: string;

  // Warung Kopi & Pos P3K (v2.1)
  warungTitle: string;
  warungSubtitle: string;
  fatigueLabel: string;
  injuryLabel: string;
  effectiveMaxLabel: string;
  warungHealthyBadge: string;
  warungScrollHint: string;

  // Terjeblos Struggle QTE (v2.1)
  sinkTrapTitle: string;
  sinkTrapHint: string;
  sinkTrapSharpWarn: string;
  sinkTrapTapBtn: string;

  // Diegetic Waste Encyclopedia (v2.1)
  encyclopediaTitle: string;
  encyclopediaSubtitle: string;
  encyclopediaBtnTitle: string;
  encyclopediaTabTags: string;
  encyclopediaTabInfographic: string;
  infographicTitle: string;
  infographicSubtitle: string;
  encyclopediaPickedStamp: string;
  encyclopediaNotPickedStamp: string;
  encyclopediaBuriedStamp: string;
  encyclopediaCounterGear: string;
  encyclopediaPenalty: string;
  encyclopediaMachineRule: string;
  encyclopediaFlowLabel: string;
  encyclopediaBagLabel: string;
  encyclopediaPpeLabel: string;
  encyclopediaBasePriceLabel: string;
  encyclopediaLapakFlow: string;
  podiumPromptTitle: string;
  podiumPromptSubtitle: string;
  podiumPromptBtn: string;
}

export const id: Translations = {
  appTitle: 'Bantar Gebang Trash Tycoon',
  shop: 'Toko Upgrade',
  close: 'Tutup',
  build: 'Bangun',
  upgrade: 'Upgrade',
  buy: 'Beli',
  maxed: 'MAKSIMAL',
  locked: 'Terkunci',
  comingSoonPhase15: 'Fase 1.5',
  comingSoonTier25: 'Tier 2.5',
  levelShort: 'Lv.',
  tierLabel: 'Tier',
  requiresPrefix: 'Butuh:',
  confirmReset: 'Yakin Reset?',
  resetSave: 'Reset',
  recenterCamera: 'Pusatkan Kamera',
  muteAudio: 'Matikan Suara',
  unmuteAudio: 'Nyalakan Suara',
  qualityLabel: 'Grafis',
  drawCallsLabel: 'DC',

  rupiahLabel: 'Rupiah Loak',
  totalClearedLabel: 'Total Kamu Olah',
  ofMountainSuffix: 'dari 55 Jt ton',
  mountainRemainingLabel: 'Sisa Gunung TPA',
  netRateLabel: 'Laju Net TPA',
  truckInLabel: 'Truk Oranye',
  truckDumpingNow: 'TRUK BONGKAR!',
  staminaLabel: 'Stamina',
  exhaustedBadge: 'KELELAHAN!',

  quality: {
    low: 'Rendah',
    medium: 'Sedang',
    high: 'Tinggi',
  },
  qualityShort: {
    low: 'L',
    medium: 'M',
    high: 'H',
  },

  compactClearedShort: 'Olah',
  compactMountainShort: 'Gunung',
  dayShort: 'Hari',
  marketSurgeBadge: 'Harga Naik',
  nightShiftHint: 'Lampu Kepala Aktif',
  pickupScrollHint: 'Scroll / ↑↓ pilih · [F] pungut',
  nearFullBagBadge: 'Tas Hampir Penuh!',
  rackHubBadge: 'Tempat Singgah · Pos Alat',
  rackTitles: {
    rack_bags: 'Rak 5 Tas Kelompok',
    rack_ppe: 'Rak APD & Pelindung',
    rack_tools: 'Meja Alat Sortir',
    rack_carts: 'Parkiran Gerobak',
  },
  rackScrollHint: 'Scroll / ↑↓ pilih · [F] beli/upgrade',
  rackBareHandCap: 'Tangan: 1',
  machineUpgradeShort: 'Upgrade',
  metaSharpWarning: 'Terkena benda tajam!',
  metaDirtyWarning: 'Kotor tanpa sarung tangan',
  metaExhaustedWarning: 'Kelelahan — pulihkan stamina',

  bareHandsTitle: 'Tangan Kosong',
  bareHandsHint: 'Cuma muat 1 Botol PET',
  bagEmpty: 'Kosong',
  bagFull: 'Penuh!',
  tapToUnlock: 'Buka di Toko',
  groupShort: {
    A: 'A · Organik',
    B: 'B · Kertas',
    C: 'C · Plastik',
    D: 'D · Logam/Kaca',
    E: 'E · B3',
  },

  tags: {
    Organic: 'Organik',
    Combustible: 'Mudah Bakar',
    Recyclable: 'Daur Ulang',
    Reusable: 'Layak Pakai',
    Dirty: 'Kotor',
    Sharp: 'Tajam',
    Toxic: 'Beracun B3',
    Metallic: 'Logam',
    Precious: 'Bernilai Tinggi',
    Hard: 'Keras',
    Synthetic: 'Sintetis',
  },

  rejectReasons: {
    BAG_LOCKED: 'Tas kelompok ini belum dibuka! Beli di Rak Tas (Tempat Singgah).',
    BAG_FULL: 'Tas kelompok ini sudah penuh! Setor ke Lapak Loak atau Mesin.',
    BARE_HANDS_ONLY_PET: 'Tangan kosong cuma muat 1 Botol PET Bening! Beli Karung Plastik di Tempat Singgah.',
    SHARP_INJURY: 'Aduh kena beling/paku karatan! Beli Sarung Tangan Anti-Sayat di Rak APD!',
    TOXIC_BLOCKED: 'Limbah B3 beracun! Butuh Kontainer B3 & APD di Fase 1.5.',
    EXHAUSTED: 'Napas ngos-ngosan! Tunggu sebentar biar stamina pulih.',
    ITEM_NOT_FOUND: 'Sampah sudah keburu diambil.',
  },

  lapakTitle: 'Lapak Loak "Bang Udin"',
  lapakSubtitle: 'Timbang & jual barang Daur Ulang per kilogram',
  lapakNothingToSell: 'Belum ada barang daur ulang di tasmu. Pungut sampah di kaki gunung dulu!',
  lapakCleanPreview: 'Bersih (Harga Penuh)',
  lapakDirtyPreview: 'Kotor',
  lapakDirtyPenaltyBadge: '-60% Kotor!',
  lapakRejectedHint: 'Bang Udin nolak {count} item non-loak (Organik/Sachet/Baju) — olah di Mesin Tier 2!',
  lapakSellCleanBtn: 'Jual Bersih Saja',
  lapakSellAllBtn: 'Jual Semua',
  lapakSellGroupPrefix: 'Jual',
  lapakWasherTip: 'Tip: Cuci botol kotor di Washer biar nggak kena potongan -60%!',

  machineLockedTitle: 'Lahan Mesin Belum Dibangun',
  machineBuildCost: 'Biaya Bangun',
  machineQueueLabel: 'Antrean',
  machineProcessing: 'Mengolah...',
  machineIdle: 'Siap menerima sampah',
  machineDepositBtn: 'Masukkan Item Cocok',
  machineNoMatchingItems: 'Tidak ada item cocok di tasmu',
  machineCollectBtn: 'Ambil Hasil',
  machineHopperFull: 'Hopper penuh! Tunggu sebentar.',
  machineAutoSellNote: 'Hasil olahan otomatis terjual jadi Rupiah!',
  machineWasherAutoChainNote: 'Auto-Chain aktif: hasil cucian langsung diteruskan ke Thrift / Press!',
  composterModeLabel: 'Mode Olah',
  composterModeCompost: 'Kompos (Cepat)',
  composterModeCompostSub: 'Siklus cepat, perputaran lancar',
  composterModeMaggot: 'Maggot BSF (Cuan Tinggi)',
  composterModeMaggotSub: 'Nilai jual jauh lebih tinggi!',

  posBotTitle: 'Pos Pekerja & Bot',
  posBotBadge: 'Segera Hadir · Tier 2.5',
  posBotDesc: 'Rekrut pekerja & bot otomatis untuk membantu memulung dan mengolah sampah agar mampu menyaingi truk oranye!',

  depthTeaserTitle: 'Elektronik Terkubur (#22 E-Waste)',
  depthTeaserDesc: 'Butuh Kontainer B3 & APD di update Fase 1.5 untuk mengekstrak emas & tembaga!',

  truckArrivedToast: 'Truk Oranye #{count} baru menurunkan +{tons} ton sampah segar Jakarta!',

  shopTitle: 'Toko Upgrade & Mesin',
  shopTabTier1: 'Tier 1: Alat, APD & 5 Tas',
  shopTabTier2: 'Tier 2: Mesin Pengolah',
  shopSectionBags: '5 Tas Kelompok Terpisah',
  shopSectionTools: 'Alat Kerja, APD & Gerobak',
  shopSectionMachines: 'Mesin Pengolah Value-Add (Lv.1–Lv.5)',
  shopCapacityLabel: 'Kapasitas',
  shopSpeedLabel: 'Kecepatan',
  shopValueLabel: 'Nilai Jual',
  shopHopperLabel: 'Hopper',
  shopNotEnoughRp: 'Rupiah kurang',
  shopWasherChainBadge: 'Auto-Chain → Thrift & Press',
  shopAutoChainExplainer: 'Jika Thrift atau Press sudah terbuka, Washer otomatis meneruskan barang bersih ke sana untuk bonus sinergi!',

  milestoneBadge: 'PENCAPAIAN TPA',
  milestoneFactHeading: 'Fakta Sampah Jakarta',
  milestoneContinueBtn: 'Lanjut Memulung!',
  milestoneFinaleBannerTitle: 'Preview Tier 2.5: Era Pekerja & Bot!',
  milestoneFinaleBannerDesc: 'Kamu sudah menaklukkan Tier 2 solo! Di update berikutnya: rekrut hingga 30 pekerja/bot, buka Grup E (B3 & E-Waste), dan lawan laju truk oranye!',

  warungTitle: 'Warung Kopi & Pos P3K',
  warungSubtitle: 'Pulihkan Fatigue (abu-abu) & obati Luka Tajam (merah)',
  fatigueLabel: 'Fatigue',
  injuryLabel: 'Luka',
  effectiveMaxLabel: 'Max Stamina Efektif',
  warungHealthyBadge: 'Badan 100% Prima!',
  warungScrollHint: 'Scroll / ↑↓ pilih · [F] beli',

  sinkTrapTitle: 'TERJEBLOS!',
  sinkTrapHint: 'Tekan cepat [F] atau [SPACE] untuk tarik kaki!',
  sinkTrapSharpWarn: 'AWAS TAJAM!',
  sinkTrapTapBtn: 'TARIK KAKI!',

  encyclopediaTitle: 'Buku Panduan Sampah TPA',
  encyclopediaSubtitle: 'Catatan Lapangan 11 Tag & Katalog 23 Material Bantar Gebang',
  encyclopediaBtnTitle: 'Buku Panduan Sampah [B]',
  encyclopediaTabTags: '11 Tag',
  encyclopediaTabInfographic: 'Komposisi TPA',
  infographicTitle: 'Sisa-sisa Warga Jakarta — TPST Bantargebang',
  infographicSubtitle: 'Data UPST DLH DKI Jakarta (Maret 2025) · Tinggi 50 m · >55 Juta Ton',
  encyclopediaPickedStamp: 'Dipungut: {kg}',
  encyclopediaNotPickedStamp: 'Belum Dipungut',
  encyclopediaBuriedStamp: 'TERKUBUR LEBIH DALAM · FASE 1.5',
  encyclopediaCounterGear: 'Alat / APD',
  encyclopediaPenalty: 'Risiko / Penalti',
  encyclopediaMachineRule: 'Mesin / Pembeli',
  encyclopediaFlowLabel: 'Alur Olah',
  encyclopediaBagLabel: 'Wadah',
  encyclopediaPpeLabel: 'APD',
  encyclopediaBasePriceLabel: 'Harga Dasar',
  encyclopediaLapakFlow: 'Lapak Loak',
  podiumPromptTitle: 'Podium Buku Panduan Sampah',
  podiumPromptSubtitle: 'Pelajari 11 Tag, alat pelindung & alur mesin Tier 2',
  podiumPromptBtn: 'Buka Buku Panduan Sampah',
};
