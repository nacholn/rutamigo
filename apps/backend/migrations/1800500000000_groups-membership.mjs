/* eslint-disable camelcase */

/**
 * Rutamigo — groups block (Block 3): membership, suggestions and invitations.
 *
 * Groups are created ONLY by platform admins (webadmin). People send suggestions, which an
 * admin approves (creating the group with its owner) or rejects.
 *
 * - groups.show_join_confirmation: whether the web asks for confirmation before joining.
 * - groups.member_count: active members, recomputed by the backend inside every transaction
 *   that changes memberships (never incremented blindly, so it cannot drift).
 * - groups.is_active: admin soft delete. Inactive groups disappear from every list.
 * - group_members.requested_at / approved_by: who approved a join request and when it was made.
 *   Pending rows can only be plain members; at most ONE owner per group (partial unique index).
 * - group_suggestions: what a person proposes; sports are validated against the catalogue in code.
 * - group_invitations: owner/admin → person; at most one pending per (group, invitee).
 */

export const shorthands = undefined;

export const up = async (pgm) => {
  // ── groups ─────────────────────────────────────────────────────────────────────
  pgm.addColumns('groups', {
    show_join_confirmation: {
      type: 'varchar(10)',
      notNull: true,
      default: 'ask',
      check: "show_join_confirmation IN ('always', 'ask', 'none')",
    },
    member_count: {
      type: 'integer',
      notNull: true,
      default: 0,
      check: 'member_count >= 0',
      comment: 'Active members; recomputed by the backend in the same transaction as each change',
    },
    is_active: {
      type: 'boolean',
      notNull: true,
      default: true,
      comment: 'false = removed by a platform admin (soft delete)',
    },
  });
  pgm.sql(`UPDATE groups g SET member_count =
             (SELECT COUNT(*) FROM group_members gm WHERE gm.group_id = g.id AND gm.status = 'active')`);
  // Name-sorted search (keyset on name, id) over live groups.
  pgm.sql('CREATE INDEX groups_active_name_idx ON groups (name, id) WHERE is_active');

  // ── group_members ──────────────────────────────────────────────────────────────
  pgm.addColumns('group_members', {
    requested_at: {
      type: 'timestamptz',
      comment: 'When they asked to join an approval group (NULL = joined directly or invited)',
    },
    approved_by: {
      type: 'uuid',
      references: 'profiles(user_id)',
      onDelete: 'SET NULL',
    },
  });
  pgm.addConstraint('group_members', 'group_members_pending_is_member', {
    check: "status = 'active' OR role = 'member'",
  });
  pgm.sql(
    "CREATE UNIQUE INDEX group_members_one_owner_idx ON group_members (group_id) WHERE role = 'owner'"
  );
  pgm.createIndex('group_members', ['group_id', 'status', 'role'], {
    name: 'group_members_group_status_role_idx',
  });
  pgm.createIndex('group_members', ['user_id', 'status'], { name: 'group_members_user_status_idx' });
  // Superseded by the two above.
  pgm.dropIndex('group_members', 'user_id');
  pgm.dropIndex('group_members', ['group_id', 'status']);

  // ── group_suggestions ──────────────────────────────────────────────────────────
  pgm.createTable('group_suggestions', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    user_id: {
      type: 'uuid',
      notNull: true,
      references: 'profiles(user_id)',
      onDelete: 'CASCADE',
    },
    name: { type: 'varchar(120)', notNull: true },
    description: { type: 'text' },
    sports: { type: 'text[]', notNull: true, default: '{}' },
    municipality_id: { type: 'char(5)', references: 'municipalities(id)' },
    type: {
      type: 'varchar(10)',
      notNull: true,
      default: 'general',
      check: "type IN ('club', 'local', 'general')",
    },
    status: {
      type: 'varchar(10)',
      notNull: true,
      default: 'pending',
      check: "status IN ('pending', 'approved', 'rejected')",
    },
    admin_note: { type: 'text' },
    created_group_id: { type: 'uuid', references: 'groups(id)', onDelete: 'SET NULL' },
    reviewed_by: { type: 'uuid', references: 'profiles(user_id)', onDelete: 'SET NULL' },
    reviewed_at: { type: 'timestamptz' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('CURRENT_TIMESTAMP') },
    updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('CURRENT_TIMESTAMP') },
  });
  pgm.addConstraint('group_suggestions', 'group_suggestions_name_not_empty', {
    check: 'length(trim(name)) > 0',
  });
  // Slugs are checked against the catalogue in code (a new sport needs no migration here).
  pgm.addConstraint('group_suggestions', 'group_suggestions_sports_not_empty', {
    check: "sports <> '{}'",
  });
  pgm.addConstraint('group_suggestions', 'group_suggestions_local_has_municipality', {
    check: "type <> 'local' OR municipality_id IS NOT NULL",
  });
  pgm.addConstraint('group_suggestions', 'group_suggestions_reviewed_when_answered', {
    check: "(status = 'pending') = (reviewed_at IS NULL)",
  });
  pgm.createIndex('group_suggestions', ['status', 'created_at'], {
    name: 'group_suggestions_status_created_idx',
  });
  pgm.sql(
    'CREATE INDEX group_suggestions_user_created_idx ON group_suggestions (user_id, created_at DESC, id DESC)'
  );
  pgm.sql(`
    CREATE TRIGGER group_suggestions_updated_at
    BEFORE UPDATE ON group_suggestions
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
  `);

  // ── group_invitations ──────────────────────────────────────────────────────────
  pgm.createTable('group_invitations', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    group_id: { type: 'uuid', notNull: true, references: 'groups(id)', onDelete: 'CASCADE' },
    inviter_id: { type: 'uuid', references: 'profiles(user_id)', onDelete: 'SET NULL' },
    invitee_id: {
      type: 'uuid',
      notNull: true,
      references: 'profiles(user_id)',
      onDelete: 'CASCADE',
    },
    status: {
      type: 'varchar(10)',
      notNull: true,
      default: 'pending',
      check: "status IN ('pending', 'accepted', 'declined', 'cancelled')",
    },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('CURRENT_TIMESTAMP') },
    responded_at: { type: 'timestamptz' },
  });
  pgm.addConstraint('group_invitations', 'group_invitations_not_self', {
    check: 'inviter_id IS NULL OR inviter_id <> invitee_id',
  });
  pgm.addConstraint('group_invitations', 'group_invitations_responded_when_answered', {
    check: "(status = 'pending') = (responded_at IS NULL)",
  });
  pgm.sql(`CREATE UNIQUE INDEX group_invitations_one_pending_idx
           ON group_invitations (group_id, invitee_id) WHERE status = 'pending'`);
  pgm.sql(`CREATE INDEX group_invitations_pending_invitee_idx
           ON group_invitations (invitee_id, created_at DESC, id DESC) WHERE status = 'pending'`);
  pgm.sql(`CREATE INDEX group_invitations_pending_group_idx
           ON group_invitations (group_id, created_at DESC, id DESC) WHERE status = 'pending'`);
};

export const down = async (pgm) => {
  pgm.dropTable('group_invitations');
  pgm.dropTable('group_suggestions');

  pgm.createIndex('group_members', ['group_id', 'status']);
  pgm.createIndex('group_members', 'user_id');
  pgm.dropIndex('group_members', ['user_id', 'status'], { name: 'group_members_user_status_idx' });
  pgm.dropIndex('group_members', ['group_id', 'status', 'role'], {
    name: 'group_members_group_status_role_idx',
  });
  pgm.sql('DROP INDEX group_members_one_owner_idx');
  pgm.dropConstraint('group_members', 'group_members_pending_is_member');
  pgm.dropColumns('group_members', ['requested_at', 'approved_by']);

  pgm.sql('DROP INDEX groups_active_name_idx');
  pgm.dropColumns('groups', ['show_join_confirmation', 'member_count', 'is_active']);
};
