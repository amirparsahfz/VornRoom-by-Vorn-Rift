import React, { useMemo, useState } from 'react';
import { Trash2, UserPlus } from 'lucide-react';
import { formatNumber, type Locale } from '../../shared/i18n.ts';
import { authFetch } from '../../lib/authClient.ts';
import {
  Button,
  Card,
  EmptyState,
  FileInput,
  FormField,
  Input,
  PageHeader,
  SearchInput,
  Select,
  StatusBadge,
  TableWrapper,
  Textarea,
} from '../ui/index.ts';

export interface MembersTabProps {
  orgId: string;
  members: any[];
  roles: any[];
  locale: Locale;
  canInvite: boolean;
  canManage: boolean;
  onReload: () => Promise<void>;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

export const MembersTab: React.FC<MembersTabProps> = ({
  orgId,
  members,
  roles,
  locale,
  canInvite,
  canManage,
  onReload,
  onNotice,
  onError,
}) => {
  const isFa = locale === 'fa';
  const [memberEmail, setMemberEmail] = useState('');
  const [memberName, setMemberName] = useState('');
  const [selectedRoleId, setSelectedRoleId] = useState('');
  const [memberFilter, setMemberFilter] = useState('');
  const [csvPaste, setCsvPaste] = useState('');
  const [importPreview, setImportPreview] = useState<any[] | null>(null);
  const [inviting, setInviting] = useState(false);

  const effectiveRoleId = useMemo(() => {
    if (selectedRoleId && roles.some((r) => r.id === selectedRoleId)) return selectedRoleId;
    const def = roles.find((r) => r.key === 'instructor') || roles[0];
    return def?.id || '';
  }, [selectedRoleId, roles]);

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveRoleId) return;
    setInviting(true);
    try {
      const resp = await authFetch(`/api/orgs/${orgId}/members`, {
        method: 'POST',
        body: JSON.stringify({
          email: memberEmail,
          displayName: memberName,
          roleId: effectiveRoleId,
        }),
      });
      const d = await resp.json();
      if (!resp.ok) {
        onError(d.error || 'Failed to invite member');
        return;
      }
      setMemberEmail('');
      setMemberName('');
      onNotice(isFa ? 'عضو جدید اضافه شد.' : 'Member invited.');
      await onReload();
    } finally {
      setInviting(false);
    }
  };

  const handlePreviewCsv = async (file?: File) => {
    let resp: Response;
    if (file) {
      const fd = new FormData();
      fd.append('file', file);
      resp = await authFetch(`/api/orgs/${orgId}/members/import-preview`, {
        method: 'POST',
        body: fd,
      });
    } else {
      resp = await authFetch(`/api/orgs/${orgId}/members/import-preview`, {
        method: 'POST',
        body: JSON.stringify({ csvText: csvPaste }),
      });
    }
    const d = await resp.json();
    setImportPreview(d.preview || []);
  };

  const handleCommitImport = async () => {
    if (!importPreview) return;
    const validRows = importPreview.filter((r) => r.valid);
    const resp = await authFetch(`/api/orgs/${orgId}/members/import-commit`, {
      method: 'POST',
      body: JSON.stringify({ rows: validRows, roleId: effectiveRoleId }),
    });
    if (resp.ok) {
      setImportPreview(null);
      setCsvPaste('');
      onNotice(isFa ? 'اعضای معتبر ثبت شدند.' : 'Valid members imported.');
      await onReload();
    }
  };

  const handleUpdateMemberRole = async (memberId: string, nextRoleId: string) => {
    if (!nextRoleId) return;
    const resp = await authFetch(`/api/orgs/${orgId}/members/${memberId}`, {
      method: 'PATCH',
      body: JSON.stringify({ roleId: nextRoleId }),
    });
    const d = await resp.json();
    if (!resp.ok) {
      onError(d.error || 'Failed to update member role');
      return;
    }
    onNotice(isFa ? 'نقش عضو به‌روزرسانی شد.' : 'Member role updated.');
    await onReload();
  };

  const handleRemoveMember = async (memberId: string) => {
    await authFetch(`/api/orgs/${orgId}/members/${memberId}`, { method: 'DELETE' });
    await onReload();
  };

  const filteredMembers = useMemo(() => {
    const q = memberFilter.trim().toLowerCase();
    if (!q) return members;
    return members.filter(
      (m) =>
        m.invitedEmail.toLowerCase().includes(q) ||
        (m.displayName || '').toLowerCase().includes(q),
    );
  }, [members, memberFilter]);

  return (
    <div className="space-y-6">
      <PageHeader
        title={isFa ? 'اعضا و فراگیران' : 'Members & Roster'}
        description={
          isFa
            ? `${formatNumber(members.length, locale)} عضو ثبت‌شده در این فضای کاری`
            : `${members.length} members in this workspace`
        }
      />

      {canInvite && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Card padding="md">
            <form onSubmit={handleAddMember} className="space-y-3">
              <div className="flex items-center gap-2 text-sm font-bold text-[var(--vr-ink)]">
                <UserPlus className="w-4 h-4 text-[var(--vr-accent)]" />
                <span>{isFa ? 'دعوت عضو جدید' : 'Invite Member'}</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <FormField label={isFa ? 'ایمیل' : 'Email'} required>
                  <Input
                    required
                    type="email"
                    dir="ltr"
                    value={memberEmail}
                    onChange={(e) => setMemberEmail(e.target.value)}
                    placeholder="name@example.com"
                  />
                </FormField>
                <FormField label={isFa ? 'نام نمایشی' : 'Display name'}>
                  <Input
                    value={memberName}
                    onChange={(e) => setMemberName(e.target.value)}
                    placeholder={isFa ? 'نام و نام خانوادگی' : 'Full name'}
                  />
                </FormField>
              </div>
              <div className="flex items-end gap-2.5">
                <FormField label={isFa ? 'نقش' : 'Role'} className="flex-1">
                  <Select value={effectiveRoleId} onChange={(e) => setSelectedRoleId(e.target.value)}>
                    {roles.map((r) => (
                      <option key={r.id} value={r.id}>
                        {isFa ? r.nameFa : r.nameEn}
                      </option>
                    ))}
                  </Select>
                </FormField>
                <Button type="submit" variant="primary" size="md" loading={inviting}>
                  {isFa ? 'افزودن' : 'Invite'}
                </Button>
              </div>
            </form>
          </Card>

          <Card padding="md" className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-[var(--vr-ink)]">
                {isFa ? 'ورود گروهی با CSV / اکسل' : 'Bulk CSV / XLSX Import'}
              </h2>
              <FileInput
                label={isFa ? 'انتخاب فایل' : 'Upload File'}
                accept=".csv,.xlsx"
                onFileSelect={(file) => void handlePreviewCsv(file)}
              />
            </div>
            <Textarea
              rows={2}
              dir="ltr"
              value={csvPaste}
              onChange={(e) => setCsvPaste(e.target.value)}
              placeholder="ali@example.com,Ali Rezaei,09120000000,math|cohort1"
              className="text-xs font-mono-tabular min-h-[76px]"
            />
            <Button variant="secondary" size="sm" onClick={() => void handlePreviewCsv()}>
              {isFa ? 'اعتبارسنجی و پیش‌نمایش ردیف‌ها' : 'Validate & Preview Rows'}
            </Button>
          </Card>
        </div>
      )}

      {importPreview && (
        <Card padding="md" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-[var(--vr-ink)]">
              {isFa ? 'پیش‌نمایش اعضای واردشده' : 'Validation Preview Before Commit'}
            </h3>
            <div className="flex items-center gap-2">
              <Button variant="secondary" size="xs" onClick={() => setImportPreview(null)}>
                {isFa ? 'بستن' : 'Cancel'}
              </Button>
              <Button variant="primary" size="xs" onClick={() => void handleCommitImport()}>
                {isFa ? 'تأیید و ثبت معتبرها' : 'Commit Valid Rows'}
              </Button>
            </div>
          </div>
          <div className="max-h-48 overflow-y-auto fv-palette-scroll text-xs divide-y divide-[var(--vr-border)]">
            {importPreview.map((r) => (
              <div key={r.rowIndex} className="flex items-center justify-between py-2 gap-2">
                <span className="truncate text-[var(--vr-ink)]">
                  {r.email || '(empty)'} · {r.displayName}
                </span>
                <StatusBadge tone={r.valid ? 'success' : 'danger'}>
                  {r.valid ? (isFa ? 'معتبر' : 'Valid') : r.issue}
                </StatusBadge>
              </div>
            ))}
          </div>
        </Card>
      )}

      <Card padding="md" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm sm:text-base font-bold text-[var(--vr-ink)]">
            {isFa ? 'فهرست اعضا و نقش‌ها' : 'Organization Members & Roles'}
          </h2>
          <div className="w-full sm:w-64">
            <SearchInput
              inputSize="sm"
              value={memberFilter}
              onChange={(e) => setMemberFilter(e.target.value)}
              onClear={() => setMemberFilter('')}
              placeholder={isFa ? 'جستجوی نام یا ایمیل…' : 'Filter by name or email...'}
            />
          </div>
        </div>

        {filteredMembers.length === 0 ? (
          <EmptyState
            title={isFa ? 'عضوی پیدا نشد' : 'No members found'}
            className="py-8"
          />
        ) : (
          <>
            {/* Mobile Cards */}
            <div className="md:hidden space-y-2.5">
              {filteredMembers.map((m) => (
                <div key={m.id} className="vr-card-subtle p-3.5 space-y-2.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-bold text-[var(--vr-ink)] truncate">{m.displayName || m.invitedEmail}</div>
                      <div className="text-[11px] text-[var(--vr-muted)] truncate">{m.invitedEmail}</div>
                    </div>
                    <StatusBadge tone={m.status === 'active' ? 'success' : 'neutral'}>{m.status}</StatusBadge>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    {canManage && m.roleKey !== 'org_owner' ? (
                      <Select
                        selectSize="sm"
                        aria-label="Member role"
                        value={m.roleId || ''}
                        onChange={(e) => void handleUpdateMemberRole(m.id, e.target.value)}
                        className="flex-1"
                      >
                        {roles
                          .filter((r) => r.key !== 'org_owner')
                          .map((r) => (
                            <option key={r.id} value={r.id}>
                              {isFa ? r.nameFa : r.nameEn}
                            </option>
                          ))}
                      </Select>
                    ) : (
                      <span className="font-semibold text-[var(--vr-primary)] dark:text-[var(--vr-peach)]">
                        {isFa ? m.roleNameFa : m.roleNameEn}
                      </span>
                    )}
                    {canManage && m.roleKey !== 'org_owner' && (
                      <Button
                        variant="ghost"
                        size="xs"
                        className="text-[var(--vr-danger)]"
                        onClick={() => void handleRemoveMember(m.id)}
                      >
                        {isFa ? 'حذف' : 'Remove'}
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Table */}
            <TableWrapper className="hidden md:block">
              <table className="w-full text-sm">
                <thead className="border-b border-[var(--vr-border)] bg-[var(--vr-surface-subtle)] text-xs text-[var(--vr-muted)]">
                  <tr>
                    <th className="p-3 text-start font-semibold">{isFa ? 'عضو' : 'Member'}</th>
                    <th className="p-3 text-start font-semibold">{isFa ? 'نقش' : 'Role'}</th>
                    <th className="p-3 text-start font-semibold">{isFa ? 'وضعیت' : 'Status'}</th>
                    <th className="p-3 text-end font-semibold">{isFa ? 'عملیات' : 'Action'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--vr-border)]">
                  {filteredMembers.map((m) => (
                    <tr key={m.id} className="hover:bg-[var(--vr-surface-subtle)]/60">
                      <td className="p-3">
                        <div className="font-semibold text-[var(--vr-ink)]">{m.displayName || m.invitedEmail}</div>
                        <div className="text-xs text-[var(--vr-muted)]">{m.invitedEmail}</div>
                      </td>
                      <td className="p-3 text-xs">
                        {canManage && m.roleKey !== 'org_owner' ? (
                          <Select
                            selectSize="sm"
                            aria-label="Member role"
                            value={m.roleId || ''}
                            onChange={(e) => void handleUpdateMemberRole(m.id, e.target.value)}
                            className="max-w-[200px]"
                          >
                            {roles
                              .filter((r) => r.key !== 'org_owner')
                              .map((r) => (
                                <option key={r.id} value={r.id}>
                                  {isFa ? r.nameFa : r.nameEn}
                                </option>
                              ))}
                          </Select>
                        ) : (
                          <span className="font-medium text-[var(--vr-ink)]">{isFa ? m.roleNameFa : m.roleNameEn}</span>
                        )}
                      </td>
                      <td className="p-3 text-xs">
                        <StatusBadge tone={m.status === 'active' ? 'success' : 'neutral'}>{m.status}</StatusBadge>
                      </td>
                      <td className="p-3 text-end">
                        {canManage && m.roleKey !== 'org_owner' && (
                          <Button
                            variant="ghost"
                            size="xs"
                            leftIcon={<Trash2 className="w-3.5 h-3.5" />}
                            className="text-[var(--vr-danger)]"
                            onClick={() => void handleRemoveMember(m.id)}
                          >
                            {isFa ? 'حذف' : 'Remove'}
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
      </Card>
    </div>
  );
};
