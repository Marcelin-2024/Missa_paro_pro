import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  BorderBeam,
  type BorderBeamColorVariant,
  type BorderBeamProps,
  type BorderBeamSize,
  type BorderBeamTheme,
} from 'border-beam';

export type BeamTriggerMode = 'always' | 'hover' | 'focus';

const BUILTIN_COLOR_VARIANTS = new Set<BorderBeamColorVariant>([
  'colorful',
  'mono',
  'ocean',
  'sunset',
  'forest',
  'candy',
  'ice',
  'gold',
]);

function resolveColorVariant(
  colorVariant?: BorderBeamColorVariant,
  color?: BorderBeamColorVariant | string
): { variant: BorderBeamColorVariant; customColor?: string } {
  if (color && BUILTIN_COLOR_VARIANTS.has(color as BorderBeamColorVariant)) {
    return { variant: color as BorderBeamColorVariant };
  }
  if (color && typeof color === 'string' && color.trim()) {
    return { variant: colorVariant ?? 'ocean', customColor: color.trim() };
  }
  return { variant: colorVariant ?? 'ocean' };
}

function buildCustomColorCss(customColor?: string): string | undefined {
  if (!customColor) return undefined;
  return `
[data-beam="{id}"][data-active]::after,
[data-beam="{id}"][data-fading]::after {
  box-shadow: inset 0 0 0 1px ${customColor};
}
[data-beam="{id}"][data-active] [data-beam-bloom],
[data-beam="{id}"][data-fading] [data-beam-bloom] {
  filter: drop-shadow(0 0 12px ${customColor}) brightness(1.35) saturate(1.25);
}`;
}

export interface BeamCardProps
  extends Omit<BorderBeamProps, 'children' | 'color'> {
  children: React.ReactNode;
  intensity?: number;
  color?: BorderBeamColorVariant | string;
}

export function BeamCard({
  children,
  size = 'md',
  colorVariant,
  color,
  strength,
  intensity,
  duration,
  borderRadius,
  brightness = 1.45,
  saturation = 1.25,
  glowSize = 1.05,
  active = true,
  theme = 'dark',
  className,
  css,
  ...rest
}: BeamCardProps) {
  const resolvedStrength = Math.max(0, Math.min(1, strength ?? intensity ?? 0.8));
  const { variant, customColor } = resolveColorVariant(colorVariant, color);
  const resolvedCss = [css, buildCustomColorCss(customColor)]
    .filter(Boolean)
    .join('\n') || undefined;
  // Dark mode only: force dark beam palette regardless of legacy light/auto callers
  const resolvedTheme: BorderBeamTheme = theme === 'dark' ? 'dark' : 'dark';

  return (
    <BorderBeam
      size={size}
      colorVariant={variant}
      strength={resolvedStrength}
      duration={duration}
      borderRadius={borderRadius}
      brightness={brightness}
      saturation={saturation}
      glowSize={glowSize}
      active={active}
      theme={resolvedTheme}
      className={className}
      css={resolvedCss}
      {...rest}
    >
      {children}
    </BorderBeam>
  );
}

export interface DomBorderBeamProps {
  target: HTMLElement;
  mountContainer: HTMLElement;
  size: BorderBeamSize;
  colorVariant: BorderBeamColorVariant;
  color?: string;
  strength: number;
  duration?: number;
  brightness?: number;
  saturation?: number;
  glowSize?: number;
  initialActive: boolean;
  theme?: BorderBeamTheme;
  borderRadius?: number;
  wrapperClassName?: string;
  trigger?: BeamTriggerMode;
}

export function DomBorderBeam({
  target,
  mountContainer,
  size,
  colorVariant,
  color,
  strength,
  duration,
  brightness = 1.45,
  saturation = 1.25,
  glowSize = 1.05,
  initialActive,
  borderRadius,
  wrapperClassName,
  trigger = 'always',
}: DomBorderBeamProps) {
  const slotRef = useRef<HTMLDivElement | null>(null);
  const [isHidden, setIsHidden] = useState<boolean>(() =>
    target.classList.contains('hidden')
  );
  const [active, setActive] = useState<boolean>(
    trigger === 'always' ? initialActive : false
  );

  useLayoutEffect(() => {
    const slot = slotRef.current;
    if (!slot) return;

    target.classList.add('beam-wrapped-target');
    slot.appendChild(target);

    return () => {
      target.classList.remove('beam-wrapped-target');
      if (mountContainer.parentNode) {
        mountContainer.parentNode.insertBefore(target, mountContainer);
      }
    };
  }, [target, mountContainer]);

  useEffect(() => {
    const syncHidden = () => {
      setIsHidden(target.classList.contains('hidden'));
    };
    syncHidden();

    const classObserver = new MutationObserver(syncHidden);
    classObserver.observe(target, {
      attributes: true,
      attributeFilter: ['class'],
    });
    return () => classObserver.disconnect();
  }, [target]);

  useEffect(() => {
    if (trigger === 'always') {
      const syncFromAttribute = () => {
        const attr = target.getAttribute('data-beam-active');
        if (attr === 'false') {
          setActive(false);
        } else if (attr === 'true') {
          setActive(true);
        } else {
          setActive(initialActive);
        }
      };

      const observer = new MutationObserver(syncFromAttribute);
      observer.observe(target, {
        attributes: true,
        attributeFilter: ['data-beam-active'],
      });
      return () => observer.disconnect();
    }

    if (trigger === 'hover') {
      const onEnter = () => setActive(true);
      const onLeave = () => setActive(false);
      target.addEventListener('mouseenter', onEnter);
      target.addEventListener('mouseleave', onLeave);
      target.addEventListener('focusin', onEnter);
      target.addEventListener('focusout', onLeave);
      return () => {
        target.removeEventListener('mouseenter', onEnter);
        target.removeEventListener('mouseleave', onLeave);
        target.removeEventListener('focusin', onEnter);
        target.removeEventListener('focusout', onLeave);
      };
    }

    const onFocusIn = () => setActive(true);
    const onFocusOut = (e: FocusEvent) => {
      if (!target.contains(e.relatedTarget as Node | null)) {
        setActive(false);
      }
    };
    target.addEventListener('focusin', onFocusIn);
    target.addEventListener('focusout', onFocusOut);
    return () => {
      target.removeEventListener('focusin', onFocusIn);
      target.removeEventListener('focusout', onFocusOut);
    };
  }, [target, trigger, initialActive]);

  const combinedClassName = [wrapperClassName, isHidden ? 'hidden' : '']
    .filter(Boolean)
    .join(' ');

  return (
    <BeamCard
      size={size}
      colorVariant={colorVariant}
      color={color}
      strength={strength}
      duration={duration}
      brightness={brightness}
      saturation={saturation}
      glowSize={glowSize}
      active={!isHidden && active}
      theme="dark"
      borderRadius={borderRadius}
      className={combinedClassName}
    >
      <div ref={slotRef} className="beam-dom-slot" />
    </BeamCard>
  );
}
