import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  DistortionWave,
  type DistortionWaveHandle,
  type PaletteName,
  type Rect,
  type WaveType,
} from 'distortion-waves';
import {
  captureRect,
  detectWaveType,
  getSafeResolution,
  getWaveStyleForType,
  hasWebGL2Support,
  isBrowserEnv,
  prefersReducedMotion,
  selectWavePalette,
  toContainerSourceRect,
} from '../transitions/waveNavigationConfig.js';

export interface WaveNavigateOptions {
  source?: Element | null;
  sourceRect?: DOMRect | null;
  type?: WaveType;
  palette?: PaletteName;
  replaceHistory?: boolean;
  skipWave?: boolean;
}

export interface WaveTransitionContextValue {
  isTransitioning: boolean;
  webglAvailable: boolean;
  reducedMotion: boolean;
  navigate: (url: string, options?: WaveNavigateOptions) => Promise<void>;
}

const WaveTransitionContext = createContext<WaveTransitionContextValue>({
  isTransitioning: false,
  webglAvailable: false,
  reducedMotion: false,
  navigate: async () => {},
});

export function useWaveTransition(): WaveTransitionContextValue {
  return useContext(WaveTransitionContext);
}

interface SectionTransitionState {
  active: boolean;
  currentHtml: string;
  nextHtml: string | null;
  revealed: boolean;
  type: WaveType;
  palette: PaletteName;
  sourceRect: Rect;
  cornerRadius: number;
  fadeMode: boolean;
}

interface PageTransitionState {
  visible: boolean;
  phase: 'loading' | 'animating' | 'settling';
  currentClassName: string;
  currentHtml: string;
  currentScrollY: number;
  nextClassName: string;
  nextHtml: string;
  overlayHtml: string | null;
  revealed: boolean;
  type: WaveType;
  palette: PaletteName;
  sourceRect: Rect;
  fadeMode: boolean;
}

const PAGE_SCRIPT_ALLOWLIST = new Set<string>([
  '/static/js/ui-interactions.js',
  '/static/js/ecclesiastical-selector.js',
  '/static/js/dashboard-nav.js',
  '/static/js/parish-admin.js',
  '/static/js/payments-checkout.js',
  '/static/js/payments-dashboard.js',
  '/static/js/super-admin.js',
]);

const loadedExternalScripts = new Set<string>();
const pendingScriptLoads = new Map<string, Promise<void>>();

function collectInitiallyLoadedScripts(): void {
  if (!isBrowserEnv()) return;
  document.querySelectorAll('script[src]').forEach((el) => {
    const srcAttr = el.getAttribute('src');
    if (!srcAttr) return;
    try {
      const u = new URL(srcAttr, window.location.origin);
      loadedExternalScripts.add(u.pathname);
    } catch {
      loadedExternalScripts.add(srcAttr);
    }
  });
}

function loadScriptOnce(pathname: string): Promise<void> {
  if (!isBrowserEnv()) return Promise.resolve();
  if (loadedExternalScripts.has(pathname)) {
    return Promise.resolve();
  }
  const existing = pendingScriptLoads.get(pathname);
  if (existing) return existing;

  const promise = new Promise<void>((resolve) => {
    const script = document.createElement('script');
    script.src = pathname;
    script.async = false;
    script.onload = () => {
      loadedExternalScripts.add(pathname);
      pendingScriptLoads.delete(pathname);
      resolve();
    };
    script.onerror = () => {
      pendingScriptLoads.delete(pathname);
      resolve();
    };
    document.body.appendChild(script);
  });

  pendingScriptLoads.set(pathname, promise);
  return promise;
}

function sanitizeSnapshotHtml(rawHtml: string, isBodyRoot = true): string {
  if (!isBrowserEnv()) return rawHtml;
  const tpl = document.createElement('template');
  tpl.innerHTML = rawHtml;
  const frag = tpl.content;
  frag
    .querySelectorAll(
      'script, #missa-wave-portal, [data-dw-host], [data-dw-skip]'
    )
    .forEach((node) => node.remove());

  if (isBodyRoot) {
    // Nettoie les attributs de montage Border Beam pour que les bordures clonées restent propres
    frag.querySelectorAll('[data-beam-mounted]').forEach((el) => {
      el.removeAttribute('data-beam-mounted');
    });
  }
  const container = document.createElement('div');
  container.appendChild(frag);
  return container.innerHTML;
}

