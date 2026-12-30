import React, { useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { motion, AnimatePresence } from 'motion/react';
import { Eye, EyeOff, ChefHat, Wallet, Headset, BadgeCheck, CircleAlert, ArrowRight, Mail, Lock, User, Phone } from 'lucide-react';
import BrandMark from './BrandMark';
import BrushBackdrop from './BrushBackdrop';
import { PUBLIC_STAFF_ROLES, type PublicStaffRole } from '../lib/staffRegistration';

const ROLE_DESCRIPTIONS: Record<PublicStaffRole, { icon: React.ElementType; hint: string }> = {
  Kasir:   { icon: Wallet,   hint: 'Verifikasi pembayaran & transaksi' },
  Koki:    { icon: ChefHat,  hint: 'Tampilan dapur & inventori' },
  Support: { icon: Headset,  hint: 'Pesanan manual & antrean' },
};

const inputClass = 'w-full h-11 rounded-2xl border border-slate-200 bg-white pl-11 pr-3.5 text-sm text-slate-900 placeholder:text-slate-400 transition-shadow focus:outline-none focus:border-brand focus:ring-4 focus:ring-brand/20';
const submitClass = 'group w-full h-12 flex items-center justify-center gap-2 rounded-2xl bg-brand text-ink text-sm font-bold hover:bg-indigo-400 active:scale-[0.99] transition disabled:opacity-60';

interface FieldProps extends Record<string, unknown> {
  id: string;
  label: string;
  icon: React.ElementType;
  value: string;
  onValue: (value: string) => void;
}

function Field({ id, label, icon: Icon, value, onValue, ...input }: FieldProps) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-slate-700">{label}</label>
      <div className="relative">
        <Icon size={17} aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-500" />
        <input id={id} value={value} onChange={event => onValue(event.target.value)} className={inputClass} {...input} />
      </div>
    </div>
  );
}

function PasswordField(props: FieldProps) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <Field {...props} type={visible ? 'text' : 'password'} />
      <button
        type="button"
        onClick={() => setVisible(!visible)}
        aria-label={visible ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
        className="absolute bottom-0 right-0 h-11 w-11 flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900"
      >
        {visible ? <EyeOff size={17} /> : <Eye size={17} />}
      </button>
    </div>
  );
}

