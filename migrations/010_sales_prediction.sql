-- Migration 010: Prediksi penjualan (Random Forest + XGBoost) dan siaran produk potensial.
-- Berkas ini juga dijalankan otomatis saat aplikasi menyala (src/db/predictionSchema.ts).

CREATE TABLE IF NOT EXISTS `sales_prediction_runs` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `trigger_type` ENUM('manual','otomatis') NOT NULL DEFAULT 'manual',
  `created_by` VARCHAR(100) NOT NULL,
  `data_from` DATE DEFAULT NULL,
  `data_to` DATE DEFAULT NULL,
  `sales_days` INT NOT NULL DEFAULT 0,
  `metrics_json` LONGTEXT NOT NULL,
  `forecast_from` DATE DEFAULT NULL,
  `forecast_to` DATE DEFAULT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `product_recommendations` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `run_id` INT NOT NULL,
  `menu_id` VARCHAR(50) NOT NULL,
  `predicted_units` DECIMAL(12,1) NOT NULL,
  `rf_units` DECIMAL(12,1) NOT NULL,
  `xgb_units` DECIMAL(12,1) NOT NULL,
  `predicted_revenue` BIGINT NOT NULL DEFAULT 0,
  `last_week_units` DECIMAL(12,1) NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_recommendation_run_menu` (`run_id`, `menu_id`),
  FOREIGN KEY (`run_id`) REFERENCES `sales_prediction_runs`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `product_broadcasts` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `run_id` INT NOT NULL,
  `menu_id` VARCHAR(50) NOT NULL,
  `media_id` INT NOT NULL,
  `schedule_id` INT NOT NULL,
  `ends_at` DATETIME NOT NULL,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `created_by` VARCHAR(100) NOT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_product_broadcasts_media` (`media_id`),
  FOREIGN KEY (`run_id`) REFERENCES `sales_prediction_runs`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
