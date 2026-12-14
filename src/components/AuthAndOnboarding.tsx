import React, { useMemo, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  KeyRound,
  Lock,
  LogIn,
  ShieldCheck,
  User,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { authFetch } from '../lib/authClient.ts';
import { VornLogoIcon } from './VornLogoIcon.tsx';
import { Button } from './ui/Button.tsx';
import { SegmentedControl } from './ui/DataDisplay.tsx';
import { Checkbox, FormField, Input, PasswordInput } from './ui/FormControls.tsx';
import { AlertBanner, Modal } from './ui/Overlay.tsx';
import { Card } from './ui/Surface.tsx';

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
  return {
    score: Math.min(4, score),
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

  React.useEffect(() => {
    if (tab === 'register' && !allowReg) setTab('login');
  }, [tab, allowReg]);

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
      setLocalError(isFa ? 'نام کاربری و رمز عبور را وارد کن.' : 'Username and password are required.');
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
      if (window.location.pathname === '/') navigate('/dashboard');
    } else if (res.error) {
      setLocalError(res.error);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    if (!regUsername.trim() || !regPassword || !regConfirm) {
      setLocalError(isFa ? 'نام کاربری، رمز عبور و تکرار آن را وارد کن.' : 'Username and password confirmation are required.');
      return;
    }
    if (regPassword !== regConfirm) {
      setLocalError(isFa ? 'رمز عبور و تکرار آن یکسان نیستند.' : 'Passwords do not match.');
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
      setLocalError(isFa ? 'کد بازیابی و دو رمز یکسان لازم است.' : 'Valid token and matching passwords required.');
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
        setLocalSuccess(isFa ? 'رمزت عوض شد! حالا وارد شو.' : 'Password reset complete. You can now sign in.');
        setTab('login');
        setRecoveryToken('');
        setRecoveryNewPw('');
        setRecoveryConfirmPw('');
      }
    } catch {
      setLocalError(isFa ? 'بازیابی رمز انجام نشد.' : 'Password recovery failed.');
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

  const tabs: { value: 'login' | 'register' | 'guest'; label: string; icon: React.ReactNode }[] = [
    { value: 'login', label: isFa ? 'ورود' : 'Sign In', icon: <LogIn className="w-3.5 h-3.5" /> },
    ...(allowReg ? [{ value: 'register' as const, label: isFa ? 'ثبت‌نام' : 'Register', icon: <UserPlus className="w-3.5 h-3.5" /> }] : []),
    ...(allowGuest ? [{ value: 'guest' as const, label: isFa ? 'مهمان' : 'Guest', icon: <UserCheck className="w-3.5 h-3.5" /> }] : []),
  ];

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="sm"
      closeLabel={isFa ? 'بستن' : 'Close'}
      title={
        <span className="inline-flex items-center gap-2.5">
          <VornLogoIcon size="xs" />
          <span>{isFa ? 'حساب کاربری VornRoom' : 'VornRoom Account'}</span>
        </span>
      }
      description={
        isFa
          ? 'با نام کاربری وارد شو، حساب تازه بساز، یا به‌عنوان مهمان ادامه بده.'
          : 'Sign in with your username, create an account, or enter as a guest.'
      }
    >
      <div className="space-y-4">
        <SegmentedControl
          fullWidth
          value={tab === 'recovery' ? 'login' : tab}
          onChange={(next) => {
            resetMessages();
            setMfaStep(false);
            setTab(next);
          }}
          options={tabs}
        />

        {shownError && <AlertBanner tone="danger">{shownError}</AlertBanner>}
        {localSuccess && <AlertBanner tone="success">{localSuccess}</AlertBanner>}

        {tab === 'login' && (
          <form onSubmit={handleLoginSubmit} className="space-y-3.5">
            <FormField label={isFa ? 'نام کاربری یا ایمیل' : 'Username or Email'} required>
              <Input
                required
                autoComplete="username"
                dir="ltr"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="username"
              />
            </FormField>

            <FormField label={isFa ? 'رمز عبور' : 'Password'} required>
              <PasswordInput
                required
                autoComplete="current-password"
                dir="ltr"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
              />
            </FormField>

            {mfaStep && (
              <Card padding="sm" variant="subtle" className="space-y-2">
                <div className="text-xs font-semibold flex items-center gap-1.5 text-[var(--vr-ink)]">
                  <ShieldCheck className="w-4 h-4 text-[var(--vr-accent)]" />
                  <span>{isFa ? 'کد تأیید دومرحله‌ای (۶ رقم)' : 'Two-Factor Code (6 digits)'}</span>
                </div>
                <Input
                  required
                  dir="ltr"
                  maxLength={6}
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value)}
                  placeholder="123456"
                  className="font-mono-tabular tracking-widest text-center"
                />
              </Card>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <Checkbox
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                label={isFa ? 'منو به خاطر بسپار' : 'Remember me'}
              />
              <button
                type="button"
                onClick={() => {
                  resetMessages();
                  setTab('recovery');
                }}
                className="text-xs font-medium text-[var(--vr-primary)] dark:text-[var(--vr-peach)] hover:underline cursor-pointer py-1"
              >
                {isFa ? 'بازیابی با کد یک‌بارمصرف' : 'Use recovery token'}
              </button>
            </div>

            <Button type="submit" variant="primary" size="lg" loading={busy} leftIcon={<LogIn className="w-4 h-4" />} className="w-full">
              {isFa ? 'ورود به حساب' : 'Sign In'}
            </Button>

            {allowGoogle && (
              <div className="pt-3 border-t border-[var(--vr-border)]">
                <Button type="button" variant="secondary" size="md" disabled={busy} onClick={handleGoogleSignIn} className="w-full">
                  {isFa ? 'ادامه با حساب گوگل' : 'Continue with Google'}
                </Button>
              </div>
            )}
          </form>
        )}

        {tab === 'register' && allowReg && (
          <form onSubmit={handleRegisterSubmit} className="space-y-3">
            <FormField label={isFa ? 'نام کاربری (انگلیسی)' : 'Username'} required>
              <Input
                required
                dir="ltr"
                autoComplete="username"
                value={regUsername}
                onChange={(e) => setRegUsername(e.target.value)}
                placeholder="e.g. sara.mohammadi"
              />
            </FormField>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <FormField label={isFa ? 'رمز عبور' : 'Password'} required>
                <PasswordInput
                  required
                  autoComplete="new-password"
                  dir="ltr"
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                  placeholder="••••••••"
                />
              </FormField>
              <FormField label={isFa ? 'تکرار رمز' : 'Confirm Password'} required>
                <PasswordInput
                  required
                  autoComplete="new-password"
                  dir="ltr"
                  value={regConfirm}
                  onChange={(e) => setRegConfirm(e.target.value)}
                  placeholder="••••••••"
                />
              </FormField>
            </div>

            {regPassword.length > 0 && (
              <div className="space-y-1">
                <div className="grid grid-cols-4 gap-1 h-1.5">
                  {[1, 2, 3, 4].map((lvl) => (
                    <div
                      key={lvl}
                      className={`rounded-full ${
                        strength.score >= lvl
                          ? strength.score >= 3
                            ? 'bg-[var(--vr-success)]'
                            : strength.score === 2
                              ? 'bg-[var(--vr-warning)]'
                              : 'bg-[var(--vr-danger)]'
                          : 'bg-[var(--vr-border)]'
                      }`}
                    />
                  ))}
                </div>
                <div className="text-[11px] text-[var(--vr-muted)] flex flex-wrap gap-3">
                  <span>{strength.hasMinLen ? '✓' : '○'} {isFa ? `حداقل ${minPwLen} کاراکتر` : `Min ${minPwLen} chars`}</span>
                  <span>{strength.hasLetter ? '✓' : '○'} {isFa ? 'حرف انگلیسی' : 'Letters'}</span>
                  <span>{strength.hasDigit ? '✓' : '○'} {isFa ? 'عدد' : 'Digit'}</span>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowOptional((v) => !v)}
              className="text-xs font-medium text-[var(--vr-primary)] dark:text-[var(--vr-peach)] hover:underline cursor-pointer"
            >
              {showOptional
                ? isFa
                  ? 'بستن اطلاعات تکمیلی'
                  : 'Hide optional details'
                : isFa
                  ? '+ افزودن نام، ایمیل یا موبایل (اختیاری)'
                  : '+ Add display name, email, or phone (optional)'}
            </button>

            {showOptional && (
              <Card padding="sm" variant="subtle" className="space-y-2.5">
                <Input
                  inputSize="sm"
                  value={regDisplayName}
                  onChange={(e) => setRegDisplayName(e.target.value)}
                  placeholder={isFa ? 'نام نمایشی' : 'Display name'}
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <Input
                    inputSize="sm"
                    value={regFirstName}
                    onChange={(e) => setRegFirstName(e.target.value)}
                    placeholder={isFa ? 'نام' : 'First name'}
                  />
                  <Input
                    inputSize="sm"
                    value={regLastName}
                    onChange={(e) => setRegLastName(e.target.value)}
                    placeholder={isFa ? 'نام خانوادگی' : 'Last name'}
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <Input
                    inputSize="sm"
                    type="email"
                    dir="ltr"
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                    placeholder="email@example.com"
                  />
                  <Input
                    inputSize="sm"
                    dir="ltr"
                    value={regPhone}
                    onChange={(e) => setRegPhone(e.target.value)}
                    placeholder="0912..."
                  />
                </div>
                <Input
                  inputSize="sm"
                  type="url"
                  dir="ltr"
                  value={regAvatarUrl}
                  onChange={(e) => setRegAvatarUrl(e.target.value)}
                  placeholder={isFa ? 'لینک آواتار (اختیاری)' : 'Avatar URL (optional)'}
                />
              </Card>
            )}

            <Button type="submit" variant="primary" size="lg" loading={busy} leftIcon={<UserPlus className="w-4 h-4" />} className="w-full">
              {isFa ? 'ایجاد حساب' : 'Create Account'}
            </Button>
          </form>
        )}

        {tab === 'guest' && allowGuest && (
          <form onSubmit={handleGuestSubmit} className="space-y-3.5">
            <AlertBanner tone="info">
              {isFa
                ? 'حالت مهمان نشست موقت ۴ ساعته می‌سازد و برای شرکت سریع در کلاس بدون ثبت‌نام است.'
                : 'Guest mode creates a temporary 4-hour session for joining classes without signup.'}
            </AlertBanner>
            <FormField label={isFa ? 'نام نمایشی (اختیاری)' : 'Guest Display Name (optional)'}>
              <Input
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                placeholder={isFa ? 'مثلاً: سارا' : 'e.g. Visitor'}
              />
            </FormField>
            <FormField label={isFa ? 'کد یا لینک اتاق (اختیاری)' : 'Room ID or Link (optional)'}>
              <Input
                dir="ltr"
                value={roomInput}
                onChange={(e) => setRoomInput(e.target.value)}
                placeholder={isFa ? 'خالی بماند تا فقط نشست مهمان باز شود' : 'Leave blank to browse'}
              />
            </FormField>
            <Button type="submit" variant="primary" size="lg" loading={busy} leftIcon={<UserCheck className="w-4 h-4" />} className="w-full">
              {isFa ? 'ادامه به‌عنوان مهمان' : 'Continue as Guest'}
            </Button>
          </form>
        )}

        {tab === 'recovery' && (
          <form onSubmit={handleRecoverySubmit} className="space-y-3">
            <p className="text-xs text-[var(--vr-muted)]">
              {isFa
                ? 'توکن بازیابی یک‌بارمصرف صادرشده توسط مدیر پلتفرم را وارد کن و رمز جدید بگذار.'
                : 'Enter the one-time recovery token issued by an administrator and set a new password.'}
            </p>
            <Input
              required
              dir="ltr"
              value={recoveryToken}
              onChange={(e) => setRecoveryToken(e.target.value)}
              placeholder="VRC-..."
              className="font-mono-tabular"
            />
            <PasswordInput
              required
              dir="ltr"
              value={recoveryNewPw}
              onChange={(e) => setRecoveryNewPw(e.target.value)}
              placeholder={isFa ? 'رمز جدید' : 'New password'}
            />
            <PasswordInput
              required
              dir="ltr"
              value={recoveryConfirmPw}
              onChange={(e) => setRecoveryConfirmPw(e.target.value)}
              placeholder={isFa ? 'تکرار رمز جدید' : 'Confirm new password'}
            />
            <div className="flex items-center gap-2">
              <Button type="submit" variant="primary" size="md" loading={busy} className="flex-1">
                {isFa ? 'تغییر رمز عبور' : 'Reset Password'}
              </Button>
              <Button type="button" variant="secondary" size="md" onClick={() => setTab('login')}>
                {isFa ? 'بازگشت' : 'Back'}
              </Button>
            </div>
          </form>
        )}
      </div>
    </Modal>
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
      setError(isFa ? 'رمز و تکرار آن یکسان نیستند.' : 'Passwords do not match.');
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
    if (!res.ok) setError(res.error || 'Bootstrap failed');
    else onCompleted?.();
  };

  return (
    <Card variant="elevated" padding="lg" className="w-full max-w-lg space-y-5">
      <div className="flex items-center gap-3">
        <div className="w-11 h-11 rounded-[var(--vr-radius-md)] bg-[var(--vr-primary)] text-white flex items-center justify-center shrink-0">
          <Lock className="w-5 h-5" />
        </div>
        <div>
          <h1 className="text-lg sm:text-xl font-bold text-[var(--vr-ink)]">
            {isFa ? 'راه‌اندازی اولیه مدیر ارشد پلتفرم' : 'First-Time Super Admin Provisioning'}
          </h1>
          <p className="text-xs text-[var(--vr-muted)]">
            {isFa
              ? 'این فرم فقط یک بار برای ایجاد نخستین SUPER_ADMIN فعال است و بلافاصله قفل می‌شود.'
              : 'One-time setup for the initial SUPER_ADMIN account. Permanently locks after creation.'}
          </p>
        </div>
      </div>

      {error && <AlertBanner tone="danger">{error}</AlertBanner>}

      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <FormField label={isFa ? 'نام کاربری مدیر ارشد' : 'Super Admin Username'} required>
            <Input required dir="ltr" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="superadmin" />
          </FormField>
          <FormField label={isFa ? 'نام نمایشی' : 'Display Name'}>
            <Input value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
          </FormField>
        </div>

        <FormField label={isFa ? 'ایمیل (اختیاری)' : 'Email (optional)'}>
          <Input type="email" dir="ltr" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="admin@example.com" />
        </FormField>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <FormField label={isFa ? 'رمز عبور قوی (حداقل ۱۰)' : 'Strong Password (min 10)'} required>
            <PasswordInput required dir="ltr" value={password} onChange={(e) => setPassword(e.target.value)} />
          </FormField>
          <FormField label={isFa ? 'تکرار رمز عبور' : 'Confirm Password'} required>
            <PasswordInput required dir="ltr" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} />
          </FormField>
        </div>

        <div className="grid grid-cols-4 gap-1 h-1.5">
          {[1, 2, 3, 4].map((lvl) => (
            <div
              key={lvl}
              className={`rounded-full ${
                strength.score >= lvl
                  ? strength.score >= 3
                    ? 'bg-[var(--vr-success)]'
                    : 'bg-[var(--vr-warning)]'
                  : 'bg-[var(--vr-border)]'
              }`}
            />
          ))}
        </div>

        <FormField label={isFa ? 'کد امنیتی BOOTSTRAP_SETUP_SECRET (در صورت تنظیم)' : 'Setup Secret (if configured)'}>
          <PasswordInput
            dir="ltr"
            value={setupSecret}
            onChange={(e) => setSetupSecret(e.target.value)}
            placeholder={isFa ? 'اختیاری مگر اینکه در سرور تنظیم شده باشد' : 'Optional unless configured on server'}
          />
        </FormField>

        <Button type="submit" variant="primary" size="lg" loading={busy} leftIcon={<KeyRound className="w-4 h-4" />} className="w-full">
          {isFa ? 'ایجاد حساب مدیر ارشد و ورود' : 'Create Super Admin & Continue'}
        </Button>
      </form>
    </Card>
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
    <div className="entry-view min-h-[100dvh] bg-[var(--vr-bg)] flex items-center justify-center p-4 pt-safe pb-safe">
      <Card variant="elevated" padding="lg" className="w-full max-w-lg space-y-6">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-2">
            <div className="flex items-center gap-2.5">
              <VornLogoIcon size="sm" />
              <span dir="ltr" className="font-vorn-wordmark text-3xl leading-none">
                VornRoom
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-[var(--vr-ink)]">
              {isFa ? 'بیا یه فضای کاری بسازیم' : 'Set up your workspace'}
            </h1>
          </div>
          <Button variant="ghost" size="sm" onClick={() => void signOut()}>
            {isFa ? 'خروج' : 'Sign out'}
          </Button>
        </div>

        <p className="text-xs sm:text-sm text-[var(--vr-muted)]">
          {isFa
            ? 'کلاس‌ها، اعضا و فایل‌های هر فضای کاری کاملاً ایزوله هستند.'
            : 'Members, sessions, attendance, and files stay isolated per workspace.'}
        </p>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setWorkspaceType('institute')}
              className={`p-4 rounded-[var(--vr-radius-lg)] border text-start space-y-1.5 cursor-pointer transition-colors ${
                workspaceType === 'institute'
                  ? 'border-[var(--vr-primary)] bg-[var(--vr-primary-soft)]'
                  : 'border-[var(--vr-border)] bg-[var(--vr-surface)] hover:bg-[var(--vr-surface-subtle)]'
              }`}
            >
              <Building2 className="w-5 h-5 text-[var(--vr-primary)] dark:text-[var(--vr-peach)]" />
              <div className="font-semibold text-sm text-[var(--vr-ink)]">{isFa ? 'آموزشگاه یا تیم' : 'Training Institute'}</div>
              <div className="text-xs text-[var(--vr-muted)]">
                {isFa ? 'چند مدرس، مدیریت اعضا و نقش‌ها' : 'Multi-instructor & custom RBAC'}
              </div>
            </button>

            <button
              type="button"
              onClick={() => setWorkspaceType('personal')}
              className={`p-4 rounded-[var(--vr-radius-lg)] border text-start space-y-1.5 cursor-pointer transition-colors ${
                workspaceType === 'personal'
                  ? 'border-[var(--vr-primary)] bg-[var(--vr-primary-soft)]'
                  : 'border-[var(--vr-border)] bg-[var(--vr-surface)] hover:bg-[var(--vr-surface-subtle)]'
              }`}
            >
              <User className="w-5 h-5 text-[var(--vr-accent)]" />
              <div className="font-semibold text-sm text-[var(--vr-ink)]">{isFa ? 'مدرس مستقل' : 'Personal Educator'}</div>
              <div className="text-xs text-[var(--vr-muted)]">
                {isFa ? 'شروع سریع برای کلاس‌های فردی' : 'Fast-start solo classes'}
              </div>
            </button>
          </div>

          <FormField label={isFa ? 'نام نمایشی شما در کلاس‌ها' : 'Your display name'} required>
            <Input
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder={isFa ? 'مثلاً: سارا محمدی' : 'e.g. Dr. Sara Mohammadi'}
            />
          </FormField>

          <FormField
            label={
              workspaceType === 'institute'
                ? isFa
                  ? 'نام آموزشگاه یا سازمان'
                  : 'Institute name'
                : isFa
                  ? 'عنوان فضای کاری'
                  : 'Workspace title'
            }
            required
          >
            <Input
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
            />
          </FormField>

          {error && <AlertBanner tone="danger">{error}</AlertBanner>}

          <Button type="submit" variant="primary" size="lg" loading={saving} leftIcon={<CheckCircle2 className="w-4 h-4" />} className="w-full">
            {isFa ? 'ایجاد فضا و ورود به داشبورد' : 'Create & Continue'}
          </Button>
        </form>
      </Card>
    </div>
  );
};
