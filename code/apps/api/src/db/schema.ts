import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  doublePrecision,
  index,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const systemMeta = pgTable('system_meta', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// Better Auth core tables.
export const user = pgTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').notNull().default(false),
  image: text('image'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const account = pgTable(
  'account',
  {
    id: text('id').primaryKey(),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: timestamp('access_token_expires_at', { withTimezone: true }),
    refreshTokenExpiresAt: timestamp('refresh_token_expires_at', { withTimezone: true }),
    scope: text('scope'),
    password: text('password'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('account_user_id_idx').on(table.userId)],
);

export const verification = pgTable('verification', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// Workspace is the canonical domain name for the Better Auth organization model.
export const workspace = pgTable('workspace', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  logo: text('logo'),
  metadata: text('metadata'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const session = pgTable(
  'session',
  {
    id: text('id').primaryKey(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    token: text('token').notNull().unique(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    activeWorkspaceId: text('active_workspace_id').references(() => workspace.id, {
      onDelete: 'set null',
    }),
  },
  (table) => [index('session_user_id_idx').on(table.userId)],
);

export const member = pgTable(
  'member',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    role: text('role').notNull().default('Viewer'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('member_workspace_id_idx').on(table.workspaceId),
    index('member_user_id_idx').on(table.userId),
    uniqueIndex('member_workspace_user_unique').on(table.workspaceId, table.userId),
    uniqueIndex('member_single_owner_idx')
      .on(table.workspaceId)
      .where(sql`${table.role} = 'Owner'`),
    check('member_role_check', sql`${table.role} in ('Owner', 'Editor', 'Viewer')`),
  ],
);

export const invitation = pgTable(
  'invitation',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    email: text('email').notNull(),
    role: text('role').notNull(),
    status: text('status').notNull().default('pending'),
    inviterId: text('inviter_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('invitation_workspace_id_idx').on(table.workspaceId),
    index('invitation_email_idx').on(table.email),
    check('invitation_role_check', sql`${table.role} in ('Editor', 'Viewer')`),
  ],
);

export const gateway = pgTable(
  'gateway',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description'),
    mqttUsername: text('mqtt_username').notNull().unique(),
    mqttClientId: text('mqtt_client_id').notNull().unique(),
    credentialState: text('credential_state').notNull().default('active'),
    credentialHash: text('credential_hash'),
    aclSyncStatus: text('acl_sync_status').notNull().default('pending'),
    isDemo: boolean('is_demo').notNull().default(false),
    online: boolean('online').notNull().default(false),
    statusChangedAt: timestamp('status_changed_at', { withTimezone: true }),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('gateway_workspace_id_idx').on(table.workspaceId),
    index('gateway_workspace_online_idx').on(table.workspaceId, table.online),
    check(
      'gateway_credential_state_check',
      sql`${table.credentialState} in ('active', 'needs_rotation')`,
    ),
    check(
      'gateway_acl_sync_status_check',
      sql`${table.aclSyncStatus} in ('synced', 'pending', 'needs_rotation', 'error')`,
    ),
  ],
);

export const device = pgTable(
  'device',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    gatewayId: text('gateway_id')
      .notNull()
      .references(() => gateway.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    key: text('key').notNull(),
    description: text('description'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('device_workspace_id_idx').on(table.workspaceId),
    index('device_gateway_id_idx').on(table.gatewayId),
    uniqueIndex('device_gateway_key_unique').on(table.gatewayId, table.key),
  ],
);

export const tag = pgTable(
  'tag',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    gatewayId: text('gateway_id')
      .notNull()
      .references(() => gateway.id, { onDelete: 'cascade' }),
    deviceId: text('device_id')
      .notNull()
      .references(() => device.id, { onDelete: 'cascade' }),
    key: text('key').notNull(),
    name: text('name').notNull(),
    dataType: text('data_type').notNull(),
    accessMode: text('access_mode').notNull().default('ro'),
    unit: text('unit'),
    min: doublePrecision('min'),
    max: doublePrecision('max'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('tag_workspace_id_idx').on(table.workspaceId),
    index('tag_gateway_id_idx').on(table.gatewayId),
    index('tag_device_id_idx').on(table.deviceId),
    // Canonical MQTT telemetry payload keys live in a flat per-Gateway namespace.
    uniqueIndex('tag_gateway_key_unique').on(table.gatewayId, table.key),
    check('tag_data_type_check', sql`${table.dataType} in ('number', 'boolean', 'string')`),
    check('tag_access_mode_check', sql`${table.accessMode} in ('ro', 'rw')`),
    check(
      'tag_numeric_bounds_check',
      sql`(${table.dataType} = 'number' and (${table.min} is null or ${table.max} is null or ${table.min} <= ${table.max})) or (${table.dataType} <> 'number' and ${table.min} is null and ${table.max} is null)`,
    ),
  ],
);

export const telemetry = pgTable(
  'telemetry',
  {
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    gatewayId: text('gateway_id')
      .notNull()
      .references(() => gateway.id, { onDelete: 'cascade' }),
    deviceId: text('device_id')
      .notNull()
      .references(() => device.id, { onDelete: 'cascade' }),
    tagId: text('tag_id')
      .notNull()
      .references(() => tag.id, { onDelete: 'cascade' }),
    ts: timestamp('ts', { withTimezone: true }).notNull(),
    valueNum: doublePrecision('value_num'),
    valueBool: boolean('value_bool'),
    valueText: text('value_text'),
    quality: text('quality').notNull().default('good'),
  },
  (table) => [
    primaryKey({ columns: [table.tagId, table.ts] }),
    index('telemetry_tag_ts_desc_idx').on(table.tagId, table.ts.desc()),
    index('telemetry_workspace_ts_desc_idx').on(table.workspaceId, table.ts.desc()),
    check('telemetry_quality_check', sql`${table.quality} in ('good', 'bad', 'uncertain')`),
    check(
      'telemetry_single_value_check',
      sql`num_nonnulls(${table.valueNum}, ${table.valueBool}, ${table.valueText}) = 1`,
    ),
  ],
);

export const command = pgTable(
  'command',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    gatewayId: text('gateway_id')
      .notNull()
      .references(() => gateway.id, { onDelete: 'cascade' }),
    deviceId: text('device_id')
      .notNull()
      .references(() => device.id, { onDelete: 'cascade' }),
    tagId: text('tag_id')
      .notNull()
      .references(() => tag.id, { onDelete: 'cascade' }),
    issuedByUserId: text('issued_by_user_id').references(() => user.id, {
      onDelete: 'set null',
    }),
    valueNum: doublePrecision('value_num'),
    valueBool: boolean('value_bool'),
    valueText: text('value_text'),
    status: text('status').notNull().default('pending'),
    errorReason: text('error_reason'),
    issuedAt: timestamp('issued_at', { withTimezone: true }).notNull().defaultNow(),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
  },
  (table) => [
    index('command_device_issued_idx').on(table.deviceId, table.issuedAt.desc()),
    index('command_workspace_gateway_idx').on(table.workspaceId, table.gatewayId),
    index('command_status_sent_idx').on(table.status, table.sentAt),
    check(
      'command_status_check',
      sql`${table.status} in ('pending', 'sent', 'succeeded', 'failed', 'timeout')`,
    ),
    check(
      'command_single_value_check',
      sql`num_nonnulls(${table.valueNum}, ${table.valueBool}, ${table.valueText}) = 1`,
    ),
  ],
);
