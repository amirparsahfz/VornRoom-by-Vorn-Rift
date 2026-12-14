import React, { useState } from 'react';
import {
  Check,
  Clipboard,
  FileText,
  Globe,
  LayoutGrid,
  Lock,
  Maximize2,
  Minimize2,
  Moon,
  MoreVertical,
  PenTool,
  Radio,
  Settings,
  ShieldCheck,
  Sliders,
  Sparkles,
  Sun,
  Users,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { COPY, formatNumber } from '../../shared/i18n.ts';
import type { SessionRecord } from '../../shared/types.ts';
import { VornLogoIcon } from '../VornLogoIcon.tsx';
import { Button, Select, StatusBadge } from '../ui/index.ts';
import { SessionClock } from './SessionClock.tsx';
import type { RoomAsset, RoomInfo, StageTab } from './types.ts';

interface RoomTopBarProps {
  locale: 'fa' | 'en';
  theme: string;
  onToggleLocale: () => void;
  onToggleTheme: () => void;
  session: SessionRecord | null;
  sessionId: string;
  orgMeta: { id: string; name: string; logoUrl: string | null } | null;
  roomInfo: RoomInfo | null;
  isHost: boolean;
  joinedCount: number;
  activeRecording: { id: string; captureMode: string } | null;
  copiedInvite: boolean;
  onCopyInvite: () => void;
  e2eeKey: CryptoKey | null;
  onOpenSecurity: () => void;
  canViewDiagnostics: boolean;
  wsStatus: 'connecting' | 'connected' | 'reconnecting' | 'disconnected';
  showDiagnostics: boolean;
  onToggleDiagnostics: () => void;
  onOpenDeviceSettings: () => void;
  onOpenParticipants: () => void;
  customizeLayoutOpen: boolean;
  onToggleCustomizeLayout: () => void;
  onOpenLayoutModal: () => void;
  stageFullscreen: boolean;
  onToggleStageFullscreen: () => void;
  onSwitchHybridMode: (mode: string) => void;
  onRequestEndSession: () => void;
  stageTab: StageTab;
  onSelectStageTab: (tab: StageTab) => void;
  activeFilePreview: { asset: RoomAsset; url: string } | null;
  activePresentationAsset: RoomAsset | null;
}

export const RoomTopBar: React.FC<RoomTopBarProps> = React.memo(
  ({
    locale,
    theme,
    onToggleLocale,
    onToggleTheme,
    session,
    orgMeta,
    roomInfo,
    isHost,
    joinedCount,
    activeRecording,
    copiedInvite,
    onCopyInvite,
    e2eeKey,
    onOpenSecurity,
    canViewDiagnostics,
    wsStatus,
    showDiagnostics,
    onToggleDiagnostics,
    onOpenDeviceSettings,
    onOpenParticipants,
    customizeLayoutOpen,
    onToggleCustomizeLayout,
    onOpenLayoutModal,
    stageFullscreen,
    onToggleStageFullscreen,
    onSwitchHybridMode,
    onRequestEndSession,
    stageTab,
    onSelectStageTab,
    activeFilePreview,
    activePresentationAsset,
  }) => {
    const isFa = locale === 'fa';
    const t = COPY[locale];
    const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

    const statusLive = wsStatus === 'connected';

    return (
      <>
        <header className="room-heading relative z-30 min-h-[58px] pt-safe shrink-0 px-2.5 sm:px-4 border-b border-[var(--meeting-border)] bg-[var(--meeting-surface)]/95 flex items-center justify-between gap-2 text-[var(--meeting-text)]">
          {/* Identity & Live Metadata */}
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
            <VornLogoIcon size="xs" />
            {orgMeta?.logoUrl && (
              <img
                src={orgMeta.logoUrl}
                alt={orgMeta.name}
                className="h-6 w-6 rounded-[6px] object-cover border border-[var(--meeting-border)] shrink-0 hidden lg:block"
              />
            )}
            <div className="min-w-0">
              <div className="font-semibold text-xs sm:text-sm truncate flex items-center gap-1.5">
                <span className="truncate max-w-[140px] sm:max-w-[210px]">{session?.title || 'VornRoom'}</span>
                {activeRecording && (
                  <StatusBadge tone="danger" icon={<Radio className="w-3 h-3" />}>
                    {isFa ? 'ضبط' : 'REC'}
                  </StatusBadge>
                )}
              </div>
              <div className="text-[11px] text-[var(--meeting-muted)] flex items-center gap-1.5 truncate">
                <span
                  className={`inline-block w-1.5 h-1.5 rounded-full shrink-0 ${
                    statusLive ? 'bg-[var(--meeting-success)]' : 'bg-amber-400 animate-pulse'
                  }`}
                />
                <span className="md:hidden font-medium text-[var(--meeting-success)]">
                  {statusLive ? (isFa ? 'زنده' : 'Live') : isFa ? 'اتصال…' : 'Syncing'}
                </span>
                <span className="hidden md:inline-flex items-center gap-1.5">
                  <SessionClock startedAt={session?.startedAt} locale={locale} />
                  <span>·</span>
                  <span className="font-mono-tabular shrink-0">
                    {formatNumber(joinedCount, locale)}{' '}
                    {joinedCount === 1 ? (isFa ? 'نفر' : 'Participant') : isFa ? 'نفر حاضر' : 'Participants'}
                  </span>
                </span>
                {orgMeta?.name && (
                  <>
                    <span className="hidden xl:inline">·</span>
                    <span className="hidden xl:inline truncate max-w-[140px]">{orgMeta.name}</span>
                  </>
                )}
              </div>
            </div>

            {isHost && (roomInfo?.template === 'hybrid' || session?.template === 'hybrid') && (
              <Select
                aria-label="Switch hybrid mode"
                selectSize="sm"
                value={session?.template || 'hybrid'}
                onChange={(e) => onSwitchHybridMode(e.target.value)}
                className="hidden xl:block w-auto h-7 text-xs"
              >
                <option value="hybrid">{isFa ? 'ترکیبی' : 'Hybrid Mode'}</option>
                <option value="class">{isFa ? 'کلاس' : 'Class'}</option>
                <option value="webinar">{isFa ? 'وبینار' : 'Webinar'}</option>
                <option value="meeting">{isFa ? 'جلسه' : 'Meeting'}</option>
              </Select>
            )}
          </div>

          {/* Center Compact Stage Switcher (Tablet Landscape & Desktop) */}
          <div className="hidden md:flex items-center gap-1 p-0.5 rounded-[11px] bg-[var(--meeting-bg)]/85 border border-[var(--meeting-border)] shrink-0">
            <button
              type="button"
              onClick={() => onSelectStageTab('video')}
              aria-pressed={stageTab === 'video'}
              className={`h-8 px-2.5 rounded-[8px] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                stageTab === 'video'
                  ? 'bg-[var(--vornroom-plum)] text-white shadow-xs'
                  : 'text-[var(--meeting-muted)] hover:text-[var(--meeting-text)]'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>{isFa ? 'ویدیو' : 'Stage'}</span>
            </button>

            {session?.enabledTools?.['whiteboard'] !== false && (
              <button
                type="button"
                onClick={() => onSelectStageTab('whiteboard')}
                aria-pressed={stageTab === 'whiteboard'}
                className={`h-8 px-2.5 rounded-[8px] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                  stageTab === 'whiteboard'
                    ? 'bg-[var(--vornroom-plum)] text-white shadow-xs'
                    : 'text-[var(--meeting-muted)] hover:text-[var(--meeting-text)]'
                }`}
              >
                <PenTool className="w-3.5 h-3.5" />
                <span>{isFa ? 'تخته' : 'Board'}</span>
              </button>
            )}

            {(activeFilePreview || activePresentationAsset) && (
              <button
                type="button"
                onClick={() => onSelectStageTab('file')}
                aria-pressed={stageTab === 'file'}
                className={`h-8 px-2.5 rounded-[8px] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                  stageTab === 'file'
                    ? 'bg-[var(--vornroom-plum)] text-white shadow-xs'
                    : 'text-[var(--meeting-muted)] hover:text-[var(--meeting-text)]'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span className="truncate max-w-[110px]">
                  {activeFilePreview?.asset.filename || activePresentationAsset?.filename}
                </span>
              </button>
            )}
          </div>

          {/* Right Actions: Mobile Quick Counter + Overflow Menu | Tablet/Desktop Controls */}
          <div className="flex items-center gap-1.5 shrink-0">
            {/* Mobile (<768px): Participant Count Chip + Overflow ⋮ */}
            <button
              type="button"
              onClick={onOpenParticipants}
              aria-label={isFa ? 'لیست شرکت‌کنندگان' : 'Open participants'}
              className="md:hidden min-h-[44px] h-10 px-2.5 rounded-[12px] bg-[var(--meeting-surface-elevated)] border border-[var(--meeting-border)] text-[var(--meeting-text)] inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer active:scale-[0.98]"
            >
              <Users className="w-4 h-4 text-[var(--meeting-lavender)]" />
              <span className="font-mono-tabular">{formatNumber(joinedCount, locale)}</span>
            </button>

            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label={isFa ? 'گزینه‌های اتاق' : 'Room menu'}
              className="md:hidden min-h-[44px] min-w-[44px] h-10 w-10 rounded-[12px] bg-[var(--meeting-surface-elevated)] border border-[var(--meeting-border)] text-[var(--meeting-text)] inline-flex items-center justify-center cursor-pointer active:scale-[0.98]"
            >
              <MoreVertical className="w-4 h-4" />
            </button>

            {/* Tablet & Desktop Utilities (md+) */}
            {session?.aiConsentEnabled && (
              <StatusBadge tone="primary" icon={<Sparkles className="w-3 h-3" />} className="hidden lg:inline-flex">
                {isFa ? 'هوش مصنوعی' : 'AI'}
              </StatusBadge>
            )}

            <Button
              variant="secondary"
              size="xs"
              className="hidden md:inline-flex h-8"
              aria-label={isFa ? 'کپی لینک دعوت' : 'Copy invite link'}
              leftIcon={copiedInvite ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Clipboard className="w-3.5 h-3.5" />}
              onClick={onCopyInvite}
            >
              <span className="hidden xl:inline">{isFa ? 'کپی لینک' : 'Invite'}</span>
            </Button>

            <Button
              variant={customizeLayoutOpen ? 'primary' : 'secondary'}
              size="xs"
              className="hidden lg:inline-flex h-8"
              aria-pressed={customizeLayoutOpen}
              aria-label={isFa ? 'چیدمان شخصی' : 'Customize Layout'}
              title={isFa ? 'شخصی‌سازی چیدمان' : 'Customize Workspace Layout'}
              leftIcon={<Sliders className="w-3.5 h-3.5" />}
              onClick={onToggleCustomizeLayout}
            >
              <span className="hidden xl:inline">{isFa ? 'چیدمان' : 'Layout'}</span>
            </Button>

            <Button
              variant={e2eeKey ? 'tertiary' : 'secondary'}
              size="xs"
              iconOnly
              className="hidden md:inline-flex h-8 w-8"
              title={isFa ? 'امنیت و رمزنگاری جلسه' : 'Session Encryption & Security'}
              aria-label={isFa ? 'امنیت و رمزنگاری' : 'Session Security'}
              onClick={onOpenSecurity}
            >
              {e2eeKey ? (
                <Lock className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <ShieldCheck className="w-3.5 h-3.5 text-[var(--vornroom-primary)]" />
              )}
            </Button>

            {canViewDiagnostics ? (
              <Button
                variant={showDiagnostics ? 'primary' : 'secondary'}
                size="xs"
                className="hidden md:inline-flex h-8"
                title={isFa ? 'وضعیت اتصال' : 'Network Diagnostics'}
                leftIcon={
                  statusLive ? (
                    <Wifi className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <WifiOff className="w-3.5 h-3.5 text-amber-400" />
                  )
                }
                onClick={onToggleDiagnostics}
              >
                <span className="hidden lg:inline">
                  {statusLive ? (isFa ? 'متصل' : 'Connected') : isFa ? 'اتصال…' : 'Reconnecting'}
                </span>
              </Button>
            ) : (
              <Button
                variant="secondary"
                size="xs"
                iconOnly
                className="hidden md:inline-flex h-8 w-8"
                aria-label={isFa ? 'تنظیمات صدا و تصویر' : 'Audio & Video Settings'}
                title={isFa ? 'تنظیمات صدا و تصویر' : 'Audio & Video Settings'}
                onClick={onOpenDeviceSettings}
              >
                <Settings className="w-3.5 h-3.5" />
              </Button>
            )}

            <Button
              variant="secondary"
              size="xs"
              iconOnly
              aria-label="Theme"
              className="hidden lg:inline-flex h-8 w-8"
              onClick={onToggleTheme}
            >
              {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            </Button>

            <Button
              variant="secondary"
              size="xs"
              className="hidden lg:inline-flex h-8"
              aria-label={isFa ? 'EN · English' : 'فا · فارسی'}
              onClick={onToggleLocale}
            >
              <Globe className="w-3.5 h-3.5 lg:me-1" />
              <span className="hidden xl:inline">{locale === 'fa' ? 'EN' : 'فا'}</span>
            </Button>

            {isHost && (
              <Button variant="destructive" size="xs" className="hidden md:inline-flex h-8" onClick={onRequestEndSession}>
                <span>{t.endSession}</span>
              </Button>
            )}
          </div>
        </header>

        {/* Mobile Room Utilities Bottom Sheet (clean zero-clutter drawer for secondary top bar actions) */}
        {mobileMenuOpen && (
          <div
            className="md:hidden fixed inset-0 z-[95] bg-black/65 flex items-end vr-animate-fade"
            role="dialog"
            aria-modal="true"
            aria-label={isFa ? 'گزینه‌های اتاق' : 'Room options'}
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setMobileMenuOpen(false);
            }}
          >
            <div className="w-full rounded-t-2xl bg-[var(--meeting-surface)] border-t border-[var(--meeting-border-strong)] p-4 pb-safe space-y-3 vr-animate-sheet text-[var(--meeting-text)]">
              <div className="flex justify-center pb-1">
                <div className="w-10 h-1 rounded-full bg-white/20" />
              </div>

              <div className="flex items-center justify-between gap-3 pb-2 border-b border-[var(--meeting-border)]">
                <div className="min-w-0">
                  <div className="font-semibold text-sm truncate">{session?.title}</div>
                  <div className="text-xs text-[var(--meeting-muted)] flex items-center gap-2 mt-0.5">
                    <SessionClock startedAt={session?.startedAt} locale={locale} />
                    <span>·</span>
                    <span>
                      {formatNumber(joinedCount, locale)}/{formatNumber(session?.maxParticipants ?? 500, locale)}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label={isFa ? 'بستن' : 'Close'}
                  className="h-11 w-11 rounded-[12px] border border-[var(--meeting-border)] inline-flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 gap-1.5 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    onCopyInvite();
                    setMobileMenuOpen(false);
                  }}
                  className="min-h-[44px] px-3.5 rounded-[12px] bg-[var(--meeting-surface-elevated)] border border-[var(--meeting-border)] flex items-center justify-between cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2.5 font-medium">
                    {copiedInvite ? <Check className="w-4 h-4 text-emerald-400" /> : <Clipboard className="w-4 h-4 text-[var(--meeting-lavender)]" />}
                    <span>{copiedInvite ? (isFa ? 'لینک کپی شد' : 'Link Copied') : isFa ? 'کپی لینک دعوت' : 'Copy Invite Link'}</span>
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onToggleStageFullscreen();
                    setMobileMenuOpen(false);
                  }}
                  className="min-h-[44px] px-3.5 rounded-[12px] bg-[var(--meeting-surface-elevated)] border border-[var(--meeting-border)] flex items-center justify-between cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2.5 font-medium">
                    {stageFullscreen ? <Minimize2 className="w-4 h-4 text-[var(--vornroom-primary)]" /> : <Maximize2 className="w-4 h-4 text-[var(--meeting-lavender)]" />}
                    <span>{stageFullscreen ? (isFa ? 'خروج از تمام‌صفحه' : 'Exit Full Stage') : isFa ? 'تمام‌صفحه صحنه' : 'Expand Stage'}</span>
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onOpenLayoutModal();
                    setMobileMenuOpen(false);
                  }}
                  className="min-h-[44px] px-3.5 rounded-[12px] bg-[var(--meeting-surface-elevated)] border border-[var(--meeting-border)] flex items-center justify-between cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2.5 font-medium">
                    <Sliders className="w-4 h-4 text-[var(--vornroom-primary)]" />
                    <span>{isFa ? 'تنظیم چیدمان شخصی' : 'Customize Layout'}</span>
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onOpenDeviceSettings();
                    setMobileMenuOpen(false);
                  }}
                  className="min-h-[44px] px-3.5 rounded-[12px] bg-[var(--meeting-surface-elevated)] border border-[var(--meeting-border)] flex items-center justify-between cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2.5 font-medium">
                    <Settings className="w-4 h-4 text-[var(--meeting-lavender)]" />
                    <span>{isFa ? 'تنظیمات صدا و دوربین' : 'Audio & Video Settings'}</span>
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onOpenSecurity();
                    setMobileMenuOpen(false);
                  }}
                  className="min-h-[44px] px-3.5 rounded-[12px] bg-[var(--meeting-surface-elevated)] border border-[var(--meeting-border)] flex items-center justify-between cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2.5 font-medium">
                    {e2eeKey ? <Lock className="w-4 h-4 text-emerald-400" /> : <ShieldCheck className="w-4 h-4 text-[var(--vornroom-primary)]" />}
                    <span>{isFa ? 'امنیت و رمزنگاری جلسه' : 'Session Encryption & Security'}</span>
                  </span>
                </button>

                {canViewDiagnostics && (
                  <button
                    type="button"
                    onClick={() => {
                      onToggleDiagnostics();
                      setMobileMenuOpen(false);
                    }}
                    className="min-h-[44px] px-3.5 rounded-[12px] bg-[var(--meeting-surface-elevated)] border border-[var(--meeting-border)] flex items-center justify-between cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2.5 font-medium">
                      {statusLive ? <Wifi className="w-4 h-4 text-emerald-400" /> : <WifiOff className="w-4 h-4 text-amber-400" />}
                      <span>{isFa ? 'عیب‌یابی شبکه و WebRTC' : 'Network Diagnostics'}</span>
                    </span>
                  </button>
                )}

                {isHost && (roomInfo?.template === 'hybrid' || session?.template === 'hybrid') && (
                  <div className="p-2.5 rounded-[12px] bg-[var(--meeting-surface-elevated)] border border-[var(--meeting-border)]">
                    <Select
                      aria-label="Switch hybrid mode"
                      selectSize="sm"
                      value={session?.template || 'hybrid'}
                      onChange={(e) => {
                        onSwitchHybridMode(e.target.value);
                        setMobileMenuOpen(false);
                      }}
                    >
                      <option value="hybrid">{isFa ? 'حالت ترکیبی' : 'Hybrid Mode'}</option>
                      <option value="class">{isFa ? 'کلاس' : 'Class'}</option>
                      <option value="webinar">{isFa ? 'وبینار' : 'Webinar'}</option>
                      <option value="meeting">{isFa ? 'جلسه' : 'Meeting'}</option>
                    </Select>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={onToggleTheme}
                    className="min-h-[44px] px-3 rounded-[12px] bg-[var(--meeting-surface-elevated)] border border-[var(--meeting-border)] flex items-center justify-center gap-2 font-medium cursor-pointer"
                  >
                    {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                    <span>{theme === 'dark' ? (isFa ? 'تم روشن' : 'Light') : isFa ? 'تم تیره' : 'Dark'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={onToggleLocale}
                    className="min-h-[44px] px-3 rounded-[12px] bg-[var(--meeting-surface-elevated)] border border-[var(--meeting-border)] flex items-center justify-center gap-2 font-medium cursor-pointer"
                  >
                    <Globe className="w-4 h-4" />
                    <span>{locale === 'fa' ? 'English' : 'فارسی'}</span>
                  </button>
                </div>

                {isHost && (
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onRequestEndSession();
                    }}
                    className="min-h-[44px] px-3.5 mt-1 rounded-[12px] bg-[var(--meeting-danger)] text-white font-semibold flex items-center justify-center cursor-pointer"
                  >
                    {t.endSession}
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </>
    );
  },
);

RoomTopBar.displayName = 'RoomTopBar';
