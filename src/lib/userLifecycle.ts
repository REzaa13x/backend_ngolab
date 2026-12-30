export type UserAccountStatus = 'active' | 'suspended';

export interface CascadeFkSpec {
  table: string;
  constraint: string;
  column: string;
  refTable: string;
  refColumn: string;
}

export const MEMBERSHIP_CASCADE_FKS: CascadeFkSpec[] = [
  {
    table: 'members',
    constraint: 'fk_members_user_id',
    column: 'user_id',
    refTable: 'users',
    refColumn: 'id',
  },
  {
    table: 'member_identifiers',
    constraint: 'fk_member_identifiers_member_id',
    column: 'member_id',
    refTable: 'members',
    refColumn: 'id',
  },
  {
    table: 'loyalty_accounts',
    constraint: 'fk_loyalty_accounts_member_id',
    column: 'member_id',
    refTable: 'members',
    refColumn: 'id',
  },
  {
    table: 'loyalty_transactions',
    constraint: 'fk_loyalty_tx_account_id',
    column: 'loyalty_account_id',
    refTable: 'loyalty_accounts',
    refColumn: 'id',
  },
  {
    table: 'member_tier_histories',
    constraint: 'fk_tier_histories_member_id',
    column: 'member_id',
    refTable: 'members',
    refColumn: 'id',
  },
  {
    table: 'redemptions',
    constraint: 'fk_redemptions_member_id',
    column: 'member_id',
    refTable: 'members',
    refColumn: 'id',
  },
];

export function normalizeUserAccountStatus(raw: unknown): UserAccountStatus | null {
  const value = String(raw ?? '').trim().toLowerCase();
  if (value === 'active' || value === 'aktif') return 'active';
  if (value === 'suspended' || value === 'inactive' || value === 'nonaktif' || value === 'ditangguhkan') {
    return 'suspended';
  }
  return null;
}

export function memberStatusForUserStatus(status: UserAccountStatus): 'ACTIVE' | 'INACTIVE' {
  return status === 'suspended' ? 'INACTIVE' : 'ACTIVE';
}

export function isUserSuspended(userStatus: unknown, memberStatus?: unknown): boolean {
  const u = String(userStatus ?? 'active').trim().toLowerCase();
  if (u === 'suspended' || u === 'inactive') return true;
  if (memberStatus !== undefined && memberStatus !== null) {
    const m = String(memberStatus).trim().toUpperCase();
    if (m === 'INACTIVE') return true;
  }
  return false;
}

export function buildFkCascadeMigrationSql(
  existingRules: Array<{ TABLE_NAME: string; CONSTRAINT_NAME: string; DELETE_RULE: string }>
): string[] {
  const byKey = new Map(
    existingRules.map(row => [`${row.TABLE_NAME}.${row.CONSTRAINT_NAME}`, String(row.DELETE_RULE || '').toUpperCase()])
  );

  const statements: string[] = [];
  for (const fk of MEMBERSHIP_CASCADE_FKS) {
    const rule = byKey.get(`${fk.table}.${fk.constraint}`);
    if (rule && rule !== 'CASCADE') {
      statements.push(
        `ALTER TABLE \`${fk.table}\` DROP FOREIGN KEY \`${fk.constraint}\`, ADD CONSTRAINT \`${fk.constraint}\` FOREIGN KEY (\`${fk.column}\`) REFERENCES \`${fk.refTable}\` (\`${fk.refColumn}\`) ON UPDATE CASCADE ON DELETE CASCADE`
      );
    }
  }
  return statements;
}
