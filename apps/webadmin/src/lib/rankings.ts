import {
  GENERAL_SIGNALS,
  ORGANIZER_SIGNALS,
  RANKING_ALL_SPORTS,
  RANKING_CAP_LIMIT,
  RANKING_ELIGIBILITY_LIMIT,
  RANKING_PENALTY_SIGNALS,
  RANKING_WEIGHT_LIMIT,
  parseRankingConfigPatch,
  rankingPeriodOf,
  shiftRankingPeriod,
  type RankingCategory,
  type RankingConfig,
  type RankingConfigError,
  type RankingConfigPatch,
  type RankingRefreshPeriodResult,
  type RankingSignal,
  type RankingSport,
} from '@rutamigo/config';

export const RANKINGS_PAGE_SIZE = 50;

/** Months offered in the period selector (the current one included). */
export const RANKING_PERIOD_OPTIONS = 24;

export const CATEGORY_LABEL: Record<RankingCategory, string> = {
  general: 'Interacción',
  organizers: 'Organización',
};

export const SIGNAL_LABEL: Record<RankingSignal, string> = {
  meetupAttended: 'Asistencia confirmada',
  meetupJoined: 'Participación sin pase de lista',
  meetupSignup: 'Plaza en cita de otra persona',
  noShow: 'No presentado',
  comment: 'Comentario',
  photo: 'Foto',
  friendship: 'Amistad nueva',
  groupJoined: 'Entrada en grupo',
  activeDay: 'Día activo',
  meetupHeld: 'Cita celebrada',
  participant: 'Participante',
  seriesOccurrence: 'Cita fija celebrada',
  lateCancellation: 'Cancelación tardía',
};

export const SIGNALS_OF: Record<RankingCategory, readonly RankingSignal[]> = {
  general: GENERAL_SIGNALS,
  organizers: ORGANIZER_SIGNALS,
};

export const REFRESH_STATUS_LABEL: Record<RankingRefreshPeriodResult['status'], string> = {
  refreshed: 'Recalculado',
  finalized: 'Recalculado y cerrado',
  final: 'Ya cerrado, sin cambios',
};

const monthFormat = new Intl.DateTimeFormat('es-ES', { month: 'long', year: 'numeric', timeZone: 'UTC' });

/** "noviembre de 2026" for "2026-11". */
export function formatRankingPeriod(period: string): string {
  const [year, month] = period.split('-').map(Number);
  return monthFormat.format(new Date(Date.UTC(year, month - 1, 15)));
}

/**
 * The period selector, built client-side (the periods endpoint is private-tier): the current
 * month (Europe/Madrid) and the `count - 1` before it, most recent first.
 */
export function rankingPeriodOptions(now: Date, count = RANKING_PERIOD_OPTIONS): { value: string; label: string }[] {
  const current = rankingPeriodOf(now);
  return Array.from({ length: count }, (_, i) => {
    const value = shiftRankingPeriod(current, -i);
    return { value, label: formatRankingPeriod(value) };
  });
}

/** Query string of GET /api/webadmin/rankings. */
export function rankingsQuery({
  period,
  category,
  sport,
  offset,
}: {
  period: string;
  category: RankingCategory;
  sport: RankingSport;
  offset: number;
}): string {
  return new URLSearchParams({
    period,
    category,
    sport,
    limit: String(RANKINGS_PAGE_SIZE),
    offset: String(offset),
  }).toString();
}

export const isAllSports = (sport: RankingSport) => sport === RANKING_ALL_SPORTS;

// ── Config form ─────────────────────────────────────────────────────────────────

export type ConfigSection = 'general' | 'organizers' | 'eligibility';

export interface ConfigField {
  /** `general.comment.weight`, `eligibility.minMeetups` (same as the backend's error field). */
  path: string;
  section: ConfigSection;
  key: string;
  /** null for eligibility fields. */
  prop: 'weight' | 'cap' | null;
}

export const ELIGIBILITY_LABEL: Record<'minMeetups' | 'minActiveDays', string> = {
  minMeetups: 'Citas mínimas',
  minActiveDays: 'Días activos mínimos',
};

