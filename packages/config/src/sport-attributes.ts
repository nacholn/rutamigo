import type { SportSlug } from './sports';

/**
 * Sport-specific questions ("¿se admiten perros?", "¿nadie se queda atrás?"). Each sport declares
 * its attributes here; the database stores the answers in an `attributes jsonb` column
 * (`profile_sports`, `meetups`) and this module is the only validator, shared by the web forms
 * and the backend. Adding an attribute needs no migration: declare it here and add its labels
 * to `messages/{es,en,fr}.json` under `sports.attributes.<sport>.<key>` (options under
 * `sports.attributes.<sport>.<key>_options.<option>`).
 */

/** Where an attribute is asked: on the person's sport (profile) or on one meetup. */
export const ATTRIBUTE_SCOPES = ['profile', 'meetup'] as const;
export type AttributeScope = (typeof ATTRIBUTE_SCOPES)[number];

export type SportAttributeDef =
  | { key: string; scope: AttributeScope; type: 'boolean' }
  | { key: string; scope: AttributeScope; type: 'enum'; options: readonly string[] };

export type SportAttributeValue = boolean | string;
export type SportAttributes = Record<string, SportAttributeValue>;

export const SPORT_ATTRIBUTES: Record<SportSlug, readonly SportAttributeDef[]> = {
  running: [{ key: 'stroller_friendly', scope: 'meetup', type: 'boolean' }],
  trail: [{ key: 'poles_allowed', scope: 'meetup', type: 'boolean' }],
  trekking: [
    { key: 'dog_friendly', scope: 'meetup', type: 'boolean' },
    { key: 'circular', scope: 'meetup', type: 'boolean' },
  ],
  cycling: [{ key: 'no_drop', scope: 'meetup', type: 'boolean' }],
};

/** The attributes `sport` asks in `scope`, in display order. */
export function getSportAttributes(sport: SportSlug, scope: AttributeScope): SportAttributeDef[] {
  return SPORT_ATTRIBUTES[sport].filter((a) => a.scope === scope);
}

function isValidValue(def: SportAttributeDef, value: unknown): value is SportAttributeValue {
  if (def.type === 'boolean') return typeof value === 'boolean';
  return typeof value === 'string' && def.options.includes(value);
}

/**
 * Validates the answers for `sport` in `scope`. Missing/undefined → `{}`. Unknown keys, keys of
 * another scope and wrong values make the whole object invalid (null). `null` values are
 * dropped ("not answered"), so a form can clear an answer.
 */
export function parseSportAttributes(
  sport: SportSlug,
  scope: AttributeScope,
  value: unknown
): SportAttributes | null {
  if (value === undefined || value === null) return {};
  if (typeof value !== 'object' || Array.isArray(value)) return null;

  const defs = new Map(getSportAttributes(sport, scope).map((d) => [d.key, d]));
  const result: SportAttributes = {};

  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    const def = defs.get(key);
    if (!def) return null;
    if (raw === null) continue;
    if (!isValidValue(def, raw)) return null;
    result[key] = raw;
  }
  return result;
}
