import React, { useEffect, useState } from 'react';
import { 
  LayoutDashboard, 
  ShoppingBag, 
  Users, 
  Wallet, 
  History, 
  Settings, 
  ChevronLeft,
  ChevronRight,
  LogOut,
  CreditCard,
  ChefHat,
  Monitor,
  Package,
  Coins,
  PhoneCall,
  UtensilsCrossed,
  TrendingUp,
  Tag,
  Gift,
  CalendarClock,
  CalendarCheck,
  CheckCircle2,
  Webhook,
  X,
  Calculator,
  ExternalLink,
  Ticket,
  UserCog
} from 'lucide-react';
import { cn } from '@/src/lib/utils';
import { motion } from 'motion/react';
import * as Tooltip from '@radix-ui/react-tooltip';

import { useAuth } from '../contexts/AuthContext';
import { useSettings } from '../contexts/SettingsContext';
import { authFetch } from '../lib/authFetch';
import socket from '../lib/socket';

interface SidebarProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export type UserRole = 'Super Admin' | 'Kasir' | 'Koki' | 'Support';

export const navItems = [
  { id: 'dashboard', label: 'Ringkasan', icon: LayoutDashboard, section: 'Utama', roles: ['Super Admin', 'Kasir', 'Koki', 'Support'] },
  { id: 'orders', label: 'Verifikasi & Transaksi', icon: ShoppingBag, section: 'Utama', roles: ['Super Admin', 'Kasir'] },
  { id: 'manual-order', label: 'Pesanan Manual', icon: PhoneCall, section: 'Utama', roles: ['Super Admin', 'Kasir', 'Support'] },
  { id: 'voucher-desk', label: 'Validasi & Tukar Voucher', icon: Ticket, section: 'Utama', roles: ['Super Admin', 'Kasir'] },
  { id: 'reports', label: 'Analisis & Laporan', icon: History, section: 'Utama', roles: ['Super Admin'] },
  { id: 'sales-history', label: 'Riwayat Transaksi', icon: TrendingUp, section: 'Utama', roles: ['Super Admin', 'Kasir'] },
  { id: 'menu-availability', label: 'Ketersediaan Menu', icon: CheckCircle2, section: 'Utama', roles: ['Super Admin', 'Kasir', 'Koki', 'Support'] },
  { id: 'stock', label: 'Inventori', icon: Package, section: 'Utama', roles: ['Super Admin', 'Koki'] },
  { id: 'kds', label: 'Tampilan Dapur', icon: ChefHat, section: 'Utama', roles: ['Super Admin', 'Koki', 'Support'] },
  { id: 'promotions', label: 'Papan Digital', icon: Monitor, section: 'Pemasaran', roles: ['Super Admin'] },
  { id: 'product-promos', label: 'Promo Produk', icon: Tag, section: 'Pemasaran', roles: ['Super Admin'] },
  { id: 'vouchers', label: 'Voucher Koin', icon: Gift, section: 'Pemasaran', roles: ['Super Admin'] },
  { id: 'users', label: 'Database Pengguna', icon: Users, section: 'Manajemen', roles: ['Super Admin', 'Kasir', 'Support'] },
  { id: 'staff', label: 'Tim & Shift', icon: Users, section: 'Manajemen', roles: ['Super Admin'] },
  { id: 'menu-management', label: 'Manajemen Menu', icon: UtensilsCrossed, section: 'Manajemen', roles: ['Super Admin', 'Koki'] },
  { id: 'preorders', label: 'Menu Pre-order', icon: CalendarClock, section: 'Manajemen', roles: ['Super Admin', 'Kasir'] },
  { id: 'preorder-orders', label: 'Pesanan Pre-order', icon: CalendarCheck, section: 'Utama', roles: ['Super Admin', 'Kasir', 'Support'] },
  { id: 'logs', label: 'Log Audit', icon: History, section: 'Sistem', roles: ['Super Admin'] },
  { id: 'api-docs', label: 'API & Integrasi', icon: Webhook, section: 'Sistem', roles: ['Super Admin'] },
  { id: 'settings', label: 'Pengaturan Admin', icon: Settings, section: 'Sistem', roles: ['Super Admin'] },
];

