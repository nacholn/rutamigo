'use client';

import { Monitor, Moon, Sun, type LucideIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { cn } from '@rutamigo/ui';
import { useTheme } from '@/contexts/ThemeContext';
import { THEME_MODES, type ThemeMode } from '@/lib/theme';

const ICONS: Record<ThemeMode, LucideIcon> = { light: Sun, dark: Moon, system: Monitor };

/**
 * Light / Dark / System as three radio cards (docs/features/FEATURE_THEME.md). Applies at once,
 * no save button: the screen itself is the feedback.
 */
export function ThemeSelector({ className }: { className?: string }) {
  const t = useTranslations('theme');
  const { mode, setMode } = useTheme();

  return (
    <fieldset className={className} aria-describedby="theme-selector-description">
      <legend className="text-lg font-extrabold">{t('title')}</legend>
      <p id="theme-selector-description" className="mt-1 text-sm text-muted-foreground">
        {t('description')}
      </p>
      <div className="mt-4 grid grid-cols-3 gap-2 sm:gap-3">
        {THEME_MODES.map((value) => {
          const Icon = ICONS[value];
          const checked = mode === value;
          return (
            <label
              key={value}
              className={cn(
                'press flex min-h-20 cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border-2 px-2 py-3 text-center text-sm font-bold',
                'has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-2 has-[:focus-visible]:ring-offset-background',
                checked
                  ? 'border-primary bg-primary-soft text-foreground'
                  : 'border-border bg-card text-muted-foreground hover:text-foreground'
              )}
            >
              <input
                type="radio"
                name="theme-mode"
                value={value}
                checked={checked}
                onChange={() => setMode(value)}
                className="sr-only"
              />
              <Icon className={cn('size-6', checked && 'text-primary')} aria-hidden="true" />
              {t(value)}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
