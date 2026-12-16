import type { HealingItemDef, HealingItemId } from '../types';

export const DEFAULT_HEALING_ITEMS: readonly HealingItemDef[] = [
  {
    id: 'heal_es_teh',
    nameId: 'Es Teh Manis & Duduk Sebentar',
    nameEn: 'Sweet Iced Tea & Quick Rest',
    descId: 'Segarkan badan: hapus 30 poin Fatigue (segmen abu-abu).',
    descEn: 'Refresh yourself: clears 30 Fatigue (grey stamina cap).',
    costRp: 600,
    clearFatigue: 30,
    clearInjury: 0,
    restoreStamina: 40,
    accentHex: '#f59e0b',
  },
  {
    id: 'heal_kopi_jamu',
    nameId: 'Kopi Hitam + Jamu Tolak Pegal',
    nameEn: 'Black Coffee + Herbal Tonic',
    descId: 'Hapus TOTAL seluruh Fatigue (segmen abu-abu pulih penuh!).',
    descEn: 'Clears ALL Fatigue (fully restores grey Max Stamina cap!).',
    costRp: 1800,
    clearFatigue: 100,
    clearInjury: 0,
    restoreStamina: 100,
    accentHex: '#b45309',
  },
  {
    id: 'heal_plester',
    nameId: 'Plester & Obat Merah',
    nameEn: 'Bandage & Antiseptic',
    descId: 'Obati luka gores beling/paku: pulihkan 25 poin Luka Max Stamina.',
    descEn: 'Treats sharp cuts: heals 25 Injury Max Stamina cap.',
    costRp: 1200,
    clearFatigue: 0,
    clearInjury: 25,
    restoreStamina: 20,
    accentHex: '#ef4444',
  },
  {
    id: 'heal_p3k_full',
    nameId: 'Paket P3K Lengkap + Pijat',
    nameEn: 'Full First-Aid Kit + Recovery',
    descId: 'Sembuhkan TOTAL semua Luka & Fatigue — badan kembali 100% prima!',
    descEn: 'Heals ALL Injury & Fatigue back to 100% Max Stamina!',
    costRp: 3500,
    clearFatigue: 100,
    clearInjury: 100,
    restoreStamina: 100,
    accentHex: '#dc2626',
  },
];

export const HEALING_BY_ID: Readonly<Record<HealingItemId, HealingItemDef>> = Object.fromEntries(
  DEFAULT_HEALING_ITEMS.map((item) => [item.id, item]),
) as Record<HealingItemId, HealingItemDef>;
