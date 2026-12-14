import React from 'react';
import { ArrowLeft, ArrowRight, Mic, PenTool, ShieldCheck, Ticket } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { COPY, formatNumber } from '../../shared/i18n.ts';
import { Button } from '../ui/Button.tsx';
import { Card } from '../ui/Surface.tsx';

export const HomePage: React.FC<{ onOpenAuth: () => void }> = ({ onOpenAuth }) => {
  const { locale, navigate, firebaseUser, isGuest } = useApp();
  const isFa = locale === 'fa';
  const t = COPY[locale];
  const DirArrow = isFa ? ArrowLeft : ArrowRight;

  const startAction = () => {
    if (firebaseUser && !isGuest) navigate('/dashboard');
    else onOpenAuth();
  };

  return (
    <div className="pb-6">
      {/* Hero Section */}
      <section className="vr-container pt-8 sm:pt-12 pb-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
          <div className="lg:col-span-7 space-y-5">
            <div className="text-xs font-semibold text-[var(--vr-accent)]">
              {isFa ? 'کلاس زنده · وبینار · جلسه' : 'Live Classes · Webinars · Team Rooms'}
            </div>
            <h1 className="vr-hero-title">
              {isFa ? 'کلاس و وبینار زنده، بدون دردسر' : 'Live classes and webinars, built for calm focus'}
            </h1>
            <p className="text-sm sm:text-base text-[var(--vr-muted)] max-w-xl leading-relaxed">
              {isFa
                ? 'اتاق رو بساز، لینکش رو بفرست، روی تخته سفید درس بده و آخر جلسه گزارش حضور بگیر. همه‌چی تو یه صفحه‌ست.'
                : 'Open a room, send the link, teach on the shared board, and finish with server-verified attendance — all in one fast workspace.'}
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Button variant="primary" size="lg" onClick={startAction} rightIcon={<DirArrow className="w-4 h-4" />}>
                {firebaseUser && !isGuest ? t.startSession : t.startFree}
              </Button>
              <Button
                variant="secondary"
                size="lg"
                onClick={() => navigate('/webinars')}
                leftIcon={<Ticket className="w-4 h-4 text-[var(--vr-accent)]" />}
              >
                {isFa ? 'ببین چه جلسه‌هایی داریم' : 'Browse open sessions'}
              </Button>
            </div>
          </div>

          <Card padding="md" className="lg:col-span-5">
            <div className="text-xs font-semibold text-[var(--vr-muted)] uppercase tracking-wide mb-3">
              {isFa ? 'ظرفیت و ساختار هر اتاق' : 'Room specifications'}
            </div>
            <dl className="divide-y divide-[var(--vr-border)]">
              {[
                { fa: 'ظرفیت هر اتاق', en: 'Room capacity', v: `${formatNumber(100, locale)} ${isFa ? 'نفر' : 'seats'}` },
                { fa: 'صفحه‌های تخته سفید', en: 'Whiteboard pages', v: formatNumber(10, locale) },
                { fa: 'قالب جلسه', en: 'Session templates', v: formatNumber(4, locale) },
                { fa: 'اجازه‌های سازمان', en: 'Org capabilities', v: formatNumber(25, locale) },
              ].map((row) => (
                <div key={row.en} className="flex items-center justify-between gap-4 py-2.5">
                  <dt className="text-xs sm:text-sm text-[var(--vr-muted)]">{isFa ? row.fa : row.en}</dt>
                  <dd className="text-xs sm:text-sm font-bold tabular-nums text-[var(--vr-ink)] whitespace-nowrap">
                    {row.v}
                  </dd>
                </div>
              ))}
            </dl>
          </Card>
        </div>

        {/* Hero Preview Image */}
        <figure className="mt-8 sm:mt-10 space-y-2">
          <div className="overflow-hidden rounded-[var(--vr-radius-xl)] border border-[var(--vr-border)] bg-[var(--vr-surface-subtle)] aspect-[16/9] sm:aspect-[21/9]">
            <picture>
              <source
                type="image/webp"
                srcSet="/assets/images/hero_persian_classroom-640.webp 640w, /assets/images/hero_persian_classroom-960.webp 960w, /assets/images/hero_persian_classroom-1376.webp 1376w"
                sizes="(min-width: 1248px) 1248px, 100vw"
              />
              <img
                src="/assets/images/hero_persian_classroom-1376.jpg"
                alt={isFa ? 'کلاس آنلاین با VornRoom' : 'A VornRoom online class'}
                width={1376}
                height={768}
                loading="eager"
                fetchPriority="high"
                decoding="async"
                className="w-full h-full object-cover block"
              />
            </picture>
          </div>
          <figcaption className="text-xs text-[var(--vr-muted)]">
            {isFa ? 'اتاق زنده · تخته سفید · فهرست افراد' : 'Live stage · shared board · participant roster'}
          </figcaption>
        </figure>
      </section>

      {/* Core Capabilities */}
      <section className="vr-container py-8 sm:py-12 border-t border-[var(--vr-border)]">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-4 space-y-2">
            <h2 className="vr-section-title">{isFa ? 'تو اتاق چی داریم؟' : 'Built for real teaching'}</h2>
            <p className="text-sm text-[var(--vr-muted)] leading-relaxed">
              {isFa
                ? 'چهار تا کار اصلی، هر کدوم دقیق و بی‌ادا. لیست بلندبالای امکانات نداریم؛ فقط چیزایی که تو کلاس لازمت می‌شه.'
                : 'Four focused capabilities designed for low-latency sessions without visual clutter.'}
            </p>
          </div>

          <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {[
              {
                no: '01',
                icon: PenTool,
                fa: 'تخته سفید چندصفحه‌ای',
                en: 'Multi-page whiteboard',
                dFa: 'قلم، شکل، فلش، لیزر و متن فارسی. هر کس جدا اجازه‌ی نوشتن داره و آخرش می‌تونی PNG بگیری.',
                dEn: 'Pen, shapes, arrows, laser, and RTL text with per-participant drawing rights and PNG export.',
                path: '/classes',
                ctaFa: 'ببین کلاس چطوره',
                ctaEn: 'Class workflow',
              },
              {
                no: '02',
                icon: Mic,
                fa: 'صدا، حتی با اینترنت ضعیف',
                en: 'Resilient browser audio',
                dFa: 'قبل از ورود میکروفونت رو چک کن. اگه نت کند بود، با یه کلیک فقط صدا بفرست.',
                dEn: 'Pre-join mic check and one-click audio-only mode for low-bandwidth networks.',
                path: '/classes',
                ctaFa: 'تست دستگاه',
                ctaEn: 'Device check',
              },
              {
                no: '03',
                icon: ShieldCheck,
                fa: 'حضور و غیاب دقیق با ساعت سرور',
                en: 'Server-clock attendance',
                dFa: 'ورود و خروج هر نفر با ساعت سرور ثبت می‌شه، قطع و وصلی‌ها جدا حساب می‌شن و خروجی CSV و XLSX داری.',
                dEn: 'Server-timestamped joins and leaves, tracked reconnects, and audited CSV/XLSX exports.',
                path: '/classes',
                ctaFa: 'گزارش حضور',
                ctaEn: 'Attendance',
              },
              {
                no: '04',
                icon: Ticket,
                fa: 'وبینار و فروش بلیط',
                en: 'Webinars & ticketing',
                dFa: 'بلیط رایگان یا پولی، ظرفیت جدا برای هر نوع بلیط، کد تخفیف و یه کد ورود مخصوص هر نفر.',
                dEn: 'Free or paid ticket tiers, seat limits, promo codes, and individual pass lookup.',
                path: '/webinars',
                ctaFa: 'صفحه بلیط‌ها',
                ctaEn: 'Ticket desk',
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <Card key={item.no} padding="md" className="flex flex-col justify-between gap-4">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="w-8 h-8 rounded-[var(--vr-radius-md)] bg-[var(--vr-primary-soft)] text-[var(--vr-primary)] dark:text-[var(--vr-peach)] inline-flex items-center justify-center">
                        <Icon className="w-4 h-4" aria-hidden="true" />
                      </span>
                      <span className="text-xs font-mono-tabular text-[var(--vr-muted)]">{item.no}</span>
                    </div>
                    <h3 className="text-sm sm:text-base font-bold text-[var(--vr-ink)]">
                      {isFa ? item.fa : item.en}
                    </h3>
                    <p className="text-xs sm:text-sm text-[var(--vr-muted)] leading-relaxed">
                      {isFa ? item.dFa : item.dEn}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate(item.path)}
                    className="inline-flex items-center gap-1.5 min-h-[40px] sm:min-h-0 py-1.5 sm:py-0 text-xs font-semibold text-[var(--vr-primary)] dark:text-[var(--vr-peach)] hover:underline cursor-pointer self-start"
                  >
                    <span>{isFa ? item.ctaFa : item.ctaEn}</span>
                    <DirArrow className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </Card>
              );
            })}
          </div>
        </div>
      </section>

      {/* Audience Tracks */}
      <section className="vr-container py-6">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Card padding="lg" className="flex flex-col justify-between gap-4">
            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-[var(--vr-accent)]">
                {isFa ? 'برای مدرس‌ها' : 'For instructors'}
              </div>
              <h3 className="text-lg font-bold text-[var(--vr-ink)]">
                {isFa ? 'کلاس زنده با کنترل کامل دست خودت' : 'A live classroom with calm moderation'}
              </h3>
              <p className="text-xs sm:text-sm text-[var(--vr-muted)] leading-relaxed">
                {isFa
                  ? 'اتاق انتظار، بی‌صدا کردن همه، دست بالا بردن و اتاق‌های گروهی؛ همه در یک پنل یکدست.'
                  : 'Waiting lobby, mute-all, raised hands, shared PDF annotations, and breakout rooms.'}
              </p>
            </div>
            <div>
              <Button variant="secondary" size="sm" onClick={() => navigate('/classes')}>
                {t.navClasses}
              </Button>
            </div>
          </Card>

          <Card padding="lg" className="flex flex-col justify-between gap-4">
            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-[var(--vr-accent)]">
                {isFa ? 'برای آموزشگاه‌ها' : 'For institutes'}
              </div>
              <h3 className="text-lg font-bold text-[var(--vr-ink)]">
                {isFa ? 'مدیریت چند مدرس، نقش‌ها و فروش بلیط' : 'Multi-instructor workspaces & ticketing'}
              </h3>
              <p className="text-xs sm:text-sm text-[var(--vr-muted)] leading-relaxed">
                {isFa
                  ? 'هر آموزشگاه فضای کاری، اعضا، نقش‌های دسترسی و بلیط‌فروشی مستقل خودش را دارد.'
                  : 'Isolated tenant workspaces with custom roles, attendance exports, and Toman ticket checkout.'}
              </p>
            </div>
            <div>
              <Button variant="secondary" size="sm" onClick={() => navigate('/pricing')}>
                {t.navPricing}
              </Button>
            </div>
          </Card>
        </div>
      </section>
    </div>
  );
};
