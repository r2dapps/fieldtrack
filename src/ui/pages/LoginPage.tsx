import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Building2,
  Eye,
  EyeOff,
  KeyRound,
  Mail,
  MapPin,
  Phone,
  Shield,
  User,
} from 'lucide-react';
import { useApp } from '../../state/AppContext';
import {
  ADMIN_DEMO_EMAIL,
  ADMIN_DEMO_PASSWORD,
  DEFAULT_COMPANY_CODE,
  EMPLOYEE_DEMO_CODE,
  EMPLOYEE_DEMO_PASSWORD,
} from '../../repositories/seedData';

type AuthMode = 'employee' | 'admin' | 'register' | 'verify_otp';

export function LoginPage() {
  const {
    tenant,
    registerCompany,
    signInAdmin,
    signInWithGoogle,
    signInEmployee,
    requestPhoneOtp,
    verifyPhoneOtp,
  } = useApp();
  const navigate = useNavigate();

  const [mode, setMode] = useState<AuthMode>('employee');
  const [companyCode, setCompanyCode] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [companyName, setCompanyName] = useState('');
  const [adminName, setAdminName] = useState('');
  const [otpPhone, setOtpPhone] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [verificationId, setVerificationId] = useState<string | null>(null);
  const [demoHint, setDemoHint] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const brandName = tenant?.branding.appDisplayName ?? 'FieldTrack';
  const brandColor = tenant?.branding.primaryColor ?? '#2563eb';

  const handleEmployeeLogin = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setBusy(true);
    try {
      await signInEmployee(companyCode, identifier, password);
      navigate('/field', { replace: true });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleAdminLogin = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setBusy(true);
    try {
      const user = await signInAdmin(email, password);
      navigate(user.role === 'superadmin' ? '/superadmin' : '/admin', { replace: true });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleLogin = async () => {
    setFormError(null);
    setBusy(true);
    try {
      const user = await signInWithGoogle();
      navigate(
        user.role === 'superadmin'
          ? '/superadmin'
          : user.role === 'employee'
          ? '/field'
          : '/admin',
        { replace: true }
      );
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleRegisterCompany = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setBusy(true);
    try {
      await registerCompany({ companyName, adminName, email, password });
      navigate('/admin', { replace: true });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSendOtp = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await requestPhoneOtp(otpPhone);
      setVerificationId(res.verificationId);
      setDemoHint(res.demoCode ?? null);
      setNotice(`OTP sent (wait ${res.cooldownSeconds}s to resend).`);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to send OTP.');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async (e: FormEvent) => {
    e.preventDefault();
    if (!verificationId) return;
    setFormError(null);
    setBusy(true);
    try {
      const emp = await verifyPhoneOtp(verificationId, otpCode);
      setNotice(`${emp.employeeCode} verified. Sign in now.`);
      setVerificationId(null);
      setOtpCode('');
      setIdentifier(emp.employeeCode);
      setMode('employee');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Invalid code.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-5 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-7 flex flex-col items-center">
          {tenant?.branding.logoUrl ? (
            <img
              src={tenant.branding.logoUrl}
              alt={brandName}
              className="h-14 w-14 rounded-2xl object-cover shadow-sm"
            />
          ) : (
            <div
              className="flex h-14 w-14 items-center justify-center rounded-2xl text-white shadow-sm"
              style={{ backgroundColor: brandColor }}
            >
              <MapPin className="h-7 w-7" strokeWidth={2.2} />
            </div>
          )}
          <h1 className="mt-4 text-2xl font-semibold tracking-tight text-slate-900">
            {brandName}
          </h1>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          {/* Segmented Role Switch */}
          {(mode === 'employee' || mode === 'admin') && (
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => {
                  setMode('employee');
                  setFormError(null);
                }}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-sm font-medium transition-colors ${
                  mode === 'employee'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <User className="h-4 w-4" />
                Employee
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('admin');
                  setFormError(null);
                }}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-sm font-medium transition-colors ${
                  mode === 'admin'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <Shield className="h-4 w-4" />
                Admin
              </button>
            </div>
          )}

          {formError && (
            <div
              role="alert"
              className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700"
            >
              {formError}
            </div>
          )}
          {notice && (
            <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-700">
              {notice}
            </div>
          )}

          {mode === 'employee' && (
            <form onSubmit={handleEmployeeLogin} className="mt-4 space-y-3">
              <div className="relative">
                <Building2 className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  required
                  aria-label="Company code"
                  value={companyCode}
                  onChange={(e) => setCompanyCode(e.target.value.toUpperCase())}
                  placeholder="Company Code (e.g. DEMO-01)"
                  className="w-full rounded-xl border border-slate-300 py-3 pl-10 pr-3 text-sm uppercase tracking-wider text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div className="relative">
                <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  required
                  aria-label="Employee ID or mobile"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="Employee ID or +91..."
                  className="w-full rounded-xl border border-slate-300 py-3 pl-10 pr-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  aria-label="Password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Password"
                  className="w-full rounded-xl border border-slate-300 py-3 pl-10 pr-10 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <button
                type="submit"
                disabled={busy}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 py-3 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
              >
                {busy ? 'Signing in...' : 'Sign In'}
                <ArrowRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleGoogleLogin()}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-60"
              >
                Continue with Google
              </button>
              {import.meta.env.VITE_ENABLE_PHONE_OTP === 'true' && (
                <button
                  type="button"
                  onClick={() => {
                    setMode('verify_otp');
                    setFormError(null);
                    setNotice(null);
                  }}
                  className="w-full py-1 text-center text-xs font-medium text-blue-600 hover:underline"
                >
                  Verify Mobile OTP
                </button>
              )}
            </form>
          )}

          {mode === 'admin' && (
            <form onSubmit={handleAdminLogin} className="mt-4 space-y-3">
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="email"
                  required
                  aria-label="Admin email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@company.com"
                  className="w-full rounded-xl border border-slate-300 py-3 pl-10 pr-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  aria-label="Admin password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Password"
                  className="w-full rounded-xl border border-slate-300 py-3 pl-10 pr-10 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <button
                type="submit"
                disabled={busy}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 py-3 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
              >
                {busy ? 'Signing in...' : 'Sign In'}
                <ArrowRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleGoogleLogin()}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-60"
              >
                Continue with Google
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setFormError(null);
                  setNotice(null);
                }}
                className="flex w-full items-center justify-center gap-1.5 py-1 text-xs font-medium text-blue-600 hover:underline"
              >
                <Building2 className="h-3.5 w-3.5" />
                Create Company Account
              </button>
            </form>
          )}

          {mode === 'register' && (
            <form onSubmit={handleRegisterCompany} className="space-y-3">
              <h2 className="text-center text-sm font-semibold text-slate-900">
                Create Company
              </h2>
              <input
                type="text"
                required
                aria-label="Company name"
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                placeholder="Company Name"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              />
              <input
                type="text"
                required
                aria-label="Admin name"
                value={adminName}
                onChange={(e) => setAdminName(e.target.value)}
                placeholder="Admin Name"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              />
              <input
                type="email"
                required
                aria-label="Admin email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Email"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              />
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  aria-label="Password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Password (8+ chars)"
                  className="w-full rounded-xl border border-slate-300 py-2.5 pl-3.5 pr-10 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-xl py-3 text-sm font-semibold text-white disabled:opacity-60"
                style={{ backgroundColor: brandColor }}
              >
                {busy ? 'Creating...' : 'Create'}
              </button>
              <button
                type="button"
                onClick={() => setMode('admin')}
                className="w-full py-1 text-xs font-medium text-slate-500 hover:text-slate-800"
              >
                Back to Sign In
              </button>
            </form>
          )}

          {mode === 'verify_otp' && (
            <form
              onSubmit={verificationId ? handleVerifyOtp : handleSendOtp}
              className="space-y-3"
            >
              <h2 className="text-center text-sm font-semibold text-slate-900">
                Verify Mobile
              </h2>
              {!verificationId ? (
                <div className="relative">
                  <Phone className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="tel"
                    required
                    aria-label="Mobile number"
                    value={otpPhone}
                    onChange={(e) => setOtpPhone(e.target.value)}
                    placeholder="+919844556677"
                    className="w-full rounded-xl border border-slate-300 py-3 pl-10 pr-3 text-sm tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
              ) : (
                <>
                  {demoHint && (
                    <div className="flex items-center justify-between rounded-xl bg-slate-100 px-3 py-2 text-xs">
                      <span className="text-slate-600">Preview OTP</span>
                      <span className="font-semibold tracking-widest tabular-nums text-slate-900">
                        {demoHint}
                      </span>
                    </div>
                  )}
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    aria-label="OTP code"
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                    placeholder="482910"
                    className="w-full rounded-xl border border-slate-300 py-3 text-center text-base font-semibold tracking-[0.4em] tabular-nums focus:border-blue-600 focus:outline-none"
                  />
                </>
              )}
              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-xl bg-slate-900 py-3 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
              >
                {busy ? '...' : verificationId ? 'Verify' : 'Send OTP'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setVerificationId(null);
                  setMode('employee');
                }}
                className="w-full py-1 text-xs font-medium text-slate-500 hover:text-slate-800"
              >
                Back
              </button>
            </form>
          )}
        </div>

        {/* Preview Quick Fill Chips (hidden when Firebase mode is active) */}
        {import.meta.env.VITE_BACKEND_MODE !== 'firebase' && (
          <div className="mt-4 grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => {
                setMode('admin');
                setEmail(ADMIN_DEMO_EMAIL);
                setPassword(ADMIN_DEMO_PASSWORD);
                setFormError(null);
              }}
              className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white py-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              <Shield className="h-3.5 w-3.5 text-blue-600" />
              Admin Demo
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('employee');
                setCompanyCode(DEFAULT_COMPANY_CODE);
                setIdentifier(EMPLOYEE_DEMO_CODE);
                setPassword(EMPLOYEE_DEMO_PASSWORD);
                setFormError(null);
              }}
              className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white py-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              <User className="h-3.5 w-3.5 text-emerald-600" />
              Employee Demo
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
