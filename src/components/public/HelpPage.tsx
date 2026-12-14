import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, ThumbsDown, ThumbsUp } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { formatNumber } from '../../shared/i18n.ts';
import { Button } from '../ui/Button.tsx';
import { SearchInput } from '../ui/FormControls.tsx';
import { AlertBanner } from '../ui/Overlay.tsx';
import { Card, EmptyState } from '../ui/Surface.tsx';

const HELP_ARTICLES = [
  {
    id: 'getting-started',
    categoryFa: 'شروع کار',
    categoryEn: 'Getting Started',
    titleFa: 'اولین کلاست رو تو چند ثانیه راه بنداز',
    titleEn: 'Launch your first live session in seconds',
    bodyFa: 'وارد شو، از داشبورد یه جلسه بساز، قالبش رو انتخاب کن و لینک ورود رو برای شاگردات بفرست. همین‌قدر ساده.',
    bodyEn: 'Sign in, create a session from the dashboard, choose a template, and share the join link.',
  },
  {
    id: 'device-setup',
    categoryFa: 'صدا و تصویر',
    categoryEn: 'Device Setup',
    titleFa: 'میکروفونت رو تست کن، یا فقط با صدا بیا',
    titleEn: 'Test your mic, and switch to audio-only',
    bodyFa: 'قبل از اینکه وارد شی، سطح صدات رو می‌بینی. اگه نتت ضعیفه، دوربین رو خاموش کن و فقط صدا بفرست؛ کلاس همچنان روونه.',
    bodyEn: 'Check your input level before joining, then turn the camera off and keep audio on a slow connection.',
  },
  {
    id: 'hosting-class',
    categoryFa: 'کلاس آنلاین',
    categoryEn: 'Hosting a Class',
    titleFa: 'تخته سفید، و اینکه کی اجازه‌ی نوشتن داره',
    titleEn: 'Multi-page whiteboard and drawing rights',
    bodyFa: 'تخته سفید تا ۱۰ صفحه داره. از لیست آدم‌ها می‌تونی به هر شاگرد اجازه‌ی نوشتن بدی یا پسش بگیری؛ هر وقت دلت خواست.',
    bodyEn: 'The board keeps up to ten pages in sync. Grant or revoke drawing rights per learner from the people list.',
  },
  {
    id: 'moderation',
    categoryFa: 'مدیریت اتاق',
    categoryEn: 'Moderation',
    titleFa: 'راه‌های ورود و اتاق انتظار',
    titleEn: 'Join policies and the waiting lobby',
    bodyFa: 'لینک باز، دعوت‌نامه‌ی اختصاصی، رمز ورود، فقط اعضای حساب‌دار، یا تأیید خودت. برای هر جلسه یکی رو انتخاب می‌کنی.',
    bodyEn: 'Open link, invite token, passcode, account-only entry, or host-approved lobby — one per session.',
  },
  {
    id: 'attendance',
    categoryFa: 'حضور و غیاب',
    categoryEn: 'Attendance',
    titleFa: 'گزارش حضوری که می‌شه بهش اعتماد کرد',
    titleEn: 'Attendance on the server clock',
    bodyFa: 'ورود و خروج هر نفر با ساعت سرور ثبت می‌شه (نه ساعت گوشی خودش!)، برگشت‌های وسط کلاس جدا حساب می‌شن و خروجی CSV و XLSX هم داری.',
    bodyEn: 'Each join and leave is stamped by the server, reconnects are counted separately, and export runs to CSV and XLSX.',
  },
  {
    id: 'recording',
    categoryFa: 'ضبط',
    categoryEn: 'Recording',
    titleFa: 'ضبط دستی و دانلود خصوصی',
    titleEn: 'Manual recording and private downloads',
    bodyFa: 'ضبط فقط وقتی شروع می‌شه که میزبان دکمه‌ش رو بزنه، و همه تو اتاق نشونه‌ش رو می‌بینن. هیچ ضبط پنهونی در کار نیست.',
    bodyEn: 'Recording starts only when the host presses it, and everyone in the room sees the indicator.',
  },
  {
    id: 'billing',
    categoryFa: 'تعرفه‌ها',
    categoryEn: 'Billing',
    titleFa: 'پلن رایگان یا پولی؟ فرقشون چیه',
    titleEn: 'Free and paid entitlements',
    bodyFa: 'پلن رایگان برای شروع کاملاً کافیه. پلن‌های پولی ظرفیت رو بیشتر می‌کنن و ضبط، اتاق‌های گروهی و بلیط‌فروشی وبینار رو برات باز می‌کنن.',
    bodyEn: 'The free plan is enough to start. Paid plans raise capacity and unlock recording, breakouts and ticketing.',
  },
  {
    id: 'troubleshooting',
    categoryFa: 'رفع مشکل',
    categoryEn: 'Troubleshooting',
    titleFa: 'صدا قطع شد یا اینترنت پرید؟',
    titleEn: 'Mic permissions and automatic reconnects',
    bodyFa: 'اول ببین مرورگر اجازه‌ی میکروفون رو داده یا نه. وقتی اینترنت برگرده، اتاق خودش دوباره وصل می‌شه؛ لازم نیست کاری بکنی.',
    bodyEn: 'Check mic permissions in the browser. When the network returns, the room reconnects on its own.',
  },
];

