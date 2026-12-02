import React, { useState } from 'react';
import {
  Ticket,
  Search,
  Camera,
  CheckCircle2,
  AlertCircle,
  User,
  Gift,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { authFetch } from '../lib/authFetch';
import CameraScannerModal from './CameraScannerModal';

interface ValidatedVoucher {
  valid: boolean;
  source: 'user_vouchers' | 'redemptions';
  voucher_id: string;
  code: string;
  title: string;
  description: string | null;
  discount_type: string;
  discount_value: number;
  min_order: number;
  is_free_item: boolean;
  free_item_name: string | null;
  expires_at: string | null;
  owner: {
    user_id: string;
    member_id: string | null;
    member_code: string | null;
    nama: string;
    phone: string | null;
    email: string | null;
  };
}

export default function VoucherDesk() {
  const [codeInput, setCodeInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [fulfilling, setFulfilling] = useState(false);
  const [validated, setValidated] = useState<ValidatedVoucher | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);

  const validateCode = async (rawCode?: string) => {
    const cleanCode = String(rawCode ?? codeInput).trim().toUpperCase();
    if (!cleanCode) return;
    setCodeInput(cleanCode);
    setLoading(true);
    setErrorMsg('');
    setSuccessMsg('');
    setValidated(null);
    try {
      const res = await authFetch('/api/loyalty/vouchers/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: cleanCode }),
      });
      const data = await res.json();
      if (!res.ok || !data.valid) {
        setErrorMsg(data.message || 'Voucher tidak valid atau sudah digunakan.');
      } else {
        setValidated(data.data || data);
      }
    } catch {
      setErrorMsg('Gagal terhubung ke server untuk validasi voucher.');
    } finally {
      setLoading(false);
    }
  };

  const handleFulfill = async () => {
    if (!validated) return;
    setFulfilling(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await authFetch('/api/loyalty/vouchers/fulfill', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: validated.code, user_id: validated.owner.user_id }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.message || 'Gagal menukarkan voucher.');
      } else {
        setSuccessMsg(data.message || `Voucher ${validated.code} berhasil ditukarkan!`);
        setValidated(null);
        setCodeInput('');
      }
    } catch {
      setErrorMsg('Gagal terhubung ke server saat menukarkan voucher.');
    } finally {
      setFulfilling(false);
    }
  };

  return (
    <div className="space-y-6 max-w-3xl mx-auto">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-sm">
        <div className="flex items-start gap-3 mb-5">
          <div className="w-11 h-11 rounded-xl bg-orange-500/10 text-orange-600 flex items-center justify-center shrink-0">
            <Ticket size={22} />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Meja Validasi &amp; Tukar Voucher Mandiri
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Validasi dan tukarkan voucher reward non-transaksi POS (contoh: sewa coworking, merchandise, atau hadiah event) dari tabel <code className="font-mono">user_vouchers</code> &amp; <code className="font-mono">redemptions</code>.
            </p>
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            validateCode();
          }}
          className="flex flex-col sm:flex-row gap-2.5"
        >
          <div className="relative flex-1">
            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={codeInput}
              onChange={(e) => setCodeInput(e.target.value)}
              placeholder="Scan atau ketik kode voucher (VCH-..., NGLB-..., CODE-...)"
              className="w-full h-11 pl-10 pr-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-mono uppercase focus:outline-none focus:border-orange-500"
            />
          </div>
          <button
            type="button"
            onClick={() => setScannerOpen(true)}
            className="h-11 px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center justify-center gap-2 hover:bg-slate-50"
          >
            <Camera size={16} /> Scan Kamera
          </button>
          <button
            type="submit"
            disabled={loading || !codeInput.trim()}
            className="h-11 px-5 rounded-xl bg-orange-500 text-white text-xs font-bold hover:bg-orange-600 disabled:opacity-40 flex items-center justify-center gap-2"
          >
            {loading ? <RefreshCw size={15} className="animate-spin" /> : <ShieldCheck size={16} />}
            Cek Voucher
          </button>
        </form>

        {errorMsg && (
          <div className="mt-4 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-center gap-2">
            <AlertCircle size={16} className="shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {successMsg && (
          <div className="mt-4 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-medium flex items-center gap-2">
            <CheckCircle2 size={16} className="shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}
      </div>

      {validated && (
        <div className="bg-white dark:bg-slate-900 border-2 border-emerald-500/40 rounded-2xl p-6 shadow-md space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 mb-2">
                <Sparkles size={12} /> VOUCHER VALID &amp; SIAP DITUKAR
              </span>
              <h3 className="text-xl font-bold text-slate-900 dark:text-white">{validated.title}</h3>
              {validated.description && (
                <p className="text-xs text-slate-500 mt-1">{validated.description}</p>
              )}
            </div>
            <div className="text-right">
              <p className="text-[11px] text-slate-400 uppercase font-bold">Kode Voucher</p>
              <p className="text-base font-mono font-extrabold text-slate-900 dark:text-white">{validated.code}</p>
              <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                Sumber: {validated.source === 'redemptions' ? 'Rewards / NGOLAB-GAMI' : 'PointLab Promo'}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
            <div className="flex items-start gap-2.5">
              <User size={17} className="text-slate-400 mt-0.5" />
              <div>
                <p className="text-[11px] font-bold text-slate-400 uppercase">Pemilik Voucher</p>
                <p className="text-sm font-bold text-slate-900 dark:text-white">{validated.owner.nama}</p>
                <p className="text-xs text-slate-500 font-mono">
                  {validated.owner.member_code || validated.owner.user_id} · {validated.owner.phone || '-'}
                </p>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <Gift size={17} className="text-orange-500 mt-0.5" />
              <div>
                <p className="text-[11px] font-bold text-slate-400 uppercase">Nilai / Jenis Benefit</p>
                <p className="text-sm font-bold text-slate-900 dark:text-white">
                  {validated.is_free_item
                    ? `FREE: ${validated.free_item_name || validated.title}`
                    : validated.discount_type === 'percentage'
                      ? `Diskon ${validated.discount_value}%`
                      : validated.discount_value > 0
                        ? `Potongan Rp ${validated.discount_value.toLocaleString('id-ID')}`
                        : 'Reward Non-Nominal'}
                </p>
                <p className="text-xs text-slate-500">
                  Berlaku s/d: {validated.expires_at ? new Date(validated.expires_at).toLocaleDateString('id-ID') : 'Tidak terbatas'}
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setValidated(null)}
              className="h-10 px-4 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={fulfilling}
              onClick={handleFulfill}
              className="h-10 px-6 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 disabled:opacity-40 flex items-center gap-2 shadow-sm"
            >
              {fulfilling ? <RefreshCw size={15} className="animate-spin" /> : <CheckCircle2 size={16} />}
              Tandai Terpakai / Tukar Sekarang
            </button>
          </div>
        </div>
      )}

      <CameraScannerModal
        open={scannerOpen}
        title="Scan Voucher Member"
        subtitle="Arahkan kamera ke QR Code atau Barcode CODE128 pada halaman Detail Promo PointLab pelanggan."
        onClose={() => setScannerOpen(false)}
        onDetected={(decoded) => {
          setScannerOpen(false);
          validateCode(decoded);
        }}
      />
    </div>
  );
}
