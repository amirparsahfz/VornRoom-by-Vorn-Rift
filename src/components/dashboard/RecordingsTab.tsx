import React from 'react';
import { Download, Sparkles, Trash2, Video } from 'lucide-react';
import { COPY, formatDateTime, formatDuration, type Locale } from '../../shared/i18n.ts';
import { authFetch } from '../../lib/authClient.ts';
import { Button, Card, EmptyState, PageHeader, SearchInput, StatusBadge } from '../ui/index.ts';

export interface RecordingsTabProps {
  orgId: string;
  recordings: any[];
  aiArtifacts: any[];
  aiSearchQuery: string;
  onAiSearchChange: (q: string) => void;
  canDownloadRecording: boolean;
  canViewAi: boolean;
  canDeleteAi: boolean;
  locale: Locale;
  onReload: () => Promise<void>;
}

export const RecordingsTab: React.FC<RecordingsTabProps> = ({
  orgId,
  recordings,
  aiArtifacts,
  aiSearchQuery,
  onAiSearchChange,
  canDownloadRecording,
  canViewAi,
  canDeleteAi,
  locale,
  onReload,
}) => {
  const isFa = locale === 'fa';
  const t = COPY[locale];

  return (
    <div className="space-y-6">
      <PageHeader
        title={isFa ? 'ضبط جلسه‌ها و بایگانی هوشمند' : 'Recordings & AI Archive'}
        description={
          isFa
            ? 'ویدیوهای ضبط‌شده توسط میزبان و خلاصه متنی جلسات'
            : 'Host-recorded session videos and AI-generated transcripts'
        }
      />

      {canDownloadRecording && (
        <Card padding="lg" className="space-y-4">
          <h2 className="text-base font-bold text-[var(--vr-ink)]">
            {isFa ? 'ویدیوهای ضبط‌شده' : 'Manual Recordings Library'}
          </h2>
          {recordings.length === 0 ? (
            <EmptyState
              icon={<Video className="w-5 h-5" />}
              title={isFa ? 'هنوز جلسه‌ای ضبط نشده' : 'No manual recordings saved yet'}
              description={isFa ? 'در اتاق زنده دکمه ضبط را بزنید تا فایل خروجی اینجا ذخیره شود.' : 'Start a recording inside any live room to see files here.'}
              className="py-8"
            />
          ) : (
            <div className="space-y-2.5">
              {recordings.map((rec) => (
                <div
                  key={rec.id}
                  className="vr-card-subtle p-3.5 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-sm text-[var(--vr-ink)] truncate">{rec.sessionTitle}</div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--vr-muted)] tabular-nums mt-0.5">
                      <StatusBadge tone={rec.status === 'ready' ? 'success' : 'neutral'}>{rec.status}</StatusBadge>
                      <span>{formatDuration(rec.durationSeconds, locale)}</span>
                      <span>·</span>
                      <span>{formatDateTime(rec.createdAt, locale)}</span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {rec.status === 'ready' && (
                      <Button
                        variant="primary"
                        size="sm"
                        leftIcon={<Download className="w-3.5 h-3.5" />}
                        onClick={async () => {
                          const r = await authFetch(`/api/orgs/${orgId}/recordings/${rec.id}/download-url`);
                          const d = await r.json();
                          if (d.url) {
                            const a = document.createElement('a');
                            a.href = d.url;
                            const ext = rec.mimeType === 'video/webm' ? 'webm' : 'mp4';
                            a.download = `recording-${rec.id}.${ext}`;
                            a.click();
                          }
                        }}
                      >
                        {isFa ? 'دانلود MP4' : 'Download MP4'}
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      leftIcon={<Trash2 className="w-3.5 h-3.5" />}
                      className="text-[var(--vr-danger)]"
                      onClick={async () => {
                        await authFetch(`/api/orgs/${orgId}/recordings/${rec.id}`, { method: 'DELETE' });
                        await onReload();
                      }}
                    >
                      {isFa ? 'حذف' : 'Delete'}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {canViewAi && (
        <Card padding="lg" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[var(--vr-ink)]">
                {isFa ? 'متن و خلاصه جلسه‌ها' : 'AI Transcripts & Summaries'}
              </h2>
              <p className="text-xs text-[var(--vr-muted)] mt-0.5">{t.aiMachineNotice}</p>
            </div>
            <div className="w-full sm:w-64">
              <SearchInput
                inputSize="sm"
                value={aiSearchQuery}
                onChange={(e) => onAiSearchChange(e.target.value)}
                onClear={() => onAiSearchChange('')}
                placeholder={isFa ? 'جستجو در متن…' : 'Search transcripts...'}
              />
            </div>
          </div>

          {aiArtifacts.length === 0 ? (
            <EmptyState
              icon={<Sparkles className="w-5 h-5" />}
              title={isFa ? 'موردی پیدا نشد' : 'No AI artifacts found'}
              className="py-8"
            />
          ) : (
            <div className="space-y-2.5">
              {aiArtifacts.map((art) => (
                <div key={art.id} className="vr-card-subtle p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-semibold text-sm text-[var(--vr-ink)]">
                      {art.sessionTitle} · {art.artifactType} ({art.modelId})
                    </div>
                    {canDeleteAi && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-[var(--vr-danger)]"
                        onClick={async () => {
                          await authFetch(`/api/orgs/${orgId}/ai/${art.id}`, { method: 'DELETE' });
                          await onReload();
                        }}
                      >
                        {isFa ? 'حذف' : 'Delete'}
                      </Button>
                    )}
                  </div>
                  <p className="text-xs text-[var(--vr-muted)] leading-relaxed">
                    {String(art.contentJson?.summary || art.contentJson?.fullText || '').slice(0, 320)}
                  </p>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}
    </div>
  );
};
