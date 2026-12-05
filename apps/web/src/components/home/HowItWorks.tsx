import { getTranslations } from 'next-intl/server';
import { Flag, Search, UserPlus, type LucideIcon } from 'lucide-react';

const STEPS: { key: 'find' | 'join' | 'go'; icon: LucideIcon }[] = [
  { key: 'find', icon: Search },
  { key: 'join', icon: UserPlus },
  { key: 'go', icon: Flag },
];

export async function HowItWorks() {
  const t = await getTranslations('how');

  return (
    <section id="how" className="scroll-mt-8 bg-muted py-24">
      <div className="container-page">
        <h2 className="text-3xl font-black sm:text-5xl">{t('title')}</h2>
        <ol className="relative mt-10 grid gap-6 md:mt-14 md:grid-cols-3 md:gap-10">
          {/* Dashed route linking the steps on wide screens */}
          <div
            aria-hidden="true"
            className="absolute left-[8%] right-[8%] top-8 hidden border-t-[3px] border-dashed border-secondary/30 md:block"
          />
          {STEPS.map(({ key, icon: Icon }, i) => (
            <li key={key} className="relative flex items-start gap-4 md:block">
              {/* Icon beside the text on phones (shorter), above it from md */}
              <span className="relative flex size-12 shrink-0 items-center justify-center rounded-full bg-gradient-route text-paper shadow-glow md:size-16">
                <Icon className="size-5 md:size-7" aria-hidden="true" />
                <span className="absolute -right-1 -top-1 flex size-6 items-center justify-center rounded-full bg-sun font-heading text-xs font-black text-ink md:size-7">
                  {i + 1}
                </span>
              </span>
              <div className="min-w-0">
                <h3 className="text-lg font-extrabold md:mt-6 md:text-xl">{t(`steps.${key}.title`)}</h3>
                <p className="mt-1 text-muted-foreground md:mt-2">{t(`steps.${key}.text`)}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
