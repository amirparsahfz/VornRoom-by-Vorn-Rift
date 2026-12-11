import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogIn,
  ShieldCheck,
  User,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useApp } from '../context/AppContext.tsx';
import { authFetch } from '../lib/authClient.ts';
import { VornLogoIcon } from './VornLogoIcon.tsx';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  defaultTab?: 'login' | 'register' | 'guest';
}

function getPasswordStrengthClient(pw: string, minLen = 8) {
  let score = 0;
  if (pw.length >= minLen) score += 1;
  if (pw.length >= 12) score += 1;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) score += 1;
  if (/\d/.test(pw)) score += 1;
  if (/[^a-zA-Z0-9]/.test(pw)) score += 1;
  const clamped = Math.min(4, score);
  return {
    score: clamped,
    hasMinLen: pw.length >= minLen,
    hasLetter: /[a-zA-Z]/.test(pw),
    hasDigit: /\d/.test(pw),
  };
}

export const AuthModal: React.FC<AuthModalProps> = ({ open, onClose, defaultTab = 'login' }) => {
  const {
    locale,
    platformConfig,
    loginLocal,
    registerLocal,
    enterGuestMode,
    signIn,
    authError,
    clearAuthError,
    navigate,
  } = useApp();
  const isFa = locale === 'fa';

  const [tab, setTab] = useState<'login' | 'register' | 'guest' | 'recovery'>(defaultTab);
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState('');
  const [localSuccess, setLocalSuccess] = useState('');
  const [showPw, setShowPw] = useState(false);

  // Login fields
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [mfaStep, setMfaStep] = useState(false);
  const [mfaCode, setMfaCode] = useState('');

  // Register fields
  const [regUsername, setRegUsername] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirm, setRegConfirm] = useState('');
  const [showOptional, setShowOptional] = useState(false);
  const [regDisplayName, setRegDisplayName] = useState('');
  const [regFirstName, setRegFirstName] = useState('');
  const [regLastName, setRegLastName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regAvatarUrl, setRegAvatarUrl] = useState('');

  // Guest fields
  const [guestName, setGuestName] = useState('');
  const [roomInput, setRoomInput] = useState('');

  // Recovery token fields
  const [recoveryToken, setRecoveryToken] = useState('');
  const [recoveryNewPw, setRecoveryNewPw] = useState('');
  const [recoveryConfirmPw, setRecoveryConfirmPw] = useState('');

  const minPwLen = platformConfig?.registration.minPasswordLength ?? 8;
  const allowReg = platformConfig?.registration.allowRegistration ?? true;
  const allowGuest = platformConfig?.registration.allowGuestMode ?? true;
  const allowGoogle = platformConfig?.registration.allowOptionalGoogleOAuth ?? true;

  const strength = useMemo(() => getPasswordStrengthClient(regPassword, minPwLen), [regPassword, minPwLen]);

  const resetMessages = () => {
    setLocalError('');
    setLocalSuccess('');
    clearAuthError();
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    if (!username.trim() || !password) {
      setLocalError(isFa ? 'نام کاربری و رمزت رو بنویس تا بتونیم ادامه بدیم.' : 'Username and password are required.');
      return;
    }
    setBusy(true);
    const res = await loginLocal({
      username: username.trim(),
      password,
      rememberMe,
      mfaCode: mfaStep ? mfaCode.trim() : undefined,
    });
    setBusy(false);
    if (res.mfaRequired) {
      setMfaStep(true);
      if (res.error) setLocalError(res.error);
      return;
    }
    if (res.ok) {
      onClose();
      if (window.location.pathname === '/') {
        navigate('/dashboard');
      }
    } else if (res.error) {
      setLocalError(res.error);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    if (!regUsername.trim() || !regPassword || !regConfirm) {
      setLocalError(isFa ? 'نام کاربری، رمز و تکرارش رو پر کن.' : 'Username and password confirmation are required.');
      return;
    }
    if (regPassword !== regConfirm) {
      setLocalError(isFa ? 'رمز و تکرارش با هم نمی‌خونن؛ یه بار دیگه بنویس.' : 'Passwords do not match.');
      return;
    }
    setBusy(true);
    const res = await registerLocal({
      username: regUsername.trim(),
      password: regPassword,
      confirmPassword: regConfirm,
      displayName: regDisplayName.trim() || undefined,
      firstName: regFirstName.trim() || undefined,
      lastName: regLastName.trim() || undefined,
      email: regEmail.trim() || undefined,
      phone: regPhone.trim() || undefined,
      avatarUrl: regAvatarUrl.trim() || undefined,
      rememberMe: true,
    });
    setBusy(false);
    if (res.ok) {
      onClose();
      navigate('/dashboard');
    } else if (res.error) {
      setLocalError(res.error);
    }
  };

  const handleGuestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    setBusy(true);
    const res = await enterGuestMode(guestName.trim() || undefined);
    setBusy(false);
    if (!res.ok) {
      setLocalError(res.error || (isFa ? 'ورود به‌عنوان مهمان انجام نشد.' : 'Guest login failed.'));
      return;
    }
    const cleaned = roomInput.trim();
    onClose();
    if (cleaned) {
      const match = cleaned.match(/\/room\/([a-zA-Z0-9-]+.*)/);
      navigate(match ? `/room/${match[1]}` : `/room/${cleaned}`);
    }
  };

  const handleRecoverySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    if (!recoveryToken.trim() || !recoveryNewPw || recoveryNewPw !== recoveryConfirmPw) {
      setLocalError(isFa ? 'کد بازیابی و رمز جدید (دو بار، یکسان) لازمه.' : 'Valid token and matching passwords required.');
      return;
    }
    setBusy(true);
    try {
      const resp = await authFetch('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({
          token: recoveryToken.trim(),
          newPassword: recoveryNewPw,
          confirmPassword: recoveryConfirmPw,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setLocalError(data.error || 'Reset failed');
      } else {
        setLocalSuccess(isFa ? 'رمزت عوض شد! حالا می‌تونی وارد شی.' : 'Password reset complete. You can now sign in.');
        setTab('login');
        setRecoveryToken('');
        setRecoveryNewPw('');
        setRecoveryConfirmPw('');
      }
    } catch {
      setLocalError(isFa ? 'بازیابی رمز انجام نشد. دوباره امتحان کن.' : 'Password recovery failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleSignIn = async () => {
    resetMessages();
    setBusy(true);
    const ok = await signIn();
    setBusy(false);
    if (ok) {
      onClose();
      navigate('/dashboard');
    }
  };

  const shownError = localError || authError;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 z-50 bg-[var(--color-scrim)] flex items-center justify-center p-4 overflow-y-auto"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.98, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98, y: 8 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="w-full max-w-md border border-[var(--color-rule-strong)] bg-[var(--color-canvas)] rounded-[var(--radius-plate)] p-6 sm:p-7 pb-safe space-y-5 relative my-auto max-h-[92dvh] overflow-y-auto fv-palette-scroll"
          >
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="absolute top-4 end-4 h-9 w-9 rounded-[var(--radius-panel)] border border-[var(--color-rule)] inline-flex items-center justify-center hover:border-[var(--color-rule-strong)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="space-y-1">
              <div className="flex items-center gap-2.5">
                <VornLogoIcon size="sm" />
                <h2 className="text-lg font-bold">
                  {isFa ? 'خوش اومدی' : 'Account Access'}
                </h2>
                <span dir="ltr" className="font-vorn-wordmark text-3xl leading-none pt-1">
                  VornRoom
                </span>
              </div>
              <p className="text-xs text-[var(--color-muted)]">
                {isFa
                  ? 'با نام کاربری و رمز وارد شو، یه حساب تازه بساز، یا فقط یه سر بزن و مهمان باش.'
                  : 'Sign in with your username and password, create an account, or enter as a guest.'}
              </p>
            </div>

            {/* 3-Tab Switcher */}
            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-[var(--radius-panel)] border border-[var(--color-rule)]">
              <button
                type="button"
                onClick={() => {
                  resetMessages();
                  setMfaStep(false);
                  setTab('login');
                }}
                className={`h-9 rounded-[10px] text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                  tab === 'login' || tab === 'recovery'
                    ? 'bg-[var(--color-accent-soft)] text-[var(--color-ink)]'
                    : 'text-[var(--color-muted)] hover:text-[var(--color-ink)]'
                }`}
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>{isFa ? 'ورود' : 'Sign In'}</span>
              </button>

              {allowReg && (
                <button
                  type="button"
                  onClick={() => {
                    resetMessages();
                    setTab('register');
                  }}
                  className={`h-9 rounded-[10px] text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                    tab === 'register'
                      ? 'bg-[var(--color-accent-soft)] text-[var(--color-ink)]'
                      : 'text-[var(--color-muted)] hover:text-[var(--color-ink)]'
                  }`}
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>{isFa ? 'ثبت‌نام' : 'Register'}</span>
                </button>
              )}

              {allowGuest && (
                <button
                  type="button"
                  onClick={() => {
                    resetMessages();
                    setTab('guest');
                  }}
                  className={`h-9 rounded-[10px] text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                    tab === 'guest'
                      ? 'bg-[var(--color-accent-soft)] text-[var(--color-ink)]'
                      : 'text-[var(--color-muted)] hover:text-[var(--color-ink)]'
                  }`}
                >
                  <UserCheck className="w-3.5 h-3.5" />
                  <span>{isFa ? 'مهمان' : 'Guest'}</span>
                </button>
              )}
            </div>

            {shownError && (
              <div className="rounded-[14px] p-3 bg-rose-500/12 border border-rose-400/35 text-xs text-rose-700 dark:text-rose-200 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <div className="flex-1">{shownError}</div>
              </div>
            )}

            {localSuccess && (
              <div className="rounded-[14px] p-3 bg-emerald-500/12 border border-emerald-400/35 text-xs text-emerald-700 dark:text-emerald-200 flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <div className="flex-1">{localSuccess}</div>
              </div>
            )}

            {/* LOGIN TAB */}
            {tab === 'login' && (
              <form onSubmit={handleLoginSubmit} className="space-y-3.5">
                <div className="space-y-1">
                  <label className="text-xs font-medium">{isFa ? 'نام کاربری یا ایمیل' : 'Username or Email'}</label>
                  <input
                    required
                    autoComplete="username"
                    dir="ltr"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="username"
                    className="w-full h-11 px-3.5 rounded-[12px] vd-surface-input text-sm"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-medium">{isFa ? 'رمز عبور' : 'Password'}</label>
                  <div className="relative">
                    <input
                      required
                      type={showPw ? 'text' : 'password'}
                      autoComplete="current-password"
                      dir="ltr"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full h-11 px-3.5 pe-10 rounded-[12px] vd-surface-input text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPw((v) => !v)}
                      className="absolute end-2.5 top-1/2 -translate-y-1/2 text-[var(--color-muted)] cursor-pointer"
                      aria-label="Toggle password visibility"
                    >
                      {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {mfaStep && (
                  <div className="space-y-1 p-3 rounded-[14px] fv-glass-blue border border-[#935073]/40">
                    <label className="text-xs font-semibold flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-[#935073]" />
                      <span>{isFa ? 'کد تأیید دومرحله‌ای (۶ رقم)' : 'Two-Factor Code (6 digits)'}</span>
                    </label>
                    <input
                      required
                      dir="ltr"
                      maxLength={6}
                      value={mfaCode}
                      onChange={(e) => setMfaCode(e.target.value)}
                      placeholder="123456"
                      className="w-full h-10 px-3 rounded-[10px] vd-surface-input text-sm font-mono-tabular tracking-widest text-center"
                    />
                  </div>
                )}

                <div className="flex items-center justify-between text-xs">
                  <label className="inline-flex items-center gap-2 cursor-pointer text-[var(--color-muted)]">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      className="rounded accent-[#935073]"
                    />
                    <span>{isFa ? 'منو یادت بمونه' : 'Remember me'}</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      resetMessages();
                      setTab('recovery');
                    }}
                    className="text-[var(--fv-accent)] hover:underline cursor-pointer"
                  >
                    {isFa ? 'رمزم رو فراموش کردم' : 'Use recovery token'}
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full h-11 rounded-[14px] vd-btn-primary font-semibold text-sm inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  <LogIn className="w-4 h-4" />
                  <span>{busy ? (isFa ? 'یه لحظه…' : 'Signing in...') : isFa ? 'وارد شو' : 'Sign In'}</span>
                </button>

                {allowGoogle && (
                  <div className="pt-3 border-t border-[var(--fv-border)] space-y-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleGoogleSignIn}
                      className="w-full h-10 rounded-[12px] fv-solid-panel text-xs font-medium inline-flex items-center justify-center gap-2 hover:border-[var(--fv-accent)] cursor-pointer"
                    >
                      <span>{isFa ? 'یا با حساب گوگل وارد شو' : 'Optional: Continue with Google'}</span>
                    </button>
                  </div>
                )}
              </form>
            )}

            {/* REGISTER TAB */}
            {tab === 'register' && allowReg && (
              <form onSubmit={handleRegisterSubmit} className="space-y-3">
                <div className="space-y-1">
                  <label className="text-xs font-medium">{isFa ? 'نام کاربری (انگلیسی)' : 'Username (required)'}</label>
                  <input
                    required
                    dir="ltr"
                    autoComplete="username"
                    value={regUsername}
                    onChange={(e) => setRegUsername(e.target.value)}
                    placeholder="e.g. sara.mohammadi"
                    className="w-full h-10 px-3.5 rounded-[11px] vd-surface-input text-sm"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label className="text-xs font-medium">{isFa ? 'رمز عبور' : 'Password'}</label>
                    <input
                      required
                      type={showPw ? 'text' : 'password'}
                      autoComplete="new-password"
                      dir="ltr"
                      value={regPassword}
                      onChange={(e) => setRegPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full h-10 px-3 rounded-[11px] vd-surface-input text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium">{isFa ? 'تکرار رمز عبور' : 'Confirm Password'}</label>
                    <input
                      required
                      type={showPw ? 'text' : 'password'}
                      autoComplete="new-password"
                      dir="ltr"
                      value={regConfirm}
                      onChange={(e) => setRegConfirm(e.target.value)}
                      placeholder="••••••••"
                      className="w-full h-10 px-3 rounded-[11px] vd-surface-input text-sm"
                    />
                  </div>
                </div>

                {/* Password Strength Meter */}
                {regPassword.length > 0 && (
                  <div className="space-y-1">
                    <div className="grid grid-cols-4 gap-1 h-1.5">
                      {[1, 2, 3, 4].map((lvl) => (
                        <div
                          key={lvl}
                          className={`rounded-full transition-colors ${
                            strength.score >= lvl
                              ? strength.score >= 3
                                ? 'bg-emerald-500'
                                : strength.score === 2
                                  ? 'bg-amber-500'
                                  : 'bg-rose-500'
                              : 'bg-[var(--fv-border)]'
                          }`}
                        />
                      ))}
                    </div>
                    <div className="text-[11px] text-[var(--color-muted)] flex flex-wrap gap-2">
                      <span>{strength.hasMinLen ? '✓' : '○'} {isFa ? `حداقل ${minPwLen} کاراکتر` : `Min ${minPwLen} chars`}</span>
                      <span>{strength.hasLetter ? '✓' : '○'} {isFa ? 'حرف انگلیسی' : 'Letters'}</span>
                      <span>{strength.hasDigit ? '✓' : '○'} {isFa ? 'عدد' : 'Digit'}</span>
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => setShowOptional((v) => !v)}
                  className="text-xs text-[var(--fv-accent)] hover:underline cursor-pointer"
                >
                  {showOptional
                    ? isFa
                      ? 'جمعش کن'
                      : 'Hide optional details'
                    : isFa
                      ? '+ اسم، ایمیل یا موبایل هم اضافه کنم (اگه خواستی)'
                      : '+ Add display name, email, or phone (optional)'}
                </button>

                {showOptional && (
                  <div className="space-y-2.5 p-3 rounded-[14px] fv-solid-panel">
                    <input
                      value={regDisplayName}
                      onChange={(e) => setRegDisplayName(e.target.value)}
                      placeholder={isFa ? 'اسمی که بقیه می‌بینن (اگه خواستی)' : 'Display Name (optional)'}
                      className="w-full h-9 px-3 rounded-[10px] vd-surface-input text-xs"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        value={regFirstName}
                        onChange={(e) => setRegFirstName(e.target.value)}
                        placeholder={isFa ? 'نام' : 'First name'}
                        className="w-full h-9 px-3 rounded-[10px] vd-surface-input text-xs"
                      />
                      <input
                        value={regLastName}
                        onChange={(e) => setRegLastName(e.target.value)}
                        placeholder={isFa ? 'نام خانوادگی' : 'Last name'}
                        className="w-full h-9 px-3 rounded-[10px] vd-surface-input text-xs"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="email"
                        dir="ltr"
                        value={regEmail}
                        onChange={(e) => setRegEmail(e.target.value)}
                        placeholder="email@example.com"
                        className="w-full h-9 px-3 rounded-[10px] vd-surface-input text-xs"
                      />
                      <input
                        dir="ltr"
                        value={regPhone}
                        onChange={(e) => setRegPhone(e.target.value)}
                        placeholder="0912..."
                        className="w-full h-9 px-3 rounded-[10px] vd-surface-input text-xs"
                      />
                    </div>
                    <input
                      type="url"
                      dir="ltr"
                      value={regAvatarUrl}
                      onChange={(e) => setRegAvatarUrl(e.target.value)}
                      placeholder={isFa ? 'لینک عکس پروفایل (اگه خواستی)' : 'Avatar URL (optional)'}
                      className="w-full h-9 px-3 rounded-[10px] vd-surface-input text-xs"
                    />
                  </div>
                )}

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full h-11 rounded-[14px] vd-btn-primary font-semibold text-sm inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>{busy ? (isFa ? 'دارم حسابت رو می‌سازم…' : 'Creating account...') : isFa ? 'حسابم رو بساز' : 'Create Account'}</span>
                </button>
              </form>
            )}

            {/* GUEST TAB */}
            {tab === 'guest' && allowGuest && (
              <form onSubmit={handleGuestSubmit} className="space-y-3.5">
                <div className="rounded-[14px] p-3 fv-glass-blue text-xs text-[var(--color-muted)] leading-relaxed">
                  {isFa
                    ? 'بدون ثبت‌نام و برای ۴ ساعت می‌تونی مهمان باشی و تو کلاس‌ها شرکت کنی. فقط یادت باشه مهمان‌ها نمی‌تونن سازمان بسازن، کلاس مدیریت کنن یا پنل مدیریت رو ببینن.'
                    : 'Guest mode creates a temporary 4-hour visitor session without signup. Guests cannot create workspaces, manage billing, or access admin tools.'}
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-medium">{isFa ? 'می‌خوای چی صدات کنن؟ (اگه خواستی)' : 'Guest Display Name (optional)'}</label>
                  <input
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                    placeholder={isFa ? 'مثلاً: سارا' : 'e.g. Visitor'}
                    className="w-full h-10 px-3.5 rounded-[11px] vd-surface-input text-sm"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-medium">{isFa ? 'کد یا لینک کلاس (اگه داری)' : 'Room ID or Link (optional)'}</label>
                  <input
                    dir="ltr"
                    value={roomInput}
                    onChange={(e) => setRoomInput(e.target.value)}
                    placeholder={isFa ? 'خالی بذاری، فقط یه نشست مهمان باز می‌شه' : 'Leave blank to browse public pages as guest'}
                    className="w-full h-10 px-3.5 rounded-[11px] vd-surface-input text-xs"
                  />
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full h-11 rounded-[14px] vd-btn-primary font-semibold text-sm inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  <UserCheck className="w-4 h-4" />
                  <span>{busy ? (isFa ? 'یه لحظه…' : 'Entering...') : isFa ? 'به‌عنوان مهمان ادامه بده' : 'Continue as Guest'}</span>
                </button>
              </form>
            )}

            {/* RECOVERY TOKEN TAB */}
            {tab === 'recovery' && (
              <form onSubmit={handleRecoverySubmit} className="space-y-3">
                <div className="text-xs text-[var(--color-muted)]">
                  {isFa
                    ? 'کدی که مدیر پلتفرم بهت داده رو بزن و یه رمز تازه بذار.'
                    : 'Enter the one-time recovery token issued by an administrator and set a new password.'}
                </div>
                <input
                  required
                  dir="ltr"
                  value={recoveryToken}
                  onChange={(e) => setRecoveryToken(e.target.value)}
                  placeholder="VRC-..."
                  className="w-full h-10 px-3 rounded-[11px] vd-surface-input text-xs font-mono-tabular"
                />
                <input
                  required
                  type="password"
                  dir="ltr"
                  value={recoveryNewPw}
                  onChange={(e) => setRecoveryNewPw(e.target.value)}
                  placeholder={isFa ? 'رمز جدید' : 'New password'}
                  className="w-full h-10 px-3 rounded-[11px] vd-surface-input text-xs"
                />
                <input
                  required
                  type="password"
                  dir="ltr"
                  value={recoveryConfirmPw}
                  onChange={(e) => setRecoveryConfirmPw(e.target.value)}
                  placeholder={isFa ? 'تکرار رمز جدید' : 'Confirm new password'}
                  className="w-full h-10 px-3 rounded-[11px] vd-surface-input text-xs"
                />
                <div className="flex items-center gap-2">
                  <button
                    type="submit"
                    disabled={busy}
                    className="flex-1 h-10 rounded-[12px] vd-btn-primary text-xs font-semibold cursor-pointer"
                  >
                    {isFa ? 'رمز رو عوض کن' : 'Reset Password'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('login')}
                    className="h-10 px-4 rounded-[12px] fv-solid-panel text-xs cursor-pointer"
                  >
                    {isFa ? 'برگرد' : 'Back'}
                  </button>
                </div>
              </form>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export const SuperAdminBootstrapCard: React.FC<{ onCompleted?: () => void }> = ({ onCompleted }) => {
  const { locale, bootstrapSuperAdmin } = useApp();
  const isFa = locale === 'fa';
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState(isFa ? 'مدیر ارشد پلتفرم' : 'Platform Super Admin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [setupSecret, setSetupSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const strength = useMemo(() => getPasswordStrengthClient(password, 10), [password]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (password !== confirmPassword) {
      setError(isFa ? 'رمز و تکرارش با هم نمی‌خونن؛ یه بار دیگه بنویس.' : 'Passwords do not match.');
      return;
    }
    setBusy(true);
    const res = await bootstrapSuperAdmin({
      username: username.trim(),
      password,
      confirmPassword,
      displayName: displayName.trim() || undefined,
      email: email.trim() || undefined,
      setupSecret: setupSecret.trim() || undefined,
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.error || 'Bootstrap failed');
    } else {
      onCompleted?.();
    }
  };

  return (
    <div className="fv-glass w-full max-w-lg rounded-[28px] p-6 sm:p-8 space-y-5">
      <div className="flex items-center gap-3">
        <div className="w-11 h-11 rounded-[14px] bg-[#502D55] text-[#F8F4E9] flex items-center justify-center shrink-0">
          <Lock className="w-5 h-5" />
        </div>
        <div>
          <h1 className="text-xl font-bold">
            {isFa ? 'راه‌اندازی اولیه مدیر ارشد پلتفرم' : 'First-Time Super Admin Provisioning'}
          </h1>
          <p className="text-xs text-[var(--color-muted)]">
            {isFa
              ? 'این فرم فقط یک بار برای ایجاد نخستین SUPER_ADMIN فعال است و بلافاصله قفل می‌شود.'
              : 'One-time setup for the initial SUPER_ADMIN account. Permanently locks after creation.'}
          </p>
        </div>
      </div>

      {error && (
        <div className="rounded-[12px] p-3 bg-rose-500/12 border border-rose-400/35 text-xs text-rose-700 dark:text-rose-200">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="text-xs font-medium">{isFa ? 'نام کاربری مدیر ارشد' : 'Super Admin Username'}</label>
            <input
              required
              dir="ltr"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="superadmin"
              className="w-full h-10 px-3 rounded-[11px] vd-surface-input text-sm"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium">{isFa ? 'نام نمایشی' : 'Display Name'}</label>
            <input
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full h-10 px-3 rounded-[11px] vd-surface-input text-sm"
            />
          </div>
        </div>

        <div className="space-y-1">
          <label className="text-xs font-medium">{isFa ? 'ایمیل (اختیاری)' : 'Email (optional)'}</label>
          <input
            type="email"
            dir="ltr"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="admin@example.com"
            className="w-full h-10 px-3 rounded-[11px] vd-surface-input text-sm"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="text-xs font-medium">{isFa ? 'رمز عبور قوی (حداقل ۱۰ کاراکتر)' : 'Strong Password (min 10)'}</label>
            <input
              required
              type="password"
              dir="ltr"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full h-10 px-3 rounded-[11px] vd-surface-input text-sm"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium">{isFa ? 'تکرار رمز عبور' : 'Confirm Password'}</label>
            <input
              required
              type="password"
              dir="ltr"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full h-10 px-3 rounded-[11px] vd-surface-input text-sm"
            />
          </div>
        </div>

        <div className="grid grid-cols-4 gap-1 h-1.5">
          {[1, 2, 3, 4].map((lvl) => (
            <div
              key={lvl}
              className={`rounded-full ${
                strength.score >= lvl ? (strength.score >= 3 ? 'bg-emerald-500' : 'bg-amber-500') : 'bg-[var(--fv-border)]'
              }`}
            />
          ))}
        </div>

        <div className="space-y-1">
          <label className="text-xs font-medium text-[var(--color-muted)]">
            {isFa ? 'کد امنیتی BOOTSTRAP_SETUP_SECRET (فقط در صورت تنظیم در سرور)' : 'Setup Secret (if configured on server)'}
          </label>
          <input
            type="password"
            dir="ltr"
            value={setupSecret}
            onChange={(e) => setSetupSecret(e.target.value)}
            placeholder={isFa ? 'اختیاری مگر اینکه در محیط سرور تعریف شده باشد' : 'Optional unless set in server env'}
            className="w-full h-10 px-3 rounded-[11px] vd-surface-input text-xs"
          />
        </div>

        <button
          type="submit"
          disabled={busy}
          className="w-full h-11 rounded-[14px] vd-btn-primary font-semibold text-sm inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
        >
          <KeyRound className="w-4 h-4" />
          <span>{busy ? (isFa ? 'در حال ایجاد...' : 'Provisioning...') : isFa ? 'ایجاد حساب مدیر ارشد و ورود' : 'Create Super Admin & Continue'}</span>
        </button>
      </form>
    </div>
  );
};

export const WorkspaceOnboarding: React.FC = () => {
  const { locale, profile, refreshMe, signOut } = useApp();
  const isFa = locale === 'fa';
  const [workspaceType, setWorkspaceType] = useState<'personal' | 'institute'>('institute');
  const [orgName, setOrgName] = useState('');
  const [displayName, setDisplayName] = useState(profile?.displayName || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgName.trim()) return;
    setSaving(true);
    setError('');
    try {
      if (displayName.trim() && displayName.trim() !== profile?.displayName) {
        await authFetch('/api/me/preferences', {
          method: 'PATCH',
          body: JSON.stringify({ displayName: displayName.trim() }),
        });
      }
      const resp = await authFetch('/api/orgs', {
        method: 'POST',
        body: JSON.stringify({ name: orgName.trim(), workspaceType }),
      });
      if (!resp.ok) {
        const d = await resp.json().catch(() => ({}));
        throw new Error(d.error || 'Failed to create workspace');
      }
      await refreshMe();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to initialize workspace');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-[var(--fv-canvas)] flex items-center justify-center p-4 relative overflow-hidden isolate">
      <div className="pointer-events-none fixed inset-0 -z-10 overflow-hidden" aria-hidden="true">
        <div className="vd-orb-a absolute -top-20 start-1/4 w-96 h-96 rounded-full bg-[#935073]/25 blur-[120px]" />
        <div className="vd-orb-b absolute -bottom-24 end-1/4 w-96 h-96 rounded-full bg-[#F6DBC0]/45 dark:bg-[#502D55]/50 blur-[120px]" />
      </div>

      <motion.div
        initial={{ opacity: 0, y: 20, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.35 }}
        className="fv-glass w-full max-w-lg rounded-[28px] p-8 space-y-6"
      >
        <div className="flex items-center justify-between">
          <div className="space-y-2">
            <div className="flex items-center gap-2.5">
              <VornLogoIcon size="sm" />
              <span dir="ltr" className="font-vorn-wordmark text-3xl inline-block">
                VornRoom
              </span>
            </div>
            <h1 className="text-2xl font-bold">
              {isFa ? 'بیا یه فضای کاری بسازیم' : 'Set up your workspace'}
            </h1>
          </div>
          <button
            type="button"
            onClick={signOut}
            className="text-xs text-[var(--color-muted)] hover:text-[var(--fv-accent)] cursor-pointer"
          >
            {isFa ? 'خروج' : 'Sign out'}
          </button>
        </div>

        <p className="text-sm text-[var(--color-muted)]">
          {isFa
            ? 'کلاس‌ها، اعضا و فایل‌های هر فضا کاملاً از بقیه جداست.'
            : 'Members, sessions, attendance, and files stay isolated per workspace.'}
        </p>

        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="grid grid-cols-2 gap-3">
            <motion.button
              type="button"
              whileHover={{ y: -2 }}
              whileTap={{ scale: 0.98 }}
              onClick={() => setWorkspaceType('institute')}
              className={`p-4 rounded-[18px] border text-start space-y-2 cursor-pointer transition-all ${
                workspaceType === 'institute'
                  ? 'border-[#935073] dark:border-[#F6DBC0]/60 fv-glass-blue ring-1 ring-[#935073]/40'
                  : 'border-[var(--fv-border)] fv-solid-panel'
              }`}
            >
              <Building2 className="w-5 h-5 text-[#935073] dark:text-[#F6DBC0]" />
              <div className="font-semibold text-sm">{isFa ? 'آموزشگاه یا تیم' : 'Training Institute'}</div>
              <div className="text-xs text-[var(--color-muted)]">
                {isFa ? 'چند مدرس، مدیریت اعضا و نقش‌ها' : 'Multi-instructor & custom RBAC'}
              </div>
            </motion.button>

            <motion.button
              type="button"
              whileHover={{ y: -2 }}
              whileTap={{ scale: 0.98 }}
              onClick={() => setWorkspaceType('personal')}
              className={`p-4 rounded-[18px] border text-start space-y-2 cursor-pointer transition-all ${
                workspaceType === 'personal'
                  ? 'border-[#935073] dark:border-[#F6DBC0]/60 fv-glass-blue ring-1 ring-[#935073]/40'
                  : 'border-[var(--fv-border)] fv-solid-panel'
              }`}
            >
              <User className="w-5 h-5 text-[#502D55] dark:text-[#F6DBC0]" />
              <div className="font-semibold text-sm">{isFa ? 'مدرس مستقل' : 'Personal Educator'}</div>
              <div className="text-xs text-[var(--color-muted)]">
                {isFa ? 'خودت و کلاست؛ سریع و بی‌دردسر' : 'Fast-start solo classes'}
              </div>
            </motion.button>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium">
              {isFa ? 'اسمت تو کلاس‌ها' : 'Your display name'}
            </label>
            <input
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder={isFa ? 'مثلاً: سارا محمدی' : 'e.g. Dr. Sara Mohammadi'}
              className="w-full h-11 px-4 rounded-[12px] vd-surface-input text-sm"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium">
              {workspaceType === 'institute'
                ? isFa
                  ? 'اسم آموزشگاه یا مؤسسه'
                  : 'Institute name'
                : isFa
                  ? 'اسم فضای کاری‌ت'
                  : 'Workspace title'}
            </label>
            <input
              required
              value={orgName}
              onChange={(e) => setOrgName(e.target.value)}
              placeholder={
                workspaceType === 'institute'
                  ? isFa
                    ? 'مثلاً: آکادمی علوم داده'
                    : 'e.g. Tehran Data Academy'
                  : isFa
                    ? 'مثلاً: کلاس ریاضی'
                    : 'e.g. Karimi Physics Studio'
              }
              className="w-full h-11 px-4 rounded-[12px] vd-surface-input text-sm"
            />
          </div>

          {error && <div className="text-xs text-rose-500">{error}</div>}

          <motion.button
            type="submit"
            disabled={saving}
            whileHover={{ scale: 1.01 }}
            whileTap={{ scale: 0.98 }}
            className="w-full h-12 rounded-[14px] vd-btn-primary font-semibold text-sm inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>{saving ? (isFa ? 'دارم می‌سازم…' : 'Creating...') : isFa ? 'بساز و برو تو' : 'Create & Continue'}</span>
          </motion.button>
        </form>
      </motion.div>
    </div>
  );
};
