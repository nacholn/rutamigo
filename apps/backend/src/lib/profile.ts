import type { Profile, ProfilePayload, ProfileSport, SupportedLocale } from '@rutamigo/config';
import { query, withTransaction, type Queryable } from './db';
import { MUNICIPALITY_COLUMNS, toMunicipality } from './municipalities';

interface ProfileRow {
  id: string;
  user_id: string;
  email: string;
  name: string;
  bio: string | null;
  avatar_path_base: string | null;
  locale: SupportedLocale;
  is_admin: boolean;
  is_active: boolean;
  last_login_at: Date | null;
  created_at: Date;
  updated_at: Date;
  municipality: {
    id: string;
    name: string;
    province_code: string;
    province_name: string;
    latitude: number;
    longitude: number;
  } | null;
  sports: {
    sport: ProfileSport['sport'];
    level: ProfileSport['level'];
    discipline_slugs: ProfileSport['disciplines'];
    pace_sec_per_km: number | null;
    attributes: ProfileSport['attributes'] | null;
    is_primary: boolean;
  }[];
}

const iso = (d: Date | null) => (d ? new Date(d).toISOString() : null);

export function toProfile(row: ProfileRow): Profile {
  return {
    id: row.id,
    userId: row.user_id,
    email: row.email,
    name: row.name,
    bio: row.bio,
    avatarPathBase: row.avatar_path_base,
    locale: row.locale,
    municipality: row.municipality ? toMunicipality(row.municipality) : null,
    isAdmin: row.is_admin,
    isActive: row.is_active,
    sports: row.sports.map((s) => ({
      sport: s.sport,
      level: s.level,
      disciplines: s.discipline_slugs,
      paceSecPerKm: s.pace_sec_per_km,
      attributes: s.attributes ?? {},
      isPrimary: s.is_primary,
    })),
    lastLoginAt: iso(row.last_login_at),
    createdAt: iso(row.created_at) as string,
    updatedAt: iso(row.updated_at) as string,
  };
}

/** The user's own profile with their town and sports; null while sign-up is unfinished. */
export async function getProfileByUserId(userId: string): Promise<Profile | null> {
  const result = await query<ProfileRow>(
    `SELECT p.id, p.user_id, p.email, p.name, p.bio, p.avatar_path_base, p.locale,
            p.is_admin, p.is_active, p.last_login_at, p.created_at, p.updated_at,
            (SELECT row_to_json(m) FROM (SELECT ${MUNICIPALITY_COLUMNS} FROM municipalities
               WHERE id = p.municipality_id) m) AS municipality,
            COALESCE(
              (SELECT json_agg(json_build_object(
                        'sport', ps.sport, 'level', ps.level,
                        'discipline_slugs', ps.discipline_slugs,
                        'pace_sec_per_km', ps.pace_sec_per_km, 'attributes', ps.attributes,
                        'is_primary', ps.is_primary)
                      ORDER BY ps.is_primary DESC, ps.sport)
               FROM profile_sports ps WHERE ps.user_id = p.user_id),
              '[]'
            ) AS sports
     FROM profiles p
     WHERE p.user_id = $1`,
    [userId]
  );
  return result.rows[0] ? toProfile(result.rows[0]) : null;
}

/** Replaces every sport of the user (one row per sport, already validated by parseProfileSports). */
export async function replaceProfileSports(
  client: Queryable,
  userId: string,
  sports: ProfileSport[]
): Promise<void> {
  await client.query('DELETE FROM profile_sports WHERE user_id = $1', [userId]);
  for (const s of sports) {
    await client.query(
      `INSERT INTO profile_sports (user_id, sport, level, discipline_slugs, pace_sec_per_km, attributes, is_primary)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)`,
      [userId, s.sport, s.level, s.disciplines, s.paceSecPerKm, JSON.stringify(s.attributes ?? {}), s.isPrimary]
    );
  }
}

/**
 * Onboarding: creates the profile and its sports in one transaction. Returns false when the
 * user already had a profile (nothing is changed then).
 */
export async function createProfile(
  userId: string,
  email: string,
  input: Required<Pick<ProfilePayload, 'name' | 'municipalityId' | 'sports'>> &
    Pick<ProfilePayload, 'bio' | 'locale'>
): Promise<boolean> {
  return withTransaction(async (client) => {
    const inserted = await client.query(
      `INSERT INTO profiles (user_id, email, name, bio, municipality_id, locale,
                             accepted_terms_at, last_login_at, last_seen_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW(), NOW(), NOW())
       ON CONFLICT (user_id) DO NOTHING
       RETURNING id`,
      [userId, email, input.name, input.bio ?? null, input.municipalityId, input.locale ?? 'es']
    );
    if (inserted.rowCount === 0) return false;
    await replaceProfileSports(client, userId, input.sports);
    return true;
  });
}

/** Payload field → profiles column. Only these can be changed from the settings page. */
const UPDATABLE_COLUMNS = {
  name: 'name',
  bio: 'bio',
  municipalityId: 'municipality_id',
  locale: 'locale',
} as const satisfies Partial<Record<keyof ProfilePayload, string>>;

/**
 * Settings: updates the fields present in `input` (sports are replaced as a whole).
 * Returns false when the user has no profile.
 */
export async function updateProfile(userId: string, input: ProfilePayload): Promise<boolean> {
  return withTransaction(async (client) => {
    const sets: string[] = [];
    const params: unknown[] = [userId];
    for (const [field, column] of Object.entries(UPDATABLE_COLUMNS)) {
      const value = input[field as keyof typeof UPDATABLE_COLUMNS];
      if (value === undefined) continue;
      params.push(value);
      sets.push(`${column} = $${params.length}`);
    }

    // With only sports to change, still lock the row and confirm the profile exists.
    const result = sets.length
      ? await client.query(
          `UPDATE profiles SET ${sets.join(', ')} WHERE user_id = $1 RETURNING id`,
          params
        )
      : await client.query('SELECT id FROM profiles WHERE user_id = $1 FOR UPDATE', params);
    if (result.rowCount === 0) return false;

    if (input.sports) await replaceProfileSports(client, userId, input.sports);
    return true;
  });
}
