'use client';

import { useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Lightbox } from './Lightbox';
import { ResponsiveImage } from './ResponsiveImage';

/**
 * Square thumbnails (3 per row at 360px, 4 from sm) that open the photo in the Lightbox.
 * Each thumbnail is a 44px+ button. `actionsFor(i)` adds toolbar buttons in the Lightbox.
 */
export function PhotoGrid({
  images,
  label,
  actionsFor,
  open,
  onOpenChange,
}: {
  images: readonly string[];
  /** Accessible name of the list and of the viewer ("Group photos"). */
  label: string;
  actionsFor?: (index: number, close: () => void) => ReactNode;
  /** Controlled viewer (optional): index or null. */
  open?: number | null;
  onOpenChange?: (index: number | null) => void;
}) {
  const t = useTranslations('images.lightbox');
  const [own, setOwn] = useState<number | null>(null);
  const index = open !== undefined ? open : own;
  const setIndex = (i: number | null) => (onOpenChange ? onOpenChange(i) : setOwn(i));
  const close = () => setIndex(null);

  return (
    <>
      <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4" aria-label={label}>
        {images.map((pathBase, i) => (
          <li key={pathBase}>
            <button
              type="button"
              onClick={() => setIndex(i)}
              className="block aspect-square w-full overflow-hidden rounded-xl focus-visible:ring-2 focus-visible:ring-ring"
              aria-label={t('open', { current: i + 1, total: images.length })}
            >
              <ResponsiveImage pathBase={pathBase} alt="" size="small" sizes="(min-width: 640px) 25vw, 33vw" className="size-full" />
            </button>
          </li>
        ))}
      </ul>
      <Lightbox
        images={images}
        index={index}
        onIndexChange={setIndex}
        onClose={close}
        label={label}
        actions={index !== null && actionsFor ? actionsFor(index, close) : undefined}
      />
    </>
  );
}