function buildOverlayBadgeHtml(sourceEl: Element | null | undefined): string | null {
  if (!(sourceEl instanceof HTMLElement)) return null;
  if (!sourceEl.closest('.public-topbar, .app-header')) {
    return null;
  }
  const rect = sourceEl.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;

  const clone = sourceEl.cloneNode(true) as HTMLElement;
  clone.removeAttribute('id');
  clone.style.position = 'fixed';
  clone.style.left = `${rect.left}px`;
  clone.style.top = `${rect.top}px`;
  clone.style.width = `${rect.width}px`;
  clone.style.height = `${rect.height}px`;
  clone.style.margin = '0';
  clone.style.pointerEvents = 'none';
  clone.style.boxShadow = '0 0 0 2px rgba(34, 211, 238, 0.45), 0 12px 24px -10px rgba(0, 0, 0, 0.75)';
  return clone.outerHTML;
}

function reinitializePageModules(scriptPaths: string[]): Promise<void> {
  const win = window as Window & {
    missaUI?: { applyFilters?: () => void; checkSessionWarning?: () => void };
    missaBorderBeam?: { mount?: () => void };
    missaInitEcclesiasticalSelector?: () => void;
    missaInitPaymentsCheckout?: () => void;
    missaInitDashboardNav?: () => void;
  };

  const toLoad = scriptPaths.filter((p) => PAGE_SCRIPT_ALLOWLIST.has(p));
  return Promise.all(toLoad.map((p) => loadScriptOnce(p))).then(() => {
    win.missaInitEcclesiasticalSelector?.();
    win.missaInitPaymentsCheckout?.();
    win.missaInitDashboardNav?.();
    win.missaUI?.applyFilters?.();
    win.missaUI?.checkSessionWarning?.();
    win.missaBorderBeam?.mount?.();
  });
}

function shouldInterceptAnchor(
  anchor: HTMLAnchorElement,
  event: MouseEvent
): boolean {
  if (event.defaultPrevented) return false;
  if (event.button !== 0) return false;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return false;

  const hrefAttr = anchor.getAttribute('href');
  if (!hrefAttr || hrefAttr.startsWith('#')) return false;
  if (anchor.hasAttribute('download')) return false;
  if (anchor.hasAttribute('data-no-wave')) return false;

  const target = (anchor.getAttribute('target') || '').trim().toLowerCase();
  if (target && target !== '_self') return false;

  // Les liens AJAX de la sidebar tableau_bords sont gérés par la transition de section
  if (anchor.matches('#sidebar-nav .nav-link[data-refresh-url]')) {
    return false;
  }

  let parsed: URL;
  try {
    parsed = new URL(anchor.href, window.location.href);
  } catch {
    return false;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return false;
  }
  if (parsed.origin !== window.location.origin) {
    return false;
  }

  // Même URL exacte (sans changement de route/query) : pas d'animation inutile
  const current = new URL(window.location.href);
  if (
    parsed.pathname === current.pathname &&
    parsed.search === current.search
  ) {
    return false;
  }

  return true;
}

function canUseDashboardSectionShell(
  nextDoc: Document,
  currentUrl: URL,
  nextUrl: URL
): boolean {
  if (currentUrl.pathname !== nextUrl.pathname) return false;
  if (
    currentUrl.pathname !== '/super-admin' &&
    currentUrl.pathname !== '/page/tableau_bords'
  ) {
    return false;
  }
  return Boolean(
    document.getElementById('main-content') &&
      document.getElementById('app-sidebar') &&
      nextDoc.getElementById('main-content')
  );
}

function prepareWaveBeforeReveal(
  waveRef: React.MutableRefObject<DistortionWaveHandle | null>,
  onPrepared: () => void
): void {
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      const preparation = waveRef.current?.prepare() ?? Promise.resolve();
      void preparation
        .catch((error: unknown) => {
          console.error('Distortion Waves could not prepare its transition views.', error);
        })
        .then(onPrepared);
    });
  });
}

