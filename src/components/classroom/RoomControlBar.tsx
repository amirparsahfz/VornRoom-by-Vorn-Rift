import React, { useEffect, useRef, useState } from 'react';
import {
  BarChart2,
  ChevronDown,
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
  X,
} from 'lucide-react';
import { COPY, formatNumber } from '../../shared/i18n.ts';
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
  customizeLayoutOpen: boolean;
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
    customizeLayoutOpen,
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

    const dockBtnBase =
      'min-h-[44px] h-11 rounded-full items-center justify-center gap-2 text-xs font-medium cursor-pointer transition-colors shrink-0 border select-none active:scale-[0.98]';

    const neutralBtnCls =
      'bg-[var(--meeting-surface-elevated)] border-[var(--meeting-border)] text-[var(--meeting-text)] hover:bg-white/10';
    const activeVioletBtnCls =
      'bg-[var(--vornroom-primary)] border-[#D8B4FE]/35 text-white shadow-[0_0_18px_rgba(168,85,247,0.3)]';
    const dangerMediaBtnCls =
      'bg-[#90354c] border-[var(--meeting-danger)]/50 text-white hover:bg-[#b03653]';

    return (
      <footer
        ref={barRef}
        className="room-dock relative z-40 shrink-0 px-2 sm:px-5 pt-1.5 pb-safe border-t border-[var(--meeting-border)] bg-[var(--meeting-surface)]/95 flex items-center justify-center md:justify-between gap-2 text-[var(--meeting-text)]"
      >
        {/* Left/Center Primary Floating-Feel Dock Controls */}
        <div className="flex items-center justify-center gap-1.5 sm:gap-2 min-w-0 flex-1 md:flex-initial">
          <button
            type="button"
            onClick={onToggleMic}
            aria-label={isFa ? (micEnabled ? 'بی‌صدا کردن' : 'روشن کردن میکروفون') : (micEnabled ? 'Mute microphone' : 'Unmute microphone')}
            aria-pressed={micEnabled}
            className={`inline-flex ${dockBtnBase} min-w-[44px] w-11 md:w-auto md:px-3.5 ${
              micEnabled ? neutralBtnCls : dangerMediaBtnCls
            }`}
          >
            {micEnabled ? <Mic className="w-4 h-4 shrink-0" /> : <MicOff className="w-4 h-4 shrink-0" />}
            <span className="hidden lg:inline">{micEnabled ? (isFa ? 'صدا باز' : 'Mic') : isFa ? 'بی‌صدا' : 'Muted'}</span>
          </button>

          <button
            type="button"
            onClick={onToggleCam}
            aria-label={isFa ? (camEnabled ? 'خاموش کردن دوربین' : 'روشن کردن دوربین') : (camEnabled ? 'Turn off camera' : 'Turn on camera')}
            aria-pressed={camEnabled && !audioOnly}
            className={`inline-flex ${dockBtnBase} min-w-[44px] w-11 md:w-auto md:px-3.5 ${
              camEnabled && !audioOnly ? neutralBtnCls : dangerMediaBtnCls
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
              className={`inline-flex ${dockBtnBase} min-w-[44px] w-11 md:w-auto md:px-3.5 ${
                screenSharing ? activeVioletBtnCls : neutralBtnCls
              }`}
            >
              <MonitorUp className="w-4 h-4 shrink-0" />
              <span className="hidden xl:inline">{screenSharing ? (isFa ? 'توقف اشتراک' : 'Stop Share') : isFa ? 'اشتراک' : 'Share'}</span>
            </button>
          )}

          {/* People with count badge on tablet/desktop */}
          <button
            type="button"
            aria-label={isFa ? 'افراد' : 'People'}
            aria-pressed={sidePanel === 'participants'}
            onClick={() => {
              setOpenMenu(null);
              onSelectSidePanel(sidePanel === 'participants' ? null : 'participants');
            }}
            className={`hidden md:inline-flex ${dockBtnBase} min-w-[44px] px-3 ${
              sidePanel === 'participants' ? activeVioletBtnCls : neutralBtnCls
            }`}
          >
            <Users className="w-4 h-4 shrink-0" />
            <span className="text-[11px] font-mono-tabular font-semibold">{formatNumber(joinedCount, locale)}</span>
          </button>

          {/* Direct Chat Quick Toggle (visible >=370px phones + tablet/desktop) */}
          {canChat && (
            <button
              type="button"
              aria-label={isFa ? 'گفتگو' : 'Chat'}
              aria-pressed={sidePanel === 'chat'}
              onClick={() => {
                setOpenMenu(null);
                onSelectSidePanel(sidePanel === 'chat' ? null : 'chat');
              }}
              className={`hidden min-[370px]:inline-flex ${dockBtnBase} min-w-[44px] w-11 md:w-auto md:px-3 ${
                sidePanel === 'chat' ? activeVioletBtnCls : neutralBtnCls
              }`}
            >
              <MessageSquare className="w-4 h-4 shrink-0" />
              <span className="hidden xl:inline">{isFa ? 'گفتگو' : 'Chat'}</span>
            </button>
          )}

          {/* Raise Hand (visible on larger tablet/desktop) */}
          <button
            type="button"
            onClick={onToggleHand}
            aria-label={isFa ? 'بالا بردن دست' : 'Raise Hand'}
            aria-pressed={handRaised}
            className={`hidden lg:inline-flex ${dockBtnBase} min-w-[44px] px-3 ${
              handRaised ? activeVioletBtnCls : neutralBtnCls
            }`}
          >
            <Hand className="w-4 h-4 shrink-0" />
            <span className="hidden xl:inline">{isFa ? 'دست بالا' : 'Hand'}</span>
          </button>

          {/* Communication / Engage menu on Tablet/Desktop (Q&A & Polls) */}
          {(canQa || canPolls) && commItems.length > 0 && (
            <div className="relative hidden md:block">
              <button
                type="button"
                aria-label={isFa ? 'پرسش و نظرسنجی' : 'Engage'}
                aria-expanded={openMenu === 'comms'}
                onClick={() => setOpenMenu((cur) => (cur === 'comms' ? null : 'comms'))}
                className={`inline-flex ${dockBtnBase} min-w-[44px] px-3 ${
                  commsActive && sidePanel !== 'chat' ? activeVioletBtnCls : neutralBtnCls
                }`}
              >
                <BarChart2 className="w-4 h-4 shrink-0" />
                <span className="hidden xl:inline">{isFa ? 'تعامل' : 'Engage'}</span>
              </button>

              {openMenu === 'comms' && (
                <div className="absolute bottom-14 end-0 z-[90] w-52 rounded-[14px] bg-[var(--meeting-surface-elevated)] border border-[var(--meeting-border-strong)] p-1.5 shadow-xl space-y-1">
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
                        className={`w-full min-h-[44px] px-3 rounded-[10px] flex items-center gap-2.5 text-xs font-medium cursor-pointer transition-colors ${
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
          )}

          {/* More Controls Sheet (Mobile Bottom Sheet / Tablet+ Popover) */}
          <div className="relative">
            <button
              type="button"
              aria-label={isFa ? 'گزینه‌های بیشتر' : 'More controls'}
              aria-expanded={openMenu === 'more'}
              onClick={() => setOpenMenu((cur) => (cur === 'more' ? null : 'more'))}
              className={`inline-flex ${dockBtnBase} min-w-[44px] w-11 px-0 ${openMenu === 'more' ? activeVioletBtnCls : neutralBtnCls}`}
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>

            {openMenu === 'more' && (
              <>
                {/* Mobile Bottom-Sheet Backdrop */}
                <div
                  className="md:hidden fixed inset-0 z-[85] bg-black/60 vr-animate-fade"
                  onClick={() => setOpenMenu(null)}
                />
                <div className="fixed md:absolute inset-x-0 md:inset-x-auto bottom-0 md:bottom-14 md:end-0 z-[90] w-full md:w-72 rounded-t-2xl md:rounded-[14px] bg-[var(--meeting-surface-elevated)] border-t md:border border-[var(--meeting-border-strong)] p-3.5 md:p-2.5 pb-safe md:pb-2.5 shadow-2xl space-y-2 vr-animate-sheet md:vr-animate-modal max-h-[78dvh] overflow-y-auto fv-palette-scroll">
                  <div className="md:hidden flex items-center justify-between pb-1">
                    <span className="text-xs font-bold text-[var(--meeting-muted)]">
                      {isFa ? 'ابزارهای جلسه' : 'Classroom Tools'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setOpenMenu(null)}
                      aria-label={isFa ? 'بستن' : 'Close'}
                      className="min-h-[44px] min-w-[44px] rounded-[10px] inline-flex items-center justify-center text-[var(--meeting-muted)] hover:text-white cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {canReactions && (
                    <div className="flex flex-wrap items-center justify-between gap-1 pb-2 border-b border-[var(--meeting-border)]">
                      {['👏', '👍', '❤️', '🔥', '🎉', '❓'].map((emoji) => (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => {
                            onSendReaction(emoji);
                            setOpenMenu(null);
                          }}
                          className="min-h-[44px] min-w-[44px] rounded-[10px] hover:bg-white/10 text-base inline-flex items-center justify-center cursor-pointer"
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Quick Panels (Chat / People / Q&A / Polls / Files / Breakouts / AI) */}
                  <div className="grid grid-cols-2 md:grid-cols-1 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        onSelectSidePanel(sidePanel === 'participants' ? null : 'participants');
                        setOpenMenu(null);
                      }}
                      className={`md:hidden w-full min-h-[44px] px-3 rounded-[10px] flex items-center gap-2 text-xs font-medium cursor-pointer ${
                        sidePanel === 'participants' ? 'bg-[var(--vornroom-plum)] text-white' : 'bg-white/5 text-[var(--meeting-text)]'
                      }`}
                    >
                      <Users className="w-4 h-4 shrink-0" />
                      <span>
                        {isFa ? 'حاضران' : 'People'} ({formatNumber(joinedCount, locale)})
                      </span>
                    </button>

                    {commItems.map((item) => {
                      const Icon = item.icon;
                      const active = sidePanel === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            onSelectSidePanel(active ? null : item.id);
                            setOpenMenu(null);
                          }}
                          className={`${item.id === 'chat' ? 'min-[370px]:hidden md:hidden' : 'md:hidden'} w-full min-h-[44px] px-3 rounded-[10px] flex items-center gap-2 text-xs font-medium cursor-pointer ${
                            active ? 'bg-[var(--vornroom-plum)] text-white' : 'bg-white/5 text-[var(--meeting-text)]'
                          }`}
                        >
                          <Icon className="w-4 h-4 shrink-0" />
                          <span>{item.label}</span>
                        </button>
                      );
                    })}

                    {/* Stage tabs */}
                    <button
                      type="button"
                      onClick={() => {
                        onSelectStageTab('video');
                        setOpenMenu(null);
                      }}
                      className={`w-full min-h-[44px] px-3 rounded-[10px] flex items-center gap-2 text-xs font-medium cursor-pointer ${
                        stageTab === 'video' ? 'bg-[var(--vornroom-plum)] text-white' : 'bg-white/5 md:bg-transparent text-[var(--meeting-text)] hover:bg-white/8'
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
                        className={`w-full min-h-[44px] px-3 rounded-[10px] flex items-center gap-2 text-xs font-medium cursor-pointer ${
                          stageTab === 'whiteboard' ? 'bg-[var(--vornroom-plum)] text-white' : 'bg-white/5 md:bg-transparent text-[var(--meeting-text)] hover:bg-white/8'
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
                        className={`w-full min-h-[44px] px-3 rounded-[10px] flex items-center gap-2 text-xs font-medium cursor-pointer ${
                          stageTab === 'file' ? 'bg-[var(--vornroom-plum)] text-white' : 'bg-white/5 md:bg-transparent text-[var(--meeting-text)] hover:bg-white/8'
                        }`}
                      >
                        <FileText className="w-4 h-4 shrink-0" />
                        <span>{isFa ? 'ارائه فعال' : 'Active Slide'}</span>
                      </button>
                    )}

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
                          className={`w-full min-h-[44px] px-3 rounded-[10px] flex items-center gap-2 text-xs font-medium cursor-pointer ${
                            active ? 'bg-[var(--vornroom-plum)] text-white' : 'bg-white/5 md:bg-transparent text-[var(--meeting-text)] hover:bg-white/8'
                          }`}
                        >
                          <Icon className="w-4 h-4 shrink-0" />
                          <span>{item.label}</span>
                        </button>
                      );
                    })}

                    <button
                      type="button"
                      onClick={() => {
                        onToggleHand();
                        setOpenMenu(null);
                      }}
                      className={`lg:hidden w-full min-h-[44px] px-3 rounded-[10px] flex items-center gap-2 text-xs font-medium cursor-pointer ${
                        handRaised ? 'bg-[var(--vornroom-plum)] text-white' : 'bg-white/5 md:bg-transparent text-[var(--meeting-text)] hover:bg-white/8'
                      }`}
                    >
                      <Hand className="w-4 h-4 shrink-0" />
                      <span>{isFa ? 'بالا بردن دست' : 'Raise Hand'}</span>
                    </button>

                    <button
                      type="button"
                      aria-label={isFa ? 'فقط صدا' : 'Audio-Only'}
                      onClick={() => {
                        onToggleAudioOnly();
                        setOpenMenu(null);
                      }}
                      className={`w-full min-h-[44px] px-3 rounded-[10px] flex items-center gap-2 text-xs font-medium cursor-pointer ${
                        audioOnly ? 'bg-[var(--vornroom-plum)] text-white' : 'bg-white/5 md:bg-transparent text-[var(--meeting-text)] hover:bg-white/8'
                      }`}
                    >
                      <SlidersHorizontal className="w-4 h-4 shrink-0" />
                      <span>{isFa ? 'حالت فقط صدا' : 'Audio-Only'}</span>
                    </button>

                    {isHostOrMod && (
                      <button
                        type="button"
                        disabled={recordingBusy}
                        onClick={() => {
                          onToggleRecording();
                          setOpenMenu(null);
                        }}
                        className={`w-full min-h-[44px] px-3 rounded-[10px] flex items-center gap-2 text-xs font-medium cursor-pointer disabled:opacity-50 ${
                          activeRecording ? 'bg-[var(--meeting-danger)] text-white' : 'bg-white/5 md:bg-transparent text-[var(--meeting-text)] hover:bg-white/8'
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
                      className="w-full min-h-[44px] px-3 rounded-[10px] flex items-center gap-2 text-xs font-medium bg-white/5 md:bg-transparent text-[var(--meeting-text)] hover:bg-white/8 cursor-pointer"
                    >
                      <Sliders className="w-4 h-4 shrink-0" />
                      <span>{isFa ? 'تنظیم چیدمان شخصی' : 'Layout & Presets'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        onOpenDeviceSettings();
                        setOpenMenu(null);
                      }}
                      className="w-full min-h-[44px] px-3 rounded-[10px] flex items-center gap-2 text-xs font-medium bg-white/5 md:bg-transparent text-[var(--meeting-text)] hover:bg-white/8 cursor-pointer"
                    >
                      <Settings className="w-4 h-4 shrink-0" />
                      <span>{isFa ? 'صدا و دوربین' : 'Audio & Video'}</span>
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Leave Room — Always Visible & Distinct Crimson Pill */}
          <button
            type="button"
            onClick={onLeaveRoom}
            aria-label={t.leaveRoom}
            className={`inline-flex ${dockBtnBase} min-w-[44px] px-3.5 sm:px-4 bg-[var(--meeting-danger)] border-[#FB7185]/40 text-white hover:brightness-110`}
          >
            <LogOut className="w-4 h-4 shrink-0" />
            <span className="hidden xl:inline">{t.leaveRoom}</span>
          </button>
        </div>

        {/* Trailing Layout Selector Button (Matches Tablet Landscape Showcase) */}
        <div className="hidden md:flex items-center shrink-0">
          <button
            type="button"
            onClick={onOpenLayoutSettings}
            aria-label={isFa ? 'چیدمان شخصی' : 'Customize Layout'}
            aria-pressed={customizeLayoutOpen}
            className={`min-h-[44px] h-11 px-3.5 rounded-[14px] border inline-flex items-center gap-2 text-xs font-medium cursor-pointer transition-colors ${
              customizeLayoutOpen
                ? activeVioletBtnCls
                : 'bg-[var(--meeting-surface-elevated)] border-[var(--meeting-border)] text-[var(--meeting-text)] hover:bg-white/10'
            }`}
          >
            <LayoutGrid className="w-4 h-4 shrink-0 text-[var(--meeting-lavender)]" />
            <span>{isFa ? 'چیدمان' : 'Layout'}</span>
            <ChevronDown className="w-3.5 h-3.5 opacity-75 shrink-0" />
          </button>
        </div>
      </footer>
    );
  },
);

RoomControlBar.displayName = 'RoomControlBar';
