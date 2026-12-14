import React, { useState } from 'react';
import { BarChart3, Download, FileSpreadsheet } from 'lucide-react';
import { formatDuration, formatNumber, type Locale } from '../../shared/i18n.ts';
import type { AttendanceRow } from '../../shared/types.ts';
import { authFetch } from '../../lib/authClient.ts';
import { Button, Card, EmptyState, FormField, Input, Modal, PageHeader, StatusBadge } from '../ui/index.ts';

export interface AttendanceTabProps {
  orgId: string;
  overview: any[];
  locale: Locale;
  canExport: boolean;
  canCorrect: boolean;
}

export const AttendanceTab: React.FC<AttendanceTabProps> = ({
  orgId,
  overview,
  locale,
  canExport,
  canCorrect,
}) => {
  const isFa = locale === 'fa';
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [rows, setRows] = useState<AttendanceRow[]>([]);
  const [correctTarget, setCorrectTarget] = useState<AttendanceRow | null>(null);
  const [correctMinutes, setCorrectMinutes] = useState(5);
  const [correctReason, setCorrectReason] = useState('');

  const loadSessionAttendance = async (sessionId: string) => {
    setSelectedSessionId(sessionId);
    const resp = await authFetch(`/api/orgs/${orgId}/sessions/${sessionId}/attendance`);
    const data = await resp.json();
    setRows(data.attendance || []);
  };

  const submitCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSessionId || !correctTarget) return;
    await authFetch(`/api/orgs/${orgId}/sessions/${selectedSessionId}/attendance/correct`, {
      method: 'POST',
      body: JSON.stringify({
        participantKey: correctTarget.participantKey,
        deltaMinutes: correctMinutes,
        reason: correctReason,
      }),
    });
    setCorrectTarget(null);
    setCorrectReason('');
    await loadSessionAttendance(selectedSessionId);
  };

  const downloadFile = async (sessionId: string, format: 'csv' | 'xlsx') => {
    const resp = await authFetch(`/api/orgs/${orgId}/sessions/${sessionId}/attendance/export?format=${format}`);
    const blob = await resp.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `attendance-${sessionId}.${format}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={isFa ? 'گزارش حضور و غیاب' : 'Attendance Logs'}
        description={
          isFa
            ? 'محاسبه دقیق صرفاً بر اساس بازه‌های واقعی اتصال شبکه (بدون هرگونه ردیابی چهره).'
            : 'Measured strictly from actual connection segments; no biometric or gaze tracking.'
        }
      />

      <Card padding="lg" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm sm:text-base font-bold text-[var(--vr-ink)]">
            {isFa ? 'نمای کلی جلسه‌ها' : 'Organization Attendance Overview'}
          </h2>
        </div>

        {overview.length === 0 ? (
          <EmptyState
            icon={<BarChart3 className="w-5 h-5" />}
            title={isFa ? 'هنوز آماری ثبت نشده' : 'No session attendance recorded yet'}
            description={isFa ? 'پس از برگزاری اولین جلسه، آمار حضور در اینجا نمایش داده می‌شود.' : 'Attendance records appear here after your first session.'}
            className="py-8"
          />
        ) : (
          <div className="overflow-x-auto fv-palette-scroll">
            <svg viewBox="0 0 640 160" className="min-w-[480px] w-full h-40 text-[var(--vr-ink)]">
              <defs>
                <pattern id="vrAttendanceStripe" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                  <line x1="0" y1="0" x2="0" y2="6" stroke="var(--vr-accent)" strokeWidth="2.5" strokeOpacity="0.65" />
                </pattern>
              </defs>
              {overview.slice(0, 8).map((s, idx) => {
                const maxCount = Math.max(1, ...overview.map((x) => x.attendeeCount || 1));
                const barH = Math.max(12, Math.round(((s.attendeeCount || 0) / maxCount) * 95));
                const x = 20 + idx * 76;
                return (
                  <g key={s.sessionId} onClick={() => void loadSessionAttendance(s.sessionId)} className="cursor-pointer">
                    <rect
                      x={x}
                      y={115 - barH}
                      width="44"
                      height={barH}
                      rx="6"
                      fill="url(#vrAttendanceStripe)"
                      stroke="var(--vr-accent)"
                      strokeWidth="1.5"
                    />
                    <text x={x + 22} y={108 - barH} textAnchor="middle" fontSize="11" fill="currentColor">
                      {s.attendeeCount}
                    </text>
                    <text x={x + 22} y={136} textAnchor="middle" fontSize="10" fill="currentColor">
                      {s.title.slice(0, 9)}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        )}
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <Card padding="md" className="lg:col-span-5 space-y-2">
          <h3 className="text-sm font-bold text-[var(--vr-ink)] px-1">{isFa ? 'انتخاب جلسه' : 'Select Session'}</h3>
          {overview.length === 0 ? (
            <p className="text-xs text-[var(--vr-muted)] px-1 py-2">
              {isFa ? 'جلسه‌ای موجود نیست.' : 'No sessions available.'}
            </p>
          ) : (
            <div className="space-y-1.5">
              {overview.map((s) => {
                const selected = selectedSessionId === s.sessionId;
                return (
                  <button
                    key={s.sessionId}
                    type="button"
                    onClick={() => void loadSessionAttendance(s.sessionId)}
                    className={`w-full p-3 rounded-[var(--vr-radius-md)] text-start border cursor-pointer transition-colors ${
                      selected
                        ? 'bg-[var(--vr-primary-soft)] border-[var(--vr-accent)]'
                        : 'border-transparent hover:bg-[var(--vr-surface-subtle)]'
                    }`}
                  >
                    <div className="font-semibold text-sm text-[var(--vr-ink)] truncate">{s.title}</div>
                    <div className="text-xs text-[var(--vr-muted)] tabular-nums mt-0.5">
                      {formatNumber(s.attendeeCount, locale)} {isFa ? 'نفر' : 'attendees'} ·{' '}
                      {formatDuration(s.totalDurationSeconds, locale)}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </Card>

        <Card padding="md" className="lg:col-span-7 space-y-4">
          {selectedSessionId ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--vr-border)]">
                <h3 className="text-sm font-bold text-[var(--vr-ink)]">
                  {isFa ? 'جزئیات حضور' : 'Participant Presence'}
                </h3>
                {canExport && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      variant="secondary"
                      size="sm"
                      leftIcon={<Download className="w-3.5 h-3.5" />}
                      onClick={() => void downloadFile(selectedSessionId, 'csv')}
                    >
                      CSV
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      leftIcon={<FileSpreadsheet className="w-3.5 h-3.5" />}
                      onClick={() => void downloadFile(selectedSessionId, 'xlsx')}
                    >
                      XLSX
                    </Button>
                    <Button variant="secondary" size="sm" onClick={() => window.print()}>
                      {isFa ? 'چاپ' : 'Print'}
                    </Button>
                  </div>
                )}
              </div>

              {rows.length === 0 ? (
                <EmptyState title={isFa ? 'شرکت‌کننده‌ای ثبت نشده' : 'No attendees logged'} className="py-8" />
              ) : (
                <div className="space-y-2.5">
                  {rows.map((row) => (
                    <div key={row.participantKey} className="vr-card-subtle p-3.5 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="font-semibold text-sm text-[var(--vr-ink)]">{row.displayName}</span>
                          <span className="text-xs text-[var(--vr-muted)] ms-2">
                            ({row.role}
                            {row.isGuest ? (isFa ? ' · مهمان' : ' · Guest') : ''})
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <StatusBadge tone="primary">
                            <span className="tabular-nums">{formatDuration(row.finalDurationSeconds, locale)}</span>
                          </StatusBadge>
                          {canCorrect && (
                            <Button variant="ghost" size="sm" onClick={() => setCorrectTarget(row)}>
                              {isFa ? 'ویرایش' : 'Correct'}
                            </Button>
                          )}
                        </div>
                      </div>
                      <div className="text-[11px] text-[var(--vr-muted)] tabular-nums">
                        {isFa ? 'اتصال مجدد:' : 'Reconnects:'} {formatNumber(row.reconnectCount, locale)} ·{' '}
                        {isFa ? 'بازه‌ها:' : 'Segments:'} {formatNumber(row.segments.length, locale)}
                        {row.corrections.length > 0 &&
                          ` · ${isFa ? 'اصلاح:' : 'Correction:'} ${Math.round(row.correctionSeconds / 60)}m`}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : (
            <EmptyState
              title={isFa ? 'یک جلسه را انتخاب کنید' : 'Select a session'}
              description={isFa ? 'برای مشاهده جزئیات حضور، یکی از جلسات سمت مقابل را انتخاب کنید.' : 'Choose a session from the list to inspect presence logs.'}
              className="py-12"
            />
          )}
        </Card>
      </div>

      {/* Attendance Correction Modal */}
      <Modal
        open={Boolean(correctTarget)}
        onClose={() => setCorrectTarget(null)}
        title={correctTarget ? (isFa ? `اصلاح زمان حضور: ${correctTarget.displayName}` : `Audited Correction: ${correctTarget.displayName}`) : ''}
        size="sm"
        closeLabel={isFa ? 'بستن' : 'Close'}
      >
        <form onSubmit={submitCorrection} className="space-y-3">
          <FormField label={isFa ? 'تغییر بر حسب دقیقه (+ یا -)' : 'Delta minutes (+ or -)'}>
            <Input
              type="number"
              value={correctMinutes}
              onChange={(e) => setCorrectMinutes(Number(e.target.value))}
              className="tabular-nums"
            />
          </FormField>
          <FormField label={isFa ? 'دلیل تغییر (ثبت در گزارش ممیزی)' : 'Audit reason'} required>
            <Input
              required
              value={correctReason}
              onChange={(e) => setCorrectReason(e.target.value)}
              placeholder={isFa ? 'مثلاً: اختلال موقت اینترنت فراگیر' : 'e.g. Temporary ISP drop'}
            />
          </FormField>
          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--vr-border)]">
            <Button variant="secondary" size="sm" onClick={() => setCorrectTarget(null)}>
              {isFa ? 'انصراف' : 'Cancel'}
            </Button>
            <Button type="submit" variant="primary" size="sm">
              {isFa ? 'ثبت اصلاح' : 'Apply'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
