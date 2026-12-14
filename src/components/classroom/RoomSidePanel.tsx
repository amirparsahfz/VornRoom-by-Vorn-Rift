import React from 'react';
import {
  Download,
  Lock,
  Mic,
  MicOff,
  PenTool,
  Send,
  Sparkles,
  Trash2,
  Upload,
  UserMinus,
  Video,
  VideoOff,
  X,
} from 'lucide-react';
import { COPY, formatNumber } from '../../shared/i18n.ts';
import type { BreakoutRoomItem, ChatMsg, PollItem, QaItem, RoomParticipant, SessionRecord } from '../../shared/types.ts';
import { AlertBanner, Button, Checkbox, EmptyState, Input, Select, StatusBadge, Textarea } from '../ui/index.ts';
import type { AiArtifactRecord, RoomAsset, SidePanel } from './types.ts';

interface RoomSidePanelProps {
  sidePanel: Exclude<SidePanel, null>;
  onClose: () => void;
  locale: 'fa' | 'en';
  isHostOrMod: boolean;
  me: RoomParticipant | null;
  session: SessionRecord | null;
  sessionId: string;
  joinedParticipants: RoomParticipant[];
  waitingParticipants: RoomParticipant[];
  raisedHands: RoomParticipant[];
  onModerate: (action: string, participantId?: string, extra?: Record<string, unknown>) => Promise<void>;
  // Chat
  chatMsgs: ChatMsg[];
  decryptedChatMap: Record<string, { text: string; encrypted: boolean; locked: boolean }>;
  isEncryptedPayload: (s: string) => boolean;
  chatRecipientKey: string;
  setChatRecipientKey: (k: string) => void;
  chatInput: string;
  setChatInput: (v: string) => void;
  onSendChat: (e: React.FormEvent) => void;
  onDeleteChat: (messageId: string) => void;
  chatEndRef: React.MutableRefObject<HTMLDivElement | null>;
  // QA
  qaInput: string;
  setQaInput: (v: string) => void;
  qaAnonymous: boolean;
  setQaAnonymous: (v: boolean) => void;
  qaList: QaItem[];
  qaAnswerDrafts: Record<string, string>;
  setQaAnswerDrafts: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  onSubmitQa: (e: React.FormEvent) => void;
  onUpdateQa: (qaId: string, payload: Record<string, unknown>) => Promise<void>;
  // Polls
  pollQuestion: string;
  setPollQuestion: (v: string) => void;
  pollOptionsText: string;
  setPollOptionsText: (v: string) => void;
  pollAllowMulti: boolean;
  setPollAllowMulti: (v: boolean) => void;
  pollIsQuiz: boolean;
  setPollIsQuiz: (v: boolean) => void;
  pollCorrectIdx: number;
  setPollCorrectIdx: (v: number) => void;
  pollTimer: string;
  setPollTimer: (v: string) => void;
  pollFormError: string;
  pollsList: PollItem[];
  onCreatePoll: (e: React.FormEvent) => void;
  onVotePoll: (poll: PollItem, optIdx: number) => Promise<void>;
  onClosePoll: (pollId: string) => Promise<void>;
  // Files
  assets: RoomAsset[];
  uploadVisibility: 'room_shared' | 'private';
  setUploadVisibility: (v: 'room_shared' | 'private') => void;
  uploadAllowDownload: boolean;
  setUploadAllowDownload: (v: boolean) => void;
  uploadingFiles: boolean;
  uploadProgress: { completed: number; total: number };
  isDraggingFiles: boolean;
  setIsDraggingFiles: (v: boolean) => void;
  fileError: string;
  onUploadFiles: (files: FileList | File[]) => Promise<void>;
  onUploadFileInput: (e: React.ChangeEvent<HTMLInputElement>) => Promise<void>;
  onOpenAsset: (asset: RoomAsset) => Promise<void>;
  onDownloadAsset: (asset: RoomAsset) => Promise<void>;
  // Breakouts
  breakouts: BreakoutRoomItem[];
  breakoutNamesText: string;
  setBreakoutNamesText: (v: string) => void;
  breakoutAutoAssign: boolean;
  setBreakoutAutoAssign: (v: boolean) => void;
  broadcastText: string;
  setBroadcastText: (v: string) => void;
  onCreateBreakouts: (e: React.FormEvent) => void;
  onVisitBreakout: (breakoutId: string) => Promise<void>;
  onBroadcastBreakouts: () => Promise<void>;
  onCloseBreakouts: () => Promise<void>;
  // AI
  aiArtifacts: AiArtifactRecord[];
  aiClipRecording: boolean;
  aiNotesOverride: string;
  setAiNotesOverride: (v: string) => void;
  aiBusy: boolean;
  aiError: string;
  onToggleAiConsent: (enabled: boolean) => Promise<void>;
  onToggleAiAudioClip: () => Promise<void>;
  onUploadAudioForTranscribe: (e: React.ChangeEvent<HTMLInputElement>) => Promise<void>;
  onRunAiAnalysis: () => Promise<void>;
  className?: string;
  style?: React.CSSProperties;
}

