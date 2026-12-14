-- ==============================================================================
-- Migration 009: Fix FK #1451 (ON DELETE CASCADE) & User Account Suspend Status
-- Target Database: ngola_geasture_adm (MariaDB 10.4+ / MySQL 8.0+)
-- ==============================================================================

-- 1. Tambah kolom status pada tabel users untuk fitur Suspend / Aktifkan Akun
ALTER TABLE `users`
  ADD COLUMN IF NOT EXISTS `status` VARCHAR(30) NOT NULL DEFAULT 'active' AFTER `role`;

-- 2. Ubah Foreign Key membership & loyalty dari ON DELETE RESTRICT -> ON DELETE CASCADE
--    agar penghapusan user (baik lewat Admin Panel maupun phpMyAdmin) tidak gagal error #1451.
ALTER TABLE `members`
  DROP FOREIGN KEY `fk_members_user_id`,
  ADD CONSTRAINT `fk_members_user_id`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`)
    ON UPDATE CASCADE ON DELETE CASCADE;

ALTER TABLE `member_identifiers`
  DROP FOREIGN KEY `fk_member_identifiers_member_id`,
  ADD CONSTRAINT `fk_member_identifiers_member_id`
    FOREIGN KEY (`member_id`) REFERENCES `members` (`id`)
    ON UPDATE CASCADE ON DELETE CASCADE;

ALTER TABLE `loyalty_accounts`
  DROP FOREIGN KEY `fk_loyalty_accounts_member_id`,
  ADD CONSTRAINT `fk_loyalty_accounts_member_id`
    FOREIGN KEY (`member_id`) REFERENCES `members` (`id`)
    ON UPDATE CASCADE ON DELETE CASCADE;

ALTER TABLE `loyalty_transactions`
  DROP FOREIGN KEY `fk_loyalty_tx_account_id`,
  ADD CONSTRAINT `fk_loyalty_tx_account_id`
    FOREIGN KEY (`loyalty_account_id`) REFERENCES `loyalty_accounts` (`id`)
    ON UPDATE CASCADE ON DELETE CASCADE;

ALTER TABLE `member_tier_histories`
  DROP FOREIGN KEY `fk_tier_histories_member_id`,
  ADD CONSTRAINT `fk_tier_histories_member_id`
    FOREIGN KEY (`member_id`) REFERENCES `members` (`id`)
    ON UPDATE CASCADE ON DELETE CASCADE;

ALTER TABLE `redemptions`
  DROP FOREIGN KEY `fk_redemptions_member_id`,
  ADD CONSTRAINT `fk_redemptions_member_id`
    FOREIGN KEY (`member_id`) REFERENCES `members` (`id`)
    ON UPDATE CASCADE ON DELETE CASCADE;
