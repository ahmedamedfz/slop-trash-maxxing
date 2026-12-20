export interface OfftakerContract {
  contractId: string;
  buyerNameId: string;
  buyerNameEn: string;
  materialId: string;
  materialLabelId: string;
  materialLabelEn: string;
  targetKg: number;
  deliveredKg: number;
  deadlineDay: number;
  /** Fractional bonus multiplier on contract completion payout (e.g. 0.35 = +35%). */
  bonusRate: number;
  /** Estimated flat bonus Rupiah paid upon completion. */
  bonusPayoutRp: number;
  status: 'ACTIVE' | 'COMPLETED' | 'EXPIRED';
}

interface ContractTemplate {
  id: string;
  buyerNameId: string;
  buyerNameEn: string;
  materialId: string;
  materialLabelId: string;
  materialLabelEn: string;
  targetKg: number;
  durationDays: number;
  bonusRate: number;
  bonusPayoutRp: number;
}

export const OFFTAKER_CONTRACT_TEMPLATES: readonly ContractTemplate[] = [
  {
    id: 'cikarang_textile_pet',
    buyerNameId: 'Pabrik Tekstil Cikarang',
    buyerNameEn: 'Cikarang Textile Mill',
    materialId: 'mat_pet_flakes_clean',
    materialLabelId: 'Flakes PET Bersih',
    materialLabelEn: 'Clean PET Flakes',
    targetKg: 80,
    durationDays: 2,
    bonusRate: 0.35,
    bonusPayoutRp: 140_000,
  },
  {
    id: 'bekasi_pallet_bale',
    buyerNameId: 'Pengepul Bal Plastik Bekasi',
    buyerNameEn: 'Bekasi Plastic Bale Buyer',
    materialId: 'mat_pet_bale',
    materialLabelId: 'Bal PET 25 kg',
    materialLabelEn: '25 kg PET Bale',
    targetKg: 50,
    durationDays: 2,
    bonusRate: 0.3,
    bonusPayoutRp: 75_000,
  },
  {
    id: 'agro_compost_farm',
    buyerNameId: 'Kebun Hidroponik Karawang',
    buyerNameEn: 'Karawang Hydroponic Farm',
    materialId: 'prod_compost',
    materialLabelId: 'Kompos Curah',
    materialLabelEn: 'Bulk Compost',
    targetKg: 100,
    durationDays: 3,
    bonusRate: 0.35,
    bonusPayoutRp: 90_000,
  },
  {
    id: 'karawang_steel_scrap',
    buyerNameId: 'Peleburan Logam Karawang',
    buyerNameEn: 'Karawang Metal Foundry',
    materialId: 'metal_can',
    materialLabelId: 'Kaleng Logam',
    materialLabelEn: 'Metal Cans',
    targetKg: 40,
    durationDays: 2,
    bonusRate: 0.25,
    bonusPayoutRp: 65_000,
  },
];

export function createOfftakerContract(
  currentDay: number,
  templateIdx = 0,
): OfftakerContract {
  const safeIdx =
    ((Math.floor(templateIdx) % OFFTAKER_CONTRACT_TEMPLATES.length) +
      OFFTAKER_CONTRACT_TEMPLATES.length) %
    OFFTAKER_CONTRACT_TEMPLATES.length;
  const tpl = OFFTAKER_CONTRACT_TEMPLATES[safeIdx];
  return {
    contractId: `${tpl.id}_d${currentDay}`,
    buyerNameId: tpl.buyerNameId,
    buyerNameEn: tpl.buyerNameEn,
    materialId: tpl.materialId,
    materialLabelId: tpl.materialLabelId,
    materialLabelEn: tpl.materialLabelEn,
    targetKg: tpl.targetKg,
    deliveredKg: 0,
    deadlineDay: currentDay + tpl.durationDays,
    bonusRate: tpl.bonusRate,
    bonusPayoutRp: tpl.bonusPayoutRp,
    status: 'ACTIVE',
  };
}

/**
 * Records a sold/delivered material quantity against active contracts.
 * Returns total bonus Rupiah earned for any contracts completed by this delivery.
 */
export function recordContractDelivery(
  contracts: readonly OfftakerContract[],
  materialId: string,
  kg: number,
): {
  next: OfftakerContract[];
  bonusRp: number;
  completedIds: string[];
} {
  if (!Number.isFinite(kg) || kg <= 0) {
    return { next: [...contracts], bonusRp: 0, completedIds: [] };
  }

  let bonusRp = 0;
  const completedIds: string[] = [];
  const next = contracts.map((c) => {
    if (c.status !== 'ACTIVE' || c.materialId !== materialId) return c;
    const delivered = Math.min(c.targetKg, c.deliveredKg + kg);
    if (delivered + 1e-6 >= c.targetKg) {
      bonusRp += c.bonusPayoutRp;
      completedIds.push(c.contractId);
      return { ...c, deliveredKg: c.targetKg, status: 'COMPLETED' as const };
    }
    return { ...c, deliveredKg: delivered };
  });

  return { next, bonusRp, completedIds };
}

/** Expires overdue active contracts once `currentDay > deadlineDay`. */
export function expireOverdueContracts(
  contracts: readonly OfftakerContract[],
  currentDay: number,
): { next: OfftakerContract[]; expiredCount: number } {
  let expiredCount = 0;
  const next = contracts.map((c) => {
    if (c.status === 'ACTIVE' && currentDay > c.deadlineDay) {
      expiredCount += 1;
      return { ...c, status: 'EXPIRED' as const };
    }
    return c;
  });
  return { next, expiredCount };
}
