import { useEffect, useMemo, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { QRCodeSVG } from 'qrcode.react';
import {
  CheckCircle2,
  Clock,
  Coffee,
  Gift,
  KeyRound,
  ShoppingBag,
  Sparkles,
  Tag,
  UserCheck,
  UserPlus,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { PublicQueueOrder, OutletKey, normalizeOutletKey } from './QueueBoard';

export interface CfdCartItem {
  id: string;
  name: string;
  price: number;
  quantity: number;
  category?: string;
}

export interface CfdQuickRegisterDraft {
  open: boolean;
  nama: string;
  email: string;
  phone: string;
  member_type: 'STUDENT' | 'GENERAL';
  nim?: string;
}

export interface CfdQuickRegisterSuccess {
  nama: string;
  email: string;
  phone?: string;
  member_code: string;
  temporaryPassword?: string;
  createdAt: number;
}

export interface CfdStatePayload {
  outlet: OutletKey;
  orderType?: string;
  customerName?: string;
  paymentMethod?: string;
  member?: {
    member_code: string;
    name: string;
    tier?: string;
    points?: number;
    email_verified?: boolean;
  } | null;
  voucher?: {
    code: string;
    title: string;
    discountAmount: number;
  } | null;
  cart: CfdCartItem[];
  subtotal: number;
  discountAmount: number;
  total: number;
  estimatedPoints: number;
  quickRegisterDraft?: CfdQuickRegisterDraft | null;
  quickRegisterSuccess?: CfdQuickRegisterSuccess | null;
  updatedAt: number;
}

const CFD_CHANNEL_NAME = 'ngolab-pos-cfd';
const QUICK_REG_POPUP_TTL_MS = 30000;

function formatCurrency(amount: number): string {
  return `Rp ${Number(amount || 0).toLocaleString('id-ID')}`;
}

export default function CustomerDisplay() {
  const initialOutlet = useMemo<OutletKey>(() => {
    const params = new URLSearchParams(window.location.search);
    return normalizeOutletKey(params.get('outlet'));
  }, []);

  const [outlet, setOutlet] = useState<OutletKey>(initialOutlet);
  const [cfdState, setCfdState] = useState<CfdStatePayload | null>(null);
  const [preparing, setPreparing] = useState<PublicQueueOrder[]>([]);
  const [ready, setReady] = useState<PublicQueueOrder[]>([]);
  const [connected, setConnected] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const [popupSecondsLeft, setPopupSecondsLeft] = useState<number>(0);

  const socketRef = useRef<Socket | null>(null);
  const clearSuccessTimerRef = useRef<number | null>(null);

  const pointlabRegisterUrl = useMemo(() => {
    const base =
      (import.meta as any).env?.VITE_POINTLAB_URL ||
      (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
        ? 'http://localhost:5174'
        : 'https://point.ngolab.online');
    return `${String(base).replace(/\/+$/, '')}/auth?mode=register`;
  }, []);

  // Clock ticker every 1s
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Fetch initial public queue
  useEffect(() => {
    let active = true;
    const fetchQueue = async () => {
      try {
        const res = await fetch(`/api/orders/public-queue?outlet=${encodeURIComponent(outlet)}`);
        if (!res.ok) return;
        const data = await res.json();
        if (!active) return;
        setPreparing(Array.isArray(data.preparing) ? data.preparing : []);
        setReady(Array.isArray(data.ready) ? data.ready : []);
      } catch {
        // Ignore network blip; next socket push or poll will refresh
      }
    };
    fetchQueue();
    const pollId = window.setInterval(fetchQueue, 15000);
    return () => {
      active = false;
      window.clearInterval(pollId);
    };
  }, [outlet]);

  // Listen to same-browser BroadcastChannel for instant zero-latency updates
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const bc = new BroadcastChannel(CFD_CHANNEL_NAME);
    bc.onmessage = (event) => {
      const msg = event.data;
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'cfd:clear') {
        if (!msg.outlet || msg.outlet === outlet) {
          setCfdState(null);
        }
        return;
      }
      if (msg.type === 'cfd:sync' && msg.state) {
        const incoming = msg.state as CfdStatePayload;
        if (!incoming.outlet || incoming.outlet === outlet) {
          setCfdState(incoming);
        }
      }
    };
    return () => bc.close();
  }, [outlet]);

  // Connect to public /display Socket.IO namespace (works across devices/tablets)
  useEffect(() => {
    const displaySocket = io('/display', {
      transports: ['websocket', 'polling'],
    });
    socketRef.current = displaySocket;

    displaySocket.on('connect', () => {
      setConnected(true);
      displaySocket.emit('display:join_outlet', { outlet });
    });

    displaySocket.on('disconnect', () => {
      setConnected(false);
    });

    displaySocket.on('cfd:state', (payload: CfdStatePayload) => {
      if (!payload) return;
      if (!payload.outlet || payload.outlet === outlet) {
        setCfdState(payload);
      }
    });

    displaySocket.on('cfd:clear', (payload?: { outlet?: string }) => {
      if (!payload?.outlet || payload.outlet === outlet) {
        setCfdState(null);
      }
    });

    displaySocket.on('queue:updated', async (payload?: { outlet?: string }) => {
      if (payload?.outlet && payload.outlet !== outlet) return;
      try {
        const res = await fetch(`/api/orders/public-queue?outlet=${encodeURIComponent(outlet)}`);
        if (!res.ok) return;
        const data = await res.json();
        setPreparing(Array.isArray(data.preparing) ? data.preparing : []);
        setReady(Array.isArray(data.ready) ? data.ready : []);
      } catch {
        // Ignore transient failure
      }
    });

    return () => {
      displaySocket.disconnect();
      socketRef.current = null;
    };
  }, [outlet]);

  // Auto-dismiss quick-register success modal after 30 seconds on customer display
  useEffect(() => {
    if (clearSuccessTimerRef.current) {
      window.clearInterval(clearSuccessTimerRef.current);
      clearSuccessTimerRef.current = null;
    }
    const success = cfdState?.quickRegisterSuccess;
    if (!success) {
      setPopupSecondsLeft(0);
      return;
    }

    const updateCountdown = () => {
      const elapsed = Date.now() - (success.createdAt || Date.now());
      const remaining = Math.max(0, Math.ceil((QUICK_REG_POPUP_TTL_MS - elapsed) / 1000));
      setPopupSecondsLeft(remaining);
      if (remaining <= 0) {
        setCfdState((prev) => (prev ? { ...prev, quickRegisterSuccess: null } : null));
        if (clearSuccessTimerRef.current) {
          window.clearInterval(clearSuccessTimerRef.current);
          clearSuccessTimerRef.current = null;
        }
      }
    };

    updateCountdown();
    clearSuccessTimerRef.current = window.setInterval(updateCountdown, 500);
    return () => {
      if (clearSuccessTimerRef.current) {
        window.clearInterval(clearSuccessTimerRef.current);
        clearSuccessTimerRef.current = null;
      }
    };
  }, [cfdState?.quickRegisterSuccess?.createdAt, cfdState?.quickRegisterSuccess?.member_code]);

  const activeSuccess = cfdState?.quickRegisterSuccess;
  const activeDraft = cfdState?.quickRegisterDraft?.open ? cfdState.quickRegisterDraft : null;
  const hasCart = Boolean(cfdState && Array.isArray(cfdState.cart) && cfdState.cart.length > 0);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col justify-between p-6 lg:p-8 select-none overflow-hidden">
      {/* Top Bar */}
      <header className="flex items-center justify-between border-b border-slate-200 pb-4 mb-6">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-orange-500 to-amber-500 flex items-center justify-center shadow-md shadow-orange-500/20">
            <Coffee className="w-6 h-6 text-white" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              NGOLAB • {outlet === 'coworking' ? 'Coworking Space' : 'GeastEats'}
            </h1>
            <p className="text-xs text-slate-500">
              Layar Pelanggan & Status Antrean Real-Time
            </p>
          </div>
        </div>

        <div className="flex items-center gap-4">
          <div className="flex items-center bg-white border border-slate-200 rounded-xl p-1 shadow-sm">
            {(['ngolab', 'coworking'] as OutletKey[]).map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => setOutlet(item)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  outlet === item
                    ? 'bg-orange-500 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {item === 'ngolab' ? 'Ngolab' : 'Coworking'}
              </button>
            ))}
          </div>

          <div className="text-right">
            <div className="text-xl font-bold tabular-nums text-slate-900">
              {now.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}
            </div>
            <div className="text-[11px] text-slate-500 flex items-center justify-end gap-1.5">
              {connected ? (
                <>
                  <Wifi className="w-3.5 h-3.5 text-emerald-600" />
                  <span className="text-emerald-600 font-medium">Terhubung</span>
                </>
              ) : (
                <>
                  <WifiOff className="w-3.5 h-3.5 text-amber-600" />
                  <span className="text-amber-600 font-medium">Mode Lokal</span>
                </>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-6 min-h-0">
        {/* Left/Main Area (8 cols) */}
        <section className="lg:col-span-8 flex flex-col gap-6 min-h-0">
          {/* Mode 4: Quick Register Success Modal Card (highest priority) */}
          {activeSuccess ? (
            <div className="flex-1 rounded-3xl bg-gradient-to-br from-emerald-50 via-white to-white border-2 border-emerald-400 p-8 flex flex-col justify-between shadow-lg">
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-center gap-4">
                  <div className="w-16 h-16 rounded-2xl bg-emerald-100 border border-emerald-300 flex items-center justify-center">
                    <CheckCircle2 className="w-9 h-9 text-emerald-600" />
                  </div>
                  <div>
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-100 text-emerald-800 text-xs font-bold uppercase tracking-wider mb-2">
                      <Sparkles className="w-3.5 h-3.5" /> Pendaftaran Member Berhasil
                    </span>
                    <h2 className="text-3xl font-extrabold text-slate-900">
                      Selamat Datang, {activeSuccess.nama}!
                    </h2>
                    <p className="text-sm text-slate-600 mt-1">
                      Simpan atau foto detail akun sementara di bawah ini. Kami juga telah mengirimkan OTP & link aktivasi ke{' '}
                      <strong className="text-slate-900">{activeSuccess.email}</strong>.
                    </p>
                  </div>
                </div>
                <div className="px-4 py-2 rounded-xl bg-slate-100 border border-slate-200 text-center shrink-0">
                  <div className="text-[11px] text-slate-500">Otomatis tertutup</div>
                  <div className="text-xl font-bold text-orange-600 tabular-nums">{popupSecondsLeft}d</div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 my-6">
                <div className="rounded-2xl bg-slate-50 border border-slate-200 p-6">
                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">
                    Kode Member Anda
                  </div>
                  <div className="text-3xl font-mono font-extrabold tracking-widest text-slate-900">
                    {activeSuccess.member_code}
                  </div>
                  <div className="mt-4 pt-4 border-t border-slate-200 text-sm text-slate-600 space-y-1">
                    <div>Email Login: <strong className="text-slate-900">{activeSuccess.email}</strong></div>
                    {activeSuccess.phone && (
                      <div>Telepon: <strong className="text-slate-900">{activeSuccess.phone}</strong></div>
                    )}
                  </div>
                </div>

                <div className="rounded-2xl bg-gradient-to-br from-orange-50 to-amber-50 border-2 border-orange-400 p-6 flex flex-col justify-center">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-orange-700 mb-2">
                    <KeyRound className="w-4 h-4" /> Password Sementara
                  </div>
                  <div className="text-4xl font-mono font-black tracking-[0.2em] text-orange-600">
                    {activeSuccess.temporaryPassword || 'Cek Email Anda'}
                  </div>
                  <p className="text-xs text-slate-700 mt-3 leading-relaxed">
                    Gunakan password ini untuk login di <strong className="text-slate-900">point.ngolab.online</strong>. Segera verifikasi email via OTP/link untuk klaim{' '}
                    <strong className="text-orange-700">+100 Welcome Points</strong>!
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-between gap-4 rounded-2xl bg-slate-50 border border-slate-200 p-4">
                <div className="flex items-center gap-3 text-sm text-slate-600">
                  <Gift className="w-5 h-5 text-orange-500 shrink-0" />
                  <span>
                    Setelah transaksi selesai & email terverifikasi, Anda bisa tukar poin, main NGOLAB-GAMI, dan lihat katalog menu di PointLab.
                  </span>
                </div>
                <div className="bg-white p-2 rounded-xl border border-slate-200 shrink-0 shadow-sm">
                  <QRCodeSVG value={pointlabRegisterUrl} size={64} />
                </div>
              </div>
            </div>
          ) : activeDraft ? (
            /* Mode 3: Quick Register Live Draft Mirror */
            <div className="flex-1 rounded-3xl bg-white border-2 border-indigo-200 p-8 flex flex-col justify-between shadow-lg">
              <div>
                <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 text-xs font-bold uppercase tracking-wider mb-3">
                  <UserPlus className="w-3.5 h-3.5" /> Pendaftaran Cepat Sedang Berlangsung
                </span>
                <h2 className="text-3xl font-extrabold text-slate-900">Mohon Periksa Data Anda</h2>
                <p className="text-sm text-slate-500 mt-1">
                  Kasir sedang menginput data member Anda. Pastikan nama, email, dan nomor telepon sudah benar sebelum konfirmasi.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 my-6">
                <div className="rounded-2xl bg-slate-50 border border-slate-200 p-5">
                  <div className="text-xs text-slate-500 mb-1">Nama Lengkap</div>
                  <div className="text-xl font-bold text-slate-900 min-h-[1.75rem]">
                    {activeDraft.nama || <span className="text-slate-400 italic">Menunggu input kasir...</span>}
                  </div>
                </div>
                <div className="rounded-2xl bg-slate-50 border border-slate-200 p-5">
                  <div className="text-xs text-slate-500 mb-1">Nomor Telepon / WhatsApp</div>
                  <div className="text-xl font-bold text-slate-900 min-h-[1.75rem]">
                    {activeDraft.phone || <span className="text-slate-400 italic">Menunggu input kasir...</span>}
                  </div>
                </div>
                <div className="rounded-2xl bg-slate-50 border border-slate-200 p-5 md:col-span-2">
                  <div className="text-xs text-slate-500 mb-1">Alamat Email (Untuk OTP & Aktivasi +100 Poin)</div>
                  <div className="text-xl font-bold text-orange-600 min-h-[1.75rem]">
                    {activeDraft.email || <span className="text-slate-400 italic">Menunggu input kasir...</span>}
                  </div>
                </div>
                <div className="rounded-2xl bg-slate-50 border border-slate-200 p-5">
                  <div className="text-xs text-slate-500 mb-1">Kategori Member</div>
                  <div className="text-lg font-bold text-slate-900">
                    {activeDraft.member_type === 'STUDENT' ? 'Mahasiswa / Pelajar' : 'Umum'}
                  </div>
                </div>
                {activeDraft.member_type === 'STUDENT' && (
                  <div className="rounded-2xl bg-slate-50 border border-slate-200 p-5">
                    <div className="text-xs text-slate-500 mb-1">NIM / Nomor Induk</div>
                    <div className="text-lg font-bold text-slate-900">
                      {activeDraft.nim || <span className="text-slate-400 italic">-</span>}
                    </div>
                  </div>
                )}
              </div>

              <div className="rounded-2xl bg-indigo-50 border border-indigo-200 p-4 text-sm text-indigo-800">
                Setelah didaftarkan, password sementara dan kode member Anda akan langsung tampil di layar ini.
              </div>
            </div>
          ) : hasCart && cfdState ? (
            /* Mode 2: Active POS Cart Display */
            <div className="flex-1 rounded-3xl bg-white border border-slate-200 p-6 lg:p-8 flex flex-col justify-between shadow-lg min-h-0">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4 mb-4">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-xl bg-orange-50 border border-orange-200 flex items-center justify-center">
                    <ShoppingBag className="w-5 h-5 text-orange-600" />
                  </div>
                  <div>
                    <h2 className="text-xl font-bold text-slate-900">Ringkasan Pesanan Anda</h2>
                    <p className="text-xs text-slate-500">
                      {cfdState.orderType || 'Dine In'}
                      {cfdState.customerName ? ` • ${cfdState.customerName}` : ''}
                    </p>
                  </div>
                </div>

                {cfdState.member && (
                  <div className="flex items-center gap-2.5 px-4 py-2 rounded-xl bg-emerald-50 border border-emerald-200">
                    <UserCheck className="w-4 h-4 text-emerald-600" />
                    <div className="text-xs">
                      <div className="font-bold text-emerald-900">{cfdState.member.name}</div>
                      <div className="text-emerald-700">
                        {cfdState.member.member_code} • {Number(cfdState.member.points || 0).toLocaleString('id-ID')} pts
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="flex-1 overflow-y-auto space-y-3 pr-1">
                {cfdState.cart.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between rounded-2xl bg-slate-50 border border-slate-200 px-4 py-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-8 h-8 rounded-lg bg-orange-100 text-orange-700 font-bold text-sm flex items-center justify-center shrink-0">
                        {item.quantity}x
                      </span>
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 truncate">{item.name}</div>
                        <div className="text-xs text-slate-500">{formatCurrency(item.price)} / item</div>
                      </div>
                    </div>
                    <div className="font-bold text-slate-900 tabular-nums">
                      {formatCurrency(item.price * item.quantity)}
                    </div>
                  </div>
                ))}
              </div>

              <div className="border-t border-slate-200 pt-5 mt-5 space-y-2.5">
                <div className="flex justify-between text-sm text-slate-500">
                  <span>Subtotal</span>
                  <span className="tabular-nums font-medium text-slate-700">{formatCurrency(cfdState.subtotal)}</span>
                </div>
                {cfdState.discountAmount > 0 && (
                  <div className="flex justify-between text-sm text-emerald-600 font-semibold">
                    <span className="flex items-center gap-1.5">
                      <Tag className="w-4 h-4" /> Voucher {cfdState.voucher?.code ? `(${cfdState.voucher.code})` : ''}
                    </span>
                    <span className="tabular-nums">- {formatCurrency(cfdState.discountAmount)}</span>
                  </div>
                )}
                <div className="flex items-end justify-between pt-2 border-t border-slate-200">
                  <div>
                    <div className="text-xs uppercase tracking-wider text-slate-500 font-semibold">
                      Total Pembayaran {cfdState.paymentMethod ? `(${cfdState.paymentMethod})` : ''}
                    </div>
                    {cfdState.member && cfdState.estimatedPoints > 0 && (
                      <div className="text-xs text-orange-600 font-semibold mt-1 flex items-center gap-1">
                        <Sparkles className="w-3.5 h-3.5" />
                        Estimasi tambah +{cfdState.estimatedPoints} poin setelah lunas
                      </div>
                    )}
                  </div>
                  <div className="text-4xl font-black text-orange-600 tabular-nums">
                    {formatCurrency(cfdState.total)}
                  </div>
                </div>
              </div>
            </div>
          ) : (
            /* Mode 1: Idle Welcome & PointLab QR Promo Poster */
            <div className="flex-1 rounded-3xl bg-gradient-to-br from-white via-white to-orange-50 border border-slate-200 p-8 flex flex-col justify-between shadow-lg">
              <div>
                <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-orange-100 text-orange-700 text-xs font-bold uppercase tracking-wider mb-4">
                  <Sparkles className="w-3.5 h-3.5" /> Selamat Datang di NGOLAB
                </span>
                <h2 className="text-4xl font-black tracking-tight text-slate-900 leading-tight">
                  Ngopi Nyaman, Kerja Fokus,<br />Dapat Poin Setiap Transaksi!
                </h2>
                <p className="text-slate-600 mt-3 max-w-xl text-base leading-relaxed">
                  Daftar member PointLab gratis & verifikasi email Anda untuk langsung mendapatkan{' '}
                  <strong className="text-orange-600">+100 Welcome Points</strong>, tukar voucher hemat, dan mainkan{' '}
                  <strong className="text-slate-900">NGOLAB-GAMI</strong>.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center mt-6 rounded-2xl bg-slate-50 border border-slate-200 p-6">
                <div className="md:col-span-8 space-y-3">
                  <h3 className="text-xl font-bold text-slate-900">Scan QR untuk Daftar / Login PointLab</h3>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    Belum sempat scan? Bilang saja ke kasir untuk{' '}
                    <strong className="text-orange-600">Daftar Cepat Member</strong> — password sementara dan kode member akan langsung muncul di layar ini.
                  </p>
                  <div className="inline-block px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-mono text-orange-600">
                    {pointlabRegisterUrl}
                  </div>
                </div>
                <div className="md:col-span-4 flex justify-center">
                  <div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-md">
                    <QRCodeSVG value={pointlabRegisterUrl} size={136} />
                  </div>
                </div>
              </div>
            </div>
          )}
        </section>

        {/* Right Side: Live Dine-In Queue Strip (4 cols) */}
        <aside className="lg:col-span-4 rounded-3xl bg-white border border-slate-200 p-6 flex flex-col gap-5 min-h-0 shadow-lg">
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <div>
              <h3 className="text-lg font-bold text-slate-900">Antrean Dine-In</h3>
              <p className="text-xs text-slate-500">Update otomatis dari dapur & kasir</p>
            </div>
            <Clock className="w-5 h-5 text-orange-500" />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-emerald-700">
              <span>Siap Diambil</span>
              <span>{ready.length}</span>
            </div>
            {ready.length === 0 ? (
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 text-xs text-slate-500 text-center">
                Belum ada pesanan siap diambil
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2.5">
                {ready.slice(0, 6).map((item) => (
                  <div
                    key={item.id}
                    className="rounded-xl bg-emerald-50 border-2 border-emerald-400 p-3 text-center"
                  >
                    <div className="text-2xl font-black text-emerald-700 tabular-nums">
                      #{item.queue_number}
                    </div>
                    <div className="text-xs font-semibold text-emerald-900 truncate mt-0.5">{item.customer_label}</div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-2 flex-1 min-h-0 overflow-y-auto">
            <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-amber-700">
              <span>Sedang Disiapkan</span>
              <span>{preparing.length}</span>
            </div>
            {preparing.length === 0 ? (
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 text-xs text-slate-500 text-center">
                Antrean dapur sedang kosong
              </div>
            ) : (
              <div className="space-y-2">
                {preparing.slice(0, 8).map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between rounded-xl bg-amber-50/70 border border-amber-200 px-3.5 py-2.5"
                  >
                    <span className="text-lg font-extrabold text-amber-700 tabular-nums">
                      #{item.queue_number}
                    </span>
                    <span className="text-xs font-semibold text-slate-700 truncate max-w-[140px]">
                      {item.customer_label}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>
      </main>
    </div>
  );
}
