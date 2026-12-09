import type { PaletteName, Rect, WaveStyleInput, WaveType } from 'distortion-waves';

export type ValidationActionKind =
  | 'auth_login'
  | 'auth_verify_access'
  | 'signup'
  | 'intention_confirm'
  | 'payment_success'
  | 'account_activate'
  | 'password_change'
  | 'super_admin_setup'
  | 'messe_create'
  | 'annonce_create'
  | 'custom_validation';

export interface ValidatedFormRule {
  kind: ValidationActionKind;
  isSuccess: (response: Response, finalUrl: URL, nextDoc: Document) => boolean;
  pushHistoryOnSuccess?: boolean;
}

interface WebGL2ProbeResult {
  supported: boolean;
  software: boolean;
}

const WEBGL2_PROBE_STORAGE_KEY = '__missa_webgl2_probe_v1';
let cachedProbeResult: WebGL2ProbeResult | null = null;

function probeWebGL2Once(): WebGL2ProbeResult {
  if (!isBrowserEnv()) {
    return { supported: false, software: false };
  }

  const win = window as Window & { __MISSA_FORCE_NO_WEBGL2?: boolean };
  if (win.__MISSA_FORCE_NO_WEBGL2 === true) {
    return { supported: false, software: false };
  }

  if (cachedProbeResult !== null) {
    return cachedProbeResult;
  }

  try {
    const raw = window.sessionStorage?.getItem(WEBGL2_PROBE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<WebGL2ProbeResult>;
      if (typeof parsed.supported === 'boolean' && typeof parsed.software === 'boolean') {
        cachedProbeResult = { supported: parsed.supported, software: parsed.software };
        return cachedProbeResult;
      }
    }
  } catch {
    // sessionStorage indisponible
  }

  let result: WebGL2ProbeResult = { supported: false, software: false };
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2', {
      alpha: true,
      depth: false,
      stencil: false,
      antialias: false,
    });
    if (gl) {
      const debugExt = gl.getExtension('WEBGL_debug_renderer_info');
      const renderer = String(
        (debugExt
          ? gl.getParameter(debugExt.UNMASKED_RENDERER_WEBGL)
          : gl.getParameter(gl.RENDERER)) || ''
      );
      result = {
        supported: true,
        software: /swiftshader|llvmpipe|software/i.test(renderer),
      };
    }
  } catch {
    result = { supported: false, software: false };
  }

  cachedProbeResult = result;
  try {
    window.sessionStorage?.setItem(WEBGL2_PROBE_STORAGE_KEY, JSON.stringify(result));
  } catch {
    // sessionStorage indisponible
  }
  return result;
}

export function isBrowserEnv(): boolean {
  return typeof window !== 'undefined' && typeof document !== 'undefined';
}

