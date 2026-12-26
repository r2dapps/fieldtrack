import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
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
import { getHomeRouteForRole } from '../../domain/rbac';
import { isAndroidApp } from '../../domain/secureLocation';
import type { UserRole } from '../../domain/types';
import { useApp } from '../../state/AppContext';
import {
  ADMIN_DEMO_EMAIL,
  ADMIN_DEMO_PASSWORD,
  DEFAULT_COMPANY_CODE,
  EMPLOYEE_DEMO_CODE,
  EMPLOYEE_DEMO_PASSWORD,
} from '../../repositories/seedData';

type PortalMode = 'employee' | 'admin' | 'superadmin';
type AuthMode = PortalMode | 'verify_otp';

export function LoginPage({ portalMode = 'employee' }: { portalMode?: PortalMode }) {
  const {
    user,
    loading,
    tenant,
    signInAdmin,
    signInWithGoogle,
    signInEmployee,
    sendPasswordReset,
    signOut,
    requestPhoneOtp,
    verifyPhoneOtp,
  } = useApp();
  const navigate = useNavigate();

  const [mode, setMode] = useState<AuthMode>(portalMode);
  const [companyCode, setCompanyCode] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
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
      const signedIn = await signInEmployee(companyCode, identifier, password);
      navigate(getHomeRouteForRole(signedIn.role), { replace: true });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setBusy(false);
    }
  };

  /**
   * Each portal only admits its own kind of account. The platform console is reached
   * only from /superadmin, and the company portal never forwards anyone to it.
   */
  const enterPortal = async (role: UserRole) => {
    const platformAccount = role === 'superadmin';
    if (platformAccount !== (portalMode === 'superadmin')) {
      await signOut();
      throw new Error(
        portalMode === 'superadmin'
          ? 'This account is not authorised for this portal.'
          : 'This account has no company access. Ask your company owner to invite this email.'
      );
    }
    navigate(getHomeRouteForRole(role), { replace: true });
  };

  const handleAdminLogin = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setBusy(true);
    try {
      const user = await signInAdmin(email, password);
      await enterPortal(user.role);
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
      const user = await signInWithGoogle(portalMode === 'superadmin' ? 'platform' : 'company');
      await enterPortal(user.role);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleForgotPassword = async () => {
    setFormError(null);
    setNotice(null);
    if (!email.trim()) {
      setFormError('Type your email above first, then tap "Forgot password?".');
      return;
    }
    setBusy(true);
    try {
      await sendPasswordReset(email);
      setNotice(`If ${email.trim()} has a password login, a reset link is on its way. Check your inbox and spam folder.`);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not send the reset email.');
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

  // Already signed in: a login page must never be a way to sit in the wrong portal.
  if (!loading && user && !busy) {
    return <Navigate to={getHomeRouteForRole(user.role)} replace />;
  }

  const isPreview = import.meta.env.VITE_BACKEND_MODE !== 'firebase';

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
          {/* Portal Header Indicator */}
          <div className="mb-1 flex items-center justify-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
            {portalMode === 'superadmin' ? (
              <>
                <Shield className="h-3.5 w-3.5 text-slate-700" />
                Platform Console
              </>
            ) : portalMode === 'admin' ? (
              <>
                <Shield className="h-3.5 w-3.5 text-blue-600" />
                Admin Portal
              </>
            ) : (
              <>
                <User className="h-3.5 w-3.5 text-emerald-600" />
                Employee Portal
              </>
            )}
          </div>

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
              <div>
                <label htmlFor="login-company" className="mb-1 block text-xs font-medium text-slate-700">
                  Company code
                </label>
                <div className="relative">
                  <Building2 className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="login-company"
                    name="organization"
                    type="text"
                    required
                    autoComplete="organization"
                    autoCapitalize="characters"
                    spellCheck={false}
                    value={companyCode}
                    onChange={(e) => setCompanyCode(e.target.value.toUpperCase())}
                    placeholder={isPreview ? 'DEMO-01' : 'Given by your employer'}
                    className="h-12 w-full rounded-xl border border-slate-300 pl-10 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="login-identifier" className="mb-1 block text-xs font-medium text-slate-700">
                  Employee ID or mobile number
                </label>
                <div className="relative">
                  <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="login-identifier"
                    name="username"
                    type="text"
                    required
                    autoComplete="username"
                    autoCapitalize="none"
                    spellCheck={false}
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    className="h-12 w-full rounded-xl border border-slate-300 pl-10 pr-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="login-password" className="mb-1 block text-xs font-medium text-slate-700">
                  Password
                </label>
                <div className="relative">
                  <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="login-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    enterKeyHint="go"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="h-12 w-full rounded-xl border border-slate-300 pl-10 pr-12 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-1 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg text-slate-500 hover:text-slate-800"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <p className="mt-1 text-[11px] text-slate-500">Forgot it? Ask your admin to reset it.</p>
              </div>
              <button
                type="submit"
                disabled={busy}
                className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-slate-900 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
              >
                {busy ? 'Signing in...' : 'Sign In'}
                <ArrowRight className="h-4 w-4" />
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
              <div>
                <label htmlFor="admin-email" className="mb-1 block text-xs font-medium text-slate-700">
                  Email
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="admin-email"
                    name="email"
                    type="email"
                    required
                    autoComplete="username"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="h-12 w-full rounded-xl border border-slate-300 pl-10 pr-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="admin-password" className="mb-1 block text-xs font-medium text-slate-700">
                  Password
                </label>
                <div className="relative">
                  <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="admin-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    enterKeyHint="go"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="h-12 w-full rounded-xl border border-slate-300 pl-10 pr-12 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-1 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg text-slate-500 hover:text-slate-800"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {!isPreview && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleForgotPassword()}
                    className="-mb-2 h-10 text-xs font-medium text-blue-600 hover:underline disabled:opacity-60"
                  >
                    Forgot password?
                  </button>
                )}
              </div>
              <button
                type="submit"
                disabled={busy}
                className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-slate-900 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
              >
                {busy ? 'Signing in...' : 'Sign In'}
                <ArrowRight className="h-4 w-4" />
              </button>
              {!isPreview && isAndroidApp() && (
                // Google does not allow its sign-in window inside an app's built-in web view.
                <p className="text-center text-xs text-slate-500">
                  Were you invited with a Google account? Sign in on the website the first time, then set a
                  password with "Forgot password?" to use this app.
                </p>
              )}
              {!isPreview && !isAndroidApp() && (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleGoogleLogin()}
                    className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-60"
                  >
                    Continue with Google
                  </button>
                  <p className="text-center text-xs text-slate-500">
                    Use the password you were given, or the Google account that was invited.
                  </p>
                </>
              )}
            </form>
          )}

          {mode === 'superadmin' && (
            <div className="mt-4 space-y-3">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleGoogleLogin()}
                className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-slate-900 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
              >
                {busy ? 'Signing in...' : isPreview ? 'Continue (preview demo)' : 'Continue with Google'}
              </button>
            </div>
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

        {/* Dedicated Portal Cross-Link */}
        <div className="mt-4 text-center">
          {portalMode === 'superadmin' ? null : portalMode === 'admin' ? (
            <Link
              to="/login"
              className="inline-flex h-11 items-center px-3 text-xs font-medium text-slate-600 hover:text-slate-900 hover:underline"
            >
              Employee sign-in
            </Link>
          ) : (
            <Link
              to="/admin/login"
              className="inline-flex h-11 items-center gap-1 px-3 text-xs font-medium text-slate-600 hover:text-slate-900 hover:underline"
            >
              <Shield className="h-3.5 w-3.5" />
              Admin Portal
            </Link>
          )}
        </div>

        {/* Preview Quick Fill Chips (hidden when Firebase mode is active) */}
        {isPreview && portalMode !== 'superadmin' && (
          <div className="mt-4 grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => {
                setMode('admin');
                setEmail(ADMIN_DEMO_EMAIL);
                setPassword(ADMIN_DEMO_PASSWORD);
                setFormError(null);
              }}
              className="flex h-11 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-100"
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
              className="flex h-11 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-100"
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
