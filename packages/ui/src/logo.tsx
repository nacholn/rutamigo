import { useId } from 'react';
import { cn } from './utils';

/** The two lanes of the "r" (outer = white friend, inner = Ink friend). Shared with brand/*.svg. */
export const LOGO_LANES = {
  outer: 'M174 424V276C174 180 238 124 322 124C344 124 362 128 376 136',
  inner: 'M254 424V276C254 228 282 204 322 204C332 204 338 205 344 208',
} as const;

/**
 * The Rutamigo symbol: "the r of ruta". The lowercase r is drawn as a route with two parallel
 * lanes (two friends going side by side, white and Ink) that leads to a Sun destination, inside
 * a squircle with the sunset gradient (Sun → Coral → Berry → Grape).
 * Same geometry as brand/icon.svg (keep both in sync).
 */
export function LogoMark({ className, title = 'Rutamigo' }: { className?: string; title?: string }) {
  const id = useId().replace(/:/g, '');
  const gradient = `ra-route-${id}`;
  return (
    <svg
      viewBox="0 0 512 512"
      className={cn('size-10 shrink-0', className)}
      role="img"
      aria-label={title || undefined}
      aria-hidden={title ? undefined : true}
    >
      <defs>
        <linearGradient id={gradient} x1="0" y1="512" x2="512" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="var(--brand-sun)" />
          <stop offset="0.38" stopColor="var(--brand-coral)" />
          <stop offset="0.7" stopColor="var(--brand-berry)" />
          <stop offset="1" stopColor="var(--brand-grape)" />
        </linearGradient>
      </defs>
      <rect width="512" height="512" rx="128" fill={`url(#${gradient})`} />
      <g fill="none" strokeWidth="40" strokeLinecap="round" strokeLinejoin="round">
        <path d={LOGO_LANES.outer} stroke="#fff" />
        <path d={LOGO_LANES.inner} stroke="var(--brand-ink)" />
      </g>
      <circle cx="408" cy="186" r="40" fill="var(--brand-sun)" />
      <circle cx="408" cy="186" r="14" fill="var(--brand-ink)" />
    </svg>
  );
}

/** Symbol + "rutamigo" wordmark (Unbounded ExtraBold, lowercase). */
export function Logo({
  className,
  markClassName,
  textClassName,
}: {
  className?: string;
  markClassName?: string;
  textClassName?: string;
}) {
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <LogoMark className={markClassName} title="" />
      <span
        className={cn(
          'font-heading text-2xl font-extrabold lowercase leading-none tracking-tight',
          textClassName
        )}
      >
        rutamigo
      </span>
      <span className="sr-only">Rutamigo</span>
    </span>
  );
}
