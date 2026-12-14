import React from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Camera,
  ClipboardCheck,
  FileSpreadsheet,
  FileText,
  GraduationCap,
  Lock,
  MessageSquare,
  Mic,
  MonitorUp,
  PenTool,
  PhoneOff,
  Play,
  Radio,
  ShieldCheck,
  Sliders,
  Sparkles,
  Ticket,
  Users,
  Video,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { COPY, formatNumber } from '../../shared/i18n.ts';
import { VornLogoIcon } from '../VornLogoIcon.tsx';
import { Button } from '../ui/Button.tsx';

export const HomePage: React.FC<{ onOpenAuth: () => void }> = ({ onOpenAuth }) => {
  const { locale, navigate, firebaseUser, isGuest } = useApp();
  const isFa = locale === 'fa';
  const t = COPY[locale];
  const DirArrow = isFa ? ArrowLeft : ArrowRight;
  const isSignedIn = Boolean(firebaseUser && !isGuest);

  const startAction = () => {
    if (isSignedIn) navigate('/dashboard');
    else onOpenAuth();
  };

  const highlightStrip = [
    {
      icon: Video,
      faTitle: 'کلاس‌های تعاملی',
      enTitle: 'Interactive live classes',
      faSub: 'پخش زنده با کیفیت و کنترل میزبان',
      enSub: 'Browser-ready video and host moderation',
    },
    {
      icon: PenTool,
      faTitle: 'تخته سفید هوشمند',
      enTitle: 'Multi-page whiteboard',
      faSub: 'تا ۱۰ صفحه مشترک و خروجی PNG',
      enSub: 'Up to 10 synced pages with PNG export',
    },
    {
      icon: ClipboardCheck,
      faTitle: 'مدیریت حرفه‌ای و حضور و غیاب',
      enTitle: 'Attendance & session reports',
      faSub: 'ثبت ورود و خروج با ساعت دقیق سرور',
      enSub: 'Server-clock tracking and CSV/XLSX export',
    },
    {
      icon: ShieldCheck,
      faTitle: 'امنیت و دسترسی کنترل‌شده',
      enTitle: 'Controlled room security',
      faSub: 'اتاق انتظار، رمز ورود و جداسازی سازمانی',
      enSub: 'Waiting lobby, passcodes, and tenant isolation',
    },
  ];

  const benefitCards = [
    {
      icon: MonitorUp,
      faTitle: 'بدون نیاز به نصب',
      enTitle: 'Browser-based access',
      faBody: 'کلاس، وبینار و جلسه‌ی تیمی مستقیم در مرورگر روی موبایل، تبلت و دسکتاپ.',
      enBody: 'Run classes, webinars, and team sessions directly in the browser on any screen.',
    },
    {
      icon: Radio,
      faTitle: 'ضبط کنترل‌شده و هوش مصنوعی با اجازه',
      enTitle: 'Host-controlled recording & AI',
      faBody: 'ضبط فقط با دکمه‌ی میزبان و اعلان شفاف؛ قابلیت‌های هوش مصنوعی تنها با تایید میزبان.',
      enBody: 'Manual recording with clear cues; AI features operate strictly with host consent.',
    },
    {
      icon: Building2,
      faTitle: 'نقش‌ها و جداسازی سازمانی',
      enTitle: 'Org roles & data isolation',
      faBody: 'مدیریت اعضا، سطوح دسترسی اختصاصی و تفکیک کامل داده‌های هر آموزشگاه.',
      enBody: 'Custom workspace roles and strict multi-tenant boundary separation.',
    },
  ];

  const coreFeatures = [
    {
      no: '01',
      icon: PenTool,
      faTitle: 'تخته سفید مشترک و چندصفحه‌ای',
      enTitle: 'Multi-page collaborative whiteboard',
      faDesc: 'طراحی هم‌زمان با قلم و هایلایت، رسم شکل و فلش، افزودن یادداشت متنی، کنترل اجازه‌ی نوشتن برای هر نفر و خروجی PNG در ۱۰ صفحه.',
      enDesc: 'Shared drawing with pen and highlighter, shapes and arrows, text notes, per-participant write permissions, up to 10 pages, and PNG export.',
      faMeta: 'تا ۱۰ صفحه · خروجی PNG',
      enMeta: 'Up to 10 pages · PNG export',
      ctaFa: 'آشنایی با کلاس آنلاین',
      ctaEn: 'Explore live classes',
      path: '/classes',
    },
    {
      no: '02',
      icon: Mic,
      faTitle: 'صدا و تصویر پایدار در مرورگر',
      enTitle: 'Audio and video controls',
      faDesc: 'بررسی دوربین و میکروفون پیش از ورود، امکان ورود در حالت فقط صدا، اشتراک‌گذاری تصویر و کنترل دقیق صدا و دوربین شرکت‌کنندگان.',
      enDesc: 'Pre-join camera and microphone check, audio-only entry when needed, screen sharing, and clear participant media controls.',
      faMeta: 'تست قبل از ورود · حالت فقط صدا',
      enMeta: 'Pre-join check · Audio-only entry',
      ctaFa: 'مشاهده جزئیات صدا و تصویر',
      ctaEn: 'See class workflow',
      path: '/classes',
    },
    {
      no: '03',
      icon: FileSpreadsheet,
      faTitle: 'حضور و غیاب قابل اتکا',
      enTitle: 'Reliable server attendance',
      faDesc: 'ثبت زمان دقیق ورود و خروج بر اساس ساعت سرور، ردیابی قطع و وصل شدن‌های میانه جلسه و دریافت خروجی آماده با فرمت CSV و XLSX.',
      enDesc: 'Server-timestamped join and leave events, automatic reconnection tracking, and downloadable CSV and XLSX reports.',
      faMeta: 'ساعت سرور · CSV و XLSX',
      enMeta: 'Server clock · CSV & XLSX',
      ctaFa: 'بررسی گزارش حضور',
      ctaEn: 'Attendance tools',
      path: '/classes',
    },
    {
      no: '04',
      icon: Ticket,
      faTitle: 'وبینار و فروش بلیط',
      enTitle: 'Webinars and ticketing',
      faDesc: 'تعریف بلیط رایگان یا پولی با ظرفیت مستقل برای هر نوع، ساخت کد تخفیف و صدور کد ورود اختصاصی برای هر شرکت‌کننده.',
      enDesc: 'Free and paid ticket tiers with separate capacities, promo codes, and individual pass codes per attendee.',
      faMeta: 'تیپ بلیط · کد تخفیف · کد ورود',
      enMeta: 'Ticket tiers · Promo & pass codes',
      ctaFa: 'صفحه وبینار و بلیط‌ها',
      ctaEn: 'Webinars & tickets',
      path: '/webinars',
    },
  ];

  const audienceTracks = [
    {
      icon: GraduationCap,
      faTag: 'مدرس‌ها',
      enTag: 'Instructors',
      faTitle: 'برای مدرس‌ها',
      enTitle: 'For instructors',
      pointsFa: [
        'مدیریت کامل کلاس زنده در یک نما',
        'اتاق انتظار و تایید دستی ورود',
        'کنترل میکروفون، دوربین و دست بالا بردن',
        'تخته سفید مشترک و نمایش فایل PDF',
      ],
      pointsEn: [
        'Live class management in a single view',
        'Waiting lobby with host approval',
        'Participant audio, video, and hand moderation',
        'Shared whiteboard and PDF slide sync',
      ],
      ctaFa: 'ساختار کلاس زنده',
      ctaEn: 'Class capabilities',
      path: '/classes',
    },
    {
      icon: Building2,
      faTag: 'موسسات و آموزشگاه‌ها',
      enTag: 'Institutes',
      faTitle: 'برای آموزشگاه‌ها و سازمان‌ها',
      enTitle: 'For institutes',
      pointsFa: [
        'فضای کاری اختصاصی برای هر سازمان',
        'تعریف نقش‌های کاربری و سطوح دسترسی',
        'مدیریت اعضا و دعوت‌نامه‌های جلسات',
        'گزارش‌های حضور و غیاب و مدیریت اشتراک',
      ],
      pointsEn: [
        'Dedicated organizational workspaces',
        'Custom user roles and capability rules',
        'Member directory and session invites',
        'Attendance exports and plan billing',
      ],
      ctaFa: 'بررسی پلن‌ها و تعرفه',
      ctaEn: 'View pricing plans',
      path: '/pricing',
    },
    {
      icon: Ticket,
      faTag: 'برگزارکنندگان وبینار',
      enTag: 'Webinar hosts',
      faTitle: 'برای برگزارکنندگان وبینار عمومی',
      enTitle: 'For public webinar organizers',
      pointsFa: [
        'صفحه ثبت‌نام عمومی برای هر رویداد',
        'تعریف چند نوع بلیط با ظرفیت مجزا',
        'مدیریت کدهای تخفیف و ظرفیت فروش',
        'پیگیری دقیق ثبت‌نام‌ها و کدهای ورود',
      ],
      pointsEn: [
        'Public registration page per webinar',
        'Multiple ticket tiers with capacity caps',
        'Promo code rules and checkout support',
        'Registration list and attendee pass lookup',
      ],
      ctaFa: 'مشاهده وبینارها',
      ctaEn: 'Browse webinars',
      path: '/webinars',
    },
  ];

  return (
    <div className="overflow-x-clip">
      {/* =====================================================================
          HERO SECTION — Two-Column Desktop Split + Atmospheric Dark-Plum Light
         ===================================================================== */}
      <section className="vr-landing-hero-atmosphere relative pt-8 sm:pt-12 lg:pt-14 pb-10 sm:pb-14">
        {/* Subtle GPU-safe ambient radial arc layer */}
        <div
          aria-hidden="true"
          className="vr-landing-light-wave pointer-events-none absolute -top-24 inset-x-0 h-[440px] opacity-65"
          style={{
            background:
              'radial-gradient(52% 60% at 32% 45%, rgba(168, 85, 247, 0.14) 0%, rgba(80, 45, 85, 0.08) 45%, transparent 75%)',
          }}
        />

        <div className="vr-container relative z-10">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
            {/* Start Column (Right in Persian RTL, Left in English LTR) */}
            <div className="lg:col-span-5 xl:col-span-5 space-y-5 sm:space-y-6 text-start">
              <div className="text-xs sm:text-[13px] font-semibold text-[var(--landing-violet)] tracking-wide">
                {isFa ? 'کلاس زنده · وبینار · تخته سفید مشترک' : 'Live Classes · Webinars · Shared Whiteboard'}
              </div>

              <h1 className="text-[2rem] sm:text-[2.65rem] xl:text-[3.35rem] font-bold leading-[1.22] tracking-[-0.015em] text-[var(--landing-text)] [text-wrap:balance]">
                {isFa ? (
                  <>
                    <span className="block">کلاس و وبینار زنده،</span>
                    <span className="block mt-1 text-[var(--landing-violet)]">بدون دردسر</span>
                  </>
                ) : (
                  <>
                    <span className="block">Live classes and webinars,</span>
                    <span className="block mt-1 text-[var(--landing-violet)]">without the hassle</span>
                  </>
                )}
              </h1>

              <p className="text-sm sm:text-base text-[var(--landing-muted)] leading-[1.85] max-w-xl">
                {isFa
                  ? 'با VornRoom، تجربه‌ای حرفه‌ای از آموزش آنلاین با امکانات کامل، تخته سفید مشترک و حضور و غیاب دقیق در مرورگر داشته باشید.'
                  : 'Deliver professional online classes and webinars directly in the browser with shared whiteboards, PDF follow mode, and server-clock attendance.'}
              </p>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-1">
                <Button
                  variant="primary"
                  size="lg"
                  onClick={startAction}
                  rightIcon={<DirArrow className="w-4 h-4" aria-hidden="true" />}
                  className="min-h-[46px] px-6 rounded-xl bg-[var(--landing-violet)] hover:bg-[#9333EA] text-white shadow-[0_12px_30px_-10px_rgba(168,85,247,0.7)]"
                >
                  {isSignedIn ? t.startSession : isFa ? 'شروع رایگان' : 'Start Free'}
                </Button>

                <button
                  type="button"
                  onClick={() => navigate('/classes')}
                  className="min-h-[46px] px-5 rounded-xl border border-[var(--landing-border-strong)] bg-[var(--landing-surface)]/80 hover:bg-[var(--landing-surface-elevated)] hover:border-[var(--landing-violet)] text-sm font-semibold text-[var(--landing-text)] inline-flex items-center justify-center gap-2.5 whitespace-nowrap cursor-pointer transition-colors"
                >
                  <span className="w-6 h-6 rounded-full bg-[var(--landing-violet)]/18 text-[var(--landing-violet)] inline-flex items-center justify-center shrink-0">
                    <Play className="w-3 h-3 fill-current" aria-hidden="true" />
                  </span>
                  <span>{isFa ? 'مشاهده دموی سریع' : 'Explore quick tour'}</span>
                </button>
              </div>
            </div>

            {/* End Column (Left in Persian RTL, Right in English LTR) — Interactive-Style Live Classroom Product Showcase */}
            <div className="lg:col-span-7 xl:col-span-7 relative">
              {/* Restrained ambient ring illumination behind the preview */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -inset-4 sm:-inset-8 rounded-[2.5rem] opacity-75"
                style={{
                  background:
                    'radial-gradient(62% 54% at 50% 48%, rgba(168, 85, 247, 0.22) 0%, rgba(80, 45, 85, 0.14) 50%, transparent 78%)',
                }}
              />

              {/* Single Elevated Floating Context Card */}
              <div className="hidden sm:flex items-center gap-3 absolute -top-4 end-3 sm:end-6 z-20 px-3.5 py-2.5 rounded-2xl border border-[var(--landing-border-strong)] bg-[var(--landing-surface-elevated)]/95 shadow-[0_14px_32px_-12px_rgba(4,1,12,0.7)]">
                <span className="w-9 h-9 rounded-xl bg-[var(--landing-violet)]/20 border border-[var(--landing-violet)]/35 text-[var(--landing-violet)] inline-flex items-center justify-center shrink-0">
                  <GraduationCap className="w-4 h-4" aria-hidden="true" />
                </span>
                <div className="text-start leading-tight">
                  <div className="text-xs font-bold text-[var(--landing-text)]">
                    {isFa ? 'آموزش آنلاین در سطح حرفه‌ای' : 'Built for Live Teaching'}
                  </div>
                  <div className="text-[11px] text-[var(--landing-muted)] mt-0.5">
                    {isFa ? 'ویدیو · تخته سفید · حضور و غیاب' : 'Video · Whiteboard · Attendance'}
                  </div>
                </div>
              </div>

              {/* Sleek Laptop Viewport / Product Stage Frame */}
              <div className="relative z-10 rounded-2xl sm:rounded-[22px] border border-[var(--landing-border-strong)] bg-[#110D19] p-2 sm:p-3 shadow-[0_28px_68px_-20px_rgba(6,2,16,0.85)]">
                {/* Inner Dark Classroom App Frame */}
                <div className="rounded-xl sm:rounded-2xl overflow-hidden border border-white/10 bg-[#0B0910] text-[#F7F3FA]">
                  {/* Slim Top Classroom Bar */}
                  <div className="px-3 sm:px-4 h-9 sm:h-10 border-b border-white/10 bg-[#14101C] flex items-center justify-between gap-2 text-[11px]">
                    <div className="flex items-center gap-2 min-w-0">
                      <VornLogoIcon size="xs" className="w-5 h-5" />
                      <span dir="ltr" className="font-semibold text-white/95 truncate">
                        VornRoom
                      </span>
                      <span className="text-white/30" aria-hidden="true">·</span>
                      <span className="text-[#C4B5D6] truncate">
                        {isFa ? 'کلاس زنده و ارائه مشترک' : 'Live class & shared stage'}
                      </span>
                    </div>
                    <div className="hidden sm:flex items-center gap-1.5 text-[10px] text-[#B6A9BE]">
                      <Lock className="w-3 h-3 text-emerald-400" aria-hidden="true" />
                      <span>{isFa ? 'دسترسی کنترل‌شده' : 'Access controlled'}</span>
                    </div>
                  </div>

                  {/* Classroom Split Stage: Participant Strip + Instructor Video + Shared Presentation/Board */}
                  <div className="p-2.5 sm:p-3.5 grid grid-cols-12 gap-2.5 sm:gap-3 items-stretch bg-[#0E0B15]">
                    {/* Mini Participant Column (Tablet/Desktop preview) */}
                    <div className="hidden sm:flex sm:col-span-2 flex-col gap-2">
                      {[
                        { label: isFa ? 'فراگیر ۱' : 'Student 1', initials: 'س', micOff: false },
                        { label: isFa ? 'فراگیر ۲' : 'Student 2', initials: 'م', micOff: true },
                        { label: isFa ? 'فراگیر ۳' : 'Student 3', initials: 'ن', micOff: true },
                      ].map((tile) => (
                        <div
                          key={tile.label}
                          className="flex-1 min-h-[54px] rounded-xl bg-[#191424] border border-white/8 flex flex-col items-center justify-center relative p-1.5"
                        >
                          <span className="w-7 h-7 rounded-full bg-[#502D55] border border-[#A855F7]/40 text-[11px] font-bold text-white inline-flex items-center justify-center">
                            {tile.initials}
                          </span>
                          <span className="mt-1 text-[9px] text-[#B6A9BE] truncate max-w-full">{tile.label}</span>
                        </div>
                      ))}
                    </div>

                    {/* Instructor Live Video Feed (Real Responsive Hero Photography) */}
                    <div className="col-span-12 sm:col-span-5 relative overflow-hidden rounded-xl border border-[#A855F7]/30 bg-[#181322] aspect-[16/10] sm:aspect-auto sm:min-h-[220px]">
                      <picture>
                        <source
                          type="image/webp"
                          srcSet="/assets/images/hero_persian_classroom-640.webp 640w, /assets/images/hero_persian_classroom-960.webp 960w, /assets/images/hero_persian_classroom-1376.webp 1376w"
                          sizes="(min-width: 1024px) 420px, 94vw"
                        />
                        <img
                          src="/assets/images/hero_persian_classroom-1376.jpg"
                          alt={isFa ? 'نمای محیط کلاس زنده در VornRoom' : 'Live classroom stage in VornRoom'}
                          width={1376}
                          height={768}
                          loading="eager"
                          fetchPriority="high"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover block"
                        />
                      </picture>
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/80 via-black/35 to-transparent"
                      />
                      <div className="absolute bottom-2 start-2.5 end-2.5 flex items-center justify-between gap-2 text-[11px] text-white">
                        <span className="font-medium truncate">{isFa ? 'مدرس کلاس' : 'Instructor'}</span>
                        <Mic className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                      </div>
                    </div>

                    {/* Shared Whiteboard / Presentation Preview Canvas */}
                    <div className="col-span-12 sm:col-span-5 rounded-xl border border-white/10 bg-[#171222] p-3 flex flex-col justify-between min-h-[160px] sm:min-h-[220px]">
                      <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/10">
                        <div className="flex items-center gap-1.5 text-[10px] font-semibold text-[#DFD6EA]">
                          <PenTool className="w-3 h-3 text-[#A855F7]" aria-hidden="true" />
                          <span>{isFa ? 'تخته سفید و اسلاید' : 'Board & Slides'}</span>
                        </div>
                        <span className="text-[10px] font-mono-tabular text-[#B6A9BE]">
                          {isFa ? 'صفحه ۱ / ۱۰' : '1 / 10'}
                        </span>
                      </div>

                      {/* Vector Presentation Diagram Representation */}
                      <div className="my-auto py-2 grid grid-cols-12 gap-2.5 items-center">
                        <div className="col-span-7 space-y-2">
                          <div className="h-2 w-4/5 rounded-full bg-[#A855F7]/75" />
                          <div className="h-1.5 w-full rounded-full bg-white/15" />
                          <div className="h-1.5 w-5/6 rounded-full bg-white/12" />
                          <div className="pt-1 flex items-center gap-1.5">
                            <span className="h-6 px-2 rounded-md bg-[#502D55] border border-[#A855F7]/40 text-[9px] text-white inline-flex items-center gap-1">
                              <FileText className="w-2.5 h-2.5 text-[#C4B5D6]" aria-hidden="true" />
                              <span>PDF</span>
                            </span>
                            <span className="h-6 px-2 rounded-md bg-white/5 border border-white/10 text-[9px] text-[#C4B5D6] inline-flex items-center">
                              PNG
                            </span>
                          </div>
                        </div>
                        <div className="col-span-5 rounded-lg border border-white/10 bg-[#120E1B] p-2 flex items-end justify-between gap-1 h-16">
                          <span className="w-1/4 h-5 rounded-t bg-[#502D55]" />
                          <span className="w-1/4 h-8 rounded-t bg-[#8061A0]" />
                          <span className="w-1/4 h-11 rounded-t bg-[#A855F7]" />
                          <span className="w-1/4 h-6 rounded-t bg-[#935073]" />
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-[10px] text-[#B6A9BE] pt-1 border-t border-white/10">
                        <span>{isFa ? 'همگام‌سازی با ارائه‌دهنده' : 'Follow presenter'}</span>
                        <span>{isFa ? 'نوشتن مشترک' : 'Shared ink'}</span>
                      </div>
                    </div>
                  </div>

                  {/* Minimal Meeting Control Bar Preview */}
                  <div className="px-3 py-2 border-t border-white/10 bg-[#14101C] flex items-center justify-center gap-2">
                    {[Mic, Camera, MonitorUp, Users, MessageSquare, Sliders].map((Icon, idx) => (
                      <span
                        key={idx}
                        aria-hidden="true"
                        className={`w-7 h-7 sm:w-8 sm:h-8 rounded-lg border inline-flex items-center justify-center ${
                          idx === 2
                            ? 'bg-[#A855F7]/25 border-[#A855F7]/50 text-[#E5DCF0]'
                            : 'bg-[#1E1929] border-white/10 text-[#C4B5D6]'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                      </span>
                    ))}
                    <span
                      aria-hidden="true"
                      className="w-8 h-7 sm:w-9 sm:h-8 rounded-lg bg-[#E11D48] text-white inline-flex items-center justify-center"
                    >
                      <PhoneOff className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </div>
              </div>
              {/* Subtle laptop base rim */}
              <div
                aria-hidden="true"
                className="mx-auto mt-1 h-2 w-[78%] rounded-b-xl bg-gradient-to-b from-[#2A2238] to-transparent opacity-80"
              />
            </div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          FEATURE HIGHLIGHT STRIP — Four Real Capabilities in One Unified Bar
         ===================================================================== */}
      <section aria-label={isFa ? 'ویژگی‌های کلیدی' : 'Core highlights'} className="vr-container py-4 sm:py-6">
        <div className="rounded-2xl border border-[var(--landing-border)] bg-[var(--landing-surface)]/95 shadow-[0_14px_38px_-16px_rgba(4,1,12,0.55)] overflow-hidden">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 lg:divide-x lg:divide-x-reverse divide-[var(--landing-border)]">
            {highlightStrip.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.enTitle}
                  className="p-4 sm:p-5 flex items-center gap-3.5 transition-colors hover:bg-[var(--landing-surface-elevated)]/65"
                >
                  <span className="w-10 h-10 rounded-xl bg-[var(--landing-violet)]/15 border border-[var(--landing-violet)]/25 text-[var(--landing-violet)] inline-flex items-center justify-center shrink-0">
                    <Icon className="w-5 h-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 text-start">
                    <h2 className="text-sm font-bold text-[var(--landing-text)] leading-snug">
                      {isFa ? item.faTitle : item.enTitle}
                    </h2>
                    <p className="text-xs text-[var(--landing-muted)] mt-0.5 leading-relaxed">
                      {isFa ? item.faSub : item.enSub}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* =====================================================================
          PRODUCT BENEFITS — "چرا VornRoom؟" Split Composition
         ===================================================================== */}
      <section className="vr-container py-10 sm:py-14">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
          {/* Explanatory Column + Educational Visual */}
          <div className="lg:col-span-5 space-y-5 text-start">
            <h2 className="text-2xl sm:text-3xl font-bold text-[var(--landing-text)] tracking-tight [text-wrap:balance]">
              {isFa ? (
                <>
                  <span>چرا </span>
                  <span className="text-[var(--landing-violet)]" dir="ltr">
                    VornRoom
                  </span>
                  <span>؟</span>
                </>
              ) : (
                <>
                  <span>Why </span>
                  <span className="text-[var(--landing-violet)]">VornRoom</span>
                  <span>?</span>
                </>
              )}
            </h2>

            <p className="text-sm sm:text-base text-[var(--landing-muted)] leading-[1.85]">
              {isFa
                ? 'کلاس‌های زنده، وبینارها و جلسات تیمی همگی در یک پلتفرم یکپارچه؛ بدون نیاز به ابزارهای پراکنده، با تفکیک امن داده‌های هر سازمان و دسترسی مستقیم در مرورگر.'
                : 'Classes, webinars, and team meetings unified in one workspace — browser-based entry, PDF slide following, shared whiteboards, and isolated organization data.'}
            </p>

            <div className="flex flex-wrap items-center gap-4 text-xs font-semibold text-[var(--landing-muted)]">
              <span>{isFa ? 'کلاس · وبینار · جلسه' : 'Classes · Webinars · Meetings'}</span>
              <span aria-hidden="true">·</span>
              <span>{isFa ? 'ارائه PDF و همگام‌سازی' : 'PDF & Presenter Follow'}</span>
            </div>

            <div>
              <button
                type="button"
                onClick={() => navigate('/about')}
                className="min-h-[44px] inline-flex items-center gap-2 text-sm font-semibold text-[var(--landing-violet)] hover:underline cursor-pointer"
              >
                <span>{isFa ? 'بیشتر بدانید' : 'Learn more about VornRoom'}</span>
                <DirArrow className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Right/End Visual + Three Real Capability Benefit Tiles */}
          <div className="lg:col-span-7 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              {benefitCards.map((card) => {
                const Icon = card.icon;
                return (
                  <div
                    key={card.enTitle}
                    className="rounded-2xl border border-[var(--landing-border)] bg-[var(--landing-surface)] p-4 sm:p-5 flex flex-col gap-3 transition-colors hover:border-[var(--landing-border-strong)]"
                  >
                    <span className="w-10 h-10 rounded-xl bg-[var(--landing-violet)]/15 border border-[var(--landing-violet)]/25 text-[var(--landing-violet)] inline-flex items-center justify-center shrink-0">
                      <Icon className="w-5 h-5" aria-hidden="true" />
                    </span>
                    <div className="space-y-1.5 text-start">
                      <h3 className="text-sm font-bold text-[var(--landing-text)]">
                        {isFa ? card.faTitle : card.enTitle}
                      </h3>
                      <p className="text-xs text-[var(--landing-muted)] leading-relaxed">
                        {isFa ? card.faBody : card.enBody}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Educational Visual Plate (Lazy-loaded optimized usecase image) */}
            <div className="rounded-2xl border border-[var(--landing-border)] bg-[var(--landing-surface)] p-3 sm:p-4 grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
              <div className="sm:col-span-5 overflow-hidden rounded-xl border border-[var(--landing-border)] bg-[var(--landing-surface-elevated)] aspect-[16/10]">
                <picture>
                  <source
                    type="image/webp"
                    srcSet="/assets/images/usecase_online_class-480.webp 480w, /assets/images/usecase_online_class-800.webp 800w, /assets/images/usecase_online_class-1200.webp 1200w"
                    sizes="(min-width: 1024px) 280px, 92vw"
                  />
                  <img
                    src="/assets/images/usecase_online_class-1200.jpg"
                    alt={isFa ? 'برگزاری کلاس آنلاین و ارائه جزوه در VornRoom' : 'Running a live class with slides in VornRoom'}
                    width={1200}
                    height={800}
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover block"
                  />
                </picture>
              </div>
              <div className="sm:col-span-7 space-y-2 text-start px-1">
                <div className="flex items-center gap-2 text-xs font-semibold text-[var(--landing-violet)]">
                  <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{isFa ? 'ارائه فایل و پیروی از مدرس' : 'Slides, PDFs & Follow Mode'}</span>
                </div>
                <p className="text-xs sm:text-sm text-[var(--landing-muted)] leading-relaxed">
                  {isFa
                    ? 'جزوه و فایل PDF را روی صحنه‌ی جلسه باز کنید تا فراگیران همراه با ورق‌زدن و زوم مدرس پیش بروند، یا در نمای مستقل صفحات را مرور کنند.'
                    : 'Share PDF handouts on stage so participants follow your page and zoom in real time, or switch to independent view locally.'}
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          KEY PRODUCT FEATURES — 4 Primary Capabilities Linked to Real Pages
         ===================================================================== */}
      <section className="vr-container py-10 sm:py-14 border-t border-[var(--landing-border)]">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8 text-start">
          <div className="space-y-2 max-w-2xl">
            <h2 className="text-2xl sm:text-3xl font-bold text-[var(--landing-text)] tracking-tight">
              {isFa ? 'امکانات کلیدی در اتاق زنده و وبینار' : 'Built around the tools a real session relies on'}
            </h2>
            <p className="text-sm text-[var(--landing-muted)] leading-relaxed">
              {isFa
                ? 'هر بخش با جریان واقعی برگزاری کلاس، حضور و غیاب سرور و فروش بلیط وبینار متصل است.'
                : 'Four focused toolsets built for live instruction, accurate attendance, and organized webinar ticketing.'}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
          {coreFeatures.map((feat) => {
            const Icon = feat.icon;
            return (
              <div
                key={feat.no}
                className="rounded-2xl border border-[var(--landing-border)] bg-[var(--landing-surface)] p-5 sm:p-6 flex flex-col justify-between gap-5 transition-colors hover:border-[var(--landing-border-strong)]"
              >
                <div className="space-y-3 text-start">
                  <div className="flex items-center justify-between gap-3">
                    <span className="w-10 h-10 rounded-xl bg-[var(--landing-violet)]/15 border border-[var(--landing-violet)]/25 text-[var(--landing-violet)] inline-flex items-center justify-center shrink-0">
                      <Icon className="w-5 h-5" aria-hidden="true" />
                    </span>
                    <span className="text-xs font-mono-tabular text-[var(--landing-muted)]">{feat.no}</span>
                  </div>

                  <h3 className="text-base sm:text-lg font-bold text-[var(--landing-text)]">
                    {isFa ? feat.faTitle : feat.enTitle}
                  </h3>

                  <p className="text-xs sm:text-sm text-[var(--landing-muted)] leading-[1.8]">
                    {isFa ? feat.faDesc : feat.enDesc}
                  </p>
                </div>

                <div className="pt-3 border-t border-[var(--landing-border)] flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs text-[var(--landing-muted)]">
                    {isFa ? feat.faMeta : feat.enMeta}
                  </span>

                  <button
                    type="button"
                    onClick={() => navigate(feat.path)}
                    className="min-h-[40px] inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--landing-violet)] hover:underline cursor-pointer"
                  >
                    <span>{isFa ? feat.ctaFa : feat.ctaEn}</span>
                    <DirArrow className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* =====================================================================
          AUDIENCE & USE-CASE SECTION — Instructors, Institutes, Webinar Hosts
         ===================================================================== */}
      <section className="vr-container py-10 sm:py-14 border-t border-[var(--landing-border)]">
        <div className="space-y-2 mb-8 text-start max-w-2xl">
          <h2 className="text-2xl sm:text-3xl font-bold text-[var(--landing-text)] tracking-tight">
            {isFa ? 'متناسب با نقش شما در آموزش' : 'Designed for every role running sessions'}
          </h2>
          <p className="text-sm text-[var(--landing-muted)] leading-relaxed">
            {isFa
              ? 'از کلاس‌های فردی تا مدیریت چند مدرس در آموزشگاه و فروش بلیط رویدادهای عمومی.'
              : 'From solo instructors to multi-member institutes and ticketed public webinars.'}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-5">
          {audienceTracks.map((track) => {
            const Icon = track.icon;
            const points = isFa ? track.pointsFa : track.pointsEn;
            return (
              <div
                key={track.enTitle}
                className="rounded-2xl border border-[var(--landing-border)] bg-[var(--landing-surface)] p-5 sm:p-6 flex flex-col justify-between gap-5"
              >
                <div className="space-y-4 text-start">
                  <div className="flex items-center gap-3">
                    <span className="w-9 h-9 rounded-xl bg-[var(--landing-plum)]/40 border border-[var(--landing-border-strong)] text-[var(--landing-violet)] inline-flex items-center justify-center shrink-0">
                      <Icon className="w-4 h-4" aria-hidden="true" />
                    </span>
                    <span className="text-xs font-semibold text-[var(--landing-muted)]">
                      {isFa ? track.faTag : track.enTag}
                    </span>
                  </div>

                  <h3 className="text-lg font-bold text-[var(--landing-text)]">
                    {isFa ? track.faTitle : track.enTitle}
                  </h3>

                  <ul className="space-y-2 text-xs sm:text-sm text-[var(--landing-muted)] leading-relaxed">
                    {points.map((pt) => (
                      <li key={pt} className="flex items-start gap-2">
                        <span className="text-[var(--landing-violet)] font-bold" aria-hidden="true">
                          —
                        </span>
                        <span>{pt}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div>
                  <Button variant="secondary" size="sm" onClick={() => navigate(track.path)} rightIcon={<DirArrow className="w-3.5 h-3.5" />}>
                    {isFa ? track.ctaFa : track.ctaEn}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* =====================================================================
          FINAL CALL TO ACTION
         ===================================================================== */}
      <section className="vr-container py-8 sm:py-12">
        <div className="vr-landing-cta-surface rounded-3xl border border-[var(--landing-border-strong)] p-6 sm:p-10 lg:p-12 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
          <div className="space-y-2.5 max-w-2xl text-start">
            <h2 className="text-2xl sm:text-3xl font-bold text-[var(--landing-text)] tracking-tight [text-wrap:balance]">
              {isFa ? 'اولین اتاقت رو باز کن' : 'Open your first room'}
            </h2>
            <p className="text-sm sm:text-base text-[var(--landing-muted)] leading-relaxed">
              {isFa
                ? 'با حسابت وارد شو، یه اتاق بساز و لینکش رو بفرست. برای شروع، پلن رایگان کاملاً کافیه.'
                : 'Sign in, open a room, and share the join link. The free plan has everything you need to start.'}
            </p>
            <div className="text-xs text-[var(--landing-muted)] tabular-nums pt-1">
              {isFa
                ? `ظرفیت تا ${formatNumber(100, locale)} نفر در پلن‌های سازمانی · ${formatNumber(10, locale)} صفحه تخته سفید`
                : `Up to ${formatNumber(100, locale)} seats on institute plans · ${formatNumber(10, locale)} whiteboard pages`}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 shrink-0">
            <Button
              variant="primary"
              size="lg"
              onClick={startAction}
              rightIcon={<DirArrow className="w-4 h-4" aria-hidden="true" />}
              className="min-h-[46px] px-6 rounded-xl bg-[var(--landing-violet)] hover:bg-[#9333EA] text-white shadow-[0_12px_30px_-10px_rgba(168,85,247,0.65)]"
            >
              {isSignedIn ? t.startSession : isFa ? 'شروع رایگان' : 'Start Free'}
            </Button>

            <Button
              variant="secondary"
              size="lg"
              onClick={() => navigate('/help')}
              className="min-h-[46px] px-5 rounded-xl"
            >
              {isFa ? 'راهنما' : 'Help'}
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
};
