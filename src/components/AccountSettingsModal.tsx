import React, { useEffect, useState } from 'react';
import { KeyRound, LogOut, Monitor, Shield, Trash2, User, UserX } from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { authFetch } from '../lib/authClient.ts';
import { formatDateTime } from '../shared/i18n.ts';
import type { UserSessionRecord } from '../shared/types.ts';
import { Button } from './ui/Button.tsx';
import { SegmentedControl } from './ui/DataDisplay.tsx';
import { FormField, Input, PasswordInput, Select } from './ui/FormControls.tsx';
import { AlertBanner, ConfirmDialog, Modal } from './ui/Overlay.tsx';
import { Avatar, Card, StatusBadge } from './ui/Surface.tsx';

interface AccountSettingsModalProps {
  open: boolean;
  onClose: () => void;
}

export const AccountSettingsModal: React.FC<AccountSettingsModalProps> = ({ open, onClose }) => {
  const { locale, setLocale, theme, setTheme, profile, isGuest, refreshMe, signOut, signOutAll } = useApp();
  const isFa = locale === 'fa';

  const [tab, setTab] = useState<'profile' | 'security' | 'sessions' | 'danger'>('profile');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  // Profile fields
  const [displayName, setDisplayName] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');

  // Username & password fields
  const [newUsername, setNewUsername] = useState('');
  const [usernameCurrentPw, setUsernameCurrentPw] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  // MFA
  const [mfaSetupSecret, setMfaSetupSecret] = useState('');
  const [mfaOtpUri, setMfaOtpUri] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [mfaDisablePw, setMfaDisablePw] = useState('');

  // Sessions
  const [sessions, setSessions] = useState<UserSessionRecord[]>([]);

  // Danger zone
  const [dangerPassword, setDangerPassword] = useState('');
  const [confirmAction, setConfirmAction] = useState<'deactivate' | 'delete' | null>(null);

  useEffect(() => {
    if (!open || !profile) return;
    setDisplayName(profile.displayName || '');
    setFirstName(profile.firstName || '');
    setLastName(profile.lastName || '');
    setEmail(profile.email || '');
    setPhone(profile.phone || '');
    setAvatarUrl(profile.avatarUrl || '');
    setNewUsername(profile.username || '');
    setMsg('');
    setErr('');
    if (!isGuest) {
      void authFetch('/api/auth/sessions')
        .then((r) => (r.ok ? r.json() : { sessions: [] }))
        .then((d) => setSessions(d.sessions || []))
        .catch(() => {});
    }
  }, [open, profile, isGuest]);

  if (!profile) return null;

  const clearAlerts = () => {
    setMsg('');
    setErr('');
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    clearAlerts();
    setBusy(true);
    try {
      const resp = await authFetch('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          displayName,
          firstName,
          lastName,
          email,
          phone,
          avatarUrl,
          preferredLocale: locale,
          preferredTheme: theme,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Update failed');
      await refreshMe();
      setMsg(isFa ? 'پروفایل با موفقیت ذخیره شد.' : 'Profile updated.');
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Failed');
    } finally {
      setBusy(false);
    }
  };

  const handleChangeUsername = async (e: React.FormEvent) => {
    e.preventDefault();
    clearAlerts();
    setBusy(true);
    try {
      const resp = await authFetch('/api/auth/username', {
        method: 'PATCH',
        body: JSON.stringify({ username: newUsername, currentPassword: usernameCurrentPw }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Username update failed');
      await refreshMe();
      setUsernameCurrentPw('');
      setMsg(isFa ? 'نام کاربری تغییر یافت.' : 'Username updated.');
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Failed');
    } finally {
      setBusy(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    clearAlerts();
    if (newPassword !== confirmPassword) {
      setErr(isFa ? 'رمز جدید و تکرار آن یکسان نیستند.' : 'Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      const resp = await authFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword, confirmPassword }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Password update failed');
      await refreshMe();
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setMsg(isFa ? 'رمز عبور تغییر یافت.' : 'Password changed.');
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Failed');
    } finally {
      setBusy(false);
    }
  };

  const handleStartMfa = async () => {
    clearAlerts();
    const resp = await authFetch('/api/auth/mfa/setup', { method: 'POST' });
    const data = await resp.json();
    if (resp.ok) {
      setMfaSetupSecret(data.secret);
      setMfaOtpUri(data.otpauthUri);
    } else {
      setErr(data.error || 'MFA setup failed');
    }
  };

  const handleVerifyMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    clearAlerts();
    const resp = await authFetch('/api/auth/mfa/verify', {
      method: 'POST',
      body: JSON.stringify({ code: mfaCode }),
    });
    const data = await resp.json();
    if (resp.ok) {
      setMfaSetupSecret('');
      setMfaOtpUri('');
      setMfaCode('');
      await refreshMe();
      setMsg(isFa ? 'تأیید دومرحله‌ای فعال شد.' : 'MFA enabled.');
    } else {
      setErr(data.error || 'Verification failed');
    }
  };

  const handleDisableMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    clearAlerts();
    const resp = await authFetch('/api/auth/mfa/disable', {
      method: 'POST',
      body: JSON.stringify({ currentPassword: mfaDisablePw }),
    });
    const data = await resp.json();
    if (resp.ok) {
      setMfaDisablePw('');
      await refreshMe();
      setMsg(isFa ? 'تأیید دومرحله‌ای غیرفعال شد.' : 'MFA disabled.');
    } else {
      setErr(data.error || 'Disable failed');
    }
  };

  const handleRevokeSession = async (id: string) => {
    clearAlerts();
    const resp = await authFetch(`/api/auth/sessions/${id}`, { method: 'DELETE' });
    if (resp.ok) setSessions((prev) => prev.filter((s) => s.id !== id));
  };

  const handleDeactivate = async () => {
    clearAlerts();
    setBusy(true);
    try {
      const resp = await authFetch('/api/auth/deactivate', {
        method: 'POST',
        body: JSON.stringify({ password: dangerPassword }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setErr(data.error || 'Deactivation failed');
        setConfirmAction(null);
        return;
      }
      setConfirmAction(null);
      onClose();
      await signOut();
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteAccount = async () => {
    clearAlerts();
    setBusy(true);
    try {
      const resp = await authFetch('/api/auth/account', {
        method: 'DELETE',
        body: JSON.stringify({ password: dangerPassword }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setErr(data.error || 'Account deletion failed');
        setConfirmAction(null);
        return;
      }
      setConfirmAction(null);
      onClose();
      await signOut();
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        size="lg"
        closeLabel={isFa ? 'بستن' : 'Close'}
        title={
          <div className="flex items-center gap-3">
            <Avatar name={profile.displayName || profile.username || 'V'} src={profile.avatarUrl} size="md" />
            <div>
              <div>{isFa ? 'تنظیمات حساب کاربری' : 'Account Settings'}</div>
              <div className="text-xs font-normal text-[var(--vr-muted)] font-mono-tabular">
                @{profile.username || profile.uid} · {profile.platformRole}
              </div>
            </div>
          </div>
        }
      >
        <div className="space-y-4">
          {isGuest ? (
            <Card padding="md" variant="subtle" className="space-y-3">
              <p className="text-sm text-[var(--vr-ink)]">
                {isFa
                  ? 'شما با نشست موقت مهمان وارد شده‌اید. برای مدیریت پروفایل و رمز، حساب دائمی بسازید.'
                  : 'You are browsing with a temporary guest session.'}
              </p>
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  onClose();
                  void signOut();
                }}
              >
                {isFa ? 'خروج از حالت مهمان' : 'Exit Guest Session'}
              </Button>
            </Card>
          ) : (
            <>
              <SegmentedControl
                value={tab}
                onChange={(v) => {
                  clearAlerts();
                  setTab(v);
                }}
                options={[
                  { value: 'profile', icon: <User className="w-3.5 h-3.5" />, label: isFa ? 'پروفایل' : 'Profile' },
                  { value: 'security', icon: <Shield className="w-3.5 h-3.5" />, label: isFa ? 'امنیت و رمز' : 'Security' },
                  { value: 'sessions', icon: <Monitor className="w-3.5 h-3.5" />, label: isFa ? 'نشست‌ها' : 'Sessions' },
                  { value: 'danger', icon: <UserX className="w-3.5 h-3.5" />, label: isFa ? 'وضعیت حساب' : 'Account' },
                ]}
              />

              {profile.mustChangePassword && (
                <AlertBanner tone="warning">
                  {isFa
                    ? 'مدیر پلتفرم تغییر رمز عبور را برای حساب شما الزامی کرده است.'
                    : 'An administrator requires you to change your password in Security.'}
                </AlertBanner>
              )}

              {msg && <AlertBanner tone="success">{msg}</AlertBanner>}
              {err && <AlertBanner tone="danger">{err}</AlertBanner>}

              {tab === 'profile' && (
                <form onSubmit={handleSaveProfile} className="space-y-3.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <FormField label={isFa ? 'نام نمایشی' : 'Display Name'} required>
                      <Input required value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
                    </FormField>
                    <FormField label={isFa ? 'ایمیل' : 'Email'}>
                      <Input type="email" dir="ltr" value={email} onChange={(e) => setEmail(e.target.value)} />
                    </FormField>
                    <FormField label={isFa ? 'نام' : 'First Name'}>
                      <Input value={firstName} onChange={(e) => setFirstName(e.target.value)} />
                    </FormField>
                    <FormField label={isFa ? 'نام خانوادگی' : 'Last Name'}>
                      <Input value={lastName} onChange={(e) => setLastName(e.target.value)} />
                    </FormField>
                    <FormField label={isFa ? 'شماره تماس' : 'Phone'}>
                      <Input dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} />
                    </FormField>
                    <FormField label={isFa ? 'لینک آواتار' : 'Avatar URL'}>
                      <Input dir="ltr" type="url" value={avatarUrl} onChange={(e) => setAvatarUrl(e.target.value)} />
                    </FormField>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <FormField label={isFa ? 'زبان رابط' : 'Language'}>
                      <Select value={locale} onChange={(e) => setLocale(e.target.value as 'fa' | 'en')}>
                        <option value="fa">فارسی (RTL)</option>
                        <option value="en">English (LTR)</option>
                      </Select>
                    </FormField>
                    <FormField label={isFa ? 'پوسته' : 'Theme'}>
                      <Select value={theme} onChange={(e) => setTheme(e.target.value as 'light' | 'dark' | 'system')}>
                        <option value="system">{isFa ? 'سیستم' : 'System'}</option>
                        <option value="light">{isFa ? 'روشن' : 'Light'}</option>
                        <option value="dark">{isFa ? 'تاریک' : 'Dark'}</option>
                      </Select>
                    </FormField>
                  </div>

                  <Button type="submit" variant="primary" size="md" loading={busy} className="w-full sm:w-auto">
                    {isFa ? 'ذخیره‌ی پروفایل' : 'Save Profile'}
                  </Button>
                </form>
              )}

              {tab === 'security' && (
                <div className="space-y-4">
                  <Card padding="md" variant="subtle">
                    <form onSubmit={handleChangeUsername} className="space-y-3">
                      <div className="text-xs font-bold text-[var(--vr-ink)]">{isFa ? 'تغییر نام کاربری' : 'Change Username'}</div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <Input inputSize="sm" required dir="ltr" value={newUsername} onChange={(e) => setNewUsername(e.target.value)} placeholder="new_username" />
                        <PasswordInput inputSize="sm" dir="ltr" value={usernameCurrentPw} onChange={(e) => setUsernameCurrentPw(e.target.value)} placeholder={isFa ? 'رمز فعلی' : 'Current password'} />
                      </div>
                      <Button type="submit" variant="secondary" size="sm" loading={busy}>
                        {isFa ? 'به‌روزرسانی نام کاربری' : 'Update Username'}
                      </Button>
                    </form>
                  </Card>

                  <Card padding="md" variant="subtle">
                    <form onSubmit={handleChangePassword} className="space-y-3">
                      <div className="text-xs font-bold flex items-center gap-1.5 text-[var(--vr-ink)]">
                        <KeyRound className="w-3.5 h-3.5" />
                        <span>{isFa ? 'تغییر رمز عبور' : 'Change Password'}</span>
                      </div>
                      <PasswordInput inputSize="sm" dir="ltr" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} placeholder={isFa ? 'رمز عبور فعلی' : 'Current password'} />
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <PasswordInput inputSize="sm" required dir="ltr" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder={isFa ? 'رمز جدید' : 'New password'} />
                        <PasswordInput inputSize="sm" required dir="ltr" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} placeholder={isFa ? 'تکرار رمز جدید' : 'Confirm password'} />
                      </div>
                      <Button type="submit" variant="primary" size="sm" loading={busy}>
                        {isFa ? 'ذخیره‌ی رمز جدید' : 'Update Password'}
                      </Button>
                    </form>
                  </Card>

                  <Card padding="md" variant="subtle" className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[var(--vr-ink)]">
                        {isFa ? 'احراز هویت دو مرحله‌ای (TOTP)' : 'Two-Factor Authentication (TOTP)'}
                      </span>
                      <StatusBadge tone={profile.mfaEnabled ? 'success' : 'neutral'}>
                        {profile.mfaEnabled ? (isFa ? 'فعال' : 'Enabled') : isFa ? 'غیرفعال' : 'Disabled'}
                      </StatusBadge>
                    </div>
                    {!profile.mfaEnabled ? (
                      mfaSetupSecret ? (
                        <form onSubmit={handleVerifyMfa} className="space-y-2.5 text-xs">
                          <div className="p-2.5 rounded-[var(--vr-radius-sm)] bg-[var(--vr-surface)] border border-[var(--vr-border)] font-mono-tabular break-all">
                            <div>Secret: {mfaSetupSecret}</div>
                            <div className="text-[11px] text-[var(--vr-muted)] mt-1">{mfaOtpUri}</div>
                          </div>
                          <div className="flex flex-col sm:flex-row gap-2">
                            <Input inputSize="sm" required dir="ltr" maxLength={6} value={mfaCode} onChange={(e) => setMfaCode(e.target.value)} placeholder="6-digit OTP" className="font-mono-tabular flex-1" />
                            <Button type="submit" variant="primary" size="sm">{isFa ? 'تایید و فعال‌سازی' : 'Verify'}</Button>
                          </div>
                        </form>
                      ) : (
                        <Button variant="secondary" size="sm" onClick={() => void handleStartMfa()}>
                          {isFa ? 'راه‌اندازی TOTP Authenticator' : 'Set up TOTP MFA'}
                        </Button>
                      )
                    ) : (
                      <form onSubmit={handleDisableMfa} className="flex flex-col sm:flex-row gap-2">
                        <PasswordInput inputSize="sm" dir="ltr" value={mfaDisablePw} onChange={(e) => setMfaDisablePw(e.target.value)} placeholder={isFa ? 'رمز فعلی' : 'Current password'} className="flex-1" />
                        <Button type="submit" variant="destructive" size="sm">{isFa ? 'غیرفعال‌سازی' : 'Disable'}</Button>
                      </form>
                    )}
                  </Card>
                </div>
              )}

              {tab === 'sessions' && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--vr-ink)]">
                      {isFa ? 'دستگاه‌ها و نشست‌های فعال' : 'Active Devices & Sessions'}
                    </span>
                    <Button
                      variant="destructive"
                      size="sm"
                      leftIcon={<LogOut className="w-3.5 h-3.5" />}
                      onClick={() => {
                        onClose();
                        void signOutAll();
                      }}
                    >
                      {isFa ? 'خروج از همه دستگاه‌ها' : 'Log out all devices'}
                    </Button>
                  </div>
                  <div className="space-y-2">
                    {sessions.map((s) => (
                      <Card key={s.id} padding="sm" className="flex items-center justify-between gap-3 text-xs">
                        <div className="min-w-0">
                          <div className="font-medium truncate text-[var(--vr-ink)]">
                            {s.userAgent || (isFa ? 'مرورگر وب' : 'Web Browser')}{' '}
                            {s.isCurrent && <StatusBadge tone="primary">{isFa ? 'فعلی' : 'Current'}</StatusBadge>}
                          </div>
                          <div className="text-[11px] text-[var(--vr-muted)] font-mono-tabular mt-0.5">
                            {s.ipAddress || '-'} · {formatDateTime(s.lastActiveAt, locale)}
                          </div>
                        </div>
                        <Button variant="secondary" size="sm" onClick={() => void handleRevokeSession(s.id)}>
                          {isFa ? 'لغو' : 'Revoke'}
                        </Button>
                      </Card>
                    ))}
                    {sessions.length === 0 && (
                      <div className="text-xs text-[var(--vr-muted)] py-4 text-center">
                        {isFa ? 'نشست فعالی ثبت نشده است.' : 'No active sessions found.'}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {tab === 'danger' && (
                <Card padding="md" className="space-y-4 border-[var(--vr-danger)]/35 bg-[var(--vr-danger-soft)]">
                  <p className="text-xs text-[var(--vr-ink)] leading-relaxed">
                    {isFa
                      ? 'برای غیرفعال‌سازی موقت یا حذف دائمی حساب، رمز عبور فعلی خود را وارد کنید.'
                      : 'Enter your current password to deactivate or permanently delete your account.'}
                  </p>
                  <PasswordInput
                    inputSize="sm"
                    dir="ltr"
                    value={dangerPassword}
                    onChange={(e) => setDangerPassword(e.target.value)}
                    placeholder={isFa ? 'رمز عبور تایید' : 'Confirm password'}
                  />
                  <div className="flex flex-wrap gap-2">
                    <Button variant="secondary" size="sm" onClick={() => setConfirmAction('deactivate')}>
                      {isFa ? 'غیرفعال‌سازی موقت' : 'Deactivate Account'}
                    </Button>
                    <Button variant="destructive" size="sm" leftIcon={<Trash2 className="w-3.5 h-3.5" />} onClick={() => setConfirmAction('delete')}>
                      {isFa ? 'حذف دائمی حساب' : 'Delete Account Permanently'}
                    </Button>
                  </div>
                </Card>
              )}
            </>
          )}
        </div>
      </Modal>

      <ConfirmDialog
        open={confirmAction !== null}
        onClose={() => setConfirmAction(null)}
        onConfirm={() => (confirmAction === 'delete' ? void handleDeleteAccount() : void handleDeactivate())}
        busy={busy}
        title={
          confirmAction === 'delete'
            ? isFa
              ? 'حذف دائمی حساب کاربری؟'
              : 'Permanently delete account?'
            : isFa
              ? 'غیرفعال‌سازی موقت حساب؟'
              : 'Deactivate account?'
        }
        description={
          confirmAction === 'delete'
            ? isFa
              ? 'این عملیات غیرقابل بازگشت است و اطلاعات حساب شما ناشناس‌سازی می‌شود.'
              : 'This action cannot be undone and anonymizes your account records.'
            : isFa
              ? 'حساب شما موقتاً غیرفعال می‌شود و از نشست فعلی خارج خواهید شد.'
              : 'Your account will be suspended and signed out immediately.'
        }
        confirmLabel={confirmAction === 'delete' ? (isFa ? 'حذف دائمی' : 'Delete Permanently') : isFa ? 'غیرفعال کن' : 'Deactivate'}
        cancelLabel={isFa ? 'انصراف' : 'Cancel'}
      />
    </>
  );
};
