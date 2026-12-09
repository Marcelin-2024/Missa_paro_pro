import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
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
  detectValidationWaveType,
  getSafeResolution,
  getValidationWaveStyle,
  hasWebGL2Support,
  prefersReducedMotion,
  resolveValidatedFormRule,
  selectValidationPalette,
  toViewportSourceRect,
  type ValidatedFormRule,
  type ValidationActionKind,
} from '../transitions/validationTransitionConfig.js';

export interface ConfirmedDomTransitionOptions {
  currentHtml: string;
  nextHtml: string;
  sourceEl?: Element | null;
  sourceRect?: DOMRect | null;
  actionKind: ValidationActionKind;
  waveType?: WaveType;
  palette?: PaletteName;
  preserveScroll?: boolean;
  onApplyDom: () => void;
}

export interface ValidationTransitionContextValue {
  isTransitioning: boolean;
  submitValidatedForm: (
    form: HTMLFormElement,
    rule: ValidatedFormRule,
    submitter?: HTMLElement | null
  ) => Promise<void>;
  confirmNavigate: (
    url: string,
    options?: {
      sourceEl?: Element | null;
      sourceRect?: DOMRect | null;
      actionKind?: ValidationActionKind;
      waveType?: WaveType;
      palette?: PaletteName;
      pushHistory?: boolean;
    }
  ) => Promise<void>;
  runConfirmedDomTransition: (
    options: ConfirmedDomTransitionOptions
  ) => Promise<void>;
}

interface ActiveTransitionState {
  id: number;
  actionKind: ValidationActionKind;
  currentHtml: string;
  nextHtml: string;
  currentBodyClass: string;
  nextBodyClass: string;
  scrollY: number;
  targetScrollY: number;
  sourceRect: Rect;
  waveType: WaveType;
  palette: PaletteName;
  onCommitDom: () => void;
  onSettled: () => void;
}

const ValidationTransitionContext =
  createContext<ValidationTransitionContextValue | null>(null);

export function useValidationTransition(): ValidationTransitionContextValue | null {
  return useContext(ValidationTransitionContext);
}

function nextAnimationFrame(): Promise<void> {
  return new Promise((resolve) => {
    window.requestAnimationFrame(() => resolve());
  });
}

function syncFormControlStates(sourceRoot: Element, cloneRoot: Element): void {
  const srcInputs = sourceRoot.querySelectorAll('input, textarea, select');
  const dstInputs = cloneRoot.querySelectorAll('input, textarea, select');
  const len = Math.min(srcInputs.length, dstInputs.length);

  for (let i = 0; i < len; i += 1) {
    const src = srcInputs[i];
    const dst = dstInputs[i];
    if (src instanceof HTMLInputElement && dst instanceof HTMLInputElement) {
      if (src.type === 'checkbox' || src.type === 'radio') {
        if (src.checked) {
          dst.setAttribute('checked', 'checked');
        } else {
          dst.removeAttribute('checked');
        }
      } else if (src.type !== 'file') {
        dst.setAttribute('value', src.value);
      }
    } else if (
      src instanceof HTMLTextAreaElement &&
      dst instanceof HTMLTextAreaElement
    ) {
      dst.textContent = src.value;
    } else if (
      src instanceof HTMLSelectElement &&
      dst instanceof HTMLSelectElement
    ) {
      const selectedIdx = src.selectedIndex;
      Array.from(dst.options).forEach((opt, idx) => {
        if (idx === selectedIdx) {
          opt.setAttribute('selected', 'selected');
        } else {
          opt.removeAttribute('selected');
        }
      });
    }
  }
}

const imageDataUrlCache = new Map<string, string>();
const imageDataUrlInflight = new Map<string, Promise<string | null>>();

function getCachedImageDataUrl(srcAttr: string | null): string | null {
  if (!srcAttr || srcAttr.startsWith('data:')) return srcAttr;
  try {
    const abs = new URL(srcAttr, window.location.origin).href;
    return imageDataUrlCache.get(abs) ?? null;
  } catch {
    return null;
  }
}

