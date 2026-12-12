import React, { useEffect, useRef, useState } from 'react';
import {
  BarChart2,
  FileText,
  Hand,
  HelpCircle,
  LayoutGrid,
  LogOut,
  MessageSquare,
  Mic,
  MicOff,
  Monitor,
  MonitorUp,
  MoreHorizontal,
  PenTool,
  Radio,
  Settings,
  Sliders,
  SlidersHorizontal,
  Smile,
  Sparkles,
  Users,
  Video,
  VideoOff,
} from 'lucide-react';
import { COPY } from '../../shared/i18n.ts';
import type { CustomizablePanelId } from '../../lib/roomLayout.ts';
import type { SessionRecord } from '../../shared/types.ts';
import type { SidePanel, StageTab } from './types.ts';

type DockMenuId = 'comms' | 'workspace' | 'more' | null;

interface RoomControlBarProps {
  locale: 'fa' | 'en';
  session: SessionRecord | null;
  isHostOrMod: boolean;
  micEnabled: boolean;
  camEnabled: boolean;
  audioOnly: boolean;
  screenSharing: boolean;
  handRaised: boolean;
  activeRecording: boolean;
  recordingBusy: boolean;
  sidePanel: SidePanel;
  stageTab: StageTab;
  joinedCount: number;
  hasActivePresentation: boolean;
  panelOrder: CustomizablePanelId[];
  onToggleMic: () => void;
  onToggleCam: () => void;
  onToggleScreenShare: () => void;
  onToggleAudioOnly: () => void;
  onToggleHand: () => void;
  onSendReaction: (emoji: string) => void;
  onToggleRecording: () => void;
  onSelectSidePanel: (panel: SidePanel) => void;
  onSelectStageTab: (tab: StageTab) => void;
  onOpenLayoutSettings: () => void;
  onOpenDeviceSettings: () => void;
  onLeaveRoom: () => void;
}

