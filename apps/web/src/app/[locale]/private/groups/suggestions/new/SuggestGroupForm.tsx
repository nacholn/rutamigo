'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Send } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import {
  GROUP_DESCRIPTION_MAX_LENGTH,
  GROUP_NAME_MAX_LENGTH,
  GROUP_TYPES,
  MAX_PENDING_GROUP_SUGGESTIONS,
  SPORT_SLUGS,
  parseGroupSuggestionPayload,
  type GroupFieldError,
  type GroupSuggestion,
  type GroupType,
  type Municipality,
  type SportSlug,
} from '@rutamigo/config';
import { cn, toast } from '@rutamigo/ui';
import { PageSubfooter } from '@/components/layout/ShellSlots';
import { MunicipalityPicker } from '@/components/profile/MunicipalityPicker';
import { DetailSubheader } from '@/components/ui/DetailSubheader';
import { Alert, Button, Field, TextArea, TextInput, inputClass } from '@/components/ui/form';
import { useUnsavedChanges } from '@/hooks/useUnsavedChanges';
import { privateApi } from '@/lib/api';
import { formSnapshot } from '@/lib/formSnapshot';
import { groupErrorKey, groupFieldErrorFromApi, groupFieldErrorKey } from '@/lib/groups';

const FORM_ID = 'suggest-group-form';

interface SuggestionDraft {
  name: string;
  description: string;
  sports: SportSlug[];
  type: GroupType;
  municipality: Municipality | null;
}

const EMPTY: SuggestionDraft = { name: '', description: '', sports: [], type: 'general', municipality: null };
const EMPTY_SNAPSHOT = formSnapshot({ ...EMPTY, municipality: null });

/** The body POST /api/private/group-suggestions expects, from the form. */
export function suggestionBody(draft: SuggestionDraft) {
  return {
    name: draft.name,
    description: draft.description,
    sports: draft.sports,
    type: draft.type,
    municipalityId: draft.municipality?.id ?? null,
  };
}

/**
 * Suggest a group (admins review it and create the group). Validated with
 * parseGroupSuggestionPayload before sending; unsaved edits are guarded; the 3-pending limit
 * (429 too_many_pending_suggestions) reads as a translated message.
 */
