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
        <ol className="relative mt-14 grid gap-10 md:grid-cols-3">
          {/* Dashed route linking the steps on wide screens */}
          <div
            aria-hidden="true"
            className="absolute left-[8%] right-[8%] top-8 hidden border-t-[3px] border-dashed border-secondary/30 md:block"
          />
          {STEPS.map(({ key, icon: Icon }, i) => (
            <li key={key} className="relative">
              <span className="relative flex size-16 items-center justify-center rounded-full bg-gradient-route text-paper shadow-glow">
                <Icon className="size-7" aria-hidden="true" />
                <span className="absolute -right-1 -top-1 flex size-7 items-center justify-center rounded-full bg-sun font-heading text-xs font-black text-ink">
                  {i + 1}
                </span>
              </span>
              <h3 className="mt-6 text-xl font-extrabold">{t(`steps.${key}.title`)}</h3>
              <p className="mt-2 text-muted-foreground">{t(`steps.${key}.text`)}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