export const CONFIG_FIELDS: ConfigField[] = [
  ...(['general', 'organizers'] as const).flatMap((section) =>
    SIGNALS_OF[section].flatMap((key) =>
      (['weight', 'cap'] as const).map((prop) => ({ path: `${section}.${key}.${prop}`, section, key, prop }))
    )
  ),
  ...(['minMeetups', 'minActiveDays'] as const).map((key) => ({
    path: `eligibility.${key}`,
    section: 'eligibility' as const,
    key,
    prop: null,
  })),
];

/** Value of one field in a full config. */
export function configValue(config: RankingConfig, field: ConfigField): number | null {
  if (field.section === 'eligibility') return config.eligibility[field.key as keyof RankingConfig['eligibility']];
  const signals = config[field.section] as Record<string, { weight: number; cap: number | null }>;
  return signals[field.key][field.prop as 'weight' | 'cap'];
}

/** The form's text values (`''` = no cap). */
export type ConfigDraft = Record<string, string>;

export const valueToText = (value: number | null) => (value === null ? '' : String(value));

export function configToDraft(config: RankingConfig): ConfigDraft {
  return Object.fromEntries(CONFIG_FIELDS.map((field) => [field.path, valueToText(configValue(config, field))]));
}

/** Text → value: an empty cap means "no cap"; anything else empty or not numeric is NaN. */
function textToValue(field: ConfigField, text: string): number | null {
  const trimmed = text.trim();
  if (trimmed === '') return field.prop === 'cap' ? null : Number.NaN;
  return Number(trimmed.replace(',', '.').replace('−', '-'));
}

function singlePatch(field: ConfigField, value: number | null): Record<string, unknown> {
  if (field.section === 'eligibility') return { eligibility: { [field.key]: value } };
  return { [field.section]: { [field.key]: { [field.prop as string]: value } } };
}

/** Spanish message for a config error on `field`. */
export function rankingConfigErrorMessage(field: string, code: RankingConfigError['code']): string {
  if (code === 'not_integer') return 'Debe ser un número entero.';
  if (code === 'invalid') return field.endsWith('.cap') ? 'Introduce un número o déjalo vacío (sin tope).' : 'Introduce un número.';
  if (code === 'out_of_range') {
    if (field.endsWith('.cap')) return `Entre 1 y ${RANKING_CAP_LIMIT}, o vacío para no poner tope.`;
    if (field.endsWith('.weight')) {
      const signal = field.split('.')[1] as RankingSignal;
      return RANKING_PENALTY_SIGNALS.includes(signal)
        ? `Es una penalización: debe ser ≤ 0 (mínimo −${RANKING_WEIGHT_LIMIT}).`
        : `Entre 0 y ${RANKING_WEIGHT_LIMIT}.`;
    }
    if (field === 'eligibility.minMeetups') return `Entre 1 y ${RANKING_ELIGIBILITY_LIMIT}.`;
    return `Entre 0 y ${RANKING_ELIGIBILITY_LIMIT}.`;
  }
  return 'Valor no válido.';
}

/**
 * The PATCH body with only the fields that differ from `config`, each validated with
 * parseRankingConfigPatch (so every invalid field gets its own message). `patch` is null when
 * nothing changed.
 */
export function buildConfigPatch(
  draft: ConfigDraft,
  config: RankingConfig
): { patch: RankingConfigPatch | null; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const patch: Record<string, Record<string, unknown>> = {};
  for (const field of CONFIG_FIELDS) {
    const value = textToValue(field, draft[field.path] ?? '');
    if (value === configValue(config, field)) continue;
    const parsed = parseRankingConfigPatch(singlePatch(field, value));
    if (!parsed.ok) {
      errors[field.path] = rankingConfigErrorMessage(field.path, parsed.code);
      continue;
    }
    const section = (patch[field.section] ??= {});
    if (field.section === 'eligibility') section[field.key] = value;
    else section[field.key] = { ...(section[field.key] as object | undefined), [field.prop as string]: value };
  }
  const changed = Object.keys(patch).length > 0;
  return { patch: changed ? (patch as RankingConfigPatch) : null, errors };
}

/** The draft differs from the saved config. */
export const isConfigDirty = (draft: ConfigDraft, config: RankingConfig) => {
  const saved = configToDraft(config);
  return CONFIG_FIELDS.some((field) => (draft[field.path] ?? '').trim() !== saved[field.path]);
};
