import React, { useState } from 'react';
import { Pencil, Plus } from 'lucide-react';
import {
  ALL_PLATFORM_PERMISSIONS,
  PERMISSION_GROUPS,
  PLATFORM_PERMISSIONS,
  PLATFORM_ROLE_DEFINITIONS,
} from '../../shared/capabilities.ts';
import { formatNumber, type Locale } from '../../shared/i18n.ts';
import { authFetch } from '../../lib/authClient.ts';
import {
  AlertBanner,
  Button,
  Card,
  Checkbox,
  ConfirmDialog,
  EmptyState,
  FilterBar,
  FormField,
  Input,
  Modal,
  PageHeader,
  SearchInput,
  Select,
  StatusBadge,
  TableWrapper,
  Textarea,
} from '../ui/index.ts';

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

export interface UsersModuleProps {
  usersList: any[];
  currentUserId: number;
  locale: Locale;
  hasPerm: (perm: string) => boolean;
  userRoleFilter: string;
  onUserRoleFilterChange: (v: string) => void;
  userStatusFilter: string;
  onUserStatusFilterChange: (v: string) => void;
  includeGuests: boolean;
  onIncludeGuestsChange: (v: boolean) => void;
  onReload: () => Promise<void>;
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}

export const UsersModule: React.FC<UsersModuleProps> = ({
  usersList,
  currentUserId,
  locale,
  hasPerm,
  userRoleFilter,
  onUserRoleFilterChange,
  userStatusFilter,
  onUserStatusFilterChange,
  includeGuests,
  onIncludeGuestsChange,
  onReload,
  onSuccess,
  onError,
}) => {
  const isFa = locale === 'fa';
  const [selectedUserIds, setSelectedUserIds] = useState<number[]>([]);
  const [recoveryTokenResult, setRecoveryTokenResult] = useState<{ username: string; token: string } | null>(null);
  const [showCreateUser, setShowCreateUser] = useState(false);
  const [newUserForm, setNewUserForm] = useState({
    username: '',
    password: '',
    displayName: '',
    email: '',
    platformRole: 'PARTICIPANT',
  });
  const [editingUser, setEditingUser] = useState<any | null>(null);
  const [suspendTarget, setSuspendTarget] = useState<any | null>(null);

  const canUpdate = hasPerm(PLATFORM_PERMISSIONS.USERS_UPDATE);
  const canSuspend = hasPerm(PLATFORM_PERMISSIONS.USERS_SUSPEND);
  const canCreate = hasPerm(PLATFORM_PERMISSIONS.USERS_CREATE);

  const confirmSuspendToggle = async () => {
    if (!suspendTarget) return;
    const ep = suspendTarget.status === 'active' ? 'suspend' : 'reactivate';
    await authFetch(`/api/admin/users/${suspendTarget.id}/${ep}`, { method: 'POST' });
    setSuspendTarget(null);
    await onReload();
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title={isFa ? 'مدیریت سراسری کاربران' : 'Global User Management'}
        actions={
          canCreate && (
            <Button variant="primary" size="sm" leftIcon={<Plus className="w-3.5 h-3.5" />} onClick={() => setShowCreateUser(true)}>
              {isFa ? 'افزودن کاربر' : 'Create User'}
            </Button>
          )
        }
      />

      <FilterBar className="text-xs">
        <Select selectSize="sm" value={userRoleFilter} onChange={(e) => onUserRoleFilterChange(e.target.value)} className="w-full sm:w-44">
          <option value="">{isFa ? 'همه نقش‌ها' : 'All Roles'}</option>
          {PLATFORM_ROLE_DEFINITIONS.map((r) => (
            <option key={r.key} value={r.key}>
              {isFa ? r.nameFa : r.nameEn}
            </option>
          ))}
        </Select>

        <Select selectSize="sm" value={userStatusFilter} onChange={(e) => onUserStatusFilterChange(e.target.value)} className="w-full sm:w-44">
          <option value="">{isFa ? 'همه وضعیت‌ها' : 'All Statuses'}</option>
          <option value="active">{isFa ? 'فعال' : 'Active'}</option>
          <option value="suspended">{isFa ? 'معلق' : 'Suspended'}</option>
          <option value="deactivated">{isFa ? 'غیرفعال' : 'Deactivated'}</option>
        </Select>

        <Checkbox
          checked={includeGuests}
          onChange={(e) => onIncludeGuestsChange(e.target.checked)}
          label={isFa ? 'نمایش مهمان‌ها' : 'Include Guests'}
        />

        {selectedUserIds.length > 0 && canUpdate && (
          <div className="flex flex-wrap items-center gap-1.5 sm:ms-auto">
            <span className="tabular-nums font-semibold text-[var(--vr-ink)]">
              {selectedUserIds.length} {isFa ? 'انتخاب‌شده' : 'selected'}:
            </span>
            {['suspend', 'reactivate', 'force_logout'].map((act) => (
              <Button
                key={act}
                variant="secondary"
                size="xs"
                onClick={async () => {
                  await authFetch('/api/admin/users/bulk', {
                    method: 'POST',
                    body: JSON.stringify({ userIds: selectedUserIds, action: act }),
                  });
                  setSelectedUserIds([]);
                  await onReload();
                  onSuccess(isFa ? 'عملیات گروهی انجام شد.' : 'Bulk action applied.');
                }}
              >
                {act}
              </Button>
            ))}
          </div>
        )}
      </FilterBar>

      {recoveryTokenResult && (
        <AlertBanner tone="warning" onDismiss={() => setRecoveryTokenResult(null)}>
          <div className="space-y-1">
            <div className="font-bold">
              {isFa
                ? `توکن یک‌بارمصرف بازیابی رمز برای ${recoveryTokenResult.username}:`
                : `One-time recovery token for ${recoveryTokenResult.username}:`}
            </div>
            <div className="font-mono-tabular select-all break-all">{recoveryTokenResult.token}</div>
          </div>
        </AlertBanner>
      )}

      {usersList.length === 0 ? (
        <EmptyState title={isFa ? 'کاربری یافت نشد' : 'No users found'} className="py-8" />
      ) : (
        <>
          <div className="md:hidden space-y-3">
            {usersList.map((u) => (
              <Card key={u.id} padding="md" className="space-y-2.5 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <label className="flex items-start gap-2.5 min-w-0 cursor-pointer">
                    <input
                      type="checkbox"
                      className="mt-1 shrink-0 accent-[var(--vr-primary)]"
                      checked={selectedUserIds.includes(u.id)}
                      onChange={(e) =>
                        setSelectedUserIds((prev) =>
                          e.target.checked ? [...prev, u.id] : prev.filter((x) => x !== u.id),
                        )
                      }
                    />
                    <div className="min-w-0">
                      <div className="font-bold text-sm text-[var(--vr-ink)] truncate">{u.displayName}</div>
                      <div className="text-[11px] text-[var(--vr-muted)] font-mono-tabular truncate">
                        @{u.username || u.uid} {u.email ? `· ${u.email}` : ''}
                      </div>
                    </div>
                  </label>
                  <StatusBadge tone={u.status === 'active' ? 'success' : 'danger'}>{u.status}</StatusBadge>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--vr-muted)] tabular-nums">
                  <span>
                    {u.platformRole}
                    {u.mfaEnabled ? ' · MFA' : ''}
                  </span>
                  <span>
                    {u.organizations?.length || 0} orgs · {u.activeSessionsCount || 0} active
                  </span>
                </div>

                <div className="flex flex-wrap gap-1.5 pt-1">
                  {canUpdate && (
                    <>
                      <Button variant="secondary" size="xs" onClick={() => setEditingUser(u)}>
                        {isFa ? 'ویرایش' : 'Edit'}
                      </Button>
                      <Button
                        variant="secondary"
                        size="xs"
                        onClick={async () => {
                          const r = await authFetch(`/api/admin/users/${u.id}/recovery-token`, { method: 'POST' });
                          if (r.ok) {
                            const d = await r.json();
                            setRecoveryTokenResult({ username: u.username || u.uid, token: d.recoveryToken });
                          }
                        }}
                      >
                        {isFa ? 'توکن بازیابی' : 'Reset Token'}
                      </Button>
                      <Button
                        variant="secondary"
                        size="xs"
                        onClick={async () => {
                          await authFetch(`/api/admin/users/${u.id}/force-logout`, { method: 'POST' });
                          await onReload();
                          onSuccess(isFa ? 'همه نشست‌های کاربر لغو شد.' : 'User sessions revoked.');
                        }}
                      >
                        {isFa ? 'خروج اجباری' : 'Force Logout'}
                      </Button>
                    </>
                  )}
                  {canSuspend && u.id !== currentUserId && (
                    <Button
                      variant={u.status === 'active' ? 'destructive' : 'primary'}
                      size="xs"
                      onClick={() => setSuspendTarget(u)}
                    >
                      {u.status === 'active' ? (isFa ? 'تعلیق' : 'Suspend') : isFa ? 'فعالسازی' : 'Reactivate'}
                    </Button>
                  )}
                </div>
              </Card>
            ))}
          </div>

          <TableWrapper className="hidden md:block">
            <table className="w-full text-xs">
              <thead className="border-b border-[var(--vr-border)] bg-[var(--vr-surface-subtle)] text-[var(--vr-muted)]">
                <tr>
                  <th className="p-3 text-start font-semibold">#</th>
                  <th className="p-3 text-start font-semibold">{isFa ? 'کاربر' : 'User'}</th>
                  <th className="p-3 text-start font-semibold">{isFa ? 'نقش پلتفرم' : 'Role'}</th>
                  <th className="p-3 text-start font-semibold">{isFa ? 'وضعیت' : 'Status'}</th>
                  <th className="p-3 text-start font-semibold">{isFa ? 'سازمان‌ها / نشست' : 'Orgs / Sessions'}</th>
                  <th className="p-3 text-end font-semibold">{isFa ? 'عملیات' : 'Actions'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--vr-border)]">
                {usersList.map((u) => (
                  <tr key={u.id} className="hover:bg-[var(--vr-surface-subtle)]/60">
                    <td className="p-3">
                      <input
                        type="checkbox"
                        className="accent-[var(--vr-primary)]"
                        checked={selectedUserIds.includes(u.id)}
                        onChange={(e) =>
                          setSelectedUserIds((prev) =>
                            e.target.checked ? [...prev, u.id] : prev.filter((x) => x !== u.id),
                          )
                        }
                      />
                    </td>
                    <td className="p-3">
                      <div className="font-semibold text-[var(--vr-ink)]">{u.displayName}</div>
                      <div className="text-[11px] text-[var(--vr-muted)] font-mono-tabular">
                        @{u.username || u.uid} {u.email ? `· ${u.email}` : ''}
                      </div>
                    </td>
                    <td className="p-3 font-mono-tabular">{u.platformRole}</td>
                    <td className="p-3">
                      <div className="flex flex-wrap items-center gap-1">
                        <StatusBadge tone={u.status === 'active' ? 'success' : 'danger'}>{u.status}</StatusBadge>
                        {u.isLocked && <StatusBadge tone="warning">Locked</StatusBadge>}
                        {u.mfaEnabled && <StatusBadge tone="primary">MFA</StatusBadge>}
                      </div>
                    </td>
                    <td className="p-3 tabular-nums">
                      {u.organizations?.length || 0} orgs · {u.activeSessionsCount || 0} active
                    </td>
                    <td className="p-3">
                      <div className="flex items-center justify-end gap-1 whitespace-nowrap">
                        {canUpdate && (
                          <>
                            <Button variant="secondary" size="xs" onClick={() => setEditingUser(u)}>
                              {isFa ? 'ویرایش' : 'Edit'}
                            </Button>
                            <Button
                              variant="secondary"
                              size="xs"
                              onClick={async () => {
                                const r = await authFetch(`/api/admin/users/${u.id}/recovery-token`, { method: 'POST' });
                                if (r.ok) {
                                  const d = await r.json();
                                  setRecoveryTokenResult({ username: u.username || u.uid, token: d.recoveryToken });
                                }
                              }}
                            >
                              {isFa ? 'توکن بازیابی' : 'Reset Token'}
                            </Button>
                            <Button
                              variant="secondary"
                              size="xs"
                              onClick={async () => {
                                await authFetch(`/api/admin/users/${u.id}/force-logout`, { method: 'POST' });
                                await onReload();
                                onSuccess(isFa ? 'همه نشست‌های کاربر لغو شد.' : 'User sessions revoked.');
                              }}
                            >
                              {isFa ? 'خروج اجباری' : 'Force Logout'}
                            </Button>
                          </>
                        )}
                        {canSuspend && u.id !== currentUserId && (
                          <Button
                            variant={u.status === 'active' ? 'destructive' : 'primary'}
                            size="xs"
                            onClick={() => setSuspendTarget(u)}
                          >
                            {u.status === 'active' ? (isFa ? 'تعلیق' : 'Suspend') : isFa ? 'فعالسازی' : 'Reactivate'}
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrapper>
        </>
      )}

      {/* Create User Modal */}
      <Modal
        open={showCreateUser}
        onClose={() => setShowCreateUser(false)}
        title={isFa ? 'ایجاد کاربر جدید' : 'Create User'}
        size="sm"
        closeLabel={isFa ? 'بستن' : 'Close'}
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const r = await authFetch('/api/admin/users', { method: 'POST', body: JSON.stringify(newUserForm) });
            const d = await r.json();
            if (!r.ok) {
              onError(d.error || 'Failed');
              return;
            }
            setShowCreateUser(false);
            setNewUserForm({ username: '', password: '', displayName: '', email: '', platformRole: 'PARTICIPANT' });
            await onReload();
            onSuccess(isFa ? 'کاربر ایجاد شد.' : 'User created.');
          }}
          className="space-y-3"
        >
          <FormField label={isFa ? 'نام کاربری' : 'Username'} required>
            <Input
              required
              dir="ltr"
              placeholder="username"
              value={newUserForm.username}
              onChange={(e) => setNewUserForm((f) => ({ ...f, username: e.target.value }))}
            />
          </FormField>
          <FormField label={isFa ? 'رمز عبور' : 'Password'} required>
            <Input
              required
              type="password"
              dir="ltr"
              placeholder="••••••••"
              value={newUserForm.password}
              onChange={(e) => setNewUserForm((f) => ({ ...f, password: e.target.value }))}
            />
          </FormField>
          <FormField label={isFa ? 'نام نمایشی' : 'Display name'}>
            <Input
              placeholder={isFa ? 'نام نمایشی' : 'Display name'}
              value={newUserForm.displayName}
              onChange={(e) => setNewUserForm((f) => ({ ...f, displayName: e.target.value }))}
            />
          </FormField>
          <FormField label={isFa ? 'ایمیل (اختیاری)' : 'Email (optional)'}>
            <Input
              type="email"
              dir="ltr"
              placeholder="user@example.com"
              value={newUserForm.email}
              onChange={(e) => setNewUserForm((f) => ({ ...f, email: e.target.value }))}
            />
          </FormField>
          <FormField label={isFa ? 'نقش پلتفرم' : 'Platform Role'}>
            <Select
              value={newUserForm.platformRole}
              onChange={(e) => setNewUserForm((f) => ({ ...f, platformRole: e.target.value }))}
            >
              {PLATFORM_ROLE_DEFINITIONS.filter((r) => r.key !== 'GUEST').map((r) => (
                <option key={r.key} value={r.key}>
                  {isFa ? r.nameFa : r.nameEn}
                </option>
              ))}
            </Select>
          </FormField>
          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--vr-border)]">
            <Button variant="secondary" size="sm" onClick={() => setShowCreateUser(false)}>
              {isFa ? 'انصراف' : 'Cancel'}
            </Button>
            <Button type="submit" variant="primary" size="sm">
              {isFa ? 'ایجاد' : 'Create'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Edit User Modal */}
      <Modal
        open={Boolean(editingUser)}
        onClose={() => setEditingUser(null)}
        title={editingUser ? (isFa ? `ویرایش @${editingUser.username || editingUser.uid}` : `Edit @${editingUser.username || editingUser.uid}`) : ''}
        size="sm"
        closeLabel={isFa ? 'بستن' : 'Close'}
      >
        {editingUser && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const r = await authFetch(`/api/admin/users/${editingUser.id}`, {
                method: 'PATCH',
                body: JSON.stringify({
                  displayName: editingUser.displayName,
                  email: editingUser.email,
                  platformRole: editingUser.platformRole,
                  mustChangePassword: editingUser.mustChangePassword,
                  adminNotes: editingUser.adminNotes,
                }),
              });
              const d = await r.json();
              if (!r.ok) {
                onError(d.error || 'Update failed');
                return;
              }
              setEditingUser(null);
              await onReload();
              onSuccess(isFa ? 'کاربر به‌روزرسانی شد.' : 'User updated.');
            }}
            className="space-y-3"
          >
            <FormField label={isFa ? 'نام نمایشی' : 'Display name'}>
              <Input
                value={editingUser.displayName || ''}
                onChange={(e) => setEditingUser({ ...editingUser, displayName: e.target.value })}
              />
            </FormField>
            <FormField label={isFa ? 'ایمیل' : 'Email'}>
              <Input
                dir="ltr"
                value={editingUser.email || ''}
                onChange={(e) => setEditingUser({ ...editingUser, email: e.target.value })}
              />
            </FormField>
            <FormField label={isFa ? 'نقش پلتفرم' : 'Platform Role'}>
              <Select
                value={editingUser.platformRole}
                onChange={(e) => setEditingUser({ ...editingUser, platformRole: e.target.value })}
              >
                {PLATFORM_ROLE_DEFINITIONS.filter((r) => r.key !== 'GUEST').map((r) => (
                  <option key={r.key} value={r.key}>
                    {isFa ? r.nameFa : r.nameEn}
                  </option>
                ))}
              </Select>
            </FormField>
            <Checkbox
              checked={Boolean(editingUser.mustChangePassword)}
              onChange={(e) => setEditingUser({ ...editingUser, mustChangePassword: e.target.checked })}
              label={isFa ? 'الزام به تغییر رمز عبور در ورود بعدی' : 'Require password change'}
            />
            <FormField label={isFa ? 'یادداشت مدیر' : 'Admin notes'}>
              <Textarea
                value={editingUser.adminNotes || ''}
                onChange={(e) => setEditingUser({ ...editingUser, adminNotes: e.target.value })}
                className="min-h-[72px] text-xs"
              />
            </FormField>
            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--vr-border)]">
              <Button variant="secondary" size="sm" onClick={() => setEditingUser(null)}>
                {isFa ? 'بستن' : 'Close'}
              </Button>
              <Button type="submit" variant="primary" size="sm">
                {isFa ? 'ذخیره' : 'Save'}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(suspendTarget)}
        onClose={() => setSuspendTarget(null)}
        onConfirm={() => void confirmSuspendToggle()}
        destructive={suspendTarget?.status === 'active'}
        title={
          suspendTarget?.status === 'active'
            ? isFa ? 'کاربر معلق شود؟' : 'Suspend user account?'
            : isFa ? 'حساب کاربر دوباره فعال شود؟' : 'Reactivate user account?'
        }
        description={suspendTarget ? `${suspendTarget.displayName} (@${suspendTarget.username || suspendTarget.uid})` : ''}
        confirmLabel={
          suspendTarget?.status === 'active'
            ? isFa ? 'تعلیق' : 'Suspend'
            : isFa ? 'فعالسازی' : 'Reactivate'
        }
        cancelLabel={isFa ? 'انصراف' : 'Cancel'}
      />
    </div>
  );
};

