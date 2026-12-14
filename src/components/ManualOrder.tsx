import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useAuth } from '../contexts/AuthContext';
import {
  Search,
  ShoppingBag,
  Plus,
  Minus,
  User,
  Check,
  RefreshCw,
  Coffee,
  Package,
  ReceiptText,
  Trash2,
  Banknote,
  CreditCard,
  Crown,
  Ticket,
  Camera,
  UserPlus,
  X,
  Gift,
  AlertCircle,
  ShieldCheck,
  Coins,
  Monitor,
  Tv,
  Copy,
  KeyRound,
  CheckCircle2,
} from 'lucide-react';
import { motion } from 'motion/react';
import { cn } from '@/src/lib/utils';
import { authFetch } from '../lib/authFetch';
import socket from '../lib/socket';
import CameraScannerModal from './CameraScannerModal';

interface MemberSummary {
  member_id: string;
  member_code: string;
  member_type: string;
  user_id: string;
  nama: string;
  email: string | null;
  email_verified?: boolean;
  email_verified_at?: string | null;
  phone: string | null;
  nim: string | null;
  rfid_tag_id: string | null;
  current_points: number;
  tier_name: string;
  multiplier: number;
  active_vouchers_count: number;
}

interface ActiveMemberVoucher {
  voucher_id: string;
  code: string;
  title: string;
  description: string | null;
  discount_type: string;
  discount_value: number;
  min_order: number;
  free_item_name: string | null;
  expires_at: string | null;
  source: 'user_vouchers' | 'redemptions';
}

interface AppliedVoucher {
  source: 'user_vouchers' | 'redemptions';
  voucher_id: string;
  code: string;
  title: string;
  discount_type: 'fixed' | 'percentage' | 'free_item' | 'none';
  discount_value: number;
  min_order: number;
  computed_discount: number;
  final_price: number;
  is_free_item: boolean;
  free_item_name: string | null;
  owner: {
    user_id: string;
    member_id: string | null;
    member_code: string | null;
    nama: string;
    phone: string | null;
  };
}

function maskPhone(phone: string | null | undefined): string {
  const clean = String(phone || '').trim();
  if (!clean) return '-';
  if (clean.length <= 4) return clean;
  return `${clean.slice(0, 4)}••••${clean.slice(-4)}`;
}

function isVoucherPrefix(value: string): boolean {
  const upper = value.trim().toUpperCase();
  return upper.startsWith('VCH-') || upper.startsWith('NGLB-') || upper.startsWith('CODE-');
}

