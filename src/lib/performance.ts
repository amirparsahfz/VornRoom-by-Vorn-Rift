/**
 * VornRoom adaptive performance engine.
 *
 * One tiny module that decides how much visual work the device can afford and keeps
 * that decision on <html data-perf="..."> so CSS can opt out of expensive effects
 * without any component having to know about it.
 *
 * Tiers, cheapest first:
 *   ultra    -> legacy laptops, smart TVs, software renderers
 *   low      -> budget phones, older laptops
 *   balanced -> mainstream phones / tablets / mid-range laptops (default)
 *   high     -> modern desktops and newer phones
 *
 * The tier is a *hint*: CSS has a conservative baseline, so the app is still usable
 * if JS never runs or the attribute is missing.
 */

export type PerfTier = 'ultra' | 'low' | 'balanced' | 'high';
export type PerfMode = 'auto' | 'high' | 'balanced' | 'low';

const MODE_STORAGE_KEY = 'fv_perf_mode';
const TIER_ORDER: PerfTier[] = ['ultra', 'low', 'balanced', 'high'];

type Listener = (state: PerformanceState) => void;

export interface PerformanceState {
  mode: PerfMode;
  /** Effective tier after applying the user mode. */
  tier: PerfTier;
  /** Tier the detector landed on (used for the "automatic" label). */
  detected: PerfTier;
  reducedMotion: boolean;
}

const listeners = new Set<Listener>();

let state: PerformanceState = {
  mode: 'auto',
  tier: 'balanced',
  detected: 'balanced',
  reducedMotion: false,
};

let initialized = false;
let monitorStarted = false;
let visibilityBound = false;

const mediaQuery = (query: string): MediaQueryList | null => {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return null;
  try {
    return window.matchMedia(query);
  } catch {
    return null;
  }
};

function readMode(): PerfMode {
  try {
    const saved = localStorage.getItem(MODE_STORAGE_KEY);
    if (saved === 'auto' || saved === 'high' || saved === 'balanced' || saved === 'low') return saved;
  } catch {
    /* storage can be unavailable (private mode / TV browsers) */
  }
  return 'auto';
}

function clampTier(tier: PerfTier, max: PerfTier): PerfTier {
  return TIER_ORDER.indexOf(tier) > TIER_ORDER.indexOf(max) ? max : tier;
}

interface NavigatorHints {
  hardwareConcurrency?: number;
  deviceMemory?: number;
  connection?: { saveData?: boolean; effectiveType?: string };
  userAgentData?: { platform?: string; mobile?: boolean };
}

/**
 * WebGL probe: a single throwaway context. Detects software rasterisers and browsers
 * without WebGL at all. Best-effort only, never required.
 */
function hasSoftwareRenderer(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl') as WebGLRenderingContext | null;
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '') : '';
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /swiftshader|llvmpipe|software|basic render/i.test(renderer);
  } catch {
    return false;
  }
}

export function isTvDevice(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const nav = navigator as Navigator & NavigatorHints;
  const ua = nav.userAgent || '';
  const platform = nav.userAgentData?.platform || '';
  return (
    /smart-?tv|smarttv|tizen|web0s|webos|netcast|bravia|hbbtv|viera|roku|appletv|googletv|aft[bmnst]|crkey|opera tv|android tv/i.test(
      ua,
    ) || /smarttv|tv/i.test(platform)
  );
}

/** Detect the device class once, from capabilities rather than user-agent alone. */
export function detectPerformanceTier(): PerfTier {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return 'balanced';

  const nav = navigator as Navigator & NavigatorHints;
  const isTv = isTvDevice();

  const cores = Number(nav.hardwareConcurrency) || 0;
  const memory = Number(nav.deviceMemory) || 0;
  const saveData = Boolean(nav.connection?.saveData);
  const effectiveType = nav.connection?.effectiveType || '';
  const slowNetwork = effectiveType === 'slow-2g' || effectiveType === '2g';
  const coarse = mediaQuery('(pointer: coarse)')?.matches ?? false;
  const devicePixelRatio = window.devicePixelRatio || 1;

  // Feature detection: no backdrop blur support means the "premium" glass is already
  // a flat surface, so there is no reason to keep the surrounding GPU work either.
  const supportsBlur =
    typeof CSS !== 'undefined' && typeof CSS.supports === 'function'
      ? CSS.supports('backdrop-filter', 'blur(4px)') ||
        CSS.supports('-webkit-backdrop-filter', 'blur(4px)')
      : true;

  if (isTv || !supportsBlur || hasSoftwareRenderer()) return 'ultra';
  if (saveData || slowNetwork) return 'low';

  // Hardware hints are advisory and often absent (Safari/Firefox). Never treat 0 as "bad".
  if (cores > 0 && cores <= 2) return 'ultra';
  if (memory > 0 && memory <= 2) return 'ultra';
  if (cores > 0 && cores <= 4) return memory > 0 && memory <= 4 ? 'ultra' : 'low';
  if (memory > 0 && memory <= 4) return 'low';

  // A very high-DPR phone with modest cores pays a lot for full-screen blur.
  if (coarse && devicePixelRatio >= 3 && cores > 0 && cores <= 6) return 'low';

  if (!coarse && cores >= 8 && (memory === 0 || memory >= 8)) return 'high';
  if (cores >= 8 && memory >= 8 && devicePixelRatio <= 2.5) return 'high';

  return 'balanced';
}

