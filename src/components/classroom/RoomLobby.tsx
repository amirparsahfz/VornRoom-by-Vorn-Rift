import React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Globe,
  Mic,
  MicOff,
  Moon,
  PhoneOff,
  ShieldAlert,
  Sun,
  Users,
  Video,
  VideoOff,
  Volume2,
} from 'lucide-react';
import { COPY, formatNumber } from '../../shared/i18n.ts';
import type { SessionRecord } from '../../shared/types.ts';
import { PerformanceModeSelect } from '../PerformanceModeSelect.tsx';
import { VornLogoIcon } from '../VornLogoIcon.tsx';
import { AlertBanner, Button, Card, Checkbox, FormField, Input, PasswordInput, Select, StatusBadge } from '../ui/index.ts';
import type { RoomInfo } from './types.ts';

interface RoomStateViewProps {
  locale: 'fa' | 'en';
  onBack: () => void;
  backLabel: string;
}

export const RoomLoadingScreen: React.FC<{ locale: 'fa' | 'en' }> = ({ locale }) => {
  const isFa = locale === 'fa';
  const t = COPY[locale];
  return (
    <div className="entry-view min-h-[100dvh] bg-[var(--vr-bg)] text-[var(--vr-ink)] flex items-center justify-center p-4 sm:p-6 pt-safe pb-safe">
      <Card variant="elevated" padding="lg" className="max-w-sm w-full text-center flex flex-col items-center gap-3 vr-animate-fade">
        <VornLogoIcon size="sm" />
        <span dir="ltr" className="font-vorn-wordmark text-3xl">
          {t.brand}
        </span>
        <span className="text-sm text-[var(--vr-muted)]">
          {isFa ? 'در حال آماده‌سازی اتاق…' : 'Loading room details…'}
        </span>
      </Card>
    </div>
  );
};

export const RoomUnavailableScreen: React.FC<
  RoomStateViewProps & { infoError: string; roomStatus?: string }
> = ({ locale, onBack, backLabel, infoError, roomStatus }) => {
  const isFa = locale === 'fa';
  return (
    <div className="entry-view min-h-[100dvh] bg-[var(--vr-bg)] text-[var(--vr-ink)] flex items-center justify-center p-4 sm:p-6 pt-safe pb-safe">
      <Card variant="elevated" padding="lg" className="max-w-md w-full text-center space-y-4 vr-animate-modal">
        <div className="w-12 h-12 rounded-[var(--vr-radius-lg)] bg-[var(--vr-danger-soft)] text-[var(--vr-danger)] inline-flex items-center justify-center mx-auto">
          <ShieldAlert className="w-6 h-6" />
        </div>
        <h1 className="text-xl font-bold">{isFa ? 'این اتاق در دسترس نیست' : 'Session Unavailable'}</h1>
        <p className="text-sm text-[var(--vr-muted)] leading-relaxed">
          {infoError ||
            (roomStatus === 'closed'
              ? isFa
                ? 'این جلسه به پایان رسیده و لینک آن بسته شده است.'
                : 'This session has ended.'
              : isFa
                ? 'دسترسی به این اتاق در حال حاضر غیرفعال است.'
                : 'Room access is currently disabled.')}
        </p>
        <Button variant="primary" onClick={onBack}>
          {backLabel}
        </Button>
      </Card>
    </div>
  );
};

export const RoomKickedScreen: React.FC<RoomStateViewProps & { message: string }> = ({
  message,
  onBack,
  backLabel,
}) => (
  <div className="entry-view min-h-[100dvh] bg-[var(--vr-bg)] text-[var(--vr-ink)] flex items-center justify-center p-4 sm:p-6 pt-safe pb-safe">
    <Card variant="elevated" padding="lg" className="max-w-md w-full text-center space-y-4 vr-animate-modal">
      <div className="w-12 h-12 rounded-[var(--vr-radius-lg)] bg-[var(--vr-primary-soft)] text-[var(--vr-primary)] dark:text-[var(--vr-peach)] inline-flex items-center justify-center mx-auto">
        <PhoneOff className="w-6 h-6" />
      </div>
      <h1 className="text-xl font-bold">{message}</h1>
      <Button variant="primary" onClick={onBack}>
        {backLabel}
      </Button>
    </Card>
  </div>
);

