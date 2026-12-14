import React from 'react';
import { ArrowLeft, ArrowRight, Check, Eye, EyeOff, RotateCcw, Sliders } from 'lucide-react';
import {
  DEFAULT_PANEL_ORDER,
  LAYOUT_PRESETS,
  type CustomizablePanelId,
  type LayoutPresetId,
  type PersonalRoomLayoutConfig,
  type WorkspaceZoneId,
} from '../../lib/roomLayout.ts';
import { Button, Modal } from '../ui/index.ts';

interface PersonalLayoutEditorProps {
  open: boolean;
  onClose: () => void;
  locale: 'fa' | 'en';
  config: PersonalRoomLayoutConfig;
  customizeMode: boolean;
  onToggleCustomizeMode: () => void;
  onSelectPreset: (preset: LayoutPresetId) => void;
  onUpdateConfig: (updater: (prev: PersonalRoomLayoutConfig) => PersonalRoomLayoutConfig) => void;
  onResetLayout: () => void;
}

export const PersonalLayoutEditor: React.FC<PersonalLayoutEditorProps> = ({
  open,
  onClose,
  locale,
  config,
  customizeMode,
  onToggleCustomizeMode,
  onSelectPreset,
  onUpdateConfig,
  onResetLayout,
}) => {
  const isFa = locale === 'fa';

  const panelLabels: Record<CustomizablePanelId, string> = {
    participants: isFa ? 'افراد' : 'People',
    chat: isFa ? 'گفتگو' : 'Chat',
    qa: isFa ? 'پرسش و پاسخ' : 'Q&A',
    polls: isFa ? 'نظرسنجی' : 'Polls',
    files: isFa ? 'فایل‌ها' : 'Files',
    breakouts: isFa ? 'گروه‌ها' : 'Breakouts',
    ai: isFa ? 'هوش مصنوعی' : 'AI',
  };

  const zoneLabels: Record<WorkspaceZoneId, string> = {
    stage: isFa ? 'صحنه اصلی' : 'Main Stage',
    strip: isFa ? 'نوار حاضران' : 'Participant Strip',
    panel: isFa ? 'پنل کناری' : 'Side Panel',
  };

  const moveZone = (zone: WorkspaceZoneId, dir: -1 | 1) => {
    onUpdateConfig((prev) => {
      const idx = prev.zoneOrder.indexOf(zone);
      if (idx < 0) return prev;
      const targetIdx = idx + dir;
      if (targetIdx < 0 || targetIdx >= prev.zoneOrder.length) return prev;
      const nextOrder = [...prev.zoneOrder];
      [nextOrder[idx], nextOrder[targetIdx]] = [nextOrder[targetIdx], nextOrder[idx]];
      return { ...prev, zoneOrder: nextOrder };
    });
  };

  const moveMobilePanel = (panel: CustomizablePanelId, dir: -1 | 1) => {
    onUpdateConfig((prev) => {
      const idx = prev.mobilePanelOrder.indexOf(panel);
      if (idx < 0) return prev;
      const targetIdx = idx + dir;
      if (targetIdx < 0 || targetIdx >= prev.mobilePanelOrder.length) return prev;
      const nextOrder = [...prev.mobilePanelOrder];
      [nextOrder[idx], nextOrder[targetIdx]] = [nextOrder[targetIdx], nextOrder[idx]];
      return { ...prev, mobilePanelOrder: nextOrder };
    });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isFa ? 'شخصی‌سازی فضای جلسه (فقط روی دستگاه شما)' : 'Personal Workspace Layout (Local Only)'}
      size="md"
    >
      <div className="space-y-4 text-xs">
        <p className="text-[var(--meeting-muted,#A49BAA)] leading-relaxed">
          {isFa
            ? 'این چیدمان فقط برای نمای خود شما روی این دستگاه ذخیره می‌شود و روی تصویر مدرس، فایل‌های PDF یا سایر شرکت‌کنندگان تأثیری ندارد.'
            : 'Saved strictly on your browser for your personal view. Shared slides, annotations, and other participants remain unaffected.'}
        </p>

        {/* 5 Presets */}
        <div className="space-y-2">
          <div className="font-semibold text-[var(--meeting-text,#F5F1F6)]">
            {isFa ? 'الگوهای آماده چیدمان' : 'Layout Presets'}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {(Object.values(LAYOUT_PRESETS) as Array<(typeof LAYOUT_PRESETS)[LayoutPresetId]>).map((preset) => {
              const active = config.preset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => onSelectPreset(preset.id)}
                  className={`text-start min-h-[48px] p-3 rounded-[12px] border cursor-pointer transition-colors ${
                    active
                      ? 'bg-[var(--vornroom-plum,#7135A5)]/45 border-[var(--vornroom-primary,#A855F7)] text-white shadow-xs'
                      : 'bg-[var(--meeting-surface,#12101A)] border-[var(--meeting-border,rgba(187,165,204,0.14))] hover:border-white/25'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 font-semibold">
                    <span>{isFa ? preset.labelFa : preset.labelEn}</span>
                    {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                  </div>
                  <div className="text-[11px] opacity-80 mt-0.5">{isFa ? preset.descFa : preset.descEn}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Interactive Customize Mode & Strip Controls */}
        <div className="p-3 rounded-[10px] border border-[var(--meeting-border,rgba(245,241,246,0.09))] bg-[var(--meeting-surface,#17151D)] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-semibold">{isFa ? 'حالت ویرایش و کشیدن پنل‌ها' : 'Drag & Resize Customize Mode'}</div>
              <div className="text-[11px] text-[var(--meeting-muted,#A49BAA)]">
                {isFa ? 'تغییر اندازه و جابه‌جایی بخش‌ها با دستگیره‌های اختصاصی' : 'Use dedicated handles to swap regions or resize panels'}
              </div>
            </div>
            <Button
              variant={customizeMode ? 'primary' : 'secondary'}
              size="xs"
              leftIcon={<Sliders className="w-3.5 h-3.5" />}
              onClick={() => {
                onToggleCustomizeMode();
                onClose();
              }}
            >
              {customizeMode ? (isFa ? 'خروج از ویرایش' : 'Done Editing') : isFa ? 'شروع ویرایش' : 'Customize Layout'}
            </Button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-[var(--meeting-border,rgba(245,241,246,0.09))]">
            <button
              type="button"
              onClick={() =>
                onUpdateConfig((prev) => ({
                  ...prev,
                  stripPlacement: prev.stripPlacement === 'side' ? 'bottom' : 'side',
                }))
              }
              className="min-h-[44px] px-3 rounded-[10px] border border-[var(--meeting-border,rgba(187,165,204,0.14))] flex items-center justify-between cursor-pointer hover:bg-white/5"
            >
              <span>{isFa ? 'موقعیت نوار شرکت‌کنندگان' : 'Participant Strip Position'}</span>
              <span className="font-semibold text-[var(--meeting-lavender,#BBA5CC)]">
                {config.stripPlacement === 'side' ? (isFa ? 'کناری' : 'Side') : isFa ? 'پایین' : 'Bottom'}
              </span>
            </button>

            <button
              type="button"
              onClick={() =>
                onUpdateConfig((prev) => ({
                  ...prev,
                  hiddenZones: { ...prev.hiddenZones, strip: !prev.hiddenZones.strip },
                }))
              }
              className="min-h-[44px] px-3 rounded-[10px] border border-[var(--meeting-border,rgba(187,165,204,0.14))] flex items-center justify-between cursor-pointer hover:bg-white/5"
            >
              <span>{isFa ? 'نوار حاضران' : 'Participant Strip'}</span>
              <span className="inline-flex items-center gap-1 font-semibold">
                {config.hiddenZones.strip ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                <span>{config.hiddenZones.strip ? (isFa ? 'مخفی' : 'Hidden') : isFa ? 'نمایش' : 'Visible'}</span>
              </span>
            </button>
          </div>

          {/* Desktop Region Order */}
          <div className="space-y-1.5 pt-2 border-t border-[var(--meeting-border,rgba(245,241,246,0.09))]">
            <div className="font-medium text-[var(--meeting-muted,#A49BAA)]">
              {isFa ? 'ترتیب بخش‌های دسکتاپ' : 'Desktop Region Order'}
            </div>
            <div className="flex flex-wrap gap-2">
              {config.zoneOrder.map((zone, idx) => (
                <div
                  key={zone}
                  className="px-2.5 py-1.5 rounded-[8px] border border-[var(--meeting-border,rgba(245,241,246,0.14))] bg-[var(--meeting-bg,#101014)] inline-flex items-center gap-2"
                >
                  <span>{zoneLabels[zone]}</span>
                  <button
                    type="button"
                    disabled={idx === 0}
                    aria-label={`Move ${zone} earlier`}
                    onClick={() => moveZone(zone, -1)}
                    className="h-8 w-8 rounded-md hover:bg-white/10 disabled:opacity-30 cursor-pointer inline-flex items-center justify-center"
                  >
                    <ArrowLeft className={`w-3.5 h-3.5 ${isFa ? 'rotate-180' : ''}`} />
                  </button>
                  <button
                    type="button"
                    disabled={idx === config.zoneOrder.length - 1}
                    aria-label={`Move ${zone} later`}
                    onClick={() => moveZone(zone, 1)}
                    className="h-8 w-8 rounded-md hover:bg-white/10 disabled:opacity-30 cursor-pointer inline-flex items-center justify-center"
                  >
                    <ArrowRight className={`w-3.5 h-3.5 ${isFa ? 'rotate-180' : ''}`} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Simplified Mobile Panel Order */}
        <div className="p-3 rounded-[10px] border border-[var(--meeting-border,rgba(187,165,204,0.14))] bg-[var(--meeting-surface,#12101A)] space-y-2">
          <div className="font-semibold">{isFa ? 'ترتیب ابزارها در منو' : 'Drawer Tool Order'}</div>
          <div className="flex flex-wrap gap-1.5">
            {(config.mobilePanelOrder || DEFAULT_PANEL_ORDER).map((panelId, idx, arr) => (
              <div
                key={panelId}
                className="px-2 py-1 rounded-[8px] border border-[var(--meeting-border,rgba(187,165,204,0.16))] inline-flex items-center gap-1.5 bg-[var(--meeting-bg,#0B0910)]"
              >
                <span>{panelLabels[panelId]}</span>
                <button
                  type="button"
                  disabled={idx === 0}
                  aria-label={`Move ${panelId} earlier`}
                  onClick={() => moveMobilePanel(panelId, -1)}
                  className="h-7 w-7 rounded hover:bg-white/10 disabled:opacity-30 cursor-pointer inline-flex items-center justify-center"
                >
                  <ArrowLeft className={`w-3 h-3 ${isFa ? 'rotate-180' : ''}`} />
                </button>
                <button
                  type="button"
                  disabled={idx === arr.length - 1}
                  aria-label={`Move ${panelId} later`}
                  onClick={() => moveMobilePanel(panelId, 1)}
                  className="h-7 w-7 rounded hover:bg-white/10 disabled:opacity-30 cursor-pointer inline-flex items-center justify-center"
                >
                  <ArrowRight className={`w-3 h-3 ${isFa ? 'rotate-180' : ''}`} />
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between pt-2">
          <Button variant="secondary" size="sm" leftIcon={<RotateCcw className="w-3.5 h-3.5" />} onClick={onResetLayout}>
            {isFa ? 'بازنشانی به پیش‌فرض' : 'Reset to Default'}
          </Button>
          <Button variant="primary" size="sm" onClick={onClose}>
            {isFa ? 'تأیید' : 'Done'}
          </Button>
        </div>
      </div>
    </Modal>
  );
};
