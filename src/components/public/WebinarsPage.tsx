import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Tag,
  Ticket,
  Users,
  Video,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { formatDateTime, formatNumber, formatToman } from '../../shared/i18n.ts';
import type { PublicWebinarItem, WebinarRegistrationRecord } from '../../shared/types.ts';
import { VornLogoIcon } from '../VornLogoIcon.tsx';
import { Button } from '../ui/Button.tsx';
import { FormField, Input } from '../ui/FormControls.tsx';
import { AlertBanner, Modal } from '../ui/Overlay.tsx';
import { Card, EmptyState, Skeleton } from '../ui/Surface.tsx';

export const WebinarsPage: React.FC<{ onOpenAuth: () => void }> = ({ onOpenAuth }) => {
  const { locale, route, navigate, firebaseUser, isGuest, platformConfig } = useApp();
  const isFa = locale === 'fa';
  const DirArrow = isFa ? ArrowLeft : ArrowRight;

  const [webinars, setWebinars] = useState<PublicWebinarItem[]>([]);
  const [webinarsLoading, setWebinarsLoading] = useState(true);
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
    if (route.includes('?event=')) navigate('/webinars');
  };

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
    void loadWebinars();
  }, [loadWebinars]);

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
          setLookupError(d.error || (isFa ? 'بلیطی با این کد پیدا نکردم.' : 'No ticket found for that code.'));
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
        setLookupError(isFa ? 'امکان استعلام بلیط نبود. دوباره تلاش کن.' : 'Unable to look up ticket.');
      } finally {
        setLookingUp(false);
      }
    },
    [isFa],
  );

  useEffect(() => {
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route]);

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
        setPromoMsg(d.error || (isFa ? 'این کد تخفیف معتبر نیست.' : 'Invalid coupon code.'));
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
            ? `کد ${d.couponCode} اعمال شد (${formatToman(d.discountToman, locale)} تخفیف).`
            : `Coupon ${d.couponCode} applied.`,
        );
      }
    } catch {
      setPromoMsg(isFa ? 'کد تخفیف چک نشد.' : 'Coupon check failed.');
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
        setCheckoutError(isFa ? 'پرداخت ناموفق بود. پولی کسر نشده؛ دوباره تلاش کن.' : 'Gateway payment failed.');
        return;
      }
      setIssuedPass((prev) => (prev ? { ...prev, registration: d.registration, joinUrl: d.joinUrl } : null));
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

  const activeTier = checkoutWebinar?.tickets.find((tk) => tk.id === selectedTicketId) || null;
  const baseSubtotal = activeTier ? activeTier.priceToman * regQty : 0;
  const effectiveDiscount =
    promoSummary && promoSummary.subtotalToman === baseSubtotal ? promoSummary.discountToman : 0;
  const effectiveTotal = Math.max(0, baseSubtotal - effectiveDiscount);

  return (
    <div className="vr-container py-10 sm:py-14 space-y-10">
      <header className="max-w-3xl space-y-4">
        <div className="text-xs font-semibold text-[var(--vr-accent)]">{isFa ? 'بلیط‌فروشی آنلاین' : 'Online ticketing'}</div>
        <h1 className="vr-hero-title">
          {isFa ? 'جلسه‌ی دلخواهت رو پیدا کن، بلیطت رو بگیر' : 'Pick a live session, claim your pass'}
        </h1>
        <p className="text-sm sm:text-base text-[var(--vr-muted)] leading-relaxed max-w-2xl">
          {isFa
            ? 'بلیط رایگان یا پولی، با کد تخفیف. آخرش هم یه کد ورود مخصوص خودت می‌گیری که هر وقت خواستی باهاش برمی‌گردی تو اتاق.'
            : 'Free or paid tiers, promo codes, and a personal pass code you can use anytime to enter the live room.'}
        </p>
        <div>
          <Button variant="primary" size="md" onClick={startAction} rightIcon={<DirArrow className="w-4 h-4" />}>
            {isFa ? 'وبینار خودت رو بساز و بلیط بفروش' : 'Host & sell tickets'}
          </Button>
        </div>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <aside className="lg:col-span-4 lg:sticky lg:top-20 space-y-4">
          <Card padding="md">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void lookupTicket(ticketLookupCode);
              }}
              className="space-y-3"
            >
              <h2 className="text-base font-bold text-[var(--vr-ink)]">{isFa ? 'استعلام بلیط' : 'Find your pass'}</h2>
              <p className="text-xs text-[var(--vr-muted)]">
                {isFa ? 'کد بلیطت رو وارد کن تا مستقیم وارد اتاق شی.' : 'Enter the ticket code from your confirmation.'}
              </p>
              <FormField label={isFa ? 'کد بلیط' : 'Ticket code'}>
                <Input
                  required
                  dir="ltr"
                  value={ticketLookupCode}
                  onChange={(e) => setTicketLookupCode(e.target.value.toUpperCase())}
                  placeholder="VR-XXXXXXXX"
                  className="font-mono-tabular uppercase tracking-wider"
                />
              </FormField>
              <Button type="submit" variant="primary" size="md" loading={lookingUp} className="w-full">
                {isFa ? 'نمایش بلیط' : 'Show my pass'}
              </Button>
              {lookupError && <AlertBanner tone="danger">{lookupError}</AlertBanner>}
            </form>
          </Card>

          <Card padding="md" variant="subtle" className="space-y-2">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-[var(--vr-muted)]">
              {isFa ? 'نکات ثبت‌نام' : 'Desk notes'}
            </h2>
            <ul className="space-y-1.5 text-xs text-[var(--vr-ink-soft)] leading-relaxed">
              <li>{isFa ? '• قیمت شفاف بدون هزینه پنهان' : '• Clear pricing with no hidden fees'}</li>
              <li>{isFa ? '• ظرفیت هر بلیط جداگانه کنترل می‌شود' : '• Seat availability tracked per tier'}</li>
              <li>{isFa ? '• صدور فوری کد ورود پس از پرداخت' : '• Pass code issued right after settlement'}</li>
            </ul>
          </Card>
        </aside>

        <section className="lg:col-span-8 space-y-4">
          <div className="flex items-center justify-between border-b border-[var(--vr-border)] pb-3">
            <h2 className="text-base sm:text-lg font-bold text-[var(--vr-ink)]">
              {isFa ? 'جلسه‌های باز' : 'Open sessions'}
            </h2>
            <span className="text-xs text-[var(--vr-muted)] tabular-nums">
              {webinarsLoading ? (isFa ? 'در حال بارگذاری...' : 'Loading...') : `${formatNumber(webinars.length, locale)} ${isFa ? 'جلسه' : 'listed'}`}
            </span>
          </div>

          {webinarsLoading ? (
            <div className="space-y-3">
              {[0, 1, 2].map((i) => (
                <Card key={i} padding="md" className="space-y-2.5">
                  <Skeleton className="h-4 w-1/4" />
                  <Skeleton className="h-5 w-2/3" />
                  <Skeleton className="h-4 w-1/2" />
                </Card>
              ))}
            </div>
          ) : webinarsError ? (
            <Card padding="lg" className="space-y-3">
              <p className="text-sm text-[var(--vr-muted)]">
                {isFa ? 'لیست جلسه‌ها بارگذاری نشد.' : 'Could not load public sessions.'}
              </p>
              <Button variant="secondary" size="sm" onClick={() => void loadWebinars()}>
                {isFa ? 'تلاش دوباره' : 'Try again'}
              </Button>
            </Card>
          ) : webinars.length === 0 ? (
            <EmptyState
              icon={<Ticket className="w-5 h-5" />}
              title={isFa ? 'فعلاً جلسه‌ی عمومی‌ای نداریم' : 'No public sessions right now'}
              description={
                isFa
                  ? 'مدرس‌ها از داشبورد می‌توانند ثبت‌نام عمومی و فروش بلیط هر جلسه را فعال کنند.'
                  : 'Organizers can enable public registration and ticket tiers from their dashboard.'
              }
              action={
                <Button variant="primary" size="sm" onClick={startAction}>
                  {isFa ? 'ساخت اولین وبینار' : 'Create a webinar'}
                </Button>
              }
            />
          ) : (
            <div className="space-y-3">
              {webinars.map((w) => {
                const prices = w.tickets.map((tk) => tk.priceToman);
                const minPrice = prices.length > 0 ? Math.min(...prices) : 0;
                return (
                  <Card
                    key={w.id}
                    padding="md"
                    className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-4 items-start"
                  >
                    <div className="min-w-0 space-y-2">
                      <div className="flex items-center gap-2">
                        {w.orgLogoUrl ? (
                          <img
                            src={w.orgLogoUrl}
                            alt={w.orgName}
                            className="w-5 h-5 rounded-sm object-cover border border-[var(--vr-border)] shrink-0"
                          />
                        ) : (
                          <VornLogoIcon size="xs" />
                        )}
                        <span className="text-xs font-medium text-[var(--vr-muted)] truncate">{w.orgName}</span>
                      </div>
                      <h3 className="text-base font-bold text-[var(--vr-ink)]">{w.title}</h3>
                      {w.description && (
                        <p className="text-xs sm:text-sm text-[var(--vr-muted)] line-clamp-2 max-w-xl">{w.description}</p>
                      )}
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--vr-muted)]">
                        <span className="inline-flex items-center gap-1.5">
                          <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                          <span className="tabular-nums">{formatDateTime(w.scheduledFor || w.startedAt, locale)}</span>
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <Users className="w-3.5 h-3.5" aria-hidden="true" />
                          <span className="tabular-nums">
                            {formatNumber(w.registeredCount, locale)} {isFa ? 'ثبت‌نام' : 'registered'}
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
                      <div className="text-base font-bold tabular-nums text-[var(--vr-primary)] dark:text-[var(--vr-peach)]">
                        {formatToman(minPrice, locale)}
                      </div>
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={w.tickets.length === 0}
                        onClick={() => openCheckoutForWebinar(w)}
                        className="w-full sm:w-auto"
                      >
                        {w.tickets.length === 0
                          ? isFa
                            ? 'ظرفیت تکمیل'
                            : 'No tickets'
                          : isFa
                            ? 'ثبت‌نام و بلیط'
                            : 'Get ticket'}
                      </Button>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Checkout / Pass Modal */}
      <Modal
        open={Boolean(checkoutWebinar || issuedPass)}
        onClose={closeCheckout}
        title={checkoutWebinar?.title || issuedPass?.webinarTitle}
        description={checkoutWebinar?.orgName || issuedPass?.orgName}
        size="md"
        closeLabel={isFa ? 'بستن' : 'Close'}
      >
        <div className="space-y-5">
          {/* Stepper */}
          <ol className="flex flex-wrap items-center gap-x-4 gap-y-2 pb-3 border-b border-[var(--vr-border)] text-xs">
            {(['details', 'gateway', 'ticket'] as const).map((step, i) => {
              const label =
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
                    className={`w-5 h-5 rounded-full inline-flex items-center justify-center text-[11px] font-bold tabular-nums border ${
                      active
                        ? 'bg-[var(--vr-primary)] text-white border-transparent'
                        : 'border-[var(--vr-border-strong)] text-[var(--vr-muted)]'
                    }`}
                  >
                    {i + 1}
                  </span>
                  <span className={active ? 'font-semibold text-[var(--vr-ink)]' : 'text-[var(--vr-muted)]'}>
                    {label}
                  </span>
                </li>
              );
            })}
          </ol>

          {checkoutError && <AlertBanner tone="danger">{checkoutError}</AlertBanner>}

          {checkoutStep === 'details' && checkoutWebinar && (
            <form onSubmit={submitWebinarRegistration} className="space-y-4">
              <fieldset className="space-y-2">
                <legend className="text-xs font-semibold text-[var(--vr-ink-soft)] mb-1">
                  {isFa ? 'نوع بلیط' : 'Ticket tier'}
                </legend>
                {checkoutWebinar.tickets.map((tk) => {
                  const selected = tk.id === selectedTicketId;
                  const soldOut = tk.remainingSeats !== null && tk.remainingSeats !== undefined && tk.remainingSeats <= 0;
                  return (
                    <button
                      key={tk.id}
                      type="button"
                      disabled={soldOut}
                      onClick={() => {
                        setSelectedTicketId(tk.id);
                        setPromoSummary(null);
                      }}
                      className={`w-full px-3.5 py-2.5 rounded-[var(--vr-radius-md)] border text-start flex items-center justify-between gap-3 cursor-pointer disabled:opacity-45 transition-colors ${
                        selected
                          ? 'border-[var(--vr-primary)] bg-[var(--vr-primary-soft)]'
                          : 'border-[var(--vr-border)] bg-[var(--vr-surface)] hover:bg-[var(--vr-surface-subtle)]'
                      }`}
                    >
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold text-[var(--vr-ink)] truncate">
                          {isFa ? tk.titleFa : tk.titleEn}
                        </span>
                        {(tk.descriptionFa || tk.descriptionEn) && (
                          <span className="block text-[11px] text-[var(--vr-muted)] truncate">
                            {isFa ? tk.descriptionFa : tk.descriptionEn}
                          </span>
                        )}
                      </span>
                      <span className="shrink-0 text-end">
                        <span className="block text-sm font-bold tabular-nums text-[var(--vr-ink)]">
                          {formatToman(tk.priceToman, locale)}
                        </span>
                        {tk.remainingSeats !== null && tk.remainingSeats !== undefined && (
                          <span className="block text-[11px] text-[var(--vr-muted)] tabular-nums">
                            {soldOut ? (isFa ? 'تکمیل' : 'Sold out') : `${formatNumber(tk.remainingSeats, locale)} ${isFa ? 'باقی‌مانده' : 'left'}`}
                          </span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </fieldset>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <FormField label={isFa ? 'نام و نام خانوادگی' : 'Full name'} required>
                  <Input required value={regName} onChange={(e) => setRegName(e.target.value)} />
                </FormField>
                <FormField label={isFa ? 'شماره موبایل' : 'Mobile'} required>
                  <Input
                    required
                    dir="ltr"
                    value={regPhone}
                    onChange={(e) => setRegPhone(e.target.value)}
                    placeholder="09..."
                    className="font-mono-tabular"
                  />
                </FormField>
                <FormField label={isFa ? 'ایمیل (اختیاری)' : 'Email (optional)'}>
                  <Input type="email" dir="ltr" value={regEmail} onChange={(e) => setRegEmail(e.target.value)} />
                </FormField>
                <div className="grid grid-cols-[minmax(0,1fr)_4.5rem] gap-2">
                  <FormField label={isFa ? 'سازمان / آموزشگاه' : 'Institute'}>
                    <Input value={regOrgName} onChange={(e) => setRegOrgName(e.target.value)} />
                  </FormField>
                  <FormField label={isFa ? 'تعداد' : 'Qty'}>
                    <Input
                      type="number"
                      min={1}
                      max={10}
                      value={regQty}
                      onChange={(e) => {
                        setRegQty(Math.min(10, Math.max(1, Number(e.target.value) || 1)));
                        setPromoSummary(null);
                      }}
                      className="text-center font-mono-tabular"
                    />
                  </FormField>
                </div>
              </div>

              {baseSubtotal > 0 && (
                <div className="space-y-1.5">
                  <div className="flex flex-col sm:flex-row gap-2">
                    <Input
                      value={promoInput}
                      onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
                      placeholder={isFa ? 'کد تخفیف' : 'Promo code'}
                      dir="ltr"
                      className="font-mono-tabular uppercase flex-1 min-w-0"
                    />
                    <Button variant="secondary" size="md" onClick={() => void applyPromoCode()} leftIcon={<Tag className="w-3.5 h-3.5" />} className="shrink-0">
                      {isFa ? 'اعمال' : 'Apply'}
                    </Button>
                  </div>
                  {promoMsg && <p className="text-xs text-[var(--vr-accent)]">{promoMsg}</p>}
                </div>
              )}

              <dl className="border-t border-[var(--vr-border)] pt-3 space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <dt className="text-[var(--vr-muted)]">{isFa ? 'جمع کل' : 'Subtotal'}</dt>
                  <dd className="tabular-nums">{formatToman(baseSubtotal, locale)}</dd>
                </div>
                {effectiveDiscount > 0 && (
                  <div className="flex justify-between text-[var(--vr-success)]">
                    <dt>{isFa ? 'تخفیف' : 'Discount'}</dt>
                    <dd className="tabular-nums">− {formatToman(effectiveDiscount, locale)}</dd>
                  </div>
                )}
                <div className="flex justify-between pt-2 border-t border-[var(--vr-border)] font-bold text-sm text-[var(--vr-ink)]">
                  <dt>{isFa ? 'قابل پرداخت' : 'Total'}</dt>
                  <dd className="tabular-nums">{formatToman(effectiveTotal, locale)}</dd>
                </div>
              </dl>

              <Button
                type="submit"
                variant="primary"
                size="lg"
                loading={checkoutSubmitting}
                disabled={effectiveTotal > 0 && platformConfig?.paymentMode === 'unconfigured'}
                className="w-full"
              >
                {effectiveTotal === 0
                  ? isFa
                    ? 'ثبت‌نام رایگان و دریافت کد'
                    : 'Complete free registration'
                  : isFa
                    ? 'ادامه و پرداخت'
                    : 'Continue to payment'}
              </Button>
              {effectiveTotal > 0 && platformConfig?.paymentMode === 'unconfigured' && (
                <p className="text-xs text-[var(--vr-muted)]">
                  {isFa ? 'درگاه پرداخت پولی هنوز پیکربندی نشده است.' : 'Paid checkout is not configured yet.'}
                </p>
              )}
            </form>
          )}

          {checkoutStep === 'gateway' && gatewayInfo && (
            <div className="space-y-4">
              <Card padding="md" variant="subtle" className="space-y-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-[var(--vr-ink)]">
                  <CreditCard className="w-4 h-4 text-[var(--vr-accent)]" />
                  <span>{isFa ? 'درگاه آزمایشی (توسعه)' : 'Sandbox Gateway (Dev)'}</span>
                </div>
                <div className="text-xs font-mono-tabular text-[var(--vr-muted)] break-all">{gatewayInfo.paymentRef}</div>
                <div className="text-lg font-bold tabular-nums text-[var(--vr-ink)]">
                  {formatToman(gatewayInfo.amountToman, locale)}
                </div>
              </Card>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <Button variant="primary" size="md" loading={checkoutSubmitting} onClick={() => void verifyWebinarGateway('verified')}>
                  {isFa ? 'تأیید موفق' : 'Settle Success'}
                </Button>
                <Button variant="destructive" size="md" loading={checkoutSubmitting} onClick={() => void verifyWebinarGateway('failed')}>
                  {isFa ? 'تأیید ناموفق' : 'Settle Failure'}
                </Button>
              </div>
            </div>
          )}

          {checkoutStep === 'ticket' && issuedPass && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-sm font-bold text-[var(--vr-success)]">
                <CheckCircle2 className="w-5 h-5" />
                <span>{isFa ? 'بلیط شما صادر شد' : 'Your pass is ready'}</span>
              </div>

              <Card padding="md" variant="subtle" className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold text-[var(--vr-muted)]">{isFa ? 'کد ورود' : 'Pass code'}</div>
                  <div dir="ltr" className="text-xl font-bold font-mono-tabular tracking-widest break-all text-[var(--vr-ink)]">
                    {issuedPass.registration.ticketCode}
                  </div>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    navigator.clipboard.writeText(issuedPass.registration.ticketCode).catch(() => {});
                    setCopiedCode(true);
                    window.setTimeout(() => setCopiedCode(false), 2000);
                  }}
                  leftIcon={copiedCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                >
                  {copiedCode ? (isFa ? 'کپی شد' : 'Copied') : isFa ? 'کپی' : 'Copy'}
                </Button>
              </Card>

              <dl className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <dt className="text-[var(--vr-muted)]">{isFa ? 'نام' : 'Name'}</dt>
                  <dd className="font-semibold text-[var(--vr-ink)] truncate">{issuedPass.registration.fullName}</dd>
                </div>
                <div>
                  <dt className="text-[var(--vr-muted)]">{isFa ? 'تعداد' : 'Quantity'}</dt>
                  <dd className="font-semibold tabular-nums text-[var(--vr-ink)]">
                    {formatNumber(issuedPass.registration.quantity, locale)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--vr-muted)]">{isFa ? 'مبلغ' : 'Paid'}</dt>
                  <dd className="font-semibold tabular-nums text-[var(--vr-ink)]">
                    {issuedPass.registration.paymentStatus === 'free'
                      ? isFa
                        ? 'رایگان'
                        : 'Free'
                      : formatToman(issuedPass.registration.totalPaidToman, locale)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--vr-muted)]">{isFa ? 'وضعیت' : 'Status'}</dt>
                  <dd className="font-semibold text-[var(--vr-ink)]">
                    {issuedPass.registration.paymentStatus === 'paid' ? (isFa ? 'پرداخت‌شده' : 'Paid') : isFa ? 'ثبت‌شده' : 'Registered'}
                  </dd>
                </div>
              </dl>

              {issuedPass.joinUrl && (
                <Button variant="primary" size="lg" className="w-full" onClick={() => navigate(issuedPass.joinUrl!)} leftIcon={<Video className="w-4 h-4" />}>
                  {isFa ? 'ورود به اتاق زنده' : 'Enter the live room'}
                </Button>
              )}

              <AlertBanner tone="info">
                {isFa ? 'این کد را نگه دار؛ برای ورود مجدد به اتاق لازم می‌شود.' : 'Save this code for re-entry or pass lookup.'}
              </AlertBanner>
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
};