export const RoomWaitingLobby: React.FC<{
  locale: 'fa' | 'en';
  session: SessionRecord | null;
  onLeave: () => void;
}> = ({ locale, session, onLeave }) => {
  const isFa = locale === 'fa';
  const t = COPY[locale];
  return (
    <div className="entry-view min-h-[100dvh] bg-[var(--vr-bg)] text-[var(--vr-ink)] flex items-center justify-center p-4 sm:p-6 pt-safe pb-safe">
      <Card variant="elevated" padding="lg" className="max-w-md w-full text-center space-y-4 vr-animate-modal">
        <span dir="ltr" className="font-vorn-wordmark text-3xl block">
          {t.brand}
        </span>
        <div className="w-12 h-12 rounded-[var(--vr-radius-lg)] bg-[var(--vr-primary-soft)] text-[var(--vr-primary)] dark:text-[var(--vr-peach)] flex items-center justify-center mx-auto">
          <Users className="w-6 h-6" />
        </div>
        <h1 className="text-xl font-bold">{session?.title}</h1>
        <p className="text-sm text-[var(--vr-muted)] leading-relaxed">
          {isFa
            ? 'در صف انتظار هستید. به‌محض تأیید میزبان، اتاق به‌صورت خودکار باز می‌شود.'
            : 'You are in the waiting lobby. Once admitted, the room opens automatically.'}
        </p>
        <Button variant="secondary" onClick={onLeave}>
          {t.leaveRoom}
        </Button>
      </Card>
    </div>
  );
};

interface PreJoinLobbyProps {
  locale: 'fa' | 'en';
  theme: string;
  onToggleLocale: () => void;
  onToggleTheme: () => void;
  onNavigateHome: () => void;
  onOpenAuth: () => void;
  onOpenWebinars: (sessionId: string) => void;
  roomInfo: RoomInfo;
  sessionId: string;
  needsAuthFirst: boolean;
  displayName: string;
  setDisplayName: (v: string) => void;
  passcode: string;
  setPasscode: (v: string) => void;
  ticketCodeInput: string;
  setTicketCodeInput: (v: string) => void;
  audioOnly: boolean;
  setAudioOnly: (v: boolean) => void;
  micEnabled: boolean;
  camEnabled: boolean;
  onTogglePreviewMic: () => void;
  onTogglePreviewCam: () => void;
  previewVideoRef: React.MutableRefObject<HTMLVideoElement | null>;
  localStreamRef: React.MutableRefObject<MediaStream | null>;
  deviceWarning: string;
  micLevel: number;
  audioInputs: MediaDeviceInfo[];
  videoInputs: MediaDeviceInfo[];
  audioOutputs: MediaDeviceInfo[];
  selectedMicId: string;
  setSelectedMicId: (v: string) => void;
  selectedCamId: string;
  setSelectedCamId: (v: string) => void;
  selectedSpeakerId: string;
  setSelectedSpeakerId: (v: string) => void;
  joinError: string;
  joining: boolean;
  onJoinSubmit: (e: React.FormEvent) => void;
}

