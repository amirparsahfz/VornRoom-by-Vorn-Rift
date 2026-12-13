export type LayoutPresetId =
  | 'presentation_focus'
  | 'speaker_focus'
  | 'gallery_view'
  | 'pdf_plus_participants'
  | 'compact_workspace';

export type WorkspaceZoneId = 'stage' | 'strip' | 'panel';

export type CustomizablePanelId =
  | 'participants'
  | 'chat'
  | 'qa'
  | 'polls'
  | 'files'
  | 'breakouts'
  | 'ai';

export interface PersonalRoomLayoutConfig {
  version: 1;
  preset: LayoutPresetId;
  zoneOrder: WorkspaceZoneId[];
  stripPlacement: 'bottom' | 'side';
  sidePanelWidthPx: number;
  stripSizePx: number;
  hiddenZones: {
    strip: boolean;
    panel: boolean;
  };
  mobilePanelOrder: CustomizablePanelId[];
}

export const LAYOUT_STORAGE_PREFIX = 'vornroom_layout_v1_';

export const MIN_SIDE_PANEL_WIDTH = 280;
export const MAX_SIDE_PANEL_WIDTH = 520;
export const MIN_STRIP_SIZE = 128;
export const MAX_STRIP_SIZE = 320;
export const MIN_STAGE_WIDTH = 320;

export const DEFAULT_PANEL_ORDER: CustomizablePanelId[] = [
  'participants',
  'chat',
  'qa',
  'polls',
  'files',
  'breakouts',
  'ai',
];

export const LAYOUT_PRESETS: Record<
  LayoutPresetId,
  {
    id: LayoutPresetId;
    labelFa: string;
    labelEn: string;
    descFa: string;
    descEn: string;
    videoMode: 'grid' | 'speaker';
    defaults: Omit<PersonalRoomLayoutConfig, 'version' | 'mobilePanelOrder'>;
  }
> = {
  presentation_focus: {
    id: 'presentation_focus',
    labelFa: 'تمرکز ارائه',
    labelEn: 'Presentation Focus',
    descFa: 'صحنه اصلی بزرگ و نوار افقی شرکت‌کنندگان',
    descEn: 'Dominant stage with compact bottom participant strip',
    videoMode: 'speaker',
    defaults: {
      preset: 'presentation_focus',
      zoneOrder: ['stage', 'strip', 'panel'],
      stripPlacement: 'bottom',
      sidePanelWidthPx: 336,
      stripSizePx: 148,
      hiddenZones: { strip: false, panel: false },
    },
  },
  speaker_focus: {
    id: 'speaker_focus',
    labelFa: 'تمرکز سخنران',
    labelEn: 'Speaker Focus',
    descFa: 'سخنران فعال در مرکز و نوار سایر اعضا',
    descEn: 'Active speaker spotlight with secondary participant strip',
    videoMode: 'speaker',
    defaults: {
      preset: 'speaker_focus',
      zoneOrder: ['stage', 'strip', 'panel'],
      stripPlacement: 'bottom',
      sidePanelWidthPx: 328,
      stripSizePx: 164,
      hiddenZones: { strip: false, panel: false },
    },
  },
  gallery_view: {
    id: 'gallery_view',
    labelFa: 'نمای گالری',
    labelEn: 'Gallery View',
    descFa: 'شبکه متعادل تصویر همه حاضران',
    descEn: 'Balanced video grid across the classroom stage',
    videoMode: 'grid',
    defaults: {
      preset: 'gallery_view',
      zoneOrder: ['stage', 'strip', 'panel'],
      stripPlacement: 'bottom',
      sidePanelWidthPx: 336,
      stripSizePx: 156,
      hiddenZones: { strip: false, panel: false },
    },
  },
  pdf_plus_participants: {
    id: 'pdf_plus_participants',
    labelFa: 'اسلاید + حاضران',
    labelEn: 'PDF + Participants',
    descFa: 'محتوای درسی کنار ستون عمودی شرکت‌کنندگان',
    descEn: 'Split stage with vertical participant rail alongside content',
    videoMode: 'speaker',
    defaults: {
      preset: 'pdf_plus_participants',
      zoneOrder: ['stage', 'strip', 'panel'],
      stripPlacement: 'side',
      sidePanelWidthPx: 320,
      stripSizePx: 224,
      hiddenZones: { strip: false, panel: false },
    },
  },
  compact_workspace: {
    id: 'compact_workspace',
    labelFa: 'فضای جمع‌وجور',
    labelEn: 'Compact Workspace',
    descFa: 'حداکثر فضا برای صحنه و پنهان‌سازی نوار حاشیه‌ای',
    descEn: 'Streamlined stage with collapsed strip and narrow drawer',
    videoMode: 'grid',
    defaults: {
      preset: 'compact_workspace',
      zoneOrder: ['stage', 'strip', 'panel'],
      stripPlacement: 'bottom',
      sidePanelWidthPx: 296,
      stripSizePx: 132,
      hiddenZones: { strip: true, panel: false },
    },
  },
};

export function createPresetLayoutConfig(preset: LayoutPresetId = 'gallery_view'): PersonalRoomLayoutConfig {
  const def = LAYOUT_PRESETS[preset] ?? LAYOUT_PRESETS.gallery_view;
  return {
    version: 1,
    ...def.defaults,
    zoneOrder: [...def.defaults.zoneOrder],
    hiddenZones: { ...def.defaults.hiddenZones },
    mobilePanelOrder: [...DEFAULT_PANEL_ORDER],
  };
}