const COLLAPSED_KEY = 'tangolab_sidebar_collapsed';

/** Label di samping ikon saat sidebar ringkas; dirender lewat portal agar tidak terpotong area gulir. */
function NavTooltip({ label, enabled, children }: { label: string; enabled: boolean; children: React.ReactElement; key?: React.Key }) {
  if (!enabled) return children;
  return (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>{children}</Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content side="right" sideOffset={14} className="z-50 rounded-lg bg-ink px-3 py-1.5 text-xs font-bold text-white shadow-lg">
          {label}
          <Tooltip.Arrow className="fill-ink" />
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}

export default function Sidebar({ activeTab, setActiveTab, mobileOpen, onCloseMobile }: SidebarProps) {
  const [isCollapsed, setIsCollapsed] = useState(() => localStorage.getItem(COLLAPSED_KEY) !== 'false');
  const compact = isCollapsed && !mobileOpen;
  const { user, activeRole, setActiveRole, logout } = useAuth();
  const { settings } = useSettings();
  const [stockAlertCount, setStockAlertCount] = useState(0);
  const [kdsPendingCount, setKdsPendingCount] = useState(0);

  useEffect(() => {
    const refreshStockAlerts = async () => {
      try {
        const response = await authFetch('/api/ingredients/summary?outlet=ngolab');
        if (!response.ok) return;
        const data = await response.json();
        setStockAlertCount(Number(data.counts?.low || 0) + Number(data.counts?.critical || 0) + Number(data.counts?.out || 0));
      } catch { /* badge akan dicoba kembali saat event berikutnya */ }
    };
    refreshStockAlerts();
    socket.on('inventory_updated', refreshStockAlerts);
    socket.on('low_stock_alert', refreshStockAlerts);
    return () => {
      socket.off('inventory_updated', refreshStockAlerts);
      socket.off('low_stock_alert', refreshStockAlerts);
    };
  }, []);

  useEffect(() => {
    const refreshKdsPending = async () => {
      try {
        const response = await authFetch('/api/orders/kds/pending-count');
        if (!response.ok) return;
        const data = await response.json();
        setKdsPendingCount(Number(data.total || 0));
      } catch { /* sinkronisasi berikutnya akan mencoba kembali */ }
    };
    refreshKdsPending();
    const interval = window.setInterval(refreshKdsPending, 30000);
    socket.on('new_order', refreshKdsPending);
    socket.on('order_updated', refreshKdsPending);
    socket.on('preorder_due', refreshKdsPending);
    return () => {
      window.clearInterval(interval);
      socket.off('new_order', refreshKdsPending);
      socket.off('order_updated', refreshKdsPending);
      socket.off('preorder_due', refreshKdsPending);
    };
  }, []);
  
  useEffect(() => {
    localStorage.setItem(COLLAPSED_KEY, String(isCollapsed));
  }, [isCollapsed]);

  const currentRole = activeRole || user?.role || 'Kasir';

  const filteredNavItems = navItems.filter(item => item.roles.includes(currentRole));
  const sections = Array.from(new Set(filteredNavItems.map(item => item.section)));

  const navButtonClass = cn(
    'w-full flex items-center gap-3 py-2.5 rounded-full transition-colors duration-200 group relative text-sm font-medium',
    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink',
    compact ? 'w-11 h-11 mx-auto justify-center px-0' : 'px-4'
  );

  return (
    <Tooltip.Provider delayDuration={150}>
    <aside
      id="main-navigation"
      aria-label="Navigasi utama"
      className={cn('h-dvh glow-surface text-ink flex-col fixed inset-y-0 left-0 z-40 shadow-premium w-[272px] rounded-r-3xl md:relative md:flex md:shrink-0 md:h-[calc(100dvh-1.5rem)] md:my-3 md:ml-3 md:rounded-[2rem] md:transition-[width] md:duration-300', mobileOpen ? 'flex' : 'hidden', isCollapsed ? 'md:w-[72px]' : 'md:w-[260px]')}
    >
      {/* Logo Section */}
      <div className={cn('pt-5 pb-4 flex items-center gap-3 overflow-hidden', compact ? 'justify-center px-0' : 'px-5')}>
        <img
          src={settings.brand_logo_url || '/ngolab-logo-on-orange.png'}
          alt={settings.brand_logo_url ? settings.brand_name : 'Ngolab'}
          className={cn('w-12 h-12 shrink-0', settings.brand_logo_url ? 'rounded-2xl bg-stone-50 object-cover' : 'object-contain')}
        />
        {!compact && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="whitespace-nowrap flex flex-col min-w-0"
          >
            <span className="text-sm font-bold text-ink truncate">{settings.brand_name}</span>
            <span className="text-xs text-ink/85 truncate">
              {settings.brand_subtitle}{!/admin/i.test(settings.brand_subtitle) && <span className="font-bold"> Admin</span>}
            </span>
          </motion.div>
        )}
      </div>

      <button type="button" onClick={onCloseMobile} aria-label="Tutup navigasi" className="absolute right-3 top-6 p-2 rounded-full text-ink hover:bg-white/25 md:hidden"><X size={20} /></button>

      {/* Role Switcher for Admin */}
      {user?.role === 'Super Admin' && (compact ? (
        <NavTooltip label={`Tampilan peran: ${currentRole}`} enabled>
          <button
            type="button"
            onClick={() => setIsCollapsed(false)}
            aria-label={`Ganti tampilan peran, sekarang ${currentRole}`}
            className="w-11 h-11 mx-auto mb-2 shrink-0 rounded-full flex items-center justify-center border border-ink/20 text-ink hover:bg-white/25 transition-colors"
          >
            <UserCog size={18} />
          </button>
        </NavTooltip>
      ) : (
        <div className="px-4 pb-3">
          <p className="text-[11px] font-medium text-ink/85 mb-1.5 px-1">Tampilan peran</p>
          <div className="flex gap-1 p-1 bg-ink/10 rounded-full">
            {(['Super Admin', 'Kasir', 'Koki', 'Support'] as UserRole[]).map(r => (
              <button
                key={r}
                aria-pressed={currentRole === r}
                onClick={() => {
                  setActiveRole(r);
                  // Auto navigate to the default page of the new role
                  if (r === 'Super Admin') setActiveTab('dashboard');
                  else if (r === 'Kasir') setActiveTab('orders');
                  else if (r === 'Koki') setActiveTab('kds');
                  else if (r === 'Support') setActiveTab('manual-order');
                }}
                className={cn(
                  'flex-1 text-[11px] font-bold py-2 px-1 rounded-full transition-colors',
                  currentRole === r ? 'bg-stone-50 text-ink' : 'text-ink hover:bg-white/25'
                )}
              >
                {r === 'Super Admin' ? 'Admin' : r}
              </button>
            ))}
          </div>
        </div>
      ))}

      {/* Navigation */}
      <motion.nav layoutScroll aria-label="Menu" className={cn('flex-1 min-h-0 overflow-y-auto overflow-x-hidden py-2 sidebar-scroll', compact ? 'space-y-2' : 'space-y-5')}>
        {sections.map((section, sectionIndex) => (
          <div key={section} className="space-y-1">
            {!compact ? (
              <h3 className="px-7 pb-1 text-[11px] font-medium text-ink/85">{section}</h3>
            ) : sectionIndex > 0 && (
              <div className="w-6 mx-auto mb-2 border-t border-ink/20" />
            )}
            <div className="px-3 space-y-1">
              {filteredNavItems
                .filter(item => item.section === section)
                .map(item => {
                  const active = activeTab === item.id;
                  const badge = item.id === 'kds' ? kdsPendingCount : item.id === 'stock' ? stockAlertCount : 0;
                  return (
                    <NavTooltip key={item.id} label={item.label} enabled={compact}>
                      <button
                        onClick={() => { setActiveTab(item.id); onCloseMobile(); }}
                        aria-label={item.label}
                        aria-current={activeTab === item.id ? 'page' : undefined}
                        className={cn(navButtonClass, active ? 'text-slate-900 font-bold' : 'text-ink hover:bg-white/25')}
                      >
                        {active && (
                          <motion.span
                            layoutId="active-pill"
                            transition={{ type: 'spring', stiffness: 420, damping: 36 }}
                            className={compact ? 'nav-glow absolute inset-0 rounded-full' : 'nav-notch'}
                          />
                        )}
                        <span className={cn('relative w-8 h-8 -my-1.5 -ml-2 shrink-0 rounded-full flex items-center justify-center', compact && 'm-0', active && (compact ? 'text-indigo-600' : 'nav-glow-icon text-ink'))}>
                          <item.icon className="w-[18px] h-[18px]" />
                        </span>
                        {!compact && <span className="relative whitespace-nowrap">{item.label}</span>}
                        {badge > 0 && (
                          <span className={cn(
                            'min-w-5 h-5 px-1 rounded-full bg-stone-50 text-ink text-[11px] font-bold flex items-center justify-center',
                            item.id === 'kds' && 'animate-pulse',
                            compact ? 'absolute -top-1 -right-1' : 'relative ml-auto'
                          )}>{badge > 99 ? '99+' : badge}</span>
                        )}
                      </button>
                    </NavTooltip>
                  );
                })}
            </div>
          </div>
        ))}
        {/* Ekosistem Ngolab Integration */}
        <div className="space-y-1">
          {!compact ? (
            <h3 className="px-7 pb-1 text-[11px] font-medium text-ink/85">Ekosistem terintegrasi</h3>
          ) : (
            <div className="w-6 mx-auto mb-2 border-t border-ink/20" />
          )}
          <div className="px-3">
            <NavTooltip label="Kalkulator HPP & Finansial" enabled={compact}>
              <a
                href="https://hpp.ngolab.online"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Kalkulator HPP & Finansial (buka tab baru)"
                className={cn(navButtonClass, 'text-ink hover:bg-white/25')}
              >
                <Calculator className="w-[18px] h-[18px] shrink-0" />
                {!compact && (
                  <span className="flex-1 flex items-center justify-between min-w-0">
                    <span className="truncate">Kalkulator HPP</span>
                    <ExternalLink className="w-3.5 h-3.5 opacity-60 ml-1 shrink-0" />
                  </span>
                )}
              </a>
            </NavTooltip>
          </div>
        </div>
      </motion.nav>

      {/* Footer / Profile */}
      <div className={cn('p-3 flex items-center gap-2 border-t border-ink/20', compact && 'flex-col')}>
        <div className="w-10 h-10 shrink-0 rounded-full bg-brand-blue flex items-center justify-center font-bold text-xs text-white uppercase">
          {(user?.name || 'User').substring(0, 2)}
        </div>
        {!compact && (
          <div className="flex-1 min-w-0">
            <p className="text-xs font-bold text-ink truncate">{user?.name}</p>
            <p className="text-[11px] text-ink/85">{currentRole === 'Super Admin' ? 'Admin' : currentRole}</p>
          </div>
        )}
        <NavTooltip label="Keluar" enabled={compact}>
          <button
            onClick={logout}
            className="w-10 h-10 shrink-0 rounded-full flex items-center justify-center text-ink hover:bg-ink hover:text-white transition-colors"
            aria-label="Keluar"
          >
            <LogOut size={17} />
          </button>
        </NavTooltip>
      </div>

      {/* Collapse Toggle */}
      <button
        onClick={() => setIsCollapsed(!isCollapsed)}
        aria-label={isCollapsed ? 'Perluas navigasi' : 'Ringkas navigasi'}
        aria-expanded={!isCollapsed}
        className={cn('hidden md:flex absolute -right-3 w-6 h-6 bg-white dark:bg-slate-800 border border-slate-200 rounded-full items-center justify-center text-slate-600 hover:text-indigo-600 transition-colors z-30 shadow-premium', isCollapsed ? 'top-[4.25rem]' : 'top-8')}
      >
        {isCollapsed ? <ChevronRight size={12} /> : <ChevronLeft size={12} />}
      </button>
    </aside>
    </Tooltip.Provider>
  );
}
