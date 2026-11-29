export interface Settings {
  renderDistance: number;
  texRes: 32 | 64 | 128;
  texPack: 'hd' | 'internet';
  quality: 0 | 1 | 2 | 3; // low, medium, high, ultra
  godRays: 0 | 1 | 2;     // off, medium, high
  lanternQuality: 0 | 1;  // simple, high (flicker + glow)
  weatherMode: 'auto' | 'clear' | 'cloudy' | 'fog' | 'rain' | 'storm' | 'snow';
  fov: number;
  sensitivity: number;
  touchSensitivity: number;
  headBob: boolean;
  volume: number;
  showFps: boolean;
  autoStep: boolean;
  autoQuality: boolean;
}

const KEY = 'mvrpg-settings-v1';
const isMobile = typeof window !== 'undefined' && (matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window);

export function defaultSettings(): Settings {
  return {
    renderDistance: isMobile ? 3 : 6,
    texRes: isMobile ? 32 : 64,
    texPack: 'hd',
    quality: 2,
    godRays: isMobile ? 1 : 2,
    lanternQuality: 1,
    weatherMode: 'auto',
    fov: 75,
    sensitivity: 1,
    touchSensitivity: 1,
    headBob: true,
    volume: 0.6,
    showFps: !isMobile,
    autoStep: true,
    autoQuality: true,
  };
}

export function loadSettings(): Settings {
  const d = defaultSettings();
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...d, ...JSON.parse(raw) };
  } catch { /* ignore */ }
  return d;
}
export function saveSettings(s: Settings) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* ignore */ }
}
export const IS_MOBILE = isMobile;

// ------------------------------------------------------------- savegame
export const SAVE_KEY = 'mvrpg-save-v1';
export function loadSave(): any | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}
export function writeSave(data: unknown) {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(data)); return true; } catch { return false; }
}
export function clearSave() {
  try { localStorage.removeItem(SAVE_KEY); } catch { /* ignore */ }
}
