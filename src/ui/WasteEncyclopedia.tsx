import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  BookOpen,
  CheckCircle2,
  Cog,
  Droplets,
  Flame,
  FlaskConical,
  Gem,
  Hammer,
  Leaf,
  Magnet,
  MapPin,
  Newspaper,
  Recycle,
  Shield,
  ShoppingBag,
  Skull,
  Sparkles,
  X,
} from 'lucide-react';
import { MACHINE_DEFS } from '../sim/config/machines';
import { MATERIAL_BY_ID } from '../sim/config/materialCatalog';
import { RECIPES_BY_INPUT_ID } from '../sim/config/recipeCatalog';
import { STATION_BY_ID } from '../sim/config/stationCatalog';
import { BAG_DEFS } from '../sim/config/upgrades';
import type {
  GameConfig,
  GameState,
  Language,
  WasteGroup,
  WasteItemDef,
  WasteTag,
  WasteTagDef,
} from '../sim/types';
import {
  createInitialImpactTelemetry,
  estimateCarbonCreditValueRp,
} from '../sim/impactTelemetry';
import { formatRupiah, formatTag, formatWeight, getTranslations } from '../i18n';
import { UI_THEME } from './theme';

export interface WasteEncyclopediaProps {
  open: boolean;
  state: GameState;
  config: GameConfig;
  lang: Language;
  onClose: () => void;
}

type JournalTab = 'tags' | 'infographic' | 'climate' | WasteGroup;

interface CompositionSlice {
  id: string;
  pct: number;
  color: string;
  labelId: string;
  labelEn: string;
  subId: string;
  subEn: string;
  groupTag: string;
  highlight?: boolean;
}

const TPA_COMPOSITION_2025: readonly CompositionSlice[] = [
  {
    id: 'food',
    pct: 43,
    color: '#22c55e',
    labelId: 'Sisa Makanan',
    labelEn: 'Food Waste',
    subId: 'Organik basah · Komposter / Maggot BSF',
    subEn: 'Wet organic · Composter / BSF Maggot',
    groupTag: 'A',
  },
  {
    id: 'plastic',
    pct: 28,
    color: '#0ea5e9',
    labelId: 'Plastik',
    labelEn: 'Plastics',
    subId: 'PET kotor, kresek & sachet berlapis',
    subEn: 'Dirty PET, bags & multi-layer sachets',
    groupTag: 'C',
  },
  {
    id: 'textile',
    pct: 8,
    color: '#ec4899',
    labelId: 'Kain',
    labelEn: 'Textiles',
    subId: 'Pakaian bekas & perca · Washer → Thrift',
    subEn: 'Used clothes & rags · Washer → Thrift',
    groupTag: 'B',
  },
  {
    id: 'paper',
    pct: 5,
    color: '#d97706',
    labelId: 'Kertas',
    labelEn: 'Paper & Cardboard',
    subId: 'Kardus & kertas bekas · Lapak / Press',
    subEn: 'Cardboard & waste paper · Scrap / Press',
    groupTag: 'B',
  },
  {
    id: 'wood',
    pct: 4,
    color: '#65a30d',
    labelId: 'Kayu & Rumput',
    labelEn: 'Wood & Yard Waste',
    subId: 'Ranting, potongan kayu & daun taman',
    subEn: 'Branches, scrap wood & garden trimmings',
    groupTag: 'A',
  },
  {
    id: 'other',
    pct: 3,
    color: '#dc2626',
    labelId: 'Lainnya (Logam/Kaca)',
    labelEn: 'Others (Metal/Glass)',
    subId: 'Besi, kaleng & pecahan kaca tajam',
    subEn: 'Iron, cans & sharp glass shards',
    groupTag: 'D',
  },
  {
    id: 'clear_pet',
    pct: 3,
    color: '#38bdf8',
    labelId: 'PET (Botol Bening!)',
    labelEn: 'PET (Clear Bottles!)',
    subId: 'Primadona pemulung pemula · Langka di permukaan',
    subEn: 'Beginner scavenger prize · Rare on the slope',
    groupTag: 'C',
    highlight: true,
  },
  {
    id: 'b3',
    pct: 3,
    color: '#7c3aed',
    labelId: 'Sampah B3',
    labelEn: 'Hazardous B3 Waste',
    subId: 'Baterai, lampu & e-waste beracun (Fase 1.5)',
    subEn: 'Batteries, bulbs & toxic e-waste (Phase 1.5)',
    groupTag: 'E',
  },
  {
    id: 'rubber',
    pct: 2,
    color: '#57534e',
    labelId: 'Karet & Kulit',
    labelEn: 'Rubber & Leather',
    subId: 'Sandal jepit, ban bekas & sol sepatu',
    subEn: 'Flip-flops, scrap tires & shoe soles',
    groupTag: 'C/D',
  },
];

const TPA_COMPOSITION_TOTAL = TPA_COMPOSITION_2025.reduce((sum, s) => sum + s.pct, 0);

