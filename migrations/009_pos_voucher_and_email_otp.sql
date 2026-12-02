-- Migration 009: POS Voucher & Discount tracking on orders + Email Verification & OTP
-- Safe to run manually or via auto-migration in src/db/db.ts

ALTER TABLE `orders`
  ADD COLUMN `subtotal_price` INT DEFAULT NULL AFTER `total_price`,
  ADD COLUMN `discount_amount` INT NOT NULL DEFAULT 0 AFTER `subtotal_price`,
  ADD COLUMN `voucher_code` VARCHAR(100) DEFAULT NULL AFTER `discount_amount`,
  ADD COLUMN `voucher_source` ENUM('user_vouchers', 'redemptions') DEFAULT NULL AFTER `voucher_code`,
  ADD COLUMN `voucher_id` VARCHAR(100) DEFAULT NULL AFTER `voucher_source`,
  ADD COLUMN `created_by_staff_id` VARCHAR(50) DEFAULT NULL AFTER `voucher_id`;

ALTER TABLE `users`
  ADD COLUMN `email_verified_at` DATETIME DEFAULT NULL AFTER `email`;

CREATE TABLE IF NOT EXISTS `email_otps` (
  `id` VARCHAR(50) NOT NULL,
  `email` VARCHAR(150) NOT NULL,
  `purpose` ENUM('REGISTER', 'VERIFY_EMAIL', 'RESET_PASSWORD') NOT NULL,
  `otp_hash` VARCHAR(128) NOT NULL COMMENT 'HMAC-SHA256(otp, secret), bukan plaintext',
  `payload_json` JSON DEFAULT NULL COMMENT 'Draft data registrasi ter-hash passwordnya sebelum diverifikasi',
  `attempts` INT NOT NULL DEFAULT 0,
  `max_attempts` INT NOT NULL DEFAULT 5,
  `expires_at` DATETIME NOT NULL,
  `consumed_at` DATETIME DEFAULT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_email_otps_lookup` (`email`, `purpose`, `consumed_at`),
  KEY `idx_email_otps_expires` (`expires_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
