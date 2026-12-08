// The browser storage the dashboard keeps, read defensively: a value that does not parse, or has the wrong shape, is
// dropped and the default used. The keys are a contract with the user's browser: what MockServer's dashboard stored
// under them (the theme, the view, workspaces, presets, splitter positions) is still there after the swap.

export const KEYS = {
  view: 'mockserver-view',
  search: 'mockserver-search',
  workspaces: 'mockserver-workspaces',
  theme: 'mockserver-theme',
  filterPresets: 'mockserver-filter-presets',
  gridCol: 'mockserver-dashboard-grid-col',
  gridRow: 'mockserver-dashboard-grid-row',
  trafficWidth: 'mockserver-traffic-master-width',
  cassettes: 'mockserver-cassettes',
  analyticsOptOut: 'mockserver.analytics.optOut',
  analyticsBannerDismissed: 'mockserver.analytics.bannerDismissed',
  /** sessionStorage */
  composerMode: 'mockserver-composer-mode',
} as const;

/** The part of `Storage` the dashboard uses. */
export interface KeyValue {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** `storage` with every refusal (a private window, a full quota, storage turned off) swallowed. */
export function safe(storage: () => KeyValue): KeyValue {
  return {
    getItem(key) {
      try {
        return storage().getItem(key);
      } catch {
        return null;
      }
    },
    setItem(key, value) {
      try {
        storage().setItem(key, value);
      } catch {
        // refused: the value lasts for this page only
      }
    },
    removeItem(key) {
      try {
        storage().removeItem(key);
      } catch {
        // refused
      }
    },
  };
}

export function readJson(value: string | null): unknown {
  if (value === null) return undefined;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return undefined;
  }
}

/** A plain JSON object (not an array, not null). */
export function isRecord(candidate: unknown): candidate is Record<string, unknown> {
  if (candidate === null || Array.isArray(candidate)) return false;
  return typeof candidate === 'object';
}

export type ThemeChoice = 'dark' | 'light' | 'system';

/** The stored theme: `dark`, `light`, or `system` (the default) to follow the browser. */
export function readTheme(value: string | null): ThemeChoice {
  return value === 'dark' || value === 'light' ? value : 'system';
}

/** Search terms per panel, `{panel: text}`; entries that are not text are dropped. */
export function readSearch(value: unknown): Record<string, string> {
  const raw = typeof value === 'string' ? readJson(value) : value;
  const out: Record<string, string> = {};
  if (!isRecord(raw)) return out;
  for (const [panel, text] of Object.entries(raw)) if (typeof text === 'string') out[panel] = text;
  return out;
}

/** A splitter position in per cent of its container, 15 to 85; anything else is undefined. */
export function readSplit(value: string | null): number | undefined {
  if (value === null) return undefined;
  const n = Number(value);
  return Number.isFinite(n) && n >= 15 && n <= 85 ? n : undefined;
}

export type ComposerMode = 'quick' | 'advanced';

export function readComposerMode(value: string | null): ComposerMode {
  return value === 'advanced' ? 'advanced' : 'quick';
}

export function readFlag(value: string | null): boolean {
  return value === 'true';
}
