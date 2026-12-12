import React, { useState } from 'react';
import { Check, FileText } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { VornLogoIcon } from '../VornLogoIcon.tsx';
import { Button } from '../ui/Button.tsx';
import { FormField, Input, Textarea } from '../ui/FormControls.tsx';
import { Card } from '../ui/Surface.tsx';

export const AboutPage: React.FC = () => {
  const { locale } = useApp();
  const isFa = locale === 'fa';
  const [contactState, setContactState] = useState({ name: '', email: '', organization: '', message: '' });
  const [contactStatus, setContactStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');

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

  return (
    <div className="vr-container py-10 sm:py-14 space-y-12">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-7 space-y-5">
          <div dir="ltr" className="inline-flex items-center gap-3">
            <VornLogoIcon size="md" />
            <span className="font-vorn-wordmark text-4xl leading-none">VornRoom</span>
          </div>
          <h1 className="vr-hero-title">
            {isFa ? 'هر چی اینجا می‌خونی، همون چیزیه که تو اتاق اتفاق می‌افته' : 'What the page promises is what the room does'}
          </h1>
          <div className="space-y-3 text-sm sm:text-base text-[var(--vr-muted)] leading-relaxed">
            <p>
              {isFa
                ? 'VornRoom برای آموزشگاه‌هاییه که می‌خوان کلاس، وبینار و جلسه‌ی تیمی رو تو یه ابزار داشته باشن: ورود ساده، تخته سفید مشترک و گزارشی که واقعاً بشه بهش تکیه کرد.'
                : 'VornRoom is built for institutes that want classes, webinars and team meetings in one calm tool: simple entry, shared whiteboard, and reliable attendance reports.'}
            </p>
            <p>
              {isFa
                ? 'هر آموزشگاه فضای خودش رو داره. نقش‌ها و دسترسی‌ها همون‌جا تعریف می‌شن و اطلاعات یه سازمان هیچ‌وقت به سازمان دیگه نشت نمی‌کنه.'
                : 'Each institute runs in its own isolated workspace with custom roles and strict multi-tenant boundaries.'}
            </p>
            <p>
              {isFa
                ? 'ضبط پنهونی نداریم. هوش مصنوعی فقط وقتی روشن می‌شه که میزبان صریحاً اجازه بده، و خروجی‌ش همیشه برچسب «ساخته‌شده با هوش مصنوعی» داره.'
                : 'No silent recording. AI turns on only with explicit host consent and clearly labels machine-generated outputs.'}
            </p>
          </div>
        </div>

        <aside className="lg:col-span-5 space-y-4">
          <figure className="space-y-2">
            <div className="overflow-hidden rounded-[var(--vr-radius-xl)] border border-[var(--vr-border)] bg-[var(--vr-surface-subtle)] aspect-[4/3]">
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
                  className="w-full h-full object-cover block"
                />
              </picture>
            </div>
            <figcaption className="text-xs text-[var(--vr-muted)]">{isFa ? 'استودیو VornRoom' : 'The VornRoom studio'}</figcaption>
          </figure>

          <Card padding="md">
            <dl className="divide-y divide-[var(--vr-border)] text-xs">
              {[
                { fa: 'ضبط جلسه', en: 'Session recording', vFa: 'فقط با دکمه‌ی میزبان', vEn: 'Host button only' },
                { fa: 'هوش مصنوعی', en: 'AI transcription', vFa: 'با اجازه و قابل حذف', vEn: 'Consent-first & deletable' },
                { fa: 'حضور و غیاب', en: 'Attendance', vFa: 'با ساعت سرور', vEn: 'Server clock, no tracking' },
                { fa: 'داده‌ی سازمان', en: 'Tenant data', vFa: 'ایزوله برای هر سازمان', vEn: 'Isolated per workspace' },
              ].map((row) => (
                <div key={row.en} className="flex items-center justify-between gap-4 py-2.5">
                  <dt className="text-[var(--vr-muted)]">{isFa ? row.fa : row.en}</dt>
                  <dd className="font-semibold text-[var(--vr-ink)] text-end">{isFa ? row.vFa : row.vEn}</dd>
                </div>
              ))}
            </dl>
          </Card>
        </aside>
      </div>

      <Card padding="lg" className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <div className="lg:col-span-5 space-y-2">
          <h2 className="vr-section-title">{isFa ? 'باهامون حرف بزن' : 'Contact our team'}</h2>
          <p className="text-sm text-[var(--vr-muted)] leading-relaxed">
            {isFa
              ? 'درباره‌ی ظرفیت، مهاجرت از ابزار دیگر یا پلن آموزشگاه بنویس. نهایتاً تا روز کاری بعد جواب می‌دیم.'
              : 'Ask about capacity, migrating from another tool, or institute billing.'}
          </p>
        </div>

        <form onSubmit={submitContact} className="lg:col-span-7 space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label={isFa ? 'اسمت' : 'Name'} required>
              <Input
                required
                value={contactState.name}
                onChange={(e) => setContactState({ ...contactState, name: e.target.value })}
              />
            </FormField>
            <FormField label={isFa ? 'ایمیل' : 'Email'} required>
              <Input
                required
                type="email"
                dir="ltr"
                value={contactState.email}
                onChange={(e) => setContactState({ ...contactState, email: e.target.value })}
              />
            </FormField>
          </div>
          <FormField label={isFa ? 'آموزشگاه (اختیاری)' : 'Institute (optional)'}>
            <Input
              value={contactState.organization}
              onChange={(e) => setContactState({ ...contactState, organization: e.target.value })}
            />
          </FormField>
          <FormField label={isFa ? 'پیامت' : 'Message'} required>
            <Textarea
              required
              rows={4}
              value={contactState.message}
              onChange={(e) => setContactState({ ...contactState, message: e.target.value })}
            />
          </FormField>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Button
              type="submit"
              variant="primary"
              size="md"
              loading={contactStatus === 'sending'}
              leftIcon={<FileText className="w-4 h-4" />}
            >
              {isFa ? 'ارسال پیام' : 'Send message'}
            </Button>
            {contactStatus === 'sent' && (
              <span className="text-xs font-semibold text-[var(--vr-success)] inline-flex items-center gap-1">
                <Check className="w-4 h-4" aria-hidden="true" />
                {isFa ? 'پیامت رسید. ممنون!' : 'Message received.'}
              </span>
            )}
            {contactStatus === 'error' && (
              <span className="text-xs font-medium text-[var(--vr-danger)]">
                {isFa ? 'ارسال نشد؛ فیلدها را بررسی کن.' : 'Not sent — check the fields.'}
              </span>
            )}
          </div>
        </form>
      </Card>
    </div>
  );
};