export const RoomSidePanel: React.FC<RoomSidePanelProps> = ({
  sidePanel,
  onClose,
  locale,
  isHostOrMod,
  me,
  session,
  joinedParticipants,
  waitingParticipants,
  raisedHands,
  onModerate,
  chatMsgs,
  decryptedChatMap,
  isEncryptedPayload,
  chatRecipientKey,
  setChatRecipientKey,
  chatInput,
  setChatInput,
  onSendChat,
  onDeleteChat,
  chatEndRef,
  qaInput,
  setQaInput,
  qaAnonymous,
  setQaAnonymous,
  qaList,
  qaAnswerDrafts,
  setQaAnswerDrafts,
  onSubmitQa,
  onUpdateQa,
  pollQuestion,
  setPollQuestion,
  pollOptionsText,
  setPollOptionsText,
  pollAllowMulti,
  setPollAllowMulti,
  pollIsQuiz,
  setPollIsQuiz,
  pollCorrectIdx,
  setPollCorrectIdx,
  pollTimer,
  setPollTimer,
  pollFormError,
  pollsList,
  onCreatePoll,
  onVotePoll,
  onClosePoll,
  assets,
  uploadVisibility,
  setUploadVisibility,
  uploadAllowDownload,
  setUploadAllowDownload,
  uploadingFiles,
  uploadProgress,
  isDraggingFiles,
  setIsDraggingFiles,
  fileError,
  onUploadFiles,
  onUploadFileInput,
  onOpenAsset,
  onDownloadAsset,
  breakouts,
  breakoutNamesText,
  setBreakoutNamesText,
  breakoutAutoAssign,
  setBreakoutAutoAssign,
  broadcastText,
  setBroadcastText,
  onCreateBreakouts,
  onVisitBreakout,
  onBroadcastBreakouts,
  onCloseBreakouts,
  aiArtifacts,
  aiClipRecording,
  aiNotesOverride,
  setAiNotesOverride,
  aiBusy,
  aiError,
  onToggleAiConsent,
  onToggleAiAudioClip,
  onUploadAudioForTranscribe,
  onRunAiAnalysis,
  className = '',
  style,
}) => {
  const isFa = locale === 'fa';
  const t = COPY[locale];

  const titles: Record<Exclude<SidePanel, null>, string> = {
    participants: isFa ? 'شرکت‌کنندگان' : 'Participants',
    chat: isFa ? 'گفتگو' : 'Room Chat',
    qa: isFa ? 'پرسش و پاسخ' : 'Q&A',
    polls: isFa ? 'نظرسنجی' : 'Polls',
    files: isFa ? 'فایل‌ها' : 'Room Files',
    breakouts: isFa ? 'گروه‌ها' : 'Breakout Rooms',
    ai: isFa ? 'خلاصه هوشمند' : 'AI Assistant',
  };

  return (
    <>
      <div
        className="md:hidden fixed inset-0 z-[70] bg-black/60 vr-animate-fade"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        style={style}
        className={`shrink-0 border-t md:border-t-0 md:border-s border-[var(--meeting-border-strong)] md:border-[var(--meeting-border)] bg-[var(--meeting-surface)] text-[var(--meeting-text)] flex flex-col fixed md:static inset-x-0 bottom-0 md:inset-auto max-h-[82dvh] md:max-h-none md:h-full w-full md:w-80 lg:w-96 rounded-t-2xl md:rounded-none z-[75] md:z-20 shadow-2xl md:shadow-none vr-animate-sheet md:vr-animate-fade pb-safe md:pb-0 ${className}`}
      >
        <div className="md:hidden flex justify-center pt-2 pb-0.5 shrink-0">
          <div className="w-10 h-1 rounded-full bg-white/20" />
        </div>
        <div className="h-12 px-4 border-b border-[var(--meeting-border)] flex items-center justify-between shrink-0">
          <span className="font-semibold text-sm text-[var(--meeting-text)]">{titles[sidePanel]}</span>
          <Button
            variant="ghost"
            size="xs"
            iconOnly
            className="min-h-[44px] min-w-[44px]"
            aria-label={isFa ? 'بستن پنل' : 'Close panel'}
            onClick={onClose}
          >
            <X className="w-4 h-4" />
          </Button>
        </div>

        <div className="flex-1 overflow-y-auto fv-palette-scroll p-3.5 sm:p-4 space-y-4">
        {/* PARTICIPANTS PANEL */}
        {sidePanel === 'participants' && (
          <>
            {isHostOrMod && (
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" size="xs" onClick={() => void onModerate('mute_all')}>
                  {isFa ? 'بستن صدای همه' : 'Mute All'}
                </Button>
              </div>
            )}

            {isHostOrMod && waitingParticipants.length > 0 && (
              <div className="space-y-2 p-3 rounded-[var(--vr-radius-md)] bg-[var(--vr-warning-soft)] border border-[var(--vr-warning)]/30">
                <div className="text-xs font-bold text-[var(--vr-warning)]">
                  {isFa
                    ? `در صف انتظار (${formatNumber(waitingParticipants.length, locale)})`
                    : `Waiting Lobby (${waitingParticipants.length})`}
                </div>
                {waitingParticipants.map((wp) => (
                  <div key={wp.id} className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate font-medium text-[var(--vr-ink)]">{wp.displayName}</span>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => void onModerate('admit', wp.id)}
                        className="px-2 py-1 rounded-[var(--vr-radius-sm)] bg-[var(--vr-success)] text-white font-semibold cursor-pointer"
                      >
                        {isFa ? 'پذیرش' : 'Admit'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void onModerate('reject', wp.id)}
                        className="px-2 py-1 rounded-[var(--vr-radius-sm)] bg-[var(--vr-danger)] text-white font-semibold cursor-pointer"
                      >
                        {isFa ? 'رد' : 'Reject'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {raisedHands.length > 0 && (
              <div className="space-y-1.5 p-3 rounded-[var(--vr-radius-md)] vr-card-subtle">
                <div className="text-xs font-bold text-[var(--vr-primary)] dark:text-[var(--vr-peach)]">
                  {isFa ? 'دست‌های بالا' : 'Raised Hands'}
                </div>
                {raisedHands.map((rh) => (
                  <div key={rh.id} className="flex items-center justify-between text-xs gap-2">
                    <span className="truncate">✋ {rh.displayName}</span>
                    {isHostOrMod && (
                      <button
                        type="button"
                        onClick={() => void onModerate('lower_hand', rh.id)}
                        className="text-[var(--vr-accent)] font-semibold hover:underline cursor-pointer shrink-0"
                      >
                        {isFa ? 'پایین آوردن' : 'Lower'}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-2">
              {joinedParticipants.map((p) => (
                <div
                  key={p.id}
                  className="p-2.5 rounded-[var(--vr-radius-md)] vr-card-subtle flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-semibold truncate text-[var(--vr-ink)]">
                      {p.displayName} {p.id === me?.id ? (isFa ? '(شما)' : '(You)') : ''}
                    </div>
                    <div className="text-[11px] text-[var(--vr-muted)]">
                      {p.role} {p.canDrawWhiteboard ? (isFa ? '· تخته مجاز' : '· Board') : ''}
                    </div>
                  </div>
                  {isHostOrMod && p.id !== me?.id && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        title={isFa ? 'قطع/وصل میکروفون' : 'Toggle Mute'}
                        onClick={() => void onModerate('toggle_mute', p.id)}
                        className="h-7 w-7 rounded-[var(--vr-radius-sm)] hover:bg-[var(--vr-surface)] inline-flex items-center justify-center cursor-pointer"
                      >
                        {p.micMutedByHost ? <MicOff className="w-3.5 h-3.5 text-[var(--vr-danger)]" /> : <Mic className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        type="button"
                        title={isFa ? 'قطع/وصل دوربین' : 'Toggle Cam'}
                        onClick={() => void onModerate('toggle_cam', p.id)}
                        className="h-7 w-7 rounded-[var(--vr-radius-sm)] hover:bg-[var(--vr-surface)] inline-flex items-center justify-center cursor-pointer"
                      >
                        {p.camDisabledByHost ? <VideoOff className="w-3.5 h-3.5 text-[var(--vr-danger)]" /> : <Video className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        type="button"
                        title={isFa ? 'اجازه تخته سفید' : 'Grant Whiteboard'}
                        onClick={() => void onModerate('toggle_whiteboard', p.id)}
                        className={`h-7 w-7 rounded-[var(--vr-radius-sm)] hover:bg-[var(--vr-surface)] inline-flex items-center justify-center cursor-pointer ${
                          p.canDrawWhiteboard ? 'text-[var(--vr-primary)] dark:text-[var(--vr-peach)]' : ''
                        }`}
                      >
                        <PenTool className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        title={isFa ? 'اخراج' : 'Remove'}
                        onClick={() => void onModerate('remove', p.id)}
                        className="h-7 w-7 rounded-[var(--vr-radius-sm)] text-[var(--vr-danger)] hover:bg-[var(--vr-danger-soft)] inline-flex items-center justify-center cursor-pointer"
                      >
                        <UserMinus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </>
        )}

        {/* CHAT PANEL */}
        {sidePanel === 'chat' && (
          <div className="flex flex-col h-full gap-3">
            {(session?.privateChatEnabled || isHostOrMod) && (
              <Select
                aria-label="Chat recipient"
                selectSize="sm"
                value={chatRecipientKey}
                onChange={(e) => setChatRecipientKey(e.target.value)}
              >
                <option value="">{isFa ? 'همه اعضا' : 'Everyone (Public)'}</option>
                {joinedParticipants
                  .filter((p) => p.id !== me?.id)
                  .map((p) => (
                    <option key={p.id} value={p.participantKey}>
                      {isFa ? `خصوصی به ${p.displayName}` : `Direct: ${p.displayName}`}
                    </option>
                  ))}
              </Select>
            )}

            <div className="flex-1 space-y-2 overflow-y-auto fv-palette-scroll">
              {chatMsgs.length === 0 ? (
                <EmptyState
                  title={isFa ? 'هنوز پیامی نیست' : 'No messages yet'}
                  description={isFa ? 'اولین پیام کلاس را بنویسید.' : 'Start the conversation.'}
                />
              ) : (
                chatMsgs.map((m) => {
                  const decoded = decryptedChatMap[m.id];
                  const displayBody = decoded ? decoded.text : m.body;
                  const isEnc = decoded?.encrypted || isEncryptedPayload(m.body);
                  return (
                    <div
                      key={m.id}
                      className={`p-2.5 rounded-[var(--vr-radius-md)] text-xs space-y-1 vr-card-subtle ${
                        m.recipientKey ? 'border-[var(--vr-accent)]' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold flex items-center gap-1 text-[var(--vr-ink)]">
                          <span>
                            {m.senderName} {m.recipientKey ? (isFa ? '(خصوصی)' : '(Private)') : ''}
                          </span>
                          {isEnc && <Lock className="w-3 h-3 text-[var(--vr-success)]" />}
                        </span>
                        {isHostOrMod && !m.deleted && (
                          <button
                            type="button"
                            onClick={() => onDeleteChat(m.id)}
                            aria-label={isFa ? 'حذف پیام' : 'Delete message'}
                            className="text-[var(--vr-danger)] cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                      <div className={m.deleted ? 'italic text-[var(--vr-muted)]' : 'leading-relaxed text-[var(--vr-ink)] break-words'}>
                        {m.deleted ? (isFa ? 'این پیام پاک شد' : 'Message removed') : displayBody}
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={chatEndRef} />
            </div>

            <form onSubmit={onSendChat} className="flex items-center gap-2 pt-2 border-t border-[var(--vr-border)] shrink-0">
              <Input
                inputSize="sm"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder={isFa ? 'پیامی بنویسید…' : 'Write a message…'}
                className="flex-1"
              />
              <Button type="submit" variant="primary" size="sm" iconOnly aria-label={isFa ? 'ارسال' : 'Send'}>
                <Send className="w-4 h-4" />
              </Button>
            </form>
          </div>
        )}

        {/* Q&A PANEL */}
        {sidePanel === 'qa' && (
          <div className="space-y-4">
            <form onSubmit={onSubmitQa} className="space-y-2.5">
              <Textarea
                rows={2}
                value={qaInput}
                onChange={(e) => setQaInput(e.target.value)}
                placeholder={isFa ? 'سؤالتان را بنویسید…' : 'Ask a question…'}
              />
              <div className="flex items-center justify-between gap-2">
                <Checkbox
                  checked={qaAnonymous}
                  onChange={(e) => setQaAnonymous(e.target.checked)}
                  label={isFa ? 'ارسال ناشناس' : 'Ask anonymously'}
                />
                <Button type="submit" variant="primary" size="xs">
                  {isFa ? 'ارسال' : 'Submit'}
                </Button>
              </div>
            </form>

            <div className="space-y-2.5">
              {qaList
                .filter((q) => isHostOrMod || q.status !== 'dismissed')
                .map((q) => (
                  <div key={q.id} className="p-3 rounded-[var(--vr-radius-md)] vr-card-subtle space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[var(--vr-ink)]">{q.authorName}</span>
                      <button
                        type="button"
                        onClick={() => void onUpdateQa(q.id, { action: 'upvote' })}
                        className="px-2 py-0.5 rounded-[var(--vr-radius-sm)] border border-[var(--vr-border)] bg-[var(--vr-surface)] text-[var(--vr-primary)] dark:text-[var(--vr-peach)] font-mono-tabular cursor-pointer"
                      >
                        ▲ {formatNumber(q.upvotes, locale)}
                      </button>
                    </div>
                    <div className="leading-relaxed text-[var(--vr-ink)]">{q.questionText}</div>
                    {q.answerText && (
                      <div className="p-2 rounded-[var(--vr-radius-sm)] bg-[var(--vr-surface)] border border-[var(--vr-border)] text-[var(--vr-ink)]">
                        <strong>{isFa ? 'پاسخ:' : 'Answer:'}</strong> {q.answerText}
                      </div>
                    )}
                    {isHostOrMod && (
                      <div className="space-y-1.5 pt-1 border-t border-[var(--vr-border)]">
                        <div className="flex items-center gap-1.5">
                          <Input
                            inputSize="sm"
                            value={qaAnswerDrafts[q.id] || ''}
                            onChange={(e) => setQaAnswerDrafts((prev) => ({ ...prev, [q.id]: e.target.value }))}
                            placeholder={isFa ? 'پاسخ…' : 'Write answer…'}
                            className="flex-1 h-8"
                          />
                          <Button
                            variant="primary"
                            size="xs"
                            onClick={() =>
                              void onUpdateQa(q.id, {
                                status: 'answered',
                                answerText: qaAnswerDrafts[q.id] || '',
                              })
                            }
                          >
                            {isFa ? 'ثبت' : 'Answer'}
                          </Button>
                        </div>
                        <div className="flex items-center gap-3 text-[11px]">
                          <button
                            type="button"
                            onClick={() => void onUpdateQa(q.id, { status: 'approved' })}
                            className="text-[var(--vr-success)] font-semibold cursor-pointer"
                          >
                            {isFa ? 'تأیید' : 'Approve'}
                          </button>
                          <button
                            type="button"
                            onClick={() => void onUpdateQa(q.id, { status: 'dismissed' })}
                            className="text-[var(--vr-danger)] font-semibold cursor-pointer"
                          >
                            {isFa ? 'رد' : 'Dismiss'}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
            </div>
          </div>
        )}

        {/* POLLS & QUICK QUIZ */}
        {sidePanel === 'polls' && (
          <div className="space-y-4">
            {isHostOrMod && (
              <form onSubmit={onCreatePoll} className="p-3 rounded-[var(--vr-radius-md)] vr-card-subtle space-y-2.5 text-xs">
                <div className="font-bold text-[var(--vr-ink)]">{isFa ? 'نظرسنجی جدید' : 'Create Poll'}</div>
                <Input
                  required
                  inputSize="sm"
                  value={pollQuestion}
                  onChange={(e) => setPollQuestion(e.target.value)}
                  placeholder={isFa ? 'متن سؤال…' : 'Question text…'}
                />
                <Textarea
                  required
                  rows={3}
                  value={pollOptionsText}
                  onChange={(e) => setPollOptionsText(e.target.value)}
                  placeholder={isFa ? 'هر گزینه در یک خط…' : 'One option per line…'}
                />
                <div className="flex flex-wrap gap-3">
                  <Checkbox
                    checked={pollAllowMulti}
                    onChange={(e) => setPollAllowMulti(e.target.checked)}
                    label={isFa ? 'چند انتخابی' : 'Multi-select'}
                  />
                  <Checkbox
                    checked={pollIsQuiz}
                    onChange={(e) => setPollIsQuiz(e.target.checked)}
                    label={isFa ? 'آزمون' : 'Quick Quiz'}
                  />
                </div>
                {pollIsQuiz && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[var(--vr-muted)]">{isFa ? 'گزینه درست (از ۰):' : 'Correct index (0-based):'}</span>
                    <Input
                      type="number"
                      inputSize="sm"
                      min={0}
                      value={pollCorrectIdx}
                      onChange={(e) => setPollCorrectIdx(Number(e.target.value))}
                      className="w-16 h-8"
                    />
                    <Input
                      type="number"
                      inputSize="sm"
                      min={10}
                      placeholder={isFa ? 'زمان (ثانیه)' : 'Timer (s)'}
                      value={pollTimer}
                      onChange={(e) => setPollTimer(e.target.value)}
                      className="w-24 h-8"
                    />
                  </div>
                )}
                {pollFormError && <div className="text-[var(--vr-danger)] text-[11px]">{pollFormError}</div>}
                <Button type="submit" variant="primary" size="sm" className="w-full">
                  {isFa ? 'ارسال نظرسنجی' : 'Launch Poll'}
                </Button>
              </form>
            )}

            {pollsList.map((poll) => (
              <div key={poll.id} className="p-3 rounded-[var(--vr-radius-md)] vr-card-subtle space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-[var(--vr-ink)]">{poll.question}</span>
                  <StatusBadge tone={poll.status === 'open' ? 'success' : 'neutral'}>
                    {poll.status === 'open' ? (isFa ? 'باز' : 'Open') : isFa ? 'بسته' : 'Closed'}
                  </StatusBadge>
                </div>

                <div className="space-y-1.5">
                  {poll.options.map((opt, idx) => {
                    const count = poll.counts[idx] || 0;
                    const pct = poll.totalResponses > 0 ? Math.round((count / poll.totalResponses) * 100) : 0;
                    const selected = poll.mySelection?.includes(idx);
                    const isCorrect = poll.status === 'closed' && poll.isQuiz && poll.correctOptionIndex === idx;

                    return (
                      <button
                        key={idx}
                        type="button"
                        disabled={poll.status !== 'open'}
                        onClick={() => void onVotePoll(poll, idx)}
                        className={`w-full text-start p-2 rounded-[var(--vr-radius-sm)] border relative overflow-hidden cursor-pointer bg-[var(--vr-surface)] ${
                          selected
                            ? 'border-[var(--vr-primary)]'
                            : isCorrect
                              ? 'border-[var(--vr-success)]'
                              : 'border-[var(--vr-border)]'
                        }`}
                      >
                        <div
                          className="absolute inset-y-0 start-0 bg-[var(--vr-accent)]/20"
                          style={{ width: `${pct}%` }}
                        />
                        <div className="relative flex items-center justify-between gap-2 text-[var(--vr-ink)]">
                          <span>
                            {opt} {isCorrect ? '✓' : ''}
                          </span>
                          <span className="font-mono-tabular">
                            {formatNumber(pct, locale)}% ({formatNumber(count, locale)})
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {isHostOrMod && poll.status === 'open' && (
                  <button
                    type="button"
                    onClick={() => void onClosePoll(poll.id)}
                    className="text-[var(--vr-danger)] font-semibold hover:underline cursor-pointer"
                  >
                    {isFa ? 'بستن نظرسنجی' : 'Close Poll'}
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        {/* FILES PANEL */}
        {sidePanel === 'files' && (
          <div className="space-y-4 text-xs">
            {isHostOrMod && (
              <div
                className={`p-3 rounded-[var(--vr-radius-md)] border border-dashed transition-colors space-y-3 ${
                  isDraggingFiles
                    ? 'border-[var(--vr-primary)] bg-[var(--vr-primary-soft)]'
                    : 'vr-card-subtle border-[var(--vr-border-strong)]'
                }`}
                onDragOver={(event) => {
                  event.preventDefault();
                  setIsDraggingFiles(true);
                }}
                onDragLeave={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setIsDraggingFiles(false);
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  setIsDraggingFiles(false);
                  if (!uploadingFiles && event.dataTransfer.files.length) void onUploadFiles(event.dataTransfer.files);
                }}
              >
                <div className="flex items-start gap-2.5">
                  <div className="w-8 h-8 rounded-[var(--vr-radius-sm)] bg-[var(--vr-primary-soft)] text-[var(--vr-primary)] dark:text-[var(--vr-peach)] flex items-center justify-center shrink-0">
                    <Upload className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="font-bold text-[var(--vr-ink)]">{isFa ? 'افزودن جزوه و فایل آموزشی' : 'Add teaching materials'}</div>
                    <div className="text-[11px] text-[var(--vr-muted)] mt-0.5">
                      {isFa
                        ? 'فایل‌ها را اینجا رها کنید یا انتخاب کنید (PDF یا تصویر تا ۲۵ مگابایت)'
                        : 'Drop files here or browse (PDF/image up to 25 MB)'}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2.5 items-center">
                  <Select
                    selectSize="sm"
                    value={uploadVisibility}
                    onChange={(e) => setUploadVisibility(e.target.value as 'room_shared' | 'private')}
                    disabled={uploadingFiles}
                    className="w-auto h-8"
                  >
                    <option value="room_shared">{isFa ? 'اشتراک با کلاس' : 'Share with class'}</option>
                    <option value="private">{isFa ? 'خصوصی برای مدرس' : 'Private to presenter'}</option>
                  </Select>
                  <Checkbox
                    checked={uploadAllowDownload}
                    disabled={uploadingFiles}
                    onChange={(e) => setUploadAllowDownload(e.target.checked)}
                    label={isFa ? 'اجازه دانلود' : 'Allow download'}
                  />
                  <label
                    className={`h-8 px-3 rounded-[var(--vr-radius-sm)] bg-[var(--vr-primary)] text-[var(--vr-primary-ink)] font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                      uploadingFiles ? 'opacity-50 pointer-events-none' : ''
                    }`}
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>{isFa ? 'انتخاب فایل‌ها' : 'Browse files'}</span>
                    <input
                      type="file"
                      multiple
                      accept=".pdf,application/pdf,image/png,image/jpeg,image/webp"
                      onChange={onUploadFileInput}
                      disabled={uploadingFiles}
                      className="sr-only"
                    />
                  </label>
                </div>
                {uploadingFiles && (
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px] text-[var(--vr-muted)] tabular-nums">
                      <span>{isFa ? 'در حال آپلود…' : 'Uploading files…'}</span>
                      <span>
                        {uploadProgress.completed}/{uploadProgress.total}
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-[var(--vr-surface)] overflow-hidden">
                      <div
                        className="h-full bg-[var(--vr-primary)] transition-all"
                        style={{
                          width: `${uploadProgress.total ? (uploadProgress.completed / uploadProgress.total) * 100 : 0}%`,
                        }}
                      />
                    </div>
                  </div>
                )}
                {fileError && <div className="text-[var(--vr-danger)] whitespace-pre-wrap text-[11px]">{fileError}</div>}
              </div>
            )}

            <div className="space-y-2">
              {assets.map((a) => (
                <div key={a.id} className="p-3 rounded-[var(--vr-radius-md)] vr-card-subtle flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold truncate text-[var(--vr-ink)]">{a.filename}</div>
                    <div className="text-[11px] text-[var(--vr-muted)] tabular-nums">
                      {a.visibility === 'private' ? (isFa ? 'خصوصی' : 'Private') : isFa ? 'عمومی' : 'Shared'} ·{' '}
                      {formatNumber(Math.round(a.sizeBytes / 1024), locale)} KB
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Button variant="primary" size="xs" onClick={() => void onOpenAsset(a)}>
                      {isFa ? 'نمایش' : 'Present'}
                    </Button>
                    {(a.allowDownload || isHostOrMod) && (
                      <Button
                        variant="secondary"
                        size="xs"
                        iconOnly
                        aria-label={isFa ? 'دانلود' : 'Download'}
                        onClick={() => void onDownloadAsset(a)}
                      >
                        <Download className="w-3.5 h-3.5" />
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* BREAKOUT ROOMS */}
        {sidePanel === 'breakouts' && (
          <div className="space-y-4 text-xs">
            {isHostOrMod && breakouts.length === 0 && (
              <form onSubmit={onCreateBreakouts} className="p-3 rounded-[var(--vr-radius-md)] vr-card-subtle space-y-2.5">
                <div className="font-bold text-[var(--vr-ink)]">{isFa ? 'ساخت گروه‌ها' : 'Create Breakout Rooms'}</div>
                <Textarea
                  rows={3}
                  value={breakoutNamesText}
                  onChange={(e) => setBreakoutNamesText(e.target.value)}
                />
                <Checkbox
                  checked={breakoutAutoAssign}
                  onChange={(e) => setBreakoutAutoAssign(e.target.checked)}
                  label={isFa ? 'تقسیم خودکار اعضا' : 'Auto-assign participants'}
                />
                <Button type="submit" variant="primary" size="sm" className="w-full">
                  {isFa ? 'ساخت گروه‌ها' : 'Open Breakout Rooms'}
                </Button>
              </form>
            )}

            {breakouts.map((b) => {
              const members = joinedParticipants.filter((p) => p.breakoutRoomId === b.id);
              return (
                <div key={b.id} className="p-3 rounded-[var(--vr-radius-md)] vr-card-subtle space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[var(--vr-ink)]">{b.name}</span>
                    {b.helpRequested && (
                      <StatusBadge tone="warning">{isFa ? 'درخواست کمک' : 'Help Requested'}</StatusBadge>
                    )}
                  </div>
                  <div className="text-[11px] text-[var(--vr-muted)]">
                    {members.map((m) => m.displayName).join('، ') || (isFa ? 'خالی' : 'Empty')}
                  </div>
                  {isHostOrMod && (
                    <Button variant="primary" size="xs" onClick={() => void onVisitBreakout(b.id)}>
                      {isFa ? 'ورود به گروه' : 'Visit Room'}
                    </Button>
                  )}
                </div>
              );
            })}

            {isHostOrMod && breakouts.length > 0 && (
              <div className="space-y-2.5 pt-2 border-t border-[var(--vr-border)]">
                <div className="flex items-center gap-1.5">
                  <Input
                    inputSize="sm"
                    value={broadcastText}
                    onChange={(e) => setBroadcastText(e.target.value)}
                    placeholder={isFa ? 'پیام به همه گروه‌ها…' : 'Broadcast to all breakouts…'}
                    className="flex-1"
                  />
                  <Button variant="primary" size="sm" onClick={() => void onBroadcastBreakouts()}>
                    {isFa ? 'ارسال' : 'Send'}
                  </Button>
                </div>
                <Button variant="destructive" size="sm" className="w-full" onClick={() => void onCloseBreakouts()}>
                  {isFa ? 'بستن همه گروه‌ها' : 'Close All Breakouts'}
                </Button>
              </div>
            )}
          </div>
        )}

        {/* AI ASSISTANT (CONSENT-GATED) */}
        {sidePanel === 'ai' && (
          <div className="space-y-4 text-xs">
            <div className="p-3.5 rounded-[var(--vr-radius-md)] vr-card-subtle space-y-2">
              <div className="font-bold flex items-center gap-1.5 text-[var(--vr-ink)]">
                <Sparkles className="w-4 h-4 text-[var(--vr-accent)]" />
                <span>{isFa ? 'خلاصه با اجازه میزبان' : 'Consent-Gated AI'}</span>
              </div>
              <p className="text-[11px] leading-relaxed text-[var(--vr-muted)]">{t.privacyConsentNote}</p>
              {isHostOrMod && (
                <Checkbox
                  checked={Boolean(session?.aiConsentEnabled)}
                  onChange={(e) => void onToggleAiConsent(e.target.checked)}
                  label={isFa ? 'روشن کردن هوش مصنوعی' : 'Enable AI for this session'}
                />
              )}
            </div>

            {session?.aiConsentEnabled && isHostOrMod && (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant={aiClipRecording ? 'destructive' : 'primary'}
                    size="xs"
                    disabled={aiBusy}
                    onClick={() => void onToggleAiAudioClip()}
                  >
                    {aiClipRecording
                      ? isFa
                        ? 'توقف و تبدیل به متن'
                        : 'Stop & Transcribe'
                      : isFa
                        ? 'ضبط صدا و متن'
                        : 'Record Speech Clip'}
                  </Button>

                  <label className="h-8 px-3 rounded-[var(--vr-radius-sm)] border border-[var(--vr-border-strong)] bg-[var(--vr-surface)] hover:bg-[var(--vr-surface-subtle)] inline-flex items-center font-semibold cursor-pointer">
                    <span>{isFa ? 'آپلود ویس' : 'Upload Audio'}</span>
                    <input type="file" accept="audio/*" onChange={onUploadAudioForTranscribe} className="sr-only" />
                  </label>
                </div>

                <Textarea
                  rows={2}
                  value={aiNotesOverride}
                  onChange={(e) => setAiNotesOverride(e.target.value)}
                  placeholder={isFa ? 'یادداشت اضافه (اختیاری)…' : 'Optional notes…'}
                />

                <Button
                  variant="primary"
                  size="sm"
                  loading={aiBusy}
                  className="w-full"
                  onClick={() => void onRunAiAnalysis()}
                >
                  {isFa ? 'خلاصه و نکته‌های مهم را بساز' : 'Generate Summary & Report'}
                </Button>

                {aiError && <AlertBanner tone="danger">{aiError}</AlertBanner>}
              </div>
            )}

            {aiArtifacts.map((art) => (
              <div key={art.id} className="p-3 rounded-[var(--vr-radius-md)] vr-card-subtle space-y-2">
                <div className="px-2 py-1 rounded-[var(--vr-radius-sm)] bg-[var(--vr-warning-soft)] text-[var(--vr-warning)] text-[11px] font-medium">
                  {t.aiMachineNotice}
                </div>
                {art.artifactType === 'transcript' && (
                  <div className="space-y-1">
                    <div className="font-bold text-[var(--vr-ink)]">{isFa ? 'متن گفتار' : 'Transcript'}</div>
                    <p className="leading-relaxed whitespace-pre-wrap text-[var(--vr-ink)]">
                      {String(art.contentJson['fullText'] || '')}
                    </p>
                  </div>
                )}
                {art.artifactType === 'summary' && (
                  <div className="space-y-2 text-[var(--vr-ink)]">
                    <div className="font-bold">{isFa ? 'خلاصه جلسه' : 'Summary'}</div>
                    <p className="leading-relaxed">{String(art.contentJson['overview'] || '')}</p>
                    {Array.isArray(art.contentJson['keyTopics']) && art.contentJson['keyTopics'].length > 0 && (
                      <div>
                        <strong>{isFa ? 'موضوعات:' : 'Key Topics:'}</strong>{' '}
                        {(art.contentJson['keyTopics'] as string[]).join(' · ')}
                      </div>
                    )}
                    {Array.isArray(art.contentJson['actionItems']) && art.contentJson['actionItems'].length > 0 && (
                      <div>
                        <strong>{isFa ? 'کارهای بعدی:' : 'Action Items:'}</strong>
                        <ul className="list-disc ps-4 mt-1">
                          {(art.contentJson['actionItems'] as string[]).map((a, i) => (
                            <li key={i}>{a}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {Boolean(art.contentJson['draftReport']) && (
                      <div className="p-2 rounded-[var(--vr-radius-sm)] bg-[var(--vr-surface)] border border-[var(--vr-border)] whitespace-pre-wrap">
                        {String(art.contentJson['draftReport'])}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </aside>
    </>
  );
};