export default function ManualOrder() {
  const { user } = useAuth();
  const [customerMode, setCustomerMode] = useState<'guest' | 'member'>('guest');
  const [manualCustomerName, setManualCustomerName] = useState('');
  const [manualCustomerPhone, setManualCustomerPhone] = useState('');
  const [selectedMember, setSelectedMember] = useState<MemberSummary | null>(null);
  const [memberQuery, setMemberQuery] = useState('');
  const [memberResults, setMemberResults] = useState<MemberSummary[]>([]);
  const [memberSearching, setMemberSearching] = useState(false);
  const [memberSearchError, setMemberSearchError] = useState('');
  const [memberActiveVouchers, setMemberActiveVouchers] = useState<ActiveMemberVoucher[]>([]);
  const [pendingListVoucher, setPendingListVoucher] = useState<ActiveMemberVoucher | null>(null);
  const [voucherLast4Input, setVoucherLast4Input] = useState('');

  // Quick Register Modal
  const [quickRegOpen, setQuickRegOpen] = useState(false);
  const [quickRegForm, setQuickRegForm] = useState({
    nama: '',
    email: '',
    phone: '',
    member_type: 'STUDENT' as 'STUDENT' | 'GENERAL',
    nim: '',
  });
  const [quickRegLoading, setQuickRegLoading] = useState(false);
  const [quickRegError, setQuickRegError] = useState('');
  const [quickRegSuccess, setQuickRegSuccess] = useState<{
    nama: string;
    email: string;
    phone: string;
    member_code: string;
    temporaryPassword: string;
    createdAt: number;
  } | null>(null);
  const [copiedTempPassword, setCopiedTempPassword] = useState(false);

  // Voucher POS State
  const [voucherCodeInput, setVoucherCodeInput] = useState('');
  const [appliedVoucher, setAppliedVoucher] = useState<AppliedVoucher | null>(null);
  const [voucherLoading, setVoucherLoading] = useState(false);
  const [voucherError, setVoucherError] = useState('');

  // Camera Scanner Modal
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerTarget, setScannerTarget] = useState<'auto' | 'voucher'>('auto');

  // Cart & Order State
  const [selectedItems, setSelectedItems] = useState<{ id: string | number; quantity: number }[]>([]);
  const [menuItems, setMenuItems] = useState<any[]>([]);
  const [searchMenu, setSearchMenu] = useState('');
  const [manualSubmitting, setManualSubmitting] = useState(false);
  const [successMessage, setSuccessMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [selectedOutlet, setSelectedOutlet] = useState<'ngolab' | 'coworking'>('ngolab');
  const [paymentMethod, setPaymentMethod] = useState('Tunai');
  const [paymentStatus, setPaymentStatus] = useState<'belum_bayar' | 'lunas'>('belum_bayar');
  const [cashReceived, setCashReceived] = useState(0);
  const [selectedCategory, setSelectedCategory] = useState('Semua');
  const [retailOnly, setRetailOnly] = useState(false);
  const [orderMode, setOrderMode] = useState<'regular' | 'preorder'>('regular');
  const [preorderCampaigns, setPreorderCampaigns] = useState<any[]>([]);
  const [selectedCampaignId, setSelectedCampaignId] = useState('');
  const [paymentTiming, setPaymentTiming] = useState<'before_pickup' | 'on_pickup'>('before_pickup');
  const appliedVoucherCodeRef = useRef<string | null>(null);
  appliedVoucherCodeRef.current = appliedVoucher?.code || null;

  useEffect(() => {
    let active = true;
    const url =
      orderMode === 'regular'
        ? `/api/menu?outlet=${selectedOutlet}`
        : `/api/preorders/active?outlet=${selectedOutlet}`;
    authFetch(url)
      .then((res) => res.json())
      .then((data) => {
        if (!active || !Array.isArray(data)) return;
        if (orderMode === 'regular') {
          setPreorderCampaigns([]);
          setSelectedCampaignId('');
          setMenuItems(data);
        } else {
          setPreorderCampaigns(data);
          const campaign = data[0];
          setSelectedCampaignId(campaign?.id || '');
          setMenuItems(
            (campaign?.items || []).map((item: any) => ({
              ...item,
              image: item.image_url,
              stock: item.remaining_quota,
              campaignId: campaign.id,
              preorder: true,
            }))
          );
        }
      })
      .catch((err) => console.error('Menu fetch failed:', err));

    return () => {
      active = false;
    };
  }, [selectedOutlet, orderMode]);

  const chooseCampaign = (campaignId: string) => {
    const campaign = preorderCampaigns.find((item) => item.id === campaignId);
    setSelectedCampaignId(campaignId);
    setSelectedItems([]);
    setSelectedCategory('Semua');
    setMenuItems(
      (campaign?.items || []).map((item: any) => ({
        ...item,
        image: item.image_url,
        stock: item.remaining_quota,
        campaignId: campaign.id,
        preorder: true,
      }))
    );
  };

  const filteredMenu = useMemo(() => {
    if (!Array.isArray(menuItems)) return [];
    return menuItems.filter((m) => {
      if (retailOnly && m.category !== 'Retail') return false;
      const matchesSearch =
        (m.name || '').toLowerCase().includes(searchMenu.toLowerCase()) ||
        (m.category || '').toLowerCase().includes(searchMenu.toLowerCase());
      const matchesCategory = selectedCategory === 'Semua' || m.category === selectedCategory;
      return matchesSearch && matchesCategory;
    });
  }, [menuItems, searchMenu, selectedCategory, retailOnly]);

  const categories = useMemo(() => {
    const values = menuItems
      .map((item) => item.category)
      .filter((category): category is string => Boolean(category));
    return ['Semua', ...Array.from(new Set(values))];
  }, [menuItems]);

  const addToManualOrder = (id: string | number) => {
    setSelectedItems((prev) => {
      const existing = prev.find((i) => i.id.toString() === id.toString());
      if (existing) {
        return prev.map((i) => (i.id.toString() === id.toString() ? { ...i, quantity: i.quantity + 1 } : i));
      }
      return [...prev, { id, quantity: 1 }];
    });
  };

  const removeFromManualOrder = (id: string | number) => {
    setSelectedItems((prev) => {
      const existing = prev.find((i) => i.id.toString() === id.toString());
      if (existing && existing.quantity > 1) {
        return prev.map((i) => (i.id.toString() === id.toString() ? { ...i, quantity: i.quantity - 1 } : i));
      }
      return prev.filter((i) => i.id.toString() !== id.toString());
    });
  };

  const cartItemsPayload = useMemo(() => {
    return selectedItems.map((cartItem) => {
      const menu = menuItems.find((m) => m.id.toString() === cartItem.id.toString());
      return {
        id: cartItem.id,
        name: menu?.name || 'Unknown',
        category: menu?.category || undefined,
        price: Number(menu?.price || 0),
        quantity: cartItem.quantity,
      };
    });
  }, [selectedItems, menuItems]);

  const manualOrderSubtotal = useMemo(() => {
    return cartItemsPayload.reduce((acc, item) => acc + item.price * item.quantity, 0);
  }, [cartItemsPayload]);

  const discountAmount = appliedVoucher ? Number(appliedVoucher.computed_discount || 0) : 0;
  const manualOrderTotal = Math.max(0, manualOrderSubtotal - discountAmount);

  const cfdChannelRef = useRef<BroadcastChannel | null>(null);

  useEffect(() => {
    if (!socket.connected) {
      socket.connect();
    }
    if (typeof BroadcastChannel !== 'undefined') {
      cfdChannelRef.current = new BroadcastChannel('ngolab-pos-cfd');
    }
    return () => {
      if (cfdChannelRef.current) {
        cfdChannelRef.current.close();
        cfdChannelRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const estimatedPoints =
      selectedMember && manualOrderTotal > 0 ? Math.floor(manualOrderTotal / 1000) : 0;

    const payload = {
      outlet: selectedOutlet,
      orderType: orderMode === 'preorder' ? 'Pre-Order' : 'Dine In',
      customerName: manualCustomerName.trim() || selectedMember?.nama || '',
      paymentMethod,
      member: selectedMember
        ? {
            member_code: selectedMember.member_code,
            name: selectedMember.nama,
            tier: selectedMember.tier_name,
            points: selectedMember.current_points,
            email_verified: Boolean(selectedMember.email_verified),
          }
        : null,
      voucher: appliedVoucher
        ? {
            code: appliedVoucher.code,
            title: appliedVoucher.title,
            discountAmount,
          }
        : null,
      cart: cartItemsPayload.map((item) => ({
        id: String(item.id),
        name: item.name,
        price: item.price,
        quantity: item.quantity,
        category: item.category,
      })),
      subtotal: manualOrderSubtotal,
      discountAmount,
      total: manualOrderTotal,
      estimatedPoints,
      quickRegisterDraft: quickRegOpen
        ? {
            open: true,
            nama: quickRegForm.nama,
            email: quickRegForm.email,
            phone: quickRegForm.phone,
            member_type: quickRegForm.member_type,
            nim: quickRegForm.nim,
          }
        : null,
      quickRegisterSuccess: quickRegSuccess,
      updatedAt: Date.now(),
    };

    const timer = window.setTimeout(() => {
      try {
        cfdChannelRef.current?.postMessage({ type: 'cfd:sync', state: payload });
      } catch {
        // Ignore BroadcastChannel errors in unsupported contexts
      }
      if (socket.connected) {
        socket.emit('cfd:sync', { outlet: selectedOutlet, state: payload });
      }
    }, 60);

    return () => window.clearTimeout(timer);
  }, [
    selectedOutlet,
    orderMode,
    manualCustomerName,
    paymentMethod,
    selectedMember,
    appliedVoucher,
    cartItemsPayload,
    manualOrderSubtotal,
    discountAmount,
    manualOrderTotal,
    quickRegOpen,
    quickRegForm,
    quickRegSuccess,
  ]);

  // Fetch member active vouchers when member changes
  const fetchMemberActiveVouchers = useCallback(async (userId: string) => {
    try {
      const res = await authFetch(`/api/loyalty/members/${encodeURIComponent(userId)}/active-vouchers`);
      const data = await res.json();
      if (res.ok && Array.isArray(data.data)) {
        setMemberActiveVouchers(data.data);
      } else {
        setMemberActiveVouchers([]);
      }
    } catch {
      setMemberActiveVouchers([]);
    }
  }, []);

  const bindMember = useCallback(
    (member: MemberSummary) => {
      setCustomerMode('member');
      setSelectedMember(member);
      setManualCustomerName(member.nama);
      setManualCustomerPhone(member.phone || '');
      setMemberQuery('');
      setMemberResults([]);
      setPendingListVoucher(null);
      setVoucherLast4Input('');
      fetchMemberActiveVouchers(member.user_id);
      if (appliedVoucher && appliedVoucher.owner.user_id !== member.user_id) {
        setAppliedVoucher(null);
        setVoucherError('Voucher sebelumnya dilepas karena pemilik berbeda dengan member yang dipilih.');
      }
    },
    [appliedVoucher, fetchMemberActiveVouchers]
  );

  // Debounced member search
  useEffect(() => {
    if (customerMode !== 'member') return;
    const q = memberQuery.trim();
    if (q.length < 1 || isVoucherPrefix(q)) {
      setMemberResults([]);
      setMemberSearchError('');
      return;
    }
    let active = true;
    const timer = window.setTimeout(async () => {
      setMemberSearching(true);
      setMemberSearchError('');
      try {
        const res = await authFetch(`/api/loyalty/members?search=${encodeURIComponent(q)}&limit=8`);
        const json = await res.json();
        if (!active) return;
        if (res.ok) {
          setMemberResults(json?.data?.members || []);
        } else {
          setMemberResults([]);
          setMemberSearchError(json?.message || 'Gagal mencari data member.');
        }
      } catch {
        if (active) {
          setMemberResults([]);
          setMemberSearchError('Gagal terhubung ke server saat mencari member.');
        }
      } finally {
        if (active) setMemberSearching(false);
      }
    }, 200);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [memberQuery, customerMode]);

  const validateVoucherCode = useCallback(
    async (rawCode: string, overrideUserId?: string) => {
      const cleanCode = String(rawCode || '').trim().toUpperCase();
      if (!cleanCode) return;
      setVoucherLoading(true);
      setVoucherError('');
      try {
        const res = await authFetch('/api/loyalty/vouchers/validate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            code: cleanCode,
            user_id: overrideUserId ?? selectedMember?.user_id,
            items: cartItemsPayload,
            subtotal: manualOrderSubtotal,
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.valid) {
          setAppliedVoucher(null);
          setVoucherError(data.message || 'Voucher tidak dapat digunakan.');
          return;
        }
        const resolved: AppliedVoucher = data.data || data;
        setAppliedVoucher(resolved);
        setVoucherCodeInput(resolved.code);
        setPendingListVoucher(null);
        setVoucherLast4Input('');

        // Auto-bind pemilik voucher jika kasir belum memilih member
        if (!selectedMember && resolved.owner?.user_id) {
          const searchParam = resolved.owner.member_code || resolved.owner.phone || resolved.owner.nama;
          const mRes = await authFetch(`/api/loyalty/members?search=${encodeURIComponent(searchParam)}&limit=5`);
          const mJson = await mRes.json().catch(() => null);
          const matched = (mJson?.data?.members || []).find(
            (m: MemberSummary) => String(m.user_id) === String(resolved.owner.user_id)
          );
          if (matched) {
            setCustomerMode('member');
            setSelectedMember(matched);
            setManualCustomerName(matched.nama);
            setManualCustomerPhone(matched.phone || '');
            fetchMemberActiveVouchers(matched.user_id);
          } else {
            setCustomerMode('member');
            setSelectedMember({
              member_id: resolved.owner.member_id || '',
              member_code: resolved.owner.member_code || 'MEMBER',
              member_type: 'GENERAL',
              user_id: resolved.owner.user_id,
              nama: resolved.owner.nama,
              email: null,
              phone: resolved.owner.phone,
              nim: null,
              rfid_tag_id: null,
              current_points: 0,
              tier_name: 'Classmate',
              multiplier: 1,
              active_vouchers_count: 1,
            });
            setManualCustomerName(resolved.owner.nama);
            setManualCustomerPhone(resolved.owner.phone || '');
          }
        }
      } catch {
        setVoucherError('Gagal menghubungi server untuk validasi voucher.');
      } finally {
        setVoucherLoading(false);
      }
    },
    [selectedMember, cartItemsPayload, manualOrderSubtotal, fetchMemberActiveVouchers]
  );

  // Re-validate applied voucher when cart subtotal/items change
  useEffect(() => {
    const code = appliedVoucherCodeRef.current;
    if (!code || orderMode !== 'regular') return;
    const timer = window.setTimeout(() => {
      validateVoucherCode(code, selectedMember?.user_id);
    }, 250);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [manualOrderSubtotal, selectedItems]);

  // Unified HID Scanner / Auto-detect Handler (Enter key or Camera scan)
  const handleAutoDetectScan = useCallback(
    async (rawScanned: string) => {
      const code = String(rawScanned || '').trim();
      if (!code) return;

      if (isVoucherPrefix(code)) {
        setVoucherCodeInput(code.toUpperCase());
        await validateVoucherCode(code);
        return;
      }

      setMemberSearching(true);
      setErrorMessage('');
      try {
        const res = await authFetch(`/api/loyalty/members?search=${encodeURIComponent(code)}&limit=5`);
        const json = await res.json();
        const members: MemberSummary[] = json?.data?.members || [];
        const upper = code.toUpperCase();
        const exact =
          members.find(
            (m) =>
              String(m.member_code || '').toUpperCase() === upper ||
              String(m.user_id || '').toUpperCase() === upper ||
              String(m.rfid_tag_id || '').toUpperCase() === upper ||
              String(m.phone || '') === code ||
              String(m.nim || '').toUpperCase() === upper ||
              String(m.email || '').toUpperCase() === upper
          ) || (members.length === 1 ? members[0] : null);

        if (exact) {
          bindMember(exact);
        } else if (members.length > 0) {
          setCustomerMode('member');
          setMemberQuery(code);
          setMemberResults(members);
        } else {
          setErrorMessage(`Identitas member atau voucher "${code}" tidak ditemukan.`);
        }
      } catch {
        setErrorMessage('Gagal memindai identitas member.');
      } finally {
        setMemberSearching(false);
      }
    },
    [bindMember, validateVoucherCode]
  );

  const handleQuickRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setQuickRegError('');
    setQuickRegLoading(true);
    try {
      const res = await authFetch('/api/loyalty/members/quick-register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(quickRegForm),
      });
      const data = await res.json();
      if (!res.ok) {
        setQuickRegError(data.message || 'Gagal mendaftarkan member cepat.');
        return;
      }
      if (data.member) {
        bindMember(data.member);
      }
      setQuickRegSuccess({
        nama: data.member?.nama || quickRegForm.nama,
        email: data.member?.email || quickRegForm.email,
        phone: data.member?.phone || quickRegForm.phone,
        member_code: data.member?.member_code || '-',
        temporaryPassword: data.temporaryPassword || '',
        createdAt: Date.now(),
      });
      setCopiedTempPassword(false);
      setQuickRegOpen(false);
      setQuickRegForm({ nama: '', email: '', phone: '', member_type: 'STUDENT', nim: '' });
      setSuccessMessage(data.message || 'Member baru berhasil terdaftar!');
      setTimeout(() => setSuccessMessage(''), 5000);
    } catch {
      setQuickRegError('Gagal terhubung ke server.');
    } finally {
      setQuickRegLoading(false);
    }
  };

  const confirmListVoucherLast4 = async () => {
    if (!pendingListVoucher) return;
    const expected = pendingListVoucher.code.slice(-4).toUpperCase();
    if (voucherLast4Input.trim().toUpperCase() !== expected) {
      setVoucherError(`4 karakter terakhir tidak cocok. Minta pelanggan membacakan 4 digit akhir kode voucher.`);
      return;
    }
    await validateVoucherCode(pendingListVoucher.code, selectedMember?.user_id);
  };

  const resolvedCustomerName = selectedMember ? selectedMember.nama : manualCustomerName;

  const submitManualOrder = async () => {
    if (!resolvedCustomerName || selectedItems.length === 0) return;
    setManualSubmitting(true);
    setErrorMessage('');
    try {
      const isPreorder = orderMode === 'preorder';
      const endpoint = isPreorder ? `/api/preorders/${selectedCampaignId}/orders` : '/api/orders/manual';
      const payload = isPreorder
        ? {
            user_id: selectedMember?.user_id || undefined,
            customer_name: resolvedCustomerName,
            customer_phone: selectedMember?.phone || manualCustomerPhone,
            items: selectedItems,
            payment_timing: paymentTiming,
            payment_method: paymentMethod,
          }
        : {
            user_id: selectedMember?.user_id || undefined,
            customer_name: resolvedCustomerName,
            voucher_code: appliedVoucher?.code || undefined,
            items: cartItemsPayload,
            payment_method: paymentMethod,
            payment_status: paymentStatus,
            amount_received: paymentMethod === 'Tunai' && paymentStatus === 'lunas' ? cashReceived : undefined,
            source: selectedOutlet,
          };

      const res = await authFetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-name': user?.name || 'Kasir',
        },
        body: JSON.stringify(payload),
      });

      const data = await res.json();

      if (res.ok) {
        const earned = Number(data.points_earned || 0);
        const pointsToast =
          earned > 0 && resolvedCustomerName
            ? ` · +${earned} poin ditambahkan ke akun ${resolvedCustomerName}!`
            : '';

        setManualCustomerName('');
        setManualCustomerPhone('');
        setSelectedMember(null);
        setMemberActiveVouchers([]);
        setAppliedVoucher(null);
        setVoucherCodeInput('');
        setVoucherError('');
        setSelectedItems([]);
        setPaymentMethod('Tunai');
        setPaymentStatus('belum_bayar');
        setCashReceived(0);
        setPaymentTiming('before_pickup');
        setSuccessMessage(`Pesanan berhasil dibuat! Invoice: ${data.invoice_number}${pointsToast}`);
        setTimeout(() => setSuccessMessage(''), 6000);
      } else {
        setErrorMessage(data.message || 'Gagal membuat pesanan');
      }
    } catch (err) {
      console.error('Manual order failed:', err);
      setErrorMessage('Gagal terhubung ke server');
    } finally {
      setManualSubmitting(false);
    }
  };

  const handleOutletChange = (outlet: 'ngolab' | 'coworking') => {
    setSelectedOutlet(outlet);
    setSelectedItems([]);
    setAppliedVoucher(null);
    setVoucherError('');
    setSearchMenu('');
    setSelectedCategory('Semua');
    setRetailOnly(false);
  };

  const handleModeChange = (mode: 'regular' | 'preorder') => {
    setOrderMode(mode);
    setSelectedItems([]);
    setAppliedVoucher(null);
    setVoucherError('');
    setSearchMenu('');
    setSelectedCategory('Semua');
  };

  const switchCustomerMode = (mode: 'guest' | 'member') => {
    setCustomerMode(mode);
    if (mode === 'guest') {
      setSelectedMember(null);
      setMemberActiveVouchers([]);
      setMemberResults([]);
      setMemberQuery('');
      setAppliedVoucher(null);
      setVoucherCodeInput('');
      setVoucherError('');
      setManualCustomerName('');
    }
  };

  return (
    <div className="h-full min-h-0 flex flex-col bg-slate-50/50 dark:bg-[#020617] -m-8 animate-in fade-in duration-300">
      <div className="min-h-16 shrink-0 bg-white dark:bg-slate-900/80 border-b border-slate-200 dark:border-slate-800 px-5 py-3 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-primary text-primary-foreground flex items-center justify-center shrink-0">
            <ReceiptText size={18} />
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white leading-tight">Point of Sale</h2>
            <div className="mt-1 flex items-center gap-1">
              <button
                type="button"
                onClick={() => handleModeChange('regular')}
                className={cn(
                  'px-2.5 py-1 rounded text-[10px] font-bold',
                  orderMode === 'regular'
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                )}
              >
                Menu Tetap
              </button>
              <button
                type="button"
                onClick={() => handleModeChange('preorder')}
                className={cn(
                  'px-2.5 py-1 rounded text-[10px] font-bold',
                  orderMode === 'preorder'
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                )}
              >
                Pre-order
              </button>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap justify-end">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => window.open(`/customer-display?outlet=${selectedOutlet}`, 'ngolab-customer-display')}
              className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 flex items-center gap-1.5 transition-colors"
              title="Buka Layar Pelanggan di tab/monitor terpisah"
            >
              <Monitor size={14} className="text-orange-500" />
              <span>Layar Pelanggan</span>
            </button>
            <button
              type="button"
              onClick={() => window.open(`/queue-board?outlet=${selectedOutlet}`, 'ngolab-queue-board')}
              className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 flex items-center gap-1.5 transition-colors"
              title="Buka Papan Antrean TV di tab/monitor terpisah"
            >
              <Tv size={14} className="text-emerald-500" />
              <span>Layar Antrean</span>
            </button>
          </div>

          <div className="flex items-center bg-slate-100 dark:bg-slate-800 rounded-lg p-1 shrink-0">
            <button
              onClick={() => handleOutletChange('ngolab')}
              className={cn(
                'h-9 px-4 rounded-md text-xs font-semibold flex items-center gap-2 transition-colors',
                selectedOutlet === 'ngolab'
                  ? 'bg-white dark:bg-slate-700 text-primary shadow-sm'
                  : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-300'
              )}
            >
              <Package size={15} /> Ngolab
            </button>
            <button
              onClick={() => handleOutletChange('coworking')}
              className={cn(
                'h-9 px-4 rounded-md text-xs font-semibold flex items-center gap-2 transition-colors',
                selectedOutlet === 'coworking'
                  ? 'bg-white dark:bg-slate-700 text-primary shadow-sm'
                  : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-300'
              )}
            >
              <Coffee size={15} /> Coworking
            </button>
          </div>
        </div>
      </div>

      <div className="flex-1 min-h-0 grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_380px]">
        <section className="min-h-0 flex flex-col border-r border-slate-200 dark:border-slate-800">
          <div className="bg-white dark:bg-slate-900/50 px-5 py-4 border-b border-slate-200 dark:border-slate-800 space-y-3">
            {orderMode === 'preorder' && (
              <div className="flex items-center gap-3">
                <label className="text-xs font-semibold text-slate-600 shrink-0">Program PO</label>
                <select
                  value={selectedCampaignId}
                  onChange={(event) => chooseCampaign(event.target.value)}
                  className="flex-1 h-10 border border-slate-200 rounded-lg px-3 text-sm bg-white focus:outline-none focus:border-primary"
                >
                  {preorderCampaigns.length === 0 && <option value="">Belum ada PO yang sedang dibuka</option>}
                  {preorderCampaigns.map((campaign) => (
                    <option key={campaign.id} value={campaign.id}>
                      {campaign.name} — penyajian {new Date(campaign.service_at).toLocaleString('id-ID')}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={17} />
              <input
                type="search"
                placeholder="Cari produk atau kategori..."
                value={searchMenu}
                onChange={(event) => setSearchMenu(event.target.value)}
                className="w-full h-11 bg-slate-50 border border-slate-200 rounded-lg pl-10 pr-4 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10"
              />
            </div>

            <div className="flex items-center gap-2 overflow-x-auto pb-1 custom-scrollbar">
              {selectedOutlet === 'coworking' && (
                <button
                  type="button"
                  onClick={() => {
                    setRetailOnly((value) => !value);
                    setSelectedCategory('Semua');
                  }}
                  className={cn(
                    'h-8 px-3.5 rounded-md whitespace-nowrap text-xs font-bold border',
                    retailOnly ? 'bg-amber-500 border-amber-500 text-white' : 'bg-amber-50 border-amber-200 text-amber-700'
                  )}
                >
                  Pesanan Retail
                </button>
              )}
              {categories.map((category) => (
                <button
                  key={category}
                  onClick={() => setSelectedCategory(category)}
                  className={cn(
                    'h-8 px-3.5 rounded-md whitespace-nowrap text-xs font-medium border transition-colors',
                    selectedCategory === category
                      ? 'bg-primary border-primary text-primary-foreground'
                      : 'bg-white border-slate-200 text-slate-600 hover:border-primary/50 hover:text-primary'
                  )}
                >
                  {category}
                </button>
              ))}
            </div>
          </div>

          <div className="px-5 pt-3 xl:hidden">
            <a
              href="#manual-order-checkout"
              className="flex items-center justify-between gap-3 rounded-lg bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground"
            >
              <span>Lihat pesanan &amp; pembayaran</span>
              <span>Rp {manualOrderTotal.toLocaleString()}</span>
            </a>
          </div>
          <div className="flex-1 max-h-[40vh] xl:max-h-none overflow-y-auto p-5 custom-scrollbar">
            <div className="flex items-center justify-between mb-4">
              <p className="text-sm font-semibold text-slate-700">Produk</p>
              <p className="text-xs text-slate-500">{filteredMenu.length} produk tersedia</p>
            </div>

            {filteredMenu.length === 0 ? (
              <div className="h-52 rounded-xl border border-dashed border-slate-200 bg-white flex flex-col items-center justify-center text-center">
                <Search size={28} className="text-slate-300 mb-3" />
                <p className="text-sm font-medium text-slate-600">Produk tidak ditemukan</p>
                <p className="text-xs text-slate-400 mt-1">Coba kata kunci atau kategori lain.</p>
              </div>
            ) : (
              <div className="grid grid-cols-2 md:grid-cols-3 2xl:grid-cols-4 gap-3">
                {filteredMenu.map((item) => {
                  const cartItem = selectedItems.find((selected) => selected.id.toString() === item.id.toString());
                  return (
                    <button
                      type="button"
                      key={item.id}
                      onClick={() => addToManualOrder(item.id)}
                      className="group text-left bg-white border border-slate-200 rounded-xl overflow-hidden hover:border-primary hover:shadow-md transition-all focus:outline-none focus:ring-2 focus:ring-primary/20"
                    >
                      <div className="relative aspect-[4/3] bg-slate-100 overflow-hidden">
                        <div className="absolute inset-0 flex items-center justify-center text-slate-300">
                          <Coffee size={30} />
                        </div>
                        {item.image && (
                          <img
                            src={item.image}
                            alt=""
                            className="relative w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                            referrerPolicy="no-referrer"
                            onError={(event) => {
                              event.currentTarget.style.display = 'none';
                            }}
                          />
                        )}
                        {cartItem && (
                          <span className="absolute top-2 right-2 min-w-7 h-7 px-2 rounded-full bg-primary text-primary-foreground text-xs font-bold flex items-center justify-center shadow-sm">
                            {cartItem.quantity}
                          </span>
                        )}
                      </div>
                      <div className="p-3">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-[10px] uppercase tracking-wide text-slate-400 truncate">{item.category || 'Menu'}</p>
                          {item.preorder && (
                            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-50 text-amber-700">
                              PO · sisa {item.stock}
                            </span>
                          )}
                        </div>
                        <h3 className="text-sm font-semibold text-slate-800 line-clamp-2 min-h-10 mt-1">{item.name}</h3>
                        <div className="flex items-center justify-between mt-2 gap-2">
                          <span className="text-sm font-bold text-primary">Rp {(item.price || 0).toLocaleString()}</span>
                          <span className="w-7 h-7 rounded-md bg-primary/10 text-primary flex items-center justify-center group-hover:bg-primary group-hover:text-primary-foreground transition-colors">
                            <Plus size={15} />
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        <aside id="manual-order-checkout" className="min-h-0 bg-white flex flex-col xl:overflow-y-auto">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShoppingBag size={18} className="text-primary" />
              <h3 className="text-sm font-semibold text-slate-900">Pesanan Saat Ini</h3>
            </div>
            {selectedItems.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setSelectedItems([]);
                  setAppliedVoucher(null);
                  setVoucherError('');
                }}
                className="text-xs font-medium text-rose-600 hover:bg-rose-50 px-2.5 py-1.5 rounded-md flex items-center gap-1.5"
              >
                <Trash2 size={13} /> Kosongkan
              </button>
            )}
          </div>

          {/* Toggle Tamu vs Member PointLab */}
          <div className="p-4 border-b border-slate-200 space-y-3">
            <div className="grid grid-cols-2 gap-1 bg-slate-100 p-1 rounded-lg">
              <button
                type="button"
                onClick={() => switchCustomerMode('guest')}
                className={cn(
                  'py-1.5 px-2 rounded-md text-xs font-semibold transition-all',
                  customerMode === 'guest' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'
                )}
              >
                Tamu (Non-Member)
              </button>
              <button
                type="button"
                onClick={() => switchCustomerMode('member')}
                className={cn(
                  'py-1.5 px-2 rounded-md text-xs font-semibold flex items-center justify-center gap-1 transition-all',
                  customerMode === 'member' ? 'bg-white text-orange-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'
                )}
              >
                <Crown size={13} /> Member PointLab
              </button>
            </div>

            {customerMode === 'guest' ? (
              <>
                <label className="block">
                  <span className="text-xs font-medium text-slate-600 mb-1.5 block">Pelanggan</span>
                  <div className="relative">
                    <User className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                    <input
                      type="text"
                      placeholder="Nama panggilan pelanggan"
                      value={manualCustomerName}
                      onChange={(event) => setManualCustomerName(event.target.value)}
                      className="w-full h-10 bg-white border border-slate-200 rounded-lg pl-9 pr-3 text-sm focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10"
                    />
                  </div>
                </label>
                {orderMode === 'preorder' && (
                  <label className="block">
                    <span className="text-xs font-medium text-slate-600 mb-1.5 block">Nomor WhatsApp pelanggan</span>
                    <input
                      type="tel"
                      placeholder="08xxxxxxxxxx"
                      value={manualCustomerPhone}
                      onChange={(event) => setManualCustomerPhone(event.target.value)}
                      className="w-full h-10 bg-white border border-slate-200 rounded-lg px-3 text-sm focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10"
                    />
                  </label>
                )}
              </>
            ) : (
              <div className="space-y-2.5">
                {!selectedMember ? (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-slate-600">Cari / Scan Member atau Voucher</span>
                      <button
                        type="button"
                        onClick={() => {
                          setQuickRegError('');
                          setQuickRegOpen(true);
                        }}
                        className="text-[11px] font-bold text-orange-600 hover:text-orange-700 flex items-center gap-1"
                      >
                        <UserPlus size={13} /> Daftar Cepat
                      </button>
                    </div>
                    <div className="flex gap-1.5">
                      <div className="relative flex-1">
                        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" size={15} />
                        <input
                          type="text"
                          placeholder="HP / PL-xxx / NIM / Email / Scan..."
                          value={memberQuery}
                          onChange={(e) => setMemberQuery(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleAutoDetectScan(memberQuery);
                            }
                          }}
                          className="w-full h-10 bg-white border border-slate-200 rounded-lg pl-8 pr-2.5 text-xs focus:outline-none focus:border-primary"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setScannerTarget('auto');
                          setScannerOpen(true);
                        }}
                        title="Scan QR/Barcode dengan Kamera"
                        className="h-10 px-2.5 rounded-lg border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 flex items-center gap-1 text-xs font-semibold shrink-0"
                      >
                        <Camera size={15} /> Scan
                      </button>
                    </div>

                    {memberSearching && (
                      <p className="text-[11px] text-slate-400 flex items-center gap-1.5">
                        <RefreshCw size={12} className="animate-spin" /> Mencari member...
                      </p>
                    )}

                    {memberSearchError && (
                      <p className="text-[11px] text-rose-600 font-medium flex items-center gap-1">
                        <AlertCircle size={12} className="shrink-0" /> {memberSearchError}
                      </p>
                    )}

                    {memberQuery.trim().length >= 1 &&
                      !isVoucherPrefix(memberQuery) &&
                      !memberSearching &&
                      !memberSearchError &&
                      memberResults.length === 0 && (
                        <p className="text-[11px] text-slate-500">
                          Member dengan kata kunci &ldquo;{memberQuery.trim()}&rdquo; tidak ditemukan.
                        </p>
                      )}

                    {memberResults.length > 0 && (
                      <div className="max-h-44 overflow-y-auto rounded-lg border border-slate-200 divide-y divide-slate-100 bg-white shadow-sm">
                        {memberResults.map((m) => (
                          <button
                            type="button"
                            key={m.user_id}
                            onClick={() => bindMember(m)}
                            className="w-full text-left px-3 py-2 hover:bg-orange-50/70 transition-colors flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-slate-800 truncate">{m.nama}</p>
                              <p className="text-[10px] text-slate-500 font-mono truncate">
                                {m.member_code} · {maskPhone(m.phone)}
                              </p>
                            </div>
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 shrink-0">
                              {m.current_points.toLocaleString('id-ID')} pts
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </>
                ) : (
                  /* Kartu Konfirmasi Member */
                  <div className="rounded-xl border border-orange-200 bg-gradient-to-br from-orange-50/80 to-amber-50/50 p-3 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-bold text-slate-900 truncate">{selectedMember.nama}</span>
                          <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-white text-slate-700 border border-orange-200">
                            {selectedMember.member_code}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-600 mt-0.5">
                          HP: {maskPhone(selectedMember.phone)} {selectedMember.nim ? `· NIM: ${selectedMember.nim}` : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedMember(null);
                          setMemberActiveVouchers([]);
                          setManualCustomerName('');
                          setAppliedVoucher(null);
                          setPendingListVoucher(null);
                        }}
                        className="text-[11px] font-semibold text-rose-600 hover:underline shrink-0"
                      >
                        Ganti
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500 text-white">
                        <Crown size={11} /> {selectedMember.tier_name} ({selectedMember.multiplier}x)
                      </span>
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-white text-slate-800 border border-slate-200">
                        <Coins size={11} className="text-amber-500" /> {selectedMember.current_points.toLocaleString('id-ID')} pts
                      </span>
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-white text-orange-700 border border-orange-200">
                        <Ticket size={11} /> {selectedMember.active_vouchers_count} Voucher
                      </span>
                    </div>

                    {selectedMember.email_verified === false && (
                      <p className="text-[10px] text-amber-800 bg-amber-100/80 rounded-md px-2 py-1 flex items-center gap-1">
                        <AlertCircle size={12} className="shrink-0" />
                        Email belum terverifikasi (poin transaksi tetap masuk, redeem voucher terkunci).
                      </p>
                    )}
                  </div>
                )}

                {/* Voucher Member Section (Regular Mode) */}
                {orderMode === 'regular' && (
                  <div className="pt-2 border-t border-slate-100 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-700 flex items-center gap-1">
                        <Ticket size={13} className="text-orange-500" /> Voucher Member
                      </span>
                      {appliedVoucher && (
                        <button
                          type="button"
                          onClick={() => {
                            setAppliedVoucher(null);
                            setVoucherCodeInput('');
                            setVoucherError('');
                          }}
                          className="text-[11px] font-semibold text-rose-600 hover:underline"
                        >
                          Hapus Voucher
                        </button>
                      )}
                    </div>

                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        placeholder="Kode VCH- / NGLB- / CODE-"
                        value={voucherCodeInput}
                        onChange={(e) => setVoucherCodeInput(e.target.value.toUpperCase())}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            validateVoucherCode(voucherCodeInput);
                          }
                        }}
                        className="flex-1 h-9 bg-white border border-slate-200 rounded-lg px-2.5 text-xs font-mono uppercase focus:outline-none focus:border-primary"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setScannerTarget('voucher');
                          setScannerOpen(true);
                        }}
                        title="Scan QR/Barcode Voucher"
                        className="h-9 px-2.5 rounded-lg border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 flex items-center"
                      >
                        <Camera size={14} />
                      </button>
                      <button
                        type="button"
                        disabled={voucherLoading || !voucherCodeInput.trim()}
                        onClick={() => validateVoucherCode(voucherCodeInput)}
                        className="h-9 px-3 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-40"
                      >
                        {voucherLoading ? '...' : 'Pakai'}
                      </button>
                    </div>

                    {/* Daftar voucher aktif member (dengan konfirmasi 4 digit akhir kode) */}
                    {selectedMember && memberActiveVouchers.length > 0 && !appliedVoucher && (
                      <div className="space-y-1.5">
                        <p className="text-[10px] font-semibold text-slate-500">Voucher aktif milik {selectedMember.nama}:</p>
                        <div className="max-h-28 overflow-y-auto space-y-1">
                          {memberActiveVouchers.map((v) => (
                            <button
                              type="button"
                              key={v.voucher_id}
                              onClick={() => {
                                setPendingListVoucher(v);
                                setVoucherLast4Input('');
                                setVoucherError('');
                              }}
                              className={cn(
                                'w-full text-left px-2.5 py-1.5 rounded-lg border text-[11px] flex items-center justify-between gap-2 transition-colors',
                                pendingListVoucher?.voucher_id === v.voucher_id
                                  ? 'border-orange-500 bg-orange-50'
                                  : 'border-slate-200 hover:bg-slate-50'
                              )}
                            >
                              <span className="font-semibold text-slate-800 truncate">{v.title}</span>
                              <span className="font-mono text-[10px] text-slate-500 shrink-0">
                                {v.code.slice(0, -4)}••••
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {pendingListVoucher && !appliedVoucher && (
                      <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 space-y-1.5">
                        <p className="text-[11px] font-semibold text-amber-900 flex items-center gap-1">
                          <ShieldCheck size={13} /> Konfirmasi 4 digit akhir kode ({pendingListVoucher.title})
                        </p>
                        <div className="flex gap-1.5">
                          <input
                            type="text"
                            maxLength={4}
                            placeholder="4 digit akhir"
                            value={voucherLast4Input}
                            onChange={(e) => setVoucherLast4Input(e.target.value.toUpperCase())}
                            className="flex-1 h-8 rounded-md border border-amber-300 bg-white px-2 text-xs font-mono uppercase"
                          />
                          <button
                            type="button"
                            onClick={confirmListVoucherLast4}
                            className="h-8 px-2.5 rounded-md bg-amber-600 text-white text-[11px] font-bold"
                          >
                            Verifikasi
                          </button>
                        </div>
                      </div>
                    )}

                    {voucherError && (
                      <p className="text-[11px] text-rose-600 font-medium flex items-center gap-1">
                        <AlertCircle size={12} className="shrink-0" /> {voucherError}
                      </p>
                    )}

                    {appliedVoucher && (
                      <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold flex items-center gap-1">
                            <Gift size={13} /> {appliedVoucher.title}
                          </span>
                          <span className="text-[10px] font-mono font-bold">{appliedVoucher.code}</span>
                        </div>
                        {appliedVoucher.is_free_item ? (
                          <span className="inline-block text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-600 text-white">
                            FREE ITEM: {appliedVoucher.free_item_name || appliedVoucher.title}
                          </span>
                        ) : (
                          <p className="text-[11px]">
                            Potongan diskon: <strong>-Rp {discountAmount.toLocaleString('id-ID')}</strong>
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex-1 min-h-0 max-h-48 overflow-y-auto custom-scrollbar">
            {selectedItems.length === 0 ? (
              <div className="h-full min-h-52 flex flex-col items-center justify-center text-center px-8">
                <div className="w-14 h-14 rounded-full bg-slate-100 flex items-center justify-center mb-3">
                  <ShoppingBag size={25} className="text-slate-300" />
                </div>
                <p className="text-sm font-medium text-slate-600">Keranjang masih kosong</p>
                <p className="text-xs text-slate-400 mt-1">Klik produk untuk menambahkannya.</p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {selectedItems.map((cartItem) => {
                  const menu = menuItems.find((item) => item.id.toString() === cartItem.id.toString());
                  if (!menu) return null;
                  return (
                    <motion.div
                      layout
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      key={cartItem.id}
                      className="px-5 py-3.5 flex items-center gap-3"
                    >
                      <div className="min-w-0 flex-1">
                        <h4 className="text-sm font-medium text-slate-800 truncate">{menu.name}</h4>
                        <p className="text-xs text-slate-500 mt-0.5">
                          Rp {(menu.price || 0).toLocaleString()} × {cartItem.quantity}
                        </p>
                      </div>
                      <div className="h-8 flex items-center border border-slate-200 rounded-md overflow-hidden shrink-0">
                        <button
                          type="button"
                          onClick={() => removeFromManualOrder(menu.id)}
                          className="w-8 h-full flex items-center justify-center text-slate-500 hover:bg-slate-100 hover:text-rose-600"
                          aria-label={`Kurangi ${menu.name}`}
                        >
                          <Minus size={13} />
                        </button>
                        <span className="w-8 text-center text-xs font-semibold text-slate-800">{cartItem.quantity}</span>
                        <button
                          type="button"
                          onClick={() => addToManualOrder(menu.id)}
                          className="w-8 h-full flex items-center justify-center text-slate-500 hover:bg-slate-100 hover:text-primary"
                          aria-label={`Tambah ${menu.name}`}
                        >
                          <Plus size={13} />
                        </button>
                      </div>
                      <p className="w-24 text-right text-sm font-semibold text-slate-800 shrink-0">
                        Rp {((menu.price || 0) * cartItem.quantity).toLocaleString()}
                      </p>
                    </motion.div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="border-t border-slate-200 p-4 space-y-3 bg-white">
            <h3 className="text-sm font-semibold text-slate-900">Konfirmasi pembayaran</h3>
            <div className="grid grid-cols-2 gap-2">
              {[
                { value: 'Tunai', label: 'Tunai', icon: Banknote },
                { value: 'QRIS', label: 'QRIS', icon: CreditCard },
                { value: 'Transfer', label: 'Transfer', icon: CreditCard },
                { value: 'Debit', label: 'Debit', icon: CreditCard },
              ].map((method) => (
                <button
                  type="button"
                  key={method.value}
                  onClick={() => setPaymentMethod(method.value)}
                  className={cn(
                    'h-10 border rounded-lg text-xs font-medium flex items-center justify-center gap-2 transition-colors',
                    paymentMethod === method.value
                      ? 'bg-primary/10 border-primary text-primary'
                      : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                  )}
                >
                  <method.icon size={15} /> {method.label}
                </button>
              ))}
            </div>

            {orderMode === 'preorder' ? (
              <div className="space-y-2">
                <p className="text-xs font-medium text-slate-500">Waktu pembayaran PO</p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setPaymentTiming('before_pickup')}
                    className={cn(
                      'p-2.5 rounded-lg border text-xs font-semibold',
                      paymentTiming === 'before_pickup' ? 'border-primary bg-primary/10 text-primary' : 'border-slate-200 text-slate-600'
                    )}
                  >
                    Bayar sebelum pengambilan
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaymentTiming('on_pickup')}
                    className={cn(
                      'p-2.5 rounded-lg border text-xs font-semibold',
                      paymentTiming === 'on_pickup' ? 'border-primary bg-primary/10 text-primary' : 'border-slate-200 text-slate-600'
                    )}
                  >
                    Bayar saat/setelah pengambilan
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-medium text-slate-500">Status pembayaran</span>
                <div className="flex bg-slate-100 rounded-md p-1">
                  <button
                    type="button"
                    onClick={() => setPaymentStatus('belum_bayar')}
                    className={cn(
                      'px-3 py-1.5 rounded text-xs font-medium',
                      paymentStatus === 'belum_bayar' ? 'bg-white text-amber-700 shadow-sm' : 'text-slate-500'
                    )}
                  >
                    Belum Bayar
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaymentStatus('lunas')}
                    className={cn(
                      'px-3 py-1.5 rounded text-xs font-medium',
                      paymentStatus === 'lunas' ? 'bg-white text-emerald-700 shadow-sm' : 'text-slate-500'
                    )}
                  >
                    Lunas
                  </button>
                </div>
              </div>
            )}

            {orderMode === 'regular' && paymentMethod === 'Tunai' && paymentStatus === 'lunas' && (
              <div className="grid grid-cols-2 gap-3">
                <label className="text-xs font-medium text-slate-500">
                  Uang diterima
                  <input
                    type="number"
                    min={manualOrderTotal}
                    value={cashReceived || ''}
                    onChange={(event) => setCashReceived(Number(event.target.value))}
                    className="mt-1 w-full h-10 border border-slate-200 rounded-lg px-3 text-sm"
                    placeholder="Contoh: 100000"
                  />
                </label>
                <div className="rounded-lg bg-emerald-50 px-3 py-2">
                  <p className="text-xs text-emerald-700">Kembalian</p>
                  <p className="text-lg font-bold text-emerald-800">
                    Rp {Math.max(0, cashReceived - manualOrderTotal).toLocaleString('id-ID')}
                  </p>
                </div>
              </div>
            )}

            {/* Rincian Subtotal, Diskon, dan Total pembayaran */}
            <div className="pt-3 border-t border-slate-100 space-y-1.5">
              {(discountAmount > 0 || appliedVoucher?.is_free_item) && (
                <>
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span>Subtotal</span>
                    <span>Rp {manualOrderSubtotal.toLocaleString('id-ID')}</span>
                  </div>
                  <div className="flex items-center justify-between text-xs text-emerald-600 font-semibold">
                    <span>{appliedVoucher?.is_free_item ? `Reward (${appliedVoucher.free_item_name || appliedVoucher.title})` : 'Diskon Voucher'}</span>
                    <span>{appliedVoucher?.is_free_item ? 'FREE' : `-Rp ${discountAmount.toLocaleString('id-ID')}`}</span>
                  </div>
                </>
              )}
              <div className="flex items-end justify-between">
                <div>
                  <p className="text-xs text-slate-500">Total pembayaran</p>
                  <p className="text-2xl font-bold text-slate-900 mt-0.5">Rp {manualOrderTotal.toLocaleString()}</p>
                </div>
                <p className="text-xs text-slate-400">{selectedItems.reduce((total, item) => total + item.quantity, 0)} item</p>
              </div>
            </div>

            {successMessage && (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-700 rounded-lg text-xs font-medium flex items-center gap-2"
              >
                <Check size={15} className="shrink-0" /> <span>{successMessage}</span>
              </motion.div>
            )}

            {errorMessage && (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-lg text-xs font-medium"
              >
                {errorMessage}
              </motion.div>
            )}

            <button
              type="button"
              disabled={
                !resolvedCustomerName ||
                selectedItems.length === 0 ||
                manualSubmitting ||
                (orderMode === 'preorder' && !selectedCampaignId)
              }
              onClick={submitManualOrder}
              className="w-full h-12 bg-primary text-primary-foreground rounded-lg text-sm font-semibold hover:opacity-90 transition-opacity flex items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {manualSubmitting ? <RefreshCw size={18} className="animate-spin" /> : <Check size={18} />}
              {manualSubmitting ? 'Menyimpan pesanan...' : 'Konfirmasi Pesanan'}
            </button>
          </div>
        </aside>
      </div>

      {/* Modal Quick Register Member POS */}
      {quickRegOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setQuickRegOpen(false)}
        >
          <div
            className="bg-white rounded-2xl w-full max-w-md p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">Daftar Member Cepat (Kasir)</h3>
                <p className="text-xs text-slate-500">
                  Poin transaksi langsung aktif. OTP aktivasi dikirim ke email untuk syarat redeem voucher.
                </p>
              </div>
              <button type="button" onClick={() => setQuickRegOpen(false)} className="p-1 text-slate-400 hover:text-slate-700">
                <X size={18} />
              </button>
            </div>

            {quickRegError && (
              <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs">{quickRegError}</div>
            )}

            <form onSubmit={handleQuickRegister} className="space-y-3">
              <div className="grid grid-cols-2 gap-2 bg-slate-100 p-1 rounded-lg">
                {(['STUDENT', 'GENERAL'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setQuickRegForm((f) => ({ ...f, member_type: t }))}
                    className={cn(
                      'py-1.5 rounded-md text-xs font-bold',
                      quickRegForm.member_type === t ? 'bg-white text-orange-600 shadow-sm' : 'text-slate-500'
                    )}
                  >
                    {t === 'STUDENT' ? 'Mahasiswa' : 'Umum'}
                  </button>
                ))}
              </div>

              <label className="block text-xs font-semibold text-slate-700">
                Nama Lengkap *
                <input
                  type="text"
                  required
                  value={quickRegForm.nama}
                  onChange={(e) => setQuickRegForm((f) => ({ ...f, nama: e.target.value }))}
                  placeholder="Contoh: Andi Pratama"
                  className="mt-1 w-full h-10 rounded-lg border border-slate-200 px-3 text-sm font-normal"
                />
              </label>

              <label className="block text-xs font-semibold text-slate-700">
                Email Aktif *
                <input
                  type="email"
                  required
                  value={quickRegForm.email}
                  onChange={(e) => setQuickRegForm((f) => ({ ...f, email: e.target.value }))}
                  placeholder="andi@email.com"
                  className="mt-1 w-full h-10 rounded-lg border border-slate-200 px-3 text-sm font-normal"
                />
              </label>

              <label className="block text-xs font-semibold text-slate-700">
                No. HP / WhatsApp *
                <input
                  type="tel"
                  required
                  value={quickRegForm.phone}
                  onChange={(e) => setQuickRegForm((f) => ({ ...f, phone: e.target.value }))}
                  placeholder="0812xxxxxxxx"
                  className="mt-1 w-full h-10 rounded-lg border border-slate-200 px-3 text-sm font-normal"
                />
              </label>

              <label className="block text-xs font-semibold text-slate-700">
                NIM {quickRegForm.member_type === 'STUDENT' ? '(Opsional / disarankan)' : '(Opsional)'}
                <input
                  type="text"
                  value={quickRegForm.nim}
                  onChange={(e) => setQuickRegForm((f) => ({ ...f, nim: e.target.value }))}
                  placeholder="6701xxxxxx"
                  className="mt-1 w-full h-10 rounded-lg border border-slate-200 px-3 text-sm font-normal"
                />
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setQuickRegOpen(false)}
                  className="h-10 px-4 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={quickRegLoading}
                  className="h-10 px-5 rounded-lg bg-orange-500 text-white text-xs font-bold hover:bg-orange-600 disabled:opacity-40"
                >
                  {quickRegLoading ? 'Mendaftarkan...' : 'Simpan & Pilih Member'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Ringkasan Pendaftaran Cepat (Kasir + Sync Layar Pelanggan) */}
      {quickRegSuccess && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl w-full max-w-md shadow-2xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-950 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <CheckCircle2 size={22} />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 dark:text-white text-base">
                    Member Cepat Terdaftar
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Ditampilkan juga di Layar Pelanggan selama 30 detik.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setQuickRegSuccess(null)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X size={18} />
              </button>
            </div>

            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-4 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">Nama</span>
                <span className="font-bold text-slate-900 dark:text-white">{quickRegSuccess.nama}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Kode Member</span>
                <span className="font-mono font-bold text-slate-900 dark:text-white">
                  {quickRegSuccess.member_code}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Email</span>
                <span className="font-medium text-slate-800 dark:text-slate-200">{quickRegSuccess.email}</span>
              </div>
            </div>

            <div className="rounded-xl bg-orange-50 dark:bg-orange-950/40 border-2 border-orange-300 dark:border-orange-700 p-4 text-center space-y-2">
              <div className="flex items-center justify-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-orange-700 dark:text-orange-300">
                <KeyRound size={14} /> Password Sementara Member
              </div>
              <div className="text-2xl font-mono font-black tracking-[0.2em] text-orange-600 dark:text-orange-300">
                {quickRegSuccess.temporaryPassword || '-'}
              </div>
              <p className="text-[11px] text-orange-800/80 dark:text-orange-200/80 leading-relaxed">
                Email OTP & tautan verifikasi 1-klik telah dikirim. Setelah pelanggan memverifikasi email, akun mendapat <strong>+100 Welcome Points</strong> dan bisa redeem poin.
              </p>
              {quickRegSuccess.temporaryPassword && (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(quickRegSuccess.temporaryPassword);
                      setCopiedTempPassword(true);
                      setTimeout(() => setCopiedTempPassword(false), 2000);
                    } catch {
                      // Clipboard permission unavailable
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-orange-300 dark:border-orange-700 text-xs font-semibold text-orange-700 dark:text-orange-300 hover:bg-orange-100"
                >
                  <Copy size={13} />
                  {copiedTempPassword ? 'Tersalin!' : 'Salin Password Sementara'}
                </button>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setQuickRegSuccess(null)}
                className="h-10 px-4 rounded-lg bg-slate-900 dark:bg-orange-500 text-white text-xs font-bold hover:opacity-90"
              >
                Tutup & Lanjut Transaksi
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Kamera Scanner (QR + CODE128) */}
      <CameraScannerModal
        open={scannerOpen}
        title={scannerTarget === 'voucher' ? 'Scan QR / Barcode Voucher' : 'Scan Kartu Member / Voucher'}
        onClose={() => setScannerOpen(false)}
        onDetected={(decoded) => {
          setScannerOpen(false);
          if (scannerTarget === 'voucher') {
            setVoucherCodeInput(decoded.toUpperCase());
            validateVoucherCode(decoded);
          } else {
            handleAutoDetectScan(decoded);
          }
        }}
      />
    </div>
  );
}
