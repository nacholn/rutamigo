/* eslint-disable camelcase */

/**
 * Rutamigo — chat (Block 9): ONE model for direct messages, group chats and meetup chats
 * (Bicicita had two: messages + group_messages, with one read row per message per user).
 *
 * - conversations: kind dm | group | meetup. A group has exactly one conversation (UNIQUE
 *   group_id), so does a meetup (UNIQUE meetup_id); a DM is the ordered pair
 *   (dm_user_low < dm_user_high, UNIQUE). A CHECK ties each kind to its columns.
 *   last_message_id / last_message_at = the list order and the preview (bumped in code).
 * - conversation_members: PK (conversation_id, user_id). `last_read_message_id` is the read
 *   WATERMARK (messages.id is monotonic per conversation), so "unread" is one indexed range
 *   count instead of a row per message. `left_at` keeps the row (and the watermark) when someone
 *   leaves a group / meetup; rejoining clears it. `muted_until` silences notifications.
 * - messages: bigserial id (keyset cursor + watermark). kind user | system; body ≤ 2000 code
 *   points; image_path_base (folder `chats`); reply_to_id must be in the SAME conversation —
 *   enforced by a composite FK (reply_to_id, conversation_id) → messages (id, conversation_id);
 *   soft delete (deleted_at clears body and image, CHECK); system messages have no sender and a
 *   system_code (+ subject_id for member_joined / member_left). Index (conversation_id, id) for
 *   the keyset and (sender_id, created_at) for the rate limit.
 * - message_reactions: PK (message_id, user_id, emoji); the emoji whitelist lives in the config
 *   (REACTION_EMOJIS), the DB only bounds the length.
 * - Backfill (idempotent, ON CONFLICT DO NOTHING): a conversation per existing group and meetup,
 *   with the active group members, and the organiser + participants (+ active group owner /
 *   admins for scheduled or in-progress meetups) of every meetup. Exported so the tests can run
 *   it twice.
 */

export const shorthands = undefined;

/** Idempotent backfill statements (run by `up`, re-runnable). */
export const BACKFILL_SQL = [
  `INSERT INTO conversations (kind, group_id)
   SELECT 'group', g.id FROM groups g
   ON CONFLICT (group_id) DO NOTHING`,
  `INSERT INTO conversation_members (conversation_id, user_id, joined_at)
   SELECT c.id, gm.user_id, gm.joined_at
   FROM group_members gm
   JOIN conversations c ON c.group_id = gm.group_id
   WHERE gm.status = 'active'
   ON CONFLICT (conversation_id, user_id) DO NOTHING`,
  `INSERT INTO conversations (kind, meetup_id)
   SELECT 'meetup', m.id FROM meetups m
   ON CONFLICT (meetup_id) DO NOTHING`,
  `INSERT INTO conversation_members (conversation_id, user_id)
   SELECT DISTINCT c.id, u.user_id
   FROM conversations c
   JOIN meetups m ON m.id = c.meetup_id
   CROSS JOIN LATERAL (
     SELECT m.created_by AS user_id WHERE m.created_by IS NOT NULL
     UNION
     SELECT mp.user_id FROM meetup_participants mp WHERE mp.meetup_id = m.id
     UNION
     SELECT gm.user_id FROM group_members gm
     WHERE gm.group_id = m.group_id AND gm.status = 'active' AND gm.role IN ('owner', 'admin')
       AND m.status IN ('scheduled', 'in_progress')
   ) u
   ON CONFLICT (conversation_id, user_id) DO NOTHING`,
];

