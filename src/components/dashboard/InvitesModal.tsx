import React, { useState } from 'react';
import { Copy } from 'lucide-react';
import type { Locale } from '../../shared/i18n.ts';
import { authFetch } from '../../lib/authClient.ts';
import { Button, EmptyState, Input, Modal, SegmentedControl, StatusBadge } from '../ui/index.ts';

export interface InvitesModalProps {
  sessionId: string | null;
  orgId: string;
  invites: any[];
  locale: Locale;
  onClose: () => void;
  onRefreshInvites: (sessionId: string) => Promise<void>;
  onNotice: (msg: string) => void;
}

export const InvitesModal: React.FC<InvitesModalProps> = ({
  sessionId,
  orgId,
  invites,
  locale,
  onClose,
  onRefreshInvites,
  onNotice,
}) => {
  const isFa = locale === 'fa';
  const [channel, setChannel] = useState<'email' | 'sms'>('email');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [sending, setSending] = useState(false);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sessionId) return;
    setSending(true);
    try {
      const resp = await authFetch(`/api/orgs/${orgId}/sessions/${sessionId}/invites`, {
        method: 'POST',
        body: JSON.stringify({
          channel,
          recipientEmail: channel === 'email' ? email : null,
          recipientPhone: channel === 'sms' ? phone : null,
        }),
      });
      if (resp.ok) {
        setEmail('');
        setPhone('');
        await onRefreshInvites(sessionId);
      }
    } finally {
      setSending(false);
    }
  };

  const copyInviteLink = async (token: string) => {
    if (!sessionId) return;
    const url = `${window.location.origin}/room/${sessionId}?invite=${token}`;
    try {
      await navigator.clipboard.writeText(url);
      onNotice(isFa ? 'لینک دعوت اختصاصی کپی شد.' : 'Invite link copied.');
    } catch {
      onNotice(url);
    }
  };

  return (
    <Modal
      open={Boolean(sessionId)}
      onClose={onClose}
      title={isFa ? 'دعوت‌نامه‌های این جلسه' : 'Session Invitations'}
      description={isFa ? 'لینک ورود اختصاصی از طریق ایمیل یا پیامک بسازید.' : 'Issue dedicated join tokens via email or SMS.'}
      size="sm"
      closeLabel={isFa ? 'بستن' : 'Close'}
    >
      <div className="space-y-4">
        <form onSubmit={handleSend} className="space-y-3">
          <SegmentedControl
            fullWidth
            value={channel}
            onChange={(v) => setChannel(v)}
            options={[
              { value: 'email', label: isFa ? 'ایمیل' : 'Email' },
              { value: 'sms', label: isFa ? 'پیامک' : 'SMS' },
            ]}
          />
          <Input
            required
            dir="ltr"
            value={channel === 'email' ? email : phone}
            onChange={(e) => (channel === 'email' ? setEmail(e.target.value) : setPhone(e.target.value))}
            placeholder={channel === 'email' ? 'student@example.com' : '09123456789'}
          />
          <Button type="submit" variant="primary" size="md" loading={sending} className="w-full">
            {isFa ? 'ساخت لینک دعوت' : 'Issue Invite Token'}
          </Button>
        </form>

        <div className="max-h-60 overflow-y-auto fv-palette-scroll space-y-2">
          {invites.length === 0 ? (
            <EmptyState
              title={isFa ? 'دعوت‌نامه‌ای ثبت نشده' : 'No invitations yet'}
              className="py-6"
            />
          ) : (
            invites.map((inv) => (
              <div
                key={inv.id}
                className="vr-card-subtle p-2.5 flex items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-[var(--vr-ink)] truncate">
                    {inv.recipientEmail || inv.recipientPhone || inv.channel}
                  </div>
                  <div className="flex items-center gap-1.5 mt-0.5">
                    <span className="text-[11px] text-[var(--vr-muted)]">{inv.deliveryStatus}</span>
                    {inv.revoked && <StatusBadge tone="danger">{isFa ? 'لغوشده' : 'Revoked'}</StatusBadge>}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <Button
                    variant="secondary"
                    size="sm"
                    leftIcon={<Copy className="w-3.5 h-3.5" />}
                    onClick={() => void copyInviteLink(inv.token)}
                  >
                    {isFa ? 'کپی' : 'Copy'}
                  </Button>
                  {!inv.revoked && sessionId && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-[var(--vr-danger)]"
                      onClick={async () => {
                        await authFetch(`/api/orgs/${orgId}/sessions/${sessionId}/invites/${inv.id}/revoke`, {
                          method: 'POST',
                        });
                        await onRefreshInvites(sessionId);
                      }}
                    >
                      {isFa ? 'لغو' : 'Revoke'}
                    </Button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </Modal>
  );
};
