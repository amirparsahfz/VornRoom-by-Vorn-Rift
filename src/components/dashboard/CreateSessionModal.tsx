import React, { useState } from 'react';
import { Calendar } from 'lucide-react';
import { ROOM_TOOL_REGISTRY, type SessionTemplate } from '../../shared/capabilities.ts';
import { COPY, type Locale } from '../../shared/i18n.ts';
import type { JoinPolicy } from '../../shared/types.ts';
import { authFetch } from '../../lib/authClient.ts';
import { Button, Checkbox, FormField, Input, Modal, Select } from '../ui/index.ts';

export interface CreateSessionModalProps {
  open: boolean;
  onClose: () => void;
  orgId: string;
  locale: Locale;
  onCreated: (sessionId: string) => void;
  onError: (msg: string) => void;
}

export const CreateSessionModal: React.FC<CreateSessionModalProps> = ({
  open,
  onClose,
  orgId,
  locale,
  onCreated,
  onError,
}) => {
  const isFa = locale === 'fa';
  const t = COPY[locale];

  const [title, setTitle] = useState('');
  const [desc, setDesc] = useState('');
  const [template, setTemplate] = useState<SessionTemplate>('class');
  const [policy, setPolicy] = useState<JoinPolicy>('open_link');
  const [password, setPassword] = useState('');
  const [maxParticipants, setMaxParticipants] = useState(250);
  const [scheduledFor, setScheduledFor] = useState('');
  const [publicReg, setPublicReg] = useState(false);
  const [initTicketTitle, setInitTicketTitle] = useState('');
  const [initTicketPriceToman, setInitTicketPriceToman] = useState(0);
  const [initTicketCapacity, setInitTicketCapacity] = useState('');
  const [guestEnabled, setGuestEnabled] = useState(true);
  const [watermark, setWatermark] = useState(false);
  const [privateChat, setPrivateChat] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSubmitting(true);
    try {
      const enabledTools: Record<string, boolean> = {};
      ROOM_TOOL_REGISTRY.forEach((tool) => {
        enabledTools[tool.id] = tool.defaultEnabledInModes.includes(template);
      });
      const resp = await authFetch(`/api/orgs/${orgId}/sessions`, {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          description: desc.trim(),
          template,
          joinPolicy: policy,
          password,
          maxParticipants,
          scheduledFor: scheduledFor || null,
          publicRegistrationEnabled: publicReg,
          initialTicketTitleFa: initTicketTitle.trim() || undefined,
          initialTicketPriceToman: initTicketPriceToman,
          initialTicketCapacity: initTicketCapacity ? Number(initTicketCapacity) : null,
          guestEnabled,
          watermarkEnabled: watermark,
          privateChatEnabled: privateChat,
          enabledTools,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Failed to create session');

      setTitle('');
      setDesc('');
      setPassword('');
      setScheduledFor('');
      setPublicReg(false);
      setInitTicketTitle('');
      setInitTicketPriceToman(0);
      setInitTicketCapacity('');
      onCreated(data.session.id);
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : 'Unable to create session');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t.startSession}
      description={isFa ? 'نوع اتاق، سیاست ورود و تنظیمات ثبت‌نام را مشخص کنید.' : 'Configure room mode, join policy, and registration.'}
      size="md"
      closeLabel={isFa ? 'بستن' : 'Close'}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {[
            { id: 'class', fa: 'کلاس', en: 'Online Class' },
            { id: 'webinar', fa: 'وبینار', en: 'Webinar' },
            { id: 'meeting', fa: 'جلسه', en: 'Meeting' },
            { id: 'hybrid', fa: 'ترکیبی', en: 'Hybrid' },
          ].map((tpl) => {
            const active = template === tpl.id;
            return (
              <button
                key={tpl.id}
                type="button"
                onClick={() => {
                  const nextTpl = tpl.id as SessionTemplate;
                  setTemplate(nextTpl);
                  if (nextTpl === 'webinar') setPublicReg(true);
                }}
                className={`min-h-[44px] sm:min-h-0 sm:h-9 px-3 rounded-[var(--vr-radius-md)] text-xs font-semibold border cursor-pointer transition-colors ${
                  active
                    ? 'bg-[var(--vr-primary)] text-[var(--vr-primary-ink)] border-transparent'
                    : 'bg-[var(--vr-surface-subtle)] text-[var(--vr-ink)] border-[var(--vr-border)] hover:border-[var(--vr-border-strong)]'
                }`}
              >
                {isFa ? tpl.fa : tpl.en}
              </button>
            );
          })}
        </div>

        <FormField label={isFa ? 'عنوان جلسه' : 'Session title'} required>
          <Input
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={isFa ? 'مثلاً: کارگاه طراحی محصول' : 'e.g. Product Design Workshop'}
          />
        </FormField>

        <FormField label={isFa ? 'توضیح کوتاه (اختیاری)' : 'Short description (optional)'}>
          <Input
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
            placeholder={isFa ? 'موضوع یا سرفصل جلسه' : 'Session topic or agenda'}
          />
        </FormField>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <FormField label={isFa ? 'روش ورود' : 'Join Policy'}>
            <Select value={policy} onChange={(e) => setPolicy(e.target.value as JoinPolicy)}>
              <option value="open_link">{isFa ? 'با لینک آزاد' : 'Open link'}</option>
              <option value="invite_only">{isFa ? 'فقط با دعوت' : 'Invite-only'}</option>
              <option value="password">{isFa ? 'با رمز ورود' : 'Password protected'}</option>
              <option value="authenticated">{isFa ? 'فقط کاربران عضو' : 'Authenticated only'}</option>
              <option value="host_approval">{isFa ? 'با تایید میزبان' : 'Host approval lobby'}</option>
            </Select>
          </FormField>

          <FormField label={isFa ? 'حداکثر ظرفیت' : 'Max Participants'}>
            <Input
              type="number"
              min={2}
              max={1000}
              value={maxParticipants}
              onChange={(e) => setMaxParticipants(Math.min(1000, Math.max(2, Number(e.target.value) || 2)))}
              className="tabular-nums"
            />
          </FormField>
        </div>

        {policy === 'password' && (
          <FormField label={isFa ? 'رمز اتاق (حداقل ۴ کاراکتر)' : 'Room passcode (min 4 chars)'} required>
            <Input
              required
              type="password"
              minLength={4}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••"
            />
          </FormField>
        )}

        <FormField
          label={
            <span className="inline-flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-[var(--vr-accent)]" />
              <span>{isFa ? 'زمان برگزاری (اختیاری)' : 'Scheduled Date/Time (optional)'}</span>
            </span>
          }
        >
          <Input
            type="datetime-local"
            value={scheduledFor}
            onChange={(e) => setScheduledFor(e.target.value)}
            className="tabular-nums"
          />
        </FormField>

        <div className="vr-card-subtle p-3.5 space-y-3">
          <Checkbox
            checked={publicReg}
            onChange={(e) => setPublicReg(e.target.checked)}
            label={isFa ? 'ثبت‌نام عمومی و فروش بلیط وبینار' : 'Enable Public Webinar Registration & Ticketing'}
          />
          {publicReg && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
              <Input
                inputSize="sm"
                value={initTicketTitle}
                onChange={(e) => setInitTicketTitle(e.target.value)}
                placeholder={isFa ? 'عنوان بلیط (مثلاً عادی)' : 'Ticket tier title'}
              />
              <Input
                inputSize="sm"
                type="number"
                min={0}
                step={1000}
                value={initTicketPriceToman}
                onChange={(e) => setInitTicketPriceToman(Math.max(0, Number(e.target.value) || 0))}
                placeholder={isFa ? 'قیمت (تومان؛ ۰=رایگان)' : 'Price (Toman, 0=Free)'}
                className="tabular-nums"
              />
              <Input
                inputSize="sm"
                type="number"
                min={1}
                value={initTicketCapacity}
                onChange={(e) => setInitTicketCapacity(e.target.value)}
                placeholder={isFa ? 'ظرفیت بلیط (اختیاری)' : 'Tier cap (opt.)'}
                className="tabular-nums"
              />
            </div>
          )}
        </div>

        <div className="space-y-2 pt-1">
          <Checkbox
            checked={guestEnabled}
            onChange={(e) => setGuestEnabled(e.target.checked)}
            label={isFa ? 'مهمان‌ها بدون ثبت‌نام وارد شوند' : 'Allow guest entry without account'}
          />
          <Checkbox
            checked={watermark}
            onChange={(e) => setWatermark(e.target.checked)}
            label={isFa ? 'نمایش نام شرکت‌کننده روی تصویر' : 'Show participant display watermark'}
          />
          <Checkbox
            checked={privateChat}
            onChange={(e) => setPrivateChat(e.target.checked)}
            label={isFa ? 'امکان چت خصوصی بین اعضا' : 'Enable 1:1 private chat'}
          />
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--vr-border)]">
          <Button variant="secondary" size="sm" onClick={onClose}>
            {isFa ? 'بستن' : 'Cancel'}
          </Button>
          <Button type="submit" variant="primary" size="sm" loading={submitting}>
            {submitting ? (isFa ? 'در حال ساخت…' : 'Creating...') : isFa ? 'ساخت و ورود به اتاق' : 'Create & Open Room'}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
