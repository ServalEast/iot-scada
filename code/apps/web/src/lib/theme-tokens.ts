export interface ChartPalette {
  text: string;
  muted: string;
  grid: string;
  brand: string;
  danger: string;
  ink: string;
  series: string[];
}

const FALLBACK_PALETTE: ChartPalette = {
  text: '#475569',
  muted: '#94a3b8',
  grid: '#e2e8f0',
  brand: '#0284c7',
  danger: '#dc2626',
  ink: '#0f172a',
  series: ['#0284c7', '#16a34a', '#d97706', '#7c3aed'],
};

/** Reads the semantic CSS tokens so ECharts follows the active Light/Dark theme. */
export function readChartPalette(): ChartPalette {
  if (typeof window === 'undefined') {
    return FALLBACK_PALETTE;
  }
  const styles = getComputedStyle(document.documentElement);
  const read = (name: string, fallback: string) => styles.getPropertyValue(name).trim() || fallback;
  return {
    text: read('--token-text-secondary', FALLBACK_PALETTE.text),
    muted: read('--token-text-muted', FALLBACK_PALETTE.muted),
    grid: read('--token-border-default', FALLBACK_PALETTE.grid),
    brand: read('--token-brand-primary', FALLBACK_PALETTE.brand),
    danger: read('--token-danger', FALLBACK_PALETTE.danger),
    ink: read('--token-text-primary', FALLBACK_PALETTE.ink),
    series: [
      read('--token-brand-primary', '#0284c7'),
      read('--token-success', '#16a34a'),
      read('--token-warning', '#d97706'),
      '#7c3aed',
    ],
  };
}

export interface ScadaPalette {
  isDark: boolean;
  stageBg: string;
  artboardBg: string;
  artboardBorder: string;
  gridDot: string;
  surface: string;
  surfaceMuted: string;
  border: string;
  text: string;
  muted: string;
  pipeOuter: string;
  pipeMid: string;
  pipeSheen: string;
  pipeCore: string;
  flangeFill: string;
  flangeStroke: string;
  alarm: string;
  alarmBg: string;
  success: string;
  successSoft: string;
  brand: string;
  brandSoft: string;
  guide: string;
}

const FALLBACK_SCADA_LIGHT: ScadaPalette = {
  isDark: false,
  stageBg: '#e2e8f0',
  artboardBg: '#ffffff',
  artboardBorder: '#e2e8f0',
  gridDot: '#64748b29',
  surface: '#ffffff',
  surfaceMuted: '#f1f5f9',
  border: '#94a3b8',
  text: '#0f172a',
  muted: '#94a3b8',
  pipeOuter: '#475569',
  pipeMid: '#94a3b8',
  pipeSheen: '#cbd5e1',
  pipeCore: '#ffffff8c',
  flangeFill: '#94a3b8',
  flangeStroke: '#475569',
  alarm: '#dc2626',
  alarmBg: '#fee2e2',
  success: '#16a34a',
  successSoft: '#dcfce7',
  brand: '#0284c7',
  brandSoft: '#e0f2fe',
  guide: '#0284c7',
};

const FALLBACK_SCADA_DARK: ScadaPalette = {
  isDark: true,
  stageBg: '#090e1a',
  artboardBg: '#0b1220',
  artboardBorder: '#334155',
  gridDot: '#94a3b829',
  surface: '#0f172a',
  surfaceMuted: '#1e293b',
  border: '#475569',
  text: '#f8fafc',
  muted: '#64748b',
  pipeOuter: '#0f172a',
  pipeMid: '#334155',
  pipeSheen: '#475569',
  pipeCore: '#ffffff29',
  flangeFill: '#64748b',
  flangeStroke: '#334155',
  alarm: '#ef4444',
  alarmBg: '#450a0a',
  success: '#16a34a',
  successSoft: '#16a34a33',
  brand: '#38bdf8',
  brandSoft: '#0c4a6e',
  guide: '#38bdf8',
};

/** Reads semantic CSS variables (synced with Penpot tokens) for the Leafer SCADA canvas. */
export function readScadaPalette(): ScadaPalette {
  const isDark =
    typeof document !== 'undefined' && document.documentElement.classList.contains('dark');
  const fallback = isDark ? FALLBACK_SCADA_DARK : FALLBACK_SCADA_LIGHT;
  if (typeof window === 'undefined') {
    return fallback;
  }
  const styles = getComputedStyle(document.documentElement);
  const read = (name: string, fb: string) => styles.getPropertyValue(name).trim() || fb;
  const brand = read('--token-brand-primary', fallback.brand);
  return {
    isDark,
    stageBg: read('--token-scada-stage', fallback.stageBg),
    artboardBg: read('--token-scada-artboard', fallback.artboardBg),
    artboardBorder: read('--token-border-default', fallback.artboardBorder),
    gridDot: read('--token-scada-grid', fallback.gridDot),
    surface: read('--token-bg-surface', fallback.surface),
    surfaceMuted: read('--token-bg-subtle', fallback.surfaceMuted),
    border: read('--token-scada-border', fallback.border),
    text: read('--token-text-primary', fallback.text),
    muted: read('--token-text-muted', fallback.muted),
    pipeOuter: read('--token-scada-pipe-outer', fallback.pipeOuter),
    pipeMid: read('--token-scada-pipe-mid', fallback.pipeMid),
    pipeSheen: read('--token-scada-pipe-sheen', fallback.pipeSheen),
    pipeCore: read('--token-scada-pipe-core', fallback.pipeCore),
    flangeFill: read('--token-scada-flange-fill', fallback.flangeFill),
    flangeStroke: read('--token-scada-flange-stroke', fallback.flangeStroke),
    alarm: read('--token-danger', fallback.alarm),
    alarmBg: read('--token-danger-soft', fallback.alarmBg),
    success: read('--token-success', fallback.success),
    successSoft: read('--token-success-soft', fallback.successSoft),
    brand,
    brandSoft: read('--token-brand-soft', fallback.brandSoft),
    guide: brand,
  };
}
