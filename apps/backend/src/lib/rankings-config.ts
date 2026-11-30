import {
  RANKING_CONFIG_KEYS,
  RANKING_DEFAULT_CONFIG,
  applyRankingConfigPatch,
  mergeRankingConfig,
  type RankingConfig,
  type RankingConfigPatch,
} from '@rutamigo/config';
import { query, withTransaction, type Queryable } from './db';
import { iso } from './users';

/**
 * Live scoring config (ranking_config, one jsonb object per key). What is stored is merged over
 * RANKING_DEFAULT_CONFIG, so a missing or broken key never breaks scoring.
 */

export interface RankingConfigState {
  config: RankingConfig;
  defaults: RankingConfig;
  /** Last change of any key; null if never stored. */
  updatedAt: string | null;
}

interface ConfigRow {
  key: string;
  value: unknown;
  updated_at: Date | string | null;
}

const toState = (rows: ConfigRow[]): RankingConfigState => {
  const stored = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  const latest = rows
    .map((r) => (r.updated_at ? new Date(r.updated_at).getTime() : 0))
    .reduce((a, b) => Math.max(a, b), 0);
  return {
    config: mergeRankingConfig(stored),
    defaults: RANKING_DEFAULT_CONFIG,
    updatedAt: latest > 0 ? iso(new Date(latest)) : null,
  };
};

export async function getRankingConfigState(db: Queryable = { query }): Promise<RankingConfigState> {
  const result = await db.query<ConfigRow>('SELECT key, value, updated_at FROM ranking_config');
  return toState(result.rows);
}

export async function getRankingConfig(db: Queryable = { query }): Promise<RankingConfig> {
  return (await getRankingConfigState(db)).config;
}

/**
 * Applies a validated patch (parseRankingConfigPatch) and stores the full value of each touched
 * key, with the admin who changed it. Rows are locked so two admins never lose each other's change.
 * Takes effect on the next refresh (finalized months never change).
 */
export async function updateRankingConfig(patch: RankingConfigPatch, adminId: string): Promise<RankingConfigState> {
  return withTransaction(async (client) => {
    const current = await client.query<ConfigRow>(
      'SELECT key, value, updated_at FROM ranking_config ORDER BY key FOR UPDATE'
    );
    const next = applyRankingConfigPatch(toState(current.rows).config, patch);
    for (const key of RANKING_CONFIG_KEYS) {
      if (patch[key] === undefined) continue;
      await client.query(
        `INSERT INTO ranking_config (key, value, updated_by) VALUES ($1, $2::jsonb, $3)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by`,
        [key, JSON.stringify(next[key]), adminId]
      );
    }
    const saved = await client.query<ConfigRow>('SELECT key, value, updated_at FROM ranking_config');
    return toState(saved.rows);
  });
}
