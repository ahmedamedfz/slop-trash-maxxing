export type WeatherKind = 'CERAH' | 'MENDUNG' | 'HUJAN_DERAS_BEKASI';

export interface WeatherState {
  kind: WeatherKind;
  remainingSec: number;
  lastSidakDay: number;
}

export interface WeatherModifiers {
  /** Non-motor workers (FOOT, HANDCART, PALLET_JACK) speed multiplier. */
  nonMotorWorkerSpeedMult: number;
  /** Washer stations speed multiplier ("Air Hujan Gratis!"). */
  washerSpeedMult: number;
  /** Extra slope mud sink hazard factor (0 = dry, 0.25 = muddy). */
  mudSinkBonus: number;
  /** UI label (ID / EN). */
  labelId: string;
  labelEn: string;
}

export const WEATHER_CYCLE_DURATIONS_SEC: Readonly<Record<WeatherKind, number>> = {
  CERAH: 120,
  MENDUNG: 45,
  HUJAN_DERAS_BEKASI: 60,
};

export const DLH_SIDAK_INTERVAL_DAYS = 3;
export const DLH_ADIPURA_THRESHOLD = 85;
export const DLH_FINE_THRESHOLD = 60;
export const DLH_ADIPURA_GRANT_RP = 50_000;
export const DLH_SIDAK_FINE_RP = 35_000;

export function createInitialWeatherState(): WeatherState {
  return {
    kind: 'CERAH',
    remainingSec: WEATHER_CYCLE_DURATIONS_SEC.CERAH,
    lastSidakDay: 0,
  };
}

export function getNextWeatherKind(current: WeatherKind): WeatherKind {
  switch (current) {
    case 'CERAH':
      return 'MENDUNG';
    case 'MENDUNG':
      return 'HUJAN_DERAS_BEKASI';
    case 'HUJAN_DERAS_BEKASI':
      return 'CERAH';
  }
}

export function stepWeather(state: WeatherState, dtSec: number): {
  next: WeatherState;
  changed: boolean;
} {
  if (!Number.isFinite(dtSec) || dtSec <= 0) {
    return { next: state, changed: false };
  }
  const rem = state.remainingSec - dtSec;
  if (rem > 0) {
    return { next: { ...state, remainingSec: rem }, changed: false };
  }
  const nextKind = getNextWeatherKind(state.kind);
  return {
    next: {
      ...state,
      kind: nextKind,
      remainingSec: WEATHER_CYCLE_DURATIONS_SEC[nextKind],
    },
    changed: true,
  };
}

export function getWeatherModifiers(kind: WeatherKind): WeatherModifiers {
  switch (kind) {
    case 'CERAH':
      return {
        nonMotorWorkerSpeedMult: 1.0,
        washerSpeedMult: 1.0,
        mudSinkBonus: 0,
        labelId: 'Cerah Bekasi',
        labelEn: 'Sunny Bekasi',
      };
    case 'MENDUNG':
      return {
        nonMotorWorkerSpeedMult: 1.0,
        washerSpeedMult: 1.0,
        mudSinkBonus: 0.05,
        labelId: 'Mendung Tebal',
        labelEn: 'Heavy Clouds',
      };
    case 'HUJAN_DERAS_BEKASI':
      return {
        nonMotorWorkerSpeedMult: 0.8,
        washerSpeedMult: 1.25,
        mudSinkBonus: 0.25,
        labelId: 'Hujan Deras Bekasi',
        labelEn: 'Bekasi Heavy Rain',
      };
  }
}

export type DlhSidakOutcome = 'ADIPURA_GRANT' | 'FINE' | 'NEUTRAL';

export interface DlhSidakResult {
  triggered: boolean;
  outcome: DlhSidakOutcome;
  deltaRupiah: number;
  headlineId: string;
  headlineEn: string;
  nextLastSidakDay: number;
}

/**
 * Evaluates periodic DLH Inspection (Sidak DLH) every 3 in-game days.
 * - `environmentScore >= 85`: Piagam Adipura Mini + Rp 50.000 grant
 * - `environmentScore < 60`: Satirical local newspaper fine (-Rp 35.000)
 */
export function evaluateDlhSidak(
  currentDay: number,
  environmentScore: number,
  lastSidakDay: number,
): DlhSidakResult {
  if (currentDay < DLH_SIDAK_INTERVAL_DAYS || currentDay - lastSidakDay < DLH_SIDAK_INTERVAL_DAYS) {
    return {
      triggered: false,
      outcome: 'NEUTRAL',
      deltaRupiah: 0,
      headlineId: '',
      headlineEn: '',
      nextLastSidakDay: lastSidakDay,
    };
  }

  if (environmentScore >= DLH_ADIPURA_THRESHOLD) {
    return {
      triggered: true,
      outcome: 'ADIPURA_GRANT',
      deltaRupiah: DLH_ADIPURA_GRANT_RP,
      headlineId: `POS KOTA: TPST Raih Piagam Adipura Mini! Hibah +Rp ${DLH_ADIPURA_GRANT_RP.toLocaleString('id-ID')}.`,
      headlineEn: `LOCAL DAILY: Site Wins Mini Adipura Award! Grant +Rp ${DLH_ADIPURA_GRANT_RP.toLocaleString('en-US')}.`,
      nextLastSidakDay: currentDay,
    };
  }

  if (environmentScore < DLH_FINE_THRESHOLD) {
    return {
      triggered: true,
      outcome: 'FINE',
      deltaRupiah: -DLH_SIDAK_FINE_RP,
      headlineId: `KORAN BEKASI: Sidak DLH Temukan B3 Menumpuk! Denda -Rp ${DLH_SIDAK_FINE_RP.toLocaleString('id-ID')}.`,
      headlineEn: `BEKASI NEWS: DLH Surprise Raid Spots Hazmat Piles! Fine -Rp ${DLH_SIDAK_FINE_RP.toLocaleString('en-US')}.`,
      nextLastSidakDay: currentDay,
    };
  }

  return {
    triggered: true,
    outcome: 'NEUTRAL',
    deltaRupiah: 0,
    headlineId: 'SIDAK DLH: Skor lingkungan cukup aman, lanjutkan pemilahan!',
    headlineEn: 'DLH RAID: Environmental score is acceptable, keep sorting!',
    nextLastSidakDay: currentDay,
  };
}
