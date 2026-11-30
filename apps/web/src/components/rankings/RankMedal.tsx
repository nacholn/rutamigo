import { Medal } from 'lucide-react';
import { cn } from '@rutamigo/ui';

export type MedalPlace = 'gold' | 'silver' | 'bronze';

/** 1 → gold, 2 → silver, 3 → bronze; null off the podium. */
export const medalPlace = (rank: number): MedalPlace | null =>
  rank === 1 ? 'gold' : rank === 2 ? 'silver' : rank === 3 ? 'bronze' : null;

/** Tokens only; Sun always carries Ink text (BRAND.md). */
export const MEDAL_TONES: Record<MedalPlace, string> = {
  gold: 'bg-sun text-ink',
  silver: 'bg-muted text-foreground ring-1 ring-inset ring-input',
  bronze: 'bg-primary-soft text-primary',
};

const SIZES = {
  sm: 'size-8 text-sm [&_svg]:size-4',
  md: 'size-11 text-base [&_svg]:size-5',
  lg: 'size-14 text-xl [&_svg]:size-7',
} as const;

/**
 * The rank in a circle: a medal icon for 1–3, the plain number from 4 on.
 * Decorative (`aria-hidden`): the row or badge it sits in carries the accessible text.
 */
export function RankMedal({
  rank,
  size = 'md',
  className,
}: {
  rank: number;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  const place = medalPlace(rank);
  return (
    <span
      aria-hidden="true"
      data-medal={place ?? undefined}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full font-heading font-black tabular',
        SIZES[size],
        place ? MEDAL_TONES[place] : 'bg-muted text-muted-foreground',
        className
      )}
    >
      {place ? <Medal /> : rank}
    </span>
  );
}
