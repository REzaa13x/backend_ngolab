import React, { useState, useEffect, useRef } from 'react';
import Sidebar, { navItems } from './Sidebar';
import ThemeToggle from './ThemeToggle';
import LiveClock from './LiveClock';
import IntroSplash, { useIntro } from './IntroSplash';
import Dashboard from './Dashboard';
import OrderManagement from './OrderManagement';
import ManualOrder from './ManualOrder';
import VoucherDesk from './VoucherDesk';
import UserManagement from './UserManagement';
import KDS from './KDS';
import PromotionManagement from './PromotionManagement';
import StockManagement from './StockManagement';
import StaffManagement from './StaffManagement';
import AuditLogs from './AuditLogs';
import ProductPromoManagement from './ProductPromoManagement';
import VoucherManagement from './VoucherManagement';
import MenuAvailability from './MenuAvailability';
import SalesReport from './SalesReport';
import MenuManagement from './MenuManagement';
import SalesHistory from './SalesHistory';
import IoTConfig from './IoTConfig';
import PreorderManagement from './PreorderManagement';
import PreorderOrders from './PreorderOrders';
import ApiDocumentation from './ApiDocumentation';
import { cn } from '@/src/lib/utils';
import { motion, AnimatePresence, MotionConfig, useReducedMotion } from 'motion/react';
import { Menu, Volume2, VolumeX } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useSettings } from '../contexts/SettingsContext';
import socket from '../lib/socket';
import { playBellWithResume, playConfiguredKdsSound, unlockAudioContext } from '../lib/audioHelper';
import { createOrderBellDeduper, getOrderBellType, subscribeToOrderEvents } from '../lib/orderEvents';

// Halaman kerja cepat kasir dan dapur: transisi dibuat singkat tanpa gerakan atau blur.
const FAST_TABS = new Set(['orders', 'manual-order', 'voucher-desk', 'kds']);

