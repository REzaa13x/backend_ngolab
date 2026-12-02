import crypto from "crypto";
import { db } from "../db/db.js";
import { getAuthTokenSecret } from "./authToken.js";
import { OtpPurpose } from "./emailService.js";

export const OTP_TTL_MINUTES = 10;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_RESEND_COOLDOWN_SECONDS = 60;
export const OTP_MAX_HOURLY_REQUESTS = 5;

export interface OtpError extends Error {
  code?: string;
  statusCode?: number;
  retryAfterSeconds?: number;
}

function makeOtpError(message: string, code: string, statusCode: number, retryAfterSeconds?: number): OtpError {
  const err = new Error(message) as OtpError;
  err.code = code;
  err.statusCode = statusCode;
  if (retryAfterSeconds !== undefined) {
    err.retryAfterSeconds = retryAfterSeconds;
  }
  return err;
}

export function generateOtpCode(): string {
  return crypto.randomInt(100000, 1000000).toString();
}

export function hashOtpCode(otp: string, secret: string = getAuthTokenSecret()): string {
  return crypto.createHmac("sha256", secret).update(String(otp).trim()).digest("hex");
}

export function verifyOtpHash(otp: string, expectedHash: string, secret: string = getAuthTokenSecret()): boolean {
  const actual = Buffer.from(hashOtpCode(otp, secret), "hex");
  const expected = Buffer.from(String(expectedHash || ""), "hex");
  if (actual.length === 0 || actual.length !== expected.length) {
    return false;
  }
  return crypto.timingSafeEqual(actual, expected);
}

export function maskEmail(email: string): string {
  const clean = String(email || "").trim();
  const [local, domain] = clean.split("@");
  if (!local || !domain) return clean;
  if (local.length <= 2) return `${local[0] || "*"}***@${domain}`;
  return `${local.slice(0, 2)}${"*".repeat(Math.min(5, Math.max(2, local.length - 2)))}@${domain}`;
}

export async function createEmailOtp({
  email,
  purpose,
  payloadJson = null,
  secret = getAuthTokenSecret(),
  executor = db,
  now = new Date(),
}: {
  email: string;
  purpose: OtpPurpose;
  payloadJson?: Record<string, any> | null;
  secret?: string;
  executor?: any;
  now?: Date;
}): Promise<{
  id: string;
  otp: string;
  expiresAt: Date;
  expiresInSeconds: number;
  resendAfterSeconds: number;
}> {
  const normalizedEmail = String(email || "").trim().toLowerCase();
  if (!normalizedEmail) {
    throw makeOtpError("Email wajib diisi", "EMAIL_REQUIRED", 400);
  }

  // 1. Cek cooldown 60 detik berdasarkan OTP terakhir yang dibuat untuk email + purpose
  const [recentRows]: any = await executor.query(
    `SELECT id, created_at
     FROM email_otps
     WHERE email = ? AND purpose = ?
     ORDER BY created_at DESC
     LIMIT 1`,
    [normalizedEmail, purpose]
  );

  if (recentRows.length > 0 && recentRows[0].created_at) {
    const lastCreatedAt = new Date(recentRows[0].created_at).getTime();
    const elapsedSeconds = Math.floor((now.getTime() - lastCreatedAt) / 1000);
    if (elapsedSeconds >= 0 && elapsedSeconds < OTP_RESEND_COOLDOWN_SECONDS) {
      const waitSeconds = OTP_RESEND_COOLDOWN_SECONDS - elapsedSeconds;
      throw makeOtpError(
        `Mohon tunggu ${waitSeconds} detik sebelum meminta kode OTP baru.`,
        "OTP_COOLDOWN",
        429,
        waitSeconds
      );
    }
  }

  // 2. Cek batas maksimal 5 permintaan per jam per email
  const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000);
  const [hourlyRows]: any = await executor.query(
    `SELECT COUNT(*) AS total
     FROM email_otps
     WHERE email = ? AND created_at >= ?`,
    [normalizedEmail, oneHourAgo]
  );
  if (Number(hourlyRows[0]?.total || 0) >= OTP_MAX_HOURLY_REQUESTS) {
    throw makeOtpError(
      "Terlalu banyak permintaan OTP dalam 1 jam terakhir. Silakan coba lagi nanti.",
      "OTP_RATE_LIMITED",
      429,
      300
    );
  }

  // 3. Hanguskan OTP aktif sebelumnya untuk email + purpose yang sama
  await executor.query(
    `UPDATE email_otps
     SET consumed_at = ?
     WHERE email = ? AND purpose = ? AND consumed_at IS NULL`,
    [now, normalizedEmail, purpose]
  );

  // 4. Generate & simpan hash OTP
  const id = `otp-${crypto.randomUUID()}`;
  const otp = generateOtpCode();
  const otpHash = hashOtpCode(otp, secret);
  const expiresAt = new Date(now.getTime() + OTP_TTL_MINUTES * 60 * 1000);
  const serializedPayload = payloadJson ? JSON.stringify(payloadJson) : null;

  await executor.query(
    `INSERT INTO email_otps (id, email, purpose, otp_hash, payload_json, attempts, max_attempts, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)`,
    [id, normalizedEmail, purpose, otpHash, serializedPayload, OTP_MAX_ATTEMPTS, expiresAt, now]
  );

  return {
    id,
    otp,
    expiresAt,
    expiresInSeconds: OTP_TTL_MINUTES * 60,
    resendAfterSeconds: OTP_RESEND_COOLDOWN_SECONDS,
  };
}

