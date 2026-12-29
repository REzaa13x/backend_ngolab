import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, BrainCircuit, MonitorPlay, RefreshCw, StopCircle } from 'lucide-react';
import { cn } from '@/src/lib/utils';
import { authFetch } from '../lib/authFetch';
import { formatRupiah } from '../lib/reporting';
import { formatWibTimestamp } from '../lib/salesHistoryPeriod';

interface Score { mae: number; rmse: number; wape: number | null; r2: number | null }
interface Product {
  menu_id: string; name: string; outlet: string; price: number; tersedia: boolean; potensial: boolean;
  prediksi_unit: number; random_forest: number; xgboost: number; prediksi_pendapatan: number; unit_7_hari_terakhir: number;
}
interface Broadcast { menu_id: string; media_id: number; title: string; file_url: string; ends_at: string; tampil: boolean }
interface Run {
  id: number; trigger_type: string; created_by: string; created_at: string; sales_days: number;
  data_from: string; data_to: string; forecast_from: string | null; forecast_to: string | null;
  metrik: {
    random_forest: Score; xgboost: Score; ensemble: Score; pembanding_rata_rata: Score;
    baris_latih: number; baris_uji: number; uji_dari: string; uji_sampai: string; lebih_baik_dari_rata_rata: boolean;
  };
}
interface Latest { run: Run | null; produk: Product[]; siaran: Broadcast[] }

const TENANTS: Record<string, string> = { ngolab: 'Ngolab', coworking: 'Coworking' };
const MAX_BROADCAST = 10;
const number = (value: number | null, digits = 1) => value === null ? '–' : value.toLocaleString('id-ID', { maximumFractionDigits: digits });
const day = (value: string | null) => value
  ? new Date(`${value}T00:00:00`).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }) : '–';

