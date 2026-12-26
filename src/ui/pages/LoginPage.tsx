import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Mail, MapPin, Phone, Shield, User } from 'lucide-react';
import { useApp } from '../../state/AppContext';
import { ADMIN_DEMO_EMAIL, ADMIN_DEMO_PHONE } from '../../repositories/seedData';

type AuthTab = 'google' | 'phone';

export function LoginPage() {
  const { signInWithGoogle, requestPhoneOtp, verifyPhoneOtp } = useApp();
  const navigate = useNavigate();

  const [tab, setTab] = useState<AuthTab>('google');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [verificationId, setVerificationId] = useState<string | null>(null);
  const [demoOtpHint, setDemoOtpHint] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const routeByRole = (role: 'admin' | 'employee') => {
    navigate(role === 'admin' ? '/admin' : '/field', { replace: true });
  };

  const handleGoogleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    setBusy(true);
    try {
      const signedIn = await signInWithGoogle(email);
      routeByRole(signedIn.role);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleRequestOtp = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    setBusy(true);
    try {
      const result = await requestPhoneOtp(phone);
      setVerificationId(result.verificationId);
      setDemoOtpHint(result.demoCode);
      setOtpCode('');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'OTP failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async (event: FormEvent) => {
    event.preventDefault();
    if (!verificationId) return;
    setFormError(null);
    setBusy(true);
    try {
      const signedIn = await verifyPhoneOtp(verificationId, otpCode);
      routeByRole(signedIn.role);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Invalid code.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-5 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-600 text-white shadow-sm">
            <MapPin className="h-7 w-7" strokeWidth={2.2} />
          </div>
          <h1 className="mt-4 text-2xl font-semibold tracking-tight text-slate-900">
            FieldTrack
          </h1>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => {
                setTab('google');
                setFormError(null);
              }}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-sm font-medium transition-colors ${
                tab === 'google'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <Mail className="h-4 w-4" />
              Gmail
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('phone');
                setFormError(null);
              }}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-sm font-medium transition-colors ${
                tab === 'phone'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <Phone className="h-4 w-4" />
              Phone
            </button>
          </div>

          {formError && (
            <div
              role="alert"
              className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700"
            >
              {formError}
            </div>
          )}

          {tab === 'google' ? (
            <form onSubmit={handleGoogleSubmit} className="mt-4 space-y-3">
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="email"
                  type="email"
                  required
                  aria-label="Gmail address"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@fieldtrack.app"
                  className="block w-full rounded-xl border border-slate-300 bg-white py-3 pl-10 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 py-3 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
              >
                {busy ? 'Signing in...' : 'Continue'}
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>
          ) : !verificationId ? (
            <form onSubmit={handleRequestOtp} className="mt-4 space-y-3">
              <div className="relative">
                <Phone className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="phone"
                  type="tel"
                  required
                  aria-label="Phone number"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder={ADMIN_DEMO_PHONE}
                  className="block w-full rounded-xl border border-slate-300 bg-white py-3 pl-10 pr-3 text-sm text-slate-900 tabular-nums placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 py-3 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
              >
                {busy ? 'Sending...' : 'Send OTP'}
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>
          ) : (
            <form onSubmit={handleVerifyOtp} className="mt-4 space-y-3">
              {demoOtpHint && (
                <div className="flex items-center justify-between rounded-xl bg-slate-100 px-3 py-2 text-xs text-slate-700">
                  <span>OTP</span>
                  <span className="font-semibold tracking-widest text-slate-900 tabular-nums">
                    {demoOtpHint}
                  </span>
                </div>
              )}
              <input
                id="otp"
                type="text"
                inputMode="numeric"
                maxLength={6}
                required
                aria-label="6-digit OTP"
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                placeholder="482910"
                className="block w-full rounded-xl border border-slate-300 bg-white py-3 text-center text-base font-semibold tracking-[0.4em] text-slate-900 tabular-nums placeholder:text-slate-300 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setVerificationId(null);
                    setOtpCode('');
                    setFormError(null);
                  }}
                  className="rounded-xl border border-slate-300 px-4 py-3 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Back
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="flex flex-1 items-center justify-center rounded-xl bg-slate-900 py-3 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                >
                  {busy ? 'Verifying...' : 'Verify'}
                </button>
              </div>
            </form>
          )}
        </div>

        {/* 1-Tap Role Chips */}
        <div className="mt-4 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => {
              setTab('google');
              setEmail(ADMIN_DEMO_EMAIL);
              setFormError(null);
            }}
            className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white py-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            <Shield className="h-3.5 w-3.5 text-blue-600" />
            Admin
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('google');
              setEmail('aarav.mehta@fieldtrack.app');
              setFormError(null);
            }}
            className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white py-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            <User className="h-3.5 w-3.5 text-emerald-600" />
            Employee
          </button>
        </div>
      </div>
    </div>
  );
}
