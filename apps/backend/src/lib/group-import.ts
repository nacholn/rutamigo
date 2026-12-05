import {
  DEMO_IMPORT_LIMITS,
  isDemoGroupSlug,
  isGroupRole,
  normalizeDemoEmail,
  parseGroupPayload,
  type DemoImportItemResult,
  type DemoImportPhoto,
  type DemoImportResult,
  type GroupRole,
} from '@rutamigo/config';
import { createGroupInTx, type NewGroup } from './admin-groups';
import { isUniqueViolation } from './article-api';
import { syncGroupChatMembers } from './chat-membership';
import { query, withTransaction } from './db';
import { swapGroupMainImage } from './entity-images';
import { RESERVED_GROUP_SLUGS, refreshMemberCount } from './groups';
import {
  activeUserIdsByEmail,
  attachImportedImage,
  checkEnvelope,
  invalidRow,
  isPlainObject,
  isReportRow,
  parseImportPhoto,
  unknownKey,
  type Checked,
} from './import-common';
import { getMunicipality } from './municipalities';

/**
 * Import of groups from a JSON file (POST /api/webadmin/groups/import, seed data). Each item is
 * the admin create payload plus a fixed `slug` (the key: an existing slug is skipped),
 * `ownerEmail`, `members` and a Commons `cover`. People are referenced by the email of an
 * active profile (imported before with the users file).
 */

const GROUP_FIELDS = [
  'name',
  'description',
  'type',
  'municipalityId',
  'visibility',
  'joinPolicy',
  'maxMeetupParticipants',
  'attendanceEnabled',
  'sexes',
  'websiteUrl',
  'instagramUrl',
  'metaDescription',
  'showJoinConfirmation',
  'sports',
] as const;
const ITEM_FIELDS: readonly string[] = [...GROUP_FIELDS, 'slug', 'ownerEmail', 'members', 'cover'];

export interface PreparedGroup {
  index: number;
  key: string;
  title: string;
  group: NewGroup;
  ownerEmail: string;
  members: { email: string; role: Exclude<GroupRole, 'owner'> }[];
  cover: DemoImportPhoto | null;
}

export type GroupBundleCheck = { ok: true; items: Checked<PreparedGroup>[] } | { ok: false; error: string; field: string };

function parseMembers(raw: unknown, owner: string): PreparedGroup['members'] | null {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.length > DEMO_IMPORT_LIMITS.maxMembers) return null;
  const seen = new Set<string>([owner]);
  const members: PreparedGroup['members'] = [];
  for (const m of raw) {
    if (!isPlainObject(m) || unknownKey(m, ['email', 'role'])) return null;
    const email = normalizeDemoEmail(m.email);
    const role = m.role ?? 'member';
    if (!email || seen.has(email) || !isGroupRole(role) || role === 'owner') return null;
    seen.add(email);
    members.push({ email, role });
  }
  return members;
}

/** Validates the file and every item; invalid items become `failed` rows of the report. */
export function checkGroupBundle(body: Record<string, unknown>): GroupBundleCheck {
  const envelope = checkEnvelope(body);
  if (!envelope.ok) return envelope;
  const seen = new Set<string>();
  const items = envelope.items.map((raw, index): Checked<PreparedGroup> => {
    const item = isPlainObject(raw) ? raw : {};
    const key = typeof item.slug === 'string' ? item.slug : '';
    const title = typeof item.name === 'string' ? item.name : '';
    const bad = (field: string) => invalidRow(index, key, title, field);
    if (!isPlainObject(raw)) return bad('item');
    const extra = unknownKey(item, ITEM_FIELDS);
    if (extra) return bad(extra);
    if (!isDemoGroupSlug(item.slug) || RESERVED_GROUP_SLUGS.has(item.slug)) return bad('slug');
    if (seen.has(item.slug)) return bad('slug');
    seen.add(item.slug);

    const fields = Object.fromEntries(GROUP_FIELDS.filter((f) => item[f] !== undefined).map((f) => [f, item[f]]));
    const parsed = parseGroupPayload(fields, 'create');
    if (!parsed.ok) return bad(parsed.field);
    const ownerEmail = normalizeDemoEmail(item.ownerEmail);
    if (!ownerEmail) return bad('ownerEmail');
    const members = parseMembers(item.members, ownerEmail);
    if (!members) return bad('members');
    const cover = parseImportPhoto(item.cover, 'cover');
    if (!cover.ok) return bad(cover.field);
    return {
      index,
      key: item.slug,
      title: parsed.value.name!,
      group: parsed.value as NewGroup,
      ownerEmail,
      members,
      cover: cover.value,
    };
  });
  return { ok: true, items };
}