export const PreJoinLobby: React.FC<PreJoinLobbyProps> = ({
  locale,
  theme,
  onToggleLocale,
  onToggleTheme,
  onNavigateHome,
  onOpenAuth,
  onOpenWebinars,
  roomInfo,
  sessionId,
  needsAuthFirst,
  displayName,
  setDisplayName,
  passcode,
  setPasscode,
  ticketCodeInput,
  setTicketCodeInput,
  audioOnly,
  setAudioOnly,
  micEnabled,
  camEnabled,
  onTogglePreviewMic,
  onTogglePreviewCam,
  previewVideoRef,
  localStreamRef,
  deviceWarning,
  micLevel,
  audioInputs,
  videoInputs,
  audioOutputs,
  selectedMicId,
  setSelectedMicId,
  selectedCamId,
  setSelectedCamId,
  selectedSpeakerId,
  setSelectedSpeakerId,
  joinError,
  joining,
  onJoinSubmit,
}) => {
  const isFa = locale === 'fa';
  const t = COPY[locale];

  return (
    <div className="entry-view min-h-[100dvh] bg-[var(--vr-bg)] text-[var(--vr-ink)] flex flex-col overflow-x-clip">
      <header className="px-3 sm:px-6 min-h-14 py-1.5 pt-safe flex items-center justify-between gap-2 border-b border-[var(--vr-border)] bg-[var(--vr-surface)] shrink-0">
        <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onNavigateHome}
            dir="ltr"
            className="inline-flex items-center gap-2 min-h-[44px] sm:min-h-0 cursor-pointer shrink-0"
          >
            <VornLogoIcon size="xs" />
            <span className="font-vorn-wordmark text-[22px] sm:text-[24px] leading-none">{t.brand}</span>
          </button>
          <span className="text-[var(--vr-border-strong)]">·</span>
          {roomInfo.orgLogoUrl && (
            <img
              src={roomInfo.orgLogoUrl}
              alt={roomInfo.orgName}
              className="h-7 w-7 rounded-[var(--vr-radius-sm)] object-cover border border-[var(--vr-border)] shrink-0"
            />
          )}
          <span className="font-semibold text-xs sm:text-sm truncate">{roomInfo.orgName}</span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <Button variant="secondary" size="sm" leftIcon={<Globe className="w-3.5 h-3.5" />} onClick={onToggleLocale}>
            {locale === 'fa' ? 'EN' : 'فا'}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            iconOnly
            aria-label={isFa ? 'تغییر تم' : 'Toggle theme'}
            onClick={onToggleTheme}
          >
            {theme === 'dark' ? <Sun className="w-4 h-4 sm:w-3.5 sm:h-3.5" /> : <Moon className="w-4 h-4 sm:w-3.5 sm:h-3.5" />}
          </Button>
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto px-3 sm:px-6 py-4 sm:py-8 lg:py-10 pb-safe grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-8 items-start lg:items-center">
        {/* Left: Video Preview & Device Check */}
        <div className="lg:col-span-7 space-y-4 vr-animate-fade">
          <div className="lobby-camera relative aspect-video rounded-2xl sm:rounded-[var(--vr-radius-xl)] overflow-hidden bg-[#101225] border border-[var(--vr-border-strong)] shadow-[var(--vr-shadow-md)] flex items-center justify-center">
            {!audioOnly && camEnabled ? (
              <video
                ref={(el) => {
                  previewVideoRef.current = el;
                  if (el && localStreamRef.current && el.srcObject !== localStreamRef.current) {
                    el.srcObject = localStreamRef.current;
                  }
                }}
                autoPlay
                playsInline
                muted
                className="w-full h-full object-cover scale-x-[-1]"
              />
            ) : (
              <div className="text-center text-[#F5EFE7] space-y-2 p-6">
                {audioOnly ? (
                  <Volume2 className="w-10 h-10 mx-auto text-[var(--vr-peach)]" />
                ) : (
                  <VideoOff className="w-10 h-10 mx-auto text-[var(--vr-peach)]" />
                )}
                <div className="text-sm font-medium">
                  {audioOnly
                    ? isFa
                      ? 'حالت «فقط صدا» فعال است'
                      : 'Audio-Only Mode Active'
                    : isFa
                      ? 'دوربین خاموش است'
                      : 'Camera Preview Off'}
                </div>
              </div>
            )}

            <div className="absolute bottom-3 inset-x-2 flex justify-center flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onTogglePreviewMic}
                className={`min-h-[44px] sm:min-h-0 sm:h-9 px-3.5 sm:px-3 rounded-xl sm:rounded-[var(--vr-radius-md)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                  micEnabled ? 'bg-[#101225]/88 text-white border border-white/15 backdrop-blur-md' : 'bg-[var(--vr-danger)] text-white'
                }`}
              >
                {micEnabled ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
                <span>{micEnabled ? (isFa ? 'میکروفون روشن' : 'Mic On') : isFa ? 'بی‌صدا' : 'Muted'}</span>
              </button>
              <button
                type="button"
                onClick={onTogglePreviewCam}
                className={`min-h-[44px] sm:min-h-0 sm:h-9 px-3.5 sm:px-3 rounded-xl sm:rounded-[var(--vr-radius-md)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                  camEnabled && !audioOnly ? 'bg-[#101225]/88 text-white border border-white/15 backdrop-blur-md' : 'bg-[var(--vr-danger)] text-white'
                }`}
              >
                {camEnabled && !audioOnly ? <Video className="w-3.5 h-3.5" /> : <VideoOff className="w-3.5 h-3.5" />}
                <span>{camEnabled && !audioOnly ? (isFa ? 'دوربین روشن' : 'Cam On') : isFa ? 'دوربین خاموش' : 'Cam Off'}</span>
              </button>
            </div>
          </div>

          {deviceWarning && (
            <AlertBanner tone="warning" className="lobby-warning">
              <span className="inline-flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>{deviceWarning}</span>
              </span>
            </AlertBanner>
          )}

          <Card padding="md" className="space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--vr-ink)]">
                <Mic className="w-4 h-4 text-[var(--vr-accent)]" />
                <span>{isFa ? 'تست میکروفون' : 'Live Microphone Meter'}</span>
              </div>
              <span className="text-xs font-mono-tabular text-[var(--vr-muted)]">
                {formatNumber(micLevel, locale)}%
              </span>
            </div>

            <div className="h-2 rounded-full bg-[var(--vr-surface-subtle)] overflow-hidden">
              <div
                className="h-full bg-[var(--vr-primary)] transition-all duration-100"
                style={{ width: `${micLevel}%` }}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <Select
                aria-label="Microphone"
                selectSize="sm"
                value={selectedMicId}
                onChange={(e) => setSelectedMicId(e.target.value)}
              >
                <option value="">{isFa ? 'میکروفون پیش‌فرض' : 'Default Mic'}</option>
                {audioInputs.map((d, i) => (
                  <option key={d.deviceId || i} value={d.deviceId}>
                    {d.label || `Mic ${i + 1}`}
                  </option>
                ))}
              </Select>

              <Select
                aria-label="Camera"
                selectSize="sm"
                value={selectedCamId}
                onChange={(e) => setSelectedCamId(e.target.value)}
              >
                <option value="">{isFa ? 'دوربین پیش‌فرض' : 'Default Camera'}</option>
                {videoInputs.map((d, i) => (
                  <option key={d.deviceId || i} value={d.deviceId}>
                    {d.label || `Cam ${i + 1}`}
                  </option>
                ))}
              </Select>

              <Select
                aria-label="Speaker"
                selectSize="sm"
                value={selectedSpeakerId}
                onChange={(e) => setSelectedSpeakerId(e.target.value)}
              >
                <option value="">{isFa ? 'بلندگوی پیش‌فرض' : 'Default Speaker'}</option>
                {audioOutputs.map((d, i) => (
                  <option key={d.deviceId || i} value={d.deviceId}>
                    {d.label || `Speaker ${i + 1}`}
                  </option>
                ))}
              </Select>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--vr-border)]">
              <span className="text-[11px] text-[var(--vr-muted)]">
                {isFa ? 'برای سخت‌افزار قدیمی یا اینترنت ضعیف، حالت کم‌مصرف را برگزینید.' : 'On older laptops or weak networks, pick Low power.'}
              </span>
              <PerformanceModeSelect compact />
            </div>
          </Card>
        </div>

        {/* Right: Session Info & Join Card */}
        <Card variant="elevated" padding="lg" className="lg:col-span-5 vr-animate-modal">
          <form onSubmit={onJoinSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 flex-wrap">
                <StatusBadge tone="primary">
                  {isFa ? { class: 'کلاس', webinar: 'وبینار', meeting: 'جلسه', hybrid: 'ترکیبی' }[roomInfo.template] : roomInfo.template}
                </StatusBadge>
                <span className="text-xs text-[var(--vr-muted)] tabular-nums">
                  {isFa ? `ظرفیت ${formatNumber(roomInfo.maxParticipants, 'fa')} نفر` : `${roomInfo.maxParticipants} seats`}
                </span>
              </div>
              <h1 className="text-xl sm:text-2xl font-bold text-[var(--vr-ink)]">{roomInfo.title}</h1>
              {roomInfo.description && (
                <p className="text-xs sm:text-sm text-[var(--vr-muted)] leading-relaxed">{roomInfo.description}</p>
              )}
            </div>

            {needsAuthFirst && !ticketCodeInput ? (
              <div className="space-y-4 pt-2">
                <AlertBanner tone="info">
                  {isFa
                    ? 'برای ورود به این جلسه ابتدا وارد حساب کاربری شوید.'
                    : 'Please sign in to join this session.'}
                </AlertBanner>
                <Button variant="primary" size="lg" className="w-full" onClick={onOpenAuth}>
                  {t.signIn}
                </Button>
              </div>
            ) : (
              <>
                <FormField label={isFa ? 'نام نمایشی در کلاس' : 'Your display name'} required>
                  <Input
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder={isFa ? 'نام و نام خانوادگی' : 'Your name…'}
                  />
                </FormField>

                {roomInfo.joinPolicy === 'password' && !ticketCodeInput && (
                  <FormField label={isFa ? 'رمز اتاق' : 'Room Passcode'} required>
                    <PasswordInput
                      required
                      value={passcode}
                      onChange={(e) => setPasscode(e.target.value)}
                    />
                  </FormField>
                )}

                {(roomInfo.hasTickets || roomInfo.publicRegistrationEnabled || ticketCodeInput) && (
                  <FormField
                    label={
                      <span className="flex items-center justify-between gap-2 w-full">
                        <span>{isFa ? 'کد بلیط وبینار (اختیاری)' : 'Webinar Ticket Code (optional)'}</span>
                        {roomInfo.publicRegistrationEnabled && !ticketCodeInput && (
                          <button
                            type="button"
                            onClick={() => onOpenWebinars(sessionId)}
                            className="text-[var(--vr-accent)] font-semibold hover:underline cursor-pointer py-1 px-1"
                          >
                            {isFa ? 'دریافت بلیط' : 'Get Ticket'}
                          </button>
                        )}
                      </span>
                    }
                  >
                    <Input
                      dir="ltr"
                      inputSize="sm"
                      value={ticketCodeInput}
                      onChange={(e) => setTicketCodeInput(e.target.value.toUpperCase())}
                      placeholder="VR-XXXXXXXX"
                      className="font-mono-tabular"
                    />
                  </FormField>
                )}

                <Checkbox
                  checked={audioOnly}
                  onChange={(e) => setAudioOnly(e.target.checked)}
                  label={isFa ? 'ورود در حالت فقط صدا (کم‌مصرف)' : 'Join in Low-Bandwidth Audio-Only Mode'}
                />

                {joinError && <AlertBanner tone="danger">{joinError}</AlertBanner>}

                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  loading={joining}
                  className="w-full"
                  rightIcon={<ArrowRight className={`w-4 h-4 ${isFa ? 'rotate-180' : ''}`} />}
                >
                  {joining ? (isFa ? 'در حال ورود…' : 'Joining…') : t.joinRoom}
                </Button>
              </>
            )}
          </form>
        </Card>
      </main>
    </div>
  );
};