export default function Login() {
  const { login } = useAuth();
  const [isLoginView, setIsLoginView] = useState(true);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Login Form State
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  // Register Form State
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regRole, setRegRole] = useState<PublicStaffRole>('Kasir');

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setErrorMsg('');
    setSuccessMsg('');

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Login gagal');

      login(data.user, data.token);
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setErrorMsg('');
    setSuccessMsg('');

    try {
      // Endpoint pegawai, bukan /api/auth/register: registrasi pelanggan
      // memakai role 'Pelanggan' dan tidak boleh muncul di panel admin.
      const res = await fetch('/api/auth/register-staff', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: regName, email: regEmail, phone: regPhone, password: regPassword, role: regRole })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Registrasi pegawai gagal');

      if (data.requires_approval) {
        // Akun sengaja belum aktif: jangan login otomatis, tampilkan status
        // supaya pegawai tidak bingung kenapa tidak bisa masuk.
        setSuccessMsg(data.message || 'Pendaftaran terkirim. Menunggu persetujuan Super Admin.');
        setIsLoginView(true);
        setRegName(''); setRegEmail(''); setRegPhone(''); setRegPassword('');
        return;
      }

      login(data.user, data.token);
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setIsLoading(false);
    }
  };

  const switchView = (toLogin: boolean) => {
    setIsLoginView(toLogin);
    setErrorMsg('');
    setSuccessMsg('');
  };

  const RoleHintIcon = ROLE_DESCRIPTIONS[regRole].icon;

  return (
    <div className="login-stage relative overflow-clip min-h-dvh">
      <BrushBackdrop className="absolute top-0 left-0 w-[34rem] lg:w-[58rem]" />
      <BrushBackdrop className="hidden sm:block absolute bottom-0 right-0 w-[34rem] lg:w-[58rem] rotate-180" />
      <BrandMark className={`absolute text-brand w-72 -left-24 -bottom-24 lg:w-[32rem] lg:-left-24 lg:-bottom-40 ${isLoading ? 'mark-turn-fast' : 'mark-turn'}`} />

      <main className="relative min-h-dvh flex items-center justify-center px-4 py-10">
        <div className="login-card relative w-full max-w-[25rem] rounded-[2rem] px-6 py-8 sm:px-9">
          <img src="/ngolab-logo.png" alt="Ngolab" className="mx-auto mb-5 w-20 h-20 rounded-2xl shadow-premium" />

          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={isLoginView ? 'login' : 'register'}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
            >
              <h1 className="text-center text-3xl font-bold tracking-tight text-slate-900">{isLoginView ? 'Selamat datang' : 'Daftar pegawai'}</h1>
              <p className="mt-1.5 mb-6 text-center text-sm text-slate-500">
                {isLoginView ? 'Masuk dengan akun staf Ngolab Anda.' : 'Akun aktif setelah disetujui Super Admin. Pelanggan mendaftar lewat aplikasi pemesanan.'}
              </p>

              {errorMsg && (
                <p role="alert" className="mb-4 flex items-start gap-2 rounded-xl bg-rose-50 px-3 py-2.5 text-sm text-rose-700">
                  <CircleAlert size={16} className="mt-0.5 shrink-0" /> {errorMsg}
                </p>
              )}
              {successMsg && (
                <p role="status" className="mb-4 flex items-start gap-2 rounded-xl bg-emerald-50 px-3 py-2.5 text-sm text-emerald-700">
                  <BadgeCheck size={16} className="mt-0.5 shrink-0" /> {successMsg}
                </p>
              )}

              {isLoginView ? (
                <form onSubmit={handleLogin} className="space-y-4">
                  <Field id="login-email" icon={Mail} label="Email" type="email" required autoComplete="email" placeholder="nama@email.com" value={email} onValue={setEmail} />
                  <PasswordField id="login-password" icon={Lock} label="Kata sandi" required autoComplete="current-password" value={password} onValue={setPassword} />
                  <button type="submit" disabled={isLoading} className={submitClass}>{isLoading ? 'Memeriksa akun...' : <>Masuk <ArrowRight size={17} className="transition-transform group-hover:translate-x-1" /></>}</button>
                </form>
              ) : (
                <form onSubmit={handleRegister} className="space-y-4">
                  <fieldset>
                    <legend className="mb-1.5 text-sm font-medium text-slate-700">Peran</legend>
                    <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1">
                      {PUBLIC_STAFF_ROLES.map(role => (
                        <button
                          key={role}
                          type="button"
                          onClick={() => setRegRole(role)}
                          aria-pressed={regRole === role}
                          className={`h-9 rounded-lg text-sm font-semibold transition-colors ${regRole === role ? 'bg-brand-blue text-white' : 'text-slate-600 hover:text-slate-900'}`}
                        >
                          {role}
                        </button>
                      ))}
                    </div>
                    <p className="mt-2 flex items-center gap-1.5 text-xs text-slate-500"><RoleHintIcon size={14} /> {ROLE_DESCRIPTIONS[regRole].hint}</p>
                  </fieldset>
                  <Field id="reg-name" icon={User} label="Nama lengkap" type="text" required autoComplete="name" value={regName} onValue={setRegName} />
                  <Field id="reg-email" icon={Mail} label="Email" type="email" required autoComplete="email" placeholder="nama@email.com" value={regEmail} onValue={setRegEmail} />
                  <Field id="reg-phone" icon={Phone} label="No. telepon (opsional)" type="tel" autoComplete="tel" value={regPhone} onValue={setRegPhone} />
                  <PasswordField id="reg-password" icon={Lock} label="Kata sandi" required minLength={6} autoComplete="new-password" placeholder="Minimal 6 karakter" value={regPassword} onValue={setRegPassword} />
                  <button type="submit" disabled={isLoading} className={submitClass}>{isLoading ? 'Mengirim...' : <>Kirim pendaftaran <ArrowRight size={17} className="transition-transform group-hover:translate-x-1" /></>}</button>
                </form>
              )}

              <p className="mt-6 text-center text-sm text-slate-500">
                {isLoginView ? 'Belum punya akun?' : 'Sudah punya akun?'}{' '}
                <button type="button" onClick={() => switchView(!isLoginView)} className="font-semibold text-indigo-600 hover:underline">
                  {isLoginView ? 'Daftar sebagai pegawai' : 'Masuk'}
                </button>
              </p>
            </motion.div>
          </AnimatePresence>
        </div>
      </main>
    </div>
  );
}