async function slugTaken(slug: string): Promise<boolean> {
  if (RESERVED_GROUP_SLUGS.has(slug)) return true;
  const result = await query('/* import:group-slug */ SELECT 1 FROM groups WHERE slug = $1', [slug]);
  return (result.rowCount ?? 0) > 0;
}

/** Creates the group with its owner, then the members (one transaction), then the cover. */
async function createImportedGroup(item: PreparedGroup, people: Map<string, string>, admin: string): Promise<string> {
  const ownerId = people.get(item.ownerEmail)!;
  const id = await withTransaction(async (db) => {
    const created = await createGroupInTx(db, item.group, ownerId, admin, { slug: item.key });
    const memberIds: string[] = [];
    for (const m of item.members) {
      const userId = people.get(m.email)!;
      memberIds.push(userId);
      await db.query(
        `/* import:group-member */ INSERT INTO group_members (group_id, user_id, role, status, approved_by)
         VALUES ($1, $2, $3, 'active', $4) ON CONFLICT (group_id, user_id) DO NOTHING`,
        [created.id, userId, m.role, admin]
      );
    }
    if (memberIds.length) {
      await refreshMemberCount(db, created.id);
      await syncGroupChatMembers(db, created.id, memberIds);
    }
    return created.id;
  });
  return id;
}

/**
 * Runs a checked bundle: `dryRun` only reports (`valid` / `skipped` / `failed`); otherwise the
 * groups are created one after another, each in its own transaction.
 */
export async function importGroupBundle(
  check: Extract<GroupBundleCheck, { ok: true }>,
  options: { dryRun: boolean; adminUserId: string }
): Promise<DemoImportResult> {
  const emails = check.items.flatMap((i) => (isReportRow(i) ? [] : [i.ownerEmail, ...i.members.map((m) => m.email)]));
  const people = await activeUserIdsByEmail([...new Set(emails)]);
  const results: DemoImportItemResult[] = [];

  for (const item of check.items) {
    if (isReportRow(item)) {
      results.push(item);
      continue;
    }
    const row = { index: item.index, key: item.key, title: item.title };
    try {
      if (await slugTaken(item.key)) {
        results.push({ ...row, status: 'skipped', reason: 'exists' });
        continue;
      }
      if (!people.has(item.ownerEmail)) {
        results.push({ ...row, status: 'failed', reason: 'ref', field: 'ownerEmail' });
        continue;
      }
      const missing = item.members.findIndex((m) => !people.has(m.email));
      if (missing !== -1) {
        results.push({ ...row, status: 'failed', reason: 'ref', field: `members.${missing}` });
        continue;
      }
      if (item.group.municipalityId && !(await getMunicipality(item.group.municipalityId))) {
        results.push({ ...row, status: 'failed', reason: 'invalid', field: 'municipalityId' });
        continue;
      }
      if (options.dryRun) {
        results.push({ ...row, status: 'valid' });
        continue;
      }
      const id = await createImportedGroup(item, people, options.adminUserId);
      const cover = item.cover;
      const withCover = cover
        ? await attachImportedImage(cover, 'groups', id, async (pathBase) => {
            await swapGroupMainImage(id, pathBase, { activeOnly: false });
            await query('/* import:group-credit */ UPDATE groups SET main_image_credit = $1 WHERE id = $2', [
              cover.credit,
              id,
            ]);
          })
        : true;
      results.push({ ...row, status: 'created', id, ...(withCover ? {} : { reason: 'image' as const }) });
    } catch (error) {
      if (isUniqueViolation(error)) {
        results.push({ ...row, status: 'skipped', reason: 'exists' });
        continue;
      }
      console.error('[GroupImport] item error:', error);
      results.push({ ...row, status: 'failed', reason: 'error' });
    }
  }
  return { dryRun: options.dryRun, items: results };
}