const TOPO_ZONE_NOTES: readonly {
  code: string;
  accent: string;
  titleId: string;
  titleEn: string;
  descId: string;
  descEn: string;
}[] = [
  {
    code: 'ZONA 1–5',
    accent: '#b45309',
    titleId: 'Gunungan Aktif ±50 m',
    titleEn: 'Active ±50 m Landfill Zones',
    descId: 'Lima zona utama timbunan Jakarta (>55 juta ton). Kamu mulai memulung di kaki ZONA 1.',
    descEn: 'Five main Jakarta landfill zones (>55M tons). You begin scavenging at the foot of ZONA 1.',
  },
  {
    code: 'BARAT',
    accent: '#0369a1',
    titleId: 'Jembatan Timbang Barat',
    titleEn: 'West Weighbridge Gate',
    descId: 'Pintu masuk truk oranye DKI · Lapak Loak "Bang Udin", Tempat Singgah & Warung P3K.',
    descEn: 'Orange truck entrance · Scrap Dealer "Bang Udin", Tool Shelter & Coffee / First-Aid Post.',
  },
  {
    code: 'SELATAN',
    accent: '#0f766e',
    titleId: 'Kolam Lindi IPL Selatan',
    titleEn: 'South IPL Leachate Ponds',
    descId: 'Instalasi Pengolahan Lindi di tepi selatan · dekat jalur mesin & Pos Bot (Tier 2.5).',
    descEn: 'Leachate treatment ponds on the south edge · near the machine strip & Bot Post (Tier 2.5).',
  },
];

const GROUP_TABS: readonly {
  id: WasteGroup;
  color: string;
  labelId: string;
  labelEn: string;
}[] = [
  { id: 'A', color: '#22c55e', labelId: 'A · Organik', labelEn: 'A · Organic' },
  { id: 'B', color: '#d97706', labelId: 'B · Kertas', labelEn: 'B · Paper' },
  { id: 'C', color: '#0ea5e9', labelId: 'C · Plastik', labelEn: 'C · Plastic' },
  { id: 'D', color: '#dc2626', labelId: 'D · Logam/Kaca', labelEn: 'D · Metal/Glass' },
  { id: 'E', color: '#7c3aed', labelId: 'E · B3/E-Waste', labelEn: 'E · Hazmat/E-Waste' },
];

function TagIcon({ iconKey, className }: { iconKey: string; className?: string }) {
  const cls = className ?? 'h-3.5 w-3.5 shrink-0';
  switch (iconKey) {
    case 'leaf':
      return <Leaf className={cls} />;
    case 'flame':
      return <Flame className={cls} />;
    case 'recycle':
      return <Recycle className={cls} />;
    case 'sparkles':
      return <Sparkles className={cls} />;
    case 'droplets':
      return <Droplets className={cls} />;
    case 'alert-triangle':
      return <AlertTriangle className={cls} />;
    case 'skull':
      return <Skull className={cls} />;
    case 'magnet':
      return <Magnet className={cls} />;
    case 'gem':
      return <Gem className={cls} />;
    case 'hammer':
      return <Hammer className={cls} />;
    case 'flask-conical':
      return <FlaskConical className={cls} />;
    default:
      return <BookOpen className={cls} />;
  }
}

function getShortMachineName(machineId: keyof typeof MACHINE_DEFS, lang: Language): string {
  switch (machineId) {
    case 'washer':
      return 'Washer';
    case 'composter':
      return lang === 'id' ? 'Komposter / Maggot' : 'Composter / Maggot';
    case 'crusher':
      return 'Heavy Crusher';
    case 'thrift':
      return lang === 'id' ? 'Thrift & Servis' : 'Thrift Bench';
    case 'press_rdf':
      return 'Press / RDF';
  }
}

function derivePpeLabel(item: WasteItemDef, lang: Language): string | null {
  const hints: string[] = [];
  if (item.tags.includes('Toxic')) {
    hints.push(lang === 'id' ? 'APD B3 / Respirator' : 'Hazmat PPE / Respirator');
  }
  if (item.tags.includes('Sharp')) {
    hints.push(lang === 'id' ? 'Sarung Anti-Sayat' : 'Cut-Proof Gloves');
  }
  if (item.tags.includes('Dirty') || item.tags.includes('Organic')) {
    hints.push(lang === 'id' ? 'Sarung Karet' : 'Rubber Gloves');
  }
  return hints.length > 0 ? hints.join(' + ') : null;
}

/**
 * Builds concise processing flow chains from item.recipes and tags
 * e.g. ["Botol Kotor → Washer → Press / RDF", "Lapak Loak (-60% jika kotor)"].
 */
function buildFlowPaths(item: WasteItemDef, lang: Language): string[] {
  const shortName = lang === 'id' ? item.nameId : item.nameEn;
  const paths: string[] = [];
  const seen = new Set<string>();

  for (const recipe of item.recipes) {
    const firstMachine = getShortMachineName(recipe.machineId, lang);
    const outName = lang === 'id' ? recipe.outputNameId : recipe.outputNameEn;
    let chain: string;
    if (recipe.chainToMachineId) {
      const nextMachine = getShortMachineName(recipe.chainToMachineId, lang);
      chain = `${shortName} → ${firstMachine} → ${nextMachine}`;
    } else {
      chain = `${shortName} → ${firstMachine} (${outName})`;
    }
    if (!seen.has(chain)) {
      seen.add(chain);
      paths.push(chain);
    }
  }

  if (item.tags.includes('Recyclable') && !item.tags.includes('Toxic')) {
    const lapak =
      lang === 'id'
        ? item.tags.includes('Dirty')
          ? 'Lapak Loak (-60% kotor)'
          : 'Lapak Loak (100%)'
        : item.tags.includes('Dirty')
          ? 'Scrap Dealer (-60% dirty)'
          : 'Scrap Dealer (100%)';
    if (!seen.has(lapak)) {
      paths.push(lapak);
    }
  }

  return paths;
}

