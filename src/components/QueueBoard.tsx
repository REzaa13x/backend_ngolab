import { useEffect, useMemo, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { BellRing, CheckCircle2, Clock, Coffee, Volume2, VolumeX, Wifi, WifiOff } from 'lucide-react';

export type OutletKey = 'ngolab' | 'coworking';

export interface PublicQueueOrder {
  id: number | string;
  invoice_number: string;
  queue_number: string;
  customer_label: string;
  status: string;
  outlet: string;
  order_type: string;
  created_at: string | null;
}

export function normalizeOutletKey(raw?: string | null): OutletKey {
  return String(raw || '').toLowerCase() === 'coworking' ? 'coworking' : 'ngolab';
}

function playReadyChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = [659.25, 880]; // E5 -> A5 pleasant two-tone bell
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const start = ctx.currentTime + idx * 0.18;
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.18, start + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.45);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.5);
    });
  } catch {
    // Browser autoplay policy may block audio until user interacts; safe to ignore
  }
}

export default function QueueBoard() {
  const initialOutlet = useMemo<OutletKey>(() => {
    const params = new URLSearchParams(window.location.search);
    return normalizeOutletKey(params.get('outlet'));
  }, []);

  const [outlet, setOutlet] = useState<OutletKey>(initialOutlet);
  const [preparing, setPreparing] = useState<PublicQueueOrder[]>([]);
  const [ready, setReady] = useState<PublicQueueOrder[]>([]);
  const [connected, setConnected] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [now, setNow] = useState(() => new Date());

  const prevReadyIdsRef = useRef<Set<string>>(new Set());
  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const applyQueueData = (nextPreparing: PublicQueueOrder[], nextReady: PublicQueueOrder[], allowChime: boolean) => {
    setPreparing(nextPreparing);
    setReady(nextReady);

    const nextIds = new Set(nextReady.map((item) => String(item.id)));
    if (allowChime && soundEnabledRef.current) {
      let hasNewReady = false;
      for (const id of nextIds) {
        if (!prevReadyIdsRef.current.has(id)) {
          hasNewReady = true;
          break;
        }
      }
      if (hasNewReady) {
        playReadyChime();
      }
    }
    prevReadyIdsRef.current = nextIds;
  };

  useEffect(() => {
    let active = true;
    prevReadyIdsRef.current = new Set();

    const fetchQueue = async (allowChime: boolean) => {
      try {
        const res = await fetch(`/api/orders/public-queue?outlet=${encodeURIComponent(outlet)}`);
        if (!res.ok) return;
        const data = await res.json();
        if (!active) return;
        applyQueueData(
          Array.isArray(data.preparing) ? data.preparing : [],
          Array.isArray(data.ready) ? data.ready : [],
          allowChime
        );
      } catch {
        // Ignore network errors and retry on next poll
      }
    };

    fetchQueue(false);
    const pollId = window.setInterval(() => fetchQueue(true), 15000);

    const displaySocket: Socket = io('/display', {
      transports: ['websocket', 'polling'],
    });

    displaySocket.on('connect', () => {
      setConnected(true);
      displaySocket.emit('display:join_outlet', { outlet });
    });

    displaySocket.on('disconnect', () => {
      setConnected(false);
    });

    displaySocket.on('queue:updated', (payload?: { outlet?: string }) => {
      if (payload?.outlet && payload.outlet !== outlet) return;
      fetchQueue(true);
    });

    return () => {
      active = false;
      window.clearInterval(pollId);
      displaySocket.disconnect();
    };
  }, [outlet]);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col p-6 lg:p-10 select-none">
      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-5 mb-8">
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-orange-500 to-amber-500 flex items-center justify-center shadow-md shadow-orange-500/20">
            <Coffee className="w-7 h-7 text-white" />
          </div>
          <div>
            <h1 className="text-3xl font-black tracking-tight text-slate-900">
              Papan Antrean • {outlet === 'coworking' ? 'Coworking Space' : 'GeastEats Ngolab'}
            </h1>
            <p className="text-sm text-slate-500">
              Silakan ambil pesanan Anda di konter saat nomor muncul di kolom Siap Diambil
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex items-center bg-white border border-slate-200 rounded-xl p-1 shadow-sm">
            {(['ngolab', 'coworking'] as OutletKey[]).map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => setOutlet(item)}
                className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
                  outlet === item
                    ? 'bg-orange-500 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {item === 'ngolab' ? 'Ngolab' : 'Coworking'}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              const next = !soundEnabled;
              setSoundEnabled(next);
              if (next) playReadyChime();
            }}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-xl border text-xs font-semibold transition-colors ${
              soundEnabled
                ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                : 'bg-white border-slate-200 text-slate-500'
            }`}
            title="Suara panggilan antrean"
          >
            {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            {soundEnabled ? 'Suara Aktif' : 'Suara Mati'}
          </button>

          <div className="text-right pl-2">
            <div className="text-2xl font-black tabular-nums text-slate-900">
              {now.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}
            </div>
            <div className="text-[11px] flex items-center justify-end gap-1.5">
              {connected ? (
                <>
                  <Wifi className="w-3.5 h-3.5 text-emerald-600" />
                  <span className="text-emerald-600 font-medium">Live</span>
                </>
              ) : (
                <>
                  <WifiOff className="w-3.5 h-3.5 text-amber-600" />
                  <span className="text-amber-600 font-medium">Polling</span>
                </>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Two Columns: Preparing vs Ready */}
      <main className="flex-1 grid grid-cols-1 lg:grid-cols-2 gap-8 min-h-0">
        {/* Preparing Column */}
        <section className="rounded-3xl bg-white border border-slate-200 p-6 lg:p-8 flex flex-col min-h-0 shadow-lg">
          <div className="flex items-center justify-between border-b border-slate-200 pb-4 mb-6">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-amber-100 border border-amber-200 flex items-center justify-center">
                <Clock className="w-6 h-6 text-amber-600" />
              </div>
              <div>
                <h2 className="text-2xl font-extrabold text-amber-700">Sedang Disiapkan</h2>
                <p className="text-xs text-slate-500">Pesanan sedang diproses di dapur</p>
              </div>
            </div>
            <span className="px-4 py-1.5 rounded-full bg-amber-100 text-amber-800 font-bold text-lg tabular-nums">
              {preparing.length}
            </span>
          </div>

          {preparing.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-slate-400 text-center py-12">
              <Clock className="w-12 h-12 mb-3 opacity-40" />
              <p className="text-lg font-semibold text-slate-500">Tidak ada pesanan yang sedang dimasak</p>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 overflow-y-auto pr-1">
              {preparing.map((item) => (
                <div
                  key={item.id}
                  className="rounded-2xl bg-amber-50/70 border border-amber-200 p-5 flex flex-col items-center justify-center text-center"
                >
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1">
                    {item.order_type || 'Dine In'}
                  </span>
                  <div className="text-4xl font-black text-amber-700 tabular-nums">
                    #{item.queue_number}
                  </div>
                  <div className="text-sm font-semibold text-slate-800 truncate w-full mt-2">
                    {item.customer_label}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Ready Column */}
        <section className="rounded-3xl bg-gradient-to-br from-emerald-50 via-white to-white border-2 border-emerald-400 p-6 lg:p-8 flex flex-col min-h-0 shadow-lg">
          <div className="flex items-center justify-between border-b border-emerald-200 pb-4 mb-6">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-emerald-100 border border-emerald-300 flex items-center justify-center">
                <BellRing className="w-6 h-6 text-emerald-600 animate-pulse" />
              </div>
              <div>
                <h2 className="text-2xl font-extrabold text-emerald-800">Siap Diambil</h2>
                <p className="text-xs text-emerald-700">Silakan menuju konter pengambilan</p>
              </div>
            </div>
            <span className="px-4 py-1.5 rounded-full bg-emerald-100 text-emerald-800 font-bold text-lg tabular-nums">
              {ready.length}
            </span>
          </div>

          {ready.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-slate-400 text-center py-12">
              <CheckCircle2 className="w-12 h-12 mb-3 opacity-40" />
              <p className="text-lg font-semibold text-slate-500">Belum ada pesanan yang siap diambil</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 overflow-y-auto pr-1">
              {ready.map((item) => (
                <div
                  key={item.id}
                  className="rounded-2xl bg-emerald-50 border-2 border-emerald-400 p-6 flex flex-col items-center justify-center text-center shadow-md"
                >
                  <span className="text-xs font-bold uppercase tracking-widest text-emerald-700 mb-1">
                    Siap Diambil
                  </span>
                  <div className="text-5xl font-black text-emerald-800 tabular-nums">
                    #{item.queue_number}
                  </div>
                  <div className="text-base font-bold text-slate-900 truncate w-full mt-2">
                    {item.customer_label}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