/**
 * Contrôleur global centralisé pour les transitions Distortion Waves sur Missa Paro.
 * Unifie :
 * 1) Les transitions de sections du tableau de bord & Super Admin (dans #main-content),
 * 2) Les transitions complètes entre toutes les routes SSR Express/EJS.
 */
export const WaveTransitionProvider: React.FC<{ children?: ReactNode }> = ({
  children,
}) => {
  const webglAvailable = useMemo(() => hasWebGL2Support(), []);
  const reducedMotion = useMemo(() => prefersReducedMotion(), []);

  const pageWaveRef = useRef<DistortionWaveHandle | null>(null);
  const sectionWaveRef = useRef<DistortionWaveHandle | null>(null);

  const busyRef = useRef(false);
  const safetyTimerRef = useRef<number | null>(null);
  const finishResolverRef = useRef<(() => void) | null>(null);
  const activeFetchAbortRef = useRef<AbortController | null>(null);
  const lastNonHashUrlRef = useRef<string>(
    isBrowserEnv() ? `${window.location.pathname}${window.location.search}` : ''
  );

  const [isTransitioning, setIsTransitioning] = useState(false);

  const [pageState, setPageState] = useState<PageTransitionState>({
    visible: false,
    phase: 'loading',
    currentClassName: '',
    currentHtml: '',
    currentScrollY: 0,
    nextClassName: '',
    nextHtml: '',
    overlayHtml: null,
    revealed: false,
    type: 'vertical',
    palette: 'ocean',
    sourceRect: { x: 0, y: 0, w: 120, h: 44 },
    fadeMode: false,
  });

  const [sectionState, setSectionState] = useState<SectionTransitionState>({
    active: false,
    currentHtml: '',
    nextHtml: null,
    revealed: false,
    type: 'horizontal',
    palette: 'ocean',
    sourceRect: { x: -24, y: 120, w: 180, h: 40 },
    cornerRadius: 16,
    fadeMode: false,
  });

  const clearSafetyTimer = useCallback(() => {
    if (safetyTimerRef.current !== null && isBrowserEnv()) {
      window.clearTimeout(safetyTimerRef.current);
      safetyTimerRef.current = null;
    }
  }, []);

  const syncSidebarActiveState = useCallback(
    (nextDoc: Document, nextUrl: URL) => {
      const currentSidebar = document.getElementById('app-sidebar');
      const incomingSidebar = nextDoc.getElementById('app-sidebar');
      if (currentSidebar && incomingSidebar) {
        const currentLinks = currentSidebar.querySelectorAll<HTMLAnchorElement>('.nav-link');
        const nextSection = nextUrl.searchParams.get('section') || 'overview';
        currentLinks.forEach((link) => {
          const href = link.getAttribute('href') || '';
          const sec = link.getAttribute('data-section');
          const matches = sec
            ? sec === nextSection
            : href.includes(`section=${nextSection}`) ||
              (nextSection === 'overview' && href.endsWith('/super-admin'));
          link.classList.toggle('active', matches);
          if (matches) {
            link.setAttribute('aria-current', 'page');
          } else {
            link.removeAttribute('aria-current');
          }
        });
      }

      const sidebar = document.getElementById('app-sidebar');
      const backdrop = document.getElementById('sidebar-backdrop');
      const toggle = document.querySelector('[data-drawer-toggle]');
      sidebar?.classList.remove('is-open');
      backdrop?.classList.remove('is-open');
      toggle?.setAttribute('aria-expanded', 'false');
    },
    []
  );

  /**
   * Transition de section à l'intérieur de `#main-content` (Tableau de bord paroissial ou Super Admin).
   */
  const runSectionHtmlTransition = useCallback(
    async (
      nextHtml: string,
      options: {
        sourceEl?: Element | null;
        sourceRect?: DOMRect | null;
        targetUrl?: string;
        type?: WaveType;
        palette?: PaletteName;
        onAfterSwap?: () => void | Promise<void>;
      },
      lockAlreadyHeld = false
    ): Promise<void> => {
      const mainContent = document.getElementById('main-content');
      if (!mainContent) return;

      if (busyRef.current && !lockAlreadyHeld) return;
      busyRef.current = true;
      setIsTransitioning(true);
      document.documentElement.setAttribute('data-wave-busy', '1');
      mainContent.setAttribute('aria-busy', 'true');

      const win = window as Window & {
        missaUI?: { applyFilters?: () => void };
        missaBorderBeam?: { mount?: () => void };
      };

      const capturedRect = options.sourceRect ?? captureRect(options.sourceEl);
      const waveType = detectWaveType(options.sourceEl, options.type ?? null);
      const palette =
        options.palette ??
        selectWavePalette(options.sourceEl, options.targetUrl, waveType);
      const sourceRect = toContainerSourceRect(capturedRect, mainContent, waveType);
      const useFadeOnly = !hasWebGL2Support() || prefersReducedMotion();

      const sanitizedCurrent = sanitizeSnapshotHtml(mainContent.innerHTML, false);
      const sanitizedNext = sanitizeSnapshotHtml(nextHtml, false);

      await new Promise<void>((resolve) => {
        finishResolverRef.current = resolve;
        const maxMs = useFadeOnly ? 420 : 1850;

        setSectionState({
          active: true,
          currentHtml: sanitizedCurrent,
          nextHtml: sanitizedNext,
          revealed: false,
          type: waveType,
          palette,
          sourceRect,
          cornerRadius: 16,
          fadeMode: useFadeOnly,
        });

        clearSafetyTimer();
        prepareWaveBeforeReveal(sectionWaveRef, () => {
          setSectionState((prev) =>
            prev.active ? { ...prev, revealed: true } : prev
          );
          safetyTimerRef.current = window.setTimeout(() => {
            finishResolverRef.current?.();
            finishResolverRef.current = null;
          }, maxMs);
        });
      });

      clearSafetyTimer();

      // Applique le nouveau DOM réel dans #main-content et remonte Border Beam
      mainContent.innerHTML = nextHtml;
      mainContent.removeAttribute('aria-busy');

      setSectionState((prev) => ({
        ...prev,
        active: false,
        nextHtml: null,
        revealed: false,
      }));

      await options.onAfterSwap?.();
      lastNonHashUrlRef.current = `${window.location.pathname}${window.location.search}`;
      win.missaUI?.applyFilters?.();
      win.missaBorderBeam?.mount?.();

      busyRef.current = false;
      setIsTransitioning(false);
      document.documentElement.removeAttribute('data-wave-busy');
    },
    [clearSafetyTimer]
  );

  /**
   * Transition complète entre deux pages/routes SSR Express/EJS.
   */
  const navigate = useCallback(
    async (rawUrl: string, options: WaveNavigateOptions = {}): Promise<void> => {
      if (!isBrowserEnv()) return;

      let targetUrl: URL;
      try {
        targetUrl = new URL(rawUrl, window.location.href);
      } catch {
        window.location.assign(rawUrl);
        return;
      }

      if (targetUrl.origin !== window.location.origin) {
        window.location.assign(targetUrl.toString());
        return;
      }

      const currentUrl = new URL(window.location.href);
      if (
        !options.replaceHistory &&
        targetUrl.pathname === currentUrl.pathname &&
        targetUrl.search === currentUrl.search
      ) {
        return;
      }

      if (options.skipWave) {
        window.location.assign(targetUrl.toString());
        return;
      }

      if (busyRef.current) {
        return;
      }

      const capturedRect = options.sourceRect ?? captureRect(options.source);
      const waveType = detectWaveType(options.source, options.type ?? null);
      const palette =
        options.palette ??
        selectWavePalette(options.source, targetUrl.pathname + targetUrl.search, waveType);
      const overlayHtml = buildOverlayBadgeHtml(options.source);

      // Ferme un éventuel tiroir mobile ou menu ouvert avant de capturer/lancer la vague
      const sidebar = document.getElementById('app-sidebar');
      const backdrop = document.getElementById('sidebar-backdrop');
      const toggle = document.querySelector('[data-drawer-toggle]');
      const notifDrawer = document.getElementById('notifications-drawer');
      sidebar?.classList.remove('is-open');
      backdrop?.classList.remove('is-open');
      toggle?.setAttribute('aria-expanded', 'false');
      notifDrawer?.classList.add('hidden');

      busyRef.current = true;
      setIsTransitioning(true);
      document.documentElement.setAttribute('data-wave-busy', '1');

      const abortController = new AbortController();
      activeFetchAbortRef.current?.abort();
      activeFetchAbortRef.current = abortController;
      const fetchTimeout = window.setTimeout(() => abortController.abort(), 8000);

      let response: Response;
      let html: string;
      let finalUrl = targetUrl;

      try {
        response = await fetch(targetUrl.toString(), {
          method: 'GET',
          credentials: 'same-origin',
          headers: {
            Accept: 'text/html,application/xhtml+xml',
            'X-Missa-Wave-Nav': '1',
          },
          signal: abortController.signal,
        });
        window.clearTimeout(fetchTimeout);

        const contentType = response.headers.get('content-type') || '';
        if (!contentType.includes('text/html') || response.status >= 500) {
          throw new Error(`HTTP_${response.status}`);
        }

        if (response.url) {
          finalUrl = new URL(response.url, window.location.origin);
        }
        html = await response.text();
      } catch {
        window.clearTimeout(fetchTimeout);
        busyRef.current = false;
        setIsTransitioning(false);
        document.documentElement.removeAttribute('data-wave-busy');
        window.location.assign(targetUrl.toString());
        return;
      }

      const parser = new DOMParser();
      const nextDoc = parser.parseFromString(html, 'text/html');
      if (!nextDoc || !nextDoc.body) {
        busyRef.current = false;
        setIsTransitioning(false);
        document.documentElement.removeAttribute('data-wave-busy');
        window.location.assign(targetUrl.toString());
        return;
      }

      // Si on reste dans le shell Dashboard / Super Admin, on garde la sidebar & header nets
      if (canUseDashboardSectionShell(nextDoc, currentUrl, finalUrl)) {
        const nextMain = nextDoc.getElementById('main-content');
        if (nextMain) {
          const scriptPaths = Array.from(nextDoc.querySelectorAll('script[src]'))
            .map((s) => s.getAttribute('src') || '')
            .filter(Boolean);

          await runSectionHtmlTransition(nextMain.innerHTML, {
            sourceEl: options.source,
            sourceRect: capturedRect,
            targetUrl: finalUrl.pathname + finalUrl.search,
            type: waveType,
            palette,
            onAfterSwap: async () => {
              if (!options.replaceHistory) {
                window.history.pushState(
                  { missaWave: true, url: finalUrl.toString() },
                  '',
                  finalUrl.toString()
                );
              }
              lastNonHashUrlRef.current = `${finalUrl.pathname}${finalUrl.search}`;
              document.title = nextDoc.title || document.title;
              syncSidebarActiveState(nextDoc, finalUrl);
              await reinitializePageModules(scriptPaths);
              window.scrollTo({ top: 0, behavior: 'auto' });
            },
          }, true);
          return;
        }
      }

      const useFadeOnly = !hasWebGL2Support() || prefersReducedMotion();
      const currentBodyHtml = sanitizeSnapshotHtml(document.body.innerHTML, true);
      const nextBodyHtml = sanitizeSnapshotHtml(nextDoc.body.innerHTML, true);
      const nextRawBodyHtml = (() => {
        const clone = nextDoc.body.cloneNode(true) as HTMLElement;
        clone.querySelectorAll('script').forEach((s) => s.remove());
        return clone.innerHTML;
      })();

      const scriptPaths = Array.from(nextDoc.querySelectorAll('script[src]'))
        .map((s) => s.getAttribute('src') || '')
        .filter(Boolean);

      const csrfMeta = nextDoc.querySelector('meta[name="csrf-token"]');
      const nextCsrf = csrfMeta?.getAttribute('content') || null;
      const nextTitle = nextDoc.title || document.title;
      const nextBodyClass = nextDoc.body.className || '';
      const currentBodyClass = document.body.className || '';
      const scrollY = window.scrollY || 0;
      const sourceRect = toContainerSourceRect(capturedRect, null, waveType);

      await new Promise<void>((resolve) => {
        finishResolverRef.current = resolve;
        const maxMs = useFadeOnly ? 380 : 1950;

        setPageState({
          visible: true,
          phase: 'animating',
          currentClassName: currentBodyClass,
          currentHtml: currentBodyHtml,
          currentScrollY: scrollY,
          nextClassName: nextBodyClass,
          nextHtml: nextBodyHtml,
          overlayHtml,
          revealed: false,
          type: waveType,
          palette,
          sourceRect,
          fadeMode: useFadeOnly,
        });

        clearSafetyTimer();
        prepareWaveBeforeReveal(pageWaveRef, () => {
          setPageState((prev) =>
            prev.visible ? { ...prev, revealed: true } : prev
          );
          safetyTimerRef.current = window.setTimeout(() => {
            finishResolverRef.current?.();
            finishResolverRef.current = null;
          }, maxMs);
        });
      });

      clearSafetyTimer();

      // Met à jour la page réelle sans flash visuel (le portail reste visible pendant le swap)
      document.title = nextTitle;
      if (nextCsrf) {
        let meta = document.querySelector('meta[name="csrf-token"]');
        if (!meta) {
          meta = document.createElement('meta');
          meta.setAttribute('name', 'csrf-token');
          document.head.appendChild(meta);
        }
        meta.setAttribute('content', nextCsrf);
      }

      document.body.className = nextBodyClass;
      document.body.innerHTML = nextRawBodyHtml;

      if (!options.replaceHistory) {
        window.history.pushState(
          { missaWave: true, url: finalUrl.toString() },
          '',
          finalUrl.toString()
        );
      }
      lastNonHashUrlRef.current = `${finalUrl.pathname}${finalUrl.search}`;

      if (finalUrl.hash) {
        const targetId = finalUrl.hash.slice(1);
        const anchorEl = document.getElementById(targetId);
        if (anchorEl) {
          anchorEl.scrollIntoView({ behavior: 'auto' });
        } else {
          window.scrollTo({ top: 0, behavior: 'auto' });
        }
      } else {
        window.scrollTo({ top: 0, behavior: 'auto' });
      }

      await reinitializePageModules(scriptPaths);

      setPageState((prev) => ({
        ...prev,
        visible: false,
        revealed: false,
        nextHtml: '',
        currentHtml: '',
        overlayHtml: null,
      }));

      busyRef.current = false;
      setIsTransitioning(false);
      document.documentElement.removeAttribute('data-wave-busy');
    },
    [clearSafetyTimer, runSectionHtmlTransition, syncSidebarActiveState]
  );

  // Expose l'API globale pour dashboard-nav.js et les navigations programmées
  useEffect(() => {
    collectInitiallyLoadedScripts();

    const win = window as Window & {
      missaWave?: {
        navigate: (url: string, options?: WaveNavigateOptions) => Promise<void>;
        transitionSection: (
          nextHtml: string,
          options: {
            sourceEl?: Element | null;
            sourceRect?: DOMRect | null;
            targetUrl?: string;
            type?: WaveType;
            palette?: PaletteName;
            onAfterSwap?: () => void | Promise<void>;
          }
        ) => Promise<void>;
        isTransitioning: () => boolean;
        detectWaveType: typeof detectWaveType;
        selectWavePalette: typeof selectWavePalette;
      };
    };

    win.missaWave = {
      navigate,
      transitionSection: runSectionHtmlTransition,
      isTransitioning: () => busyRef.current,
      detectWaveType,
      selectWavePalette,
    };

    const handleDocumentClick = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;

      const anchor = target.closest('a[href]');
      if (!(anchor instanceof HTMLAnchorElement)) return;

      if (!shouldInterceptAnchor(anchor, event)) {
        try {
          const parsed = new URL(anchor.href, window.location.href);
          const current = new URL(window.location.href);
          if (
            !event.defaultPrevented &&
            event.button === 0 &&
            !event.metaKey &&
            !event.ctrlKey &&
            !event.shiftKey &&
            !event.altKey &&
            !anchor.hasAttribute('download') &&
            (!anchor.target || anchor.target.toLowerCase() === '_self') &&
            !anchor.matches('#sidebar-nav .nav-link[data-refresh-url]') &&
            parsed.origin === current.origin &&
            parsed.pathname === current.pathname &&
            parsed.search === current.search &&
            !parsed.hash
          ) {
            event.preventDefault();
          }
        } catch {
          // ignore
        }
        return;
      }

      event.preventDefault();
      if (busyRef.current) return;

      void navigate(anchor.href, { source: anchor });
    };

    const handlePopState = () => {
      const url = new URL(window.location.href);
      const nextNonHash = `${url.pathname}${url.search}`;
      if (nextNonHash === lastNonHashUrlRef.current) {
        return;
      }
      lastNonHashUrlRef.current = nextNonHash;
      const section = url.searchParams.get('section');
      const sidebarNav = document.getElementById('sidebar-nav');
      if (
        url.pathname === '/page/tableau_bords' &&
        sidebarNav &&
        section
      ) {
        const link = sidebarNav.querySelector<HTMLElement>(
          `.nav-link[data-section="${section}"]`
        );
        if (link) {
          const refreshUrl = link.getAttribute('data-refresh-url');
          if (refreshUrl) {
            fetch(refreshUrl, {
              headers: { 'X-Requested-With': 'XMLHttpRequest' },
            })
              .then((r) => (r.ok ? r.text() : Promise.reject()))
              .then((html) =>
                runSectionHtmlTransition(html, {
                  sourceEl: link,
                  targetUrl: url.pathname + url.search,
                  type: 'horizontal',
                  onAfterSwap: () => {
                    sidebarNav.querySelectorAll('.nav-link').forEach((btn) => {
                      btn.classList.remove('active');
                      btn.removeAttribute('aria-current');
                    });
                    link.classList.add('active');
                    link.setAttribute('aria-current', 'page');
                  },
                })
              )
              .catch(() => {
                window.location.reload();
              });
            return;
          }
        }
      }

      void navigate(window.location.href, {
        replaceHistory: true,
        type: 'center',
        palette: 'ocean',
      });
    };

    document.addEventListener('click', handleDocumentClick);
    window.addEventListener('popstate', handlePopState);

    return () => {
      document.removeEventListener('click', handleDocumentClick);
      window.removeEventListener('popstate', handlePopState);
      activeFetchAbortRef.current?.abort();
      clearSafetyTimer();
    };
  }, [clearSafetyTimer, navigate, runSectionHtmlTransition]);

  const handleSectionFinish = useCallback((revealed: boolean) => {
    if (revealed && finishResolverRef.current) {
      const resolve = finishResolverRef.current;
      finishResolverRef.current = null;
      resolve();
    }
  }, []);

  const handlePageFinish = useCallback((revealed: boolean) => {
    if (revealed && finishResolverRef.current) {
      const resolve = finishResolverRef.current;
      finishResolverRef.current = null;
      resolve();
    }
  }, []);

  // Synchronise le conteneur de section dans #main-content uniquement pendant la transition
  const mainContentEl = isBrowserEnv()
    ? document.getElementById('main-content')
    : null;

  const sectionWaveStyle = useMemo(
    () =>
      getWaveStyleForType(
        sectionState.type,
        sectionState.palette,
        'section'
      ),
    [sectionState.type, sectionState.palette]
  );

  const pageWaveStyle = useMemo(
    () => getWaveStyleForType(pageState.type, pageState.palette, 'page'),
    [pageState.type, pageState.palette]
  );

  const contextValue = useMemo<WaveTransitionContextValue>(
    () => ({
      isTransitioning,
      webglAvailable,
      reducedMotion,
      navigate,
    }),
    [isTransitioning, webglAvailable, reducedMotion, navigate]
  );

  return (
    <WaveTransitionContext.Provider value={contextValue}>
      {children}

      {/* Transition de section intra-dashboard (#main-content) */}
      {sectionState.active && mainContentEl ? (
        <SectionOverlayHost
          targetMain={mainContentEl}
          state={sectionState}
          waveRef={sectionWaveRef}
          waveStyle={sectionWaveStyle}
          onFinish={handleSectionFinish}
        />
      ) : null}

      {/* Transition complète entre routes SSR Express/EJS */}
      {pageState.visible ? (
        <div
          id="missa-wave-portal"
          data-dw-host="page"
          data-dw-skip=""
          data-wave-type={pageState.type}
          data-wave-palette={pageState.palette}
          data-wave-fallback={pageState.fadeMode ? 'fade' : 'webgl2'}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 9990,
            backgroundColor: '#080b12',
            overflow: 'hidden',
            pointerEvents: 'auto',
          }}
        >
          <DistortionWave
            ref={pageWaveRef}
            revealed={pageState.revealed}
            type={pageState.type}
            source={pageState.sourceRect}
            palette={pageState.palette}
            waveStyle={pageWaveStyle}
            cornerRadius={0}
            live={false}
            prewarm={false}
            resolution={getSafeResolution('page')}
            reducedMotion={pageState.fadeMode ? 'always' : 'system'}
            onFinish={handlePageFinish}
            style={{
              width: '100%',
              height: '100%',
              backgroundColor: '#080b12',
            }}
            revealedContent={
              <div
                className={`dw-view-layer dw-view-revealed ${pageState.nextClassName}`}
                style={{
                  minHeight: '100vh',
                  width: '100%',
                  backgroundColor: '#080b12',
                }}
                dangerouslySetInnerHTML={{ __html: pageState.nextHtml }}
              />
            }
            overlay={
              pageState.overlayHtml ? (
                <div
                  className="dw-overlay-chrome"
                  dangerouslySetInnerHTML={{ __html: pageState.overlayHtml }}
                />
              ) : undefined
            }
          >
            <div
              className={`dw-view-layer dw-view-current ${pageState.currentClassName}`}
              style={{
                minHeight: '100vh',
                width: '100%',
                backgroundColor: '#080b12',
                transform:
                  pageState.currentScrollY > 0
                    ? `translateY(-${pageState.currentScrollY}px)`
                    : undefined,
              }}
              dangerouslySetInnerHTML={{ __html: pageState.currentHtml }}
            />
          </DistortionWave>
        </div>
      ) : null}
    </WaveTransitionContext.Provider>
  );
};