export async function verifyEmailOtp({
  email,
  purpose,
  otp,
  secret = getAuthTokenSecret(),
  executor = db,
  now = new Date(),
}: {
  email: string;
  purpose: OtpPurpose;
  otp: string;
  secret?: string;
  executor?: any;
  now?: Date;
}): Promise<{
  id: string;
  email: string;
  purpose: OtpPurpose;
  payload: any;
}> {
  const normalizedEmail = String(email || "").trim().toLowerCase();
  const cleanOtp = String(otp || "").trim();

  if (!normalizedEmail || !/^\d{6}$/.test(cleanOtp)) {
    throw makeOtpError("Email dan kode OTP 6 digit wajib diisi dengan benar.", "OTP_INVALID_INPUT", 400);
  }

  const [rows]: any = await executor.query(
    `SELECT *
     FROM email_otps
     WHERE email = ? AND purpose = ? AND consumed_at IS NULL
     ORDER BY created_at DESC
     LIMIT 1`,
    [normalizedEmail, purpose]
  );

  if (rows.length === 0) {
    throw makeOtpError("Kode OTP tidak ditemukan atau sudah digunakan. Silakan minta kode baru.", "OTP_NOT_FOUND", 400);
  }

  const record = rows[0];
  const expiresAt = new Date(record.expires_at);
  if (Number.isNaN(expiresAt.getTime()) || now.getTime() > expiresAt.getTime()) {
    await executor.query("UPDATE email_otps SET consumed_at = ? WHERE id = ?", [now, record.id]);
    throw makeOtpError("Kode OTP sudah kedaluwarsa. Silakan kirim ulang kode baru.", "OTP_EXPIRED", 400);
  }

  const maxAttempts = Number(record.max_attempts || OTP_MAX_ATTEMPTS);
  const currentAttempts = Number(record.attempts || 0);
  if (currentAttempts >= maxAttempts) {
    await executor.query("UPDATE email_otps SET consumed_at = ? WHERE id = ?", [now, record.id]);
    throw makeOtpError("Batas percobaan OTP telah terlampaui. Silakan minta kode OTP baru.", "OTP_MAX_ATTEMPTS", 400);
  }

  const matched = verifyOtpHash(cleanOtp, record.otp_hash, secret);
  if (!matched) {
    const nextAttempts = currentAttempts + 1;
    const exhausted = nextAttempts >= maxAttempts;
    await executor.query(
      `UPDATE email_otps
       SET attempts = ?, consumed_at = ?
       WHERE id = ?`,
      [nextAttempts, exhausted ? now : null, record.id]
    );

    if (exhausted) {
      throw makeOtpError(
        "Kode OTP salah sebanyak 5 kali dan telah hangus. Silakan minta kode OTP baru.",
        "OTP_MAX_ATTEMPTS",
        400
      );
    }

    const remaining = maxAttempts - nextAttempts;
    throw makeOtpError(
      `Kode OTP tidak sesuai. Sisa percobaan: ${remaining} kali.`,
      "OTP_MISMATCH",
      400
    );
  }

  await executor.query(
    "UPDATE email_otps SET consumed_at = ? WHERE id = ?",
    [now, record.id]
  );

  let parsedPayload: any = null;
  if (record.payload_json) {
    parsedPayload = typeof record.payload_json === "string"
      ? JSON.parse(record.payload_json)
      : record.payload_json;
  }

  return {
    id: record.id,
    email: normalizedEmail,
    purpose,
    payload: parsedPayload,
  };
}
