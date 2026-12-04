'use client';

import { useId, useState } from 'react';
import { ChevronDown, Info } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import type { MyRanking, RankingCategory, RankingEligibility, RankingSport } from '@rutamigo/config';
import { cn } from '@rutamigo/ui';
import { RankMedal } from '@/components/rankings/RankMedal';
import { myRankingState, rankingSignals, signalCountsIn } from '@/lib/rankings';

/**
 * My position in the list being viewed (computed on the whole ranking, not the filtered list):
 * rank and points, how far the next place and the podium are, or why I am not ranked. The
 * breakdown panel lists every signal of the category (count and points after caps).
 */
export function MyMonthCard({
  me,
  category,
  sport,
  isFinal,
  eligibility,
}: {
  me: MyRanking;
  category: RankingCategory;
  sport: RankingSport;
  isFinal: boolean;
  /** Current minimums from the API (optional: older APIs → the generic hint). */
  eligibility?: RankingEligibility | null;
}) {
  const t = useTranslations('rankings.me');
  const rankingsT = useTranslations('rankings');
  const state = myRankingState(me);
  const [open, setOpen] = useState(false);
  const panelId = useId();

  return (
    <section
      aria-labelledby="my-month-title"
      data-my-month={state}
      className="relative overflow-hidden rounded-lg bg-ink p-4 text-paper ring-border sm:p-5 dark:bg-card dark:ring-1"
    >
      <div className="pointer-events-none absolute -right-16 -top-20 size-56 rounded-full bg-gradient-route opacity-40 blur-3xl" aria-hidden="true" />
      <div className="relative">
        <h2 id="my-month-title" className="text-sm font-bold uppercase tracking-wide text-paper/80">
          {t('title')}
        </h2>

        {state === 'excluded' ? (
          <p className="mt-2 flex items-start gap-2 font-semibold" data-testid="my-month-message">
            <Info className="mt-0.5 size-5 shrink-0 text-sun" aria-hidden="true" />
            {t('excluded')}
          </p>
        ) : (
          <>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
              {me.rank !== null && <RankMedal rank={me.rank} size="lg" className={me.rank > 3 ? 'bg-paper/10 text-paper' : undefined} />}
              <p className="font-heading text-3xl font-black text-sun sm:text-4xl tabular">
                {me.rank !== null ? t('rank', { rank: me.rank }) : isFinal ? t('notRankedFinal') : t('notRanked')}
              </p>
              <p className="ml-auto text-xl font-extrabold tabular">{rankingsT('points', { count: me.score })}</p>
            </div>
            <ul className="mt-3 space-y-1 text-paper/90" data-testid="my-month-message">
              {state === 'ranked' ? (
                <>
                  {me.toNext !== null && me.toNext > 0 && <li>{t('toNext', { count: me.toNext })}</li>}
                  {me.rank === 1 && <li className="font-bold text-sun">{t('leader')}</li>}
                  {me.podiumGap !== null &&
                    (me.podiumGap > 0 ? <li>{t('podiumGap', { count: me.podiumGap })}</li> : me.rank !== 1 && <li>{t('onPodium')}</li>)}
                </>
              ) : (
                !isFinal && (
                  <li>
                    {state === 'noPoints'
                      ? t('hint.noPoints')
                      : eligibility
                        ? t(`hint.${category}Count`, { meetups: eligibility.minMeetups, days: eligibility.minActiveDays })
                        : t(`hint.${category}`)}
                  </li>
                )
              )}
            </ul>

            {me.breakdown && (
              <div className="mt-4">
                <button
                  type="button"
                  aria-expanded={open}
                  aria-controls={panelId}
                  onClick={() => setOpen((value) => !value)}
                  className="inline-flex min-h-11 items-center gap-2 rounded-full bg-paper/10 px-4 text-sm font-bold text-paper hover:bg-paper/20"
                >
                  {open ? t('breakdown.hide') : t('breakdown.show')}
                  <ChevronDown className={cn('size-4 transition-transform', open && 'rotate-180')} aria-hidden="true" />
                </button>
                {open && <Breakdown id={panelId} me={me} category={category} sport={sport} />}
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}

function Breakdown({ id, me, category, sport }: { id: string; me: MyRanking; category: RankingCategory; sport: RankingSport }) {
  const t = useTranslations('rankings.me.breakdown');
  const signalsT = useTranslations('rankings.signals');
  const format = useFormatter();
  const counts = me.breakdown?.counts ?? {};
  const points = me.breakdown?.points ?? {};
  const signals = rankingSignals(category);
  const perSport = signals.some((signal) => !signalCountsIn(signal, sport));

  return (
    <div id={id} className="mt-3 rounded-xl bg-paper/10 p-3 sm:p-4">
      <table className="w-full text-left text-sm">
        <caption className="mb-2 text-left font-heading text-base font-bold">{t('title')}</caption>
        <thead>
          <tr className="text-paper/80">
            <th scope="col" className="py-1 font-semibold">{t('signal')}</th>
            <th scope="col" className="py-1 text-right font-semibold">{t('count')}</th>
            <th scope="col" className="py-1 text-right font-semibold">{t('points')}</th>
          </tr>
        </thead>
        <tbody>
          {signals.map((signal) => {
            const inScope = signalCountsIn(signal, sport);
            return (
              <tr key={signal} data-signal={signal} className="border-t border-paper/15">
                <th scope="row" className="py-2 pr-2 font-semibold">{signalsT(signal)}</th>
                <td className="py-2 text-right tabular">{inScope ? format.number(counts[signal] ?? 0) : '–'}</td>
                <td className="py-2 pl-2 text-right font-bold tabular">
                  {inScope ? format.number(points[signal] ?? 0, { signDisplay: 'exceptZero' }) : (
                    <span className="text-xs font-semibold text-paper/80">{t('onlyAll')}</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr className="border-t border-paper/30">
            <th scope="row" className="py-2 font-extrabold">{t('total')}</th>
            <td />
            <td className="py-2 text-right font-extrabold text-sun tabular">{format.number(me.score)}</td>
          </tr>
        </tfoot>
      </table>
      <p className="mt-2 text-xs text-paper/80">{t('capNote')}</p>
      {perSport && <p className="mt-1 text-xs text-paper/80" data-testid="only-all-note">{t('onlyAllNote')}</p>}
    </div>
  );
}
