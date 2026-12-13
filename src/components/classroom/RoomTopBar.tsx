import React from 'react';
import {
  Check,
  Clipboard,
  FileText,
  Globe,
  LayoutGrid,
  Lock,
  Moon,
  PenTool,
  Radio,
  Settings,
  ShieldCheck,
  Sliders,
  Sparkles,
  Sun,
  Wifi,
  WifiOff,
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
  customizeLayoutOpen: boolean;
  onToggleCustomizeLayout: () => void;
  onOpenLayoutModal: () => void;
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
    customizeLayoutOpen,
    onToggleCustomizeLayout,
    onOpenLayoutModal,
    onSwitchHybridMode,
    onRequestEndSession,
    stageTab,
    onSelectStageTab,
    activeFilePreview,
    activePresentationAsset,
  }) => {
    const isFa = locale === 'fa';
    const t = COPY[locale];

    return (
      <header className="relative z-30 h-12 sm:h-13 shrink-0 px-2.5 sm:px-4 border-b border-[var(--meeting-border)] bg-[var(--meeting-surface)]/95 flex items-center justify-between gap-2 text-[var(--meeting-text)]">
        {/* Identity & Live Metadata */}
        <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
          <VornLogoIcon size="xs" />
          {orgMeta?.logoUrl && (
            <img
              src={orgMeta.logoUrl}
              alt={orgMeta.name}
              className="h-6 w-6 rounded-[6px] object-cover border border-[var(--meeting-border)] shrink-0 hidden md:block"
            />
          )}
          <div className="min-w-0">
            <div className="font-semibold text-xs sm:text-sm truncate flex items-center gap-1.5">
              <span className="truncate max-w-[140px] sm:max-w-[220px]">{session?.title}</span>
              {activeRecording && (
                <StatusBadge tone="danger" icon={<Radio className="w-3 h-3" />}>
                  {isFa ? 'ضبط' : 'REC'}
                </StatusBadge>
              )}
            </div>
            <div className="text-[11px] text-[var(--meeting-muted)] flex items-center gap-1.5 truncate">
              <SessionClock startedAt={session?.startedAt} locale={locale} />
              <span>·</span>
              <span className="font-mono-tabular shrink-0">
                {formatNumber(joinedCount, locale)}/{formatNumber(session?.maxParticipants ?? 500, locale)}
              </span>
              {orgMeta?.name && (
                <>
                  <span className="hidden sm:inline">·</span>
                  <span className="hidden sm:inline truncate max-w-[140px]">{orgMeta.name}</span>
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

        {/* Center Compact Stage Switcher (Desktop/Tablet) */}
        <div className="hidden md:flex items-center gap-1 p-0.5 rounded-[10px] bg-[var(--meeting-bg)]/80 border border-[var(--meeting-border)] shrink-0">
          <button
            type="button"
            onClick={() => onSelectStageTab('video')}
            aria-pressed={stageTab === 'video'}
            className={`h-7 px-2.5 rounded-[8px] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
              stageTab === 'video'
                ? 'bg-[var(--vornroom-plum)] text-white'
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
              className={`h-7 px-2.5 rounded-[8px] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                stageTab === 'whiteboard'
                  ? 'bg-[var(--vornroom-plum)] text-white'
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
              className={`h-7 px-2.5 rounded-[8px] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                stageTab === 'file'
                  ? 'bg-[var(--vornroom-plum)] text-white'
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

        {/* Right Actions: Quiet Utilities & Security */}
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          {session?.aiConsentEnabled && (
            <StatusBadge tone="primary" icon={<Sparkles className="w-3 h-3" />} className="hidden lg:inline-flex">
              {isFa ? 'هوش مصنوعی' : 'AI'}
            </StatusBadge>
          )}

          <Button
            variant="secondary"
            size="xs"
            className="hidden sm:inline-flex"
            aria-label={isFa ? 'کپی لینک دعوت' : 'Copy invite link'}
            leftIcon={copiedInvite ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Clipboard className="w-3.5 h-3.5" />}
            onClick={onCopyInvite}
          >
            <span className="hidden xl:inline">{isFa ? 'کپی لینک' : 'Invite'}</span>
          </Button>

          <Button
            variant={customizeLayoutOpen ? 'primary' : 'secondary'}
            size="xs"
            className="hidden md:inline-flex"
            aria-pressed={customizeLayoutOpen}
            aria-label={isFa ? 'چیدمان شخصی' : 'Customize Layout'}
            title={isFa ? 'شخصی‌سازی چیدمان' : 'Customize Workspace Layout'}
            leftIcon={<Sliders className="w-3.5 h-3.5" />}
            onClick={onToggleCustomizeLayout}
          >
            <span className="hidden xl:inline">{isFa ? 'چیدمان' : 'Layout'}</span>
          </Button>

          <Button
            variant="secondary"
            size="xs"
            iconOnly
            className="md:hidden"
            aria-label={isFa ? 'چیدمان شخصی' : 'Customize Layout'}
            onClick={onOpenLayoutModal}
          >
            <Sliders className="w-3.5 h-3.5" />
          </Button>

          <Button
            variant={e2eeKey ? 'tertiary' : 'secondary'}
            size="xs"
            iconOnly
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
              title={isFa ? 'وضعیت اتصال' : 'Network Diagnostics'}
              leftIcon={
                wsStatus === 'connected' ? (
                  <Wifi className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <WifiOff className="w-3.5 h-3.5 text-amber-400" />
                )
              }
              onClick={onToggleDiagnostics}
            >
              <span className="hidden lg:inline">
                {wsStatus === 'connected' ? (isFa ? 'متصل' : 'Connected') : isFa ? 'اتصال…' : 'Reconnecting'}
              </span>
            </Button>
          ) : (
            <Button
              variant="secondary"
              size="xs"
              iconOnly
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
            className="hidden sm:inline-flex"
            onClick={onToggleTheme}
          >
            {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          </Button>

          <Button
            variant="secondary"
            size="xs"
            className="hidden sm:inline-flex"
            aria-label="Language"
            onClick={onToggleLocale}
          >
            <Globe className="w-3.5 h-3.5 sm:me-1" />
            <span className="hidden xl:inline">{locale === 'fa' ? 'EN' : 'فا'}</span>
          </Button>

          {isHost && (
            <Button variant="destructive" size="xs" onClick={onRequestEndSession}>
              <span className="hidden sm:inline">{t.endSession}</span>
              <span className="sm:hidden">{isFa ? 'پایان' : 'End'}</span>
            </Button>
          )}
        </div>
      </header>
    );
  },
);

RoomTopBar.displayName = 'RoomTopBar';