interface ValueChainStep {
  key: string;
  stationName: string;
  outputName: string;
  yieldPct: number;
  rpPerKg: number;
  isByproduct: boolean;
  subsidyRp: number;
  depth: number;
}

/**
 * Traverses Phase A multi-stage recipes (BFS up to 4 hops) to display the full
 * educational Value-Chain Ladder (Raw -> Wash -> Bale -> Flakes -> Pellets, etc.).
 */
function buildValueChainLadder(rootMaterialId: string, lang: Language): ValueChainStep[] {
  const steps: ValueChainStep[] = [];
  const visitedMat = new Set<string>([rootMaterialId]);
  const seenRecipe = new Set<string>();
  const queue: Array<{ matId: string; depth: number }> = [{ matId: rootMaterialId, depth: 1 }];

  while (queue.length > 0 && steps.length < 8) {
    const cur = queue.shift()!;
    if (cur.depth > 4) continue;
    const recipes = RECIPES_BY_INPUT_ID[cur.matId] ?? [];
    for (const r of recipes) {
      if (seenRecipe.has(r.id)) continue;
      seenRecipe.add(r.id);
      const st = STATION_BY_ID[r.stationId];
      const inKg = r.inputs.reduce((s, i) => s + i.kg, 0) || 1;
      for (const out of r.outputs) {
        const outMat = MATERIAL_BY_ID[out.materialId];
        if (!outMat) continue;
        steps.push({
          key: `${r.id}:${out.materialId}`,
          stationName: lang === 'id' ? st.nameId : st.nameEn,
          outputName: lang === 'id' ? outMat.nameId : outMat.nameEn,
          yieldPct: Math.round((out.kg / inKg) * 100),
          rpPerKg: outMat.marketRpPerKg,
          isByproduct: Boolean(out.isByproduct),
          subsidyRp: r.subsidyRpPerBatch ?? 0,
          depth: cur.depth,
        });
        if (!visitedMat.has(out.materialId) && outMat.stage === 'intermediate') {
          visitedMat.add(out.materialId);
          queue.push({ matId: out.materialId, depth: cur.depth + 1 });
        }
      }
      if (steps.length >= 8) break;
    }
  }
  return steps;
}

