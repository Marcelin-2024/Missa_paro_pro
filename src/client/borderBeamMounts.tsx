import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type {
  BorderBeamColorVariant,
  BorderBeamSize,
  BorderBeamTheme,
} from 'border-beam';
import { DomBorderBeam, type BeamTriggerMode } from './components/BeamCard.js';
import { WaveTransitionProvider } from './components/WaveTransitionProvider.js';

const VALID_SIZES = new Set<BorderBeamSize>([
  'md',
  'sm',
  'line',
  'pulse-inner',
  'pulse-outside',
]);

const VALID_VARIANTS = new Set<BorderBeamColorVariant>([
  'colorful',
  'mono',
  'ocean',
  'sunset',
  'forest',
  'candy',
  'ice',
  'gold',
]);

const VALID_TRIGGERS = new Set<BeamTriggerMode>(['always', 'hover', 'focus']);

const mountedRoots = new Map<HTMLElement, Root>();
let waveRootMounted = false;

function mountWaveTransitions(): void {
  if (typeof document === 'undefined' || waveRootMounted) return;
  if (document.getElementById('missa-wave-root')) {
    waveRootMounted = true;
    return;
  }

  waveRootMounted = true;
  const host = document.createElement('div');
  host.id = 'missa-wave-root';
  host.setAttribute('data-dw-host', 'root');
  host.setAttribute('data-dw-skip', '');
  document.documentElement.appendChild(host);

  const root = createRoot(host);
  root.render(<WaveTransitionProvider />);
}

function parseBeamSize(raw: string | undefined): BorderBeamSize {
  if (raw && VALID_SIZES.has(raw as BorderBeamSize)) {
    return raw as BorderBeamSize;
  }
  return 'md';
}

function parseBeamVariant(raw: string | undefined): BorderBeamColorVariant {
  if (raw && VALID_VARIANTS.has(raw as BorderBeamColorVariant)) {
    return raw as BorderBeamColorVariant;
  }
  return 'ocean';
}

function parseBeamTheme(): BorderBeamTheme {
  return 'dark';
}

function parseBeamTrigger(raw: string | undefined): BeamTriggerMode {
  if (raw && VALID_TRIGGERS.has(raw as BeamTriggerMode)) {
    return raw as BeamTriggerMode;
  }
  return 'always';
}

function parseStrength(raw: string | undefined, size: BorderBeamSize): number {
  const baseline = size === 'line' ? 0.72 : 0.82;
  if (!raw) return baseline;
  const n = Number(raw);
  if (!Number.isFinite(n)) return baseline;
  const boosted = n < 0.65 ? Math.min(0.88, n + 0.22) : Math.min(0.95, n + 0.08);
  return Math.max(0.35, Math.min(1, boosted));
}

function parseOptionalNumber(
  raw: string | undefined,
  min: number,
  max: number
): number | undefined {
  if (!raw) return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n)) return undefined;
  return Math.max(min, Math.min(max, n));
}

function detectBorderRadius(el: HTMLElement, explicit?: string): number | undefined {
  if (explicit) {
    const parsed = Number(explicit);
    if (Number.isFinite(parsed) && parsed >= 0) {
      return parsed;
    }
  }
  const computed = getComputedStyle(el);
  const radius = parseFloat(computed.borderTopLeftRadius);
  if (Number.isFinite(radius) && radius > 0) {
    return Math.round(radius);
  }
  return undefined;
}

function buildWrapperClasses(el: HTMLElement): string {
  const classes: string[] = ['beam-wrapper'];
  if (el.classList.contains('auth-card-wide')) {
    classes.push('beam-wrap-auth-wide');
  } else if (el.classList.contains('auth-card')) {
    classes.push('beam-wrap-auth');
  } else if (el.classList.contains('form-card') && !el.classList.contains('form-card-full')) {
    classes.push('beam-wrap-form');
  } else {
    classes.push('beam-wrap-full');
  }

  for (const cls of Array.from(el.classList)) {
    if (/^mb-\d+$/.test(cls) || /^mt-\d+$/.test(cls)) {
      classes.push(cls);
    }
  }
  return classes.join(' ');
}

function cleanupDisconnectedRoots(): void {
  for (const [container, root] of mountedRoots.entries()) {
    if (!container.isConnected) {
      root.unmount();
      mountedRoots.delete(container);
    }
  }
}

function mountBorderBeams(): void {
  cleanupDisconnectedRoots();

  const targets = document.querySelectorAll<HTMLElement>('[data-border-beam]');
  for (const target of targets) {
    if (target.dataset.beamMounted === '1') continue;
    const parent = target.parentNode;
    if (!parent) continue;

    target.dataset.beamMounted = '1';

    const size = parseBeamSize(target.dataset.beamSize);
    const colorVariant = parseBeamVariant(target.dataset.beamVariant);
    const customColor = target.dataset.beamColor;
    const strength = parseStrength(
      target.dataset.beamIntensity ?? target.dataset.beamStrength,
      size
    );
    const duration = parseOptionalNumber(target.dataset.beamDuration, 0.8, 12);
    const brightness =
      parseOptionalNumber(target.dataset.beamBrightness, 0.5, 3) ??
      (size === 'pulse-inner' ? 1.15 : 1.48);
    const saturation =
      parseOptionalNumber(target.dataset.beamSaturation, 0.5, 3) ?? 1.25;
    const glowSize =
      parseOptionalNumber(target.dataset.beamGlowSize, 0.4, 2.5) ?? 1.05;
    const initialActive = target.dataset.beamActive !== 'false';
    const theme = parseBeamTheme();
    const trigger = parseBeamTrigger(target.dataset.beamTrigger);
    const borderRadius = detectBorderRadius(target, target.dataset.beamRadius);
    const wrapperClassName = buildWrapperClasses(target);

    const mountContainer = document.createElement('div');
    mountContainer.className = 'beam-mount-root';
    parent.insertBefore(mountContainer, target);

    const root = createRoot(mountContainer);
    mountedRoots.set(mountContainer, root);
    root.render(
      <DomBorderBeam
        target={target}
        mountContainer={mountContainer}
        size={size}
        colorVariant={colorVariant}
        color={customColor}
        strength={strength}
        duration={duration}
        brightness={brightness}
        saturation={saturation}
        glowSize={glowSize}
        initialActive={initialActive}
        theme={theme}
        borderRadius={borderRadius}
        wrapperClassName={wrapperClassName}
        trigger={trigger}
      />
    );
  }
}

let mountScheduled = false;
function scheduleMount(): void {
  if (mountScheduled) return;
  mountScheduled = true;
  queueMicrotask(() => {
    mountScheduled = false;
    mountBorderBeams();
  });
}

function initEffects(): void {
  mountWaveTransitions();
  mountBorderBeams();

  const win = window as Window & {
    missaBorderBeam?: { mount: () => void };
  };
  win.missaBorderBeam = { mount: mountBorderBeams };

  if (document.body && typeof MutationObserver !== 'undefined') {
    const observer = new MutationObserver(() => {
      if (
        document.querySelector('[data-border-beam]:not([data-beam-mounted="1"])') ||
        Array.from(mountedRoots.keys()).some((c) => !c.isConnected)
      ) {
        scheduleMount();
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initEffects, { once: true });
} else {
  initEffects();
}