function resolveTier(mode: PerfMode, detected: PerfTier): PerfTier {
  switch (mode) {
    case 'high':
      return 'high';
    case 'balanced':
      return 'balanced';
    case 'low':
      // "Low power" is a user request for the cheapest path; keep ultra on devices
      // that already need it, otherwise drop to low.
      return detected === 'ultra' ? 'ultra' : 'low';
    default:
      return detected;
  }
}

function emit(): void {
  listeners.forEach((listener) => {
    try {
      listener(state);
    } catch {
      /* a broken subscriber must never break the engine */
    }
  });
}

function applyToDocument(): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.dataset.perf = state.tier;
  root.dataset.reducedMotion = state.reducedMotion ? 'true' : 'false';
  root.dataset.tv = isTvDevice() ? 'true' : 'false';
  root.dataset.touch = mediaQuery('(pointer: coarse)')?.matches ? 'true' : 'false';
}

export function initPerformance(): PerformanceState {
  if (initialized) return state;
  initialized = true;

  state.reducedMotion = mediaQuery('(prefers-reduced-motion: reduce)')?.matches ?? false;
  state.mode = readMode();
  state.detected = detectPerformanceTier();
  state.tier = resolveTier(state.mode, state.detected);
  applyToDocument();

  if (!monitorStarted && typeof window !== 'undefined') {
    monitorStarted = true;
    bindVisibility();
    bindReducedMotion();
  }
  return state;
}

function bindReducedMotion(): void {
  const mq = mediaQuery('(prefers-reduced-motion: reduce)');
  if (!mq) return;
  mq.addEventListener('change', (event) => {
    state.reducedMotion = event.matches;
    applyToDocument();
    emit();
  });
}

function bindVisibility(): void {
  if (visibilityBound || typeof document === 'undefined') return;
  visibilityBound = true;
  const update = () => {
    document.documentElement.dataset.pageHidden = document.hidden ? 'true' : 'false';
  };
  update();
  document.addEventListener('visibilitychange', update, { passive: true });
}

export function getPerformanceState(): PerformanceState {
  return state;
}

export function getPerformanceTier(): PerfTier {
  return state.tier;
}

export function subscribePerformance(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setPerformanceMode(mode: PerfMode): PerformanceState {
  state.mode = mode;
  try {
    localStorage.setItem(MODE_STORAGE_KEY, mode);
  } catch {
    /* ignore */
  }
  state.tier = resolveTier(mode, state.detected);
  applyToDocument();
  emit();
  return state;
}

/**
 * Conservative runtime calibration. It can only ever *lower* the tier: an optimistic
 * upgrade based on a fast first second on a cold cache is worse than a slightly
 * conservative profile. Hysteresis (two bad windows, 15 s apart) prevents flapping.
 */
let lastSampleAt = 0;
let consecutiveBadWindows = 0;

function sampleFrameHealth(): Promise<number> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || typeof requestAnimationFrame !== 'function') {
      resolve(16);
      return;
    }
    const samples: number[] = [];
    let previous = 0;
    let frames = 0;
    const tick = (now: number) => {
      if (previous) samples.push(now - previous);
      previous = now;
      frames += 1;
      if (frames < 45) {
        requestAnimationFrame(tick);
        return;
      }
      samples.sort((a, b) => a - b);
      const p95 = samples.length ? samples[Math.floor(samples.length * 0.95)] : 16;
      resolve(p95);
    };
    requestAnimationFrame(tick);
  });
}

/**
 * Starts opt-in calibration. Called once after first paint; costs ~45 frames.
 */
export function startPerformanceCalibration(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (state.mode !== 'auto') return;

  const run = () => {
    if (document.hidden) return;
    const now = Date.now();
    if (now - lastSampleAt < 9000) return;
    lastSampleAt = now;
    void sampleFrameHealth().then((p95) => {
      if (p95 > 34) {
        consecutiveBadWindows += 1;
      } else {
        consecutiveBadWindows = 0;
      }
      if (consecutiveBadWindows < 2) return;
      consecutiveBadWindows = 0;
      const currentIndex = TIER_ORDER.indexOf(state.tier);
      if (currentIndex <= 0) return;
      state.tier = TIER_ORDER[currentIndex - 1];
      state.detected = state.tier;
      applyToDocument();
      emit();
    });
  };

  const schedule = () => {
    const idle = (
      window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => void }
    ).requestIdleCallback;
    if (typeof idle === 'function') idle(run, { timeout: 4000 });
    else window.setTimeout(run, 2500);
  };

  // First window starts after entry animations have settled, then twice more.
  window.setTimeout(schedule, 3000);
  window.setTimeout(schedule, 14000);
  window.setTimeout(schedule, 28000);
}
