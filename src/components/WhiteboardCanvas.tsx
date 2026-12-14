import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignLeft,
  AlignRight,
  ArrowRight,
  Check,
  Circle,
  Diamond,
  Download,
  Eraser,
  Grid,
  Highlighter,
  Image as ImageIcon,
  Minus,
  MousePointer,
  Pen,
  Plus,
  Redo2,
  Square,
  Trash2,
  Type,
  Undo2,
  X,
} from 'lucide-react';
import { formatNumber } from '../shared/i18n.ts';
import type { WhiteboardDraftState, WhiteboardLaserState, WhiteboardOp } from '../shared/types.ts';

type ToolType =
  | 'select'
  | 'pen'
  | 'highlighter'
  | 'eraser'
  | 'line'
  | 'arrow'
  | 'rect'
  | 'ellipse'
  | 'diamond'
  | 'text'
  | 'laser';

type GridMode = 'dots' | 'grid' | 'lined' | 'blank';

export interface BoardShape {
  objectId: string;
  tool: Exclude<ToolType, 'select' | 'eraser' | 'laser'>;
  color: string;
  strokeWidth: number;
  points?: { x: number; y: number }[];
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
  text?: string;
  fontSize?: number;
  textDir?: 'rtl' | 'ltr' | 'auto';
}

interface TextEditorState {
  editingObjectId: string | null;
  canvasX: number;
  canvasY: number;
  pctX: number;
  pctY: number;
  text: string;
  fontSize: number;
  textDir: 'rtl' | 'ltr' | 'auto';
}

interface WhiteboardCanvasProps {
  ops: WhiteboardOp[];
  canDraw: boolean;
  locale: 'fa' | 'en';
  authorKey: string;
  backdropImageUrl?: string | null;
  onEmitOp: (op: Omit<WhiteboardOp, 'seq'>) => void;
  onEmitDraft?: (pageIndex: number, objectId: string, shape: BoardShape | null) => void;
  onEmitLaser?: (pageIndex: number, x: number, y: number, active: boolean) => void;
  remoteDrafts?: Record<string, WhiteboardDraftState>;
  remoteLasers?: Record<string, WhiteboardLaserState>;
  syncedPageIndex?: number | null;
  onEmitPageChange?: (pageIndex: number) => void;
  onUploadBackdrop?: (file: File) => Promise<string | null>;
  documentAssetId?: string | null;
  pageCountOverride?: number | null;
  surfaceAspectRatio?: number | null;
  logicalWidth?: number;
  logicalHeight?: number;
  backdropOpacity?: number;
  canNavigatePages?: boolean;
  allowImageBackdrop?: boolean;
  onPageIndexChange?: (pageIndex: number) => void;
  controlledPageIndex?: number | null;
  hidePageControls?: boolean;
  explicitSurfaceSize?: { width: number; height: number } | null;
  viewportRef?: React.RefObject<HTMLDivElement | null>;
  onViewportScroll?: React.UIEventHandler<HTMLDivElement>;
  onViewportWheel?: React.WheelEventHandler<HTMLDivElement>;
  panMode?: boolean;
  canPan?: boolean;
}

const LOGICAL_W = 1280;
const LOGICAL_H = 720;
const COLORS = ['#2A152E', '#502D55', '#935073', '#C88A5B', '#16A34A', '#DC2626'];
const RTL_CHAR_REGEX = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

function resolveTextDirection(text: string, dir?: 'rtl' | 'ltr' | 'auto'): 'rtl' | 'ltr' {
  if (dir === 'rtl' || dir === 'ltr') return dir;
  return RTL_CHAR_REGEX.test(text) ? 'rtl' : 'ltr';
}

