import React, { useState } from 'react';
import { Download, Pencil, Plus, Trash2 } from 'lucide-react';
import { PLATFORM_PERMISSIONS } from '../../shared/capabilities.ts';
import { formatDateTime, formatNumber, formatToman, type Locale } from '../../shared/i18n.ts';
import { authFetch } from '../../lib/authClient.ts';
import {
  Button,
  Card,
  Checkbox,
  ConfirmDialog,
  EmptyState,
  FormField,
  Input,
  Modal,
  PageHeader,
  Select,
  StatusBadge,
  TableWrapper,
} from '../ui/index.ts';

export interface SubscriptionsModuleProps {
  subsData: any;
  orgsList: any[];
  plansList: any[];
  canManage: boolean;
  locale: Locale;
  onReload: () => Promise<void>;
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}

export const SubscriptionsModule: React.FC<SubscriptionsModuleProps> = ({
  subsData,
  orgsList,
  plansList,
  canManage,
  locale,
  onReload,
  onSuccess,
  onError,
}) => {
  const isFa = locale === 'fa';
  const [subForm, setSubForm] = useState({
    orgId: '',
    planId: '',
    billingPeriod: 'monthly',
    status: 'active',
    durationDays: '30',
    promoLabel: '',
  });

  if (!subsData) return null;

  return (
    <div className="space-y-5">
      <PageHeader title={isFa ? 'مدیریت اشتراک‌های سازمان‌ها' : 'Subscriptions & Plan Assignments'} />

      {canManage && (
        <Card padding="md">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!subForm.orgId || !subForm.planId) return;
              const r = await authFetch(`/api/admin/subscriptions/${subForm.orgId}/assign`, {
                method: 'POST',
                body: JSON.stringify({
                  planId: Number(subForm.planId),
                  billingPeriod: subForm.billingPeriod,
                  status: subForm.status,
                  durationDays: Number(subForm.durationDays || 30),
                  promoLabel: subForm.promoLabel || undefined,
                }),
              });
              if (!r.ok) {
                onError((await r.json()).error || 'Failed');
                return;
              }
              await onReload();
              onSuccess(isFa ? 'اشتراک اختصاص یافت.' : 'Subscription assigned.');
            }}
            className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs items-end"
          >
            <Select required selectSize="sm" value={subForm.orgId} onChange={(e) => setSubForm((f) => ({ ...f, orgId: e.target.value }))}>
              <option value="">{isFa ? 'انتخاب سازمان…' : 'Select org...'}</option>
              {orgsList.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </Select>
            <Select required selectSize="sm" value={subForm.planId} onChange={(e) => setSubForm((f) => ({ ...f, planId: e.target.value }))}>
              <option value="">{isFa ? 'انتخاب پلن…' : 'Select plan...'}</option>
              {plansList.map((p: any) => (
                <option key={p.id} value={p.id}>
                  {isFa ? p.nameFa : p.nameEn}
                </option>
              ))}
            </Select>
            <Select selectSize="sm" value={subForm.status} onChange={(e) => setSubForm((f) => ({ ...f, status: e.target.value }))}>
              <option value="active">active</option>
              <option value="trialing">trialing</option>
              <option value="suspended">suspended</option>
            </Select>
            <Input
              inputSize="sm"
              type="number"
              value={subForm.durationDays}
              onChange={(e) => setSubForm((f) => ({ ...f, durationDays: e.target.value }))}
              placeholder="Days"
            />
            <Input
              inputSize="sm"
              value={subForm.promoLabel}
              onChange={(e) => setSubForm((f) => ({ ...f, promoLabel: e.target.value }))}
              placeholder={isFa ? 'برچسب آفر (اختیاری)' : 'Promo label'}
            />
            <Button type="submit" variant="primary" size="sm">
              {isFa ? 'اعمال اشتراک' : 'Assign'}
            </Button>
          </form>
        </Card>
      )}

      <div className="md:hidden space-y-3">
        {subsData.subscriptions?.map((s: any) => (
          <Card key={s.id} padding="md" className="space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-sm text-[var(--vr-ink)]">{s.organizationName}</span>
              <StatusBadge tone={s.status === 'active' ? 'success' : 'warning'}>{s.status}</StatusBadge>
            </div>
            <div className="text-[var(--vr-muted)] flex items-center justify-between">
              <span>
                {s.plan ? (isFa ? s.plan.nameFa : s.plan.nameEn) : s.planId} ({s.billingPeriod})
              </span>
              <span className="tabular-nums font-semibold text-[var(--vr-ink)]">
                {formatToman(s.priceSnapshotToman ?? 0, locale)}
              </span>
            </div>
            <div className="flex gap-2 pt-1">
              <Button
                variant="secondary"
                size="xs"
                className="flex-1"
                onClick={async () => {
                  await authFetch(`/api/admin/subscriptions/${s.id}`, {
                    method: 'PATCH',
                    body: JSON.stringify({ extendDays: 30 }),
                  });
                  await onReload();
                }}
              >
                +30d
              </Button>
              <Button
                variant="secondary"
                size="xs"
                className="flex-1"
                onClick={async () => {
                  await authFetch(`/api/admin/subscriptions/${s.id}`, {
                    method: 'PATCH',
                    body: JSON.stringify({ status: s.status === 'active' ? 'suspended' : 'active' }),
                  });
                  await onReload();
                }}
              >
                {s.status === 'active' ? 'Suspend' : 'Activate'}
              </Button>
            </div>
          </Card>
        ))}
      </div>

      <TableWrapper className="hidden md:block">
        <table className="w-full text-xs">
          <thead className="border-b border-[var(--vr-border)] bg-[var(--vr-surface-subtle)] text-[var(--vr-muted)]">
            <tr>
              <th className="p-3 text-start font-semibold">{isFa ? 'سازمان' : 'Organization'}</th>
              <th className="p-3 text-start font-semibold">{isFa ? 'پلن' : 'Plan'}</th>
              <th className="p-3 text-start font-semibold">{isFa ? 'وضعیت' : 'Status'}</th>
              <th className="p-3 text-start font-semibold">{isFa ? 'مبلغ اسنپ‌شات' : 'Snapshot'}</th>
              <th className="p-3 text-start font-semibold">{isFa ? 'پایان دوره' : 'Period End'}</th>
              <th className="p-3 text-end font-semibold">{isFa ? 'عملیات' : 'Actions'}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--vr-border)]">
            {subsData.subscriptions?.map((s: any) => (
              <tr key={s.id} className="hover:bg-[var(--vr-surface-subtle)]/60">
                <td className="p-3 font-semibold text-[var(--vr-ink)]">{s.organizationName}</td>
                <td className="p-3">
                  {s.plan ? (isFa ? s.plan.nameFa : s.plan.nameEn) : s.planId} ({s.billingPeriod})
                </td>
                <td className="p-3">
                  <StatusBadge tone={s.status === 'active' ? 'success' : 'warning'}>{s.status}</StatusBadge>
                </td>
                <td className="p-3 tabular-nums">{formatToman(s.priceSnapshotToman ?? 0, locale)}</td>
                <td className="p-3 tabular-nums">{s.currentPeriodEnd ? formatDateTime(s.currentPeriodEnd, locale) : '-'}</td>
                <td className="p-3 text-end space-x-1 space-x-reverse">
                  <Button
                    variant="secondary"
                    size="xs"
                    onClick={async () => {
                      await authFetch(`/api/admin/subscriptions/${s.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({ extendDays: 30 }),
                      });
                      await onReload();
                    }}
                  >
                    +30d
                  </Button>
                  <Button
                    variant="secondary"
                    size="xs"
                    onClick={async () => {
                      await authFetch(`/api/admin/subscriptions/${s.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({ status: s.status === 'active' ? 'suspended' : 'active' }),
                      });
                      await onReload();
                    }}
                  >
                    {s.status === 'active' ? 'Suspend' : 'Activate'}
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrapper>
    </div>
  );
};

export interface PlansModuleProps {
  plansData: any;
  locale: Locale;
  onReload: () => Promise<void>;
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}

export const PlansModule: React.FC<PlansModuleProps> = ({
  plansData,
  locale,
  onReload,
  onSuccess,
  onError,
}) => {
  const isFa = locale === 'fa';
  const [showCreatePlan, setShowCreatePlan] = useState(false);
  const [editingPlan, setEditingPlan] = useState<any | null>(null);
  const [planSaving, setPlanSaving] = useState(false);
  const [newPlanForm, setNewPlanForm] = useState({
    slug: '',
    nameFa: '',
    nameEn: '',
    monthlyToman: '0',
    annualToman: '0',
    maxParticipants: '100',
    trialDays: '7',
    storageQuotaMb: '1024',
    recordingAllowed: true,
    breakoutAllowed: true,
  });

  if (!plansData) return null;

  return (
    <div className="space-y-5">
      <PageHeader
        title={isFa ? 'قیمت‌گذاری و پلن‌ها' : 'Pricing & Plan Catalog'}
        description={
          isFa
            ? 'با هر تغییر قیمت، نسخه جدید ثبت می‌شود و فاکتورهای قبلی دست‌نخورده می‌مانند.'
            : 'Price changes create a new version while preserving existing subscription snapshots.'
        }
        actions={
          <Button variant="primary" size="sm" leftIcon={<Plus className="w-4 h-4" />} onClick={() => setShowCreatePlan(true)}>
            {isFa ? 'پلن جدید' : 'Create Plan'}
          </Button>
        }
      />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {plansData.plans?.map((p: any) => (
          <Card key={p.id} padding="lg" className="space-y-3.5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="font-bold text-base text-[var(--vr-ink)]">{isFa ? p.nameFa : p.nameEn}</div>
                <div className="text-[11px] text-[var(--vr-muted)] font-mono-tabular">
                  {p.slug} · v{p.version}
                </div>
              </div>
              <StatusBadge tone={p.isArchived ? 'danger' : p.isActive ? 'success' : 'warning'}>
                {p.isArchived ? (isFa ? 'بایگانی‌شده' : 'archived') : p.isActive ? (isFa ? 'فعال' : 'active') : isFa ? 'غیرفعال' : 'inactive'}
              </StatusBadge>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs tabular-nums p-3.5 vr-card-subtle">
              <div>
                {isFa ? 'ماهانه:' : 'Monthly:'} <strong>{formatToman(p.monthlyToman, locale)}</strong>
              </div>
              <div>
                {isFa ? 'سالانه:' : 'Annual:'} <strong>{formatToman(p.annualToman, locale)}</strong>
              </div>
              <div>
                {isFa ? 'ظرفیت:' : 'Max users:'} {formatNumber(p.maxParticipants, locale)}
              </div>
              <div>
                {isFa ? 'آزمایشی:' : 'Trial:'} {formatNumber(p.trialDays, locale)}d
              </div>
              <div>
                {isFa ? 'حداکثر مدت:' : 'Duration:'} {formatNumber(p.maxDurationMinutes, locale)}m
              </div>
              <div>
                {isFa ? 'اعتبار AI:' : 'AI Credits:'} {formatNumber(p.aiMonthlyCredits, locale)}
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button
                variant="primary"
                size="xs"
                leftIcon={<Pencil className="w-3.5 h-3.5" />}
                onClick={() =>
                  setEditingPlan({
                    ...p,
                    introMonthlyToman: p.introMonthlyToman ?? '',
                    promoMonthlyToman: p.promoMonthlyToman ?? '',
                  })
                }
              >
                {isFa ? 'تغییر قیمت و سهمیه' : 'Edit Price & Quotas'}
              </Button>
              <Button
                variant="secondary"
                size="xs"
                onClick={async () => {
                  const r = await authFetch(`/api/admin/plans/${p.id}`, {
                    method: 'PATCH',
                    body: JSON.stringify({ isActive: !p.isActive, isArchived: false }),
                  });
                  if (!r.ok) {
                    onError((await r.json().catch(() => ({}))).error || 'Failed');
                    return;
                  }
                  await onReload();
                  onSuccess(p.isActive ? (isFa ? 'پلن غیرفعال شد.' : 'Plan deactivated.') : isFa ? 'پلن فعال شد.' : 'Plan activated.');
                }}
              >
                {p.isActive ? (isFa ? 'غیرفعال' : 'Deactivate') : isFa ? 'فعال' : 'Activate'}
              </Button>
              <Button
                variant="ghost"
                size="xs"
                className="text-[var(--vr-danger)]"
                onClick={async () => {
                  const r = await authFetch(`/api/admin/plans/${p.id}`, {
                    method: 'PATCH',
                    body: JSON.stringify({ isArchived: !p.isArchived }),
                  });
                  if (!r.ok) {
                    onError((await r.json().catch(() => ({}))).error || 'Failed');
                    return;
                  }
                  await onReload();
                  onSuccess(isFa ? 'وضعیت بایگانی پلن به‌روزرسانی شد.' : 'Archive status updated.');
                }}
              >
                {p.isArchived ? (isFa ? 'خروج از بایگانی' : 'Unarchive') : isFa ? 'بایگانی' : 'Archive'}
              </Button>
            </div>
          </Card>
        ))}
      </div>

      {Array.isArray(plansData.priceVersions) && plansData.priceVersions.length > 0 && (
        <Card padding="lg" className="space-y-3">
          <h2 className="text-sm font-bold text-[var(--vr-ink)]">
            {isFa ? 'تاریخچه نسخه‌های قیمت پلن‌ها' : 'Plan Price Version History'}
          </h2>
          <div className="max-h-60 overflow-y-auto fv-palette-scroll divide-y divide-[var(--vr-border)] text-xs">
            {plansData.priceVersions.map((pv: any) => {
              const matchedPlan = plansData.plans?.find((pl: any) => pl.id === pv.planId);
              return (
                <div key={pv.id} className="flex flex-wrap items-center justify-between gap-2 py-2 tabular-nums">
                  <span className="font-semibold text-[var(--vr-ink)]">
                    {matchedPlan ? (isFa ? matchedPlan.nameFa : matchedPlan.nameEn) : `Plan #${pv.planId}`} · v{pv.version}
                  </span>
                  <span>
                    {formatToman(pv.monthlyToman, locale)} / {formatToman(pv.annualToman, locale)}
                  </span>
                  <span className="text-[var(--vr-muted)]">{pv.createdAt ? formatDateTime(pv.createdAt, locale) : '-'}</span>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {/* Edit Plan Modal */}
      <Modal
        open={Boolean(editingPlan)}
        onClose={() => setEditingPlan(null)}
        title={
          editingPlan
            ? isFa ? `تغییر قیمت و مشخصات «${editingPlan.nameFa}»` : `Edit Price & Quotas: ${editingPlan.nameEn}`
            : ''
        }
        description={editingPlan ? `${editingPlan.slug} · current v${editingPlan.version}` : ''}
        size="lg"
        closeLabel={isFa ? 'بستن' : 'Close'}
      >
        {editingPlan && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setPlanSaving(true);
              try {
                const r = await authFetch(`/api/admin/plans/${editingPlan.id}`, {
                  method: 'PATCH',
                  body: JSON.stringify({
                    nameFa: editingPlan.nameFa,
                    nameEn: editingPlan.nameEn,
                    monthlyToman: Number(editingPlan.monthlyToman || 0),
                    annualToman: Number(editingPlan.annualToman || 0),
                    introMonthlyToman:
                      editingPlan.introMonthlyToman === '' ? null : Number(editingPlan.introMonthlyToman),
                    promoMonthlyToman:
                      editingPlan.promoMonthlyToman === '' ? null : Number(editingPlan.promoMonthlyToman),
                    trialDays: Number(editingPlan.trialDays || 0),
                    maxParticipants: Number(editingPlan.maxParticipants || 25),
                    maxDurationMinutes: Number(editingPlan.maxDurationMinutes || 120),
                    maxRooms: Number(editingPlan.maxRooms || 2),
                    maxMembers: Number(editingPlan.maxMembers || 10),
                    storageQuotaMb: Number(editingPlan.storageQuotaMb || 500),
                    aiMonthlyCredits: Number(editingPlan.aiMonthlyCredits || 0),
                    recordingAllowed: Boolean(editingPlan.recordingAllowed),
                    breakoutAllowed: Boolean(editingPlan.breakoutAllowed),
                    apiAllowed: Boolean(editingPlan.apiAllowed),
                    webhooksAllowed: Boolean(editingPlan.webhooksAllowed),
                  }),
                });
                const d = await r.json();
                if (!r.ok) throw new Error(d.error || 'Failed to update plan');
                setEditingPlan(null);
                await onReload();
                onSuccess(
                  isFa
                    ? 'نسخه جدید قیمت و سهمیه پلن ذخیره شد (اشتراک‌های قبلی دست‌نخورده ماندند).'
                    : 'New plan price version saved cleanly.',
                );
              } catch (err: unknown) {
                onError(err instanceof Error ? err.message : 'Unable to save plan changes');
              } finally {
                setPlanSaving(false);
              }
            }}
            className="space-y-4"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <FormField label={isFa ? 'نام فارسی پلن' : 'Name (FA)'} required>
                <Input required value={editingPlan.nameFa} onChange={(e) => setEditingPlan({ ...editingPlan, nameFa: e.target.value })} />
              </FormField>
              <FormField label={isFa ? 'نام انگلیسی پلن' : 'Name (EN)'} required>
                <Input required dir="ltr" value={editingPlan.nameEn} onChange={(e) => setEditingPlan({ ...editingPlan, nameEn: e.target.value })} />
              </FormField>
              <FormField label={isFa ? 'قیمت ماهانه (تومان)' : 'Monthly Price (Toman)'} hint={formatToman(Number(editingPlan.monthlyToman || 0), locale)} required>
                <Input
                  required
                  type="number"
                  min={0}
                  dir="ltr"
                  value={editingPlan.monthlyToman}
                  onChange={(e) => setEditingPlan({ ...editingPlan, monthlyToman: e.target.value })}
                />
              </FormField>
              <FormField label={isFa ? 'قیمت سالانه (تومان)' : 'Annual Price (Toman)'} hint={formatToman(Number(editingPlan.annualToman || 0), locale)} required>
                <Input
                  required
                  type="number"
                  min={0}
                  dir="ltr"
                  value={editingPlan.annualToman}
                  onChange={(e) => setEditingPlan({ ...editingPlan, annualToman: e.target.value })}
                />
              </FormField>
              <FormField label={isFa ? 'قیمت تشویقی (اختیاری)' : 'Promo Monthly (optional)'}>
                <Input
                  type="number"
                  min={0}
                  dir="ltr"
                  value={editingPlan.promoMonthlyToman}
                  onChange={(e) => setEditingPlan({ ...editingPlan, promoMonthlyToman: e.target.value })}
                />
              </FormField>
              <FormField label={isFa ? 'دوره آزمایشی (روز)' : 'Trial Days'}>
                <Input
                  type="number"
                  min={0}
                  dir="ltr"
                  value={editingPlan.trialDays}
                  onChange={(e) => setEditingPlan({ ...editingPlan, trialDays: e.target.value })}
                />
              </FormField>
              <FormField label={isFa ? 'حداکثر شرکت‌کننده' : 'Max Participants'}>
                <Input
                  type="number"
                  min={2}
                  dir="ltr"
                  value={editingPlan.maxParticipants}
                  onChange={(e) => setEditingPlan({ ...editingPlan, maxParticipants: e.target.value })}
                />
              </FormField>
              <FormField label={isFa ? 'سقف مدت جلسه (دقیقه)' : 'Max Duration (min)'}>
                <Input
                  type="number"
                  min={15}
                  dir="ltr"
                  value={editingPlan.maxDurationMinutes}
                  onChange={(e) => setEditingPlan({ ...editingPlan, maxDurationMinutes: e.target.value })}
                />
              </FormField>
              <FormField label={isFa ? 'حداکثر اعضا' : 'Max Org Members'}>
                <Input
                  type="number"
                  min={1}
                  dir="ltr"
                  value={editingPlan.maxMembers}
                  onChange={(e) => setEditingPlan({ ...editingPlan, maxMembers: e.target.value })}
                />
              </FormField>
              <FormField label={isFa ? 'اعتبار ماهانه AI' : 'AI Monthly Credits'}>
                <Input
                  type="number"
                  min={0}
                  dir="ltr"
                  value={editingPlan.aiMonthlyCredits}
                  onChange={(e) => setEditingPlan({ ...editingPlan, aiMonthlyCredits: e.target.value })}
                />
              </FormField>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
              {[
                { key: 'recordingAllowed', label: isFa ? 'ضبط ابری' : 'Recording' },
                { key: 'breakoutAllowed', label: isFa ? 'اتاق گروهی' : 'Breakouts' },
                { key: 'apiAllowed', label: isFa ? 'دسترسی API' : 'API Access' },
                { key: 'webhooksAllowed', label: isFa ? 'وب‌هوک‌ها' : 'Webhooks' },
              ].map((flag) => (
                <div key={flag.key} className="vr-card-subtle p-2.5">
                  <Checkbox
                    checked={Boolean(editingPlan[flag.key])}
                    onChange={(e) => setEditingPlan({ ...editingPlan, [flag.key]: e.target.checked })}
                    label={flag.label}
                  />
                </div>
              ))}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--vr-border)]">
              <Button variant="secondary" size="sm" onClick={() => setEditingPlan(null)}>
                {isFa ? 'انصراف' : 'Cancel'}
              </Button>
              <Button type="submit" variant="primary" size="sm" loading={planSaving}>
                {isFa ? 'ثبت قیمت و ذخیره پلن' : 'Save Price Version'}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Create Plan Modal */}
      <Modal
        open={showCreatePlan}
        onClose={() => setShowCreatePlan(false)}
        title={isFa ? 'ایجاد پلن جدید' : 'Create Plan'}
        size="sm"
        closeLabel={isFa ? 'بستن' : 'Close'}
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const r = await authFetch('/api/admin/plans', {
              method: 'POST',
              body: JSON.stringify({
                ...newPlanForm,
                monthlyToman: Number(newPlanForm.monthlyToman),
                annualToman: Number(newPlanForm.annualToman),
                maxParticipants: Number(newPlanForm.maxParticipants),
                trialDays: Number(newPlanForm.trialDays),
                storageQuotaMb: Number(newPlanForm.storageQuotaMb),
              }),
            });
            if (!r.ok) {
              onError((await r.json()).error || 'Failed');
              return;
            }
            setShowCreatePlan(false);
            await onReload();
            onSuccess(isFa ? 'پلن جدید ایجاد شد.' : 'Plan created.');
          }}
          className="space-y-3"
        >
          <FormField label="Slug" required>
            <Input
              required
              dir="ltr"
              placeholder="enterprise"
              value={newPlanForm.slug}
              onChange={(e) => setNewPlanForm((f) => ({ ...f, slug: e.target.value }))}
            />
          </FormField>
          <FormField label={isFa ? 'نام فارسی' : 'Name (FA)'} required>
            <Input
              required
              value={newPlanForm.nameFa}
              onChange={(e) => setNewPlanForm((f) => ({ ...f, nameFa: e.target.value }))}
            />
          </FormField>
          <FormField label="Name (EN)">
            <Input
              dir="ltr"
              value={newPlanForm.nameEn}
              onChange={(e) => setNewPlanForm((f) => ({ ...f, nameEn: e.target.value }))}
            />
          </FormField>
          <div className="grid grid-cols-2 gap-2.5">
            <FormField label={isFa ? 'ماهانه (تومان)' : 'Monthly Toman'}>
              <Input
                type="number"
                value={newPlanForm.monthlyToman}
                onChange={(e) => setNewPlanForm((f) => ({ ...f, monthlyToman: e.target.value }))}
              />
            </FormField>
            <FormField label={isFa ? 'سالانه (تومان)' : 'Annual Toman'}>
              <Input
                type="number"
                value={newPlanForm.annualToman}
                onChange={(e) => setNewPlanForm((f) => ({ ...f, annualToman: e.target.value }))}
              />
            </FormField>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--vr-border)]">
            <Button variant="secondary" size="sm" onClick={() => setShowCreatePlan(false)}>
              {isFa ? 'انصراف' : 'Cancel'}
            </Button>
            <Button type="submit" variant="primary" size="sm">
              {isFa ? 'ثبت پلن' : 'Save Plan'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export interface PaymentsModuleProps {
  paymentsData: any;
  paymentStatusFilter: string;
  onStatusFilterChange: (v: string) => void;
  hasPerm: (p: string) => boolean;
  locale: Locale;
  onReload: () => Promise<void>;
  onDownloadCsv: (url: string, filename: string) => void;
}

export const PaymentsModule: React.FC<PaymentsModuleProps> = ({
  paymentsData,
  paymentStatusFilter,
  onStatusFilterChange,
  hasPerm,
  locale,
  onReload,
  onDownloadCsv,
}) => {
  const isFa = locale === 'fa';
  const [refundTarget, setRefundTarget] = useState<any | null>(null);
  const [refunding, setRefunding] = useState(false);

  const confirmRefund = async () => {
    if (!refundTarget) return;
    setRefunding(true);
    try {
      await authFetch(`/api/admin/payments/${refundTarget.id}/refund`, { method: 'POST', body: JSON.stringify({}) });
      setRefundTarget(null);
      await onReload();
    } finally {
      setRefunding(false);
    }
  };

  if (!paymentsData) return null;

  const canRefund = hasPerm(PLATFORM_PERMISSIONS.PAYMENTS_REFUND);

  return (
    <div className="space-y-4">
      <PageHeader
        title={isFa ? 'پرداخت‌ها و فاکتورها' : 'Payments & Transactions'}
        actions={
          <div className="flex items-center gap-2">
            <Select selectSize="sm" value={paymentStatusFilter} onChange={(e) => onStatusFilterChange(e.target.value)}>
              <option value="">{isFa ? 'همه وضعیت‌ها' : 'All Statuses'}</option>
              <option value="verified">verified</option>
              <option value="pending">pending</option>
              <option value="failed">failed</option>
              <option value="refunded">refunded</option>
            </Select>
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<Download className="w-3.5 h-3.5" />}
              onClick={() => onDownloadCsv('/api/admin/payments/export', 'vornroom-payments.csv')}
            >
              CSV
            </Button>
          </div>
        }
      />

      {(!paymentsData.payments || paymentsData.payments.length === 0) ? (
        <EmptyState title={isFa ? 'تراکنشی یافت نشد' : 'No transactions found'} className="py-8" />
      ) : (
        <>
          <div className="md:hidden space-y-3">
            {paymentsData.payments.map((p: any) => (
              <Card key={p.id} padding="md" className="space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold font-mono-tabular text-[var(--vr-ink)]">{p.referenceCode}</span>
                  <StatusBadge
                    tone={p.status === 'verified' ? 'success' : p.status === 'pending' ? 'warning' : 'danger'}
                  >
                    {p.status}
                  </StatusBadge>
                </div>
                <div className="text-[var(--vr-muted)]">
                  {p.organizationName} · {p.planNameFa}
                </div>
                <div className="flex items-center justify-between pt-1">
                  <span className="tabular-nums font-bold text-sm text-[var(--vr-ink)]">
                    {formatToman(p.amountToman, locale)}
                  </span>
                  {p.status === 'verified' && paymentsData.refundsSupported && canRefund && (
                    <Button variant="destructive" size="xs" onClick={() => setRefundTarget(p)}>
                      {isFa ? 'ثبت بازپرداخت' : 'Refund'}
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
                  <th className="p-3 text-start font-semibold">{isFa ? 'کد مرجع / فاکتور' : 'Ref / Invoice'}</th>
                  <th className="p-3 text-start font-semibold">{isFa ? 'سازمان' : 'Organization'}</th>
                  <th className="p-3 text-start font-semibold">{isFa ? 'مبلغ' : 'Amount'}</th>
                  <th className="p-3 text-start font-semibold">{isFa ? 'وضعیت' : 'Status'}</th>
                  <th className="p-3 text-end font-semibold">{isFa ? 'عملیات' : 'Actions'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--vr-border)]">
                {paymentsData.payments.map((p: any) => (
                  <tr key={p.id} className="hover:bg-[var(--vr-surface-subtle)]/60">
                    <td className="p-3 font-mono-tabular">
                      <div className="font-semibold text-[var(--vr-ink)]">{p.referenceCode}</div>
                      <div className="text-[11px] text-[var(--vr-muted)]">{p.invoiceNumber || '-'}</div>
                    </td>
                    <td className="p-3">
                      {p.organizationName} · {p.planNameFa}
                    </td>
                    <td className="p-3 tabular-nums font-medium">{formatToman(p.amountToman, locale)}</td>
                    <td className="p-3">
                      <StatusBadge
                        tone={p.status === 'verified' ? 'success' : p.status === 'pending' ? 'warning' : 'danger'}
                      >
                        {p.status}
                      </StatusBadge>
                    </td>
                    <td className="p-3 text-end">
                      {p.status === 'verified' && paymentsData.refundsSupported && canRefund && (
                        <Button variant="destructive" size="xs" onClick={() => setRefundTarget(p)}>
                          {isFa ? 'ثبت بازپرداخت' : 'Refund'}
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
        open={Boolean(refundTarget)}
        onClose={() => setRefundTarget(null)}
        onConfirm={() => void confirmRefund()}
        destructive
        busy={refunding}
        title={isFa ? 'بازپرداخت این تراکنش ثبت شود؟' : 'Record refund for this payment?'}
        description={
          refundTarget ? `${refundTarget.referenceCode} · ${formatToman(refundTarget.amountToman, locale)}` : ''
        }
        confirmLabel={isFa ? 'ثبت بازپرداخت' : 'Confirm Refund'}
        cancelLabel={isFa ? 'انصراف' : 'Cancel'}
      />
    </div>
  );
};

export interface CouponsModuleProps {
  couponsData: any;
  locale: Locale;
  onReload: () => Promise<void>;
  onError: (msg: string) => void;
}

export const CouponsModule: React.FC<CouponsModuleProps> = ({
  couponsData,
  locale,
  onReload,
  onError,
}) => {
  const isFa = locale === 'fa';
  const [form, setForm] = useState({
    code: '',
    discountType: 'percent',
    discountValue: '20',
    maxRedemptions: '100',
    description: '',
  });

  if (!couponsData) return null;

  return (
    <div className="space-y-5">
      <PageHeader title={isFa ? 'کدهای تخفیف پلتفرم' : 'Platform Coupons & Discounts'} />

      <Card padding="md">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const r = await authFetch('/api/admin/coupons', {
              method: 'POST',
              body: JSON.stringify({
                ...form,
                discountValue: Number(form.discountValue),
                maxRedemptions: Number(form.maxRedemptions),
              }),
            });
            if (!r.ok) {
              onError((await r.json()).error || 'Failed');
              return;
            }
            setForm({ code: '', discountType: 'percent', discountValue: '20', maxRedemptions: '100', description: '' });
            await onReload();
          }}
          className="grid grid-cols-1 sm:grid-cols-5 gap-2.5 text-xs"
        >
          <Input
            required
            inputSize="sm"
            dir="ltr"
            placeholder="CODE20"
            value={form.code}
            onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))}
            className="font-mono-tabular uppercase"
          />
          <Select
            selectSize="sm"
            value={form.discountType}
            onChange={(e) => setForm((f) => ({ ...f, discountType: e.target.value }))}
          >
            <option value="percent">{isFa ? 'درصدی (%)' : 'Percent (%)'}</option>
            <option value="fixed">{isFa ? 'مبلغ ثابت (تومان)' : 'Fixed Toman'}</option>
          </Select>
          <Input
            required
            inputSize="sm"
            type="number"
            placeholder="Value"
            value={form.discountValue}
            onChange={(e) => setForm((f) => ({ ...f, discountValue: e.target.value }))}
          />
          <Input
            required
            inputSize="sm"
            type="number"
            placeholder="Max uses"
            value={form.maxRedemptions}
            onChange={(e) => setForm((f) => ({ ...f, maxRedemptions: e.target.value }))}
          />
          <Button type="submit" variant="primary" size="sm">
            {isFa ? 'ایجاد کد' : 'Create Coupon'}
          </Button>
        </form>
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {couponsData.coupons?.map((c: any) => (
          <Card key={c.id} padding="md" className="flex items-center justify-between gap-3 text-xs">
            <div>
              <div className="font-bold font-mono-tabular text-[var(--vr-ink)]">
                {c.code} · {c.discountType === 'percent' ? `${c.discountValue}%` : formatToman(c.discountValue, locale)}
              </div>
              <div className="text-[var(--vr-muted)] tabular-nums">
                {c.usedCount} / {c.maxUses} used
              </div>
            </div>
            <div className="flex gap-1.5 shrink-0">
              <Button
                variant="secondary"
                size="xs"
                onClick={async () => {
                  await authFetch(`/api/admin/coupons/${c.id}`, {
                    method: 'PATCH',
                    body: JSON.stringify({ active: !c.active }),
                  });
                  await onReload();
                }}
              >
                {c.active ? (isFa ? 'غیرفعال' : 'Disable') : isFa ? 'فعال' : 'Enable'}
              </Button>
              <Button
                variant="ghost"
                size="xs"
                iconOnly
                aria-label="Delete coupon"
                className="text-[var(--vr-danger)]"
                onClick={async () => {
                  await authFetch(`/api/admin/coupons/${c.id}`, { method: 'DELETE' });
                  await onReload();
                }}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </Button>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
};