export function SuggestGroupForm() {
  const t = useTranslations('groups.suggest');
  const groupsT = useTranslations('groups');
  const sportsT = useTranslations('sports');
  const common = useTranslations('common');
  const locale = useLocale();
  const router = useRouter();
  const [draft, setDraft] = useState<SuggestionDraft>(EMPTY);
  const [error, setError] = useState<GroupFieldError | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [sent, setSent] = useState(false);
  const listHref = `/${locale}/private/groups/suggestions`;

  const dirty = !sent && formSnapshot({ ...draft, municipality: draft.municipality?.id ?? null }) !== EMPTY_SNAPSHOT;
  useUnsavedChanges(dirty);

  // Navigate once the guard has seen the clean state.
  useEffect(() => {
    if (sent) router.replace(listHref);
  }, [sent, router, listHref]);

  const set = (patch: Partial<SuggestionDraft>) => {
    setDraft((current) => ({ ...current, ...patch }));
    setFormError(null);
  };

  const message = (field: GroupFieldError['field']) =>
    error?.field === field ? t(`fieldErrors.${groupFieldErrorKey(error)}`) : null;

  const toggleSport = (sport: SportSlug, on: boolean) =>
    set({ sports: on ? SPORT_SLUGS.filter((s) => s === sport || draft.sports.includes(s)) : draft.sports.filter((s) => s !== sport) });

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setFormError(null);
    const parsed = parseGroupSuggestionPayload(suggestionBody(draft));
    if (!parsed.ok) {
      setError(parsed);
      document.getElementById(`suggest-${parsed.field}`)?.focus();
      return;
    }

    setSaving(true);
    const res = await privateApi<GroupSuggestion>('/api/private/group-suggestions', { method: 'POST', json: parsed.value });
    setSaving(false);

    if (!res.ok) {
      const fieldError = res.status === 400 ? groupFieldErrorFromApi(res.details) : null;
      if (fieldError) return setError(fieldError);
      const key = groupErrorKey(res);
      if (key === 'tooManySuggestions') return setFormError(groupsT('errors.tooManySuggestions', { max: MAX_PENDING_GROUP_SUGGESTIONS }));
      if (key === 'noProfile') return setFormError(groupsT('errors.noProfile'));
      toast.error(groupsT(`errors.${key === 'groupNotFound' ? 'generic' : key}`));
      return;
    }

    toast.success(t('sent'));
    setSent(true);
  };

  return (
    <div className="mx-auto max-w-2xl">
      <DetailSubheader title={t('title')} backFallbackHref={listHref} />
      <h1 className="text-3xl font-black sm:text-4xl">{t('title')}</h1>
      <p className="mt-2 text-muted-foreground">{t('subtitle')}</p>

      <form id={FORM_ID} onSubmit={handleSubmit} noValidate className="mt-6 space-y-6">
        {formError && <Alert>{formError}</Alert>}

        <section className="space-y-5 rounded-2xl border border-border bg-card p-5 shadow-card sm:p-6">
          <Field id="suggest-name" label={t('name')} error={message('name')}>
            {(aria) => (
              <TextInput
                {...aria}
                autoComplete="off"
                maxLength={GROUP_NAME_MAX_LENGTH}
                placeholder={t('namePlaceholder')}
                value={draft.name}
                onChange={(e) => set({ name: e.target.value })}
              />
            )}
          </Field>

          <Field
            id="suggest-description"
            label={
              <>
                {t('description')} <span className="font-normal text-muted-foreground">({common('optional')})</span>
              </>
            }
            hint={t('descriptionHint', { max: GROUP_DESCRIPTION_MAX_LENGTH })}
            error={message('description')}
          >
            {(aria) => (
              <TextArea
                {...aria}
                maxLength={GROUP_DESCRIPTION_MAX_LENGTH}
                value={draft.description}
                onChange={(e) => set({ description: e.target.value })}
              />
            )}
          </Field>

          <fieldset aria-describedby={message('sports') ? 'suggest-sports-error' : undefined}>
            <legend className="text-sm font-bold">{t('sports')}</legend>
            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {SPORT_SLUGS.map((sport, i) => {
                const checked = draft.sports.includes(sport);
                return (
                  <label
                    key={sport}
                    className={cn(
                      'flex min-h-12 cursor-pointer items-center gap-2 rounded-xl border px-3 text-sm font-bold transition-colors',
                      checked ? 'border-primary bg-primary-soft' : 'border-input bg-card hover:bg-muted'
                    )}
                  >
                    <input
                      id={i === 0 ? 'suggest-sports' : undefined}
                      type="checkbox"
                      className="size-5 accent-primary"
                      checked={checked}
                      onChange={(e) => toggleSport(sport, e.target.checked)}
                    />
                    {sportsT(`${sport}.name`)}
                  </label>
                );
              })}
            </div>
            {message('sports') && (
              <p id="suggest-sports-error" role="alert" className="mt-1.5 text-sm font-semibold text-destructive">
                {message('sports')}
              </p>
            )}
          </fieldset>

          <Field id="suggest-type" label={t('type')} hint={t(`typeHints.${draft.type}`)} error={message('type')}>
            {(aria) => (
              <select
                {...aria}
                className={inputClass}
                value={draft.type}
                onChange={(e) => set({ type: e.target.value as GroupType })}
              >
                {GROUP_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {groupsT(`types.${type}`)}
                  </option>
                ))}
              </select>
            )}
          </Field>

          <Field
            id="suggest-municipalityId"
            label={
              draft.type === 'local' ? (
                t('municipality')
              ) : (
                <>
                  {t('municipality')} <span className="font-normal text-muted-foreground">({common('optional')})</span>
                </>
              )
            }
            hint={draft.type === 'local' ? t('municipalityRequiredHint') : undefined}
            error={message('municipalityId')}
          >
            {(aria) => (
              <MunicipalityPicker aria={aria} value={draft.municipality} onChange={(m) => set({ municipality: m })} />
            )}
          </Field>
        </section>

        <p className="text-sm text-muted-foreground">{t('reviewNote', { max: MAX_PENDING_GROUP_SUGGESTIONS })}</p>
      </form>

      <PageSubfooter>
        <Button type="submit" form={FORM_ID} variant="sun" className="flex-1 sm:flex-none" loading={saving}>
          <Send aria-hidden="true" />
          {t('submit')}
        </Button>
      </PageSubfooter>
    </div>
  );
}
