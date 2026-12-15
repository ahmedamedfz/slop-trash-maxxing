import { INITIAL_MOUNTAIN_KG } from '../sim/types';
import type { Language, PickupRejectReason, QualityPreset, WasteGroup, WasteTag } from '../sim/types';
import { en } from './en';
import { id, type Translations } from './id';

export type { Translations };
export { id, en };

const DICTIONARIES: Record<Language, Translations> = { id, en };

type StringTranslationKey = {
  [K in keyof Translations]: Translations[K] extends string ? K : never;
}[keyof Translations];

export function getTranslations(lang: Language): Translations {
  return DICTIONARIES[lang];
}

export function t(lang: Language, key: StringTranslationKey): string {
  return DICTIONARIES[lang][key];
}

export function formatTag(lang: Language, tag: WasteTag): string {
  return DICTIONARIES[lang].tags[tag];
}

export function formatRejectReason(lang: Language, reason: PickupRejectReason): string {
  return DICTIONARIES[lang].rejectReasons[reason];
}

export function formatQuality(lang: Language, preset: QualityPreset): string {
  return DICTIONARIES[lang].quality[preset];
}

export function formatGroupShort(lang: Language, group: WasteGroup): string {
  return DICTIONARIES[lang].groupShort[group];
}

export function formatTruckToast(lang: Language, count: number, tons: number): string {
  return DICTIONARIES[lang].truckArrivedToast
    .replace('{count}', String(count).padStart(2, '0'))
    .replace('{tons}', String(tons));
}

export function formatRupiah(amount: number, lang: Language = 'id'): string {
  const rounded = Math.round(amount);
  const locale = lang === 'id' ? 'id-ID' : 'en-US';
  if (Math.abs(rounded) >= 1_000_000_000) {
    return `Rp ${(rounded / 1_000_000_000).toFixed(2)}B`;
  }
  if (Math.abs(rounded) >= 10_000_000) {
    return `Rp ${(rounded / 1_000_000).toFixed(2)}M`;
  }
  return `Rp ${rounded.toLocaleString(locale)}`;
}

export function formatWeight(kg: number, lang: Language = 'id'): string {
  const locale = lang === 'id' ? 'id-ID' : 'en-US';
  if (kg >= 1_000) {
    const tons = kg / 1_000;
    const unit = lang === 'id' ? 'ton' : 't';
    return `${tons.toLocaleString(locale, { maximumFractionDigits: 2 })} ${unit}`;
  }
  if (kg >= 10) {
    return `${kg.toLocaleString(locale, { maximumFractionDigits: 1 })} kg`;
  }
  return `${kg.toLocaleString(locale, { maximumFractionDigits: 2 })} kg`;
}

export function formatMountainTons(kg: number, lang: Language = 'id'): string {
  const locale = lang === 'id' ? 'id-ID' : 'en-US';
  const tons = kg / 1_000;
  const unit = lang === 'id' ? 'ton' : 'tons';
  return `${tons.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} ${unit}`;
}

export function formatCompactMountainTons(kg: number): string {
  const tons = kg / 1_000;
  if (tons >= 1_000_000) {
    return `${(tons / 1_000_000).toFixed(1)}M t`;
  }
  if (tons >= 1_000) {
    return `${(tons / 1_000).toFixed(1)}K t`;
  }
  return `${tons.toFixed(1)} t`;
}

/**
 * Formats the absurdly tiny percentage of the 55,000,000-ton mountain cleared so far
 * (e.g. "0.00000018%").
 */
export function formatPercentOfMountain(clearedKg: number): string {
  if (clearedKg <= 0) return '0.00000000%';
  const pct = (clearedKg / INITIAL_MOUNTAIN_KG) * 100;
  if (pct < 0.0001) {
    return `${pct.toFixed(8)}%`;
  }
  if (pct < 0.1) {
    return `${pct.toFixed(5)}%`;
  }
  return `${pct.toFixed(3)}%`;
}

export function formatRateKgPerMin(kgPerMin: number, lang: Language = 'id'): string {
  const sign = kgPerMin > 0 ? '+' : kgPerMin < 0 ? '-' : '';
  const abs = Math.abs(kgPerMin);
  const locale = lang === 'id' ? 'id-ID' : 'en-US';
  if (abs >= 1_000) {
    const tonsPerMin = abs / 1_000;
    const unit = lang === 'id' ? 't/mnt' : 't/min';
    return `${sign}${tonsPerMin.toLocaleString(locale, { maximumFractionDigits: 2 })} ${unit}`;
  }
  const unit = lang === 'id' ? 'kg/mnt' : 'kg/min';
  return `${sign}${abs.toLocaleString(locale, { maximumFractionDigits: 1 })} ${unit}`;
}

export function formatCountdown(sec: number): string {
  const clamped = Math.max(0, Math.ceil(sec));
  const mins = Math.floor(clamped / 60);
  const rem = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}