export function WasteEncyclopedia({
  open,
  state,
  config,
  lang,
  onClose,
}: WasteEncyclopediaProps) {
  const [activeTab, setActiveTab] = useState<JournalTab>('tags');

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const tagById = useMemo(() => {
    const map = new Map<WasteTag, WasteTagDef>();
    for (const tag of config.wasteTags) {
      map.set(tag.id, tag);
    }
    return map;
  }, [config.wasteTags]);

  const groupItems = useMemo(() => {
    if (activeTab === 'tags' || activeTab === 'infographic' || activeTab === 'climate') return [];
    return config.wasteItems
      .filter((item) => item.group === activeTab)
      .sort((a, b) => a.catalogNumber - b.catalogNumber);
  }, [config.wasteItems, activeTab]);

  if (!open) return null;

  const dict = getTranslations(lang);
  const pickedMap = state.pickedKgByItem ?? {};

  return (
    <div
      className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-slate-950/70 p-2 backdrop-blur-sm sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={dict.encyclopediaTitle}
    >
      {/* Open Weathered TPA Field Binder */}
      <div
        className={`relative flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border-2 shadow-[0_24px_60px_rgba(0,0,0,0.65)] ${UI_THEME.journalPaper} ${UI_THEME.journalBorder}`}
        onClick={(e) => e.stopPropagation()}
        style={{
          backgroundImage:
            'repeating-linear-gradient(to bottom, transparent 0px, transparent 27px, rgba(160, 134, 98, 0.14) 27px, rgba(160, 134, 98, 0.14) 28px)',
        }}
      >
        {/* Top Weathered Leather / Manila Binder Spine Header */}
        <div className="flex items-start justify-between gap-3 border-b-2 border-[#c8b698] bg-[#e9dcc2] px-4 py-3 sm:px-5">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border-2 border-[#8c6b43]/50 bg-[#d8c39e] text-[#4a341e] shadow-inner">
              <BookOpen className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className={`truncate font-serif text-base font-black tracking-tight sm:text-lg ${UI_THEME.journalInk}`}>
                  {dict.encyclopediaTitle}
                </h2>
                <span className={`${UI_THEME.journalStamp} border-[#9b2c2c]/60 bg-[#9b2c2c]/10 text-[#9b2c2c]`}>
                  TPA BANTAR GEBANG · ED. 2.1
                </span>
              </div>
              <p className={`truncate text-xs font-medium ${UI_THEME.journalInkMuted}`}>
                {dict.encyclopediaSubtitle}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-[#b49c78] bg-[#f6efe0] text-[#4a341e] shadow-sm transition active:scale-95 hover:bg-[#e7d8bc]"
            aria-label={dict.close}
            title={`${dict.close} [Esc]`}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Colored Index Tabs */}
        <nav
          className="flex items-center gap-1 overflow-x-auto border-b border-[#c8b698] bg-[#e4d4b7] px-3 pt-2 sm:px-5"
          aria-label="Field guide sections"
        >
          <button
            type="button"
            onClick={() => setActiveTab('tags')}
            className={`shrink-0 cursor-pointer rounded-t-xl border-x border-t px-3 py-1.5 text-xs font-extrabold transition ${
              activeTab === 'tags'
                ? `border-[#c8b698] ${UI_THEME.journalPaper} -mb-px pb-2 shadow-sm`
                : 'border-transparent bg-[#d6c29f]/70 text-[#5a4531] hover:bg-[#e0cfa9]'
            }`}
          >
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#9b2c2c]" />
              {dict.encyclopediaTabTags}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('infographic')}
            className={`shrink-0 cursor-pointer rounded-t-xl border-x border-t px-3 py-1.5 text-xs font-extrabold transition ${
              activeTab === 'infographic'
                ? `border-[#c8b698] ${UI_THEME.journalPaper} -mb-px pb-2 shadow-sm`
                : 'border-transparent bg-[#d6c29f]/70 text-[#5a4531] hover:bg-[#e0cfa9]'
            }`}
          >
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-[#ea580c] ring-1 ring-black/15" />
              {dict.encyclopediaTabInfographic}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('climate')}
            className={`shrink-0 cursor-pointer rounded-t-xl border-x border-t px-3 py-1.5 text-xs font-extrabold transition ${
              activeTab === 'climate'
                ? `border-[#c8b698] ${UI_THEME.journalPaper} -mb-px pb-2 shadow-sm`
                : 'border-transparent bg-[#d6c29f]/70 text-[#5a4531] hover:bg-[#e0cfa9]'
            }`}
          >
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-[#10b981] ring-1 ring-black/15" />
              {lang === 'id' ? 'Teknologi & Iklim' : 'Tech & Climate'}
            </span>
          </button>

          {GROUP_TABS.map((tab) => {
            const isActive = activeTab === tab.id;
            const label = lang === 'id' ? tab.labelId : tab.labelEn;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`shrink-0 cursor-pointer rounded-t-xl border-x border-t px-3 py-1.5 text-xs font-extrabold transition ${
                  isActive
                    ? `border-[#c8b698] ${UI_THEME.journalPaper} -mb-px pb-2 shadow-sm`
                    : 'border-transparent bg-[#d6c29f]/70 text-[#5a4531] hover:bg-[#e0cfa9]'
                }`}
              >
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="h-2.5 w-2.5 rounded-sm ring-1 ring-black/15"
                    style={{ backgroundColor: tab.color }}
                  />
                  {label}
                </span>
              </button>
            );
          })}
        </nav>

        {/* Scrollable Ruled Journal Pages */}
        <div className="min-h-0 flex-1 overflow-y-auto p-3.5 sm:p-5">
          {activeTab === 'climate' ? (
            (() => {
              const t = state.impactTelemetry ?? createInitialImpactTelemetry();
              const creditRp = estimateCarbonCreditValueRp(t);
              return (
                <div className="space-y-4">
                  <section className="rounded-xl border-2 border-emerald-700/25 bg-[#f4fbf6] p-4 shadow-sm">
                    <div className="mb-3 flex items-center gap-2">
                      <Leaf className="h-5 w-5 text-emerald-700" />
                      <h3 className="text-base font-black text-[#1f3d2b]">
                        {lang === 'id'
                          ? 'Dashboard Dampak Iklim (Live)'
                          : 'Live Climate Impact Dashboard'}
                      </h3>
                    </div>
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                      <div className="rounded-lg border border-emerald-700/20 bg-white p-2.5">
                        <div className="text-[10px] font-bold uppercase text-emerald-700">
                          CO₂e {lang === 'id' ? 'Dihindari' : 'Avoided'}
                        </div>
                        <div className="mt-1 font-mono text-lg font-black text-[#183524]">
                          {t.co2eAvoidedKg.toFixed(1)} kg
                        </div>
                      </div>
                      <div className="rounded-lg border border-sky-700/20 bg-white p-2.5">
                        <div className="text-[10px] font-bold uppercase text-sky-700">
                          {lang === 'id' ? 'Kredit Karbon' : 'Carbon Credits'}
                        </div>
                        <div className="mt-1 font-mono text-lg font-black text-[#143247]">
                          {t.carbonCreditsEarned.toFixed(3)} tCO₂e
                        </div>
                        <div className="text-[10px] font-semibold text-sky-800/80">
                          ≈ {formatRupiah(creditRp, lang)}
                        </div>
                      </div>
                      <div className="rounded-lg border border-amber-700/20 bg-white p-2.5">
                        <div className="text-[10px] font-bold uppercase text-amber-700">
                          {lang === 'id' ? 'Volume TPA Hemat' : 'Landfill Saved'}
                        </div>
                        <div className="mt-1 font-mono text-lg font-black text-[#473014]">
                          {t.landfillVolumeSavedM3.toFixed(2)} m³
                        </div>
                      </div>
                      <div className="rounded-lg border border-purple-700/20 bg-white p-2.5">
                        <div className="text-[10px] font-bold uppercase text-purple-700">
                          {lang === 'id' ? 'Sertifikat EPR' : 'EPR Certificates'}
                        </div>
                        <div className="mt-1 font-mono text-lg font-black text-[#381a4e]">
                          {t.eprCertificates.toFixed(1)}
                        </div>
                      </div>
                    </div>
                  </section>

                  <section className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    <div className="rounded-xl border border-[#c8b698] bg-[#fbf6ea] p-3.5">
                      <div className="mb-1 flex items-center gap-1.5 text-xs font-black text-[#1e4a5f]">
                        <FlaskConical className="h-4 w-4 text-cyan-700" />
                        {lang === 'id'
                          ? 'Mekanis vs Enzim PETase/MHETase'
                          : 'Mechanical vs PETase/MHETase Enzymes'}
                      </div>
                      <p className="text-xs leading-relaxed text-[#4b3c2b]">
                        {lang === 'id'
                          ? 'Daur ulang mekanis menurunkan mutu serat plastik tiap siklus. Bioreaktor enzim PETase/MHETase mendepolimerisasi PET & poliester menjadi monomer rPET setara virgin dengan emisi -92% CO₂ dibanding plastik fosil baru.'
                          : 'Mechanical recycling degrades polymer quality each cycle. PETase/MHETase bioreactors depolymerize PET & polyester into virgin-grade rPET monomer with -92% CO₂ emissions vs fossil PET.'}
                      </p>
                    </div>
                    <div className="rounded-xl border border-[#c8b698] bg-[#fbf6ea] p-3.5">
                      <div className="mb-1 flex items-center gap-1.5 text-xs font-black text-[#264b21]">
                        <Leaf className="h-4 w-4 text-lime-700" />
                        {lang === 'id'
                          ? 'Kompos Biasa vs HTC Biochar'
                          : 'Standard Compost vs HTC Biochar'}
                      </div>
                      <p className="text-xs leading-relaxed text-[#4b3c2b]">
                        {lang === 'id'
                          ? 'Kompos melepaskan kembali sebagian CO₂ saat terurai. Karbonisasi Hidrotermal (HTC) mengubah biomassa basah menjadi biochar stabil yang mengunci karbon di tanah ratusan tahun & memenuhi syarat Kredit Karbon (tCO₂e).'
                          : 'Standard compost gradually releases CO₂ back to the atmosphere. Hydrothermal Carbonization (HTC) locks wet biomass into permanent biochar for centuries and earns verified tCO₂e Carbon Credits.'}
                      </p>
                    </div>
                    <div className="rounded-xl border border-[#c8b698] bg-[#fbf6ea] p-3.5">
                      <div className="mb-1 flex items-center gap-1.5 text-xs font-black text-[#7c3d12]">
                        <Flame className="h-4 w-4 text-amber-700" />
                        {lang === 'id'
                          ? 'Pirolisis Katalitik & Wajib Scrubber Sulfur'
                          : 'Catalytic Pyrolysis & Sulfur Scrubber'}
                      </div>
                      <p className="text-xs leading-relaxed text-[#4b3c2b]">
                        {lang === 'id'
                          ? 'Sachet berlapis sulit didaur ulang mekanis. Pirolisis mengubahnya menjadi BBM Syncrude. Mode tanpa scrubber sedikit lebih cepat namun memicu penalti emisi sulfur (-3,5 skor lingkungan); scrubber menjaga udara tetap patuh baku mutu.'
                          : 'Multi-layer sachets resist mechanical recycling. Pyrolysis turns them into syncrude fuel. Bypassing the sulfur scrubber is faster but triggers a -3.5 environmental penalty; scrubbed mode stays compliant.'}
                      </p>
                    </div>
                    <div className="rounded-xl border border-[#c8b698] bg-[#fbf6ea] p-3.5">
                      <div className="mb-1 flex items-center gap-1.5 text-xs font-black text-[#4c1d6b]">
                        <Gem className="h-4 w-4 text-purple-700" />
                        {lang === 'id'
                          ? 'Urban Mining Bioleaching E-Waste'
                          : 'Bioleaching Urban Mining (E-Waste)'}
                      </div>
                      <p className="text-xs leading-relaxed text-[#4b3c2b]">
                        {lang === 'id'
                          ? 'Menggunakan bakteri Acidithiobacillus tanpa sianida untuk mengekstrak emas, tembaga, & kobalt dari PCB/baterai bekas — menghemat hingga 8,5 kg CO₂e per kg logam dibanding tambang bijih primer.'
                          : 'Uses cyanide-free Acidithiobacillus bacteria to leach gold, copper & cobalt from spent PCBs/batteries — avoiding ~8.5 kg CO₂e per kg of metal versus primary ore mining.'}
                      </p>
                    </div>
                  </section>
                </div>
              );
            })()
          ) : activeTab === 'infographic' ? (
            <div className="space-y-4">
              {/* Pasted Newspaper / Field Clipping Container */}
              <section className="relative rounded-xl border-2 border-dashed border-[#b9a37e] bg-[#fbf6ea] p-3.5 shadow-[0_6px_18px_rgba(74,52,30,0.12)] sm:p-5">
                {/* Decorative Masking Tape Corners */}
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute -top-2.5 left-5 h-4 w-12 -rotate-3 rounded-xs border border-[#d6c29f]/80 bg-[#ede0be]/85 shadow-xs"
                />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute -top-2.5 right-6 h-4 w-12 rotate-2 rounded-xs border border-[#d6c29f]/80 bg-[#ede0be]/85 shadow-xs"
                />

                {/* Clipping Masthead */}
                <div className="flex flex-wrap items-start justify-between gap-2 border-b-2 border-[#3b2c1d]/80 pb-2.5">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 font-mono text-[10px] font-black uppercase tracking-widest text-[#8c5a2b]">
                      <Newspaper className="h-3.5 w-3.5 shrink-0" />
                      <span>
                        {lang === 'id'
                          ? 'Kliping Lapangan · Infografik Kumparan / UPST DLH'
                          : 'Field Clipping · Kumparan / UPST DLH Infographic'}
                      </span>
                    </div>
                    <h3 className={`mt-0.5 font-serif text-base font-black leading-tight sm:text-xl ${UI_THEME.journalInk}`}>
                      {dict.infographicTitle}
                    </h3>
                    <p className={`mt-0.5 font-mono text-[11px] font-bold ${UI_THEME.journalInkMuted}`}>
                      {dict.infographicSubtitle}
                    </p>
                  </div>
                  <span
                    className={`${UI_THEME.journalStamp} -rotate-1 border-[#9b2c2c]/70 bg-[#9b2c2c]/10 text-[#9b2c2c]`}
                  >
                    <BarChart3 className="h-3 w-3" />
                    UPST DLH · 2025
                  </span>
                </div>

                {/* Combined 100% Stacked Horizontal Bar */}
                <div className="mt-3.5">
                  <div className="mb-1.5 flex items-center justify-between font-mono text-[10px] font-bold uppercase tracking-wider text-[#6c5844]">
                    <span>
                      {lang === 'id' ? 'Proporsi Komposisi Timbunan' : 'Landfill Composition Share'}
                    </span>
                    <span>110,3 Ha · ~7.500 ton/hari</span>
                  </div>
                  <div
                    className="flex h-7 w-full overflow-hidden rounded-lg border border-[#8c7355]/50 bg-[#e6dac3] shadow-inner"
                    role="img"
                    aria-label={dict.infographicTitle}
                  >
                    {TPA_COMPOSITION_2025.map((slice) => {
                      const widthPct = (slice.pct / TPA_COMPOSITION_TOTAL) * 100;
                      const label = lang === 'id' ? slice.labelId : slice.labelEn;
                      return (
                        <div
                          key={slice.id}
                          style={{ width: `${widthPct}%`, backgroundColor: slice.color }}
                          className={`flex items-center justify-center border-r border-white/25 last:border-r-0 ${
                            slice.highlight ? 'ring-2 ring-inset ring-white/80' : ''
                          }`}
                          title={`${slice.pct}% ${label}`}
                        >
                          {slice.pct >= 8 && (
                            <span className="font-mono text-[10px] font-black text-white drop-shadow-[0_1px_1px_rgba(0,0,0,0.45)]">
                              {slice.pct}%
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Detailed Breakdown Bars */}
                <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {TPA_COMPOSITION_2025.map((slice) => {
                    const label = lang === 'id' ? slice.labelId : slice.labelEn;
                    const sub = lang === 'id' ? slice.subId : slice.subEn;
                    const barWidthPct = Math.max(6, (slice.pct / 43) * 100);
                    return (
                      <div
                        key={slice.id}
                        className={`rounded-lg border px-2.5 py-2 ${
                          slice.highlight
                            ? 'border-[#0284c7] bg-[#e0f2fe]/70 ring-1 ring-[#38bdf8]/50'
                            : 'border-[#d6c5a7] bg-[#f4ebd9]/75'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-xs ring-1 ring-black/15"
                              style={{ backgroundColor: slice.color }}
                            />
                            <span className={`truncate text-xs font-extrabold ${UI_THEME.journalInk}`}>
                              {label}
                            </span>
                            <span className="shrink-0 rounded bg-[#dfd0b5] px-1 font-mono text-[9px] font-black text-[#5c4732]">
                              {slice.groupTag}
                            </span>
                          </div>
                          <span className="shrink-0 font-mono text-xs font-black tabular-nums text-[#2b2118]">
                            {slice.pct}%
                          </span>
                        </div>

                        <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[#e2d4ba]">
                          <div
                            className="h-full rounded-full"
                            style={{ width: `${barWidthPct}%`, backgroundColor: slice.color }}
                          />
                        </div>

                        <p className={`mt-1 text-[10px] leading-snug font-medium ${UI_THEME.journalInkMuted}`}>
                          {sub}
                        </p>
                      </div>
                    );
                  })}
                </div>

                {/* Witty Field Note on 3% Clear PET */}
                <aside className="mt-3.5 rounded-lg border border-[#7dd3fc] bg-[#eef7fc] px-3 py-2.5 text-xs shadow-xs">
                  <div className="flex items-center gap-1.5 font-mono text-[10px] font-black uppercase tracking-wider text-[#0369a1]">
                    <Sparkles className="h-3 w-3 shrink-0" />
                    <span>
                      {lang === 'id'
                        ? 'Catatan Lapangan · Misteri 3% Botol PET Bening'
                        : 'Field Note · The 3% Clear PET Mystery'}
                    </span>
                  </div>
                  <p className="mt-0.5 leading-relaxed font-medium text-[#1e3a5f]">
                    {lang === 'id'
                      ? 'Cuma 3% dari seluruh gunungan sampah! Pantas saja berburu Botol PET Bening dengan tangan kosong di awal permainan rasanya seperti mencari jarum di tumpukan jerami 55 juta ton. Segera beli Karung Plastik di Tempat Singgah supaya bisa memungut 28% plastik kotor juga!'
                      : 'Only 3% of the entire mountain! No wonder hunting Clear PET Bottles bare-handed at the start feels like finding a needle in a 55-million-ton haystack. Grab the Plastic Sack at the Tool Shelter ASAP so you can collect the other 28% dirty plastics too!'}
                  </p>
                </aside>
              </section>

              {/* Compact Mini Topographic Zone Reference Note */}
              <section className="rounded-xl border border-[#c8b698] bg-[#f1e6d2]/90 p-3.5 shadow-sm">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <MapPin className="h-4 w-4 shrink-0 text-[#9b2c2c]" />
                    <h4 className={`font-serif text-sm font-black ${UI_THEME.journalInk}`}>
                      {lang === 'id'
                        ? 'Referensi Topografi Zona TPST Bantargebang'
                        : 'TPST Bantargebang Topographic Zone Reference'}
                    </h4>
                  </div>
                  <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#7c5c38]">
                    {lang === 'id' ? 'Peta Lapangan' : 'Site Map Key'}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {TOPO_ZONE_NOTES.map((zone) => (
                    <div
                      key={zone.code}
                      className="rounded-lg border border-[#d6c5a7] bg-[#faf4e8] p-2.5"
                    >
                      <div className="flex items-center gap-1.5">
                        <span
                          className="rounded px-1.5 py-0.5 font-mono text-[9px] font-black text-white"
                          style={{ backgroundColor: zone.accent }}
                        >
                          {zone.code}
                        </span>
                        <span className={`truncate text-xs font-extrabold ${UI_THEME.journalInk}`}>
                          {lang === 'id' ? zone.titleId : zone.titleEn}
                        </span>
                      </div>
                      <p className={`mt-1 text-[11px] leading-snug ${UI_THEME.journalInkMuted}`}>
                        {lang === 'id' ? zone.descId : zone.descEn}
                      </p>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          ) : activeTab === 'tags' ? (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {config.wasteTags.map((tag) => {
                const name = lang === 'id' ? tag.nameId : tag.nameEn;
                const desc = lang === 'id' ? tag.descId : tag.descEn;
                const penalty = lang === 'id' ? tag.penaltyId : tag.penaltyEn;
                const counterGear = lang === 'id' ? tag.counterGearId : tag.counterGearEn;
                const machineRule = lang === 'id' ? tag.machineRuleId : tag.machineRuleEn;

                return (
                  <article
                    key={tag.id}
                    className={`rounded-xl border p-3 shadow-sm ${UI_THEME.journalBorder} bg-[#faf4e8]/90`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-black text-white shadow-sm"
                        style={{ backgroundColor: tag.colorHex }}
                      >
                        <TagIcon iconKey={tag.iconKey} className="h-3.5 w-3.5" />
                        {name}
                      </span>
                      <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#8a7358]">
                        TAG · {tag.id}
                      </span>
                    </div>

                    <p className={`mt-2 text-xs leading-relaxed font-medium ${UI_THEME.journalInk}`}>
                      {desc}
                    </p>

                    <div className="mt-2.5 space-y-1.5 border-t border-dashed border-[#cbb99b] pt-2 text-[11px]">
                      <div className="flex items-start gap-1.5">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#b91c1c]" />
                        <div>
                          <span className="font-extrabold text-[#991b1b]">
                            {dict.encyclopediaPenalty}:{' '}
                          </span>
                          <span className={UI_THEME.journalInk}>{penalty}</span>
                        </div>
                      </div>

                      <div className="flex items-start gap-1.5">
                        <Shield className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#15803d]" />
                        <div>
                          <span className="font-extrabold text-[#166534]">
                            {dict.encyclopediaCounterGear}:{' '}
                          </span>
                          <span className={UI_THEME.journalInk}>{counterGear}</span>
                        </div>
                      </div>

                      <div className="flex items-start gap-1.5">
                        <Cog className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#1d4ed8]" />
                        <div>
                          <span className="font-extrabold text-[#1e40af]">
                            {dict.encyclopediaMachineRule}:{' '}
                          </span>
                          <span className={UI_THEME.journalInk}>{machineRule}</span>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {groupItems.map((item) => {
                const name = lang === 'id' ? item.nameId : item.nameEn;
                const note = lang === 'id' ? item.encyclopediaId : item.encyclopediaEn;
                const bagDef = BAG_DEFS[item.bagId];
                const bagName = lang === 'id' ? bagDef.nameId : bagDef.nameEn;
                const ppeLabel = derivePpeLabel(item, lang);
                const flowPaths = buildFlowPaths(item, lang);
                const pickedKg = pickedMap[item.id] ?? 0;
                const isBuried = !item.enabledInPhase1;

                return (
                  <article
                    key={item.id}
                    className={`relative overflow-hidden rounded-xl border p-3 shadow-sm ${UI_THEME.journalBorder} ${
                      isBuried ? 'bg-[#efe4ce]/85' : 'bg-[#faf4e8]/95'
                    }`}
                  >
                    {/* Tilted Vintage Stamp for Phase 1.5 Buried Items */}
                    {isBuried && (
                      <div className="pointer-events-none absolute right-2 top-2.5 z-10 rotate-[5deg]">
                        <span
                          className={`${UI_THEME.journalStamp} border-[#9b2c2c]/80 bg-[#f6efe0]/90 text-[9px] text-[#9b2c2c] shadow-sm`}
                        >
                          {dict.encyclopediaBuriedStamp}
                        </span>
                      </div>
                    )}

                    {/* Top Row: Swatch + Catalog # + Name */}
                    <div className="flex items-start gap-2.5 pr-4">
                      <div
                        className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-black/15 shadow-inner"
                        style={{
                          background: `linear-gradient(135deg, ${item.colorHex} 0%, ${item.accentHex} 100%)`,
                        }}
                      >
                        <span className="rounded bg-black/45 px-1 font-mono text-[10px] font-black text-white">
                          #{String(item.catalogNumber).padStart(2, '0')}
                        </span>
                      </div>
                      <div className="min-w-0 flex-1">
                        <h3 className={`font-serif text-sm font-black leading-snug ${UI_THEME.journalInk}`}>
                          {name}
                        </h3>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px]">
                          <span className="font-extrabold text-[#92400e]">
                            {formatRupiah(item.baseRawRpPerKg, lang)}/kg
                          </span>
                          <span className={UI_THEME.journalInkMuted}>
                            · {item.unitWeightKg} kg/unit
                          </span>
                        </div>
                      </div>
                    </div>

                    {note && (
                      <p className={`mt-1.5 text-[11px] italic ${UI_THEME.journalInkMuted}`}>
                        “{note}”
                      </p>
                    )}

                    {/* Tag Badges */}
                    <div className="mt-2 flex flex-wrap gap-1">
                      {item.tags.map((tagId) => {
                        const tDef = tagById.get(tagId);
                        return (
                          <span
                            key={tagId}
                            className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-extrabold text-white"
                            style={{ backgroundColor: tDef?.colorHex ?? '#64748b' }}
                          >
                            {tDef && <TagIcon iconKey={tDef.iconKey} className="h-2.5 w-2.5" />}
                            {formatTag(lang, tagId)}
                          </span>
                        );
                      })}
                    </div>

                    {/* Required Bag & PPE */}
                    <div className="mt-2.5 space-y-1 border-t border-dashed border-[#cbb99b] pt-2 text-[11px]">
                      <div className="flex items-center gap-1.5">
                        <ShoppingBag className="h-3.5 w-3.5 shrink-0 text-[#7c5c38]" />
                        <span className="font-bold text-[#6c5844]">{dict.encyclopediaBagLabel}:</span>
                        <span className={`truncate font-extrabold ${UI_THEME.journalInk}`}>
                          {bagName}
                        </span>
                      </div>

                      {ppeLabel && (
                        <div className="flex items-center gap-1.5">
                          <Shield className="h-3.5 w-3.5 shrink-0 text-[#15803d]" />
                          <span className="font-bold text-[#6c5844]">{dict.encyclopediaPpeLabel}:</span>
                          <span className="truncate font-extrabold text-[#166534]">{ppeLabel}</span>
                        </div>
                      )}
                    </div>

                    {/* Concise Processing Flow Diagram */}
                    {flowPaths.length > 0 && (
                      <div className="mt-2 rounded-lg border border-[#d6c5a7] bg-[#f1e6d2]/85 px-2.5 py-1.5">
                        <div className="mb-1 flex items-center gap-1 text-[10px] font-black uppercase tracking-wider text-[#7c5c38]">
                          <ArrowRight className="h-3 w-3" />
                          {dict.encyclopediaFlowLabel}
                        </div>
                        <div className="space-y-0.5">
                          {flowPaths.map((path) => (
                            <div
                              key={path}
                              className="font-mono text-[10px] font-bold leading-snug text-[#3d2d1e]"
                            >
                              {path}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Multi-Stage Value-Chain Ladder (Phase A-E) */}
                    {(() => {
                      const rawMat = MATERIAL_BY_ID[item.id];
                      const steps = buildValueChainLadder(item.id, lang);
                      if (!rawMat && steps.length === 0) return null;
                      return (
                        <div className="mt-2 rounded-lg border border-[#d6c5a7] bg-[#f8f1e2] px-2.5 py-1.5">
                          <div className="mb-1 text-[10px] font-black uppercase tracking-wider text-[#166534]">
                            {lang === 'id' ? 'Rantai Nilai Realistis' : 'Realistic Value Chain'}
                          </div>
                          {rawMat && (
                            <p className="mb-1.5 text-[10px] leading-snug text-[#544332]">
                              {lang === 'id' ? rawMat.eduNoteId : rawMat.eduNoteEn}
                            </p>
                          )}
                          <div className="space-y-0.5">
                            {steps.map((s) => (
                              <div
                                key={s.key}
                                className="flex flex-wrap items-center justify-between gap-1 text-[10px] font-bold text-[#2b2118]"
                                style={{ paddingLeft: `${Math.min(2, s.depth - 1) * 8}px` }}
                              >
                                <span className="truncate">
                                  ↳ {s.outputName}{' '}
                                  <span className="font-mono text-[9px] text-[#6c5844]">
                                    ({s.yieldPct}%{s.isByproduct ? (lang === 'id' ? ' sampingan' : ' byproduct') : ''})
                                  </span>
                                </span>
                                <span className="shrink-0 font-mono text-[9px] text-[#15803d]">
                                  Rp {s.rpPerKg.toLocaleString(lang === 'id' ? 'id-ID' : 'en-US')}/kg
                                  {s.subsidyRp > 0 ? (lang === 'id' ? ' +subsidi' : ' +subsidy') : ''}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })()}

                    {/* Personal Collection Rubber Stamp */}
                    <div className="mt-2.5 flex items-center justify-end">
                      {pickedKg > 0 ? (
                        <span
                          className={`${UI_THEME.journalStamp} -rotate-1 border-[#15803d]/70 bg-[#15803d]/10 text-[#166534]`}
                        >
                          <CheckCircle2 className="h-3 w-3" />
                          {dict.encyclopediaPickedStamp.replace('{kg}', formatWeight(pickedKg, lang))}
                        </span>
                      ) : (
                        <span
                          className={`${UI_THEME.journalStamp} border-[#a8957a]/60 bg-transparent text-[#8a7358]`}
                        >
                          {dict.encyclopediaNotPickedStamp}
                        </span>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
