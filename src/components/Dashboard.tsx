import React, { useEffect, useMemo, useState } from 'react';
import TableArt from './TableArt';
import socket from '../lib/socket';
import { authFetch } from '../lib/authFetch';
import { buildSalesAxisScale, formatRupiah } from '../lib/reporting';
import { useAuth } from '../contexts/AuthContext';
import RollingNumber from './RollingNumber';
import RevealText from './RevealText';
import { 
  TrendingUp, 
  Users, 
  ShoppingBag, 
  Wallet, 
  MoreHorizontal,
  CheckCircle2,
  Clock,
  AlertCircle,
  BarChart3,
  LineChart as LineChartIcon,
  PieChart as PieChartIcon,
  LayoutGrid,
  FileText,
  Download,
  Calendar
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { 
  BarChart, 
  Bar, 
  LineChart,
  Line,
  PieChart,
  Pie,
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  ResponsiveContainer,
  Cell,
  AreaChart,
  Area
} from 'recharts';

type ChartType = 'bar' | 'line' | 'pie';

interface SalesPoint {
  day: string;
  sales: number;
}

const DEFAULT_SALES_DATA: SalesPoint[] = [
  { day: 'Sen', sales: 0 },
  { day: 'Sel', sales: 0 },
  { day: 'Rab', sales: 0 },
  { day: 'Kam', sales: 0 },
  { day: 'Jum', sales: 0 },
  { day: 'Sab', sales: 0 },
  { day: 'Min', sales: 0 },
];

const PIE_COLORS = ['#0053B8', '#1F6FD1', '#6FA3E3', '#B5CFF0', '#FFCB9E', '#FF9D52', '#FF6D00'];
const TODAY_COLOR = '#FF6D00';
const PAST_DAY_COLOR = '#1F6FD1';

function greetingForHour(hour: number) {
  if (hour >= 4 && hour < 11) return 'Selamat pagi,';
  if (hour >= 11 && hour < 15) return 'Selamat siang,';
  if (hour >= 15 && hour < 18) return 'Selamat sore,';
  return 'Selamat malam,';
}

export default function Dashboard() {
  const { user } = useAuth();
  // Dikunci saat halaman dibuka agar animasi judul tidak berulang di setiap pembaruan data.
  const [greeting] = useState(() => greetingForHour(new Date().getHours()));
  const [stats, setStats] = useState({
    totalRevenue: 0,
    pendingOrders: 0,
    distributedCoins: 0
  });
  const [salesData, setSalesData] = useState<SalesPoint[]>(DEFAULT_SALES_DATA);
  const [chartType, setChartType] = useState<ChartType>('bar');
  const [isExporting, setIsExporting] = useState(false);
  const [selectedTx, setSelectedTx] = useState<any | null>(null);
  // Baris tabel diambil dari pesanan nyata; sebelumnya daftar ini hardcode.
  const [transactions, setTransactions] = useState<any[]>([]);

  const exportToPDF = () => {
    setIsExporting(true);
    const doc = new jsPDF();

    // Header
    doc.setFontSize(20);
    doc.setTextColor(194, 75, 0); // Oranye merek
    doc.text('LAPORAN RIWAYAT TRANSAKSI', 14, 22);
    
    doc.setFontSize(10);
    doc.setTextColor(100);
    doc.text(`Dicetak pada: ${new Date().toLocaleString('id-ID')}`, 14, 30);
    doc.text('Sistem Manajemen Kantin Pintar - Dashboard Admin', 14, 35);

    // Summary Section
    doc.setDrawColor(241, 245, 249);
    doc.setFillColor(248, 250, 252);
    doc.roundedRect(14, 45, 182, 30, 3, 3, 'FD');
    
    doc.setFontSize(12);
    doc.setTextColor(30, 41, 59);
    doc.text('RINGKASAN FINANSIAL', 20, 55);
    
    doc.setFontSize(10);
    doc.text(`Total Pemasukan: ${formatRupiah(stats?.totalRevenue ?? 0)}`, 20, 65);
    doc.text(`Koin Terdistribusi: ${(stats?.distributedCoins ?? 0).toLocaleString('id-ID')}`, 100, 65);

    // Table
    autoTable(doc, {
      startY: 85,
      head: [['ID Transaksi', 'Pelanggan', 'Waktu', 'Metode', 'Status', 'Nominal']],
      body: transactions.map(t => [
        t.id, 
        t.user, 
        t.date, 
        t.method, 
        t.status.toUpperCase(), 
        formatRupiah(t.amount)
      ]),
      headStyles: { fillColor: [194, 75, 0], fontSize: 10, halign: 'center' },
      bodyStyles: { fontSize: 9 },
      columnStyles: {
        5: { halign: 'right' }
      },
      margin: { top: 85 },
    });

    // Footer
    const pageCount = (doc as any).internal.getNumberOfPages();
    for (let i = 1; i <= pageCount; i++) {
      doc.setPage(i);
      doc.setFontSize(8);
      doc.setTextColor(150);
      doc.text(`Halaman ${i} dari ${pageCount}`, 190, 285, { align: 'right' });
    }

    doc.save(`Laporan_Transaksi_${new Date().toISOString().split('T')[0]}.pdf`);
    
    setTimeout(() => {
      setIsExporting(false);
    }, 1000);
  };

  useEffect(() => {
    const fetchData = () => {
      authFetch('/api/stats')
        .then(res => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.json();
        })
        .then(data => {
          if (data && typeof data === 'object' && typeof data.totalRevenue !== 'undefined') {
            setStats({
              totalRevenue: Number(data.totalRevenue || 0),
              pendingOrders: Number(data.pendingOrders || 0),
              distributedCoins: Number(data.distributedCoins || 0),
            });
          }
        })
        .catch(err => console.error("Failed to fetch stats:", err));

      authFetch('/api/sales-data')
        .then(res => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.json();
        })
        .then(data => {
          if (Array.isArray(data) && data.length > 0) {
            setSalesData(
              data.map((item: any) => ({
                day: String(item.day || ''),
                sales: Number(item.sales || 0),
              }))
            );
          }
        })
        .catch(err => console.error("Failed to fetch sales data:", err));

      authFetch('/api/orders')
        .then(res => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.json();
        })
        .then((rows: any[]) => {
          if (!Array.isArray(rows)) return;
          setTransactions(rows.slice(0, 8).map(o => ({
            id: o.invoice_number || o.id,
            user: o.customer_name || o.user_id || 'Pelanggan',
            amount: Number(o.total_price || 0),
            status: o.payment_status || 'belum_bayar',
            date: o.created_at ? new Date(o.created_at).toLocaleString('id-ID') : '-',
            method: o.payment_method || '-',
            statusPesanan: o.status || '-',
            outlet: o.outlet || '-',
            items: o.items || []
          })));
        })
        .catch(err => console.error("Failed to fetch orders:", err));
    };

    fetchData();

    socket.on("stats_updated", fetchData);
    socket.on("order_updated", fetchData);
    socket.on("new_order", fetchData);

    return () => {
      socket.off("stats_updated", fetchData);
      socket.off("order_updated", fetchData);
      socket.off("new_order", fetchData);
    };
  }, []);

  const chartData = salesData.length > 0 ? salesData : DEFAULT_SALES_DATA;
  const yAxisScale = useMemo(
    () => buildSalesAxisScale(chartData.map(item => item.sales)),
    [chartData]
  );

  const summaryCards = [
    { label: 'Total pemasukan', value: formatRupiah(stats?.totalRevenue ?? 0), icon: TrendingUp },
    { label: 'Pesanan tertunda', value: (stats?.pendingOrders ?? 0).toString(), icon: ShoppingBag },
    { label: 'Koin terdistribusi', value: (stats?.distributedCoins ?? 0).toLocaleString('id-ID'), icon: Wallet },
  ];

  const renderChart = () => {
    switch (chartType) {
      case 'line':
        return (
          <LineChart data={chartData} margin={{ top: 10, right: 16, left: 4, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#F1F5F9" />
            <XAxis 
              dataKey="day" 
              axisLine={false} 
              tickLine={false} 
              tick={{ fill: '#94A3B8', fontSize: 12, fontWeight: 500 }}
              dy={10}
            />
            <YAxis 
              domain={yAxisScale.domain}
              ticks={yAxisScale.ticks}
              width={yAxisScale.width}
              axisLine={false} 
              tickLine={false} 
              tick={{ fill: '#94A3B8', fontSize: 11, fontWeight: 600 }}
              tickFormatter={(value) => formatRupiah(value)}
            />
            <Tooltip 
              contentStyle={{ 
                borderRadius: '12px', 
                border: '1px solid #F1F5F9', 
                boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)',
                fontSize: '12px',
                fontWeight: 'bold'
              }}
              formatter={(value: any) => [formatRupiah(value), 'Penjualan']}
            />
            <Line 
              type="monotone" 
              dataKey="sales" 
              stroke={TODAY_COLOR} 
              strokeWidth={3} 
              dot={{ fill: TODAY_COLOR, strokeWidth: 2, r: 4, stroke: '#fff' }}
              activeDot={{ r: 6, strokeWidth: 0 }}
            />
          </LineChart>
        );
      case 'pie':
        return (
          <PieChart>
            <Pie
              data={chartData}
              cx="50%"
              cy="50%"
              innerRadius={60}
              outerRadius={100}
              paddingAngle={5}
              dataKey="sales"
              nameKey="day"
            >
              {chartData.map((entry, index) => (
                <Cell key={`cell-${index}`} fill={PIE_COLORS[index % PIE_COLORS.length]} />
              ))}
            </Pie>
            <Tooltip 
              contentStyle={{ 
                borderRadius: '12px', 
                border: '1px solid #F1F5F9', 
                boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)',
                fontSize: '12px',
                fontWeight: 'bold'
              }}
              formatter={(value: any) => [formatRupiah(value), 'Penjualan']}
            />
          </PieChart>
        );
      default:
        return (
          <BarChart data={chartData} margin={{ top: 10, right: 16, left: 4, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#F1F5F9" />
            <XAxis 
              dataKey="day" 
              axisLine={false} 
              tickLine={false} 
              tick={{ fill: '#94A3B8', fontSize: 12, fontWeight: 500 }}
              dy={10}
            />
            <YAxis 
              domain={yAxisScale.domain}
              ticks={yAxisScale.ticks}
              width={yAxisScale.width}
              axisLine={false} 
              tickLine={false} 
              tick={{ fill: '#94A3B8', fontSize: 11, fontWeight: 600 }}
              tickFormatter={(value) => formatRupiah(value)}
            />
            <Tooltip 
              cursor={{ fill: 'rgb(113 113 122 / 0.10)' }}
              contentStyle={{ 
                borderRadius: '12px', 
                border: '1px solid #F1F5F9', 
                boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)',
                fontSize: '12px',
                fontWeight: 'bold'
              }}
              formatter={(value: any) => [formatRupiah(value), 'Penjualan']}
            />
            <Bar dataKey="sales" radius={[12, 12, 12, 12]} maxBarSize={44} animationDuration={900} animationEasing="ease-out">
              {chartData.map((entry, index) => (
                <Cell key={`cell-${index}`} fill={index === chartData.length - 1 ? TODAY_COLOR : PAST_DAY_COLOR} />
              ))}
            </Bar>
          </BarChart>
        );
    }
  };

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Banner sambutan */}
      <div className="relative overflow-hidden rounded-3xl glow-ink px-6 py-7 sm:px-9 sm:py-12 text-white">
        <TableArt className="hidden sm:block absolute inset-y-0 right-0 h-full w-[44%]" />
        <div className="relative flex flex-col items-start gap-6 sm:max-w-[52%]">
          <div className="min-w-0">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-balance">
              <RevealText text={`${greeting} ${user?.name || 'Tim Ngolab'}`} />
            </h2>
            <p className="mt-2 text-sm text-stone-300">Pantau transaksi dan aktivitas pelanggan secara langsung.</p>
          </div>
          <button
            onClick={() => {
              authFetch('/api/orders/simulate', { method: 'POST' });
              alert('Pesanan baru telah disimulasikan! Cek di Kasir atau Dapur.');
            }}
            className="flex items-center gap-2 px-5 py-3 bg-brand text-ink rounded-full text-sm font-bold hover:bg-indigo-400 active:scale-[0.98] transition"
          >
            <ShoppingBag size={16} />
            Simulasi pesanan
          </button>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4 sm:gap-6">
        {summaryCards.map((card, i) => (
          <motion.div
            key={card.label}
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            whileHover={{ y: -4 }}
            transition={{ delay: i * 0.08, duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
            className={cn('bg-white p-6 rounded-3xl border border-slate-100 shadow-premium', i === 0 && 'sm:col-span-2 xl:col-span-1')}
          >
            <div className="flex items-center gap-3 mb-5">
              <div className={cn('w-11 h-11 rounded-2xl flex items-center justify-center', ['bg-brand text-ink', 'bg-graphite text-white', 'bg-brand-blue text-white'][i % 3])}>
                <card.icon className="w-5 h-5" />
              </div>
              <p className="text-sm font-medium text-slate-500">{card.label}</p>
            </div>
            <p className="text-3xl font-bold tracking-tight text-slate-900"><RollingNumber value={card.value} /></p>
          </motion.div>
        ))}
      </div>

      {/* Sales Chart */}
      <motion.div 
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.3 }}
        className="bg-white p-4 sm:p-6 rounded-3xl border border-slate-100 shadow-premium"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-indigo-50 text-indigo-600">
              {chartType === 'bar' && <BarChart3 size={20} />}
              {chartType === 'line' && <LineChartIcon size={20} />}
              {chartType === 'pie' && <PieChartIcon size={20} />}
            </div>
            <div>
              <h3 className="font-bold text-slate-900">Grafik Penjualan Mingguan</h3>
              <p className="text-xs text-slate-500 font-medium">Data transaksi 7 hari terakhir</p>
            </div>
          </div>
          
          <div className="flex items-center gap-2 bg-slate-50 p-1 rounded-xl border border-slate-100 self-start">
            <button 
              onClick={() => setChartType('bar')}
              className={cn(
                "p-1.5 rounded-lg transition-all",
                chartType === 'bar' ? "bg-white text-indigo-600 shadow-sm border border-slate-100" : "text-slate-400 hover:text-slate-600"
              )}
              title="Grafik Batang"
            >
              <BarChart3 size={16} />
            </button>
            <button 
              onClick={() => setChartType('line')}
              className={cn(
                "p-1.5 rounded-lg transition-all",
                chartType === 'line' ? "bg-white text-indigo-600 shadow-sm border border-slate-100" : "text-slate-400 hover:text-slate-600"
              )}
              title="Grafik Garis"
            >
              <LineChartIcon size={16} />
            </button>
            <button 
              onClick={() => setChartType('pie')}
              className={cn(
                "p-1.5 rounded-lg transition-all",
                chartType === 'pie' ? "bg-white text-indigo-600 shadow-sm border border-slate-100" : "text-slate-400 hover:text-slate-600"
              )}
              title="Grafik Lingkaran"
            >
              <PieChartIcon size={16} />
            </button>
          </div>
        </div>

        <div className="h-[300px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            {renderChart()}
          </ResponsiveContainer>
        </div>
      </motion.div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 sm:gap-6">
        {/* Recent Activity */}
        <div className="xl:col-span-2 min-w-0 bg-white rounded-3xl border border-slate-100 shadow-premium overflow-hidden">
          <div className="p-6 border-b border-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className="font-bold text-slate-900">Riwayat Transaksi Terpercaya</h3>
              <p className="text-xs text-slate-500 font-medium">Data sirkulasi koin dan pembayaran tervalidasi</p>
            </div>
            <button 
              onClick={exportToPDF}
              disabled={isExporting}
              className={cn(
                "flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all border",
                isExporting 
                  ? "bg-slate-50 text-slate-400 border-slate-100 cursor-not-allowed" 
                  : "bg-white text-indigo-600 border-indigo-100 hover:bg-indigo-50 shadow-sm"
              )}
            >
              <Download size={14} className={isExporting ? "animate-bounce" : ""} />
              {isExporting ? 'Sedang Mencetak...' : 'Cetak Laporan PDF'}
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/50 text-slate-500 dark:text-slate-300 dark: text-[11px] font-bold">
                  <th className="px-6 py-4">Faktur</th>
                  <th className="px-6 py-4">Pelanggan</th>
                  <th className="px-6 py-4">Metode</th>
                  <th className="px-6 py-4">Jumlah</th>
                  <th className="px-6 py-4">Status</th>
                  <th className="px-6 py-4"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50">
                {transactions.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-6 py-10 text-center text-xs font-bold text-slate-400">
                      Belum ada transaksi.
                    </td>
                  </tr>
                ) : transactions.slice(0, 4).map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50 dark:bg-slate-800/50 text-slate-500 dark:text-slate-400 border-slate-100 dark:border-slate-800 transition-colors group">
                    <td className="px-6 py-4 text-sm font-bold text-slate-900">{row.id}</td>
                    <td className="px-6 py-4">
                      <div className="flex flex-col">
                        <span className="text-sm text-slate-900 font-bold">{row.user}</span>
                        <span className="text-[11px] text-slate-400 font-medium">{row.date}</span>
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <span className="px-2 py-1 rounded bg-slate-100 text-slate-600 text-[11px] font-semibold capitalize">
                        {row.method}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-sm font-bold text-slate-900">{formatRupiah(row.amount)}</td>
                    <td className="px-6 py-4">
                      <span className={cn(
                        "px-2.5 py-1 rounded-full text-[11px] font-bold capitalize",
                        row.status === 'lunas' ? "status-paid" : "status-pending"
                      )}>
                        {row.status}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-right">
                      <button
                        onClick={() => setSelectedTx(row)}
                        title="Lihat detail transaksi"
                        className="p-1.5 text-slate-400 hover:text-indigo-600 md:opacity-0 md:group-hover:opacity-100 focus-visible:opacity-100 transition-all"
                        aria-label={`Lihat detail transaksi ${row.id}`}
                      >
                        <MoreHorizontal size={16} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Detail transaksi */}
        {selectedTx && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
            <div onClick={() => setSelectedTx(null)} className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm" />
            <div className="relative w-full max-w-sm bg-white rounded-3xl shadow-2xl p-6">
              <h3 className="font-bold text-slate-900 mb-1">Detail Transaksi</h3>
              <p className="text-xs text-slate-500 font-mono mb-5">{selectedTx.id}</p>
              <div className="space-y-2.5 text-sm">
                {[
                  ['Pelanggan', selectedTx.user],
                  ['Waktu', selectedTx.date],
                  ['Metode', selectedTx.method],
                  ['Outlet', selectedTx.outlet],
                  ['Status Pesanan', selectedTx.statusPesanan],
                  ['Pembayaran', selectedTx.status],
                ].map(([label, value]) => (
                  <div key={String(label)} className="flex items-center justify-between gap-4">
                    <span className="text-[11px] font-semibold capitalize text-slate-400">{label}</span>
                    <span className="font-bold text-slate-800 text-right">{String(value || '-')}</span>
                  </div>
                ))}
                <div className="flex items-center justify-between gap-4 pt-2 border-t border-slate-100">
                  <span className="text-[11px] font-semibold capitalize text-slate-400">Total</span>
                  <span className="font-bold text-indigo-600">{formatRupiah(selectedTx.amount || 0)}</span>
                </div>
              </div>
              {selectedTx.items?.length > 0 && (
                <div className="mt-4 pt-4 border-t border-slate-100 space-y-1.5">
                  <p className="text-[11px] font-semibold text-slate-400 mb-2">Rincian Item</p>
                  {selectedTx.items.map((item: any, idx: number) => (
                    <div key={idx} className="flex justify-between text-xs">
                      <span className="text-slate-600 font-medium">{item.quantity}x {item.name}</span>
                      <span className="font-bold text-slate-800">{formatRupiah(item.price || 0)}</span>
                    </div>
                  ))}
                </div>
              )}
              <button
                onClick={() => setSelectedTx(null)}
                className="w-full mt-5 py-3 bg-slate-100 text-slate-600 rounded-xl text-[11px] font-semibold hover:bg-slate-200 transition-all"
              >
                Tutup
              </button>
            </div>
          </div>
        )}

        {/* System Health */}
        <div className="space-y-6">
          <div className="bg-white p-6 rounded-3xl border border-slate-100 shadow-premium">
            <h3 className="font-bold text-slate-900 mb-6">Kesehatan Sistem</h3>
            <div className="space-y-6">
              {[
                { label: 'Gerbang Pembayaran', status: 'Operasional', color: 'emerald', icon: CheckCircle2 },
                { label: 'Sinkronisasi Database', status: 'Sinkronisasi', color: 'amber', icon: Clock },
                { label: 'Sensor IoT', status: 'Aktif', color: 'emerald', icon: CheckCircle2 },
              ].map((item) => (
                <div key={item.label} className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className={`p-2 rounded-lg bg-${item.color}-50 text-${item.color}-600`}>
                      <item.icon size={16} />
                    </div>
                    <span className="text-sm font-bold text-slate-700">{item.label}</span>
                  </div>
                  <span className={`text-xs font-semibold text-${item.color}-600`}>
                    {item.status}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-brand p-6 rounded-3xl text-ink dark:shadow-none relative overflow-hidden group">
            <div className="relative z-10">
              <h4 className="font-bold mb-2">Dukungan Premium</h4>
              <p className="text-sm text-ink/80 mb-4">Butuh bantuan dengan sistem manajemen kantin Anda?</p>
              <button className="w-full py-2.5 bg-white text-indigo-600 rounded-xl text-xs font-bold hover:bg-indigo-50 transition-colors">
                Hubungi Dukungan
              </button>
            </div>
            <div className="absolute -right-4 -bottom-4 w-24 h-24 bg-white/10 rounded-full blur-2xl group-hover:scale-150 transition-transform duration-500" />
          </div>
        </div>
      </div>
    </div>
  );
}

function cn(...classes: any[]) {
  return classes.filter(Boolean).join(' ');
}