function clampNumber(val: unknown, min: number, max: number, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function sanitizeZoneOrder(input: unknown, fallback: WorkspaceZoneId[]): WorkspaceZoneId[] {
  const valid: WorkspaceZoneId[] = ['stage', 'strip', 'panel'];
  if (!Array.isArray(input)) return [...fallback];
  const seen = new Set<WorkspaceZoneId>();
  const out: WorkspaceZoneId[] = [];
  for (const item of input) {
    if ((item === 'stage' || item === 'strip' || item === 'panel') && !seen.has(item)) {
      seen.add(item);
      out.push(item);
    }
  }
  for (const v of valid) {
    if (!seen.has(v)) out.push(v);
  }
  return out;
}

function sanitizePanelOrder(input: unknown): CustomizablePanelId[] {
  if (!Array.isArray(input)) return [...DEFAULT_PANEL_ORDER];
  const validSet = new Set<CustomizablePanelId>(DEFAULT_PANEL_ORDER);
  const seen = new Set<CustomizablePanelId>();
  const out: CustomizablePanelId[] = [];
  for (const item of input) {
    if (typeof item === 'string' && validSet.has(item as CustomizablePanelId) && !seen.has(item as CustomizablePanelId)) {
      seen.add(item as CustomizablePanelId);
      out.push(item as CustomizablePanelId);
    }
  }
  for (const d of DEFAULT_PANEL_ORDER) {
    if (!seen.has(d)) out.push(d);
  }
  return out;
}

export function validatePersonalLayoutConfig(raw: unknown): PersonalRoomLayoutConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return createPresetLayoutConfig('gallery_view');
  }
  const obj = raw as Record<string, unknown>;
  const presetRaw = obj['preset'];
  const preset: LayoutPresetId =
    typeof presetRaw === 'string' && presetRaw in LAYOUT_PRESETS
      ? (presetRaw as LayoutPresetId)
      : 'gallery_view';
  const base = createPresetLayoutConfig(preset);

  const hiddenRaw =
    obj['hiddenZones'] && typeof obj['hiddenZones'] === 'object' && !Array.isArray(obj['hiddenZones'])
      ? (obj['hiddenZones'] as Record<string, unknown>)
      : {};

  return {
    version: 1,
    preset,
    zoneOrder: sanitizeZoneOrder(obj['zoneOrder'], base.zoneOrder),
    stripPlacement: obj['stripPlacement'] === 'side' ? 'side' : obj['stripPlacement'] === 'bottom' ? 'bottom' : base.stripPlacement,
    sidePanelWidthPx: clampNumber(obj['sidePanelWidthPx'], MIN_SIDE_PANEL_WIDTH, MAX_SIDE_PANEL_WIDTH, base.sidePanelWidthPx),
    stripSizePx: clampNumber(obj['stripSizePx'], MIN_STRIP_SIZE, MAX_STRIP_SIZE, base.stripSizePx),
    hiddenZones: {
      strip: typeof hiddenRaw['strip'] === 'boolean' ? hiddenRaw['strip'] : base.hiddenZones.strip,
      panel: typeof hiddenRaw['panel'] === 'boolean' ? hiddenRaw['panel'] : base.hiddenZones.panel,
    },
    mobilePanelOrder: sanitizePanelOrder(obj['mobilePanelOrder']),
  };
}

export function getLayoutStorageKey(userScope: string | number | null | undefined): string {
  const safeScope = String(userScope || 'guest').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'guest';
  return `${LAYOUT_STORAGE_PREFIX}${safeScope}`;
}

export function loadPersonalLayoutConfig(userScope: string | number | null | undefined): PersonalRoomLayoutConfig {
  try {
    const rawText = localStorage.getItem(getLayoutStorageKey(userScope));
    if (!rawText) return createPresetLayoutConfig('gallery_view');
    const parsed: unknown = JSON.parse(rawText);
    return validatePersonalLayoutConfig(parsed);
  } catch {
    return createPresetLayoutConfig('gallery_view');
  }
}

export function savePersonalLayoutConfig(
  userScope: string | number | null | undefined,
  config: PersonalRoomLayoutConfig,
): PersonalRoomLayoutConfig {
  const validated = validatePersonalLayoutConfig(config);
  try {
    localStorage.setItem(getLayoutStorageKey(userScope), JSON.stringify(validated));
  } catch {
    // storage disabled or quota full
  }
  return validated;
}

export function clampWorkspaceWidths(
  containerWidth: number,
  desiredPanelWidth: number,
  desiredStripSideWidth: number,
  showPanel: boolean,
  showSideStrip: boolean,
): { panelWidth: number; stripSideWidth: number } {
  let panelW = showPanel ? clampNumber(desiredPanelWidth, MIN_SIDE_PANEL_WIDTH, MAX_SIDE_PANEL_WIDTH, 336) : 0;
  let stripW = showSideStrip ? clampNumber(desiredStripSideWidth, MIN_STRIP_SIZE, MAX_STRIP_SIZE, 220) : 0;
  const availableForExtras = Math.max(0, containerWidth - MIN_STAGE_WIDTH);

  if (panelW + stripW > availableForExtras) {
    const scale = availableForExtras > 0 ? availableForExtras / (panelW + stripW) : 0;
    if (showPanel) panelW = Math.max(240, Math.floor(panelW * scale));
    if (showSideStrip) stripW = Math.max(120, Math.floor(stripW * scale));
    if (panelW + stripW > availableForExtras && showSideStrip) {
      stripW = Math.max(0, availableForExtras - panelW);
    }
  }
  return { panelWidth: panelW, stripSideWidth: stripW };
}
