import { DELETE_ACCOUNT_CONFIRMATION, DELETED_USER_NAME } from '@rutamigo/config';
import { privateApi, privateDownload, type ApiResult } from './api';
import { readStorage, writeStorage } from './storage';

/**
 * Account actions of Settings → "Data and account" (docs/features/FEATURE_PRIVACY.md, "Web"):
 * data export, account deletion, and how deleted people are named.
 */

/** Used when the server sends no Content-Disposition filename. */
export const EXPORT_FALLBACK_FILENAME = 'rutamigo-data.json';

/**
 * GET /api/private/me/export as a file: fetched with the token as a blob, then saved through
 * an object URL and a temporary `<a download>` (the browser's download, no new tab).
 */
export async function downloadAccountExport(): Promise<boolean> {
  const res = await privateDownload('/api/private/me/export');
  if (!res.ok) return false;
  const url = URL.createObjectURL(res.blob);
  try {
    const link = document.createElement('a');
    link.href = url;
    link.download = res.filename ?? EXPORT_FALLBACK_FILENAME;
    link.rel = 'noopener';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    // After the click the browser has the blob; revoking on the next tick is safe everywhere.
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
  return true;
}

export interface AccountDeletion {
  deleted: boolean;
  deletedAt: string;
  purgeAfter: string;
}

/** True when what the person typed is exactly the confirmation word (case sensitive). */
export const deleteConfirmationMatches = (typed: string): boolean => typed.trim() === DELETE_ACCOUNT_CONFIRMATION;

/** DELETE /api/private/me with the typed confirmation. */
export const deleteAccount = (): Promise<ApiResult<AccountDeletion>> =>
  privateApi<AccountDeletion>('/api/private/me', { method: 'DELETE', json: { confirm: DELETE_ACCOUNT_CONFIRMATION } });

/**
 * How a person's name reads: the stored DELETED_USER_NAME of a deleted profile becomes the
 * translated label (`account.deletedUser`). Pass `useTranslations('account')`.
 */
export function displayName(name: string, t: (key: 'deletedUser') => string): string {
  return name === DELETED_USER_NAME ? t('deletedUser') : name;
}

// ── Toast after a full page load ────────────────────────────────────────────────

/** Toasts that survive the full reload of signOut (keys of `FLASH_TOASTS` in FlashToast). */
export const FLASH_TOAST_KEYS = ['accountDeleted'] as const;
export type FlashToastKey = (typeof FLASH_TOAST_KEYS)[number];

const FLASH_KEY = 'flash_toast';

export const setFlashToast = (key: FlashToastKey) => writeStorage(FLASH_KEY, key, { session: true });

/** Reads and clears the pending toast (once). */
export function takeFlashToast(): FlashToastKey | null {
  const value = readStorage(FLASH_KEY, { session: true });
  if (value === null) return null;
  writeStorage(FLASH_KEY, null, { session: true });
  return (FLASH_TOAST_KEYS as readonly string[]).includes(value) ? (value as FlashToastKey) : null;
}
