/**
 * Centralized Themeable UI Layer (v2.1).
 * All React/Tailwind HUD & Diegetic Journal presentation tokens live here
 * so future total visual reskins only need to edit this file.
 */
export const UI_THEME = {
  // Translucent HUD pills (CompactHud, SpatialHud overflow pills)
  pillSurface:
    'border border-white/15 bg-slate-950/70 text-white shadow-lg backdrop-blur-md',
  pillButton:
    'border border-white/15 bg-slate-950/70 shadow backdrop-blur-md transition active:scale-95 hover:border-white/30 hover:bg-slate-900/85',

  // Docked & spatial floating cards (ToolRackPrompt, WarungP3KPrompt, ContextualTray, SpatialHud)
  cardSurface: 'bg-slate-950/90 text-white shadow-2xl backdrop-blur-lg',
  cardSubtleSurface: 'bg-slate-900/65 text-slate-200 backdrop-blur-sm',
  cardBorder: 'border border-white/20',

  // Keyboard prompt keycaps ([F], [B], [SPACE])
  keycap:
    'inline-flex h-5 min-w-[20px] shrink-0 items-center justify-center rounded-md px-1 font-mono text-[10px] font-black',
  keycapActive: 'border border-amber-200 bg-amber-300 text-slate-950 shadow-sm',
  keycapInline: 'bg-slate-950/25 text-current ring-1 ring-current/25',
  keycapMuted: 'bg-white/10 text-slate-400',

  // Typography & semantic accents
  textPrimary: 'text-white',
  textMuted: 'text-slate-300',
  accentMoney: 'text-amber-300',
  accentDanger: 'text-rose-400',
  accentSuccess: 'text-emerald-300',

  // Diegetic Indonesian TPA Field Binder / Journal (WasteEncyclopedia)
  journalPaper: 'bg-[#f6efe0] text-[#2b2118]',
  journalPaperAlt: 'bg-[#efe4ce] text-[#2b2118]',
  journalBorder: 'border-[#c8b698]',
  journalInk: 'text-[#2b2118]',
  journalInkMuted: 'text-[#6c5844]',
  journalStamp:
    'inline-flex items-center gap-1 rounded border-2 border-dashed px-2 py-0.5 font-mono text-[10px] font-black uppercase tracking-wider',
} as const;

export type UiTheme = typeof UI_THEME;
