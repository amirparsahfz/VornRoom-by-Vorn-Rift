/* Hallmark · theme: Ivory Ledger · genre: editorial · slop test: pass
 * pre-emit critique: P5 H5 E5 S5 R5 V5
 *
 * Every route below uses a DIFFERENT macrostructure so the site never reads as one
 * template in six colourways:
 *   /          → masthead + numbered ledger + full-bleed plate
 *   /classes   → sticky step rail + essay column
 *   /webinars  → ticket desk: sticky sidebar + hairline catalog rows
 *   /pricing   → rate-card matrix (table on desktop, stacked blocks on mobile)
 *   /help      → index column + entry list
 *   /about     → letter column + fact stack + plain form
 * No invented metrics, testimonials or logo walls: only facts this codebase can back.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  FileText,
  Mic,
  PenTool,
  Search,
  ShieldCheck,
  Tag,
  ThumbsDown,
  ThumbsUp,
  Ticket,
  Users,
  Video,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useApp } from '../context/AppContext.tsx';
import { COPY, formatDateTime, formatNumber, formatToman } from '../shared/i18n.ts';
import type { PlanRecord, PublicWebinarItem, WebinarRegistrationRecord } from '../shared/types.ts';
import { VornLogoIcon } from './VornLogoIcon.tsx';

interface PublicPagesProps {
  onOpenAuth: () => void;
}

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

const cardReveal = {
  hidden: { opacity: 0, y: 18 },
  visible: (i = 0) => ({
    opacity: 1,
    y: 0,
    transition: { duration: 0.45, delay: i * 0.08, ease: [0.22, 1, 0.36, 1] as const },
  }),
};

const fadeUp = {
  hidden: { opacity: 0, y: 22 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.6, ease: [0.22, 1, 0.36, 1] as const } },
};

const staggerParent = {
  hidden: {},
  visible: { transition: { staggerChildren: 0.1 } },
};

export const PublicPages: React.FC<PublicPagesProps> = ({ onOpenAuth }) => {
  const { locale, route, navigate, firebaseUser, isGuest, platformConfig } = useApp();
  const t = COPY[locale];
  const path = route.split('?')[0];
  const isFa = locale === 'fa';
  const DirArrow = isFa ? ArrowLeft : ArrowRight;

  const [plans, setPlans] = useState<PlanRecord[]>([]);
  const [plansLoading, setPlansLoading] = useState(true);
  const [plansError, setPlansError] = useState(false);
  const [billingPeriod, setBillingPeriod] = useState<'monthly' | 'annual'>('monthly');
  const [helpQuery, setHelpQuery] = useState('');
  const [helpCategory, setHelpCategory] = useState('all');
  const [helpStats, setHelpStats] = useState<Record<string, { yes: number; no: number }>>({});
  const [feedbackSent, setFeedbackSent] = useState<Record<string, boolean>>({});
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [contactState, setContactState] = useState({ name: '', email: '', organization: '', message: '' });
  const [contactStatus, setContactStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');

  // Public Webinars catalog, registration, Toman checkout and ticket pass lookup.
  const [webinars, setWebinars] = useState<PublicWebinarItem[]>([]);
  const [webinarsLoading, setWebinarsLoading] = useState(false);
  const [webinarsError, setWebinarsError] = useState(false);
  const [ticketLookupCode, setTicketLookupCode] = useState('');
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [lookingUp, setLookingUp] = useState(false);

  const [checkoutWebinar, setCheckoutWebinar] = useState<PublicWebinarItem | null>(null);
  const [checkoutStep, setCheckoutStep] = useState<'details' | 'gateway' | 'ticket'>('details');
  const [selectedTicketId, setSelectedTicketId] = useState<string>('');
  const [regQty, setRegQty] = useState(1);
  const [regName, setRegName] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regOrgName, setRegOrgName] = useState('');
  const [promoInput, setPromoInput] = useState('');
  const [promoSummary, setPromoSummary] = useState<{
    couponCode: string | null;
    subtotalToman: number;
    discountToman: number;
    totalPaidToman: number;
  } | null>(null);
  const [promoMsg, setPromoMsg] = useState<string | null>(null);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [checkoutSubmitting, setCheckoutSubmitting] = useState(false);
  const [gatewayInfo, setGatewayInfo] = useState<{
    provider: string;
    paymentRef: string;
    amountToman: number;
  } | null>(null);
  const [issuedPass, setIssuedPass] = useState<{
    registration: WebinarRegistrationRecord;
    webinarTitle: string;
    orgName: string;
    joinUrl: string | null;
  } | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  const loadPlans = useCallback(async () => {
    setPlansLoading(true);
    setPlansError(false);
    try {
      const r = await fetch('/api/public/plans');
      if (!r.ok) throw new Error('plans');
      const d = await r.json();
      setPlans(Array.isArray(d.plans) ? d.plans : []);
    } catch {
      setPlansError(true);
    } finally {
      setPlansLoading(false);
    }
  }, []);

  // Plans are only rendered on /pricing: the landing page must not pay for this request.
  useEffect(() => {
    if (path !== '/pricing') return;
    void loadPlans();
  }, [path, loadPlans]);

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
      // Helpfulness counts are decoration: a failure must not break the page.
    }
  }, []);

  useEffect(() => {
    if (path !== '/help') return;
    void loadHelpStats();
  }, [path, loadHelpStats]);

  const openCheckoutForWebinar = (w: PublicWebinarItem) => {
    setCheckoutWebinar(w);
    setCheckoutStep('details');
    setSelectedTicketId(w.tickets[0]?.id || '');
    setRegQty(1);
    setPromoInput('');
    setPromoSummary(null);
    setPromoMsg(null);
    setCheckoutError(null);
    setGatewayInfo(null);
    setIssuedPass(null);
  };

  const closeCheckout = () => {
    setCheckoutWebinar(null);
    setIssuedPass(null);
    setGatewayInfo(null);
    setCheckoutError(null);
    // A ?event= deep link must not survive the sheet, or a refresh reopens it.
    if (route.includes('?event=')) navigate('/webinars');
  };

  const checkoutOpen = Boolean(checkoutWebinar || issuedPass);

  // The sheet owns the screen while it is open: Escape closes it and the page
  // behind it must not scroll under a finger.
  useEffect(() => {
    if (!checkoutOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setCheckoutWebinar(null);
        setIssuedPass(null);
        setGatewayInfo(null);
        setCheckoutError(null);
      }
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [checkoutOpen]);

  const loadWebinars = useCallback(async () => {
    setWebinarsLoading(true);
    setWebinarsError(false);
    try {
      const qs = route.includes('?') ? route.split('?')[1] : window.location.search.replace(/^\?/, '');
      const eventParam = new URLSearchParams(qs).get('event');
      const r = await fetch('/api/public/webinars');
      if (!r.ok) throw new Error('webinars');
      const d = await r.json();
      const list: PublicWebinarItem[] = Array.isArray(d.webinars) ? d.webinars : [];
      setWebinars(list);
      if (eventParam) {
        const found = list.find((item) => item.id === eventParam);
        if (found) {
          openCheckoutForWebinar(found);
        } else {
          const det = await fetch(`/api/public/webinars/${encodeURIComponent(eventParam)}`);
          if (det.ok) {
            const detJson = await det.json();
            if (detJson.webinar) openCheckoutForWebinar(detJson.webinar);
          }
        }
      }
    } catch {
      setWebinarsError(true);
    } finally {
      setWebinarsLoading(false);
    }
  }, [route]);

  useEffect(() => {
    if (path !== '/webinars') return;
    void loadWebinars();
  }, [path, loadWebinars]);

  const startAction = () => {
    if (firebaseUser && !isGuest) navigate('/dashboard');
    else onOpenAuth();
  };

  const applyPromoCode = async () => {
    if (!checkoutWebinar || !selectedTicketId) return;
    setPromoMsg(null);
    setCheckoutError(null);
    try {
      const resp = await fetch(`/api/public/webinars/${checkoutWebinar.id}/validate-coupon`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ticketId: selectedTicketId,
          quantity: regQty,
          couponCode: promoInput.trim(),
        }),
      });
      const d = await resp.json();
      if (!resp.ok) {
        setPromoSummary(null);
        setPromoMsg(d.error || (isFa ? 'این کد تخفیف معتبر نیست؛ یه بار دیگه بررسیش کن.' : 'Invalid coupon code.'));
        return;
      }
      setPromoSummary({
        couponCode: d.couponCode,
        subtotalToman: d.subtotalToman,
        discountToman: d.discountToman,
        totalPaidToman: d.totalPaidToman,
      });
      if (d.couponCode) {
        setPromoMsg(
          isFa
            ? `کد ${d.couponCode} نشست! ${formatToman(d.discountToman, locale)} تخفیف گرفتی.`
            : `Coupon ${d.couponCode} applied.`,
        );
      }
    } catch {
      setPromoMsg(isFa ? 'کد تخفیف چک نشد. دوباره امتحان کن.' : 'Coupon check failed.');
    }
  };

  const submitWebinarRegistration = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkoutWebinar || !selectedTicketId) return;
    setCheckoutSubmitting(true);
    setCheckoutError(null);
    try {
      const resp = await fetch(`/api/public/webinars/${checkoutWebinar.id}/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ticketId: selectedTicketId,
          quantity: regQty,
          fullName: regName.trim(),
          phone: regPhone.trim(),
          email: regEmail.trim(),
          organizationName: regOrgName.trim(),
          couponCode: promoSummary?.couponCode || promoInput.trim(),
        }),
      });
      const d = await resp.json();
      if (!resp.ok) throw new Error(d.error || 'Registration failed');

      // Real gateway: hand the browser over to Zarinpal, the callback settles the ticket.
      if (d.gateway?.redirectUrl) {
        window.location.assign(d.gateway.redirectUrl);
        return;
      }

      if (d.gatewayRequired && d.gateway) {
        setGatewayInfo(d.gateway);
        setIssuedPass({
          registration: d.registration,
          webinarTitle: checkoutWebinar.title,
          orgName: checkoutWebinar.orgName,
          joinUrl: null,
        });
        setCheckoutStep('gateway');
      } else {
        setIssuedPass({
          registration: d.registration,
          webinarTitle: checkoutWebinar.title,
          orgName: checkoutWebinar.orgName,
          joinUrl: d.joinUrl,
        });
        setCheckoutStep('ticket');
        setWebinars((prev) =>
          prev.map((w) =>
            w.id === checkoutWebinar.id ? { ...w, registeredCount: w.registeredCount + regQty } : w,
          ),
        );
      }
    } catch (err: unknown) {
      setCheckoutError(err instanceof Error ? err.message : 'Unable to complete registration.');
    } finally {
      setCheckoutSubmitting(false);
    }
  };

  const verifyWebinarGateway = async (outcome: 'verified' | 'failed') => {
    if (!gatewayInfo) return;
    setCheckoutSubmitting(true);
    setCheckoutError(null);
    try {
      const resp = await fetch(`/api/public/webinars/payments/${gatewayInfo.paymentRef}/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ outcome }),
      });
      const d = await resp.json();
      if (!resp.ok) throw new Error(d.error || 'Verification failed');
      if (outcome === 'failed' || d.registration?.paymentStatus === 'failed') {
        setCheckoutError(isFa ? 'پرداخت انجام نشد. نگران نباش، پولی کم نشده؛ دوباره امتحان کن.' : 'Gateway payment failed.');
        return;
      }
      setIssuedPass((prev) =>
        prev
          ? {
              ...prev,
              registration: d.registration,
              joinUrl: d.joinUrl,
            }
          : null,
      );
      setCheckoutStep('ticket');
      if (checkoutWebinar) {
        setWebinars((prev) =>
          prev.map((w) =>
            w.id === checkoutWebinar.id ? { ...w, registeredCount: w.registeredCount + regQty } : w,
          ),
        );
      }
    } catch (err: unknown) {
      setCheckoutError(err instanceof Error ? err.message : 'Gateway verification error');
    } finally {
      setCheckoutSubmitting(false);
    }
  };

  const lookupTicket = useCallback(
    async (rawCode: string) => {
      const code = rawCode.trim().toUpperCase();
      if (!code) return;
      setLookingUp(true);
      setLookupError(null);
      try {
        const resp = await fetch(`/api/public/tickets/${encodeURIComponent(code)}`);
        const d = await resp.json();
        if (!resp.ok || !d.ticketPass) {
          setLookupError(d.error || (isFa ? 'بلیطی با این کد پیدا نکردم. کد رو دوباره چک کن.' : 'No ticket found for that code.'));
          return;
        }
        setCheckoutWebinar(null);
        setGatewayInfo(null);
        setIssuedPass({
          registration: d.ticketPass.registration,
          webinarTitle: d.ticketPass.webinarTitle,
          orgName: d.ticketPass.orgName,
          joinUrl: d.ticketPass.joinUrl,
        });
        setCheckoutStep('ticket');
      } catch {
        setLookupError(isFa ? 'الان نتونستم بلیطت رو پیدا کنم. چند لحظه بعد دوباره بزن.' : 'Unable to look up the ticket.');
      } finally {
        setLookingUp(false);
      }
    },
    [isFa],
  );

  const handleLookupTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    await lookupTicket(ticketLookupCode);
  };

  // Returning from the gateway: show the settled ticket, or a retry message.
  useEffect(() => {
    if (path !== '/webinars') return;
    const qs = route.includes('?') ? route.split('?')[1] : window.location.search.replace(/^\?/, '');
    const params = new URLSearchParams(qs);
    const ticketCode = params.get('ticket');
    if (ticketCode) {
      setTicketLookupCode(ticketCode.toUpperCase());
      void lookupTicket(ticketCode);
    }
    if (params.get('payment') === 'failed') {
      setLookupError(isFa ? 'پرداخت انجام نشد. دوباره تلاش کن.' : 'Payment failed. Try again.');
    }
    // Only react to route changes; lookupTicket is stable for a given language.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, route]);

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
      // Roll the vote back rather than claiming a vote the server never stored.
      setFeedbackSent((prev) => {
        const next = { ...prev };
        delete next[articleId];
        return next;
      });
      setFeedbackError(isFa ? 'نظرت ثبت نشد. دوباره امتحان کن.' : 'Your vote was not saved. Try again.');
    }
  };

  const submitContact = async (e: React.FormEvent) => {
    e.preventDefault();
    setContactStatus('sending');
    try {
      const resp = await fetch('/api/public/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(contactState),
      });
      if (!resp.ok) throw new Error('Invalid contact payload');
      setContactStatus('sent');
      setContactState({ name: '', email: '', organization: '', message: '' });
    } catch {
      setContactStatus('error');
    }
  };

  const helpCategories = useMemo(
    () => ['all', ...Array.from(new Set(HELP_ARTICLES.map((a) => a.categoryEn)))],
    [],
  );

  /* ------------------------------------------------------------------ classes */
  if (path === '/classes') {
    return (
      <div className="hl-page py-10 sm:py-14">
        <motion.header
          initial="hidden"
          animate="visible"
          variants={staggerParent}
          className="max-w-[46rem]"
        >
          <motion.p variants={fadeUp} className="hl-meta">{isFa ? 'کلاس آنلاین' : 'Online classes'}</motion.p>
          <motion.h1 variants={fadeUp} className="hl-display mt-3">
            {isFa ? 'از «میکروفونت میاد؟» تا گزارش حضور؛ یه کلاس زنده از اول تا آخر' : 'One live class, from mic check to attendance'}
          </motion.h1>
          <motion.p variants={fadeUp} className="hl-lead mt-5">
            {isFa
              ? 'پنج قدمی که هر جلسه ازشون رد می‌شه. دقیقاً همون چیزی که تو برنامه می‌بینی، بدون تعارف و بدون حرف اضافه.'
              : 'The five stages every session passes through, described as the product actually behaves.'}
          </motion.p>
        </motion.header>

        <div className="mt-10 sm:mt-14 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12">
          <aside className="lg:col-span-3">
            <div className="lg:sticky lg:top-28">
              <p className="hl-meta mb-2">{isFa ? 'قدم‌به‌قدم' : 'Session path'}</p>
              <nav aria-label={isFa ? 'ببین کلاس چطوره' : 'Session stages'}>
                {CLASS_STEPS.map((step) => (
                  <a
                    key={step.anchor}
                    href={`#${step.anchor}`}
                    className="flex items-baseline gap-3 min-h-10 py-2 border-t border-[var(--color-rule)] text-[0.8125rem] text-[var(--color-muted)] whitespace-nowrap hover:text-[var(--color-ink)] transition-colors"
                  >
                    <span className="hl-num text-[0.6875rem] text-[var(--color-accent)]">{step.no}</span>
                    <span className="truncate">{isFa ? step.titleFa : step.titleEn}</span>
                  </a>
                ))}
              </nav>
              <button type="button" onClick={startAction} className="hl-btn mt-5 w-full">
                {t.startSession}
              </button>
            </div>
          </aside>

          <div className="lg:col-span-9 space-y-10 sm:space-y-12">
            {CLASS_STEPS.map((step, idx) => (
              <React.Fragment key={step.anchor}>
                <motion.article
                  id={step.anchor}
                  custom={idx}
                  initial="hidden"
                  whileInView="visible"
                  viewport={{ once: true, amount: 0.3 }}
                  variants={cardReveal}
                  className="scroll-mt-28 border-t border-[var(--color-rule-strong)] pt-6"
                >
                  <div className="flex items-baseline gap-4">
                    <span className="hl-num text-sm text-[var(--color-accent)]">{step.no}</span>
                    <div className="min-w-0">
                      <h2 className="hl-title">{isFa ? step.titleFa : step.titleEn}</h2>
                      <p className="hl-body mt-2.5 max-w-[38rem]">{isFa ? step.bodyFa : step.bodyEn}</p>
                      <p className="hl-meta mt-3">{isFa ? step.metaFa : step.metaEn}</p>
                    </div>
                  </div>
                </motion.article>

                {idx === 1 && (
                  <motion.figure
                    initial={{ opacity: 0, scale: 0.97 }}
                    whileInView={{ opacity: 1, scale: 1 }}
                    viewport={{ once: true, amount: 0.3 }}
                    transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
                    className="space-y-2"
                  >
                    <div className="hl-plate aspect-[16/10]">
                      <picture>
                        <source
                          type="image/webp"
                          srcSet="/assets/images/usecase_online_class-480.webp 480w, /assets/images/usecase_online_class-800.webp 800w, /assets/images/usecase_online_class-1200.webp 1200w"
                          sizes="(min-width: 1024px) 760px, 92vw"
                        />
                        <img
                          src="/assets/images/usecase_online_class-1200.jpg"
                          alt={isFa ? 'مدرس با قلم دیجیتال روی صفحه درس می‌ده' : 'Instructor teaching with a pen display'}
                          width={1200}
                          height={896}
                          loading="lazy"
                          decoding="async"
                        />
                      </picture>
                    </div>
                    <figcaption className="hl-meta">
                      {isFa ? 'یه کلاس زنده، وسط VornRoom' : 'A live class running in VornRoom'}
                    </figcaption>
                  </motion.figure>
                )}
              </React.Fragment>
            ))}

            <section className="border-t border-[var(--color-rule-strong)] pt-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <p className="hl-body max-w-[30rem]">
                {isFa
                  ? 'آموزشگاه داری؟ هر نفر نقش و اجازه‌ی خودش رو داره و همه‌چی تو فضای خود آموزشگاه می‌مونه؛ قاطی نمی‌شه.'
                  : 'On an institute plan every attendee carries their own role and permissions, and everything stays inside that workspace.'}
              </p>
              <div className="flex flex-wrap gap-2.5">
                <button type="button" onClick={() => navigate('/webinars')} className="hl-btn-quiet">
                  {t.navWebinars}
                </button>
                <button type="button" onClick={() => navigate('/pricing')} className="hl-btn-quiet">
                  {t.navPricing}
                </button>
              </div>
            </section>
          </div>
        </div>
      </div>
    );
  }

  /* ----------------------------------------------------------------- webinars */
  if (path === '/webinars') {
    const activeTier = checkoutWebinar?.tickets.find((tk) => tk.id === selectedTicketId) || null;
    const baseSubtotal = activeTier ? activeTier.priceToman * regQty : 0;
    const effectiveDiscount =
      promoSummary && promoSummary.subtotalToman === baseSubtotal ? promoSummary.discountToman : 0;
    const effectiveTotal = Math.max(0, baseSubtotal - effectiveDiscount);

    return (
      <div className="hl-page py-10 sm:py-14">
        <header className="max-w-[46rem]">
          <p className="hl-meta">{isFa ? 'بلیط‌فروشی آنلاین' : 'Online ticketing'}</p>
          <h1 className="hl-display mt-3">
            {isFa ? 'جلسه‌ی دلخواهت رو پیدا کن، بلیطت رو بگیر' : 'The ticket desk: pick a session, take a pass'}
          </h1>
          <p className="hl-lead mt-5">
            {isFa
              ? 'بلیط رایگان یا پولی، با کد تخفیف. آخرش هم یه کد ورود مخصوص خودت می‌گیری که هر وقت خواستی باهاش برمی‌گردی تو اتاق.'
              : 'Free or paid tiers, promo codes, and one pass code you can use to return to the room later.'}
          </p>
          <button type="button" onClick={startAction} className="hl-btn mt-6">
            {isFa ? 'وبینار خودت رو بساز و بلیط بفروش' : 'Host and sell tickets'}
            <DirArrow className="w-4 h-4" aria-hidden="true" />
          </button>
        </header>

        <div className="mt-10 sm:mt-14 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
          <aside className="lg:col-span-4 lg:sticky lg:top-28 space-y-6">
            <form onSubmit={handleLookupTicket} className="space-y-3 border-t border-[var(--color-rule-strong)] pt-5">
              <h2 className="hl-title">{isFa ? 'بلیطت رو پیدا کن' : 'Find your pass'}</h2>
              <p className="hl-body">
                {isFa
                  ? 'کد بلیطت رو از ایمیل یا پیامکت بردار و همین‌جا بزن.'
                  : 'Enter the ticket code from your email or message.'}
              </p>
              <label className="block">
                <span className="hl-meta">{isFa ? 'کد بلیط' : 'Ticket code'}</span>
                <input
                  required
                  dir="ltr"
                  value={ticketLookupCode}
                  onChange={(e) => setTicketLookupCode(e.target.value.toUpperCase())}
                  placeholder="VR-XXXXXXXX"
                  className="hl-field mt-1.5 hl-num uppercase tracking-wider"
                />
              </label>
              <button type="submit" disabled={lookingUp} className="hl-btn w-full">
                {lookingUp ? (isFa ? 'یه لحظه صبر کن…' : 'Checking…') : isFa ? 'بلیطم رو نشون بده' : 'Show my pass'}
              </button>
              {lookupError && (
                <p className="text-xs" style={{ color: 'var(--color-negative)' }} role="alert">
                  {lookupError}
                </p>
              )}
            </form>

            <div className="space-y-2 border-t border-[var(--color-rule)] pt-4">
              <h2 className="hl-meta">{isFa ? 'چند تا نکته‌ی کوچیک' : 'Desk notes'}</h2>
              <ul className="space-y-2 text-[0.8125rem] leading-relaxed text-[var(--color-muted)]">
                <li>{isFa ? 'قیمت شفافه و هزینه‌ی مخفی نداره.' : 'Clear pricing with no hidden fees.'}</li>
                <li>{isFa ? 'ظرفیت هر نوع بلیط جدا حساب می‌شه.' : 'Each tier has its own seat count.'}</li>
                <li>{isFa ? 'پرداخت امن از طریق درگاه بانکی انجام می‌شود.' : 'Checkout runs through a secure bank gateway.'}</li>
                <li>
                  {isFa
                    ? 'به‌محض پرداخت، کد ورودت همون‌جا صادر می‌شه.'
                    : 'The pass code is issued on the same screen after payment.'}
                </li>
              </ul>
            </div>
          </aside>

          <section className="lg:col-span-8">
            <div className="flex items-baseline justify-between gap-4 border-b border-[var(--color-rule-strong)] pb-2">
              <h2 className="hl-headline">{isFa ? 'جلسه‌های باز' : 'Open sessions'}</h2>
              <span className="hl-meta">
                {webinarsLoading
                  ? isFa
                    ? 'یه لحظه'
                    : 'Loading'
                  : `${formatNumber(webinars.length, locale)} ${isFa ? 'جلسه' : 'listed'}`}
              </span>
            </div>

            {webinarsLoading ? (
              <div aria-hidden="true">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="border-t border-[var(--color-rule)] py-5 space-y-3">
                    <div className="h-3 w-1/3 rounded bg-[var(--color-accent-soft)] animate-pulse" />
                    <div className="h-5 w-3/4 rounded bg-[var(--color-accent-soft)] animate-pulse" />
                    <div className="h-3 w-2/3 rounded bg-[var(--color-accent-soft)] animate-pulse" />
                  </div>
                ))}
              </div>
            ) : webinarsError ? (
              <div className="border-t border-[var(--color-rule)] py-10 space-y-4">
                <p className="hl-body">
                  {isFa
                    ? 'لیست جلسه‌ها بالا نیومد. اینترنتت رو چک کن و دوباره امتحان کن.'
                    : 'The session list did not load. Check the connection and try again.'}
                </p>
                <button type="button" onClick={() => void loadWebinars()} className="hl-btn-quiet">
                  {isFa ? 'یه بار دیگه امتحان کن' : 'Try again'}
                </button>
              </div>
            ) : webinars.length === 0 ? (
              <div className="border-t border-[var(--color-rule)] py-10 space-y-4">
                <h3 className="hl-title">{isFa ? 'فعلاً جلسه‌ی عمومی‌ای نداریم' : 'No public sessions just now'}</h3>
                <p className="hl-body max-w-[34rem]">
                  {isFa
                    ? 'مدرس‌ها و آموزشگاه‌ها از داشبورد یه جلسه می‌سازن و «ثبت‌نام عمومی و فروش بلیط» رو روشن می‌کنن؛ همون لحظه جلسه همین‌جا ظاهر می‌شه.'
                    : 'Instructors create a session from their dashboard and turn on public registration and ticketing; it appears here immediately.'}
                </p>
                <button type="button" onClick={startAction} className="hl-btn">
                  {isFa ? 'اولین وبینارت رو بساز' : 'Create a webinar'}
                </button>
              </div>
            ) : (
              <ul>
                {webinars.map((w, idx) => {
                  const prices = w.tickets.map((tk) => tk.priceToman);
                  const minPrice = prices.length > 0 ? Math.min(...prices) : 0;
                  return (
                    <motion.li
                      key={w.id}
                      custom={idx}
                      initial="hidden"
                      whileInView="visible"
                      viewport={{ once: true, amount: 0.2 }}
                      variants={cardReveal}
                      className="border-t border-[var(--color-rule)] py-5 grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-x-6 gap-y-3 items-start"
                    >
                      <div className="min-w-0 space-y-2">
                        <div className="flex items-center gap-2">
                          {w.orgLogoUrl ? (
                            <img
                              src={w.orgLogoUrl}
                              alt={w.orgName}
                              className="w-5 h-5 rounded-sm object-cover border border-[var(--color-rule)] shrink-0"
                            />
                          ) : (
                            <VornLogoIcon size="xs" />
                          )}
                          <span className="hl-meta truncate">{w.orgName}</span>
                        </div>
                        <h3 className="hl-title">{w.title}</h3>
                        {w.description && (
                          <p className="hl-body line-clamp-2 max-w-[36rem]">{w.description}</p>
                        )}
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.75rem] text-[var(--color-muted)]">
                          <span className="inline-flex items-center gap-1.5">
                            <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                            <span className="hl-num">
                              {formatDateTime(w.scheduledFor || w.startedAt, locale)}
                            </span>
                          </span>
                          <span className="inline-flex items-center gap-1.5">
                            <Users className="w-3.5 h-3.5" aria-hidden="true" />
                            <span className="hl-num">
                              {formatNumber(w.registeredCount, locale)} {isFa ? 'نفر ثبت‌نام کردن' : 'registered'}
                            </span>
                          </span>
                          {w.tickets.length > 0 && (
                            <span className="inline-flex items-center gap-1.5">
                              <Ticket className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>
                                {w.tickets
                                  .slice(0, 2)
                                  .map((tk) => `${isFa ? tk.titleFa : tk.titleEn} · ${formatToman(tk.priceToman, locale)}`)
                                  .join(' / ')}
                              </span>
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="sm:text-end space-y-2 sm:min-w-[10.5rem]">
                        <div className="hl-num text-lg font-bold">{formatToman(minPrice, locale)}</div>
                        <button
                          type="button"
                          onClick={() => openCheckoutForWebinar(w)}
                          disabled={w.tickets.length === 0}
                          className="hl-btn w-full sm:w-auto"
                        >
                            {w.tickets.length === 0
                              ? isFa
                                ? 'بلیط‌ها تموم شد'
                                : 'No tickets yet'
                              : isFa
                                ? 'بلیطم رو بگیرم'
                                : 'Get a ticket'}
                        </button>
                      </div>
                    </motion.li>
                  );
                })}
              </ul>
            )}

            <div className="mt-10 border-t border-[var(--color-rule-strong)] pt-5 grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-6">
              <div>
                <h3 className="hl-title">{isFa ? 'پرسش و پاسخ و نظرسنجی زنده' : 'Moderated Q&A and live polls'}</h3>
                <p className="hl-body mt-1.5">
                  {isFa
                    ? 'سؤالت رو با اسم یا ناشناس می‌فرستی، میزبان تأییدش می‌کنه و نتیجه‌ی نظرسنجی لحظه‌به‌لحظه عوض می‌شه.'
                    : 'Questions go in named or anonymous, the host approves them, and poll results update live.'}
                </p>
              </div>
              <div>
                <h3 className="hl-title">{isFa ? 'عوض کردن قالب و اتاق‌های گروهی' : 'Mode switching and breakouts'}</h3>
                <p className="hl-body mt-1.5">
                  {isFa
                    ? 'وسط جلسه قالب رو عوض کن، بچه‌ها رو بفرست تو اتاق‌های گروهی و هر وقت خواستی برشون گردون.'
                    : 'Switch the session template mid-run, split people into breakouts, and pull them back whenever you want.'}
                </p>
              </div>
            </div>
          </section>
        </div>

        {/* Checkout sheet: paper steps, no glass, no fake gateway chrome. */}
        <AnimatePresence>
          {(checkoutWebinar || issuedPass) && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-[var(--color-scrim)]"
              role="dialog"
              aria-modal="true"
            >
              <motion.div
                initial={{ opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 18 }}
                transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                className="w-full max-w-xl bg-[var(--color-canvas)] border border-[var(--color-rule-strong)] rounded-t-[var(--radius-plate)] sm:rounded-[var(--radius-plate)] max-h-[92dvh] overflow-y-auto overscroll-contain fv-palette-scroll"
              >
                <div className="sticky top-0 bg-[var(--color-canvas)] px-5 sm:px-7 pt-5 pb-3 border-b border-[var(--color-rule)]">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="hl-meta truncate">{checkoutWebinar?.orgName || issuedPass?.orgName}</p>
                      <h2 className="hl-title mt-1">{checkoutWebinar?.title || issuedPass?.webinarTitle}</h2>
                    </div>
                    <button
                      type="button"
                      onClick={closeCheckout}
                      aria-label={isFa ? 'بستن' : 'Close'}
                      className="h-9 w-9 shrink-0 inline-flex items-center justify-center rounded-[var(--radius-panel)] border border-[var(--color-rule)] cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <ol className="flex items-center gap-3 mt-3">
                    {(['details', 'gateway', 'ticket'] as const).map((step, i) => {
                      const labels =
                        step === 'details'
                          ? isFa
                            ? 'انتخاب بلیط'
                            : 'Tier'
                          : step === 'gateway'
                            ? isFa
                              ? 'پرداخت'
                              : 'Payment'
                            : isFa
                              ? 'کد ورود'
                              : 'Pass';
                      const active = checkoutStep === step;
                      return (
                        <li key={step} className="inline-flex items-center gap-1.5">
                          <span
                            className={`hl-num text-[0.6875rem] w-5 h-5 inline-flex items-center justify-center rounded-full border ${
                              active
                                ? 'border-[var(--color-accent)] text-[var(--color-accent)]'
                                : 'border-[var(--color-rule)] text-[var(--color-muted)]'
                            }`}
                          >
                            {i + 1}
                          </span>
                          <span
                            className={`text-[0.75rem] ${active ? 'font-semibold' : 'text-[var(--color-muted)]'}`}
                          >
                            {labels}
                          </span>
                        </li>
                      );
                    })}
                  </ol>
                </div>

                <div className="px-5 sm:px-7 py-5 space-y-5">
                  {checkoutError && (
                    <p
                      className="text-xs leading-relaxed border-s-2 ps-3 py-2"
                      style={{
                        color: 'var(--color-negative)',
                        borderColor: 'var(--color-negative)',
                        background: 'var(--color-negative-soft)',
                      }}
                      role="alert"
                    >
                      {checkoutError}
                    </p>
                  )}

                  {checkoutStep === 'details' && checkoutWebinar && (
                    <form onSubmit={submitWebinarRegistration} className="space-y-5">
                      <fieldset className="space-y-2">
                        <legend className="hl-meta mb-1">{isFa ? 'کدوم بلیط؟' : 'Ticket tier'}</legend>
                        {checkoutWebinar.tickets.map((tk) => {
                          const selected = tk.id === selectedTicketId;
                          const soldOut =
                            tk.remainingSeats !== null && tk.remainingSeats !== undefined && tk.remainingSeats <= 0;
                          return (
                            <button
                              key={tk.id}
                              type="button"
                              disabled={soldOut}
                              aria-pressed={selected}
                              onClick={() => {
                                setSelectedTicketId(tk.id);
                                setPromoSummary(null);
                              }}
                              className={`w-full min-h-14 px-3.5 py-2.5 border text-start flex items-center justify-between gap-3 cursor-pointer disabled:opacity-45 ${
                                selected
                                  ? 'border-[var(--color-accent)] bg-[var(--color-accent-soft)]'
                                  : 'border-[var(--color-rule)]'
                              }`}
                            >
                              <span className="min-w-0">
                                <span className="block text-sm font-semibold truncate">
                                  {isFa ? tk.titleFa : tk.titleEn}
                                </span>
                                {(tk.descriptionFa || tk.descriptionEn) && (
                                  <span className="block text-[0.6875rem] text-[var(--color-muted)] truncate">
                                    {isFa ? tk.descriptionFa : tk.descriptionEn}
                                  </span>
                                )}
                              </span>
                              <span className="shrink-0 text-end">
                                <span className="block hl-num text-sm font-bold">
                                  {formatToman(tk.priceToman, locale)}
                                </span>
                                {tk.remainingSeats !== null && tk.remainingSeats !== undefined && (
                                  <span className="block text-[0.625rem] text-[var(--color-muted)] hl-num">
                                    {soldOut
                                      ? isFa
                                        ? 'پُر شد'
                                        : 'Sold out'
                                      : `${formatNumber(tk.remainingSeats, locale)} ${isFa ? 'جای خالی' : 'left'}`}
                                  </span>
                                )}
                              </span>
                            </button>
                          );
                        })}
                      </fieldset>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <label className="block">
                          <span className="hl-meta">{isFa ? 'اسم و فامیلی' : 'Full name'}</span>
                          <input
                            required
                            value={regName}
                            onChange={(e) => setRegName(e.target.value)}
                            className="hl-field mt-1.5"
                          />
                        </label>
                        <label className="block">
                          <span className="hl-meta">{isFa ? 'موبایل' : 'Mobile'}</span>
                          <input
                            required
                            dir="ltr"
                            value={regPhone}
                            onChange={(e) => setRegPhone(e.target.value)}
                            placeholder="09…"
                            className="hl-field mt-1.5 hl-num"
                          />
                        </label>
                        <label className="block">
                          <span className="hl-meta">{isFa ? 'ایمیل (اگه خواستی)' : 'Email (optional)'}</span>
                          <input
                            type="email"
                            dir="ltr"
                            value={regEmail}
                            onChange={(e) => setRegEmail(e.target.value)}
                            className="hl-field mt-1.5"
                          />
                        </label>
                        <div className="grid grid-cols-[1fr_4rem] gap-2">
                          <label className="block">
                            <span className="hl-meta">{isFa ? 'آموزشگاه یا شرکت' : 'Institute / org'}</span>
                            <input
                              value={regOrgName}
                              onChange={(e) => setRegOrgName(e.target.value)}
                              className="hl-field mt-1.5"
                            />
                          </label>
                          <label className="block">
                            <span className="hl-meta">{isFa ? 'تعداد' : 'Qty'}</span>
                            <input
                              type="number"
                              min={1}
                              max={10}
                              value={regQty}
                              onChange={(e) => {
                                setRegQty(Math.min(10, Math.max(1, Number(e.target.value) || 1)));
                                setPromoSummary(null);
                              }}
                              className="hl-field hl-num mt-1.5 text-center"
                            />
                          </label>
                        </div>
                      </div>

                      {baseSubtotal > 0 && (
                        <div className="space-y-1.5">
                          <div className="flex gap-2">
                            <input
                              value={promoInput}
                              onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
                              placeholder={isFa ? 'کد تخفیف' : 'Promo code'}
                              dir="ltr"
                              className="hl-field flex-1 hl-num uppercase"
                            />
                            <button type="button" onClick={() => void applyPromoCode()} className="hl-btn-quiet shrink-0">
                              <Tag className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>{isFa ? 'اعمال' : 'Apply'}</span>
                            </button>
                          </div>
                          {promoMsg && (
                            <p className="text-[0.6875rem]" style={{ color: 'var(--color-accent)' }}>
                              {promoMsg}
                            </p>
                          )}
                        </div>
                      )}

                      <dl className="border-t border-[var(--color-rule)] pt-3 space-y-1.5 text-[0.8125rem]">
                        <div className="flex justify-between gap-4">
                          <dt className="text-[var(--color-muted)]">{isFa ? 'جمع' : 'Subtotal'}</dt>
                          <dd className="hl-num">{formatToman(baseSubtotal, locale)}</dd>
                        </div>
                        {effectiveDiscount > 0 && (
                          <div className="flex justify-between gap-4" style={{ color: 'var(--color-positive)' }}>
                            <dt>{isFa ? 'تخفیف' : 'Discount'}</dt>
                            <dd className="hl-num">− {formatToman(effectiveDiscount, locale)}</dd>
                          </div>
                        )}
                        <div className="flex justify-between gap-4 pt-1.5 border-t border-[var(--color-rule)] font-bold">
                          <dt>{isFa ? 'مبلغ قابل پرداخت' : 'Due'}</dt>
                          <dd className="hl-num">{formatToman(effectiveTotal, locale)}</dd>
                        </div>
                      </dl>

                      <button
                        type="submit"
                        disabled={
                          checkoutSubmitting ||
                          (effectiveTotal > 0 && platformConfig?.paymentMode === 'unconfigured')
                        }
                        className="hl-btn w-full"
                      >
                        {checkoutSubmitting
                          ? isFa
                            ? 'یه لحظه، دارم ثبت می‌کنم…'
                            : 'Processing…'
                          : effectiveTotal === 0
                            ? isFa
                              ? 'ثبت‌نام رایگان، بلیط رو بده'
                              : 'Complete free registration'
                            : isFa
                              ? 'بریم سراغ پرداخت'
                              : 'Continue to the gateway'}
                      </button>
                      {effectiveTotal > 0 && platformConfig?.paymentMode === 'unconfigured' && (
                        <p className="text-[0.75rem] leading-relaxed" style={{ color: 'var(--color-muted)' }}>
                          {isFa ? 'پرداخت پولی هنوز فعال نشده است.' : 'Paid checkout is not available yet.'}
                        </p>
                      )}
                    </form>
                  )}

                  {checkoutStep === 'gateway' && gatewayInfo && (
                    <div className="space-y-4">
                      <div className="border border-[var(--color-rule-strong)] p-4 space-y-2">
                        <div className="flex items-center gap-2 text-sm font-semibold">
                          <CreditCard className="w-4 h-4 text-[var(--color-accent)]" aria-hidden="true" />
                          <span>{isFa ? 'درگاه آزمایشی (فقط توسعه)' : 'Test gateway (development only)'}</span>
                        </div>
                        <p className="hl-meta">{isFa ? 'شماره مرجع' : 'Reference'}</p>
                        <p className="hl-num text-xs break-all">{gatewayInfo.paymentRef}</p>
                        <p className="hl-num text-lg font-bold">{formatToman(gatewayInfo.amountToman, locale)}</p>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          disabled={checkoutSubmitting}
                          onClick={() => void verifyWebinarGateway('verified')}
                          className="hl-btn"
                        >
                          {isFa ? 'تأیید موفق (فقط توسعه)' : 'Settle success (dev)'}
                        </button>
                        <button
                          type="button"
                          disabled={checkoutSubmitting}
                          onClick={() => void verifyWebinarGateway('failed')}
                          className="hl-btn-quiet"
                          style={{ color: 'var(--color-negative)', borderColor: 'var(--color-negative)' }}
                        >
                          {isFa ? 'تأیید ناموفق (فقط توسعه)' : 'Settle failure (dev)'}
                        </button>
                      </div>
                    </div>
                  )}

                  {checkoutStep === 'ticket' && issuedPass && (
                    <div className="space-y-4">
                      <div className="flex items-center gap-2" style={{ color: 'var(--color-positive)' }}>
                        <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
                        <span className="text-sm font-bold">
                          {isFa ? 'بلیطت آماده‌ست!' : 'Your pass is issued'}
                        </span>
                      </div>

                      <div className="border border-[var(--color-rule-strong)] p-4 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="hl-meta">{isFa ? 'کد ورود' : 'Pass code'}</p>
                          <p dir="ltr" className="hl-num text-xl font-bold tracking-widest break-all">
                            {issuedPass.registration.ticketCode}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText(issuedPass.registration.ticketCode).catch(() => {});
                            setCopiedCode(true);
                            window.setTimeout(() => setCopiedCode(false), 2000);
                          }}
                          className="hl-btn-quiet shrink-0"
                        >
                          {copiedCode ? (
                            <Check className="w-3.5 h-3.5" aria-hidden="true" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                          <span>{copiedCode ? (isFa ? 'کپی شد ✓' : 'Copied') : isFa ? 'کپی' : 'Copy'}</span>
                        </button>
                      </div>

                      <dl className="grid grid-cols-2 gap-3 text-[0.8125rem]">
                        <div>
                          <dt className="hl-meta">{isFa ? 'اسم' : 'Name'}</dt>
                          <dd className="font-semibold truncate">{issuedPass.registration.fullName}</dd>
                        </div>
                        <div>
                          <dt className="hl-meta">{isFa ? 'تعداد' : 'Quantity'}</dt>
                          <dd className="hl-num font-semibold">
                            {formatNumber(issuedPass.registration.quantity, locale)}
                          </dd>
                        </div>
                        <div>
                          <dt className="hl-meta">{isFa ? 'پرداخت' : 'Paid'}</dt>
                          <dd className="hl-num font-semibold">
                            {issuedPass.registration.paymentStatus === 'free'
                              ? isFa
                                ? 'رایگان'
                                : 'Free'
                              : formatToman(issuedPass.registration.totalPaidToman, locale)}
                          </dd>
                        </div>
                        <div>
                          <dt className="hl-meta">{isFa ? 'وضعیت' : 'Status'}</dt>
                          <dd className="font-semibold">
                            {issuedPass.registration.paymentStatus === 'paid'
                              ? isFa
                                ? 'پرداخت‌شده'
                                : 'Paid'
                              : isFa
                                ? 'ثبت‌شده'
                                : 'Registered'}
                          </dd>
                        </div>
                      </dl>

                      {issuedPass.joinUrl && (
                        <button
                          type="button"
                          onClick={() => navigate(issuedPass.joinUrl!)}
                          className="hl-btn w-full"
                        >
                          <Video className="w-4 h-4" aria-hidden="true" />
                          <span>{isFa ? 'برو تو اتاق وبینار' : 'Enter the live room'}</span>
                        </button>
                      )}
                      <p className="hl-note">
                        {isFa
                          ? 'این کد رو یه جا نگه دار؛ برای ورود دوباره و پیگیری بلیطت لازمش داری.'
                          : 'Keep this code — you need it to re-enter and to look the pass up again.'}
                      </p>
                    </div>
                  )}
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  }

  /* ------------------------------------------------------------------ pricing */
  if (path === '/pricing') {
    const planPrice = (plan: PlanRecord) => (billingPeriod === 'annual' ? plan.annualToman : plan.monthlyToman);
    const featureRows: {
      key: string;
      fa: string;
      en: string;
      render: (plan: PlanRecord) => string;
    }[] = [
      {
        key: 'capacity',
        fa: 'ظرفیت اتاق',
        en: 'Room capacity',
        render: (p) => `${formatNumber(p.maxParticipants, locale)} ${isFa ? 'نفر' : 'seats'}`,
      },
      {
        key: 'duration',
        fa: 'طول هر جلسه',
        en: 'Session length',
        render: (p) => `${formatNumber(p.maxDurationMinutes, locale)} ${isFa ? 'دقیقه' : 'min'}`,
      },
      {
        key: 'members',
        fa: 'اعضای سازمان',
        en: 'Org members',
        render: (p) => formatNumber(p.maxMembers, locale),
      },
      {
        key: 'recording',
        fa: 'ضبط و فضا',
        en: 'Recording',
        render: (p) =>
          p.recordingAllowed
            ? `${formatNumber(Math.round((p.storageQuotaMb / 1024) * 10) / 10, locale)} GB`
            : isFa
              ? 'ندارد'
              : 'Off',
      },
      {
        key: 'breakouts',
        fa: 'اتاق گروهی',
        en: 'Breakouts',
        render: (p) => (p.breakoutAllowed ? (isFa ? 'دارد' : 'Included') : '—'),
      },
      {
        key: 'ai',
        fa: 'اعتبار هوش مصنوعی',
        en: 'AI credits / month',
        render: (p) => formatNumber(p.aiMonthlyCredits, locale),
      },
    ];

    return (
      <div className="hl-page py-10 sm:py-14">
        <header className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-12 items-end">
          <div className="lg:col-span-7">
            <p className="hl-meta">{isFa ? 'تعرفه‌ها' : 'Pricing'}</p>
            <h1 className="hl-display mt-3">{isFa ? 'قیمت شفاف؛ بدون ستاره، بدون پاورقی' : 'Clear pricing, with nothing in the small print'}</h1>
          </div>
          <div className="lg:col-span-5 space-y-3">
            <p className="hl-body">{t.capacityLimitNote}</p>
            <div className="inline-flex items-center gap-1 border border-[var(--color-rule)] rounded-[var(--radius-panel)] p-1">
              {(['monthly', 'annual'] as const).map((period) => (
                <button
                  key={period}
                  type="button"
                  onClick={() => setBillingPeriod(period)}
                  aria-pressed={billingPeriod === period}
                  className="hl-tab"
                >
                  {period === 'monthly' ? t.monthly : t.annual}
                </button>
              ))}
            </div>
          </div>
        </header>

        {plansLoading ? (
          <div className="mt-10 border-t border-[var(--color-rule-strong)]" aria-hidden="true">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="border-t border-[var(--color-rule)] py-5">
                <div className="h-3 w-1/4 rounded bg-[var(--color-accent-soft)] animate-pulse" />
              </div>
            ))}
          </div>
        ) : plansError ? (
          <div className="mt-10 border-t border-[var(--color-rule-strong)] pt-6 space-y-4">
            <h2 className="hl-title">{isFa ? 'تعرفه‌ها بالا نیومد' : 'Pricing did not load'}</h2>
            <p className="hl-body max-w-[34rem]">
              {isFa
                ? 'اینترنتت رو چک کن و دوباره بزن. اگه باز هم نشد، از راهنما یا فرم تماس بهمون خبر بده.'
                : 'Check the network. If it keeps happening, use the help center or the contact form.'}
            </p>
            <div className="flex flex-wrap gap-2.5">
              <button type="button" onClick={() => void loadPlans()} className="hl-btn">
                {isFa ? 'یه بار دیگه' : 'Try again'}
              </button>
              <button type="button" onClick={() => navigate('/help')} className="hl-btn-quiet">
                {t.navHelp}
              </button>
            </div>
          </div>
        ) : plans.length === 0 ? (
          <div className="mt-10 border-t border-[var(--color-rule-strong)] pt-6 space-y-4">
            <h2 className="hl-title">{isFa ? 'هنوز پلنی منتشر نشده' : 'No plans published yet'}</h2>
            <p className="hl-body max-w-[34rem]">
              {isFa
                ? 'پلن‌های پیش‌فرض با اولین درخواست ساخته می‌شن. چند لحظه دیگه دوباره سر بزن.'
                : 'Baseline plans are created on the first request. Try again in a moment.'}
            </p>
            <button type="button" onClick={() => void loadPlans()} className="hl-btn-quiet">
              {isFa ? 'دوباره بارگذاری کن' : 'Reload'}
            </button>
          </div>
        ) : (
          <>
            {/* Desktop: rate card matrix. */}
            <div className="hidden md:block mt-10">
              <table className="w-full border-collapse text-sm text-start">
                <caption className="sr-only">{isFa ? 'مقایسه پلن‌ها' : 'Plan comparison'}</caption>
                <thead>
                  <tr>
                    <th scope="col" className="text-start align-bottom py-4 pe-4 w-1/4 border-b border-[var(--color-rule-strong)]">
                      <span className="hl-meta">{isFa ? 'امکانات' : 'Included'}</span>
                    </th>
                    {plans.map((plan) => (
                      <th
                        key={plan.id}
                        scope="col"
                        className="text-start align-bottom p-4 border-b border-[var(--color-rule-strong)]"
                      >
                        <span className="hl-title block">{isFa ? plan.nameFa : plan.nameEn}</span>
                        <span className="hl-meta block mt-1">{isFa ? plan.targetFa : plan.targetEn}</span>
                        <span className="hl-num block mt-3 text-lg font-bold">{formatToman(planPrice(plan), locale)}</span>
                        <span className="block text-[0.6875rem] text-[var(--color-muted)]">
                          {billingPeriod === 'annual' ? (isFa ? 'سالانه' : 'per year') : isFa ? 'ماهانه' : 'per month'}
                        </span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {featureRows.map((row) => (
                    <tr key={row.key}>
                      <th scope="row" className="text-start align-middle py-3 pe-4 font-normal text-[var(--color-muted)] border-b border-[var(--color-rule)]">
                        {isFa ? row.fa : row.en}
                      </th>
                      {plans.map((plan) => (
                        <td key={plan.id} className="align-middle p-4 border-b border-[var(--color-rule)] hl-num">
                          {row.render(plan)}
                        </td>
                      ))}
                    </tr>
                  ))}
                  <tr>
                    <td className="py-4 pe-4" />
                    {plans.map((plan) => (
                      <td key={plan.id} className="p-4 align-top">
                        <button type="button" onClick={startAction} className="hl-btn w-full">
                          {plan.monthlyToman === 0 ? t.startFree : isFa ? 'این پلن رو می‌خوام' : 'Select plan'}
                        </button>
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Mobile: one block per plan, definition rows, no horizontal scroll. */}
            <div className="md:hidden mt-8">
              {plans.map((plan) => (
                <section key={plan.id} className="border-t border-[var(--color-rule-strong)] py-5 space-y-3">
                  <div className="flex items-baseline justify-between gap-3">
                    <h2 className="hl-title">{isFa ? plan.nameFa : plan.nameEn}</h2>
                    <span className="hl-num text-base font-bold">{formatToman(planPrice(plan), locale)}</span>
                  </div>
                  <p className="hl-body">{isFa ? plan.targetFa : plan.targetEn}</p>
                  <dl className="text-[0.8125rem]">
                    {featureRows.map((row) => (
                      <div key={row.key} className="flex justify-between gap-4 py-1.5 border-t border-[var(--color-rule)]">
                        <dt className="text-[var(--color-muted)]">{isFa ? row.fa : row.en}</dt>
                        <dd className="hl-num">{row.render(plan)}</dd>
                      </div>
                    ))}
                  </dl>
                  <button type="button" onClick={startAction} className="hl-btn w-full">
                    {plan.monthlyToman === 0 ? t.startFree : isFa ? 'این پلن رو می‌خوام' : 'Select plan'}
                  </button>
                </section>
              ))}
            </div>

            <p className="hl-note mt-8 max-w-[38rem]">{t.paymentNotice}</p>
          </>
        )}
      </div>
    );
  }

  /* --------------------------------------------------------------------- help */
  if (path === '/help') {
    const filtered = HELP_ARTICLES.filter((a) => {
      const catMatch = helpCategory === 'all' || a.categoryEn === helpCategory;
      const q = helpQuery.trim().toLowerCase();
      const qMatch =
        !q ||
        a.titleFa.toLowerCase().includes(q) ||
        a.titleEn.toLowerCase().includes(q) ||
        a.bodyFa.toLowerCase().includes(q) ||
        a.bodyEn.toLowerCase().includes(q);
      return catMatch && qMatch;
    });

    return (
      <div className="hl-page py-10 sm:py-14">
        <header className="max-w-[46rem]">
          <p className="hl-meta">{isFa ? 'راهنمای محصول' : 'Product guide'}</p>
          <h1 className="hl-display mt-3">{isFa ? 'راهنما؛ ساده و قدم‌به‌قدم' : 'The help index'}</h1>
          <p className="hl-lead mt-5">
            {isFa
              ? 'هر مورد یه کار واقعی تو برنامه رو توضیح می‌ده. یه کلمه جستجو کن یا از دسته‌ها یکی رو انتخاب کن.'
              : 'Each entry describes one real behaviour of the product. Search, or pick from the index.'}
          </p>
        </header>

        <div className="mt-8 sm:mt-10">
          <label className="block relative">
            <span className="sr-only">{isFa ? 'جستجو در راهنما' : 'Search help'}</span>
            <Search
              className="w-4 h-4 absolute top-1/2 -translate-y-1/2 start-3.5 text-[var(--color-muted)]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={helpQuery}
              onChange={(e) => setHelpQuery(e.target.value)}
              placeholder={isFa ? 'مثلاً: تخته سفید، حضور و غیاب، امنیت' : 'e.g. whiteboard, attendance, privacy'}
              className="hl-field hl-field-search"
            />
          </label>
        </div>

        <div className="mt-8 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
          <aside className="lg:col-span-3">
            <div className="lg:sticky lg:top-28">
              <h2 className="hl-meta mb-2">{isFa ? 'دسته‌ها' : 'Categories'}</h2>
              <div className="flex flex-wrap lg:flex-col items-start gap-1">
                {helpCategories.map((cat) => {
                  const sample = HELP_ARTICLES.find((a) => a.categoryEn === cat);
                  const label = cat === 'all' ? (isFa ? 'همه' : 'All') : isFa ? sample?.categoryFa : cat;
                  const active = helpCategory === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setHelpCategory(cat)}
                      aria-pressed={active}
                      className={`w-full min-h-9 flex items-baseline justify-between gap-2 border-t border-[var(--color-rule)] py-1.5 text-[0.8125rem] text-start cursor-pointer ${
                        active ? 'font-semibold text-[var(--color-ink)]' : 'text-[var(--color-muted)] hover:text-[var(--color-ink)]'
                      }`}
                    >
                      <span className="whitespace-nowrap">{label}</span>
                      <span className="hl-num text-[0.625rem] text-[var(--color-muted)]">
                        {formatNumber(cat === 'all' ? HELP_ARTICLES.length : HELP_ARTICLES.filter((a) => a.categoryEn === cat).length, locale)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </aside>

          <div className="lg:col-span-9">
            <div className="flex items-baseline justify-between gap-4 border-b border-[var(--color-rule-strong)] pb-2">
              <h2 className="hl-headline">{isFa ? 'مطالب راهنما' : 'Entries'}</h2>
              <span className="hl-meta">
                {formatNumber(filtered.length, locale)} {isFa ? 'مطلب' : 'entries'}
              </span>
            </div>

            {feedbackError && (
              <p className="text-xs mt-3" style={{ color: 'var(--color-negative)' }} role="alert">
                {feedbackError}
              </p>
            )}

            {filtered.length === 0 ? (
              <div className="border-t border-[var(--color-rule)] py-8 space-y-3">
                <p className="hl-body">
                  {isFa
                    ? 'چیزی پیدا نشد. یه کلمه‌ی کوتاه‌تر امتحان کن یا از فرم تماس بپرس، خوشحال می‌شیم کمک کنیم.'
                    : 'No entry matches that search. Try a shorter phrase, or use the contact form.'}
                </p>
                <div className="flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setHelpQuery('');
                      setHelpCategory('all');
                    }}
                    className="hl-btn-quiet"
                  >
                    {isFa ? 'پاک کردن جستجو' : 'Clear search'}
                  </button>
                  <button type="button" onClick={() => navigate('/about')} className="hl-btn-quiet">
                    {isFa ? 'تماس با ما' : 'Contact'}
                  </button>
                </div>
              </div>
            ) : (
              <ul>
                {filtered.map((art) => {
                  const stats = helpStats[art.id];
                  const sent = feedbackSent[art.id];
                  const total = (stats?.yes ?? 0) + (stats?.no ?? 0);
                  return (
                    <li
                      key={art.id}
                      className="border-t border-[var(--color-rule)] py-5 grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-x-6 gap-y-3 items-start"
                    >
                      <div className="min-w-0">
                        <p className="hl-meta">{isFa ? art.categoryFa : art.categoryEn}</p>
                        <h3 className="hl-title mt-1">{isFa ? art.titleFa : art.titleEn}</h3>
                        <p className="hl-body mt-1.5 max-w-[38rem]">{isFa ? art.bodyFa : art.bodyEn}</p>
                      </div>
                      <div className="sm:text-end sm:min-w-[9rem]">
                        {sent ? (
                          <p className="text-xs" style={{ color: 'var(--color-positive)' }}>
                            <Check className="w-3.5 h-3.5 inline align-[-2px] me-1" aria-hidden="true" />
                            {isFa ? 'ممنون، ثبت شد' : 'Recorded'}
                          </p>
                        ) : (
                          <>
                            <p className="hl-meta mb-1">{isFa ? 'به دردت خورد؟' : 'Was this useful?'}</p>
                            <div className="inline-flex gap-1.5">
                              <button
                                type="button"
                                onClick={() => void sendHelpFeedback(art.id, true)}
                                className="hl-btn-quiet min-h-9 px-2.5"
                              >
                                <ThumbsUp className="w-3.5 h-3.5" aria-hidden="true" />
                                <span className="hl-num text-xs">{formatNumber(stats?.yes ?? 0, locale)}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => void sendHelpFeedback(art.id, false)}
                                className="hl-btn-quiet min-h-9 px-2.5"
                              >
                                <ThumbsDown className="w-3.5 h-3.5" aria-hidden="true" />
                                <span className="hl-num text-xs">{formatNumber(stats?.no ?? 0, locale)}</span>
                              </button>
                            </div>
                          </>
                        )}
                        {total > 0 && (
                          <p className="hl-meta mt-2 sm:text-end">
                            {formatNumber(total, locale)} {isFa ? 'نظر' : 'votes'}
                          </p>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      </div>
    );
  }

  /* -------------------------------------------------------------------- about */
  if (path === '/about') {
    return (
      <div className="hl-page py-10 sm:py-14">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
          <div className="lg:col-span-7 space-y-5">
            <div dir="ltr" className="inline-flex items-center gap-3">
              <VornLogoIcon size="lg" />
              <span className="font-vorn-wordmark text-4xl leading-none">VornRoom</span>
            </div>
            <h1 className="hl-display">
              {isFa ? 'هر چی اینجا می‌خونی، همون چیزیه که تو اتاق اتفاق می‌افته' : 'What the page says is what the room does'}
            </h1>
            <div className="space-y-4 hl-body">
              <p>
                {isFa
                  ? 'VornRoom برای آموزشگاه‌هاییه که می‌خوان کلاس، وبینار و جلسه‌ی تیمی رو تو یه ابزار داشته باشن: ورود ساده، تخته سفید مشترک و گزارشی که واقعاً بشه بهش تکیه کرد.'
                  : 'VornRoom is built for institutes that want classes, webinars and team meetings in one tool: simple entry, a shared whiteboard, and a report you can rely on.'}
              </p>
              <p>
                {isFa
                  ? 'هر آموزشگاه فضای خودش رو داره. نقش‌ها و دسترسی‌ها همون‌جا تعریف می‌شن و اطلاعات یه سازمان هیچ‌وقت به سازمان دیگه نشت نمی‌کنه.'
                  : 'Each institute gets its own workspace. Roles and permissions live inside it, and one organization never sees another.'}
              </p>
              <p>
                {isFa
                  ? 'ضبط پنهونی نداریم. هوش مصنوعی فقط وقتی روشن می‌شه که میزبان صریحاً اجازه بده، و خروجی‌ش همیشه برچسب «ساخته‌شده با هوش مصنوعی» داره.'
                  : 'There is no silent recording. AI turns on only when the host says so explicitly, and its output always carries a machine-generated label.'}
              </p>
            </div>
            <p className="hl-meta pt-2">{isFa ? 'تیم VornRoom' : 'The VornRoom product team'}</p>
          </div>

          <aside className="lg:col-span-5 space-y-6">
            <figure className="space-y-2">
              <div className="hl-plate aspect-[4/3]">
                <picture>
                  <source
                    type="image/webp"
                    srcSet="/assets/images/about_team_studio-640.webp 640w, /assets/images/about_team_studio-960.webp 960w, /assets/images/about_team_studio-1376.webp 1376w"
                    sizes="(min-width: 1024px) 420px, 92vw"
                  />
                  <img
                    src="/assets/images/about_team_studio-1376.jpg"
                    alt={isFa ? 'میز کار تیم VornRoom' : 'The VornRoom studio desk'}
                    width={1376}
                    height={768}
                    loading="lazy"
                    decoding="async"
                  />
                </picture>
              </div>
              <figcaption className="hl-meta">{isFa ? 'استودیو VornRoom' : 'The VornRoom studio'}</figcaption>
            </figure>

            <dl className="border-t border-[var(--color-rule-strong)]">
              {[
                {
                  fa: 'ضبط جلسه',
                  en: 'Session recording',
                  vFa: 'فقط با دکمه‌ی میزبان',
                  vEn: 'Host button only',
                },
                {
                  fa: 'هوش مصنوعی',
                  en: 'AI transcription',
                  vFa: 'فقط با اجازه، و هر وقت خواستی پاکش کن',
                  vEn: 'Consent first, deletable',
                },
                {
                  fa: 'حضور و غیاب',
                  en: 'Attendance',
                  vFa: 'با ساعت سرور؛ بدون ردیابی چهره',
                  vEn: 'Server clock, no face tracking',
                },
                {
                  fa: 'داده‌ی سازمان',
                  en: 'Tenant data',
                  vFa: 'برای هر آموزشگاه، جدا و مستقل',
                  vEn: 'Isolated per workspace',
                },
              ].map((row) => (
                <div key={row.en} className="flex items-baseline justify-between gap-4 py-2.5 border-b border-[var(--color-rule)]">
                  <dt className="text-[0.8125rem] text-[var(--color-muted)]">{isFa ? row.fa : row.en}</dt>
                  <dd className="text-[0.8125rem] font-semibold text-end">{isFa ? row.vFa : row.vEn}</dd>
                </div>
              ))}
            </dl>
          </aside>
        </div>

        <div className="mt-12 sm:mt-16 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12">
          <div className="lg:col-span-5 space-y-3">
            <h2 className="hl-headline">{isFa ? 'باهامون حرف بزن' : 'Talk to us'}</h2>
            <p className="hl-body max-w-[30rem]">
              {isFa
                ? 'درباره‌ی ظرفیت، رفتن از یه ابزار دیگه به VornRoom یا حساب آموزشگاهت بنویس. نهایتاً تا روز کاری بعد جواب می‌دیم.'
                : 'Write about capacity, migrating from another tool, or institute billing; we reply on the next working day.'}
            </p>
            <p className="hl-meta">
              {isFa ? 'فرم تماس · جواب تا روز کاری بعد' : 'Contact form · next working day'}
            </p>
          </div>

          <form onSubmit={submitContact} className="lg:col-span-7 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="hl-meta">{isFa ? 'اسمت' : 'Name'}</span>
                <input
                  required
                  value={contactState.name}
                  onChange={(e) => setContactState({ ...contactState, name: e.target.value })}
                  className="hl-field mt-1.5"
                />
              </label>
              <label className="block">
                <span className="hl-meta">{isFa ? 'ایمیل' : 'Email'}</span>
                <input
                  required
                  type="email"
                  dir="ltr"
                  value={contactState.email}
                  onChange={(e) => setContactState({ ...contactState, email: e.target.value })}
                  className="hl-field mt-1.5"
                />
              </label>
            </div>
            <label className="block">
              <span className="hl-meta">{isFa ? 'آموزشگاه (اگه داری)' : 'Institute (optional)'}</span>
              <input
                value={contactState.organization}
                onChange={(e) => setContactState({ ...contactState, organization: e.target.value })}
                className="hl-field mt-1.5"
              />
            </label>
            <label className="block">
              <span className="hl-meta">{isFa ? 'پیامت' : 'Message'}</span>
              <textarea
                required
                rows={5}
                value={contactState.message}
                onChange={(e) => setContactState({ ...contactState, message: e.target.value })}
                className="hl-field mt-1.5 resize-y"
              />
            </label>
            <div className="flex flex-wrap items-center gap-4 pt-1">
              <button type="submit" disabled={contactStatus === 'sending'} className="hl-btn">
                <FileText className="w-4 h-4" aria-hidden="true" />
                <span>
                  {contactStatus === 'sending' ? (isFa ? 'دارم می‌فرستم…' : 'Sending…') : isFa ? 'بفرست' : 'Send message'}
                </span>
              </button>
              {contactStatus === 'sent' && (
                <span className="text-sm inline-flex items-center gap-1.5" style={{ color: 'var(--color-positive)' }}>
                  <Check className="w-4 h-4" aria-hidden="true" />
                  {isFa ? 'پیامت رسید. ممنون! به‌زودی جواب می‌دیم.' : 'Message received.'}
                </span>
              )}
              {contactStatus === 'error' && (
                <span className="text-sm" style={{ color: 'var(--color-negative)' }}>
                  {isFa ? 'نرفت؛ یه نگاه به فیلدها بنداز و دوباره بفرست.' : 'Not sent — check the fields.'}
                </span>
              )}
            </div>
          </form>
        </div>
      </div>
    );
  }

  /* ---------------------------------------------------------------------- home */
  return (
    <div className="pb-4">
      <div className="hl-page pt-6 sm:pt-8">
        <motion.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
          className="flex items-baseline justify-between gap-4"
        >
          <p className="hl-meta">{isFa ? 'کلاس زنده · وبینار · جلسه' : 'Live class · webinar · meeting'}</p>
        </motion.div>
        <hr className="hl-rule-strong mt-3" />
      </div>

      <section className="hl-page pt-8 sm:pt-12 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-14 items-end">
        <motion.div
          initial="hidden"
          animate="visible"
          variants={staggerParent}
          className="lg:col-span-8"
        >
          <motion.h1 variants={fadeUp} className="hl-display">
            {isFa ? 'کلاس و وبینار زنده، بدون دردسر' : 'Live classes and webinars, without the hassle'}
          </motion.h1>
          <motion.p variants={fadeUp} className="hl-lead mt-5">
            {isFa
              ? 'اتاق رو بساز، لینکش رو بفرست، روی تخته سفید درس بده و آخر جلسه گزارش حضور بگیر. همه‌چی تو یه صفحه‌ست.'
              : 'Open a room, send the link, teach on the shared board, and leave with an attendance report — all in one page.'}
          </motion.p>
          <motion.div variants={fadeUp} className="flex flex-wrap items-center gap-3 mt-7">
            <button type="button" onClick={startAction} className="hl-btn">
              <span>{firebaseUser && !isGuest ? t.startSession : t.startFree}</span>
              <DirArrow className="w-4 h-4" aria-hidden="true" />
            </button>
            <button type="button" onClick={() => navigate('/webinars')} className="hl-btn-quiet">
              <Ticket className="w-4 h-4 text-[var(--color-accent)]" aria-hidden="true" />
              <span>{isFa ? 'ببین چه جلسه‌هایی داریم' : 'See open sessions'}</span>
            </button>
          </motion.div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, x: isFa ? -18 : 18 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.6, delay: 0.25, ease: [0.22, 1, 0.36, 1] }}
          className="lg:col-span-4"
        >
          <h2 className="hl-meta mb-2">{isFa ? 'یه اتاق، این‌قدر جا داره' : 'Room, in numbers'}</h2>
          <dl className="border-t border-[var(--color-rule-strong)]">
            {[
              { fa: 'ظرفیت هر اتاق', en: 'Per room', v: `${formatNumber(100, locale)} ${isFa ? 'نفر' : 'people'}` },
              { fa: 'صفحه‌های تخته سفید', en: 'Whiteboard pages', v: formatNumber(10, locale) },
              { fa: 'قالب جلسه', en: 'Session templates', v: formatNumber(4, locale) },
              { fa: 'اجازه‌های سازمان', en: 'Org permissions', v: formatNumber(25, locale) },
            ].map((row, i) => (
              <motion.div
                key={row.en}
                custom={i}
                initial="hidden"
                animate="visible"
                variants={cardReveal}
                className="flex items-baseline justify-between gap-4 py-2.5 border-b border-[var(--color-rule)]"
              >
                <dt className="text-[0.8125rem] text-[var(--color-muted)]">{isFa ? row.fa : row.en}</dt>
                <dd className="hl-num text-[0.8125rem] font-semibold whitespace-nowrap">{row.v}</dd>
              </motion.div>
            ))}
          </dl>
        </motion.div>
      </section>

      <motion.figure
        initial={{ opacity: 0, scale: 0.98 }}
        whileInView={{ opacity: 1, scale: 1 }}
        viewport={{ once: true, amount: 0.2 }}
        transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
        className="hl-page mt-10 sm:mt-14 space-y-2"
      >
        <div className="hl-plate aspect-[16/9] sm:aspect-[21/9]">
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
            />
          </picture>
        </div>
        <figcaption className="hl-meta">
          {isFa ? 'اتاق زنده · تخته سفید · فهرست افراد' : 'Live room · whiteboard · people list'}
        </figcaption>
      </motion.figure>

      <section className="hl-page mt-12 sm:mt-16">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12">
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.5 }}
            transition={{ duration: 0.5 }}
            className="lg:col-span-4"
          >
            <h2 className="hl-headline">{isFa ? 'تو اتاق چی داریم؟' : 'What is inside the room'}</h2>
            <p className="hl-body mt-3 max-w-[22rem]">
              {isFa
                ? 'چهار تا کار اصلی، هر کدوم دقیق و بی‌ادا. لیست بلندبالای امکانات نداریم؛ فقط چیزایی که تو کلاس لازمت می‌شه.'
                : 'Four things with concrete behaviour, rather than a long feature list.'}
            </p>
          </motion.div>

          <div className="lg:col-span-8">
            <ul>
              {[
                {
                  no: '01',
                  icon: PenTool,
                  fa: 'تخته سفید چندصفحه‌ای',
                  en: 'Multi-page whiteboard',
                  dFa: 'قلم، شکل، فلش، لیزر و متن فارسی. هر کس جدا اجازه‌ی نوشتن داره و آخرش می‌تونی PNG بگیری.',
                  dEn: 'Pen, shapes, arrows, laser and RTL text; drawing rights per person, PNG export.',
                  path: '/classes',
                  ctaFa: 'ببین کلاس چطوره',
                  ctaEn: 'Class stages',
                },
                {
                  no: '02',
                  icon: Mic,
                  fa: 'صدا، حتی با اینترنت ضعیف',
                  en: 'Audio on a weak connection',
                  dFa: 'قبل از ورود میکروفونت رو چک کن. اگه نت کند بود، با یه کلیک فقط صدا بفرست.',
                  dEn: 'A mic check before joining, and one switch to audio-only.',
                  path: '/classes',
                  ctaFa: 'دستگاهم رو تست کن',
                  ctaEn: 'Device check',
                },
                {
                  no: '03',
                  icon: ShieldCheck,
                  fa: 'حضور و غیابِ دقیق، با ساعت سرور',
                  en: 'Attendance on the server clock',
                  dFa: 'ورود و خروج هر نفر با ساعت سرور ثبت می‌شه. اگه کسی وسط کلاس قطع و وصل شد هم می‌فهمیم. خروجی‌ش CSV و XLSX هست.',
                  dEn: 'Server-stamped joins and leaves, counted reconnects, CSV and XLSX export.',
                  path: '/classes',
                  ctaFa: 'گزارش حضور',
                  ctaEn: 'Attendance',
                },
                {
                  no: '04',
                  icon: Ticket,
                  fa: 'وبینار و بلیط',
                  en: 'Webinars and ticketing',
                  dFa: 'بلیط رایگان یا پولی، ظرفیت جدا برای هر نوع بلیط، کد تخفیف و یه کد ورود مخصوص هر نفر.',
                  dEn: 'Free or paid tiers, seats per tier, promo codes, and one pass per attendee.',
                  path: '/webinars',
                  ctaFa: 'بریم سراغ بلیط‌ها',
                  ctaEn: 'Ticket desk',
                },
              ].map((item, i) => {
                const Icon = item.icon;
                return (
                  <motion.li
                    key={item.en}
                    custom={i}
                    initial="hidden"
                    whileInView="visible"
                    viewport={{ once: true, amount: 0.3 }}
                    variants={cardReveal}
                    className="grid grid-cols-[2.25rem_1fr] sm:grid-cols-[2.75rem_1fr_auto] gap-x-4 gap-y-2 items-baseline border-t border-[var(--color-rule)] py-4"
                  >
                    <span className="hl-num text-[0.6875rem] text-[var(--color-accent)] pt-1">{item.no}</span>
                    <div className="min-w-0">
                      <h3 className="text-base font-bold flex items-center gap-2">
                        <Icon className="w-4 h-4 text-[var(--color-accent)] shrink-0" aria-hidden="true" />
                        <span className="min-w-0">{isFa ? item.fa : item.en}</span>
                      </h3>
                      <p className="hl-body mt-1 max-w-[34rem]">{isFa ? item.dFa : item.dEn}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigate(item.path)}
                      className="col-start-2 sm:col-start-3 justify-self-start sm:justify-self-end text-[0.75rem] font-semibold text-[var(--color-accent)] whitespace-nowrap cursor-pointer hover:underline underline-offset-4"
                    >
                      {isFa ? item.ctaFa : item.ctaEn}
                    </button>
                  </motion.li>
                );
              })}
            </ul>
          </div>
        </div>
      </section>

      <section className="hl-page mt-12 sm:mt-16">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-10 gap-y-8 border-t border-[var(--color-rule-strong)] pt-8">
          {[
            {
              key: 'classes',
              fa: 'برای مدرس‌ها',
              en: 'For instructors',
              tFa: 'کلاس زنده، با کنترل کامل دست خودت',
              tEn: 'A live class with moderation built in',
              dFa: 'اتاق انتظار، بی‌صدا کردن همه، دست بالا بردن و اتاق‌های گروهی؛ همه از یه کشو دم دستت.',
              dEn: 'Waiting lobby, mute-all, raised hands and breakouts from one drawer.',
              path: '/classes',
              ctaFa: 'کلاس آنلاین',
              ctaEn: 'Online classes',
            },
            {
              key: 'webinars',
              fa: 'برای آموزشگاه‌ها',
              en: 'For institutes',
              tFa: 'وبینار با ثبت‌نام باز',
              tEn: 'A webinar that takes public registrations',
              dFa: 'بلیط، کد تخفیف، لیست ثبت‌نام و یه خروجی تمیز برای حسابداری.',
              dEn: 'Ticket tiers, promo codes, a registration list and its export for accounts.',
              path: '/webinars',
              ctaFa: 'وبینار و بلیط',
              ctaEn: 'Webinars and tickets',
            },
          ].map((col, i) => (
            <motion.div
              key={col.key}
              custom={i}
              initial="hidden"
              whileInView="visible"
              viewport={{ once: true, amount: 0.4 }}
              variants={cardReveal}
              className="space-y-2"
            >
              <p className="hl-meta">{isFa ? col.fa : col.en}</p>
              <h2 className="hl-title">{isFa ? col.tFa : col.tEn}</h2>
              <p className="hl-body">{isFa ? col.dFa : col.dEn}</p>
              <button
                type="button"
                onClick={() => navigate(col.path)}
                className="text-[0.8125rem] font-semibold text-[var(--color-accent)] whitespace-nowrap cursor-pointer hover:underline underline-offset-4"
              >
                {isFa ? col.ctaFa : col.ctaEn}
              </button>
            </motion.div>
          ))}
        </div>
      </section>

      <section className="hl-page mt-12 sm:mt-16">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.4 }}
          transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
          className="border-t border-[var(--color-rule-strong)] pt-8 flex flex-col md:flex-row md:items-end md:justify-between gap-6"
        >
          <div className="max-w-[34rem]">
            <h2 className="hl-headline">
              {isFa ? 'اولین اتاقت رو باز کن' : 'Open the first room'}
            </h2>
            <p className="hl-body mt-2">
              {isFa
                ? 'با حسابت وارد شو، یه اتاق بساز و لینکش رو بفرست. برای شروع، پلن رایگان کاملاً کافیه.'
                : 'Sign in, create a room and send the link. The free plan is enough to start.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button type="button" onClick={startAction} className="hl-btn">
              <Video className="w-4 h-4" aria-hidden="true" />
              <span>{firebaseUser && !isGuest ? t.dashboard : t.startFree}</span>
            </button>
            <button type="button" onClick={() => navigate('/help')} className="hl-btn-quiet">
              <span>{t.navHelp}</span>
            </button>
          </div>
        </motion.div>
      </section>
    </div>
  );
};