export interface OrganizationsModuleProps {
  orgsList: any[];
  locale: Locale;
  canCreate: boolean;
  onReload: () => Promise<void>;
  onError: (msg: string) => void;
}

export const OrganizationsModule: React.FC<OrganizationsModuleProps> = ({
  orgsList,
  locale,
  canCreate,
  onReload,
  onError,
}) => {
  const isFa = locale === 'fa';
  const [showCreateOrg, setShowCreateOrg] = useState(false);
  const [newOrgForm, setNewOrgForm] = useState({ name: '', workspaceType: 'institute', ownerUserId: '' });
  const [editingOrg, setEditingOrg] = useState<any | null>(null);
  const [confirmAction, setConfirmAction] = useState<{ org: any; type: 'suspend' | 'archive' } | null>(null);

  const handleConfirm = async () => {
    if (!confirmAction) return;
    if (confirmAction.type === 'suspend') {
      await authFetch(`/api/admin/organizations/${confirmAction.org.id}/toggle-emergency`, { method: 'POST' });
    } else {
      await authFetch(`/api/admin/organizations/${confirmAction.org.id}`, { method: 'DELETE' });
    }
    setConfirmAction(null);
    await onReload();
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title={isFa ? 'سازمان‌ها و آموزشگاه‌ها' : 'Organizations'}
        actions={
          canCreate && (
            <Button variant="primary" size="sm" leftIcon={<Plus className="w-3.5 h-3.5" />} onClick={() => setShowCreateOrg(true)}>
              {isFa ? 'ایجاد سازمان' : 'New Organization'}
            </Button>
          )
        }
      />

      {orgsList.length === 0 ? (
        <EmptyState title={isFa ? 'سازمانی یافت نشد' : 'No organizations found'} className="py-8" />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {orgsList.map((o) => (
            <Card key={o.id} padding="md" className="space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-bold text-sm text-[var(--vr-ink)] truncate">{o.name}</div>
                  <div className="text-[11px] text-[var(--vr-muted)] font-mono-tabular truncate">
                    {o.slug} · {o.workspaceType} · {o.plan?.nameFa || 'Free'}
                  </div>
                </div>
                <StatusBadge tone={o.emergencyDisabled || o.status !== 'active' ? 'danger' : 'success'}>
                  {o.emergencyDisabled ? 'suspended' : o.status}
                </StatusBadge>
              </div>
              <div className="grid grid-cols-3 gap-2 text-xs tabular-nums p-2.5 vr-card-subtle">
                <div>
                  {isFa ? 'اعضا:' : 'Members:'} {o.memberCount}
                </div>
                <div>
                  {isFa ? 'جلسات:' : 'Events:'} {o.sessionCount}
                </div>
                <div>{formatBytes(o.storageBytes)}</div>
              </div>
              <div className="text-[11px] text-[var(--vr-muted)]">
                {isFa ? 'مالک:' : 'Owner:'}{' '}
                {o.owner ? `${o.owner.displayName} (@${o.owner.username || o.owner.id})` : '-'}
              </div>
              <div className="flex flex-wrap gap-1.5 pt-1">
                <Button
                  variant={o.emergencyDisabled ? 'primary' : 'destructive'}
                  size="xs"
                  onClick={() => setConfirmAction({ org: o, type: 'suspend' })}
                >
                  {o.emergencyDisabled ? (isFa ? 'فعالسازی مجدد' : 'Reactivate') : isFa ? 'تعلیق اضطراری' : 'Suspend'}
                </Button>
                <Button variant="secondary" size="xs" onClick={() => setEditingOrg(o)}>
                  {isFa ? 'محدودیت‌ها و ویرایش' : 'Limits & Edit'}
                </Button>
                <Button
                  variant="ghost"
                  size="xs"
                  className="text-[var(--vr-danger)]"
                  onClick={() => setConfirmAction({ org: o, type: 'archive' })}
                >
                  {isFa ? 'بایگانی' : 'Archive'}
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal
        open={showCreateOrg}
        onClose={() => setShowCreateOrg(false)}
        title={isFa ? 'ایجاد سازمان جدید' : 'Create Organization'}
        size="sm"
        closeLabel={isFa ? 'بستن' : 'Close'}
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const r = await authFetch('/api/admin/organizations', {
              method: 'POST',
              body: JSON.stringify({
                name: newOrgForm.name,
                workspaceType: newOrgForm.workspaceType,
                ownerUserId: newOrgForm.ownerUserId ? Number(newOrgForm.ownerUserId) : undefined,
              }),
            });
            if (!r.ok) {
              onError((await r.json()).error || 'Failed');
              return;
            }
            setShowCreateOrg(false);
            setNewOrgForm({ name: '', workspaceType: 'institute', ownerUserId: '' });
            await onReload();
          }}
          className="space-y-3"
        >
          <FormField label={isFa ? 'نام سازمان' : 'Organization name'} required>
            <Input
              required
              value={newOrgForm.name}
              onChange={(e) => setNewOrgForm((f) => ({ ...f, name: e.target.value }))}
            />
          </FormField>
          <FormField label={isFa ? 'نوع فضا' : 'Workspace type'}>
            <Select
              value={newOrgForm.workspaceType}
              onChange={(e) => setNewOrgForm((f) => ({ ...f, workspaceType: e.target.value }))}
            >
              <option value="institute">{isFa ? 'آموزشگاه / سازمان' : 'Institute'}</option>
              <option value="personal">{isFa ? 'فضای شخصی' : 'Personal'}</option>
            </Select>
          </FormField>
          <FormField label={isFa ? 'شناسه عددی مالک (اختیاری)' : 'Owner user ID (optional)'}>
            <Input
              type="number"
              dir="ltr"
              value={newOrgForm.ownerUserId}
              onChange={(e) => setNewOrgForm((f) => ({ ...f, ownerUserId: e.target.value }))}
            />
          </FormField>
          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--vr-border)]">
            <Button variant="secondary" size="sm" onClick={() => setShowCreateOrg(false)}>
              {isFa ? 'بستن' : 'Cancel'}
            </Button>
            <Button type="submit" variant="primary" size="sm">
              {isFa ? 'ایجاد' : 'Create'}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(editingOrg)}
        onClose={() => setEditingOrg(null)}
        title={editingOrg?.name || ''}
        size="sm"
        closeLabel={isFa ? 'بستن' : 'Close'}
      >
        {editingOrg && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const r = await authFetch(`/api/admin/organizations/${editingOrg.id}`, {
                method: 'PATCH',
                body: JSON.stringify({
                  name: editingOrg.name,
                  adminNotes: editingOrg.adminNotes,
                  customLimits: editingOrg.customLimits,
                }),
              });
              if (!r.ok) {
                onError((await r.json()).error || 'Failed');
                return;
              }
              setEditingOrg(null);
              await onReload();
            }}
            className="space-y-3"
          >
            <FormField label={isFa ? 'نام سازمان' : 'Name'}>
              <Input value={editingOrg.name} onChange={(e) => setEditingOrg({ ...editingOrg, name: e.target.value })} />
            </FormField>
            <FormField label={isFa ? 'سقف سفارشی شرکت‌کنندگان' : 'Custom max participants'}>
              <Input
                type="number"
                value={editingOrg.customLimits?.maxParticipants ?? ''}
                onChange={(e) =>
                  setEditingOrg({
                    ...editingOrg,
                    customLimits: {
                      ...editingOrg.customLimits,
                      maxParticipants: e.target.value ? Number(e.target.value) : undefined,
                    },
                  })
                }
              />
            </FormField>
            <Checkbox
              checked={Boolean(editingOrg.customLimits?.suspendSessionCreation)}
              onChange={(e) =>
                setEditingOrg({
                  ...editingOrg,
                  customLimits: { ...editingOrg.customLimits, suspendSessionCreation: e.target.checked },
                })
              }
              label={isFa ? 'محدودیت ایجاد جلسه جدید' : 'Suspend new session creation'}
            />
            <FormField label={isFa ? 'یادداشت مدیر' : 'Admin notes'}>
              <Textarea
                value={editingOrg.adminNotes || ''}
                onChange={(e) => setEditingOrg({ ...editingOrg, adminNotes: e.target.value })}
                className="min-h-[72px] text-xs"
              />
            </FormField>
            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--vr-border)]">
              <Button variant="secondary" size="sm" onClick={() => setEditingOrg(null)}>
                {isFa ? 'انصراف' : 'Cancel'}
              </Button>
              <Button type="submit" variant="primary" size="sm">
                {isFa ? 'ذخیره' : 'Save'}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(confirmAction)}
        onClose={() => setConfirmAction(null)}
        onConfirm={() => void handleConfirm()}
        destructive={confirmAction?.type === 'archive' || !confirmAction?.org?.emergencyDisabled}
        title={
          confirmAction?.type === 'archive'
            ? isFa ? 'این سازمان بایگانی شود؟' : 'Archive this organization?'
            : confirmAction?.org?.emergencyDisabled
              ? isFa ? 'سازمان دوباره فعال شود؟' : 'Reactivate this organization?'
              : isFa ? 'تعلیق اضطراری سازمان انجام شود؟' : 'Emergency suspend organization?'
        }
        description={confirmAction?.org ? confirmAction.org.name : ''}
        confirmLabel={
          confirmAction?.type === 'archive'
            ? isFa ? 'بایگانی' : 'Archive'
            : confirmAction?.org?.emergencyDisabled
              ? isFa ? 'فعالسازی' : 'Reactivate'
              : isFa ? 'تعلیق' : 'Suspend'
        }
        cancelLabel={isFa ? 'انصراف' : 'Cancel'}
      />
    </div>
  );
};

