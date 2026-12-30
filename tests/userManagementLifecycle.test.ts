import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFkCascadeMigrationSql,
  isUserSuspended,
  memberStatusForUserStatus,
  MEMBERSHIP_CASCADE_FKS,
  normalizeUserAccountStatus,
} from '../src/lib/userLifecycle.js';

test('normalizeUserAccountStatus memetakan status aktif dan suspend dengan konsisten', () => {
  assert.equal(normalizeUserAccountStatus('active'), 'active');
  assert.equal(normalizeUserAccountStatus('AKTIF'), 'active');
  assert.equal(normalizeUserAccountStatus('suspended'), 'suspended');
  assert.equal(normalizeUserAccountStatus('INACTIVE'), 'suspended');
  assert.equal(normalizeUserAccountStatus('ditangguhkan'), 'suspended');
  assert.equal(normalizeUserAccountStatus('unknown'), null);
});

test('memberStatusForUserStatus menyinkronkan status users dengan members', () => {
  assert.equal(memberStatusForUserStatus('active'), 'ACTIVE');
  assert.equal(memberStatusForUserStatus('suspended'), 'INACTIVE');
});

test('isUserSuspended mendeteksi suspend dari tabel users maupun members', () => {
  assert.equal(isUserSuspended('active', 'ACTIVE'), false);
  assert.equal(isUserSuspended('suspended', 'ACTIVE'), true);
  assert.equal(isUserSuspended('active', 'INACTIVE'), true);
  assert.equal(isUserSuspended(undefined, undefined), false);
});

test('buildFkCascadeMigrationSql hanya menghasilkan ALTER TABLE untuk FK yang belum CASCADE', () => {
  const existing = [
    { TABLE_NAME: 'members', CONSTRAINT_NAME: 'fk_members_user_id', DELETE_RULE: 'RESTRICT' },
    { TABLE_NAME: 'member_identifiers', CONSTRAINT_NAME: 'fk_member_identifiers_member_id', DELETE_RULE: 'CASCADE' },
    { TABLE_NAME: 'loyalty_accounts', CONSTRAINT_NAME: 'fk_loyalty_accounts_member_id', DELETE_RULE: 'NO ACTION' },
  ];

  const statements = buildFkCascadeMigrationSql(existing);
  assert.equal(statements.length, 2);
  assert.match(statements[0], /ALTER TABLE `members` DROP FOREIGN KEY `fk_members_user_id`/);
  assert.match(statements[0], /ON UPDATE CASCADE ON DELETE CASCADE/);
  assert.match(statements[1], /ALTER TABLE `loyalty_accounts` DROP FOREIGN KEY `fk_loyalty_accounts_member_id`/);
  assert.equal(MEMBERSHIP_CASCADE_FKS.length, 6);
});
