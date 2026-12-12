import React, { useState } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import { CAPABILITIES, PERMISSION_GROUPS } from '../../shared/capabilities.ts';
import { formatNumber, type Locale } from '../../shared/i18n.ts';
import { authFetch } from '../../lib/authClient.ts';
import {
  AlertBanner,
  Button,
  Card,
  Checkbox,
  FormField,
  Input,
  PageHeader,
  StatusBadge,
} from '../ui/index.ts';

export interface RolesTabProps {
  orgId: string;
  roles: any[];
  locale: Locale;
  onReload: () => Promise<void>;
  onRefreshMe: () => Promise<void>;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

export const RolesTab: React.FC<RolesTabProps> = ({
  orgId,
  roles,
  locale,
  onReload,
  onRefreshMe,
  onNotice,
  onError,
}) => {
  const isFa = locale === 'fa';
  const [editingRoleId, setEditingRoleId] = useState<string | null>(null);
  const [editingRoleKey, setEditingRoleKey] = useState<string | null>(null);
  const [editingRoleIsSystem, setEditingRoleIsSystem] = useState(false);
  const [nameFa, setNameFa] = useState('');
  const [nameEn, setNameEn] = useState('');
  const [caps, setCaps] = useState<string[]>([CAPABILITIES.SESSION_CREATE, CAPABILITIES.ATTENDANCE_VIEW]);
  const [saving, setSaving] = useState(false);

  const startEditRole = (role: any) => {
    setEditingRoleId(role.id);
    setEditingRoleKey(role.key || null);
    setEditingRoleIsSystem(Boolean(role.isSystem));
    setNameFa(role.nameFa || '');
    setNameEn(role.nameEn || '');
    setCaps(Array.isArray(role.capabilities) ? [...role.capabilities] : []);
  };

  const resetForm = () => {
    setEditingRoleId(null);
    setEditingRoleKey(null);
    setEditingRoleIsSystem(false);
    setNameFa('');
    setNameEn('');
    setCaps([CAPABILITIES.SESSION_CREATE, CAPABILITIES.ATTENDANCE_VIEW]);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nameFa.trim()) return;
    setSaving(true);
    try {
      const endpoint = editingRoleId ? `/api/orgs/${orgId}/roles/${editingRoleId}` : `/api/orgs/${orgId}/roles`;
      const method = editingRoleId ? 'PATCH' : 'POST';
      const resp = await authFetch(endpoint, {
        method,
        body: JSON.stringify({
          nameFa: nameFa.trim(),
          nameEn: (nameEn || nameFa).trim(),
          capabilities: caps,
        }),
      });
      const d = await resp.json();
      if (!resp.ok) throw new Error(d.error || (isFa ? 'ذخیره نقش ناموفق بود.' : 'Failed to save role'));
      const wasEdit = Boolean(editingRoleId);
      resetForm();
      await onReload();
      await onRefreshMe();
      onNotice(
        wasEdit
          ? isFa ? 'نقش و دسترسی‌ها به‌روزرسانی شد.' : 'Role capabilities updated.'
          : isFa ? 'نقش جدید ساخته شد.' : 'Custom role created.',
      );
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : 'Role update failed');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteRole = async (roleId: string) => {
    const resp = await authFetch(`/api/orgs/${orgId}/roles/${roleId}`, { method: 'DELETE' });
    const d = await resp.json();
    if (!resp.ok) {
      onError(d.error || 'Cannot delete role');
      return;
    }
    if (editingRoleId === roleId) resetForm();
    await onReload();
    onNotice(isFa ? 'نقش حذف شد.' : 'Role deleted.');
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={isFa ? 'نقش‌ها و ماتریس دسترسی' : 'Roles & Permissions'}
        description={
          isFa
            ? 'سطح دسترسی مدرس‌ها، پشتیبان‌ها و نقش‌های سفارشی را در این سازمان تعریف کنید.'
            : 'Customize capabilities for instructors, moderators, and custom workspace roles.'
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <Card padding="lg" className="lg:col-span-6">
          <form onSubmit={handleSave} className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-[var(--vr-ink)]">
                {editingRoleId
                  ? isFa ? `ویرایش نقش: ${nameFa}` : `Edit Role: ${nameEn || nameFa}`
                  : isFa ? 'ساخت نقش تازه' : 'Create Custom Role'}
              </h2>
              {editingRoleId && (
                <Button variant="secondary" size="xs" onClick={resetForm}>
                  {isFa ? 'انصراف از ویرایش' : 'New Role'}
                </Button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <FormField label={isFa ? 'نام فارسی نقش' : 'Role title (FA)'} required>
                <Input
                  required
                  disabled={editingRoleIsSystem}
                  value={nameFa}
                  onChange={(e) => setNameFa(e.target.value)}
                  placeholder={isFa ? 'مثلاً: پشتیبان فنی' : 'Role title FA'}
                />
              </FormField>
              <FormField label={isFa ? 'نام انگلیسی (اختیاری)' : 'English title (optional)'}>
                <Input
                  disabled={editingRoleIsSystem}
                  dir="ltr"
                  value={nameEn}
                  onChange={(e) => setNameEn(e.target.value)}
                  placeholder="Support Moderator"
                />
              </FormField>
            </div>

            {editingRoleIsSystem && (
              <AlertBanner tone="info">
                {isFa
                  ? 'نام نقش‌های پیش‌فرض ثابت است، اما دسترسی‌های آن‌ها را می‌توانید تغییر دهید.'
                  : 'Built-in role titles are fixed, while their capabilities can be customized.'}
              </AlertBanner>
            )}

            <div className="space-y-4 max-h-80 overflow-y-auto fv-palette-scroll pe-2 border-y border-[var(--vr-border)] py-3">
              {PERMISSION_GROUPS.map((grp) => (
                <div key={grp.id} className="space-y-2">
                  <div className="text-xs font-bold text-[var(--vr-accent)]">
                    {isFa ? grp.labelFa : grp.labelEn}
                  </div>
                  <div className="grid grid-cols-1 gap-1.5">
                    {grp.items.map((cap) => {
                      const checked = caps.includes(cap.key);
                      return (
                        <Checkbox
                          key={cap.key}
                          checked={checked}
                          onChange={() =>
                            setCaps((prev) => (checked ? prev.filter((c) => c !== cap.key) : [...prev, cap.key]))
                          }
                          label={isFa ? cap.labelFa : cap.labelEn}
                        />
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            <Button
              type="submit"
              variant="primary"
              size="md"
              loading={saving}
              disabled={editingRoleKey === 'org_owner'}
            >
              {editingRoleId
                ? isFa ? 'ذخیره تغییرات نقش' : 'Update Role Capabilities'
                : isFa ? 'ذخیره نقش جدید' : 'Save Custom Role'}
            </Button>
          </form>
        </Card>

        <div className="lg:col-span-6 space-y-2.5">
          {roles.map((r) => {
            const isSelected = editingRoleId === r.id;
            return (
              <Card
                key={r.id}
                padding="md"
                className={`flex items-center justify-between gap-3 transition-colors ${
                  isSelected ? 'border-[var(--vr-accent)] bg-[var(--vr-primary-soft)]/30' : ''
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-sm text-[var(--vr-ink)] truncate">
                      {isFa ? r.nameFa : r.nameEn}
                    </span>
                    <StatusBadge tone={r.isSystem ? 'neutral' : 'primary'}>
                      {r.isSystem ? (isFa ? 'پیش‌فرض' : 'Built-in') : isFa ? 'سفارشی' : 'Custom'}
                    </StatusBadge>
                  </div>
                  <div className="text-xs text-[var(--vr-muted)] tabular-nums mt-0.5">
                    {formatNumber(r.capabilities?.length || 0, locale)} {isFa ? 'دسترسی' : 'capabilities'}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {r.key !== 'org_owner' && (
                    <Button
                      variant="secondary"
                      size="xs"
                      leftIcon={<Pencil className="w-3.5 h-3.5" />}
                      onClick={() => startEditRole(r)}
                    >
                      {isFa ? 'ویرایش' : 'Edit'}
                    </Button>
                  )}
                  {!r.isSystem && (
                    <Button
                      variant="ghost"
                      size="xs"
                      iconOnly
                      aria-label={isFa ? 'حذف نقش' : 'Delete role'}
                      className="text-[var(--vr-danger)]"
                      onClick={() => void handleDeleteRole(r.id)}
                    >
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      </div>
    </div>
  );
};