export interface RolesModuleProps {
  rolesData: any;
  locale: Locale;
  hasPerm: (perm: string) => boolean;
  onReload: () => Promise<void>;
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}

export const RolesModule: React.FC<RolesModuleProps> = ({
  rolesData,
  locale,
  hasPerm,
  onReload,
  onSuccess,
  onError,
}) => {
  const isFa = locale === 'fa';
  const [roleSearch, setRoleSearch] = useState('');
  const [selectedRoleFilter, setSelectedRoleFilter] = useState('');
  const [editingRoleUser, setEditingRoleUser] = useState<any | null>(null);
  const [editingOrgRole, setEditingOrgRole] = useState<any | null>(null);
  const [roleSaving, setRoleSaving] = useState(false);

  if (!rolesData) return null;

  return (
    <div className="space-y-6">
      <PageHeader
        title={isFa ? 'ماتریس نقش‌ها و دسترسی‌های پلتفرم' : 'Roles & Permissions Management Center'}
        description={
          isFa
            ? 'تخصیص نقش پلتفرم، سفارشی‌سازی مجوزهای ۲۱گانه و مدیریت نقش‌های سازمان‌ها'
            : 'Assign platform roles, customize granular permissions per account, and manage organization RBAC.'
        }
        actions={
          <StatusBadge tone="neutral">
            {isFa
              ? `${formatNumber(rolesData.platformRoles?.length || 0, locale)} نقش · ${formatNumber(rolesData.allPermissions?.length || 0, locale)} مجوز`
              : `${rolesData.platformRoles?.length || 0} roles · ${rolesData.allPermissions?.length || 0} perms`}
          </StatusBadge>
        }
      />

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
        {rolesData.platformRoles?.map((role: any) => {
          const perms: string[] = Array.isArray(role.permissions) ? role.permissions : [];
          const selected = selectedRoleFilter === role.key;
          return (
            <button
              key={role.key}
              type="button"
              onClick={() => setSelectedRoleFilter((prev) => (prev === role.key ? '' : role.key))}
              className={`vr-card p-4 text-start space-y-2.5 cursor-pointer transition-colors ${
                selected ? 'border-[var(--vr-accent)] bg-[var(--vr-primary-soft)]/30' : 'hover:border-[var(--vr-border-strong)]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-bold text-sm text-[var(--vr-ink)] truncate">{isFa ? role.nameFa : role.nameEn}</div>
                  <div className="text-[11px] text-[var(--vr-muted)] font-mono-tabular truncate">
                    {role.key} · {role.scope}
                  </div>
                </div>
                <StatusBadge tone="primary">
                  {formatNumber(role.userCount || 0, locale)} {isFa ? 'کاربر' : 'users'}
                </StatusBadge>
              </div>
              <div className="text-[11px] font-mono-tabular text-[var(--vr-muted)] pt-2 border-t border-[var(--vr-border)] line-clamp-2">
                {perms.length > 0
                  ? perms.join(' · ')
                  : isFa ? 'دسترسی در سطح سازمان یا جلسه' : 'Organization / session-scoped access'}
              </div>
            </button>
          );
        })}
      </div>

      <Card padding="lg" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[var(--vr-ink)]">
              {isFa ? 'تخصیص نقش و مجوزهای اختصاصی کاربران' : 'User Role & Granular Permission Assignments'}
            </h2>
            <p className="text-xs text-[var(--vr-muted)]">
              {selectedRoleFilter
                ? isFa ? `فیلتر فعال روی نقش ${selectedRoleFilter}` : `Filtered by ${selectedRoleFilter}`
                : isFa ? 'روی هر کاربر کلیک کنید تا نقش و مجوزهای ۲۱گانه او را تنظیم کنید.' : 'Select any account to assign role or toggle permissions.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {selectedRoleFilter && (
              <Button variant="secondary" size="xs" onClick={() => setSelectedRoleFilter('')}>
                {isFa ? 'حذف فیلتر' : 'Clear filter'}
              </Button>
            )}
            <div className="w-56">
              <SearchInput
                inputSize="sm"
                value={roleSearch}
                onChange={(e) => setRoleSearch(e.target.value)}
                onClear={() => setRoleSearch('')}
                placeholder={isFa ? 'جستجوی کاربر…' : 'Filter user...'}
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {(rolesData.users || [])
            .filter((u: any) => !selectedRoleFilter || u.platformRole === selectedRoleFilter)
            .filter((u: any) => {
              const q = roleSearch.trim().toLowerCase();
              if (!q) return true;
              return (
                (u.displayName || '').toLowerCase().includes(q) ||
                (u.username || '').toLowerCase().includes(q) ||
                (u.email || '').toLowerCase().includes(q)
              );
            })
            .map((u: any) => {
              const roleDef = PLATFORM_ROLE_DEFINITIONS.find((r) => r.key === u.platformRole);
              const effectiveCount = Array.isArray(u.platformPermissions) ? u.platformPermissions.length : 0;
              return (
                <div key={u.id} className="vr-card-subtle p-3.5 flex flex-col justify-between gap-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-[var(--vr-ink)] truncate">{u.displayName}</div>
                      <div className="text-[11px] text-[var(--vr-muted)] font-mono-tabular truncate">
                        @{u.username || u.id} {u.email ? `· ${u.email}` : ''}
                      </div>
                    </div>
                    <StatusBadge tone="primary">
                      {formatNumber(effectiveCount, locale)} {isFa ? 'مجوز' : 'perms'}
                    </StatusBadge>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--vr-border)]">
                    <span className="text-xs font-semibold text-[var(--vr-ink)]">
                      {roleDef ? (isFa ? roleDef.nameFa : roleDef.nameEn) : u.platformRole}
                    </span>
                    {hasPerm(PLATFORM_PERMISSIONS.USERS_UPDATE) && (
                      <Button
                        variant="primary"
                        size="xs"
                        leftIcon={<Pencil className="w-3 h-3" />}
                        onClick={() =>
                          setEditingRoleUser({
                            ...u,
                            platformPermissions: Array.isArray(u.platformPermissions) ? [...u.platformPermissions] : [],
                          })
                        }
                      >
                        {isFa ? 'تنظیم دسترسی' : 'Edit Access'}
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
        </div>
      </Card>

      {Array.isArray(rolesData.organizationRoles) && rolesData.organizationRoles.length > 0 && (
        <Card padding="lg" className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-[var(--vr-ink)]">
              {isFa ? 'نقش‌های درون‌سازمانی و سفارشی آموزشگاه‌ها' : 'Organization & Custom Workspace Roles'}
            </h2>
            <StatusBadge tone="neutral">
              {formatNumber(rolesData.orgCustomRolesCount || 0, locale)} {isFa ? 'نقش سفارشی' : 'custom roles'}
            </StatusBadge>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {rolesData.organizationRoles.map((or: any) => (
              <div key={or.id} className="vr-card-subtle p-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[var(--vr-ink)] truncate">{isFa ? or.nameFa : or.nameEn}</div>
                  <div className="text-[11px] text-[var(--vr-muted)] truncate">
                    {or.organizationName} · {or.isSystem ? (isFa ? 'سیستمی' : 'Built-in') : isFa ? 'سفارشی' : 'Custom'}
                  </div>
                  <div className="text-[11px] font-mono-tabular text-[var(--vr-accent)] mt-0.5">
                    {formatNumber(or.capabilities?.length || 0, locale)} {isFa ? 'قابلیت فعال' : 'capabilities'}
                  </div>
                </div>
                {hasPerm(PLATFORM_PERMISSIONS.ORGANIZATIONS_UPDATE) && or.key !== 'org_owner' && (
                  <Button
                    variant="secondary"
                    size="xs"
                    onClick={() =>
                      setEditingOrgRole({
                        ...or,
                        capabilities: Array.isArray(or.capabilities) ? [...or.capabilities] : [],
                      })
                    }
                  >
                    {isFa ? 'ویرایش' : 'Edit'}
                  </Button>
                )}
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Edit User Role Modal */}
      <Modal
        open={Boolean(editingRoleUser)}
        onClose={() => setEditingRoleUser(null)}
        title={
          editingRoleUser
            ? isFa ? `تنظیم نقش و مجوزهای ${editingRoleUser.displayName}` : `Role & Permissions: ${editingRoleUser.displayName}`
            : ''
        }
        description={editingRoleUser ? `@${editingRoleUser.username || editingRoleUser.id}` : ''}
        size="lg"
        closeLabel={isFa ? 'بستن' : 'Close'}
      >
        {editingRoleUser && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setRoleSaving(true);
              try {
                const payload: Record<string, unknown> = { platformRole: editingRoleUser.platformRole };
                if (hasPerm(PLATFORM_PERMISSIONS.ADMIN_MANAGE)) {
                  payload.platformPermissions = editingRoleUser.platformPermissions;
                }
                const r = await authFetch(`/api/admin/users/${editingRoleUser.id}`, {
                  method: 'PATCH',
                  body: JSON.stringify(payload),
                });
                const d = await r.json();
                if (!r.ok) throw new Error(d.error || 'Failed to update role');
                setEditingRoleUser(null);
                await onReload();
                onSuccess(isFa ? 'نقش و دسترسی‌های کاربر ذخیره شد.' : 'User role and permissions updated.');
              } catch (err: unknown) {
                onError(err instanceof Error ? err.message : 'Update failed');
              } finally {
                setRoleSaving(false);
              }
            }}
            className="space-y-4"
          >
            <FormField label={isFa ? 'نقش اصلی پلتفرم' : 'Platform Role'}>
              <Select
                value={editingRoleUser.platformRole}
                onChange={(e) => {
                  const nextRole = e.target.value;
                  const def = PLATFORM_ROLE_DEFINITIONS.find((r) => r.key === nextRole);
                  setEditingRoleUser({
                    ...editingRoleUser,
                    platformRole: nextRole,
                    platformPermissions: def ? [...def.permissions] : editingRoleUser.platformPermissions,
                  });
                }}
              >
                {PLATFORM_ROLE_DEFINITIONS.filter((r) => r.key !== 'GUEST').map((r) => (
                  <option key={r.key} value={r.key}>
                    {isFa ? r.nameFa : r.nameEn} ({r.key})
                  </option>
                ))}
              </Select>
            </FormField>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--vr-ink)]">
                  {isFa ? 'مجوزهای ۲۱گانه دسترسی' : 'Granular Platform Permissions'}
                </span>
                {!hasPerm(PLATFORM_PERMISSIONS.ADMIN_MANAGE) && (
                  <span className="text-[11px] text-[var(--vr-warning)]">
                    {isFa ? 'سفارشی‌سازی تک‌مجوز نیازمند دسترسی admin.manage است' : 'Requires admin.manage'}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-64 overflow-y-auto fv-palette-scroll p-3 vr-card-subtle">
                {ALL_PLATFORM_PERMISSIONS.map((perm) => {
                  const checked = editingRoleUser.platformPermissions?.includes(perm);
                  const canToggle =
                    hasPerm(PLATFORM_PERMISSIONS.ADMIN_MANAGE) && editingRoleUser.platformRole !== 'SUPER_ADMIN';
                  return (
                    <Checkbox
                      key={perm}
                      disabled={!canToggle}
                      checked={Boolean(checked || editingRoleUser.platformRole === 'SUPER_ADMIN')}
                      onChange={() => {
                        const prev: string[] = editingRoleUser.platformPermissions || [];
                        setEditingRoleUser({
                          ...editingRoleUser,
                          platformPermissions: checked ? prev.filter((x) => x !== perm) : [...prev, perm],
                        });
                      }}
                      label={<span className="font-mono-tabular">{perm}</span>}
                    />
                  );
                })}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--vr-border)]">
              <Button variant="secondary" size="sm" onClick={() => setEditingRoleUser(null)}>
                {isFa ? 'انصراف' : 'Cancel'}
              </Button>
              <Button type="submit" variant="primary" size="sm" loading={roleSaving}>
                {isFa ? 'ذخیره تغییرات دسترسی' : 'Save Permissions'}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Edit Org Role Capabilities Modal */}
      <Modal
        open={Boolean(editingOrgRole)}
        onClose={() => setEditingOrgRole(null)}
        title={
          editingOrgRole
            ? isFa ? `ویرایش نقش «${editingOrgRole.nameFa}»` : `Edit Org Role: ${editingOrgRole.nameEn}`
            : ''
        }
        description={editingOrgRole?.organizationName}
        size="lg"
        closeLabel={isFa ? 'بستن' : 'Close'}
      >
        {editingOrgRole && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setRoleSaving(true);
              try {
                const r = await authFetch(`/api/admin/org-roles/${editingOrgRole.id}`, {
                  method: 'PATCH',
                  body: JSON.stringify({
                    nameFa: editingOrgRole.nameFa,
                    nameEn: editingOrgRole.nameEn,
                    capabilities: editingOrgRole.capabilities,
                  }),
                });
                const d = await r.json();
                if (!r.ok) throw new Error(d.error || 'Failed to update organization role');
                setEditingOrgRole(null);
                await onReload();
                onSuccess(isFa ? 'دسترسی‌های نقش سازمانی ذخیره شد.' : 'Organization role updated.');
              } catch (err: unknown) {
                onError(err instanceof Error ? err.message : 'Update failed');
              } finally {
                setRoleSaving(false);
              }
            }}
            className="space-y-4"
          >
            {!editingOrgRole.isSystem && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <FormField label={isFa ? 'عنوان فارسی' : 'Name FA'} required>
                  <Input
                    required
                    value={editingOrgRole.nameFa}
                    onChange={(e) => setEditingOrgRole({ ...editingOrgRole, nameFa: e.target.value })}
                  />
                </FormField>
                <FormField label="Name EN">
                  <Input
                    dir="ltr"
                    value={editingOrgRole.nameEn || ''}
                    onChange={(e) => setEditingOrgRole({ ...editingOrgRole, nameEn: e.target.value })}
                  />
                </FormField>
              </div>
            )}

            <div className="space-y-3 max-h-72 overflow-y-auto fv-palette-scroll p-3 vr-card-subtle">
              {PERMISSION_GROUPS.map((grp) => (
                <div key={grp.id} className="space-y-1.5">
                  <div className="text-xs font-bold text-[var(--vr-accent)]">
                    {isFa ? grp.labelFa : grp.labelEn}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {grp.items.map((cap) => {
                      const checked = editingOrgRole.capabilities?.includes(cap.key);
                      return (
                        <Checkbox
                          key={cap.key}
                          checked={Boolean(checked)}
                          onChange={() => {
                            const prev: string[] = editingOrgRole.capabilities || [];
                            setEditingOrgRole({
                              ...editingOrgRole,
                              capabilities: checked ? prev.filter((c) => c !== cap.key) : [...prev, cap.key],
                            });
                          }}
                          label={isFa ? cap.labelFa : cap.labelEn}
                        />
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--vr-border)]">
              <Button variant="secondary" size="sm" onClick={() => setEditingOrgRole(null)}>
                {isFa ? 'انصراف' : 'Cancel'}
              </Button>
              <Button type="submit" variant="primary" size="sm" loading={roleSaving}>
                {isFa ? 'ذخیره نقش سازمانی' : 'Save Role'}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};

export interface EventsModuleProps {
  eventsData: any;
  locale: Locale;
  onReload: () => Promise<void>;
}

export const EventsModule: React.FC<EventsModuleProps> = ({ eventsData, locale, onReload }) => {
  const isFa = locale === 'fa';
  const [terminateTarget, setTerminateTarget] = useState<any | null>(null);
  const [terminating, setTerminating] = useState(false);

  const confirmTerminate = async () => {
    if (!terminateTarget) return;
    setTerminating(true);
    try {
      await authFetch(`/api/admin/events/${terminateTarget.id}/terminate`, { method: 'POST', body: JSON.stringify({}) });
      setTerminateTarget(null);
      await onReload();
    } finally {
      setTerminating(false);
    }
  };

  if (!eventsData) return null;

  return (
    <div className="space-y-4">
      <PageHeader
        title={isFa ? 'رویدادهای زنده و جلسات پلتفرم' : 'Live Classrooms, Webinars & Meetings'}
        actions={
          <StatusBadge tone="primary">
            {isFa
              ? `اتصالات فعال وب‌سوکت: ${formatNumber(eventsData.totalOnlineSockets, locale)}`
              : `Live WebSockets: ${eventsData.totalOnlineSockets}`}
          </StatusBadge>
        }
      />

      {(eventsData.events || []).length === 0 ? (
        <EmptyState title={isFa ? 'رویدادی یافت نشد' : 'No live events found'} className="py-8" />
      ) : (
        <>
          <div className="md:hidden space-y-3">
            {eventsData.events.map((ev: any) => (
              <Card key={ev.id} padding="md" className="space-y-2 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-bold text-sm text-[var(--vr-ink)] truncate">{ev.title}</div>
                    <div className="text-[11px] text-[var(--vr-muted)] truncate">
                      {ev.organizationName} · {ev.hostDisplayName}
                    </div>
                  </div>
                  <StatusBadge tone={ev.status === 'active' ? 'success' : 'neutral'}>{ev.status}</StatusBadge>
                </div>
                <div className="flex items-center justify-between text-[11px] tabular-nums text-[var(--vr-muted)]">
                  <span>{ev.template}</span>
                  <span>
                    {ev.liveParticipants} / {ev.maxParticipants} WS
                  </span>
                </div>
                {ev.status === 'active' && (
                  <Button variant="destructive" size="xs" className="w-full" onClick={() => setTerminateTarget(ev)}>
                    {isFa ? 'توقف اضطراری' : 'Terminate'}
                  </Button>
                )}
              </Card>
            ))}
          </div>

          <TableWrapper className="hidden md:block">
            <table className="w-full text-xs">
              <thead className="border-b border-[var(--vr-border)] bg-[var(--vr-surface-subtle)] text-[var(--vr-muted)]">
                <tr>
                  <th className="p-3 text-start font-semibold">{isFa ? 'عنوان' : 'Title'}</th>
                  <th className="p-3 text-start font-semibold">{isFa ? 'سازمان / میزبان' : 'Org / Host'}</th>
                  <th className="p-3 text-start font-semibold">{isFa ? 'نوع / وضعیت' : 'Template / Status'}</th>
                  <th className="p-3 text-start font-semibold">{isFa ? 'آنلاین' : 'Live WS'}</th>
                  <th className="p-3 text-end font-semibold">{isFa ? 'کنترل' : 'Action'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--vr-border)]">
                {eventsData.events.map((ev: any) => (
                  <tr key={ev.id} className="hover:bg-[var(--vr-surface-subtle)]/60">
                    <td className="p-3 font-semibold text-[var(--vr-ink)]">{ev.title}</td>
                    <td className="p-3">
                      {ev.organizationName} · {ev.hostDisplayName}
                    </td>
                    <td className="p-3 font-mono-tabular">
                      {ev.template} · {ev.status}
                    </td>
                    <td className="p-3 tabular-nums">
                      {ev.liveParticipants} / {ev.maxParticipants}
                    </td>
                    <td className="p-3 text-end">
                      {ev.status === 'active' && (
                        <Button variant="destructive" size="xs" onClick={() => setTerminateTarget(ev)}>
                          {isFa ? 'توقف اضطراری' : 'Terminate'}
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrapper>
        </>
      )}

      <ConfirmDialog
        open={Boolean(terminateTarget)}
        onClose={() => setTerminateTarget(null)}
        onConfirm={() => void confirmTerminate()}
        destructive
        busy={terminating}
        title={isFa ? 'رویداد به صورت اضطراری متوقف شود؟' : 'Terminate this live event?'}
        description={terminateTarget ? `${terminateTarget.title} (${terminateTarget.organizationName})` : ''}
        confirmLabel={isFa ? 'توقف اضطراری' : 'Terminate'}
        cancelLabel={isFa ? 'انصراف' : 'Cancel'}
      />
    </div>
  );
};