export const HelpPage: React.FC = () => {
  const { locale, navigate } = useApp();
  const isFa = locale === 'fa';

  const [helpQuery, setHelpQuery] = useState('');
  const [helpCategory, setHelpCategory] = useState('all');
  const [helpStats, setHelpStats] = useState<Record<string, { yes: number; no: number }>>({});
  const [feedbackSent, setFeedbackSent] = useState<Record<string, boolean>>({});
  const [feedbackError, setFeedbackError] = useState<string | null>(null);

  const loadHelpStats = useCallback(async () => {
    try {
      const r = await fetch('/api/public/help-stats');
      if (!r.ok) return;
      const d = await r.json();
      const rows: { articleId: string; helpful: boolean; count: number }[] = Array.isArray(d.stats) ? d.stats : [];
      const next: Record<string, { yes: number; no: number }> = {};
      for (const row of rows) {
        const key = String(row.articleId);
        if (!next[key]) next[key] = { yes: 0, no: 0 };
        if (row.helpful) next[key].yes += Number(row.count) || 0;
        else next[key].no += Number(row.count) || 0;
      }
      setHelpStats(next);
    } catch {
      /* ignore optional stats */
    }
  }, []);

  useEffect(() => {
    void loadHelpStats();
  }, [loadHelpStats]);

  const sendHelpFeedback = async (articleId: string, helpful: boolean) => {
    setFeedbackError(null);
    setFeedbackSent((prev) => ({ ...prev, [articleId]: true }));
    setHelpStats((prev) => {
      const cur = prev[articleId] || { yes: 0, no: 0 };
      return {
        ...prev,
        [articleId]: helpful ? { ...cur, yes: cur.yes + 1 } : { ...cur, no: cur.no + 1 },
      };
    });
    try {
      const resp = await fetch('/api/public/help-feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ articleId, helpful, locale }),
      });
      if (!resp.ok) throw new Error('feedback');
    } catch {
      setFeedbackSent((prev) => {
        const next = { ...prev };
        delete next[articleId];
        return next;
      });
      setFeedbackError(isFa ? 'نظرت ثبت نشد. دوباره امتحان کن.' : 'Your vote was not saved. Try again.');
    }
  };

  const helpCategories = useMemo(
    () => ['all', ...Array.from(new Set(HELP_ARTICLES.map((a) => a.categoryEn)))],
    [],
  );

  const filtered = useMemo(
    () =>
      HELP_ARTICLES.filter((a) => {
        const catMatch = helpCategory === 'all' || a.categoryEn === helpCategory;
        const q = helpQuery.trim().toLowerCase();
        const qMatch =
          !q ||
          a.titleFa.toLowerCase().includes(q) ||
          a.titleEn.toLowerCase().includes(q) ||
          a.bodyFa.toLowerCase().includes(q) ||
          a.bodyEn.toLowerCase().includes(q);
        return catMatch && qMatch;
      }),
    [helpCategory, helpQuery],
  );

  return (
    <div className="vr-container py-10 sm:py-14 space-y-8">
      <header className="max-w-2xl space-y-3">
        <div className="text-xs font-semibold text-[var(--vr-accent)]">{isFa ? 'راهنمای محصول' : 'Product guide'}</div>
        <h1 className="vr-hero-title">{isFa ? 'راهنما؛ ساده و قدم‌به‌قدم' : 'The help index'}</h1>
        <p className="text-sm sm:text-base text-[var(--vr-muted)] leading-relaxed">
          {isFa
            ? 'هر مورد یه کار واقعی تو برنامه رو توضیح می‌ده. یه کلمه جستجو کن یا از دسته‌ها یکی رو انتخاب کن.'
            : 'Each entry explains one real workflow in the product. Search or filter by category.'}
        </p>
      </header>

      <div className="max-w-xl">
        <SearchInput
          value={helpQuery}
          onChange={(e) => setHelpQuery(e.target.value)}
          onClear={() => setHelpQuery('')}
          placeholder={isFa ? 'مثلاً: تخته سفید، حضور و غیاب، امنیت' : 'e.g. whiteboard, attendance, privacy'}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <aside className="lg:col-span-3 lg:sticky lg:top-20">
          <Card padding="sm" className="space-y-1">
            <div className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--vr-muted)]">
              {isFa ? 'دسته‌ها' : 'Categories'}
            </div>
            <div className="flex lg:flex-col gap-1.5 overflow-x-auto lg:overflow-visible pb-1 lg:pb-0 fv-palette-scroll">
              {helpCategories.map((cat) => {
                const sample = HELP_ARTICLES.find((a) => a.categoryEn === cat);
                const label = cat === 'all' ? (isFa ? 'همه' : 'All') : isFa ? sample?.categoryFa : cat;
                const active = helpCategory === cat;
                const count =
                  cat === 'all' ? HELP_ARTICLES.length : HELP_ARTICLES.filter((a) => a.categoryEn === cat).length;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setHelpCategory(cat)}
                    aria-pressed={active}
                    className={`lg:w-full min-h-[42px] sm:min-h-0 h-10 sm:h-9 px-3 sm:px-2.5 rounded-[var(--vr-radius-sm)] flex items-center justify-between gap-2 text-xs cursor-pointer transition-colors shrink-0 ${
                      active
                        ? 'bg-[var(--vr-primary-soft)] text-[var(--vr-primary)] dark:text-[var(--vr-peach)] font-semibold'
                        : 'text-[var(--vr-muted)] hover:bg-[var(--vr-surface-subtle)] hover:text-[var(--vr-ink)]'
                    }`}
                  >
                    <span className="whitespace-nowrap">{label}</span>
                    <span className="tabular-nums text-[11px] opacity-75">{formatNumber(count, locale)}</span>
                  </button>
                );
              })}
            </div>
          </Card>
        </aside>

        <div className="lg:col-span-9 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-sm font-bold text-[var(--vr-ink)]">{isFa ? 'مطالب راهنما' : 'Entries'}</h2>
            <span className="text-xs text-[var(--vr-muted)] tabular-nums">
              {formatNumber(filtered.length, locale)} {isFa ? 'مطلب' : 'entries'}
            </span>
          </div>

          {feedbackError && <AlertBanner tone="danger">{feedbackError}</AlertBanner>}

          {filtered.length === 0 ? (
            <EmptyState
              title={isFa ? 'مطلبی با این عبارت پیدا نشد' : 'No matching entries'}
              description={
                isFa
                  ? 'یه کلمه‌ی کوتاه‌تر امتحان کن یا از فرم تماس با ما در ارتباط باش.'
                  : 'Try a shorter phrase or reach out through the contact form.'
              }
              action={
                <div className="flex flex-wrap gap-2 justify-center">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setHelpQuery('');
                      setHelpCategory('all');
                    }}
                  >
                    {isFa ? 'پاک کردن فیلتر' : 'Clear search'}
                  </Button>
                  <Button variant="primary" size="sm" onClick={() => navigate('/about')}>
                    {isFa ? 'تماس با ما' : 'Contact'}
                  </Button>
                </div>
              }
            />
          ) : (
            <div className="space-y-3">
              {filtered.map((art) => {
                const stats = helpStats[art.id];
                const sent = feedbackSent[art.id];
                const total = (stats?.yes ?? 0) + (stats?.no ?? 0);
                return (
                  <Card key={art.id} padding="md" className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-4 items-start">
                    <div className="min-w-0 space-y-1.5">
                      <div className="text-[11px] font-semibold text-[var(--vr-accent)]">
                        {isFa ? art.categoryFa : art.categoryEn}
                      </div>
                      <h3 className="text-sm sm:text-base font-bold text-[var(--vr-ink)]">
                        {isFa ? art.titleFa : art.titleEn}
                      </h3>
                      <p className="text-xs sm:text-sm text-[var(--vr-muted)] leading-relaxed max-w-2xl">
                        {isFa ? art.bodyFa : art.bodyEn}
                      </p>
                    </div>
                    <div className="sm:text-end space-y-1.5 shrink-0">
                      {sent ? (
                        <div className="text-xs font-semibold text-[var(--vr-success)] inline-flex items-center gap-1">
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{isFa ? 'ثبت شد' : 'Recorded'}</span>
                        </div>
                      ) : (
                        <>
                          <div className="text-[11px] text-[var(--vr-muted)]">
                            {isFa ? 'به دردت خورد؟' : 'Helpful?'}
                          </div>
                          <div className="inline-flex gap-1.5">
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => void sendHelpFeedback(art.id, true)}
                              leftIcon={<ThumbsUp className="w-3.5 h-3.5" />}
                            >
                              <span className="tabular-nums">{formatNumber(stats?.yes ?? 0, locale)}</span>
                            </Button>
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => void sendHelpFeedback(art.id, false)}
                              leftIcon={<ThumbsDown className="w-3.5 h-3.5" />}
                            >
                              <span className="tabular-nums">{formatNumber(stats?.no ?? 0, locale)}</span>
                            </Button>
                          </div>
                        </>
                      )}
                      {total > 0 && (
                        <div className="text-[11px] text-[var(--vr-muted)] tabular-nums">
                          {formatNumber(total, locale)} {isFa ? 'نظر' : 'votes'}
                        </div>
                      )}
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
