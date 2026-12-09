import type { PaletteName, Rect, WaveStyleInput, WaveType } from 'distortion-waves';

export type WavePaletteChoice = PaletteName;

let cachedWebGL2Support: boolean | null = null;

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
  if (!isBrowserEnv()) return false;

  const win = window as Window & { __MISSA_FORCE_NO_WEBGL2?: boolean };
  if (win.__MISSA_FORCE_NO_WEBGL2 === true) {
    return false;
  }

  if (cachedWebGL2Support !== null) {
    return cachedWebGL2Support;
  }

  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2', {
      alpha: true,
      depth: false,
      stencil: false,
      antialias: false,
    });
    cachedWebGL2Support = Boolean(gl);
    if (gl && typeof gl.getExtension === 'function') {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  } catch {
    cachedWebGL2Support = false;
  }

  return cachedWebGL2Support;
}

export function resetWebGL2CacheForTests(): void {
  cachedWebGL2Support = null;
}

const VALID_WAVE_TYPES = new Set<WaveType>(['vertical', 'horizontal', 'center']);
const VALID_PALETTES = new Set<PaletteName>(['colorful', 'ocean', 'sunset', 'mono', 'green']);

/**
 * Détermine automatiquement le type de vague (« vertical », « horizontal » ou « center »)
 * en fonction de la nature et de la position réelle de l’élément source dans la page.
 */
export function detectWaveType(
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

    // 1. Liens et contrôles latéraux (sidebar / menu latéral / onglets verticaux)
    if (
      sourceEl.closest('.app-sidebar, .sidebar-nav, .sidebar-card, [data-drawer-toggle]')
    ) {
      return 'horizontal';
    }

    // 2. Icônes, avatars, notifications et déclencheurs compacts ou centrés dans une modale
    if (
      sourceEl.closest(
        '.modal-dialog, #notifications-drawer, .header-parish, .auth-brand, .empty-state'
      ) ||
      sourceEl.matches('#notification-btn, .icon-btn, .header-avatar')
    ) {
      return 'center';
    }

    const rect = sourceEl.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0 && isBrowserEnv()) {
      const vw = window.innerWidth || 1440;
      const centerX = rect.left + rect.width / 2;

      // Petit déclencheur carré/circulaire ou icône centrée
      if (rect.width <= 56 && rect.height <= 56) {
        return 'center';
      }

      // Élément aligné sur le bord gauche ou droit de l’écran (hors barre horizontale haute)
      const inTopBar = Boolean(sourceEl.closest('.public-topbar, .app-header'));
      if (!inTopBar && (rect.left <= 64 || rect.right >= vw - 64) && rect.width < vw * 0.4) {
        return 'horizontal';
      }

      // Bouton centré dans une zone étroite ou en plein milieu horizontal
      if (
        !sourceEl.closest('.form-actions, .auth-quick-links, .public-nav, .breadcrumb-nav') &&
        Math.abs(centerX - vw / 2) <= 72 &&
        rect.width <= 260 &&
        rect.top > 90 &&
        rect.top < (window.innerHeight || 900) - 140
      ) {
        return 'center';
      }
    }
  }

  // 3. Par défaut : boutons de cartes, CTAs, liens de topbar et actions principales
  return 'vertical';
}

/**
 * Sélectionne une palette lumineuse adaptée au thème sombre (#080b12) selon l’action et la cible.
 */
export function selectWavePalette(
  sourceEl: Element | null | undefined,
  targetUrl?: string | null,
  _waveType?: WaveType
): PaletteName {
  if (sourceEl instanceof HTMLElement) {
    const attrPalette = sourceEl.dataset.wavePalette as PaletteName | undefined;
    if (attrPalette && VALID_PALETTES.has(attrPalette)) {
      return attrPalette;
    }

    if (
      sourceEl.classList.contains('btn-ghost') ||
      sourceEl.classList.contains('breadcrumb-link') ||
      sourceEl.closest('[data-logout-btn]')
    ) {
      return 'mono';
    }
  }

  const normalizedUrl = (targetUrl || '').toLowerCase();

  if (
    normalizedUrl.includes('/logout') ||
    normalizedUrl.includes('section=audit')
  ) {
    return 'mono';
  }

  // Transitions intra-dashboard (par section)
  if (normalizedUrl.includes('section=')) {
    if (normalizedUrl.includes('section=overview')) {
      return 'colorful';
    }
    if (
      normalizedUrl.includes('section=settings') ||
      normalizedUrl.includes('section=roles')
    ) {
      return 'sunset';
    }
    return 'ocean';
  }

  if (
    normalizedUrl.includes('/paiement') ||
    normalizedUrl.includes('/demande-intention') ||
    normalizedUrl.includes('/tableau_bords') ||
    normalizedUrl.includes('/super-admin') ||
    normalizedUrl.includes('/inscription') ||
    normalizedUrl === '/' ||
    normalizedUrl === '/login'
  ) {
    return 'colorful';
  }

  if (
    normalizedUrl.includes('/messes') ||
    normalizedUrl.includes('/annonces') ||
    normalizedUrl.includes('/changer-mot-de-passe') ||
    normalizedUrl.includes('/activer-compte') ||
    normalizedUrl.includes('/setup-super-admin') ||
    (sourceEl instanceof HTMLElement && sourceEl.classList.contains('btn-gold'))
  ) {
    return 'sunset';
  }

  return 'ocean';
}