export const RoomControlBar: React.FC<RoomControlBarProps> = React.memo(
  ({
    locale,
    session,
    isHostOrMod,
    micEnabled,
    camEnabled,
    audioOnly,
    screenSharing,
    handRaised,
    activeRecording,
    recordingBusy,
    sidePanel,
    stageTab,
    joinedCount,
    hasActivePresentation,
    panelOrder,
    onToggleMic,
    onToggleCam,
    onToggleScreenShare,
    onToggleAudioOnly,
    onToggleHand,
    onSendReaction,
    onToggleRecording,
    onSelectSidePanel,
    onSelectStageTab,
    onOpenLayoutSettings,
    onOpenDeviceSettings,
    onLeaveRoom,
  }) => {
    const isFa = locale === 'fa';
    const t = COPY[locale];
    const [openMenu, setOpenMenu] = useState<DockMenuId>(null);
    const barRef = useRef<HTMLElement | null>(null);

    useEffect(() => {
      if (!openMenu) return;
      const handleOutside = (e: PointerEvent) => {
        if (barRef.current && !barRef.current.contains(e.target as Node)) {
          setOpenMenu(null);
        }
      };
      const handleEsc = (e: KeyboardEvent) => {
        if (e.key === 'Escape') setOpenMenu(null);
      };
      document.addEventListener('pointerdown', handleOutside);
      document.addEventListener('keydown', handleEsc);
      return () => {
        document.removeEventListener('pointerdown', handleOutside);
        document.removeEventListener('keydown', handleEsc);
      };
    }, [openMenu]);

    const tools = session?.enabledTools ?? {};
    const canChat = tools['chat'] !== false;
    const canQa = tools['qa'] !== false;
    const canPolls = tools['polls'] !== false;
    const canFiles = tools['files'] !== false;
    const canBreakouts = tools['breakouts'] !== false;
    const canAi = tools['ai'] !== false;
    const canWhiteboard = tools['whiteboard'] !== false;
    const canScreen = tools['screenShare'] !== false;
    const canReactions = tools['reactions'] !== false;

    const commsActive = sidePanel === 'chat' || sidePanel === 'qa' || sidePanel === 'polls';
    const workspaceActive =
      sidePanel === 'files' ||
      sidePanel === 'breakouts' ||
      sidePanel === 'ai' ||
      stageTab === 'whiteboard' ||
      stageTab === 'file';

    const commItems = [
      { id: 'chat' as const, icon: MessageSquare, label: isFa ? 'گفتگو' : 'Chat', show: canChat },
      { id: 'qa' as const, icon: HelpCircle, label: isFa ? 'پرسش و پاسخ' : 'Q&A', show: canQa },
      { id: 'polls' as const, icon: BarChart2, label: isFa ? 'نظرسنجی' : 'Polls', show: canPolls },
    ]
      .filter((i) => i.show)
      .sort((a, b) => panelOrder.indexOf(a.id) - panelOrder.indexOf(b.id));

    const workspacePanelItems = [
      { id: 'files' as const, icon: FileText, label: isFa ? 'فایل‌ها و PDF' : 'Files & PDF', show: canFiles },
      { id: 'breakouts' as const, icon: Monitor, label: isFa ? 'گروه‌ها' : 'Breakouts', show: canBreakouts },
      { id: 'ai' as const, icon: Sparkles, label: isFa ? 'دستیار هوشمند' : 'AI Assistant', show: canAi },
    ]
      .filter((i) => i.show)
      .sort((a, b) => panelOrder.indexOf(a.id) - panelOrder.indexOf(b.id));

    const primaryBtnBase =
      'min-h-[44px] h-11 rounded-[12px] inline-flex items-center justify-center gap-2 text-xs font-medium cursor-pointer transition-colors shrink-0 border select-none';

    return (
      <footer
        ref={barRef}
        className="relative z-40 shrink-0 px-2.5 sm:px-5 pt-2 pb-safe border-t border-[var(--meeting-border)] bg-[var(--meeting-surface)]/95 flex items-center justify-between gap-2 text-[var(--meeting-text)]"
      >
        {/* Left/Primary Media & Exit Group */}
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
          <button
            type="button"
            onClick={onToggleMic}
            aria-label={micEnabled ? 'Mute microphone' : 'Unmute microphone'}
            aria-pressed={micEnabled}
            className={`${primaryBtnBase} min-w-[44px] px-3 sm:px-3.5 ${
              micEnabled
                ? 'bg-[var(--meeting-surface-elevated)] border-[var(--meeting-border-strong)] text-[var(--meeting-text)] hover:bg-white/10'
                : 'bg-[#8D2B3A] border-[#B94A5A]/50 text-white hover:bg-[#9E3243]'
            }`}
          >
            {micEnabled ? <Mic className="w-4 h-4 shrink-0" /> : <MicOff className="w-4 h-4 shrink-0" />}
            <span className="hidden lg:inline">{micEnabled ? (isFa ? 'صدا باز' : 'Mic') : isFa ? 'بی‌صدا' : 'Muted'}</span>
          </button>

          <button
            type="button"
            onClick={onToggleCam}
            aria-label={camEnabled ? 'Turn off camera' : 'Turn on camera'}
            aria-pressed={camEnabled && !audioOnly}
            className={`${primaryBtnBase} min-w-[44px] px-3 sm:px-3.5 ${
              camEnabled && !audioOnly
                ? 'bg-[var(--meeting-surface-elevated)] border-[var(--meeting-border-strong)] text-[var(--meeting-text)] hover:bg-white/10'
                : 'bg-[#8D2B3A] border-[#B94A5A]/50 text-white hover:bg-[#9E3243]'
            }`}
          >
            {camEnabled && !audioOnly ? <Video className="w-4 h-4 shrink-0" /> : <VideoOff className="w-4 h-4 shrink-0" />}
            <span className="hidden lg:inline">
              {camEnabled && !audioOnly ? (isFa ? 'دوربین' : 'Camera') : isFa ? 'خاموش' : 'Cam Off'}
            </span>
          </button>

          {canScreen && (
            <button
              type="button"
              onClick={onToggleScreenShare}
              aria-label={screenSharing ? (isFa ? 'توقف اشتراک صفحه' : 'Stop screen share') : isFa ? 'اشتراک صفحه' : 'Share screen'}
              aria-pressed={screenSharing}
              className={`hidden sm:inline-flex ${primaryBtnBase} min-w-[44px] px-3 ${
                screenSharing
                  ? 'bg-[var(--vornroom-primary)] border-white/15 text-white'
                  : 'bg-[var(--meeting-surface-elevated)] border-[var(--meeting-border)] text-[var(--meeting-text)] hover:bg-white/10'
              }`}
            >
              <MonitorUp className="w-4 h-4 shrink-0" />
              <span className="hidden xl:inline">{screenSharing ? (isFa ? 'توقف اشتراک' : 'Stop Share') : isFa ? 'اشتراک صفحه' : 'Share'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onToggleHand}
            aria-label={isFa ? 'بالا بردن دست' : 'Raise Hand'}
            aria-pressed={handRaised}
            className={`hidden md:inline-flex ${primaryBtnBase} min-w-[44px] px-3 ${
              handRaised
                ? 'bg-[var(--vornroom-plum)] border-[var(--vornroom-primary)] text-white'
                : 'bg-[var(--meeting-surface-elevated)] border-[var(--meeting-border)] text-[var(--meeting-text)] hover:bg-white/10'
            }`}
          >
            <Hand className="w-4 h-4 shrink-0" />
            <span className="hidden xl:inline">{isFa ? 'دست بالا' : 'Hand'}</span>
          </button>
        </div>

        {/* Center/Right Organized Workspace Menus */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          {/* People */}
          <button
            type="button"
            aria-label={isFa ? 'افراد' : 'People'}
            aria-pressed={sidePanel === 'participants'}
            onClick={() => {
              setOpenMenu(null);
              onSelectSidePanel(sidePanel === 'participants' ? null : 'participants');
            }}
            className={`${primaryBtnBase} min-w-[44px] px-2.5 sm:px-3 ${
              sidePanel === 'participants'
                ? 'bg-[var(--vornroom-plum)] border-[var(--vornroom-primary)] text-white'
                : 'bg-[var(--meeting-surface-elevated)] border-[var(--meeting-border)] text-[var(--meeting-text)] hover:bg-white/10'
            }`}
          >
            <Users className="w-4 h-4 shrink-0" />
            <span className="hidden sm:inline">{isFa ? 'افراد' : 'People'}</span>
            <span className="text-[11px] font-mono-tabular text-[var(--meeting-muted)] hidden md:inline">{joinedCount}</span>
          </button>

          {/* Communication Menu (Chat / Q&A / Polls) */}
          {commItems.length > 0 && (
            <div className="relative">
              <button
                type="button"
                aria-label={isFa ? 'گفتگو و پرسش' : 'Communication'}
                aria-expanded={openMenu === 'comms'}
                onClick={() => setOpenMenu((cur) => (cur === 'comms' ? null : 'comms'))}
                className={`${primaryBtnBase} min-w-[44px] px-2.5 sm:px-3 ${
                  commsActive
                    ? 'bg-[var(--vornroom-plum)] border-[var(--vornroom-primary)] text-white'
                    : 'bg-[var(--meeting-surface-elevated)] border-[var(--meeting-border)] text-[var(--meeting-text)] hover:bg-white/10'
                }`}
              >
                <MessageSquare className="w-4 h-4 shrink-0" />
                <span className="hidden sm:inline">{isFa ? 'گفتگو' : 'Engage'}</span>
              </button>

              {openMenu === 'comms' && (
                <div className="fixed sm:absolute bottom-16 sm:bottom-13 end-2.5 sm:end-0 z-[90] w-52 rounded-[12px] bg-[var(--meeting-surface-elevated)] border border-[var(--meeting-border-strong)] p-1.5 shadow-lg space-y-1">
                  {commItems.map((item) => {
                    const Icon = item.icon;
                    const active = sidePanel === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        aria-label={item.label}
                        onClick={() => {
                          onSelectSidePanel(active ? null : item.id);
                          setOpenMenu(null);
                        }}
                        className={`w-full min-h-[44px] px-3 rounded-[9px] flex items-center gap-2.5 text-xs font-medium cursor-pointer transition-colors ${
                          active
                            ? 'bg-[var(--vornroom-plum)] text-white'
                            : 'text-[var(--meeting-text)] hover:bg-white/8'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Workspace Menu (Stage Tabs + Files/Breakouts/AI) */}
          <div className="relative">
            <button
              type="button"
              aria-label={isFa ? 'ابزارهای کلاس' : 'Workspace'}
              aria-expanded={openMenu === 'workspace'}
              onClick={() => setOpenMenu((cur) => (cur === 'workspace' ? null : 'workspace'))}
              className={`${primaryBtnBase} min-w-[44px] px-2.5 sm:px-3 ${
                workspaceActive
                  ? 'bg-[var(--vornroom-plum)] border-[var(--vornroom-primary)] text-white'
                  : 'bg-[var(--meeting-surface-elevated)] border-[var(--meeting-border)] text-[var(--meeting-text)] hover:bg-white/10'
              }`}
            >
              <PenTool className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">{isFa ? 'ابزارها' : 'Workspace'}</span>
            </button>

            {openMenu === 'workspace' && (
              <div className="fixed sm:absolute bottom-16 sm:bottom-13 end-2.5 sm:end-0 z-[90] w-56 rounded-[12px] bg-[var(--meeting-surface-elevated)] border border-[var(--meeting-border-strong)] p-1.5 shadow-lg space-y-1">
                <button
                  type="button"
                  onClick={() => {
                    onSelectStageTab('video');
                    setOpenMenu(null);
                  }}
                  className={`w-full min-h-[44px] px-3 rounded-[9px] flex items-center gap-2.5 text-xs font-medium cursor-pointer ${
                    stageTab === 'video' ? 'bg-[var(--vornroom-plum)] text-white' : 'text-[var(--meeting-text)] hover:bg-white/8'
                  }`}
                >
                  <LayoutGrid className="w-4 h-4 shrink-0" />
                  <span>{isFa ? 'صحنه ویدیو' : 'Video Stage'}</span>
                </button>

                {canWhiteboard && (
                  <button
                    type="button"
                    onClick={() => {
                      onSelectStageTab('whiteboard');
                      setOpenMenu(null);
                    }}
                    className={`w-full min-h-[44px] px-3 rounded-[9px] flex items-center gap-2.5 text-xs font-medium cursor-pointer ${
                      stageTab === 'whiteboard' ? 'bg-[var(--vornroom-plum)] text-white' : 'text-[var(--meeting-text)] hover:bg-white/8'
                    }`}
                  >
                    <PenTool className="w-4 h-4 shrink-0" />
                    <span>{isFa ? 'تخته سفید' : 'Whiteboard'}</span>
                  </button>
                )}

                {hasActivePresentation && (
                  <button
                    type="button"
                    onClick={() => {
                      onSelectStageTab('file');
                      setOpenMenu(null);
                    }}
                    className={`w-full min-h-[44px] px-3 rounded-[9px] flex items-center gap-2.5 text-xs font-medium cursor-pointer ${
                      stageTab === 'file' ? 'bg-[var(--vornroom-plum)] text-white' : 'text-[var(--meeting-text)] hover:bg-white/8'
                    }`}
                  >
                    <FileText className="w-4 h-4 shrink-0" />
                    <span>{isFa ? 'ارائه فعال' : 'Active Presentation'}</span>
                  </button>
                )}

                <div className="h-px bg-[var(--meeting-border)] my-1" />

                {workspacePanelItems.map((item) => {
                  const Icon = item.icon;
                  const active = sidePanel === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-label={item.label}
                      onClick={() => {
                        onSelectSidePanel(active ? null : item.id);
                        setOpenMenu(null);
                      }}
                      className={`w-full min-h-[44px] px-3 rounded-[9px] flex items-center gap-2.5 text-xs font-medium cursor-pointer ${
                        active ? 'bg-[var(--vornroom-plum)] text-white' : 'text-[var(--meeting-text)] hover:bg-white/8'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* More Menu (Reactions, Audio-Only, Record, Hand on mobile, Layout Settings, Audio Settings) */}
          <div className="relative">
            <button
              type="button"
              aria-label={isFa ? 'گزینه‌های بیشتر' : 'More controls'}
              aria-expanded={openMenu === 'more'}
              onClick={() => setOpenMenu((cur) => (cur === 'more' ? null : 'more'))}
              className={`${primaryBtnBase} min-w-[44px] w-11 px-0 bg-[var(--meeting-surface-elevated)] border-[var(--meeting-border)] text-[var(--meeting-text)] hover:bg-white/10`}
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>

            {openMenu === 'more' && (
              <div className="fixed sm:absolute bottom-16 sm:bottom-13 end-2.5 sm:end-0 z-[90] w-60 rounded-[12px] bg-[var(--meeting-surface-elevated)] border border-[var(--meeting-border-strong)] p-2 shadow-lg space-y-1.5">
                {canReactions && (
                  <div className="flex items-center justify-between gap-1 px-1 pb-1.5 border-b border-[var(--meeting-border)]">
                    <Smile className="w-4 h-4 text-[var(--meeting-muted)] shrink-0" />
                    {['👏', '👍', '❤️', '🔥', '🎉', '❓'].map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        onClick={() => {
                          onSendReaction(emoji);
                          setOpenMenu(null);
                        }}
                        className="h-9 w-8 rounded-[8px] hover:bg-white/10 text-base inline-flex items-center justify-center cursor-pointer"
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => {
                    onToggleHand();
                    setOpenMenu(null);
                  }}
                  className={`md:hidden w-full min-h-[44px] px-3 rounded-[9px] flex items-center gap-2.5 text-xs font-medium cursor-pointer ${
                    handRaised ? 'bg-[var(--vornroom-plum)] text-white' : 'text-[var(--meeting-text)] hover:bg-white/8'
                  }`}
                >
                  <Hand className="w-4 h-4 shrink-0" />
                  <span>{isFa ? 'بالا بردن دست' : 'Raise Hand'}</span>
                </button>

                {canScreen && (
                  <button
                    type="button"
                    onClick={() => {
                      onToggleScreenShare();
                      setOpenMenu(null);
                    }}
                    className={`sm:hidden w-full min-h-[44px] px-3 rounded-[9px] flex items-center gap-2.5 text-xs font-medium cursor-pointer ${
                      screenSharing ? 'bg-[var(--vornroom-primary)] text-white' : 'text-[var(--meeting-text)] hover:bg-white/8'
                    }`}
                  >
                    <MonitorUp className="w-4 h-4 shrink-0" />
                    <span>{screenSharing ? (isFa ? 'توقف اشتراک صفحه' : 'Stop Share') : isFa ? 'اشتراک صفحه' : 'Share Screen'}</span>
                  </button>
                )}

                <button
                  type="button"
                  aria-label={isFa ? 'فقط صدا' : 'Audio-Only'}
                  onClick={() => {
                    onToggleAudioOnly();
                    setOpenMenu(null);
                  }}
                  className={`w-full min-h-[44px] px-3 rounded-[9px] flex items-center gap-2.5 text-xs font-medium cursor-pointer ${
                    audioOnly ? 'bg-[var(--vornroom-plum)] text-white' : 'text-[var(--meeting-text)] hover:bg-white/8'
                  }`}
                >
                  <SlidersHorizontal className="w-4 h-4 shrink-0" />
                  <span>{isFa ? 'حالت فقط صدا (کم‌مصرف)' : 'Audio-Only Mode'}</span>
                </button>

                {isHostOrMod && (
                  <button
                    type="button"
                    disabled={recordingBusy}
                    onClick={() => {
                      onToggleRecording();
                      setOpenMenu(null);
                    }}
                    className={`w-full min-h-[44px] px-3 rounded-[9px] flex items-center gap-2.5 text-xs font-medium cursor-pointer disabled:opacity-50 ${
                      activeRecording ? 'bg-[#8D2B3A] text-white' : 'text-[var(--meeting-text)] hover:bg-white/8'
                    }`}
                  >
                    <Radio className="w-4 h-4 shrink-0" />
                    <span>{activeRecording ? (isFa ? 'توقف ضبط MP4' : 'Stop Recording') : isFa ? 'شروع ضبط MP4' : 'Record MP4'}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    onOpenLayoutSettings();
                    setOpenMenu(null);
                  }}
                  className="w-full min-h-[44px] px-3 rounded-[9px] flex items-center gap-2.5 text-xs font-medium text-[var(--meeting-text)] hover:bg-white/8 cursor-pointer"
                >
                  <Sliders className="w-4 h-4 shrink-0" />
                  <span>{isFa ? 'تنظیم چیدمان شخصی' : 'Layout & Workspace'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onOpenDeviceSettings();
                    setOpenMenu(null);
                  }}
                  className="w-full min-h-[44px] px-3 rounded-[9px] flex items-center gap-2.5 text-xs font-medium text-[var(--meeting-text)] hover:bg-white/8 cursor-pointer"
                >
                  <Settings className="w-4 h-4 shrink-0" />
                  <span>{isFa ? 'تنظیمات صدا و تصویر' : 'Audio & Video Devices'}</span>
                </button>
              </div>
            )}
          </div>

          {/* Leave Room — Always Visible & Distinct */}
          <button
            type="button"
            onClick={onLeaveRoom}
            aria-label={t.leaveRoom}
            className={`${primaryBtnBase} min-w-[44px] px-3 sm:px-4 bg-[#9B2C3E] border-[#C54D60]/40 text-white hover:bg-[#AD3347]`}
          >
            <LogOut className="w-4 h-4 shrink-0" />
            <span className="hidden md:inline">{t.leaveRoom}</span>
          </button>
        </div>
      </footer>
    );
  },
);

RoomControlBar.displayName = 'RoomControlBar';
