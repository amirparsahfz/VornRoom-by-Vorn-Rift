import React, { useEffect, useState } from 'react';
import {
  KeyRound,
  LogOut,
  Monitor,
  Shield,
  Trash2,
  User,
  UserX,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { authFetch } from '../lib/authClient.ts';
import { formatDateTime } from '../shared/i18n.ts';
import type { UserSessionRecord } from '../shared/types.ts';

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

  if (!open || !profile) return null;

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
      setMsg(isFa ? 'پروفایلت ذخیره شد.' : 'Profile updated.');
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
      setMsg(isFa ? 'نام کاربری‌ت عوض شد.' : 'Username updated.');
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
      setErr(isFa ? 'رمز جدید و تکرارش با هم نمی‌خونن.' : 'Passwords do not match.');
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
      setMsg(isFa ? 'رمزت عوض شد.' : 'Password changed.');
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
      setMsg(isFa ? 'تأیید دومرحله‌ای روشن شد. امنیتت بیشتر شد!' : 'MFA enabled.');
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
      setMsg(isFa ? 'تأیید دومرحله‌ای خاموش شد.' : 'MFA disabled.');
    } else {
      setErr(data.error || 'Disable failed');
    }
  };

  const handleRevokeSession = async (id: string) => {
    clearAlerts();
    const resp = await authFetch(`/api/auth/sessions/${id}`, { method: 'DELETE' });
    if (resp.ok) {
      setSessions((prev) => prev.filter((s) => s.id !== id));
    }
  };

  const handleDeactivate = async () => {
    clearAlerts();
    const resp = await authFetch('/api/auth/deactivate', {
      method: 'POST',
      body: JSON.stringify({ password: dangerPassword }),
    });
    const data = await resp.json();
    if (!resp.ok) {
      setErr(data.error || 'Deactivation failed');
      return;
    }
    onClose();
    await signOut();
  };

  const handleDeleteAccount = async () => {
    clearAlerts();
    const resp = await authFetch('/api/auth/account', {
      method: 'DELETE',
      body: JSON.stringify({ password: dangerPassword }),
    });
    const data = await resp.json();
    if (!resp.ok) {
      setErr(data.error || 'Account deletion failed');
      return;
    }
    onClose();
    await signOut();
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#160A1A]/65 backdrop-blur-md flex items-center justify-center p-4">
      <div className="fv-glass w-full max-w-2xl rounded-[28px] p-6 pb-safe space-y-5 max-h-[90dvh] overflow-y-auto fv-palette-scroll relative">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute top-4 end-4 h-9 w-9 rounded-[11px] fv-solid-panel inline-flex items-center justify-center cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-[14px] bg-[#502D55] text-[#F8F4E9] flex items-center justify-center font-bold">
            {(profile.displayName || profile.username || 'V').slice(0, 1).toUpperCase()}
          </div>
          <div>
            <h2 className="text-lg font-bold">{isFa ? 'تنظیمات حساب' : 'Account Settings'}</h2>
            <div className="text-xs text-[var(--fv-muted)] font-mono-tabular">
              @{profile.username || profile.uid} · {profile.platformRole}
            </div>
          </div>
        </div>

        {isGuest ? (
          <div className="p-4 rounded-[16px] fv-glass-blue text-sm space-y-3">
            <p>{isFa ? 'الان مهمانی و حسابت موقتیه. برای مدیریت پروفایل و رمز، یه حساب دائمی بساز.' : 'You are browsing with a temporary guest session.'}</p>
            <button type="button" onClick={() => { onClose(); void signOut(); }} className="h-10 px-4 rounded-[12px] vd-btn-primary text-xs font-semibold cursor-pointer">
              {isFa ? 'خروج از حالت مهمان' : 'Exit Guest Session'}
            </button>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap gap-1.5 p-1 rounded-[14px] fv-solid-panel">
              {[
                { id: 'profile', icon: User, label: isFa ? 'پروفایل' : 'Profile' },
                { id: 'security', icon: Shield, label: isFa ? 'امنیت و رمز' : 'Security' },
                { id: 'sessions', icon: Monitor, label: isFa ? 'نشست‌های فعال' : 'Sessions' },
                { id: 'danger', icon: UserX, label: isFa ? 'وضعیت حساب' : 'Account' },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      clearAlerts();
                      setTab(item.id as typeof tab);
                    }}
                    className={`h-9 px-3 rounded-[10px] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                      tab === item.id
                        ? 'bg-[#502D55] dark:bg-[#935073] text-[#F8F4E9]'
                        : 'text-[var(--fv-muted)] hover:text-[var(--fv-ink)]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>

            {profile.mustChangePassword && (
              <div className="p-3 rounded-[12px] bg-amber-500/15 border border-amber-400/40 text-xs text-amber-800 dark:text-amber-200">
                {isFa
                  ? 'مدیر پلتفرم خواسته رمزت رو عوض کنی. از بخش «امنیت و رمز» یه رمز تازه بذار.'
                  : 'An administrator requires you to change your password in the Security tab.'}
              </div>
            )}

            {msg && <div className="p-3 rounded-[12px] bg-emerald-500/12 border border-emerald-400/35 text-xs text-emerald-700 dark:text-emerald-200">{msg}</div>}
            {err && <div className="p-3 rounded-[12px] bg-rose-500/12 border border-rose-400/35 text-xs text-rose-700 dark:text-rose-200">{err}</div>}

            {tab === 'profile' && (
              <form onSubmit={handleSaveProfile} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-medium">{isFa ? 'اسمی که بقیه می‌بینن' : 'Display Name'}</label>
                    <input
                      required
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      className="w-full h-10 px-3 rounded-[11px] vd-surface-input text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium">{isFa ? 'ایمیل (اگه خواستی)' : 'Email (optional)'}</label>
                    <input
                      type="email"
                      dir="ltr"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full h-10 px-3 rounded-[11px] vd-surface-input text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium">{isFa ? 'نام' : 'First Name'}</label>
                    <input value={firstName} onChange={(e) => setFirstName(e.target.value)} className="w-full h-10 px-3 rounded-[11px] vd-surface-input text-sm" />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium">{isFa ? 'نام خانوادگی' : 'Last Name'}</label>
                    <input value={lastName} onChange={(e) => setLastName(e.target.value)} className="w-full h-10 px-3 rounded-[11px] vd-surface-input text-sm" />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium">{isFa ? 'شماره تماس (اگه خواستی)' : 'Phone'}</label>
                    <input dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} className="w-full h-10 px-3 rounded-[11px] vd-surface-input text-sm" />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium">{isFa ? 'لینک آواتار' : 'Avatar URL'}</label>
                    <input dir="ltr" type="url" value={avatarUrl} onChange={(e) => setAvatarUrl(e.target.value)} className="w-full h-10 px-3 rounded-[11px] vd-surface-input text-sm" />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 pt-1">
                  <div className="space-y-1">
                    <label className="text-xs font-medium">{isFa ? 'زبان رابط' : 'Language'}</label>
                    <select value={locale} onChange={(e) => setLocale(e.target.value as 'fa' | 'en')} className="w-full h-10 px-3 rounded-[11px] vd-surface-input text-xs">
                      <option value="fa">فارسی (RTL)</option>
                      <option value="en">English (LTR)</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium">{isFa ? 'ظاهر' : 'Theme'}</label>
                    <select value={theme} onChange={(e) => setTheme(e.target.value as 'light' | 'dark' | 'system')} className="w-full h-10 px-3 rounded-[11px] vd-surface-input text-xs">
                      <option value="system">{isFa ? 'مثل دستگاهم' : 'System'}</option>
                      <option value="light">{isFa ? 'روشن' : 'Light'}</option>
                      <option value="dark">{isFa ? 'تاریک' : 'Dark'}</option>
                    </select>
                  </div>
                </div>

                <button type="submit" disabled={busy} className="h-10 px-5 rounded-[12px] vd-btn-primary text-xs font-semibold cursor-pointer">
                  {isFa ? 'ذخیره‌ی پروفایل' : 'Save Profile'}
                </button>
              </form>
            )}

            {tab === 'security' && (
              <div className="space-y-5">
                <form onSubmit={handleChangeUsername} className="p-4 rounded-[16px] fv-solid-panel space-y-3">
                  <div className="text-xs font-bold">{isFa ? 'تغییر نام کاربری' : 'Change Username'}</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input required dir="ltr" value={newUsername} onChange={(e) => setNewUsername(e.target.value)} placeholder="new_username" className="h-10 px-3 rounded-[10px] vd-surface-input text-xs" />
                    <input type="password" dir="ltr" value={usernameCurrentPw} onChange={(e) => setUsernameCurrentPw(e.target.value)} placeholder={isFa ? 'رمز عبور فعلی' : 'Current password'} className="h-10 px-3 rounded-[10px] vd-surface-input text-xs" />
                  </div>
                  <button type="submit" disabled={busy} className="h-9 px-4 rounded-[10px] fv-glass-blue text-xs font-semibold cursor-pointer">
                    {isFa ? 'به‌روزرسانی نام کاربری' : 'Update Username'}
                  </button>
                </form>

                <form onSubmit={handleChangePassword} className="p-4 rounded-[16px] fv-solid-panel space-y-3">
                  <div className="text-xs font-bold flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>{isFa ? 'تغییر رمز عبور' : 'Change Password'}</span>
                  </div>
                  <input type="password" dir="ltr" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} placeholder={isFa ? 'رمز عبور فعلی' : 'Current password'} className="w-full h-10 px-3 rounded-[10px] vd-surface-input text-xs" />
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input required type="password" dir="ltr" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder={isFa ? 'رمز عبور جدید' : 'New password'} className="h-10 px-3 rounded-[10px] vd-surface-input text-xs" />
                    <input required type="password" dir="ltr" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} placeholder={isFa ? 'تکرار رمز جدید' : 'Confirm password'} className="h-10 px-3 rounded-[10px] vd-surface-input text-xs" />
                  </div>
                  <button type="submit" disabled={busy} className="h-9 px-4 rounded-[10px] vd-btn-primary text-xs font-semibold cursor-pointer">
                    {isFa ? 'رمز جدید رو ذخیره کن' : 'Update Password'}
                  </button>
                </form>

                <div className="p-4 rounded-[16px] fv-solid-panel space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="text-xs font-bold">{isFa ? 'احراز هویت دو مرحله‌ای (TOTP MFA)' : 'Two-Factor Authentication (TOTP)'}</div>
                    <span className="text-[11px] font-medium">
                      {profile.mfaEnabled ? (isFa ? 'فعال' : 'Enabled') : isFa ? 'غیرفعال' : 'Disabled'}
                    </span>
                  </div>
                  {!profile.mfaEnabled ? (
                    mfaSetupSecret ? (
                      <form onSubmit={handleVerifyMfa} className="space-y-2.5 text-xs">
                        <div className="p-2.5 rounded-[10px] fv-glass-blue font-mono-tabular break-all">
                          <div>Secret: {mfaSetupSecret}</div>
                          <div className="text-[10px] text-[var(--fv-muted)] mt-1">{mfaOtpUri}</div>
                        </div>
                        <div className="flex gap-2">
                          <input required dir="ltr" maxLength={6} value={mfaCode} onChange={(e) => setMfaCode(e.target.value)} placeholder="6-digit OTP" className="flex-1 h-9 px-3 rounded-[10px] vd-surface-input font-mono-tabular" />
                          <button type="submit" className="h-9 px-4 rounded-[10px] vd-btn-primary font-semibold cursor-pointer">{isFa ? 'تایید و فعال‌سازی' : 'Verify'}</button>
                        </div>
                      </form>
                    ) : (
                      <button type="button" onClick={handleStartMfa} className="h-9 px-4 rounded-[10px] fv-glass-blue text-xs font-semibold cursor-pointer">
                        {isFa ? 'راه‌اندازی TOTP Authenticator' : 'Set up TOTP MFA'}
                      </button>
                    )
                  ) : (
                    <form onSubmit={handleDisableMfa} className="flex gap-2">
                      <input type="password" dir="ltr" value={mfaDisablePw} onChange={(e) => setMfaDisablePw(e.target.value)} placeholder={isFa ? 'رمز عبور برای غیرفعال‌سازی' : 'Current password'} className="flex-1 h-9 px-3 rounded-[10px] vd-surface-input text-xs" />
                      <button type="submit" className="h-9 px-4 rounded-[10px] bg-rose-600 text-white text-xs font-semibold cursor-pointer">{isFa ? 'غیرفعال‌سازی' : 'Disable'}</button>
                    </form>
                  )}
                </div>
              </div>
            )}

            {tab === 'sessions' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold">{isFa ? 'دستگاه‌ها و نشست‌های فعال' : 'Active Devices & Sessions'}</span>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      void signOutAll();
                    }}
                    className="h-8 px-3 rounded-[10px] bg-rose-600 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>{isFa ? 'خروج از همه دستگاه‌ها' : 'Log out all devices'}</span>
                  </button>
                </div>
                <div className="space-y-2">
                  {sessions.map((s) => (
                    <div key={s.id} className="p-3 rounded-[14px] fv-solid-panel flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <div className="font-medium truncate">
                          {s.userAgent || (isFa ? 'مرورگر وب' : 'Web Browser')} {s.isCurrent ? (isFa ? '(نشست فعلی)' : '(Current)') : ''}
                        </div>
                        <div className="text-[11px] text-[var(--fv-muted)] font-mono-tabular">
                          {s.ipAddress || '-'} · {formatDateTime(s.lastActiveAt, locale)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRevokeSession(s.id)}
                        className="h-8 px-3 rounded-[9px] fv-glass-blue text-xs cursor-pointer shrink-0"
                      >
                        {isFa ? 'لغو' : 'Revoke'}
                      </button>
                    </div>
                  ))}
                  {sessions.length === 0 && (
                    <div className="text-xs text-[var(--fv-muted)] py-4 text-center">
                      {isFa ? 'هیچ نشست فعالی نیست.' : 'No active sessions found.'}
                    </div>
                  )}
                </div>
              </div>
            )}

            {tab === 'danger' && (
              <div className="space-y-4 p-4 rounded-[16px] border border-rose-400/35 bg-rose-500/8">
                <div className="text-xs text-[var(--fv-muted)]">
                  {isFa
                    ? 'برای غیرفعال کردن موقت یا حذف دائمی حساب، رمز فعلیت رو وارد کن.'
                    : 'Enter your current password to deactivate or permanently delete your account.'}
                </div>
                <input
                  type="password"
                  dir="ltr"
                  value={dangerPassword}
                  onChange={(e) => setDangerPassword(e.target.value)}
                  placeholder={isFa ? 'رمز عبور تایید' : 'Confirm password'}
                  className="w-full h-10 px-3 rounded-[11px] vd-surface-input text-xs"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleDeactivate}
                    className="h-10 px-4 rounded-[11px] bg-amber-600 text-white text-xs font-semibold cursor-pointer"
                  >
                    {isFa ? 'غیرفعال‌سازی موقت حساب' : 'Deactivate Account'}
                  </button>
                  <button
                    type="button"
                    onClick={handleDeleteAccount}
                    className="h-10 px-4 rounded-[11px] bg-rose-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{isFa ? 'حذف و ناشناس‌سازی دائمی' : 'Delete Account Permanently'}</span>
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
