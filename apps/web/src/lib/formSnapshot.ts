/**
 * A comparable fingerprint of a form's values: take one when the data loads (or is saved),
 * compare it with the current one to know whether there is anything unsaved.
 *
 * Object keys are sorted (so `{ a, b }` and `{ b, a }` match) and `undefined` members are
 * dropped (like JSON). Array order is kept: it is meaningful (e.g. the primary sport).
 */
export function formSnapshot(values: unknown): string {
  return JSON.stringify(normalize(values)) ?? '';
}

function normalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((v) => (v === undefined ? null : normalize(v)));
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    return Object.fromEntries(
      Object.keys(value as Record<string, unknown>)
        .sort()
        .filter((k) => (value as Record<string, unknown>)[k] !== undefined)
        .map((k) => [k, normalize((value as Record<string, unknown>)[k])])
    );
  }
  return value;
}