export default function SalesPrediction() {
  const [data, setData] = useState<Latest | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState<'load' | 'run' | 'broadcast' | 'stop' | null>('load');
  const [message, setMessage] = useState<{ kind: 'error' | 'info'; text: string } | null>(null);

  const apply = useCallback((next: Latest) => {
    setData(next);
    setSelected(next.produk.filter(product => product.potensial).slice(0, MAX_BROADCAST).map(product => product.menu_id));
  }, []);

  const request = useCallback(async (action: 'load' | 'run' | 'broadcast' | 'stop', url: string, init?: RequestInit, success?: string) => {
    setBusy(action);
    setMessage(null);
    try {
      const response = await authFetch(url, init);
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        setMessage({ kind: body.code === 'DATA_KURANG' ? 'info' : 'error', text: body.message || 'Permintaan gagal. Coba lagi.' });
        return;
      }
      apply(body);
      if (success) setMessage({ kind: 'info', text: success });
    } catch {
      setMessage({ kind: 'error', text: 'Server tidak dapat dihubungi. Coba lagi.' });
    } finally {
      setBusy(null);
    }
  }, [apply]);

  useEffect(() => { request('load', '/api/predictions/latest'); }, [request]);

  const broadcast = () => {
    const names = data!.produk.filter(product => selected.includes(product.menu_id)).map(product => product.name).join(', ');
    if (!window.confirm(`Tampilkan ${names} di papan digital selama 7 hari? Siaran prediksi sebelumnya akan diganti.`)) return;
    request('broadcast', '/api/predictions/broadcast', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ menu_ids: selected }),
    }, 'Produk terpilih sudah masuk ke papan digital.');
  };

  const toggle = (id: string) => setSelected(current => current.includes(id) ? current.filter(item => item !== id) : [...current, id]);
  const run = data?.run;
  const outlets = [...new Set<string>((data?.produk ?? []).map(product => product.outlet))].sort();

  return (
    <section className="bg-white rounded-[2.5rem] border border-slate-100 shadow-sm p-6 md:p-8 space-y-6" aria-labelledby="judul-prediksi">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 shrink-0 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center"><BrainCircuit size={22} /></div>
          <div>
            <h3 id="judul-prediksi" className="text-lg font-black text-slate-900">Prediksi Penjualan 7 Hari</h3>
            <p className="text-sm text-slate-500">Random Forest dan XGBoost, dihitung dari transaksi lunas</p>
          </div>
        </div>
        <button type="button" disabled={busy !== null} onClick={() => request('run', '/api/predictions/run', { method: 'POST' })}
          className="shrink-0 whitespace-nowrap inline-flex items-center justify-center gap-2 px-5 py-3 rounded-2xl bg-indigo-600 text-white text-sm font-bold hover:bg-indigo-700 disabled:opacity-50">
          <RefreshCw size={16} className={cn(busy === 'run' && 'animate-spin')} />
          {busy === 'run' ? 'Menghitung…' : 'Jalankan prediksi'}
        </button>
      </div>

      {message && (
        <p role="status" className={cn('rounded-2xl px-4 py-3 text-sm font-medium', message.kind === 'error' ? 'bg-rose-50 text-rose-700' : 'bg-indigo-50 text-indigo-800')}>
          {message.text}
        </p>
      )}

      {data && data.siaran.length > 0 && (
        <div className="rounded-3xl bg-slate-50 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm font-bold text-slate-800 flex items-center gap-2">
              <MonitorPlay size={18} className="text-emerald-600" /> Sedang disiarkan sampai {formatWibTimestamp(data.siaran[0].ends_at)}
            </p>
            <button type="button" disabled={busy !== null} onClick={() => window.confirm('Hentikan siaran produk ini?') && request('stop', '/api/predictions/broadcast', { method: 'DELETE' }, 'Siaran dihentikan.')}
              className="inline-flex items-center gap-2 text-sm font-bold text-rose-600 hover:text-rose-700 disabled:opacity-50"><StopCircle size={16} /> Hentikan siaran</button>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {data.siaran.map(item => (
              <figure key={item.media_id} className={cn(!item.tampil && 'opacity-50')}>
                <img src={item.file_url} alt={`Poster ${item.title}`} className="w-full aspect-video object-cover rounded-xl" />
                <figcaption className="mt-1.5 text-xs font-medium text-slate-600">{item.title}{!item.tampil && ' (disembunyikan, menu tidak tersedia)'}</figcaption>
              </figure>
            ))}
          </div>
        </div>
      )}

      {busy === 'load' && !data && <p className="text-sm text-slate-500">Memuat hasil prediksi…</p>}
      {data && !run && <p className="text-sm text-slate-500">Belum ada hasil prediksi. Model membutuhkan minimal 28 hari berjualan.</p>}

      {run && (
        <>
          <p className="text-sm text-slate-600">
            Prediksi untuk <b>{day(run.forecast_from)} – {day(run.forecast_to)}</b>, dari {run.sales_days} hari berjualan
            ({day(run.data_from)} – {day(run.data_to)}). Dihitung {formatWibTimestamp(run.created_at)} oleh {run.created_by}.
          </p>

          {data!.produk.length === 0 && <p className="text-sm text-slate-500">Belum ada menu dengan riwayat penjualan yang cukup.</p>}
          {outlets.map(outlet => (
            <div key={outlet} className="overflow-x-auto">
              <h4 className="text-sm font-black text-slate-800 mb-2">{TENANTS[outlet] || outlet}</h4>
              <table className="w-full min-w-[600px] text-sm">
                <thead>
                  <tr className="text-left text-xs text-slate-500 border-b border-slate-100">
                    <th className="py-2 pr-3 w-10"><span className="sr-only">Pilih</span></th>
                    <th className="py-2 pr-3 font-semibold">Produk</th>
                    <th className="py-2 px-2 font-semibold text-right">7 hari lalu</th>
                    <th className="py-2 px-2 font-semibold text-right">Random Forest</th>
                    <th className="py-2 px-2 font-semibold text-right">XGBoost</th>
                    <th className="py-2 px-2 font-semibold text-right">Prediksi (unit)</th>
                    <th className="py-2 pl-2 font-semibold text-right">Prediksi omzet</th>
                  </tr>
                </thead>
                <tbody>
                  {data!.produk.filter(product => product.outlet === outlet).map(product => (
                    <tr key={product.menu_id} className="border-b border-slate-50">
                      <td className="py-3 pr-3">
                        <input type="checkbox" aria-label={`Pilih ${product.name}`} className="w-4 h-4 accent-indigo-600"
                          disabled={!product.tersedia || (!selected.includes(product.menu_id) && selected.length >= MAX_BROADCAST)}
                          checked={selected.includes(product.menu_id)} onChange={() => toggle(product.menu_id)} />
                      </td>
                      <td className="py-3 pr-3 font-bold text-slate-800">
                        {product.name}
                        {product.potensial && <span className="ml-2 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-xs">Potensial</span>}
                        {!product.tersedia && <span className="ml-2 px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 text-xs">Tidak tersedia</span>}
                      </td>
                      <td className="py-3 px-2 text-right tabular-nums text-slate-600">{number(product.unit_7_hari_terakhir)}</td>
                      <td className="py-3 px-2 text-right tabular-nums text-slate-600">{number(product.random_forest)}</td>
                      <td className="py-3 px-2 text-right tabular-nums text-slate-600">{number(product.xgboost)}</td>
                      <td className="py-3 px-2 text-right tabular-nums font-black text-indigo-700">{number(product.prediksi_unit)}</td>
                      <td className="py-3 pl-2 text-right whitespace-nowrap tabular-nums text-slate-600">{formatRupiah(product.prediksi_pendapatan)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}

          {data!.produk.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-slate-500">{selected.length} produk dipilih (maksimal {MAX_BROADCAST})</p>
              <button type="button" disabled={busy !== null || selected.length === 0} onClick={broadcast}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-2xl bg-emerald-600 text-white text-sm font-bold hover:bg-emerald-700 disabled:opacity-50">
                <MonitorPlay size={16} /> {busy === 'broadcast' ? 'Menyiapkan poster…' : 'Siarkan ke papan digital'}
              </button>
            </div>
          )}

          <details className="rounded-2xl border border-slate-100 p-4">
            <summary className="cursor-pointer text-sm font-bold text-slate-700">Hasil pengujian model</summary>
            <p className="mt-3 text-sm text-slate-500">
              Dilatih dengan {run.metrik.baris_latih} baris, diuji pada {run.metrik.baris_uji} baris dari {day(run.metrik.uji_dari)} – {day(run.metrik.uji_sampai)}.
              Galat dihitung per produk per hari; makin kecil makin baik.
            </p>
            <div className="overflow-x-auto">
              <table className="mt-3 w-full min-w-[480px] text-sm tabular-nums">
                <thead><tr className="text-xs text-slate-500 border-b border-slate-100">
                  <th className="py-2 text-left font-semibold">Model</th>
                  {['MAE', 'RMSE', 'WAPE (%)', 'R²'].map(label => <th key={label} className="py-2 text-right font-semibold">{label}</th>)}
                </tr></thead>
                <tbody>
                  {([['Random Forest', run.metrik.random_forest], ['XGBoost', run.metrik.xgboost], ['Ensemble (dipakai)', run.metrik.ensemble],
                    ['Pembanding: rata-rata 2 minggu', run.metrik.pembanding_rata_rata]] as [string, Score][]).map(([label, score]) => (
                    <tr key={label} className="border-b border-slate-50">
                      <td className="py-2 font-medium text-slate-700">{label}</td>
                      <td className="py-2 text-right">{number(score.mae, 3)}</td><td className="py-2 text-right">{number(score.rmse, 3)}</td>
                      <td className="py-2 text-right">{number(score.wape)}</td><td className="py-2 text-right">{number(score.r2, 3)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
          {!run.metrik.lebih_baik_dari_rata_rata && (
            <p className="flex items-start gap-2 text-sm text-amber-700"><AlertTriangle size={16} className="mt-0.5 shrink-0" />
              Pada data uji, model belum lebih akurat daripada rata-rata 2 minggu. Gunakan hasil ini dengan hati-hati.</p>
          )}
        </>
      )}
    </section>
  );
}
