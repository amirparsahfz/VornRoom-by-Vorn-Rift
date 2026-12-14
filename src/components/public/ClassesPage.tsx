import React from 'react';
import { useApp } from '../../context/AppContext.tsx';
import { COPY } from '../../shared/i18n.ts';
import { Button } from '../ui/Button.tsx';
import { Card } from '../ui/Surface.tsx';

const CLASS_STEPS = [
  {
    anchor: 'pre-join',
    no: '01',
    titleFa: 'اول دستگاهت رو امتحان کن',
    titleEn: 'Device check before you join',
    bodyFa: 'قبل از ورود، دوربین و میکروفونت رو می‌بینی و سطح صدات رو چک می‌کنی. اگه اینترنتت ضعیفه، فقط صدا رو روشن بذار. اگه کسی دیر رسید، تو اتاق انتظار می‌مونه تا میزبان راهش بده.',
    bodyEn: 'Camera and mic preview, a live input level, and an audio-only choice. Anyone arriving later waits in a lobby the host approves.',
    metaFa: 'بدون نصب · همون تو مرورگر',
    metaEn: 'No install · runs in the browser',
  },
  {
    anchor: 'live-stage',
    no: '02',
    titleFa: 'اتاق زنده‌ای که شلوغ‌ت نمی‌کنه',
    titleEn: 'A live stage that stays put',
    bodyFa: 'هر کس چیدمان خودش رو داره. لیست آدم‌ها، چت، پرسش و پاسخ، نظرسنجی و فایل‌ها هر کدوم تو یه کشوی جدان، پس صحنه‌ی اصلی هیچ‌وقت تنگ نمی‌شه.',
    bodyEn: 'Host and participant keep separate layouts: people, chat, Q&A, polls and resources each sit in a drawer so the stage never shrinks.',
    metaFa: 'حالت کلاس · وبینار · جلسه',
    metaEn: 'Class · webinar · meeting modes',
  },
  {
    anchor: 'whiteboard',
    no: '03',
    titleFa: 'تخته سفید مشترک، تا ۱۰ صفحه',
    titleEn: 'A shared board, ten pages deep',
    bodyFa: 'قلم و هایلایت بزن، شکل و فلش بکش، با لیزر یه نقطه رو نشون بده و فارسی یا انگلیسی بنویس. هر کس جدا اجازه‌ی نوشتن داره و آخر جلسه می‌تونی از تخته PNG بگیری.',
    bodyEn: 'Pen, highlighter, shapes, arrows, laser, and RTL or LTR text. Pages run in sequence, drawing rights are per person, and the board exports to PNG.',
    metaFa: 'اجازه‌ی نوشتن، نفر به نفر',
    metaEn: 'Per-person drawing rights',
  },
  {
    anchor: 'materials',
    no: '04',
    titleFa: 'جزوه و اسلایدت رو بیار وسط صحنه',
    titleEn: 'Slides and handouts on the stage',
    bodyFa: 'PDF یا عکس رو زیر تخته می‌ذاری و روش می‌نویسی. لینک فایل موقتیه و امنه، و خودت تصمیم می‌گیری دانلودش برای بقیه باز باشه یا نه.',
    bodyEn: 'Put a PDF or image under the board. File access uses short-lived signed links, and the host decides whether download is open.',
    metaFa: 'لینک امن و موقت',
    metaEn: 'Signed, expiring links',
  },
  {
    anchor: 'attendance',
    no: '05',
    titleFa: 'حضور و غیاب و اتاق‌های گروهی',
    titleEn: 'Attendance, breakouts and the archive',
    bodyFa: 'ورود و خروج هر نفر با ساعت سرور ثبت می‌شه و اگه کسی وسط کلاس قطع و وصل شد، اونم می‌بینی. اگه خواستی دستی اصلاحش کنی، باید دلیلش رو هم بنویسی. اتاق‌های گروهی هم از همین میز اداره می‌شن.',
    bodyEn: 'Every join and leave is server-stamped, reconnects are counted, and manual corrections require a reason. Breakout rooms are managed from the same desk.',
    metaFa: 'خروجی CSV و XLSX',
    metaEn: 'CSV and XLSX export',
  },
];

