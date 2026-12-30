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
