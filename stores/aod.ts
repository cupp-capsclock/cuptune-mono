import { create } from 'zustand';

export type AodLayout = 'minimal' | 'music' | 'album' | 'aurora' | 'glass';
export type ClockStyle = 'thin' | 'bold' | 'mono' | 'serif';
export type AodColor = 'cover' | 'white' | 'silver' | 'gray';

export interface AodPrefs {
  layout: AodLayout;
  clockStyle: ClockStyle;
  color: AodColor;
  hour24: boolean;
  showSeconds: boolean;
  showDate: boolean;
  showTrack: boolean;
  showArt: boolean;
  showControls: boolean;
  showProgress: boolean;
  showNotif: boolean;
  autoDim: boolean; // meredup otomatis saat tidak disentuh
  dimLevel: number; // 0.15 - 0.8 : tingkat kecerahan saat meredup
  wakeLock: boolean; // diingat sebagai preferensi; tetap diminta lewat tindakan pengguna
}

export const AOD_DEFAULTS: AodPrefs = {
  layout: 'music',
  clockStyle: 'thin',
  color: 'cover',
  hour24: true,
  showSeconds: false,
  showDate: true,
  showTrack: true,
  showArt: true,
  showControls: true,
  showProgress: true,
  showNotif: true,
  autoDim: true,
  dimLevel: 0.35,
  wakeLock: true,
};

const KEY = 'cuptune:aod';

const LAYOUTS: AodLayout[] = ['minimal', 'music', 'album', 'aurora', 'glass'];
const STYLES: ClockStyle[] = ['thin', 'bold', 'mono', 'serif'];
const COLORS: AodColor[] = ['cover', 'white', 'silver', 'gray'];

/** Validasi data tersimpan agar nilai rusak/lama tidak merusak tampilan. */
function sanitize(raw: unknown): AodPrefs {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof AodPrefs, unknown>>;
  const bool = (k: keyof AodPrefs) => (typeof o[k] === 'boolean' ? (o[k] as boolean) : (AOD_DEFAULTS[k] as boolean));
  const dim = typeof o.dimLevel === 'number' && isFinite(o.dimLevel) ? Math.min(0.8, Math.max(0.15, o.dimLevel)) : AOD_DEFAULTS.dimLevel;
  return {
    layout: LAYOUTS.includes(o.layout as AodLayout) ? (o.layout as AodLayout) : AOD_DEFAULTS.layout,
    clockStyle: STYLES.includes(o.clockStyle as ClockStyle) ? (o.clockStyle as ClockStyle) : AOD_DEFAULTS.clockStyle,
    color: COLORS.includes(o.color as AodColor) ? (o.color as AodColor) : AOD_DEFAULTS.color,
    hour24: bool('hour24'),
    showSeconds: bool('showSeconds'),
    showDate: bool('showDate'),
    showTrack: bool('showTrack'),
    showArt: bool('showArt'),
    showControls: bool('showControls'),
    showProgress: bool('showProgress'),
    showNotif: bool('showNotif'),
    autoDim: bool('autoDim'),
    dimLevel: dim,
    wakeLock: bool('wakeLock'),
  };
}

export const useAod = create<
  AodPrefs & {
    open: boolean;
    hydrated: boolean;
    hydrate: () => void;
    update: (p: Partial<AodPrefs>) => void;
    reset: () => void;
    setOpen: (v: boolean) => void;
  }
>((set, get) => ({
  ...AOD_DEFAULTS,
  open: false,
  hydrated: false,
  hydrate: () => {
    if (get().hydrated) return;
    let saved: unknown = {};
    try {
      saved = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    } catch {
      /* gunakan default */
    }
    set({ ...sanitize(saved), hydrated: true });
  },
  update: (p) => {
    const cur = get();
    const next = sanitize({ ...cur, ...p });
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      /* penyimpanan penuh/diblokir */
    }
    set(next);
  },
  reset: () => {
    try {
      localStorage.removeItem(KEY);
    } catch {
      /* abaikan */
    }
    set({ ...AOD_DEFAULTS });
  },
  setOpen: (v) => set({ open: v }),
}));
