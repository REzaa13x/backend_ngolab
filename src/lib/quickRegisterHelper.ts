import crypto from 'crypto';

export const WELCOME_BONUS_POINTS = 100;

/**
 * Membuat password sementara unik yang mudah dibaca oleh pelanggan di kasir.
 * Contoh: NGLB-4829
 */
export function generateTemporaryPassword(): string {
  const num = crypto.randomInt(1000, 10000);
  return `NGLB-${num}`;
}

/**
 * Membangun tautan aktivasi 1-klik (Opsi 3) menuju halaman /verify-email di PointLab.
 */
export function buildVerifyEmailUrl(
  email: string,
  otp: string,
  env: NodeJS.ProcessEnv = process.env
): string {
  const baseUrl = String(env.POINTLAB_URL || 'https://point.ngolab.online').replace(/\/+$/, '');
  const params = new URLSearchParams({
    email: email.trim().toLowerCase(),
    code: otp.trim(),
  });
  return `${baseUrl}/verify-email?${params.toString()}`;
}

/**
 * Menyaring baris order untuk endpoint publik papan antrean (/queue-board)
 * agar tidak pernah membocorkan data pribadi (email, HP, nominal transaksi, bukti bayar).
 */
export function formatPublicQueueOrder(row: any) {
  const invoice = String(row.invoice_number || row.id || '').trim();
  const suffixMatch = invoice.match(/(\d{2,4})$/);
  const queueNumber = suffixMatch ? suffixMatch[1] : invoice.slice(-4).toUpperCase();
  const rawName = String(row.customer_name || 'Pelanggan').trim();
  const firstName = rawName.split(/\s+/)[0] || 'Pelanggan';
  const customerLabel = firstName.length > 14 ? `${firstName.slice(0, 14)}…` : firstName;

  return {
    id: String(row.id),
    invoice_number: invoice,
    queue_number: queueNumber,
    customer_label: customerLabel,
    status: String(row.status || 'menunggu').toLowerCase(),
    outlet: row.outlet === 'coworking' ? 'coworking' : 'ngolab',
    order_type: row.order_type || 'regular',
    created_at: row.created_at,
  };
}