export const up = async (pgm) => {
  pgm.createTable('conversations', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    kind: { type: 'varchar(10)', notNull: true, check: "kind IN ('dm', 'group', 'meetup')" },
    group_id: { type: 'uuid', references: 'groups', onDelete: 'CASCADE', unique: true },
    meetup_id: { type: 'uuid', references: 'meetups', onDelete: 'CASCADE', unique: true },
    dm_user_low: { type: 'uuid', references: 'profiles(user_id)', onDelete: 'CASCADE' },
    dm_user_high: { type: 'uuid', references: 'profiles(user_id)', onDelete: 'CASCADE' },
    // FK added after `messages` exists.
    last_message_id: { type: 'bigint' },
    last_message_at: { type: 'timestamptz' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('NOW()') },
    updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('NOW()') },
  });
  pgm.addConstraint('conversations', 'conversations_kind_columns', {
    check: `(kind = 'dm' AND dm_user_low IS NOT NULL AND dm_user_high IS NOT NULL AND dm_user_low < dm_user_high
               AND group_id IS NULL AND meetup_id IS NULL)
         OR (kind = 'group' AND group_id IS NOT NULL
               AND meetup_id IS NULL AND dm_user_low IS NULL AND dm_user_high IS NULL)
         OR (kind = 'meetup' AND meetup_id IS NOT NULL
               AND group_id IS NULL AND dm_user_low IS NULL AND dm_user_high IS NULL)`,
  });
  pgm.addConstraint('conversations', 'conversations_dm_pair_key', { unique: ['dm_user_low', 'dm_user_high'] });
  // "DMs of user X" from the high side (the unique index serves the low side).
  pgm.sql('CREATE INDEX conversations_dm_user_high_idx ON conversations (dm_user_high) WHERE kind = \'dm\'');
  pgm.sql(`CREATE TRIGGER update_conversations_updated_at BEFORE UPDATE ON conversations
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();`);

  pgm.createTable(
    'conversation_members',
    {
      conversation_id: { type: 'uuid', notNull: true, references: 'conversations', onDelete: 'CASCADE' },
      user_id: { type: 'uuid', notNull: true, references: 'profiles(user_id)', onDelete: 'CASCADE' },
      joined_at: { type: 'timestamptz', notNull: true, default: pgm.func('NOW()') },
      // Watermark (a messages.id), not a reference: no FK.
      last_read_message_id: { type: 'bigint' },
      last_read_at: { type: 'timestamptz' },
      muted_until: { type: 'timestamptz' },
      left_at: { type: 'timestamptz' },
    },
    { constraints: { primaryKey: ['conversation_id', 'user_id'] } }
  );
  pgm.createIndex('conversation_members', ['user_id', 'left_at'], { name: 'conversation_members_user_idx' });

  pgm.createTable('messages', {
    id: { type: 'bigserial', primaryKey: true },
    conversation_id: { type: 'uuid', notNull: true, references: 'conversations', onDelete: 'CASCADE' },
    sender_id: { type: 'uuid', references: 'profiles(user_id)', onDelete: 'SET NULL' },
    kind: { type: 'varchar(10)', notNull: true, default: 'user', check: "kind IN ('user', 'system')" },
    body: { type: 'text' },
    image_path_base: { type: 'varchar(200)' },
    reply_to_id: { type: 'bigint' },
    system_code: { type: 'varchar(40)' },
    subject_id: { type: 'uuid', references: 'profiles(user_id)', onDelete: 'SET NULL' },
    data: { type: 'jsonb', notNull: true, default: pgm.func("'{}'::jsonb") },
    edited_at: { type: 'timestamptz' },
    deleted_at: { type: 'timestamptz' },
    deleted_by: { type: 'uuid', references: 'profiles(user_id)', onDelete: 'SET NULL' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('NOW()') },
  });
  pgm.addConstraint('messages', 'messages_body_length', {
    check: 'body IS NULL OR char_length(body) BETWEEN 1 AND 2000',
  });
  pgm.addConstraint('messages', 'messages_data_object', { check: "jsonb_typeof(data) = 'object'" });
  pgm.addConstraint('messages', 'messages_kind_shape', {
    check: `(kind = 'system' AND system_code IS NOT NULL AND sender_id IS NULL AND image_path_base IS NULL
               AND reply_to_id IS NULL)
         OR (kind = 'user' AND system_code IS NULL AND subject_id IS NULL
               AND (deleted_at IS NOT NULL OR body IS NOT NULL OR image_path_base IS NOT NULL))`,
  });
  pgm.addConstraint('messages', 'messages_deleted_cleared', {
    check: 'deleted_at IS NULL OR (body IS NULL AND image_path_base IS NULL)',
  });
  // Keyset (conversation_id, id) — scanned backwards for "newest first" — and the target of the
  // same-conversation reply FK.
  pgm.addConstraint('messages', 'messages_conversation_id_key', { unique: ['conversation_id', 'id'] });
  pgm.sql(`ALTER TABLE messages ADD CONSTRAINT messages_reply_same_conversation
    FOREIGN KEY (reply_to_id, conversation_id) REFERENCES messages (id, conversation_id)
    ON DELETE SET NULL (reply_to_id)`);
  pgm.sql('CREATE INDEX messages_reply_to_idx ON messages (reply_to_id) WHERE reply_to_id IS NOT NULL');
  pgm.sql('CREATE INDEX messages_sender_created_idx ON messages (sender_id, created_at DESC) WHERE sender_id IS NOT NULL');
  pgm.sql(
    'CREATE UNIQUE INDEX messages_image_path_base_key ON messages (image_path_base) WHERE image_path_base IS NOT NULL'
  );

  pgm.addConstraint('conversations', 'conversations_last_message_fk', {
    foreignKeys: { columns: 'last_message_id', references: 'messages(id)', onDelete: 'SET NULL' },
  });

  pgm.createTable(
    'message_reactions',
    {
      message_id: { type: 'bigint', notNull: true, references: 'messages', onDelete: 'CASCADE' },
      user_id: { type: 'uuid', notNull: true, references: 'profiles(user_id)', onDelete: 'CASCADE' },
      emoji: { type: 'varchar(16)', notNull: true, check: 'char_length(emoji) BETWEEN 1 AND 16' },
      created_at: { type: 'timestamptz', notNull: true, default: pgm.func('NOW()') },
    },
    { constraints: { primaryKey: ['message_id', 'user_id', 'emoji'] } }
  );

  for (const statement of BACKFILL_SQL) pgm.sql(statement);
};

export const down = async (pgm) => {
  pgm.dropConstraint('conversations', 'conversations_last_message_fk');
  pgm.dropTable('message_reactions');
  pgm.dropTable('messages');
  pgm.dropTable('conversation_members');
  pgm.dropTable('conversations');
};