export function prefersReducedMotion(): boolean {
  if (!isBrowserEnv() || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function hasWebGL2Support(): boolean {
  return probeWebGL2Once().supported;
}

export function resetWebGL2CacheForTests(): void {
  cachedProbeResult = null;
  try {
    window.sessionStorage?.removeItem(WEBGL2_PROBE_STORAGE_KEY);
  } catch {
    // noop
  }
}

const VALID_WAVE_TYPES = new Set<WaveType>(['vertical', 'horizontal', 'center']);
const VALID_PALETTES = new Set<PaletteName>(['colorful', 'ocean', 'sunset', 'mono', 'green']);

const VALIDATED_FORM_RULES: Record<string, ValidatedFormRule> = {
  '/page/verification': {
    kind: 'auth_login',
    isSuccess: (response, finalUrl, nextDoc) =>
      response.ok &&
      finalUrl.pathname !== '/setup-super-admin' &&
      Boolean(nextDoc.querySelector('[data-verify-session-link]')),
    pushHistoryOnSuccess: true,
  },
  '/page/valide': {
    kind: 'signup',
    isSuccess: (response, finalUrl, nextDoc) =>
      response.ok &&
      finalUrl.pathname === '/' &&
      !nextDoc.querySelector('.alert-error'),
    pushHistoryOnSuccess: true,
  },
  '/page/demande-intention': {
    kind: 'intention_confirm',
    isSuccess: (response, _finalUrl, nextDoc) =>
      response.ok &&
      Boolean(nextDoc.querySelector('.alert-success')) &&
      !nextDoc.querySelector('.alert-error'),
    pushHistoryOnSuccess: false,
  },
  '/activer-compte': {
    kind: 'account_activate',
    isSuccess: (response, _finalUrl, nextDoc) =>
      response.ok &&
      Boolean(nextDoc.querySelector('.alert-success')) &&
      !nextDoc.querySelector('.alert-error'),
    pushHistoryOnSuccess: false,
  },
  '/page/changer-mot-de-passe': {
    kind: 'password_change',
    isSuccess: (response, finalUrl, nextDoc) =>
      response.ok &&
      !nextDoc.querySelector('.alert-error') &&
      (finalUrl.pathname === '/page/tableau_bords' ||
        finalUrl.pathname === '/super-admin'),
    pushHistoryOnSuccess: true,
  },
  '/setup-super-admin': {
    kind: 'super_admin_setup',
    isSuccess: (response, finalUrl, nextDoc) =>
      response.ok &&
      !nextDoc.querySelector('.alert-error') &&
      finalUrl.pathname === '/super-admin',
    pushHistoryOnSuccess: true,
  },
  '/page/ajoute_messe': {
    kind: 'messe_create',
    isSuccess: (response, finalUrl, nextDoc) =>
      response.ok &&
      !nextDoc.querySelector('.alert-error') &&
      finalUrl.pathname === '/page/tableau_bords',
    pushHistoryOnSuccess: true,
  },
  '/page/ajoute_annonce': {
    kind: 'annonce_create',
    isSuccess: (response, finalUrl, nextDoc) =>
      response.ok &&
      !nextDoc.querySelector('.alert-error') &&
      finalUrl.pathname === '/page/tableau_bords',
    pushHistoryOnSuccess: true,
  },
};

export function resolveValidatedFormRule(
  form: HTMLFormElement
): ValidatedFormRule | null {
  const method = (form.getAttribute('method') || 'GET').trim().toUpperCase();
  if (method !== 'POST') return null;

  const actionAttr = form.getAttribute('action') || '';
  if (!actionAttr) return null;

  let parsed: URL;
  try {
    parsed = new URL(actionAttr, window.location.origin);
  } catch {
    return null;
  }
  if (parsed.origin !== window.location.origin) {
    return null;
  }

  return VALIDATED_FORM_RULES[parsed.pathname] ?? null;
}

export function detectValidationWaveType(
  sourceEl: Element | null | undefined,
  explicitHint?: WaveType | null
): WaveType {
  if (explicitHint && VALID_WAVE_TYPES.has(explicitHint)) {
    return explicitHint;
  }

  if (sourceEl instanceof HTMLElement) {
    const attrType = sourceEl.dataset.waveType as WaveType | undefined;
    if (attrType && VALID_WAVE_TYPES.has(attrType)) {
      return attrType;
    }

    if (sourceEl.closest('.app-sidebar, .sidebar-nav, .sidebar-card')) {
      return 'horizontal';
    }

    const rect = sourceEl.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0 && rect.width <= 56 && rect.height <= 56) {
      return 'center';
    }
  }

  // Par défaut pour les boutons de validation/confirmation : vague verticale ascendante
  return 'vertical';
}

export function selectValidationPalette(
  actionKind: ValidationActionKind,
  sourceEl?: Element | null
): PaletteName {
  if (sourceEl instanceof HTMLElement) {
    const attrPalette = sourceEl.dataset.wavePalette as PaletteName | undefined;
    if (attrPalette && VALID_PALETTES.has(attrPalette)) {
      return attrPalette;
    }
  }

  switch (actionKind) {
    case 'auth_login':
    case 'auth_verify_access':
    case 'signup':
    case 'intention_confirm':
    case 'payment_success':
      return 'colorful';
    case 'account_activate':
    case 'password_change':
    case 'super_admin_setup':
    case 'messe_create':
    case 'annonce_create':
      return 'sunset';
    default:
      return 'ocean';
  }
}

export function getValidationWaveStyle(
  type: WaveType,
  palette: PaletteName
): WaveStyleInput {
  const sw = isSoftwareWebGL2();
  return {
    palette,
    anticipation: sw ? 0.06 : 0.12,
    travel: sw ? 0.85 : type === 'center' ? 1.4 : 1.24,
    launchGap: 0,
    linger: -0.18,
    rimFade: sw ? 0.45 : 0.92,
    returnSpeed: 1.8,
    pull: type === 'center' ? 14 : 20,
    inhale: type === 'center' ? 24 : 34,
    amplitude: type === 'center' ? 20 : 28,
    lensWidth: type === 'center' ? 105 : 140,
    swell: type === 'center' ? 15 : 21,
    blur: sw ? 6 : type === 'center' ? 11 : 15,
    blurAhead: sw ? 35 : 70,
    blurBehind: sw ? 80 : 170,
    aberration: type === 'center' ? 0.45 : 0.85,
    strength: palette === 'mono' ? 0.65 : 0.9,
    rimWidth: 13,
    rimStrength: palette === 'mono' ? 0.68 : 0.94,
    rimSoftness: 240,
    rimPulse: 0.65,
    hairlineWidth: 1.5,
    hairlineOpacity: 0.95,
    hairlineWhite: 0.92,
    hairlineLinger: 0.14,
    hairlineFade: 0.82,
    particleCount: sw ? 14 : 42,
    particleSize: 1.9,
    particleReach: 130,
    particleFlight: 26,
    particleGap: 18,
    particleLife: 1.0,
    particleSpread: 0.85,
  };
}

export function captureRect(el: Element | null | undefined): DOMRect | null {
  if (!el || typeof el.getBoundingClientRect !== 'function') {
    return null;
  }
  const r = el.getBoundingClientRect();
  if (r.width <= 0 && r.height <= 0) {
    return null;
  }
  return r;
}

export function toViewportSourceRect(
  viewportRect: DOMRect | null,
  type: WaveType
): Rect {
  const vw = isBrowserEnv() ? window.innerWidth : 1280;
  const vh = isBrowserEnv() ? window.innerHeight : 800;

  if (viewportRect && viewportRect.width > 0 && viewportRect.height > 0) {
    return {
      x: Math.max(0, Math.min(vw - 24, viewportRect.left)),
      y: Math.max(0, Math.min(vh - 24, viewportRect.top)),
      w: Math.max(viewportRect.width, 28),
      h: Math.max(viewportRect.height, 28),
    };
  }

  if (type === 'horizontal') {
    return { x: -16, y: Math.max(40, vh * 0.32), w: 48, h: Math.min(180, vh * 0.35) };
  }
  if (type === 'center') {
    return { x: vw / 2 - 28, y: vh / 2 - 28, w: 56, h: 56 };
  }
  return { x: vw / 2 - 140, y: vh - 96, w: 280, h: 48 };
}

export function isSoftwareWebGL2(): boolean {
  return probeWebGL2Once().software;
}

export function getSafeResolution(): number {
  if (!isBrowserEnv()) return 1;
  if (isSoftwareWebGL2()) {
    return 0.35;
  }
  const dpr = window.devicePixelRatio || 1;
  return Math.min(dpr, 1.35);
}