export const ClassesPage: React.FC<{ onOpenAuth: () => void }> = ({ onOpenAuth }) => {
  const { locale, navigate, firebaseUser, isGuest, route } = useApp();
  React.useEffect(() => {
    const step = new URLSearchParams(route.split('?')[1]).get('step');
    if (step && CLASS_STEPS.some(item => item.anchor === step)) {
      document.getElementById(step)?.scrollIntoView({ block: 'start' });
    }
  }, [route]);
  const isFa = locale === 'fa';
  const t = COPY[locale];

  const startAction = () => {
    if (firebaseUser && !isGuest) navigate('/dashboard');
    else onOpenAuth();
  };

  return (
    <div className="vr-container py-10 sm:py-14 space-y-10">
      <header className="max-w-3xl space-y-3">
        <div className="text-xs font-semibold text-[var(--vr-accent)]">{isFa ? 'کلاس آنلاین' : 'Online classes'}</div>
        <h1 className="vr-hero-title">
          {isFa ? 'کلاس شما در پنج قدم' : 'Your class in five steps'}
        </h1>
        <p className="text-sm sm:text-base text-[var(--vr-muted)] leading-relaxed max-w-2xl">
          {isFa
            ? 'از بررسی میکروفون تا دریافت گزارش حضور، مراحل برگزاری کلاس را مرور کنید.'
            : 'Walk through a session from the first mic check to the final attendance report.'}
        </p>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <aside className="lg:col-span-3 lg:sticky lg:top-20 space-y-3">
          <Card padding="sm" className="space-y-1.5">
            <div className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--vr-muted)]">
              {isFa ? 'مراحل جلسه' : 'Session stages'}
            </div>
            <div className="flex lg:flex-col gap-1.5 overflow-x-auto lg:overflow-visible pb-1 lg:pb-0 fv-palette-scroll">
              {CLASS_STEPS.map((step) => (
                <a
                  key={step.anchor}
                  href={`#${step.anchor}`}
                  className="flex items-center gap-2.5 min-h-[40px] sm:min-h-0 px-3 lg:px-2.5 py-2 rounded-[var(--vr-radius-sm)] text-xs font-medium text-[var(--vr-ink-soft)] bg-[var(--vr-surface-subtle)] lg:bg-transparent hover:bg-[var(--vr-surface-subtle)] hover:text-[var(--vr-ink)] shrink-0 lg:shrink"
                >
                  <span className="font-mono-tabular text-[11px] font-bold text-[var(--vr-accent)]">{step.no}</span>
                  <span className="whitespace-nowrap lg:whitespace-normal lg:truncate">{isFa ? step.titleFa : step.titleEn}</span>
                </a>
              ))}
            </div>
            <div className="pt-2">
              <Button variant="primary" size="md" className="w-full" onClick={startAction}>
                {t.startSession}
              </Button>
            </div>
          </Card>
        </aside>

        <div className="lg:col-span-9 space-y-6">
          {CLASS_STEPS.map((step) => (
            <Card key={step.anchor} id={step.anchor} padding="lg" className="scroll-mt-24 space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-mono-tabular font-bold text-[var(--vr-accent)]">{step.no}</span>
                <span className="text-[11px] font-medium text-[var(--vr-muted)]">
                  {isFa ? step.metaFa : step.metaEn}
                </span>
              </div>
              <h2 className="text-base sm:text-lg font-bold text-[var(--vr-ink)]">
                {isFa ? step.titleFa : step.titleEn}
              </h2>
              <p className="text-sm text-[var(--vr-muted)] leading-relaxed">
                {isFa ? step.bodyFa : step.bodyEn}
              </p>
            </Card>
          ))}

          <Card padding="lg" variant="subtle" className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <p className="text-xs sm:text-sm text-[var(--vr-ink-soft)] max-w-xl leading-relaxed">
              {isFa
                ? 'آموزشگاه داری؟ هر نفر نقش و اجازه‌ی خودش رو داره و همه‌چی تو فضای خود آموزشگاه می‌مونه؛ قاطی نمی‌شه.'
                : 'On an institute plan every attendee carries their own role and permissions, and everything stays isolated inside that workspace.'}
            </p>
            <div className="flex flex-wrap gap-2 shrink-0">
              <Button variant="secondary" size="sm" onClick={() => navigate('/webinars')}>
                {t.navWebinars}
              </Button>
              <Button variant="secondary" size="sm" onClick={() => navigate('/pricing')}>
                {t.navPricing}
              </Button>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
};