export default function Layout() {
  const { user, activeRole } = useAuth();
  const { settings } = useSettings();
  const bellDeduper = useRef(createOrderBellDeduper());
  // Ref agar handler socket selalu baca nilai soundEnabled terbaru (no stale closure)
  const soundEnabledRef = useRef(localStorage.getItem('tangolab_sound_enabled') !== 'false');
  
  // Define default tab based on role
const DEFAULT_TAB_BY_ROLE: Record<string, string> = {
  'Super Admin': 'dashboard',
  'Kasir': 'orders',
  'Koki': 'kds',
  'Support': 'kds'
};

  const [activeTab, setActiveTab] = useState(
    DEFAULT_TAB_BY_ROLE[activeRole || user?.role || ''] || 'dashboard'
  );

  const [soundEnabled, setSoundEnabled] = useState(() => {
    const saved = localStorage.getItem('tangolab_sound_enabled');
    return saved !== 'false';
  });
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);
  const reduceMotion = useReducedMotion();
  const calmTransition = reduceMotion || FAST_TABS.has(activeTab);

  useEffect(() => {
    if (!mobileNavOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileNavOpen(false);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [mobileNavOpen]);

  // Sync sound settings across tabs and components
  useEffect(() => {
    const syncSound = () => {
      const val = localStorage.getItem('tangolab_sound_enabled') !== 'false';
      setSoundEnabled(val);
    };
    window.addEventListener('sound_enabled_change', syncSound);
    window.addEventListener('storage', syncSound);
    return () => {
      window.removeEventListener('sound_enabled_change', syncSound);
      window.removeEventListener('storage', syncSound);
    };
  }, []);

  // Sync sound state changes to localStorage and notify other components
  useEffect(() => {
    localStorage.setItem('tangolab_sound_enabled', String(soundEnabled));
    window.dispatchEvent(new Event('sound_enabled_change'));
    soundEnabledRef.current = soundEnabled; // always up-to-date in socket handlers
  }, [soundEnabled]);

  // Auto-unlock AudioContext on first user interaction anywhere on the document
  useEffect(() => {
    const handleFirstInteraction = async () => {
      const success = await unlockAudioContext();
      if (success) {
        setAudioUnlocked(true);
        // Remove listener once unlocked
        document.removeEventListener('click', handleFirstInteraction);
        document.removeEventListener('touchstart', handleFirstInteraction);
        console.log("🔊 [Global Layout] AudioContext successfully unlocked via user interaction.");
      }
    };

    document.addEventListener('click', handleFirstInteraction);
    document.addEventListener('touchstart', handleFirstInteraction);

    return () => {
      document.removeEventListener('click', handleFirstInteraction);
      document.removeEventListener('touchstart', handleFirstInteraction);
    };
  }, []);

  // ─── GLOBAL KITCHEN BELL ───────────────────────────────────────────────────
  // Subscribe ke socket events SEKALI di level Layout agar suara berbunyi
  // untuk SEMUA jenis pesanan (manual, online, preorder) tanpa perlu
  // setiap komponen mendaftarkan listener sendiri-sendiri.
  // soundEnabledRef & settingsRef memastikan handler selalu baca nilai terbaru
  // tanpa harus unsubscribe/re-subscribe setiap state berubah.
  const settingsRef = useRef(settings);
  useEffect(() => { settingsRef.current = settings; }, [settings]);

  useEffect(() => {
    const ringBell = async (type: 'new_order' | 'ready', orderId: string | number) => {
      if (!soundEnabledRef.current) return;
      if (!bellDeduper.current.shouldRing(type, orderId)) return;
      console.log(`🔔 [Layout] Bell "${type}" untuk order #${orderId}`);
      try {
        await playConfiguredKdsSound(type, settingsRef.current as Record<string, unknown>);
      } catch (e) {
        console.warn('[Layout] Bell gagal diputar:', e);
      }
    };

    const onPreorderDue = (campaign: any) => {
      const releaseId = `preorder:${campaign?.id ?? 'unknown'}`;
      if (campaign?.id != null) ringBell('new_order', releaseId);
    };

    const unsubscribe = subscribeToOrderEvents(socket, {
      onNewOrder: (payload: any) => {
        const bellType = getOrderBellType('new_order', payload);
        if (bellType && payload?.id != null) ringBell(bellType, payload.id);
      },
      onOrderUpdated: (payload: any) => {
        const bellType = getOrderBellType('order_updated', payload);
        if (bellType && payload?.id != null) ringBell(bellType, payload.id);
      },
    });
    socket.on('preorder_due', onPreorderDue);

    // Pastikan socket terhubung
    if (!socket.connected) socket.connect();

    return () => {
      unsubscribe();
      socket.off('preorder_due', onPreorderDue);
    };
  // Mount once — soundEnabledRef & settingsRef selalu up-to-date via effect above
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);


  const toggleSound = async () => {
    const newSoundEnabled = !soundEnabled;
    setSoundEnabled(newSoundEnabled);
    if (newSoundEnabled) {
      const success = await unlockAudioContext();
      if (success) {
        setAudioUnlocked(true);
        // Play a quick chime to verify audio works
        playBellWithResume('ready');
      }
    }
  };

  const tabTitles: Record<string, string> = {
    'dashboard': 'Ringkasan Dasbor',
    'orders': 'Verifikasi & Transaksi',
    'manual-order': 'Buat Pesanan Manual',
    'voucher-desk': 'Validasi & Tukar Voucher',
    'reports': 'Analisis & Laporan',
    'users': 'Database Pengguna',
    'kds': 'Sistem Tampilan Dapur',
    'promotions': 'Manajer Papan Digital',
    'stock': 'Inventori Ngolab',
    'staff': 'Tim & Manajemen Shift',
    'logs': 'Pusat Log & Audit Sistem',
    'product-promos': 'Manajemen Promo Produk',
    'vouchers': 'Manajemen Voucher Koin',
    'menu-availability': 'Ketersediaan Menu',
    'menu-management': 'Manajemen Menu',
    'preorders': 'Menu Pre-order',
    'preorder-orders': 'Pesanan Pre-order',
    'sales-history': 'Riwayat Transaksi',
    'settings': 'Hardware & IoT Configuration',
    'api-docs': 'Dokumentasi & API'
  };

  const introPhase = useIntro();
  const activeSection = navItems.find(item => item.id === activeTab)?.section;

  const renderContent = () => {
    switch (activeTab) {
      case 'dashboard': return <Dashboard />;
      case 'orders': return <OrderManagement />;
      case 'manual-order': return <ManualOrder />;
      case 'voucher-desk': return <VoucherDesk />;
      case 'reports': return <SalesReport />;
      case 'stock': return <StockManagement />;
      case 'staff': return <StaffManagement />;
      case 'users': return <UserManagement />;
      case 'kds': return <KDS />;
      case 'promotions': return <PromotionManagement />;
      case 'logs': return <AuditLogs />;
      case 'product-promos': return <ProductPromoManagement />;
      case 'vouchers': return <VoucherManagement />;
      case 'menu-availability': return <MenuAvailability onNavigate={setActiveTab} />;
      case 'menu-management': return <MenuManagement onNavigate={setActiveTab} />;
      case 'preorders': return <PreorderManagement />;
      case 'preorder-orders': return <PreorderOrders />;
      case 'sales-history': return <SalesHistory />;
      case 'settings': return <IoTConfig />;
      case 'api-docs': return <ApiDocumentation />;
      default: return <Dashboard />;
    }
  };

  return (
    <MotionConfig reducedMotion="user">
    <IntroSplash phase={introPhase} name={user?.name} />
    <div className={cn('app-shell', introPhase === 'hold' && 'intro-hold', 'flex h-dvh text-slate-900 overflow-hidden')}>
      {mobileNavOpen && <button type="button" aria-label="Tutup navigasi" onClick={() => setMobileNavOpen(false)} className="fixed inset-0 z-30 bg-black/50 md:hidden" />}
      <Sidebar activeTab={activeTab} setActiveTab={setActiveTab} mobileOpen={mobileNavOpen} onCloseMobile={() => setMobileNavOpen(false)} />
      
      <main className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Top Header */}
        <header className="h-16 border-b border-slate-100 md:border-transparent bg-white/80 md:bg-transparent dark:bg-[#1b1c1f]/80 md:dark:bg-transparent backdrop-blur-md md:backdrop-blur-none flex items-center justify-between px-4 sm:px-8 shrink-0 z-10 gap-2">
          <div className="flex items-center gap-2 sm:gap-4 flex-1 min-w-0">
            <button type="button" aria-label="Buka navigasi" aria-controls="main-navigation" aria-expanded={mobileNavOpen} onClick={() => setMobileNavOpen(true)} className="md:hidden p-2 -ml-2 rounded-lg hover:bg-slate-100 text-slate-600"><Menu size={22} /></button>
            <h1 className="text-sm font-medium text-slate-500 truncate">
              {activeSection && <span className="hidden sm:inline">{activeSection} <span aria-hidden="true" className="mx-1 text-slate-300">/</span> </span>}
              <span className="font-semibold text-slate-900">{tabTitles[activeTab] || activeTab}</span>
            </h1>
          </div>

          <div className="flex items-center gap-2 sm:gap-4 shrink-0">
            <div className="hidden lg:block"><LiveClock /></div>
            <div className="flex items-center gap-2">
              <ThemeToggle />
              {/* Global Kitchen Bell Toggle Button */}
              <button
                onClick={toggleSound}
                title={soundEnabled ? 'Matikan suara bel' : 'Aktifkan suara bel'}
                aria-label={soundEnabled ? 'Matikan suara bel' : 'Aktifkan suara bel'}
                aria-pressed={soundEnabled}
                className={cn(
                  "p-2 rounded-full transition-colors flex items-center justify-center relative",
                  soundEnabled
                    ? "text-slate-500 hover:text-indigo-600 hover:bg-indigo-50"
                    : "text-rose-500 hover:text-rose-600 bg-rose-50 dark:bg-rose-500/10 hover:bg-rose-100/80 dark:hover:bg-rose-500/20"
                )}
              >
                {soundEnabled ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
                {soundEnabled && !audioUnlocked && (
                  <span className="absolute top-1 right-1 w-2 h-2 bg-amber-500 rounded-full border border-white animate-pulse" title="Perlu interaksi untuk mengaktifkan audio" />
                )}
              </button>


            </div>
            
            <div className="h-6 w-[1px] bg-slate-100 mx-1" />
            
            <div className="flex items-center gap-3">
              <div className="text-right hidden sm:block">
                <p className="text-xs font-bold text-slate-900">{user?.name || 'Guest'}</p>
                <p className="text-[10px] text-slate-500 font-medium">GeastEats &middot; {activeRole || user?.role || 'Kasir'}</p>
              </div>
              <div className="w-9 h-9 rounded-full bg-brand-blue flex items-center justify-center text-white font-bold text-xs">
                {(user?.name?.charAt(0) || 'U').toUpperCase()}
              </div>
            </div>
          </div>
        </header>

        {/* Content Area */}
        <div ref={contentRef} className="flex-1 overflow-y-auto p-4 sm:p-8 md:pt-2 custom-scrollbar">
          <AnimatePresence mode="wait" onExitComplete={() => contentRef.current?.scrollTo(0, 0)}>
            <motion.div
              key={activeTab}
              initial={calmTransition ? { opacity: 0 } : { opacity: 0, y: 14, filter: 'blur(8px)' }}
              // filter harus kembali ke 'none': sisa blur(0px) membuat modal `fixed` di dalam halaman salah posisi.
              animate={calmTransition ? { opacity: 1 } : { opacity: 1, y: 0, filter: 'blur(0px)', transitionEnd: { filter: 'none' } }}
              exit={calmTransition ? { opacity: 0 } : { opacity: 0, filter: 'blur(6px)' }}
              transition={{ duration: calmTransition ? 0.1 : 0.28, ease: 'easeOut' }}
              className={cn('max-w-7xl mx-auto w-full', !calmTransition && 'page-stagger')}
            >
              {renderContent()}
            </motion.div>
          </AnimatePresence>
        </div>
      </main>
    </div>
    </MotionConfig>
  );
}
