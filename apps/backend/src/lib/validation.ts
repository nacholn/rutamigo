export { isSupportedLocale } from '@rutamigo/config';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^\+?[0-9 ()-]{6,30}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidEmail(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 255 && EMAIL_RE.test(value.trim());
}

export function isValidPhone(value: unknown): value is string {
  return typeof value === 'string' && PHONE_RE.test(value.trim());
}

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value);
}
