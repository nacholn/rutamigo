import {
  normalizeDemoEmail,
  parseProfilePayload,
  type DemoImportItemResult,
  type DemoImportResult,
  type ProfilePayload,
} from '@rutamigo/config';
import { query } from './db';
import { checkEnvelope, invalidRow, isPlainObject, isReportRow, unknownKey, type Checked } from './import-common';
import { getMunicipality } from './municipalities';
import { createProfile } from './profile';
import { activeSportSlugs } from './sports';
import { getSupabaseAdmin } from './supabase-admin';

/**
 * Import of demo people from a JSON file (POST /api/webadmin/users/import, PRE only: the
 * endpoint answers 403 unless DEMO_IMPORT_ENABLED). Each item becomes a confirmed Supabase
 * account (@yopmail.com, the shared DEMO_USER_PASSWORD) plus a finished profile, as if the
 * person had done the onboarding. Key: the email (an existing profile is skipped).
 */

const ITEM_FIELDS = ['email', 'name', 'bio', 'municipalityId', 'locale', 'sports'] as const;

export interface PreparedUser {
  index: number;
  key: string;
  title: string;
  profile: Required<Pick<ProfilePayload, 'name' | 'municipalityId' | 'sports'>> & Pick<ProfilePayload, 'bio' | 'locale'>;
}

export type UserBundleCheck = { ok: true; items: Checked<PreparedUser>[] } | { ok: false; error: string; field: string };

/** Validates the file and every item with the onboarding parser. */
export function checkUserBundle(body: Record<string, unknown>): UserBundleCheck {
  const envelope = checkEnvelope(body);
  if (!envelope.ok) return envelope;
  const seen = new Set<string>();
  const items = envelope.items.map((raw, index): Checked<PreparedUser> => {
    const item = isPlainObject(raw) ? raw : {};
    const label = typeof item.email === 'string' ? item.email : '';
    const title = typeof item.name === 'string' ? item.name : '';
    const bad = (field: string) => invalidRow(index, label, title, field);
    if (!isPlainObject(raw)) return bad('item');
    const extra = unknownKey(item, ITEM_FIELDS);
    if (extra) return bad(extra);
    const email = normalizeDemoEmail(item.email);
    if (!email || seen.has(email)) return bad('email');
    seen.add(email);

    const { email: _email, ...fields } = item;
    void _email;
    const parsed = parseProfilePayload({ ...fields, acceptTerms: true }, 'create');
    if (!parsed.ok) return bad(parsed.index === undefined ? parsed.field : `${parsed.field}.${parsed.index}`);
    const v = parsed.value;
    return {
      index,
      key: email,
      title: v.name!,
      profile: { name: v.name!, municipalityId: v.municipalityId!, sports: v.sports!, bio: v.bio, locale: v.locale },
    };
  });
  return { ok: true, items };
}

async function profileExists(email: string): Promise<boolean> {
  const result = await query('/* import:user-exists */ SELECT 1 FROM profiles WHERE LOWER(email) = $1', [email]);
  return (result.rowCount ?? 0) > 0;
}

/** The Supabase id of an account that already has `email` (scans the first pages of users). */
async function findAuthUserId(email: string): Promise<string | null> {
  const admin = getSupabaseAdmin();
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error(`Supabase listUsers failed (status ${error.status ?? 'unknown'})`);
    const match = data.users.find((u) => u.email?.toLowerCase() === email);
    if (match) return match.id;
    if (data.users.length < 1000) return null;
  }
  return null;
}

/**
 * Creates (or finds) the confirmed account. `created` tells whether it is new, so a failed
 * profile can remove it again.
 */
async function ensureAuthUser(email: string, password: string): Promise<{ id: string; created: boolean }> {
  const { data, error } = await getSupabaseAdmin().auth.admin.createUser({ email, password, email_confirm: true });
  if (!error && data.user) return { id: data.user.id, created: true };
  const { status, code } = (error ?? {}) as { status?: number; code?: string };
  if (code === 'email_exists' || status === 422) {
    const id = await findAuthUserId(email);
    if (id) return { id, created: false };
  }
  throw new Error(`Supabase createUser failed (status ${status ?? 'unknown'}, code ${code ?? 'unknown'})`);
}

/** The first reference the database rejects (town, inactive sport), as a report field. */
async function badReference(item: PreparedUser): Promise<string | null> {
  if (!(await getMunicipality(item.profile.municipalityId))) return 'municipalityId';
  const active = await activeSportSlugs(item.profile.sports.map((s) => s.sport));
  const index = item.profile.sports.findIndex((s) => !active.has(s.sport));
  return index === -1 ? null : `sports.${index}`;
}

/** Runs a checked bundle, one person after another (each account + profile on its own). */
export async function importUserBundle(
  check: Extract<UserBundleCheck, { ok: true }>,
  options: { dryRun: boolean; password: string }
): Promise<DemoImportResult> {
  const results: DemoImportItemResult[] = [];
  for (const item of check.items) {
    if (isReportRow(item)) {
      results.push(item);
      continue;
    }
    const row = { index: item.index, key: item.key, title: item.title };
    try {
      if (await profileExists(item.key)) {
        results.push({ ...row, status: 'skipped', reason: 'exists' });
        continue;
      }
      const field = await badReference(item);
      if (field) {
        results.push({ ...row, status: 'failed', reason: 'invalid', field });
        continue;
      }
      if (options.dryRun) {
        results.push({ ...row, status: 'valid' });
        continue;
      }
      const account = await ensureAuthUser(item.key, options.password);
      try {
        const created = await createProfile(account.id, item.key, item.profile);
        if (!created) {
          results.push({ ...row, status: 'skipped', reason: 'exists' });
          continue;
        }
      } catch (error) {
        if (account.created) {
          await getSupabaseAdmin()
            .auth.admin.deleteUser(account.id)
            .catch((e: unknown) => console.error('[UserImport] cleanup error:', e));
        }
        throw error;
      }
      results.push({ ...row, status: 'created', id: account.id });
    } catch (error) {
      console.error('[UserImport] item error:', error);
      results.push({ ...row, status: 'failed', reason: 'error' });
    }
  }
  return { dryRun: options.dryRun, items: results };
}