export const WhiteboardCanvas: React.FC<WhiteboardCanvasProps> = ({
  ops,
  canDraw,
  locale,
  authorKey,
  backdropImageUrl,
  onEmitOp,
  onEmitDraft,
  onEmitLaser,
  remoteDrafts = {},
  remoteLasers = {},
  syncedPageIndex,
  onEmitPageChange,
  onUploadBackdrop,
  documentAssetId = null,
  pageCountOverride = null,
  surfaceAspectRatio = null,
  logicalWidth = LOGICAL_W,
  logicalHeight = LOGICAL_H,
  backdropOpacity = 0.65,
  canNavigatePages = true,
  allowImageBackdrop = true,
  onPageIndexChange,
  controlledPageIndex = null,
  hidePageControls = false,
  explicitSurfaceSize = null,
  viewportRef,
  onViewportScroll,
  onViewportWheel,
  panMode = false,
  canPan = true,
}) => {
  const isFa = locale === 'fa';
  const staticCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const internalSurfaceContainerRef = useRef<HTMLDivElement | null>(null);
  const surfaceContainerRef = viewportRef ?? internalSurfaceContainerRef;
  const backdropImageRef = useRef<HTMLImageElement | null>(null);
  const [surfaceSize, setSurfaceSize] = useState({ width: 0, height: 0 });
  const textInputRef = useRef<HTMLTextAreaElement | null>(null);

  const [internalPageIndex, setInternalPageIndex] = useState(0);
  const [pageCount, setPageCount] = useState(pageCountOverride ?? 4);
  const [followHostPage, setFollowHostPage] = useState(true);
  const pageIndex =
    typeof controlledPageIndex === 'number'
      ? Math.max(0, Math.min(pageCount - 1, Math.trunc(controlledPageIndex)))
      : internalPageIndex;
  const [tool, setTool] = useState<ToolType>('pen');
  const [color, setColor] = useState('#502D55');
  const [strokeWidth, setStrokeWidth] = useState(3);
  const [fontSize, setFontSize] = useState(24);
  const [defaultTextDir, setDefaultTextDir] = useState<'rtl' | 'ltr' | 'auto'>('auto');
  const [localRedoStack, setLocalRedoStack] = useState<{ pageIndex: number; shape: BoardShape }[]>([]);
  const [laserPoint, setLaserPoint] = useState<{ x: number; y: number } | null>(null);
  const [draftShape, setDraftShape] = useState<BoardShape | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [textEditor, setTextEditor] = useState<TextEditorState | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [uploadingBackdrop, setUploadingBackdrop] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const [spacePanHeld, setSpacePanHeld] = useState(false);

  const dragStartRef = useRef<{ x: number; y: number; orig?: BoardShape } | null>(null);
  const panDragRef = useRef<{ startX: number; startY: number; scrollLeft: number; scrollTop: number } | null>(null);
  const erasingPointerRef = useRef(false);
  const erasedIdsRef = useRef<Set<string>>(new Set());
  const lastDraftEmitRef = useRef(0);
  const lastLaserEmitRef = useRef(0);
  const [localBackdropUrl, setLocalBackdropUrl] = useState<string | null>(null);
  const [fontsLoadedTick, setFontsLoadedTick] = useState(0);
  const canvasWidth = Math.max(320, Math.round(logicalWidth));
  const canvasHeight = Math.max(240, Math.round(logicalHeight));

  useEffect(() => {
    if (typeof pageCountOverride === 'number' && Number.isFinite(pageCountOverride)) {
      const safeCount = Math.max(1, Math.min(500, Math.trunc(pageCountOverride)));
      setPageCount(safeCount);
      setInternalPageIndex((current) => Math.min(current, safeCount - 1));
    }
  }, [pageCountOverride]);

  useEffect(() => {
    setSelectedId(null);
    setTextEditor(null);
    setConfirmClear(false);
    setDraftShape(null);
    dragStartRef.current = null;
    setLaserPoint(null);
  }, [controlledPageIndex]);

  useEffect(() => {
    const host = surfaceContainerRef.current;
    if (!host) return;
    const update = () => {
      const rect = host.getBoundingClientRect();
      let width = Math.max(1, rect.width - 16);
      let height = Math.max(1, rect.height - 16);
      if (surfaceAspectRatio && Number.isFinite(surfaceAspectRatio) && surfaceAspectRatio > 0) {
        if (width / height > surfaceAspectRatio) width = height * surfaceAspectRatio;
        else height = width / surfaceAspectRatio;
      }
      setSurfaceSize((previous) =>
        Math.abs(previous.width - width) < 1 && Math.abs(previous.height - height) < 1
          ? previous
          : { width, height },
      );
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(host);
    return () => observer.disconnect();
  }, [surfaceAspectRatio]);

  // Re-render once custom Persian Vazirmatn font finishes loading
  useEffect(() => {
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(() => setFontsLoadedTick((t) => t + 1));
    }
  }, []);

  // Follow presenter page changes when enabled (only in uncontrolled mode)
  useEffect(() => {
    if (typeof controlledPageIndex === 'number') return;
    if (typeof syncedPageIndex === 'number' && followHostPage) {
      const nextPage = Math.max(0, Math.min(pageCount - 1, Math.trunc(syncedPageIndex)));
      setInternalPageIndex(nextPage);
      onPageIndexChange?.(nextPage);
      if (pageCountOverride == null && nextPage + 1 > pageCount) setPageCount(Math.min(10, nextPage + 1));
    }
  }, [controlledPageIndex, syncedPageIndex, followHostPage, pageCount, pageCountOverride, onPageIndexChange]);

  // Expand the ordinary whiteboard only. PDF page counts come from PDF.js.
  useEffect(() => {
    if (pageCountOverride != null) return;
    const maxOpPage = ops
      .filter((op) => (op.documentAssetId ?? null) === (documentAssetId ?? null))
      .reduce((max, operation) => Math.max(max, operation.pageIndex), 0);
    if (maxOpPage + 1 > pageCount) setPageCount(Math.min(10, maxOpPage + 1));
  }, [ops, pageCount, pageCountOverride, documentAssetId]);

  // Auto-focus inline Persian text editor when opened
  useEffect(() => {
    if (textEditor) {
      window.setTimeout(() => textInputRef.current?.focus(), 20);
    }
  }, [textEditor]);

  // Reconstruct deterministic page state from ordered server ops
  const { shapes, resolvedGrid, syncedBackdrop } = useMemo(() => {
    const map = new Map<string, BoardShape>();
    let gMode: GridMode = 'dots';
    let bUrl: string | null = null;

    const pageOps = ops
      .filter((o) => o.pageIndex === pageIndex && (o.documentAssetId ?? null) === (documentAssetId ?? null))
      .sort((a, b) => a.seq - b.seq);

    for (const op of pageOps) {
      if (op.opType === 'clear_page') {
        map.clear();
      } else if (op.opType === 'set_grid') {
        const g = op.payload['grid'] as GridMode | undefined;
        if (g) gMode = g;
      } else if (op.opType === 'set_backdrop') {
        const url = op.payload['url'] as string | null | undefined;
        bUrl = url || null;
      } else if (op.opType === 'delete') {
        map.delete(op.objectId);
      } else if (op.opType === 'add' || op.opType === 'update') {
        const shape = op.payload as unknown as BoardShape;
        if (shape && shape.tool) {
          map.set(op.objectId, { ...shape, objectId: op.objectId });
        }
      }
    }
    return { shapes: Array.from(map.values()), resolvedGrid: gMode, syncedBackdrop: bUrl };
  }, [ops, pageIndex, documentAssetId]);

  const effectiveBackdrop = syncedBackdrop || localBackdropUrl || backdropImageUrl || null;

  const getTextMetricsBox = useCallback((ctx: CanvasRenderingContext2D, s: BoardShape) => {
    const size = s.fontSize || Math.max(18, s.strokeWidth * 6);
    const lines = (s.text || '').split('\n');
    const dir = resolveTextDirection(s.text || '', s.textDir);
    ctx.save();
    ctx.font = `600 ${size}px Vazirmatn, "Plus Jakarta Sans", sans-serif`;
    let maxW = 60;
    for (const line of lines) {
      const m = ctx.measureText(line || ' ');
      if (m.width > maxW) maxW = m.width;
    }
    ctx.restore();
    const lineHeight = size * 1.45;
    const totalH = Math.max(lineHeight, lines.length * lineHeight);
    const anchorX = s.x1 ?? 0;
    const anchorY = s.y1 ?? 0;
    const leftX = dir === 'rtl' ? anchorX - maxW : anchorX;
    return { x: leftX, y: anchorY, width: maxW, height: totalH, dir, size, lineHeight };
  }, []);

  const drawShapeOnCtx = useCallback(
    (ctx: CanvasRenderingContext2D, s: BoardShape, isRemotePreview = false) => {
      ctx.save();
      ctx.strokeStyle = s.color;
      ctx.fillStyle = s.color;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = s.tool === 'highlighter' ? s.strokeWidth * 4.5 : s.strokeWidth;
      ctx.globalAlpha = s.tool === 'highlighter' ? 0.34 : isRemotePreview ? 0.8 : 1;

      if ((s.tool === 'pen' || s.tool === 'highlighter') && s.points && s.points.length > 0) {
        ctx.beginPath();
        if (s.points.length === 1) {
          ctx.arc(s.points[0].x, s.points[0].y, Math.max(1.5, ctx.lineWidth / 2), 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.moveTo(s.points[0].x, s.points[0].y);
          for (let i = 1; i < s.points.length - 1; i++) {
            const midX = (s.points[i].x + s.points[i + 1].x) / 2;
            const midY = (s.points[i].y + s.points[i + 1].y) / 2;
            ctx.quadraticCurveTo(s.points[i].x, s.points[i].y, midX, midY);
          }
          const last = s.points[s.points.length - 1];
          ctx.lineTo(last.x, last.y);
          ctx.stroke();
        }
      } else if (s.tool === 'line' && s.x1 !== undefined && s.y1 !== undefined && s.x2 !== undefined && s.y2 !== undefined) {
        ctx.beginPath();
        ctx.moveTo(s.x1, s.y1);
        ctx.lineTo(s.x2, s.y2);
        ctx.stroke();
      } else if (s.tool === 'arrow' && s.x1 !== undefined && s.y1 !== undefined && s.x2 !== undefined && s.y2 !== undefined) {
        ctx.beginPath();
        ctx.moveTo(s.x1, s.y1);
        ctx.lineTo(s.x2, s.y2);
        ctx.stroke();
        const angle = Math.atan2(s.y2 - s.y1, s.x2 - s.x1);
        const head = 13 + s.strokeWidth;
        ctx.beginPath();
        ctx.moveTo(s.x2, s.y2);
        ctx.lineTo(s.x2 - head * Math.cos(angle - Math.PI / 6), s.y2 - head * Math.sin(angle - Math.PI / 6));
        ctx.moveTo(s.x2, s.y2);
        ctx.lineTo(s.x2 - head * Math.cos(angle + Math.PI / 6), s.y2 - head * Math.sin(angle + Math.PI / 6));
        ctx.stroke();
      } else if (s.tool === 'rect' && s.x1 !== undefined && s.y1 !== undefined && s.x2 !== undefined && s.y2 !== undefined) {
        ctx.strokeRect(s.x1, s.y1, s.x2 - s.x1, s.y2 - s.y1);
      } else if (s.tool === 'ellipse' && s.x1 !== undefined && s.y1 !== undefined && s.x2 !== undefined && s.y2 !== undefined) {
        const cx = (s.x1 + s.x2) / 2;
        const cy = (s.y1 + s.y2) / 2;
        const rx = Math.abs(s.x2 - s.x1) / 2;
        const ry = Math.abs(s.y2 - s.y1) / 2;
        ctx.beginPath();
        ctx.ellipse(cx, cy, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
        ctx.stroke();
      } else if (s.tool === 'diamond' && s.x1 !== undefined && s.y1 !== undefined && s.x2 !== undefined && s.y2 !== undefined) {
        const cx = (s.x1 + s.x2) / 2;
        const cy = (s.y1 + s.y2) / 2;
        ctx.beginPath();
        ctx.moveTo(cx, s.y1);
        ctx.lineTo(s.x2, cy);
        ctx.lineTo(cx, s.y2);
        ctx.lineTo(s.x1, cy);
        ctx.closePath();
        ctx.stroke();
      } else if (s.tool === 'text' && s.text && s.x1 !== undefined && s.y1 !== undefined) {
        const size = s.fontSize || Math.max(18, s.strokeWidth * 6);
        const dir = resolveTextDirection(s.text, s.textDir);
        const lineHeight = size * 1.45;
        ctx.font = `600 ${size}px Vazirmatn, "Plus Jakarta Sans", sans-serif`;
        ctx.textBaseline = 'top';
        ctx.direction = dir;
        ctx.textAlign = dir === 'rtl' ? 'right' : 'left';
        const lines = s.text.split('\n');
        lines.forEach((line, idx) => {
          ctx.fillText(line, s.x1!, s.y1! + idx * lineHeight);
        });
      }
      ctx.restore();
    },
    [],
  );

  const draggedOrigId = draftShape && dragStartRef.current?.orig ? dragStartRef.current.orig.objectId : null;

  // Static Cached Canvas Layer: Wash, Grid, and Committed Shapes
  useEffect(() => {
    const canvas = staticCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = canvas.width;
    const H = canvas.height;
    ctx.clearRect(0, 0, W, H);

    // PDF pages are rendered underneath this transparent annotation layer.
    // Ordinary whiteboard backdrops retain the subtle wash used by the board.
    if (!effectiveBackdrop) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, W, H);
    } else if (!(documentAssetId && backdropImageUrl)) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
      ctx.fillRect(0, 0, W, H);
    }

    if (resolvedGrid === 'grid') {
      ctx.strokeStyle = 'rgba(147, 80, 115, 0.14)';
      ctx.lineWidth = 1;
      for (let x = 0; x < W; x += 32) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, H);
        ctx.stroke();
      }
      for (let y = 0; y < H; y += 32) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(W, y);
        ctx.stroke();
      }
    } else if (resolvedGrid === 'lined') {
      ctx.strokeStyle = 'rgba(147, 80, 115, 0.18)';
      ctx.lineWidth = 1;
      for (let y = 48; y < H; y += 38) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(W, y);
        ctx.stroke();
      }
    } else if (resolvedGrid === 'dots') {
      ctx.fillStyle = 'rgba(80, 45, 85, 0.18)';
      for (let x = 24; x < W; x += 28) {
        for (let y = 24; y < H; y += 28) {
          ctx.beginPath();
          ctx.arc(x, y, 1.3, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    for (const s of shapes) {
      if (draggedOrigId === s.objectId) continue;
      drawShapeOnCtx(ctx, s, false);
    }
  }, [
    shapes,
    draggedOrigId,
    resolvedGrid,
    pageIndex,
    documentAssetId,
    backdropImageUrl,
    effectiveBackdrop,
    fontsLoadedTick,
    drawShapeOnCtx,
  ]);

  // Interactive Overlay Layer: Active Drafts, Selection Box, Remote Drafts, Laser Pointers
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = canvas.width;
    const H = canvas.height;
    ctx.clearRect(0, 0, W, H);

    // Remote real-time in-flight drafts
    for (const d of Object.values(remoteDrafts)) {
      if (d.pageIndex === pageIndex && (d.documentAssetId ?? null) === (documentAssetId ?? null) && d.shape) {
        drawShapeOnCtx(ctx, d.shape as unknown as BoardShape, true);
      }
    }

    if (draftShape) {
      drawShapeOnCtx(ctx, draftShape, false);
    }

    // Selection bounding box for selected committed or dragged shape
    const selectedShape =
      draftShape && draftShape.objectId === selectedId
        ? draftShape
        : selectedId
          ? shapes.find((s) => s.objectId === selectedId)
          : undefined;
    if (selectedShape) {
      ctx.save();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = '#935073';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 4]);
      if (selectedShape.tool === 'text') {
        const box = getTextMetricsBox(ctx, selectedShape);
        ctx.strokeRect(box.x - 8, box.y - 6, box.width + 16, box.height + 12);
      } else {
        const bx = selectedShape.points
          ? Math.min(...selectedShape.points.map((p) => p.x))
          : Math.min(selectedShape.x1 ?? 0, selectedShape.x2 ?? selectedShape.x1 ?? 0);
        const by = selectedShape.points
          ? Math.min(...selectedShape.points.map((p) => p.y))
          : Math.min(selectedShape.y1 ?? 0, selectedShape.y2 ?? selectedShape.y1 ?? 0);
        const bw = selectedShape.points
          ? Math.max(24, Math.max(...selectedShape.points.map((p) => p.x)) - bx)
          : Math.max(24, Math.abs((selectedShape.x2 ?? (selectedShape.x1 ?? 0) + 60) - (selectedShape.x1 ?? 0)));
        const bh = selectedShape.points
          ? Math.max(24, Math.max(...selectedShape.points.map((p) => p.y)) - by)
          : Math.max(24, Math.abs((selectedShape.y2 ?? (selectedShape.y1 ?? 0) + 28) - (selectedShape.y1 ?? 0)));
        ctx.strokeRect(bx - 6, by - 6, bw + 12, bh + 12);
      }
      ctx.restore();
    }

    // Local laser pointer
    if (laserPoint) {
      ctx.save();
      ctx.fillStyle = '#EF4444';
      ctx.beginPath();
      ctx.arc(laserPoint.x, laserPoint.y, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(239, 68, 68, 0.35)';
      ctx.lineWidth = 7;
      ctx.stroke();
      ctx.restore();
    }

    // Remote laser pointers synced from instructor / collaborators
    for (const rl of Object.values(remoteLasers)) {
      if (!rl.active || rl.pageIndex !== pageIndex || (rl.documentAssetId ?? null) !== (documentAssetId ?? null)) continue;
      ctx.save();
      ctx.fillStyle = '#EF4444';
      ctx.beginPath();
      ctx.arc(rl.x, rl.y, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(239, 68, 68, 0.35)';
      ctx.lineWidth = 7;
      ctx.stroke();
      ctx.font = '600 12px Vazirmatn, "Plus Jakarta Sans", sans-serif';
      const label = rl.displayName;
      const metrics = ctx.measureText(label);
      ctx.fillStyle = 'rgba(37, 41, 65, 0.85)';
      ctx.fillRect(rl.x + 12, rl.y - 12, metrics.width + 14, 22);
      ctx.fillStyle = '#FFFFFF';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      ctx.direction = 'ltr';
      ctx.fillText(label, rl.x + 19, rl.y - 1);
      ctx.restore();
    }
  }, [
    shapes,
    draftShape,
    selectedId,
    laserPoint,
    remoteDrafts,
    remoteLasers,
    pageIndex,
    documentAssetId,
    getTextMetricsBox,
    drawShapeOnCtx,
  ]);

  const getCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
      pctX: Math.min(82, Math.max(4, ((e.clientX - rect.left) / rect.width) * 100)),
      pctY: Math.min(78, Math.max(4, ((e.clientY - rect.top) / rect.height) * 100)),
    };
  };

  const hitTestShape = useCallback(
    (x: number, y: number): BoardShape | undefined => {
      const ctx = canvasRef.current?.getContext('2d');
      for (let i = shapes.length - 1; i >= 0; i--) {
        const s = shapes[i];
        if (s.tool === 'text' && ctx) {
          const box = getTextMetricsBox(ctx, s);
          if (x >= box.x - 10 && x <= box.x + box.width + 10 && y >= box.y - 8 && y <= box.y + box.height + 8) {
            return s;
          }
        } else if (s.points) {
          if (s.points.some((p) => Math.hypot(p.x - x, p.y - y) < 16)) return s;
        } else {
          const minX = Math.min(s.x1 ?? 0, s.x2 ?? (s.x1 ?? 0) + 80) - 12;
          const maxX = Math.max(s.x1 ?? 0, s.x2 ?? (s.x1 ?? 0) + 80) + 12;
          const minY = Math.min(s.y1 ?? 0, s.y2 ?? (s.y1 ?? 0) + 32) - 12;
          const maxY = Math.max(s.y1 ?? 0, s.y2 ?? (s.y1 ?? 0) + 32) + 12;
          if (x >= minX && x <= maxX && y >= minY && y <= maxY) return s;
        }
      }
      return undefined;
    },
    [shapes, getTextMetricsBox],
  );

  const emitThrottledDraft = (shape: BoardShape | null, objectId: string) => {
    if (!onEmitDraft) return;
    const now = Date.now();
    if (shape === null || now - lastDraftEmitRef.current > 45) {
      lastDraftEmitRef.current = now;
      onEmitDraft(pageIndex, objectId, shape);
    }
  };

  const emitThrottledLaser = (x: number, y: number, active: boolean) => {
    if (!onEmitLaser) return;
    const now = Date.now();
    if (!active || now - lastLaserEmitRef.current > 40) {
      lastLaserEmitRef.current = now;
      onEmitLaser(pageIndex, x, y, active);
    }
  };

  const openTextEditorAt = (
    canvasX: number,
    canvasY: number,
    pctX: number,
    pctY: number,
    existing?: BoardShape,
  ) => {
    setTextEditor({
      editingObjectId: existing?.objectId ?? null,
      canvasX: existing?.x1 ?? canvasX,
      canvasY: existing?.y1 ?? canvasY,
      pctX: Math.min(62, Math.max(3, pctX)),
      pctY: Math.min(64, Math.max(3, pctY)),
      text: existing?.text || '',
      fontSize: existing?.fontSize || fontSize,
      textDir: existing?.textDir || defaultTextDir,
    });
  };

  const commitTextEditor = () => {
    if (!textEditor) return;
    const cleaned = textEditor.text.trimEnd();
    if (!cleaned.trim()) {
      setTextEditor(null);
      return;
    }

    if (textEditor.editingObjectId) {
      const orig = shapes.find((s) => s.objectId === textEditor.editingObjectId);
      const updated: BoardShape = {
        ...(orig || {
          objectId: textEditor.editingObjectId,
          tool: 'text',
          color,
          strokeWidth,
          x1: textEditor.canvasX,
          y1: textEditor.canvasY,
        }),
        tool: 'text',
        color: orig?.color || color,
        text: cleaned,
        fontSize: textEditor.fontSize,
        textDir: textEditor.textDir,
      };
      onEmitOp({
        pageIndex,
        objectId: updated.objectId,
        opType: 'update',
        authorKey,
        payload: updated as unknown as Record<string, unknown>,
      });
    } else {
      const objectId = `wb-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      onEmitOp({
        pageIndex,
        objectId,
        opType: 'add',
        authorKey,
        payload: {
          objectId,
          tool: 'text',
          color,
          strokeWidth,
          x1: textEditor.canvasX,
          y1: textEditor.canvasY,
          text: cleaned,
          fontSize: textEditor.fontSize,
          textDir: textEditor.textDir,
        },
      });
    }
    setTextEditor(null);
  };

  const shouldPanWithPointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!explicitSurfaceSize || !canPan) return false;
    if (e.button === 1 || spacePanHeld || panMode) return true;
    if (!canDraw) return true;
    return false;
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (shouldPanWithPointer(e)) {
      const vp = surfaceContainerRef.current;
      if (vp) {
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Ignore
        }
        panDragRef.current = {
          startX: e.clientX,
          startY: e.clientY,
          scrollLeft: vp.scrollLeft,
          scrollTop: vp.scrollTop,
        };
        setIsPanning(true);
      }
      return;
    }

    const pt = getCoords(e);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture is unavailable
    }
    if (tool === 'laser') {
      if (!canDraw) return;
      setLaserPoint({ x: pt.x, y: pt.y });
      emitThrottledLaser(pt.x, pt.y, true);
      return;
    }
    if (!canDraw) return;

    if (tool === 'eraser') {
      erasingPointerRef.current = true;
      erasedIdsRef.current.clear();
      const hit = hitTestShape(pt.x, pt.y);
      if (hit) {
        erasedIdsRef.current.add(hit.objectId);
        onEmitOp({
          pageIndex,
          objectId: hit.objectId,
          opType: 'delete',
          authorKey,
          payload: {},
        });
      }
      return;
    }

    if (tool === 'select') {
      const hit = hitTestShape(pt.x, pt.y);
      setSelectedId(hit?.objectId ?? null);
      if (hit) {
        dragStartRef.current = { x: pt.x, y: pt.y, orig: hit };
      }
      return;
    }

    if (tool === 'text') {
      const hit = hitTestShape(pt.x, pt.y);
      if (hit && hit.tool === 'text') {
        openTextEditorAt(pt.x, pt.y, pt.pctX, pt.pctY, hit);
      } else {
        openTextEditorAt(pt.x, pt.y, pt.pctX, pt.pctY);
      }
      return;
    }

    setTextEditor(null);
    const objectId = `wb-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    if (tool === 'pen' || tool === 'highlighter') {
      const initial: BoardShape = {
        objectId,
        tool,
        color,
        strokeWidth,
        points: [{ x: pt.x, y: pt.y }],
      };
      setDraftShape(initial);
      emitThrottledDraft(initial, objectId);
    } else {
      const initial: BoardShape = {
        objectId,
        tool,
        color,
        strokeWidth,
        x1: pt.x,
        y1: pt.y,
        x2: pt.x,
        y2: pt.y,
      };
      setDraftShape(initial);
      emitThrottledDraft(initial, objectId);
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (panDragRef.current) {
      const vp = surfaceContainerRef.current;
      if (vp) {
        vp.scrollLeft = panDragRef.current.scrollLeft - (e.clientX - panDragRef.current.startX);
        vp.scrollTop = panDragRef.current.scrollTop - (e.clientY - panDragRef.current.startY);
      }
      return;
    }
    const pt = getCoords(e);
    if (tool === 'laser' && canDraw && e.buttons === 1) {
      setLaserPoint({ x: pt.x, y: pt.y });
      emitThrottledLaser(pt.x, pt.y, true);
      return;
    }
    if (tool === 'eraser' && erasingPointerRef.current && e.buttons === 1) {
      const hit = hitTestShape(pt.x, pt.y);
      if (hit && !erasedIdsRef.current.has(hit.objectId)) {
        erasedIdsRef.current.add(hit.objectId);
        onEmitOp({
          pageIndex,
          objectId: hit.objectId,
          opType: 'delete',
          authorKey,
          payload: {},
        });
      }
      return;
    }
    if (tool === 'select' && dragStartRef.current?.orig && e.buttons === 1) {
      const dx = pt.x - dragStartRef.current.x;
      const dy = pt.y - dragStartRef.current.y;
      const orig = dragStartRef.current.orig;
      const moved: BoardShape = {
        ...orig,
        points: orig.points?.map((p) => ({ x: p.x + dx, y: p.y + dy })),
        x1: orig.x1 !== undefined ? orig.x1 + dx : undefined,
        y1: orig.y1 !== undefined ? orig.y1 + dy : undefined,
        x2: orig.x2 !== undefined ? orig.x2 + dx : undefined,
        y2: orig.y2 !== undefined ? orig.y2 + dy : undefined,
      };
      setDraftShape(moved);
      emitThrottledDraft(moved, moved.objectId);
      return;
    }
    if (!draftShape) return;
    if (draftShape.tool === 'pen' || draftShape.tool === 'highlighter') {
      const next: BoardShape = {
        ...draftShape,
        points: [...(draftShape.points || []), { x: pt.x, y: pt.y }],
      };
      setDraftShape(next);
      emitThrottledDraft(next, next.objectId);
    } else {
      const next: BoardShape = { ...draftShape, x2: pt.x, y2: pt.y };
      setDraftShape(next);
      emitThrottledDraft(next, next.objectId);
    }
  };

  const onPointerUp = (e?: React.PointerEvent<HTMLCanvasElement>) => {
    if (e) {
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore
      }
    }
    if (panDragRef.current) {
      panDragRef.current = null;
      setIsPanning(false);
      return;
    }
    if (tool === 'laser') {
      if (canDraw) {
        setLaserPoint(null);
        emitThrottledLaser(0, 0, false);
      }
      return;
    }
    if (tool === 'eraser') {
      erasingPointerRef.current = false;
      erasedIdsRef.current.clear();
      return;
    }
    if (tool === 'select' && dragStartRef.current?.orig && draftShape) {
      onEmitDraft?.(pageIndex, draftShape.objectId, null);
      onEmitOp({
        pageIndex,
        objectId: draftShape.objectId,
        opType: 'update',
        authorKey,
        payload: draftShape as unknown as Record<string, unknown>,
      });
      dragStartRef.current = null;
      setDraftShape(null);
      return;
    }
    dragStartRef.current = null;
    if (!draftShape) return;
    setLocalRedoStack((prev) => prev.filter((item) => item.pageIndex !== pageIndex));
    onEmitDraft?.(pageIndex, draftShape.objectId, null);
    onEmitOp({
      pageIndex,
      objectId: draftShape.objectId,
      opType: 'add',
      authorKey,
      payload: draftShape as unknown as Record<string, unknown>,
    });
    setDraftShape(null);
  };

  const onDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!canDraw || (canPan && (panMode || spacePanHeld))) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
    const y = ((e.clientY - rect.top) / rect.height) * canvas.height;
    const pctX = Math.min(82, Math.max(4, ((e.clientX - rect.left) / rect.width) * 100));
    const pctY = Math.min(78, Math.max(4, ((e.clientY - rect.top) / rect.height) * 100));
    const hit = hitTestShape(x, y);
    if (hit && hit.tool === 'text') {
      openTextEditorAt(x, y, pctX, pctY, hit);
    }
  };

  const handleUndo = useCallback(() => {
    if (!canDraw || shapes.length === 0) return;
    const last = shapes[shapes.length - 1];
    setLocalRedoStack((prev) => [...prev, { pageIndex, shape: last }]);
    onEmitOp({
      pageIndex,
      objectId: last.objectId,
      opType: 'delete',
      authorKey,
      payload: {},
    });
  }, [canDraw, shapes, pageIndex, authorKey, onEmitOp]);

  const pageRedoCount = useMemo(
    () => localRedoStack.filter((entry) => entry.pageIndex === pageIndex).length,
    [localRedoStack, pageIndex],
  );

  const handleRedo = useCallback(() => {
    if (!canDraw) return;
    let targetIdx = -1;
    for (let i = localRedoStack.length - 1; i >= 0; i -= 1) {
      if (localRedoStack[i].pageIndex === pageIndex) {
        targetIdx = i;
        break;
      }
    }
    if (targetIdx < 0) return;
    const entry = localRedoStack[targetIdx];
    setLocalRedoStack((prev) => prev.filter((_, idx) => idx !== targetIdx));
    onEmitOp({
      pageIndex,
      objectId: entry.shape.objectId,
      opType: 'add',
      authorKey,
      payload: entry.shape as unknown as Record<string, unknown>,
    });
  }, [canDraw, localRedoStack, pageIndex, authorKey, onEmitOp]);

  const handleDeleteSelected = useCallback(() => {
    if (!canDraw || !selectedId) return;
    onEmitOp({
      pageIndex,
      objectId: selectedId,
      opType: 'delete',
      authorKey,
      payload: {},
    });
    setSelectedId(null);
  }, [canDraw, selectedId, pageIndex, authorKey, onEmitOp]);

  const handleClear = () => {
    if (!canDraw) return;
    onEmitOp({
      pageIndex,
      objectId: 'page',
      opType: 'clear_page',
      authorKey,
      payload: {},
    });
    setSelectedId(null);
    setConfirmClear(false);
  };

  const handlePlaceImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    if (onUploadBackdrop) {
      setUploadingBackdrop(true);
      try {
        const sharedUrl = await onUploadBackdrop(file);
        if (sharedUrl) {
          onEmitOp({
            pageIndex,
            objectId: 'backdrop',
            opType: 'set_backdrop',
            authorKey,
            payload: { url: sharedUrl },
          });
          return;
        }
      } finally {
        setUploadingBackdrop(false);
      }
    }
    if (localBackdropUrl?.startsWith('blob:')) {
      URL.revokeObjectURL(localBackdropUrl);
    }
    const url = URL.createObjectURL(file);
    setLocalBackdropUrl(url);
  };

  const handleDownloadPng = () => {
    const canvas = canvasRef.current;
    const staticCanvas = staticCanvasRef.current;
    if (!canvas) return;
    const exportCanvas = document.createElement('canvas');
    exportCanvas.width = canvas.width;
    exportCanvas.height = canvas.height;
    const ectx = exportCanvas.getContext('2d');
    if (!ectx) return;
    ectx.fillStyle = '#FFFFFF';
    ectx.fillRect(0, 0, exportCanvas.width, exportCanvas.height);
    if (backdropImageRef.current && effectiveBackdrop) {
      ectx.drawImage(backdropImageRef.current, 0, 0, exportCanvas.width, exportCanvas.height);
    }
    if (staticCanvas) {
      ectx.drawImage(staticCanvas, 0, 0);
    }
    ectx.drawImage(canvas, 0, 0);
    const link = document.createElement('a');
    link.download = `whiteboard-page-${pageIndex + 1}.png`;
    link.href = exportCanvas.toDataURL('image/png');
    link.click();
  };

  const handleSelectPage = (p: number) => {
    const nextPage = Math.max(0, Math.min(pageCount - 1, Math.trunc(p)));
    if (typeof controlledPageIndex !== 'number') {
      setInternalPageIndex(nextPage);
    }
    setSelectedId(null);
    setTextEditor(null);
    setConfirmClear(false);
    onPageIndexChange?.(nextPage);
    onEmitPageChange?.(nextPage);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (textEditor) return;
    if (explicitSurfaceSize && canPan && e.code === 'Space') {
      e.preventDefault();
      if (!e.repeat) setSpacePanHeld(true);
    }
    if (!canDraw) return;
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) handleRedo();
      else handleUndo();
      return;
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId) {
      e.preventDefault();
      handleDeleteSelected();
      return;
    }
    const shortcuts: Record<string, ToolType> = {
      v: 'select',
      p: 'pen',
      h: 'highlighter',
      e: 'eraser',
      l: 'line',
      a: 'arrow',
      r: 'rect',
      o: 'ellipse',
      d: 'diamond',
      t: 'text',
    };
    const nextTool = shortcuts[e.key.toLowerCase()];
    if (nextTool) setTool(nextTool);
  };

  const handleKeyUp = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.code === 'Space') {
      setSpacePanHeld(false);
    }
  };

  const nextGrid = (): GridMode => {
    if (resolvedGrid === 'dots') return 'grid';
    if (resolvedGrid === 'grid') return 'lined';
    if (resolvedGrid === 'lined') return 'blank';
    return 'dots';
  };

  const effectivePanCursor = Boolean(explicitSurfaceSize && canPan && (panMode || spacePanHeld || !canDraw));

  return (
    <div
      tabIndex={0}
      onKeyDown={handleKeyDown}
      onKeyUp={handleKeyUp}
      onBlur={() => setSpacePanHeld(false)}
      className="flex flex-col h-full gap-2 outline-none"
    >
      {/* Toolbar */}
      <div className="vr-card p-2 sm:p-2.5 flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
        {/* Drawing & Shape Tools */}
        <div className="flex items-center gap-1 overflow-x-auto fv-palette-scroll max-w-full pb-1 lg:pb-0">
          {[
            { id: 'select', icon: MousePointer, label: isFa ? 'انتخاب (V)' : 'Select (V)' },
            { id: 'pen', icon: Pen, label: isFa ? 'قلم (P)' : 'Pen (P)' },
            { id: 'highlighter', icon: Highlighter, label: isFa ? 'هایلایت (H)' : 'Highlight (H)' },
            { id: 'eraser', icon: Eraser, label: isFa ? 'پاک‌کن (E)' : 'Eraser (E)' },
            { id: 'line', icon: Minus, label: isFa ? 'خط (L)' : 'Line (L)' },
            { id: 'arrow', icon: ArrowRight, label: isFa ? 'فلش (A)' : 'Arrow (A)' },
            { id: 'rect', icon: Square, label: isFa ? 'مستطیل (R)' : 'Rect (R)' },
            { id: 'ellipse', icon: Circle, label: isFa ? 'بیضی (O)' : 'Ellipse (O)' },
            { id: 'diamond', icon: Diamond, label: isFa ? 'لوزی (D)' : 'Diamond (D)' },
            { id: 'text', icon: Type, label: isFa ? 'متن (T)' : 'Text (T)' },
          ].map((item) => {
            const Icon = item.icon;
            const active = tool === item.id;
            return (
              <button
                key={item.id}
                type="button"
                disabled={!canDraw}
                title={item.label}
                aria-label={item.label}
                aria-pressed={active}
                onClick={() => {
                  setTool(item.id as ToolType);
                  setTextEditor(null);
                }}
                className={`min-h-[40px] min-w-[40px] sm:min-h-0 sm:min-w-0 sm:h-9 px-2.5 rounded-[var(--vr-radius-md)] inline-flex items-center justify-center gap-1.5 text-xs font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-[var(--vr-primary)] text-[var(--vr-primary-ink)] shadow-[var(--vr-shadow-xs)]'
                    : 'text-[var(--vr-ink)] hover:bg-[var(--vr-surface-subtle)]'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden 2xl:inline">{item.label.split(' (')[0]}</span>
              </button>
            );
          })}

          <button
            type="button"
            disabled={!canDraw}
            aria-pressed={tool === 'laser'}
            onClick={() => {
              setTool('laser');
              setTextEditor(null);
            }}
            title={isFa ? 'نشانگر لیزری' : 'Laser Pointer'}
            className={`min-h-[40px] sm:min-h-0 sm:h-9 px-2.5 rounded-[var(--vr-radius-md)] text-xs font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0 transition-colors ${
              tool === 'laser'
                ? 'bg-[var(--vr-danger)] text-white'
                : 'text-[var(--vr-ink)] hover:bg-[var(--vr-surface-subtle)]'
            }`}
          >
            {isFa ? 'لیزر' : 'Laser'}
          </button>
        </div>

        {/* Style, History, Grid, Pages & Export */}
        <div className="flex items-center gap-2 overflow-x-auto fv-palette-scroll-hide max-w-full pt-1 border-t border-[var(--vr-border)] lg:border-t-0 lg:pt-0">
          <div className="flex items-center gap-2 sm:gap-1.5 shrink-0">
            {COLORS.map((c) => (
              <button
                key={c}
                type="button"
                disabled={!canDraw}
                aria-label={`Color ${c}`}
                aria-pressed={color === c}
                onClick={() => setColor(c)}
                style={{ backgroundColor: c }}
                className={`w-6 h-6 sm:w-5 sm:h-5 rounded-full border-2 cursor-pointer transition-transform ${
                  color === c ? 'border-[var(--vr-focus)] scale-115' : 'border-[var(--vr-surface)] ring-1 ring-[var(--vr-border-strong)]'
                }`}
              />
            ))}
          </div>

          {tool === 'text' ? (
            <div className="flex items-center gap-1 shrink-0">
              <select
                aria-label="Text size"
                disabled={!canDraw}
                value={fontSize}
                onChange={(e) => setFontSize(Number(e.target.value))}
                className="h-8 px-2 rounded-[var(--vr-radius-sm)] border border-[var(--vr-border-strong)] bg-[var(--vr-surface)] text-[var(--vr-ink)] text-xs font-mono-tabular"
              >
                <option value={18}>18px</option>
                <option value={24}>24px</option>
                <option value={32}>32px</option>
                <option value={42}>42px</option>
              </select>
              <button
                type="button"
                onClick={() => setDefaultTextDir((d) => (d === 'rtl' ? 'ltr' : d === 'ltr' ? 'auto' : 'rtl'))}
                title={isFa ? 'جهت متن' : 'Text direction'}
                className="h-8 px-2 rounded-[var(--vr-radius-sm)] border border-[var(--vr-border-strong)] bg-[var(--vr-surface)] text-[var(--vr-ink)] text-xs inline-flex items-center gap-1 cursor-pointer"
              >
                {defaultTextDir === 'ltr' ? <AlignLeft className="w-3.5 h-3.5" /> : <AlignRight className="w-3.5 h-3.5" />}
                <span>{defaultTextDir.toUpperCase()}</span>
              </button>
            </div>
          ) : (
            <select
              aria-label="Stroke width"
              disabled={!canDraw}
              value={strokeWidth}
              onChange={(e) => setStrokeWidth(Number(e.target.value))}
              className="h-8 px-2 rounded-[var(--vr-radius-sm)] border border-[var(--vr-border-strong)] bg-[var(--vr-surface)] text-[var(--vr-ink)] text-xs font-mono-tabular shrink-0"
            >
              <option value={2}>2px</option>
              <option value={3}>3px</option>
              <option value={6}>6px</option>
              <option value={10}>10px</option>
            </select>
          )}

          {selectedId && canDraw && (
            <button
              type="button"
              onClick={handleDeleteSelected}
              title={isFa ? 'حذف' : 'Delete selected'}
              className="h-8 px-2.5 rounded-[var(--vr-radius-sm)] bg-[var(--vr-danger-soft)] text-[var(--vr-danger)] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{isFa ? 'حذف' : 'Delete'}</span>
            </button>
          )}

          <button
            type="button"
            disabled={!canDraw || shapes.length === 0}
            onClick={handleUndo}
            title={isFa ? 'برگشت' : 'Undo'}
            className="h-8 w-8 shrink-0 inline-flex items-center justify-center rounded-[var(--vr-radius-sm)] text-[var(--vr-ink)] hover:bg-[var(--vr-surface-subtle)] disabled:opacity-40 cursor-pointer"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            disabled={!canDraw || pageRedoCount === 0}
            onClick={handleRedo}
            title={isFa ? 'جلو' : 'Redo'}
            className="h-8 w-8 shrink-0 inline-flex items-center justify-center rounded-[var(--vr-radius-sm)] text-[var(--vr-ink)] hover:bg-[var(--vr-surface-subtle)] disabled:opacity-40 cursor-pointer"
          >
            <Redo2 className="w-4 h-4" />
          </button>

          <button
            type="button"
            disabled={!canDraw}
            onClick={() => {
              onEmitOp({
                pageIndex,
                objectId: 'grid',
                opType: 'set_grid',
                authorKey,
                payload: { grid: nextGrid() },
              });
            }}
            title={isFa ? 'تغییر خط‌کش صفحه' : `Grid: ${resolvedGrid}`}
            className="h-8 px-2 shrink-0 inline-flex items-center gap-1 rounded-[var(--vr-radius-sm)] text-[var(--vr-ink)] hover:bg-[var(--vr-surface-subtle)] disabled:opacity-40 cursor-pointer text-xs"
          >
            <Grid className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">
              {resolvedGrid === 'dots'
                ? isFa
                  ? 'نقطه'
                  : 'Dots'
                : resolvedGrid === 'grid'
                  ? isFa
                    ? 'شطرنج'
                    : 'Grid'
                  : resolvedGrid === 'lined'
                    ? isFa
                      ? 'خط‌دار'
                      : 'Lined'
                    : isFa
                      ? 'ساده'
                      : 'Blank'}
            </span>
          </button>

          {canDraw && allowImageBackdrop && (
            <label
              title={isFa ? 'گذاشتن عکس پس‌زمینه' : 'Place synced image'}
              className={`h-8 w-8 shrink-0 inline-flex items-center justify-center rounded-[var(--vr-radius-sm)] text-[var(--vr-ink)] hover:bg-[var(--vr-surface-subtle)] cursor-pointer ${
                uploadingBackdrop ? 'opacity-50' : ''
              }`}
            >
              <ImageIcon className="w-4 h-4" />
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                disabled={uploadingBackdrop}
                onChange={handlePlaceImage}
                className="sr-only"
              />
            </label>
          )}

          {effectiveBackdrop && canDraw && allowImageBackdrop && (
            <button
              type="button"
              onClick={() => {
                setLocalBackdropUrl(null);
                onEmitOp({
                  pageIndex,
                  objectId: 'backdrop',
                  opType: 'set_backdrop',
                  authorKey,
                  payload: { url: null },
                });
              }}
              title={isFa ? 'حذف پس‌زمینه' : 'Remove backdrop'}
              className="h-8 px-2 shrink-0 rounded-[var(--vr-radius-sm)] text-xs text-[var(--vr-muted)] hover:text-[var(--vr-danger)] cursor-pointer whitespace-nowrap"
            >
              {isFa ? 'حذف عکس' : 'Clear BG'}
            </button>
          )}

          <button
            type="button"
            onClick={handleDownloadPng}
            title={isFa ? 'دانلود عکس تخته' : 'Download PNG'}
            className="h-8 w-8 shrink-0 inline-flex items-center justify-center rounded-[var(--vr-radius-sm)] text-[var(--vr-ink)] hover:bg-[var(--vr-surface-subtle)] cursor-pointer"
          >
            <Download className="w-4 h-4" />
          </button>

          {confirmClear ? (
            <div className="flex items-center gap-1.5 bg-[var(--vr-danger-soft)] px-2.5 py-1 rounded-[var(--vr-radius-sm)] text-xs shrink-0">
              <button type="button" onClick={handleClear} className="text-[var(--vr-danger)] font-semibold cursor-pointer whitespace-nowrap">
                {isFa ? 'پاک شود؟' : 'Confirm'}
              </button>
              <button type="button" onClick={() => setConfirmClear(false)} className="text-[var(--vr-muted)] hover:text-[var(--vr-ink)] cursor-pointer">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={!canDraw}
              onClick={() => setConfirmClear(true)}
              title={isFa ? 'پاک کردن صفحه' : 'Clear Page'}
              className="h-8 w-8 shrink-0 inline-flex items-center justify-center rounded-[var(--vr-radius-sm)] text-[var(--vr-danger)] hover:bg-[var(--vr-danger-soft)] disabled:opacity-40 cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}

          {/* PDF documents use compact navigation unless handled by external PDF bar; ordinary whiteboards keep page chips. */}
          {!hidePageControls && (pageCountOverride != null ? (
            <div className="flex items-center gap-1.5 border-s border-[var(--vr-border)] ps-2 shrink-0">
              <button type="button" disabled={!canNavigatePages || pageIndex <= 0} onClick={() => handleSelectPage(pageIndex - 1)} aria-label={isFa ? 'صفحه قبل' : 'Previous page'} className="h-8 w-8 rounded-[var(--vr-radius-sm)] border border-[var(--vr-border-strong)] bg-[var(--vr-surface)] text-[var(--vr-ink)] disabled:opacity-40 cursor-pointer">‹</button>
              <span className="text-[11px] text-[var(--vr-muted)] whitespace-nowrap">{isFa ? 'صفحه' : 'Page'}</span>
              <input
                type="number"
                disabled={!canNavigatePages}
                min={1}
                max={pageCount}
                value={pageIndex + 1}
                onChange={(event) => {
                  const next = Number(event.target.value);
                  if (Number.isFinite(next) && next >= 1 && next <= pageCount) handleSelectPage(next - 1);
                }}
                className="w-14 h-8 text-center rounded-[var(--vr-radius-sm)] border border-[var(--vr-border-strong)] bg-[var(--vr-surface)] text-[var(--vr-ink)] text-xs font-mono-tabular"
                aria-label={isFa ? 'شماره صفحه' : 'Page number'}
              />
              <span className="text-[11px] text-[var(--vr-muted)] tabular-nums">/ {formatNumber(pageCount, locale)}</span>
              <button type="button" disabled={!canNavigatePages || pageIndex >= pageCount - 1} onClick={() => handleSelectPage(pageIndex + 1)} aria-label={isFa ? 'صفحه بعد' : 'Next page'} className="h-8 w-8 rounded-[var(--vr-radius-sm)] border border-[var(--vr-border-strong)] bg-[var(--vr-surface)] text-[var(--vr-ink)] disabled:opacity-40 cursor-pointer">›</button>
              {typeof syncedPageIndex === 'number' && !canDraw && (
                <button type="button" onClick={() => setFollowHostPage(!followHostPage)} className={`h-8 px-2 rounded-[var(--vr-radius-sm)] text-[11px] font-semibold cursor-pointer ${followHostPage ? 'bg-[var(--vr-primary-soft)] text-[var(--vr-primary)] dark:text-[var(--vr-peach)]' : 'text-[var(--vr-muted)]'}`}>
                  {followHostPage ? (isFa ? 'همراه مدرس' : 'Synced') : isFa ? 'آزاد' : 'Free'}
                </button>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-1 border-s border-[var(--vr-border)] ps-2 shrink-0">
              {Array.from({ length: pageCount }, (_, p) => (
                <button key={p} type="button" disabled={!canNavigatePages} onClick={() => handleSelectPage(p)} className={`h-7 px-2 rounded-[var(--vr-radius-sm)] text-xs font-mono-tabular cursor-pointer transition-colors ${pageIndex === p ? 'bg-[var(--vr-primary)] text-[var(--vr-primary-ink)]' : 'border border-[var(--vr-border)] bg-[var(--vr-surface)] text-[var(--vr-muted)]'}`}>
                  {formatNumber(p + 1, locale)}
                </button>
              ))}
              {canDraw && pageCount < 10 && (
                <button type="button" disabled={!canNavigatePages} onClick={() => { const next = pageCount; setPageCount((count) => Math.min(10, count + 1)); handleSelectPage(next); }} title={isFa ? 'صفحه جدید' : 'Add Page'} className="h-7 w-7 rounded-[var(--vr-radius-sm)] border border-[var(--vr-border-strong)] bg-[var(--vr-surface)] text-[var(--vr-ink)] inline-flex items-center justify-center cursor-pointer">
                  <Plus className="w-3.5 h-3.5" />
                </button>
              )}
              {typeof syncedPageIndex === 'number' && !canDraw && (
                <button type="button" onClick={() => setFollowHostPage(!followHostPage)} className={`h-7 px-2 rounded-[var(--vr-radius-sm)] text-[11px] font-semibold cursor-pointer ${followHostPage ? 'bg-[var(--vr-primary-soft)] text-[var(--vr-primary)] dark:text-[var(--vr-peach)]' : 'text-[var(--vr-muted)]'}`}>
                  {followHostPage ? (isFa ? 'همراه مدرس' : 'Synced') : isFa ? 'آزاد' : 'Free'}
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Drawing Surface */}
      <div
        ref={surfaceContainerRef}
        dir={explicitSurfaceSize ? 'ltr' : undefined}
        onScroll={onViewportScroll}
        onWheel={onViewportWheel}
        className={
          explicitSurfaceSize
            ? 'relative flex-1 min-h-[220px] rounded-[var(--vr-radius-lg)] overflow-auto border border-[var(--vr-border-strong)] shadow-[var(--vr-shadow-sm)] bg-[#E9E4DC] dark:bg-[#0B0910]'
            : 'relative flex-1 min-h-[240px] rounded-[var(--vr-radius-lg)] overflow-hidden border border-[var(--vr-border-strong)] shadow-[var(--vr-shadow-sm)] bg-white flex items-center justify-center'
        }
      >
        <div
          className={
            explicitSurfaceSize
              ? 'min-w-full min-h-full w-fit h-fit flex items-center justify-center p-3'
              : 'w-full h-full flex items-center justify-center'
          }
        >
        <div
          className="relative overflow-hidden bg-white shadow-[var(--vr-shadow-md)] shrink-0"
          style={
            explicitSurfaceSize
              ? { width: `${explicitSurfaceSize.width}px`, height: `${explicitSurfaceSize.height}px` }
              : surfaceAspectRatio
                ? { width: `${surfaceSize.width}px`, height: `${surfaceSize.height}px`, maxWidth: '100%', maxHeight: '100%' }
                : { width: '100%', height: '100%' }
          }
        >
          {effectiveBackdrop && (
            <img
              ref={backdropImageRef}
              src={effectiveBackdrop}
              alt={documentAssetId ? 'PDF page' : 'Whiteboard backdrop'}
              referrerPolicy="no-referrer"
              draggable={false}
              className="absolute inset-0 w-full h-full pointer-events-none"
              style={{ objectFit: surfaceAspectRatio ? 'fill' : 'contain', opacity: backdropOpacity }}
            />
          )}
          <canvas
            ref={staticCanvasRef}
            width={canvasWidth}
            height={canvasHeight}
            className="absolute inset-0 z-10 w-full h-full pointer-events-none bg-transparent"
          />
          <canvas
            ref={canvasRef}
            width={canvasWidth}
            height={canvasHeight}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onDoubleClick={onDoubleClick}
            className={`relative z-20 w-full h-full bg-transparent ${
              effectivePanCursor
                ? isPanning
                  ? 'cursor-grabbing touch-none'
                  : 'cursor-grab touch-none'
                : `touch-none ${tool === 'select' ? 'cursor-default' : tool === 'text' ? 'cursor-text' : 'cursor-crosshair'}`
            }`}
          />

          {/* Inline Persian/English RTL-aware Floating Text Editor */}
          {textEditor && (
            <div
              dir="ltr"
              style={{ left: `${textEditor.pctX}%`, top: `${textEditor.pctY}%` }}
              className="vr-card-elevated vr-animate-modal absolute z-30 w-72 max-w-[90%] p-3 space-y-2 border-[var(--vr-accent)]"
            >
              <div className="flex items-center justify-between text-[11px] text-[var(--vr-muted)]">
                <span className="font-semibold text-[var(--vr-ink)]">
                  {textEditor.editingObjectId
                    ? isFa
                      ? 'ویرایش متن'
                      : 'Edit Text'
                    : isFa
                      ? 'نوشتن متن'
                      : 'Add Text'}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      setTextEditor({
                        ...textEditor,
                        textDir: textEditor.textDir === 'rtl' ? 'ltr' : textEditor.textDir === 'ltr' ? 'auto' : 'rtl',
                      })
                    }
                    className="px-1.5 py-0.5 rounded-[var(--vr-radius-sm)] bg-[var(--vr-primary-soft)] text-[var(--vr-primary)] dark:text-[var(--vr-peach)] font-semibold cursor-pointer"
                  >
                    {textEditor.textDir === 'rtl' ? 'RTL' : textEditor.textDir === 'ltr' ? 'LTR' : 'AUTO'}
                  </button>
                  <select
                    aria-label="Inline text size"
                    value={textEditor.fontSize}
                    onChange={(e) => setTextEditor({ ...textEditor, fontSize: Number(e.target.value) })}
                    className="px-1.5 py-0.5 rounded-[var(--vr-radius-sm)] border border-[var(--vr-border-strong)] bg-[var(--vr-surface)] text-[var(--vr-ink)]"
                  >
                    <option value={18}>18</option>
                    <option value={24}>24</option>
                    <option value={32}>32</option>
                    <option value={42}>42</option>
                  </select>
                </div>
              </div>

              <textarea
                ref={textInputRef}
                rows={3}
                dir={textEditor.textDir === 'auto' ? 'auto' : textEditor.textDir}
                value={textEditor.text}
                onChange={(e) => setTextEditor({ ...textEditor, text: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    setTextEditor(null);
                  } else if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                    e.preventDefault();
                    commitTextEditor();
                  }
                }}
                placeholder={isFa ? 'متن خود را بنویسید... (Ctrl+Enter)' : 'Type text... (Ctrl+Enter)'}
                className="vr-input p-2 text-sm resize-y"
                style={{ color }}
              />

              <div className="flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setTextEditor(null)}
                  className="h-8 px-3 rounded-[var(--vr-radius-sm)] border border-[var(--vr-border)] bg-[var(--vr-surface-subtle)] text-[var(--vr-ink)] text-xs cursor-pointer"
                >
                  {isFa ? 'لغو' : 'Cancel'}
                </button>
                <button
                  type="button"
                  onClick={commitTextEditor}
                  className="h-8 px-3 rounded-[var(--vr-radius-sm)] bg-[var(--vr-primary)] text-[var(--vr-primary-ink)] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{isFa ? 'ثبت' : 'Place'}</span>
                </button>
              </div>
            </div>
          )}

          {!canDraw && !explicitSurfaceSize && (
            <div className="absolute bottom-3 start-3 z-20 px-3 py-1.5 rounded-[var(--vr-radius-md)] bg-[#160A1A]/90 text-[#F8F4E9] text-xs font-medium">
              {isFa ? 'فقط مشاهده — برای نوشتن از مدرس اجازه بگیرید' : 'View-only mode'}
            </div>
          )}
        </div>
        </div>
      </div>
    </div>
  );
};
