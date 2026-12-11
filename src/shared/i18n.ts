import { toJalaali } from 'jalaali-js';

export type Locale = 'fa' | 'en';
export type ThemeMode = 'light' | 'dark' | 'system';

export function toPersianDigits(input: string | number): string {
  const map = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
  return String(input).replace(/\d/g, (d) => map[Number(d)] ?? d);
}

export function formatNumber(value: number, locale: Locale): string {
  return new Intl.NumberFormat(locale === 'fa' ? 'fa-IR' : 'en-US').format(value);
}

export function formatToman(amountToman: number, locale: Locale): string {
  if (amountToman === 0) {
    return locale === 'fa' ? 'رایگان' : 'Free';
  }
  const num = formatNumber(amountToman, locale);
  return locale === 'fa' ? `${num} تومان` : `${num} Toman`;
}

export function formatDateTime(isoOrDate: string | Date, locale: Locale): string {
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(d.getTime())) return '—';

  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');

  if (locale === 'fa') {
    const j = toJalaali(d.getFullYear(), d.getMonth() + 1, d.getDate());
    const months = [
      'فروردین',
      'اردیبهشت',
      'خرداد',
      'تیر',
      'مرداد',
      'شهریور',
      'مهر',
      'آبان',
      'آذر',
      'دی',
      'بهمن',
      'اسفند',
    ];
    const dateStr = `${toPersianDigits(j.jd)} ${months[j.jm - 1]} ${toPersianDigits(j.jy)}`;
    return `${dateStr} · ${toPersianDigits(`${hh}:${mm}`)}`;
  }

  return `${d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })} · ${hh}:${mm}`;
}

export function formatDuration(seconds: number, locale: Locale): string {
  const safe = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const raw =
    hrs > 0
      ? `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
      : `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  return locale === 'fa' ? toPersianDigits(raw) : raw;
}

export const COPY = {
  fa: {
    brand: 'VornRoom',
    navHome: 'خانه',
    navClasses: 'کلاس آنلاین',
    navWebinars: 'وبینار و بلیط',
    navPricing: 'تعرفه‌ها',
    navHelp: 'راهنما',
    navAbout: 'درباره‌ی ما',
    startFree: 'رایگان شروع کن',
    signIn: 'ورود',
    dashboard: 'داشبورد',
    startSession: 'یه جلسه بساز',
    joinRoom: 'بریم تو اتاق',
    leaveRoom: 'خروج از اتاق',
    endSession: 'تموم کردن برای همه',
    capacityLimitNote: 'ظرفیت اتاق برای کلاس و وبینار زنده انعطاف‌پذیره',
    tomanUnit: 'تومان',
    monthly: 'ماهانه',
    annual: 'سالانه (۲۰٪ تخفیف)',
    paymentNotice: 'پرداخت از طریق درگاه امن انجام می‌شود؛ پلن پس از تأیید پرداخت فعال می‌شود.',
    aiMachineNotice: 'این متن رو هوش مصنوعی نوشته؛ قبل از اینکه جایی پخشش کنی، یه نگاهی بهش بنداز.',
    privacyConsentNote: 'هوش مصنوعی فقط وقتی کار می‌کنه که میزبان بهش اجازه بده.',
  },
  en: {
    brand: 'VornRoom',
    navHome: 'Home',
    navClasses: 'Online Classes',
    navWebinars: 'Webinars & Meetings',
    navPricing: 'Pricing',
    navHelp: 'Help',
    navAbout: 'About',
    startFree: 'Start Free',
    signIn: 'Sign In',
    dashboard: 'Dashboard',
    startSession: 'Start Session',
    joinRoom: 'Join Room',
    leaveRoom: 'Leave',
    endSession: 'End for All',
    capacityLimitNote: 'Flexible room capacity for classes and live webinars',
    tomanUnit: 'Toman',
    monthly: 'Monthly',
    annual: 'Annual (20% off)',
    paymentNotice: 'Secure gateway checkout — your plan activates after payment is verified.',
    aiMachineNotice: 'AI-generated output — review before sharing.',
    privacyConsentNote: 'AI transcription and summaries run only with host consent.',
  },
} as const;