interface SectionOverlayHostProps {
  targetMain: HTMLElement;
  state: SectionTransitionState;
  waveRef: React.MutableRefObject<DistortionWaveHandle | null>;
  waveStyle: ReturnType<typeof getWaveStyleForType>;
  onFinish: (revealed: boolean) => void;
}

const SectionOverlayHost: React.FC<SectionOverlayHostProps> = ({
  targetMain,
  state,
  waveRef,
  waveStyle,
  onFinish,
}) => {
  const rect = targetMain.getBoundingClientRect();

  return (
    <div
      id="missa-section-wave-stage"
      data-dw-host="section"
      data-dw-skip=""
      data-wave-type={state.type}
      data-wave-palette={state.palette}
      data-wave-fallback={state.fadeMode ? 'fade' : 'webgl2'}
      style={{
        position: 'fixed',
        left: `${rect.left}px`,
        top: `${rect.top}px`,
        width: `${rect.width}px`,
        height: `${Math.max(rect.height, window.innerHeight - rect.top)}px`,
        zIndex: 35,
        borderRadius: `${state.cornerRadius}px`,
        overflow: 'hidden',
        backgroundColor: '#0d111b',
        pointerEvents: 'none',
      }}
    >
      <DistortionWave
        ref={waveRef}
        revealed={state.revealed}
        type={state.type}
        source={state.sourceRect}
        palette={state.palette}
        waveStyle={waveStyle}
        cornerRadius={state.cornerRadius}
        live={false}
        prewarm={false}
        resolution={getSafeResolution('section')}
        reducedMotion={state.fadeMode ? 'always' : 'system'}
        onFinish={onFinish}
        style={{
          width: '100%',
          height: '100%',
          borderRadius: `${state.cornerRadius}px`,
          backgroundColor: '#0d111b',
        }}
        revealedContent={
          <div
            className="dw-section-layer"
            style={{
              width: '100%',
              minHeight: '100%',
              backgroundColor: '#0d111b',
            }}
            dangerouslySetInnerHTML={{ __html: state.nextHtml || '' }}
          />
        }
      >
        <div
          className="dw-section-layer"
          style={{
            width: '100%',
            minHeight: '100%',
            backgroundColor: '#0d111b',
          }}
          dangerouslySetInnerHTML={{ __html: state.currentHtml }}
        />
      </DistortionWave>
    </div>
  );
};

export const DistortionNavigation = WaveTransitionProvider;