function cacheImageElementToDataUrl(img: HTMLImageElement): Promise<string | null> {
  const srcAttr = img.getAttribute('src') || '';
  if (!srcAttr || srcAttr === '#' || srcAttr.startsWith('data:')) {
    return Promise.resolve(srcAttr.startsWith('data:') ? srcAttr : null);
  }
  const abs = img.currentSrc || img.src;
  if (!abs || abs.startsWith('data:') || /\.svg(?:[?#]|$)/i.test(abs)) {
    return Promise.resolve(null);
  }
  const existing = imageDataUrlCache.get(abs);
  if (existing) return Promise.resolve(existing);
  const inflight = imageDataUrlInflight.get(abs);
  if (inflight) return inflight;

  const task = (async () => {
    try {
      if (!img.complete) {
        await img.decode().catch(() => {});
      }
      if (!img.naturalWidth || !img.naturalHeight) return null;
      const maxDim = 192;
      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.max(1, Math.round(img.naturalWidth * scale));
      const h = Math.max(1, Math.round(img.naturalHeight * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return null;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'medium';
      ctx.drawImage(img, 0, 0, w, h);
      const dataUrl = canvas.toDataURL('image/png');
      imageDataUrlCache.set(abs, dataUrl);
      return dataUrl;
    } catch {
      return null;
    } finally {
      imageDataUrlInflight.delete(abs);
    }
  })();

  imageDataUrlInflight.set(abs, task);
  return task;
}

async function ensureImagesCachedInDocument(root: Element): Promise<void> {
  const imgs = Array.from(root.querySelectorAll('img'));
  await Promise.all(
    imgs.map(async (img) => {
      const src = img.getAttribute('src');
      if (!src || src === '#' || src.startsWith('data:') || /\.svg(?:[?#]|$)/i.test(src)) {
        return;
      }
      const cached = getCachedImageDataUrl(src);
      if (cached) {
        img.setAttribute('src', cached);
        return;
      }
      const dataUrl = await cacheImageElementToDataUrl(img);
      if (dataUrl) {
        img.setAttribute('src', dataUrl);
      }
    })
  );
}

function applyCachedImagesToFragment(root: Element): void {
  root.querySelectorAll('img').forEach((img) => {
    const cached = getCachedImageDataUrl(img.getAttribute('src'));
    if (cached) {
      img.setAttribute('src', cached);
    }
  });
}

function stripExecutableAndPortalNodes(root: Element): void {
  root
    .querySelectorAll(
      'script:not([type="application/json"]), #missa-wave-root, #missa-wave-portal'
    )
    .forEach((node) => node.remove());
}

function restoreLoadingButtonsOnClone(cloneRoot: Element): void {
  cloneRoot
    .querySelectorAll<HTMLButtonElement>('button[data-original-label].is-loading')
    .forEach((btn) => {
      btn.classList.remove('is-loading');
      btn.disabled = false;
      if (btn.dataset.originalLabel) {
        btn.textContent = btn.dataset.originalLabel;
      }
    });
}

export function serializeBodyCloneForSnapshot(
  bodyEl: HTMLElement,
  syncLiveValues = false
): string {
  const clone = bodyEl.cloneNode(true) as HTMLElement;
  if (syncLiveValues) {
    syncFormControlStates(bodyEl, clone);
    restoreLoadingButtonsOnClone(clone);
  }
  stripExecutableAndPortalNodes(clone);
  return clone.innerHTML;
}

function populateElementFromSanitizedHtml(
  target: HTMLElement,
  html: string,
  useCachedImages = false
): void {
  const parser = new DOMParser();
  const parsed = parser.parseFromString(
    `<body>${html}</body>`,
    'text/html'
  );
  stripExecutableAndPortalNodes(parsed.body);
  if (useCachedImages) {
    applyCachedImagesToFragment(parsed.body);
  }
  const importedNodes = Array.from(parsed.body.childNodes).map((node) =>
    document.importNode(node, true)
  );
  target.replaceChildren(...importedNodes);
}

function syncHeadMetadata(nextDoc: Document): void {
  if (nextDoc.title) {
    document.title = nextDoc.title;
  }

  const nextCsrf = nextDoc.head.querySelector('meta[name="csrf-token"]');
  if (nextCsrf) {
    let curCsrf = document.head.querySelector('meta[name="csrf-token"]');
    if (!curCsrf) {
      curCsrf = document.createElement('meta');
      curCsrf.setAttribute('name', 'csrf-token');
      document.head.appendChild(curCsrf);
    }
    curCsrf.setAttribute('content', nextCsrf.getAttribute('content') || '');
  }
}

function syncBodyAttributes(nextBody: HTMLElement): void {
  document.body.className = nextBody.className;
  for (const attr of Array.from(document.body.attributes)) {
    if (attr.name.startsWith('data-')) {
      document.body.removeAttribute(attr.name);
    }
  }
  for (const attr of Array.from(nextBody.attributes)) {
    if (attr.name.startsWith('data-')) {
      document.body.setAttribute(attr.name, attr.value);
    }
  }
}

function reinitializePageModules(): void {
  const win = window as Window & {
    missaBorderBeam?: { mount?: () => void };
    missaUI?: {
      applyFilters?: () => void;
      checkSessionWarning?: () => void;
    };
    missaInitEcclesiasticalSelector?: () => void;
    missaInitPaymentsCheckout?: () => void;
    missaInitDashboardNav?: () => void;
  };

  win.missaBorderBeam?.mount?.();
  win.missaUI?.applyFilters?.();
  win.missaUI?.checkSessionWarning?.();
  win.missaInitEcclesiasticalSelector?.();
  win.missaInitPaymentsCheckout?.();
  win.missaInitDashboardNav?.();
}

const loadedPageScriptPaths = new Set<string>();

function syncPageScripts(nextDoc: Document): void {
  if (loadedPageScriptPaths.size === 0) {
    Array.from(document.scripts).forEach((s) => {
      if (!s.src) return;
      try {
        loadedPageScriptPaths.add(new URL(s.src, window.location.origin).pathname);
      } catch {
        // ignore
      }
    });
  }

  const nextScripts = Array.from(nextDoc.querySelectorAll('script[src]'));
  for (const scriptEl of nextScripts) {
    const rawSrc = scriptEl.getAttribute('src');
    if (!rawSrc) continue;
    let parsed: URL;
    try {
      parsed = new URL(rawSrc, window.location.origin);
    } catch {
      continue;
    }
    if (parsed.origin !== window.location.origin) continue;
    if (parsed.pathname === '/static/js/border-beam.js') continue;
    if (loadedPageScriptPaths.has(parsed.pathname)) continue;

    loadedPageScriptPaths.add(parsed.pathname);
    const injected = document.createElement('script');
    injected.src = parsed.pathname + parsed.search;
    injected.async = false;
    const typeAttr = scriptEl.getAttribute('type');
    if (typeAttr) {
      injected.type = typeAttr;
    }
    document.body.appendChild(injected);
  }
}

function commitFetchedDocument(
  nextDoc: Document,
  finalUrl: URL,
  pushHistory: boolean
): void {
  syncHeadMetadata(nextDoc);
  const nextBody = nextDoc.body;
  const sanitizedNextHtml = serializeBodyCloneForSnapshot(nextBody, false);

  syncBodyAttributes(nextBody);
  populateElementFromSanitizedHtml(document.body, sanitizedNextHtml);

  const targetHref = `${finalUrl.pathname}${finalUrl.search}${finalUrl.hash}`;
  const currentHref = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (pushHistory && targetHref !== currentHref) {
    window.history.pushState({ missaValidated: true }, '', targetHref);
  } else if (targetHref !== currentHref) {
    window.history.replaceState({ missaValidated: true }, '', targetHref);
  }

  window.scrollTo(0, 0);
  syncPageScripts(nextDoc);
  reinitializePageModules();
}

function restoreSubmitButton(submitter: HTMLElement | null): void {
  if (!(submitter instanceof HTMLButtonElement)) return;
  submitter.classList.remove('is-loading');
  submitter.disabled = false;
  if (submitter.dataset.originalLabel) {
    submitter.textContent = submitter.dataset.originalLabel;
  }
}

function setSubmitButtonLoading(submitter: HTMLElement | null): void {
  if (!(submitter instanceof HTMLButtonElement)) return;
  if (!submitter.dataset.originalLabel) {
    submitter.dataset.originalLabel = submitter.textContent?.trim() || '';
  }
  submitter.classList.add('is-loading');
  submitter.disabled = true;
}

interface SnapshotViewLayerProps {
  html: string;
  bodyClass: string;
  variantClass: string;
  scrollY: number;
}

function SnapshotViewLayer({
  html,
  bodyClass,
  variantClass,
  scrollY,
}: SnapshotViewLayerProps): React.ReactElement {
  const scrollHostRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    const host = scrollHostRef.current;
    if (!host) return;
    populateElementFromSanitizedHtml(host, html, true);
    return () => {
      host.replaceChildren();
    };
  }, [html]);

  return (
    <div className={`dw-view-layer ${variantClass} ${bodyClass}`.trim()}>
      <div
        ref={scrollHostRef}
        className="dw-view-scroll"
        style={scrollY > 0 ? { transform: `translateY(-${scrollY}px)` } : undefined}
      />
    </div>
  );
}

export const ConfirmationWave = DistortionWave;

export function ValidationTransitionProvider(): React.ReactElement {
  const [activeTransition, setActiveTransition] =
    useState<ActiveTransitionState | null>(null);
  const [phase, setPhase] = useState<'idle' | 'preparing' | 'animating'>('idle');

  const waveRef = useRef<DistortionWaveHandle | null>(null);
  const transitionIdRef = useRef(0);
  const busyRef = useRef(false);
  const finishedIdRef = useRef<number | null>(null);
  const failsafeTimerRef = useRef<number | null>(null);

  const clearFailsafeTimer = useCallback(() => {
    if (failsafeTimerRef.current !== null) {
      window.clearTimeout(failsafeTimerRef.current);
      failsafeTimerRef.current = null;
    }
  }, []);

  const launchSynchronizedWave = useCallback(
    (params: {
      actionKind: ValidationActionKind;
      currentHtml: string;
      nextHtml: string;
      currentBodyClass: string;
      nextBodyClass: string;
      scrollY: number;
      targetScrollY: number;
      sourceEl?: Element | null;
      sourceRect?: DOMRect | null;
      waveType?: WaveType;
      palette?: PaletteName;
      onCommitDom: () => void;
    }): Promise<void> => {
      return new Promise((resolve) => {
        const waveType = detectValidationWaveType(params.sourceEl, params.waveType);
        const palette =
          params.palette ??
          selectValidationPalette(params.actionKind, params.sourceEl);
        const rawRect = params.sourceRect ?? captureRect(params.sourceEl);
        const sourceRect = toViewportSourceRect(rawRect, waveType);

        const nextId = ++transitionIdRef.current;
        finishedIdRef.current = null;
        busyRef.current = true;
        document.documentElement.dataset.waveBusy = '1';

        waveRef.current?.reset();
        setPhase('preparing');
        setActiveTransition({
          id: nextId,
          actionKind: params.actionKind,
          currentHtml: params.currentHtml,
          nextHtml: params.nextHtml,
          currentBodyClass: params.currentBodyClass,
          nextBodyClass: params.nextBodyClass,
          scrollY: params.scrollY,
          targetScrollY: params.targetScrollY,
          sourceRect,
          waveType,
          palette,
          onCommitDom: params.onCommitDom,
          onSettled: resolve,
        });
      });
    },
    []
  );

  const completeAndUnmount = useCallback(
    async (transition: ActiveTransitionState) => {
      if (finishedIdRef.current === transition.id) return;
      finishedIdRef.current = transition.id;
      clearFailsafeTimer();

      try {
        transition.onCommitDom();
      } finally {
        await Promise.race([
          nextAnimationFrame(),
          new Promise<void>((resolve) => window.setTimeout(resolve, 48)),
        ]);
        waveRef.current?.reset();
        busyRef.current = false;
        delete document.documentElement.dataset.waveBusy;
        setActiveTransition((current) =>
          current && current.id === transition.id ? null : current
        );
        setPhase('idle');
        transition.onSettled();
      }
    },
    [clearFailsafeTimer]
  );

  const handleWaveFinish = useCallback(
    (isRevealed: boolean) => {
      if (!isRevealed || !activeTransition) return;
      void completeAndUnmount(activeTransition);
    },
    [activeTransition, completeAndUnmount]
  );

  useEffect(() => {
    if (!activeTransition) return;

    let cancelled = false;
    const transitionSnapshot = activeTransition;

    const isStale = () =>
      cancelled ||
      finishedIdRef.current === transitionSnapshot.id ||
      transitionIdRef.current !== transitionSnapshot.id;

    clearFailsafeTimer();
    failsafeTimerRef.current = window.setTimeout(() => {
      if (!isStale()) {
        void completeAndUnmount(transitionSnapshot);
      }
    }, 25000);

    const runSequence = async () => {
      await nextAnimationFrame();
      await nextAnimationFrame();
      if (isStale()) return;

      const portalEl = document.getElementById('missa-wave-portal');
      if (portalEl) {
        await ensureImagesCachedInDocument(portalEl);
      }
      if (isStale()) return;

      const handle = waveRef.current;
      if (handle && hasWebGL2Support() && !prefersReducedMotion()) {
        try {
          await handle.prepare();
        } catch {
          // Si la capture snapshot échoue, DistortionWave joue son fondu proprement
        }
      }

      await nextAnimationFrame();
      if (isStale()) return;

      clearFailsafeTimer();
      failsafeTimerRef.current = window.setTimeout(() => {
        if (!isStale()) {
          void completeAndUnmount(transitionSnapshot);
        }
      }, 4500);

      setPhase('animating');
      waveRef.current?.play({ source: transitionSnapshot.sourceRect });
    };

    void runSequence();

    return () => {
      cancelled = true;
      clearFailsafeTimer();
    };
  }, [activeTransition, clearFailsafeTimer, completeAndUnmount]);

  const submitValidatedForm = useCallback(
    async (
      form: HTMLFormElement,
      rule: ValidatedFormRule,
      submitter?: HTMLElement | null
    ): Promise<void> => {
      if (busyRef.current) return;

      const sourceButton =
        submitter ??
        (form.querySelector('button[type="submit"], input[type="submit"]') as
          | HTMLElement
          | null);
      const sourceRect = captureRect(sourceButton ?? form);
      const currentBodyClass = document.body.className;
      const currentScrollY = window.scrollY;
      const currentHtml = serializeBodyCloneForSnapshot(document.body, true);

      setSubmitButtonLoading(sourceButton);
      busyRef.current = true;
      document.documentElement.dataset.waveBusy = '1';

      try {
        const actionUrl = new URL(
          form.getAttribute('action') || window.location.href,
          window.location.origin
        );
        const formData = new FormData(form);
        const isMultipart =
          (form.enctype || '').toLowerCase() === 'multipart/form-data' ||
          Boolean(form.querySelector('input[type="file"]'));

        let bodyPayload: BodyInit;
        if (isMultipart) {
          bodyPayload = formData;
        } else {
          const urlParams = new URLSearchParams();
          formData.forEach((value, key) => {
            if (typeof value === 'string') {
              urlParams.append(key, value);
            }
          });
          bodyPayload = urlParams;
        }

        const response = await fetch(actionUrl.toString(), {
          method: 'POST',
          body: bodyPayload,
          credentials: 'include',
          redirect: 'follow',
          headers: {
            Accept: 'text/html,application/xhtml+xml',
          },
        });

        const htmlText = await response.text();
        const finalUrl = new URL(
          response.url || actionUrl.toString(),
          window.location.origin
        );
        const parser = new DOMParser();
        const nextDoc = parser.parseFromString(htmlText, 'text/html');
        const validated = rule.isSuccess(response, finalUrl, nextDoc);

        if (!validated) {
          // Échec de validation ou erreur serveur : AUCUNE Distortion Wave
          busyRef.current = false;
          delete document.documentElement.dataset.waveBusy;
          commitFetchedDocument(nextDoc, finalUrl, false);
          return;
        }

        const nextHtml = serializeBodyCloneForSnapshot(nextDoc.body, false);
        const nextBodyClass = nextDoc.body.className;

        await launchSynchronizedWave({
          actionKind: rule.kind,
          currentHtml,
          nextHtml,
          currentBodyClass,
          nextBodyClass,
          scrollY: currentScrollY,
          targetScrollY: 0,
          sourceEl: sourceButton ?? form,
          sourceRect,
          onCommitDom: () => {
            commitFetchedDocument(
              nextDoc,
              finalUrl,
              rule.pushHistoryOnSuccess !== false
            );
          },
        });
      } catch {
        busyRef.current = false;
        delete document.documentElement.dataset.waveBusy;
        restoreSubmitButton(sourceButton);
        form.submit();
      }
    },
    [launchSynchronizedWave]
  );

  const confirmNavigate = useCallback(
    async (
      url: string,
      options?: {
        sourceEl?: Element | null;
        sourceRect?: DOMRect | null;
        actionKind?: ValidationActionKind;
        waveType?: WaveType;
        palette?: PaletteName;
        pushHistory?: boolean;
      }
    ): Promise<void> => {
      if (busyRef.current) return;

      const parsedUrl = new URL(url, window.location.origin);
      if (parsedUrl.origin !== window.location.origin) {
        window.location.href = url;
        return;
      }

      const sourceEl = options?.sourceEl ?? null;
      const sourceRect = options?.sourceRect ?? captureRect(sourceEl);
      const currentBodyClass = document.body.className;
      const currentScrollY = window.scrollY;
      const currentHtml = serializeBodyCloneForSnapshot(document.body, true);

      busyRef.current = true;
      document.documentElement.dataset.waveBusy = '1';

      try {
        const response = await fetch(parsedUrl.toString(), {
          method: 'GET',
          credentials: 'include',
          redirect: 'follow',
          headers: {
            Accept: 'text/html,application/xhtml+xml',
          },
        });

        if (!response.ok) {
          busyRef.current = false;
          delete document.documentElement.dataset.waveBusy;
          window.location.href = parsedUrl.toString();
          return;
        }

        const htmlText = await response.text();
        const finalUrl = new URL(
          response.url || parsedUrl.toString(),
          window.location.origin
        );
        const parser = new DOMParser();
        const nextDoc = parser.parseFromString(htmlText, 'text/html');
        const nextHtml = serializeBodyCloneForSnapshot(nextDoc.body, false);
        const nextBodyClass = nextDoc.body.className;

        await launchSynchronizedWave({
          actionKind: options?.actionKind ?? 'auth_verify_access',
          currentHtml,
          nextHtml,
          currentBodyClass,
          nextBodyClass,
          scrollY: currentScrollY,
          targetScrollY: 0,
          sourceEl,
          sourceRect,
          waveType: options?.waveType,
          palette: options?.palette,
          onCommitDom: () => {
            commitFetchedDocument(
              nextDoc,
              finalUrl,
              options?.pushHistory !== false
            );
          },
        });
      } catch {
        busyRef.current = false;
        delete document.documentElement.dataset.waveBusy;
        window.location.href = parsedUrl.toString();
      }
    },
    [launchSynchronizedWave]
  );

  const runConfirmedDomTransition = useCallback(
    async (options: ConfirmedDomTransitionOptions): Promise<void> => {
      if (busyRef.current) {
        options.onApplyDom();
        return;
      }

      const currentScrollY = window.scrollY;
      const bodyClass = document.body.className;
      await launchSynchronizedWave({
        actionKind: options.actionKind,
        currentHtml: options.currentHtml,
        nextHtml: options.nextHtml,
        currentBodyClass: bodyClass,
        nextBodyClass: bodyClass,
        scrollY: currentScrollY,
        targetScrollY: options.preserveScroll ? currentScrollY : 0,
        sourceEl: options.sourceEl,
        sourceRect: options.sourceRect,
        waveType: options.waveType,
        palette: options.palette,
        onCommitDom: () => {
          options.onApplyDom();
          reinitializePageModules();
          if (!options.preserveScroll) {
            window.scrollTo({ top: 0, behavior: 'auto' });
          }
        },
      });
    },
    [launchSynchronizedWave]
  );

  // Interception STRICTEMENT limitée aux validations/confirmations métier
  useEffect(() => {
    const onDocumentClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

      const target = event.target;
      if (!(target instanceof Element)) return;

      const confirmAnchor = target.closest(
        'a[data-verify-session-link], a[data-wave-confirm]'
      );
      if (!(confirmAnchor instanceof HTMLAnchorElement)) return;

      const href = confirmAnchor.getAttribute('href');
      if (!href || href.startsWith('#') || confirmAnchor.target === '_blank') {
        return;
      }

      event.preventDefault();
      const attrAction = confirmAnchor.dataset.waveAction as
        | ValidationActionKind
        | undefined;
      void confirmNavigate(confirmAnchor.href, {
        sourceEl: confirmAnchor,
        sourceRect: captureRect(confirmAnchor),
        actionKind: attrAction || 'auth_verify_access',
      });
    };

    const onDocumentSubmit = (event: SubmitEvent) => {
      if (event.defaultPrevented) return;
      const form = event.target;
      if (!(form instanceof HTMLFormElement)) return;

      const rule = resolveValidatedFormRule(form);
      if (!rule) return;

      event.preventDefault();
      const submitter =
        event.submitter instanceof HTMLElement
          ? event.submitter
          : (form.querySelector('button[type="submit"]') as HTMLElement | null);
      void submitValidatedForm(form, rule, submitter);
    };

    document.addEventListener('click', onDocumentClick);
    document.addEventListener('submit', onDocumentSubmit);

    return () => {
      document.removeEventListener('click', onDocumentClick);
      document.removeEventListener('submit', onDocumentSubmit);
    };
  }, [confirmNavigate, submitValidatedForm]);

  const contextValue = useMemo<ValidationTransitionContextValue>(
    () => ({
      isTransitioning: activeTransition !== null,
      submitValidatedForm,
      confirmNavigate,
      runConfirmedDomTransition,
    }),
    [
      activeTransition,
      confirmNavigate,
      runConfirmedDomTransition,
      submitValidatedForm,
    ]
  );

  useEffect(() => {
    const win = window as Window & {
      missaValidationWave?: {
        submitForm: (
          form: HTMLFormElement,
          submitter?: HTMLElement | null
        ) => Promise<void>;
        confirmNavigate: ValidationTransitionContextValue['confirmNavigate'];
        runConfirmedDomTransition: ValidationTransitionContextValue['runConfirmedDomTransition'];
        isTransitioning: () => boolean;
      };
    };

    win.missaValidationWave = {
      submitForm: async (form, submitter) => {
        const rule = resolveValidatedFormRule(form);
        if (!rule) {
          form.submit();
          return;
        }
        await submitValidatedForm(form, rule, submitter);
      },
      confirmNavigate,
      runConfirmedDomTransition,
      isTransitioning: () => busyRef.current,
    };

    return () => {
      delete win.missaValidationWave;
    };
  }, [confirmNavigate, runConfirmedDomTransition, submitValidatedForm]);

  // Pré-cache léger du logo en arrière-plan pour des captures instantanées
  useEffect(() => {
    const prewarm = () => {
      document.querySelectorAll<HTMLImageElement>('img[src*="logomissaparo"]').forEach((img) => {
        void cacheImageElementToDataUrl(img);
      });
    };
    const w = window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number };
    if (typeof w.requestIdleCallback === 'function') {
      w.requestIdleCallback(prewarm, { timeout: 1500 });
    } else {
      window.setTimeout(prewarm, 300);
    }
  }, []);

  const waveType = activeTransition ? activeTransition.waveType : 'vertical';
  const palette = activeTransition ? activeTransition.palette : 'colorful';
  const waveStyle = useMemo(
    () => getValidationWaveStyle(waveType, palette),
    [waveType, palette]
  );
  const resolution = getSafeResolution();

  return (
    <ValidationTransitionContext.Provider value={contextValue}>
      <div
        id="missa-wave-portal"
        className={activeTransition ? 'is-active' : 'is-idle'}
        data-wave-phase={phase}
        data-wave-action={activeTransition ? activeTransition.actionKind : ''}
        aria-hidden="true"
      >
        <DistortionWave
          ref={waveRef}
          type={waveType}
          source={activeTransition?.sourceRect}
          palette={palette}
          waveStyle={waveStyle}
          resolution={resolution}
          prewarm={false}
          live={false}
          reducedMotion="system"
          onFinish={handleWaveFinish}
          className="dw-fullscreen-wave"
          revealedContent={
            activeTransition ? (
              <SnapshotViewLayer
                html={activeTransition.nextHtml}
                bodyClass={activeTransition.nextBodyClass}
                variantClass="dw-view-revealed"
                scrollY={activeTransition.targetScrollY}
              />
            ) : (
              <div className="dw-view-layer dw-view-revealed" />
            )
          }
        >
          {activeTransition ? (
            <SnapshotViewLayer
              html={activeTransition.currentHtml}
              bodyClass={activeTransition.currentBodyClass}
              variantClass="dw-view-current"
              scrollY={activeTransition.scrollY}
            />
          ) : (
            <div className="dw-view-layer dw-view-current" />
          )}
        </DistortionWave>
      </div>
    </ValidationTransitionContext.Provider>
  );
}