/**
 * Calibre les paramètres WebGL de DistortionWave pour un rendu lumineux, fluide et rapide
 * sur fond sombre (#080b12 / #0d111b) sans animations trop lentes ni trop agressives.
 */
export function getWaveStyleForType(
  type: WaveType,
  palette: PaletteName,
  scope: 'section' | 'page'
): WaveStyleInput {
  const isSection = scope === 'section';
  const base: WaveStyleInput = {
    palette,
    anticipation: isSection ? 0.1 : 0.13,
    travel: type === 'center' ? 1.42 : isSection ? 1.12 : 1.24,
    launchGap: 0,
    linger: -0.18,
    rimFade: 0.92,
    returnSpeed: 1.8,
    pull: type === 'center' ? 14 : 20,
    inhale: type === 'center' ? 24 : 36,
    amplitude: type === 'center' ? 20 : 28,
    lensWidth: type === 'center' ? 105 : 140,
    swell: type === 'center' ? 15 : 21,
    blur: type === 'center' ? 11 : 15,
    blurAhead: 70,
    blurBehind: 170,
    aberration: type === 'center' ? 0.45 : 0.85,
    strength: palette === 'mono' ? 0.65 : 0.88,
    rimWidth: 13,
    rimStrength: palette === 'mono' ? 0.68 : 0.92,
    rimSoftness: 240,
    rimPulse: 0.65,
    hairlineWidth: 1.5,
    hairlineOpacity: 0.95,
    hairlineWhite: 0.92,
    hairlineLinger: 0.14,
    hairlineFade: 0.82,
    particleCount: isSection ? 36 : 44,
    particleSize: 1.9,
    particleReach: 130,
    particleFlight: 26,
    particleGap: 18,
    particleLife: 1.0,
    particleSpread: 0.85,
  };

  return base;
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

/**
 * Convertit un DOMRect viewport en rectangle local à un conteneur (ou au viewport complet).
 */
export function toContainerSourceRect(
  viewportRect: DOMRect | null,
  containerEl: HTMLElement | null,
  type: WaveType
): Rect {
  const cw = containerEl?.clientWidth || (isBrowserEnv() ? window.innerWidth : 1280);
  const ch = containerEl?.clientHeight || (isBrowserEnv() ? window.innerHeight : 800);

  if (viewportRect) {
    const cRect = containerEl?.getBoundingClientRect();
    const offsetLeft = cRect ? cRect.left : 0;
    const offsetTop = cRect ? cRect.top : 0;
    return {
      x: viewportRect.left - offsetLeft,
      y: viewportRect.top - offsetTop,
      w: Math.max(viewportRect.width, 24),
      h: Math.max(viewportRect.height, 24),
    };
  }

  if (type === 'horizontal') {
    return { x: -16, y: Math.max(40, ch * 0.32), w: 48, h: Math.min(180, ch * 0.35) };
  }
  if (type === 'center') {
    return { x: cw / 2 - 28, y: ch / 2 - 28, w: 56, h: 56 };
  }
  return { x: cw / 2 - 120, y: ch - 84, w: 240, h: 48 };
}

export function getSafeResolution(scope: 'section' | 'page'): number {
  if (!isBrowserEnv()) return 1;
  const dpr = window.devicePixelRatio || 1;
  // Limite la résolution WebGL sur grands viewports pour préserver 60fps sur mobile/appareils modestes
  const cap = scope === 'page' ? 1.35 : 1.5;
  return Math.min(dpr, cap);
}
