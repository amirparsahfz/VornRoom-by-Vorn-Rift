import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  Hand,
  Lock,
  Maximize2,
  Minimize2,
  MoveHorizontal,
  Radio,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { formatNumber } from '../shared/i18n.ts';
import { getPerformanceTier } from '../lib/performance.ts';
import type {
  DocumentViewMode,
  PdfFitMode,
  PresenterDocumentView,
  WhiteboardDraftState,
  WhiteboardLaserState,
  WhiteboardOp,
} from '../shared/types.ts';
import { type BoardShape, WhiteboardCanvas } from './WhiteboardCanvas.tsx';

// Keep the worker bundled with the exact same PDF.js package version as the display layer.
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const CSS_UNITS = 96 / 72;
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 4.0;
const ZOOM_STEP = 0.25;
const MAX_RENDER_SIDE_PX = 2800;

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

interface PdfAsset {
  id: string;
  filename: string;
}

export interface LocalPdfViewState {
  pageIndex: number;
  zoom: number;
  fitMode: PdfFitMode;
  viewportX: number;
  viewportY: number;
}

interface PdfPresentationProps {
  asset: PdfAsset;
  url: string;
  locale: 'fa' | 'en';
  canDraw: boolean;
  isPresenter: boolean;
  canSwitchViewMode?: boolean;
  authorKey: string;
  presenterView: PresenterDocumentView;
  viewMode: DocumentViewMode;
  localView: LocalPdfViewState;
  onChangeViewMode: (mode: DocumentViewMode) => void;
  onReturnToPresenter: () => void;
  onUpdatePresenterView: (next: LocalPdfViewState, immediate?: boolean) => void;
  onUpdateLocalView: (next: LocalPdfViewState) => void;
  ops: WhiteboardOp[];
  remoteDrafts: Record<string, WhiteboardDraftState>;
  remoteLasers: Record<string, WhiteboardLaserState>;
  onEmitOp: (op: Omit<WhiteboardOp, 'seq'>) => void;
  onEmitDraft: (pageIndex: number, objectId: string, shape: BoardShape | null) => void;
  onEmitLaser: (pageIndex: number, x: number, y: number, active: boolean) => void;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
}

export const PdfPresentation: React.FC<PdfPresentationProps> = ({
  asset,
  url,
  locale,
  canDraw,
  isPresenter,
  canSwitchViewMode,
  authorKey,
  presenterView,
  viewMode,
  localView,
  onChangeViewMode,
  onReturnToPresenter,
  onUpdatePresenterView,
  onUpdateLocalView,
  ops,
  remoteDrafts,
  remoteLasers,
  onEmitOp,
  onEmitDraft,
  onEmitLaser,
  isFullscreen = false,
  onToggleFullscreen,
}) => {
  const isFa = locale === 'fa';
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const renderTaskRef = useRef<{ cancel: () => void } | null>(null);
  const suppressScrollSyncUntilRef = useRef(0);
  const lastRestoreSigRef = useRef('');

  const [pdfDocument, setPdfDocument] = useState<any>(null);
  const [numPages, setNumPages] = useState(0);
  const [backdropUrl, setBackdropUrl] = useState<string | null>(null);
  const [renderedPageIndex, setRenderedPageIndex] = useState<number>(-1);
  const [pageDims, setPageDims] = useState<{ width: number; height: number } | null>(null);
  const [viewportSize, setViewportSize] = useState({ width: 0, height: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [panMode, setPanMode] = useState(false);

  const isFollowing = !isPresenter && viewMode === 'follow';
  const isIndependent = !isPresenter && viewMode === 'independent';
  const canControlView = isPresenter || isIndependent;
  const allowIndependentSwitch = canSwitchViewMode ?? !isPresenter;

  useEffect(() => {
    if (!canControlView) setPanMode(false);
  }, [canControlView]);

  const activeView: LocalPdfViewState = isFollowing
    ? {
        pageIndex: presenterView.pageIndex,
        zoom: presenterView.zoom,
        fitMode: presenterView.fitMode,
        viewportX: presenterView.viewportX,
        viewportY: presenterView.viewportY,
      }
    : isPresenter
      ? {
          pageIndex: presenterView.pageIndex,
          zoom: presenterView.zoom,
          fitMode: presenterView.fitMode,
          viewportX: presenterView.viewportX,
          viewportY: presenterView.viewportY,
        }
      : localView;

  const safePageIndex = numPages > 0 ? Math.max(0, Math.min(numPages - 1, Math.trunc(activeView.pageIndex))) : 0;

  // Load PDF document
  useEffect(() => {
    let cancelled = false;
    const abortController = new AbortController();
    let loadingTask: ReturnType<typeof pdfjsLib.getDocument> | null = null;
    setLoading(true);
    setError('');
    setBackdropUrl(null);
    setPdfDocument(null);
    setNumPages(0);
    setPageDims(null);
    setRenderedPageIndex(-1);

    const load = async () => {
      try {
        const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store', signal: abortController.signal });
        if (!response.ok) throw new Error(isFa ? 'دریافت فایل PDF ناموفق بود.' : 'Unable to fetch the PDF file.');
        const bytes = new Uint8Array(await response.arrayBuffer());
        if (cancelled) return;
        if (bytes.length < 5 || new TextDecoder().decode(bytes.subarray(0, 5)) !== '%PDF-') {
          throw new Error(isFa ? 'ساختار فایل PDF معتبر نیست.' : 'The uploaded file is not a valid PDF.');
        }
        loadingTask = pdfjsLib.getDocument({
          data: bytes,
          useSystemFonts: true,
          disableAutoFetch: false,
        });
        const documentProxy = await loadingTask.promise;
        if (cancelled) return;
        if (!documentProxy.numPages || documentProxy.numPages > 500) {
          throw new Error(isFa ? 'تعداد صفحات PDF باید بین ۱ تا ۵۰۰ صفحه باشد.' : 'PDFs must contain between 1 and 500 pages.');
        }
        setNumPages(documentProxy.numPages);
        setPdfDocument(documentProxy);
      } catch (cause) {
        if (!cancelled) {
          const message = cause instanceof Error ? cause.message : 'PDF loading failed.';
          setError(message);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
      abortController.abort();
      renderTaskRef.current?.cancel();
      renderTaskRef.current = null;
      if (loadingTask) void loadingTask.destroy();
    };
  }, [url, isFa]);

  const isSurfaceMounted = Boolean(!loading && pdfDocument && backdropUrl && pageDims);

  // Observe visible PDF scroll viewport size
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const update = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w > 0 && h > 0) {
        setViewportSize((prev) => (Math.abs(prev.width - w) < 1 && Math.abs(prev.height - h) < 1 ? prev : { width: w, height: h }));
      }
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [isSurfaceMounted]);

  // Read unscaled PDF page dimensions whenever active page changes
  useEffect(() => {
    if (!pdfDocument || numPages <= 0) return;
    let cancelled = false;
    void pdfDocument
      .getPage(safePageIndex + 1)
      .then((page: any) => {
        if (cancelled) return;
        const baseViewport = page.getViewport({ scale: 1 });
        setPageDims({ width: baseViewport.width, height: baseViewport.height });
      })
      .catch(() => {
        /* render effect handles errors */
      });
    return () => {
      cancelled = true;
    };
  }, [pdfDocument, safePageIndex, numPages]);

  const { effectiveZoom, displaySize } = useMemo(() => {
    if (!pageDims) {
      return { effectiveZoom: clamp(activeView.zoom, MIN_ZOOM, MAX_ZOOM), displaySize: null };
    }
    const baseCssW = pageDims.width * CSS_UNITS;
    const baseCssH = pageDims.height * CSS_UNITS;
    const vpW = Math.max(240, viewportSize.width || 800);
    const vpH = Math.max(200, viewportSize.height || 520);

    let zoom = clamp(activeView.zoom, MIN_ZOOM, MAX_ZOOM);
    if (activeView.fitMode === 'fit-page') {
      zoom = clamp(Math.min((vpW - 28) / baseCssW, (vpH - 28) / baseCssH), MIN_ZOOM, MAX_ZOOM);
    } else if (activeView.fitMode === 'fit-width') {
      zoom = clamp((vpW - 32) / baseCssW, MIN_ZOOM, MAX_ZOOM);
    }

    return {
      effectiveZoom: zoom,
      displaySize: {
        width: Math.max(120, Math.round(baseCssW * zoom)),
        height: Math.max(120, Math.round(baseCssH * zoom)),
      },
    };
  }, [pageDims, viewportSize.width, viewportSize.height, activeView.fitMode, activeView.zoom]);

  const zoomPercent = Math.round(effectiveZoom * 100);
  const [zoomInput, setZoomInput] = useState(String(zoomPercent));
  const [pageInput, setPageInput] = useState(String(safePageIndex + 1));

  useEffect(() => {
    setZoomInput(String(zoomPercent));
  }, [zoomPercent]);

  useEffect(() => {
    setPageInput(String(safePageIndex + 1));
  }, [safePageIndex]);

  // Render crisp PDF page raster (immediate on page switch, lightly debounced during continuous zoom)
  const renderKey = `${safePageIndex}:${Math.round(effectiveZoom * 20)}`;
  const prevPageForRenderRef = useRef(safePageIndex);

  useEffect(() => {
    if (!pdfDocument || numPages <= 0) return;
    let cancelled = false;
    let renderTask: { cancel: () => void; promise: Promise<void> } | null = null;
    const isPageTurn = prevPageForRenderRef.current !== safePageIndex;
    prevPageForRenderRef.current = safePageIndex;

    const executeRender = async () => {
      renderTaskRef.current?.cancel();
      setError('');
      try {
        const page = await pdfDocument.getPage(safePageIndex + 1);
        if (cancelled) return;
        const baseViewport = page.getViewport({ scale: 1 });
        setPageDims((prev) =>
          prev && Math.abs(prev.width - baseViewport.width) < 0.5 && Math.abs(prev.height - baseViewport.height) < 0.5
            ? prev
            : { width: baseViewport.width, height: baseViewport.height },
        );

        const perfTier = getPerformanceTier();
        const dpr = Math.min(window.devicePixelRatio || 1, perfTier === 'ultra' || perfTier === 'low' ? 1.25 : 2);
        const targetCssW = baseViewport.width * CSS_UNITS * effectiveZoom;
        const targetCssH = baseViewport.height * CSS_UNITS * effectiveZoom;
        const maxSide = Math.max(targetCssW, targetCssH);
        const capScale = maxSide * dpr > MAX_RENDER_SIDE_PX ? MAX_RENDER_SIDE_PX / Math.max(baseViewport.width, baseViewport.height) : CSS_UNITS * effectiveZoom * dpr;
        const pixelScale = Math.max(0.45, capScale);

        const viewport = page.getViewport({ scale: pixelScale });
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.ceil(viewport.width));
        canvas.height = Math.max(1, Math.ceil(viewport.height));
        const context = canvas.getContext('2d', { alpha: false });
        if (!context) throw new Error('Canvas rendering is not available in this browser.');
        context.fillStyle = '#FFFFFF';
        context.fillRect(0, 0, canvas.width, canvas.height);

        const task = page.render({ canvas, viewport });
        renderTask = task;
        renderTaskRef.current = task;
        await task.promise;
        if (cancelled) return;

        setBackdropUrl(canvas.toDataURL('image/jpeg', 0.94));
        setRenderedPageIndex(safePageIndex);
        setError('');
        page.cleanup();
        canvas.width = 1;
        canvas.height = 1;
      } catch (cause) {
        if (!cancelled) {
          const message = cause instanceof Error ? cause.message : 'Unable to render this PDF page.';
          if (!/cancel/i.test(message)) setError(message);
        }
      }
    };

    const delay = isPageTurn || renderedPageIndex !== safePageIndex ? 0 : 75;
    const timer = window.setTimeout(() => {
      void executeRender();
    }, delay);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      renderTask?.cancel();
      if (renderTaskRef.current === renderTask) renderTaskRef.current = null;
    };
  }, [pdfDocument, safePageIndex, numPages, renderKey]);

  const applyViewUpdate = useCallback(
    (patch: Partial<LocalPdfViewState>, immediate = true) => {
      const next: LocalPdfViewState = {
        pageIndex: patch.pageIndex !== undefined ? Math.max(0, Math.min(Math.max(0, numPages - 1), Math.trunc(patch.pageIndex))) : safePageIndex,
        zoom: patch.zoom !== undefined ? clamp(patch.zoom, MIN_ZOOM, MAX_ZOOM) : activeView.zoom,
        fitMode: patch.fitMode !== undefined ? patch.fitMode : activeView.fitMode,
        viewportX: patch.viewportX !== undefined ? clamp(patch.viewportX, 0, 1) : activeView.viewportX,
        viewportY: patch.viewportY !== undefined ? clamp(patch.viewportY, 0, 1) : activeView.viewportY,
      };
      if (isPresenter) {
        onUpdatePresenterView(next, immediate);
      } else if (isIndependent) {
        onUpdateLocalView(next);
      }
    },
    [numPages, safePageIndex, activeView, isPresenter, isIndependent, onUpdatePresenterView, onUpdateLocalView],
  );

  // Apply authoritative presenter viewport scroll position in Follow Mode (and on initial load / Return to Presenter)
  useLayoutEffect(() => {
    const el = viewportRef.current;
    if (!el || !displaySize || renderedPageIndex !== safePageIndex) return;
    if (!isFollowing) return;

    const sig = `${asset.id}:${presenterView.pageIndex}:${presenterView.zoom}:${presenterView.fitMode}:${presenterView.viewportX}:${presenterView.viewportY}:${displaySize.width}:${displaySize.height}`;
    if (lastRestoreSigRef.current === sig) return;
    lastRestoreSigRef.current = sig;

    const applyScroll = () => {
      const vp = viewportRef.current;
      if (!vp) return;
      suppressScrollSyncUntilRef.current = performance.now() + 220;
      const maxX = Math.max(0, vp.scrollWidth - vp.clientWidth);
      const maxY = Math.max(0, vp.scrollHeight - vp.clientHeight);
      vp.scrollLeft = Math.round(clamp(presenterView.viewportX, 0, 1) * maxX);
      vp.scrollTop = Math.round(clamp(presenterView.viewportY, 0, 1) * maxY);
    };

    const raf = requestAnimationFrame(applyScroll);
    return () => cancelAnimationFrame(raf);
  }, [
    asset.id,
    displaySize,
    renderedPageIndex,
    safePageIndex,
    isFollowing,
    presenterView.pageIndex,
    presenterView.zoom,
    presenterView.fitMode,
    presenterView.viewportX,
    presenterView.viewportY,
  ]);

  // Reset restore signature when returning to presenter or opening a new file
  useEffect(() => {
    if (isFollowing) {
      lastRestoreSigRef.current = '';
    }
  }, [isFollowing, asset.id]);

  // Also restore initial presenter scroll once for a newly joined presenter or independent switch
  const initializedAssetRef = useRef<string | null>(null);
  useLayoutEffect(() => {
    const el = viewportRef.current;
    if (!el || !displaySize || renderedPageIndex !== safePageIndex) return;
    if (initializedAssetRef.current === asset.id) return;
    initializedAssetRef.current = asset.id;

    if (isPresenter || isFollowing) {
      const raf = requestAnimationFrame(() => {
        const vp = viewportRef.current;
        if (!vp) return;
        suppressScrollSyncUntilRef.current = performance.now() + 220;
        const maxX = Math.max(0, vp.scrollWidth - vp.clientWidth);
        const maxY = Math.max(0, vp.scrollHeight - vp.clientHeight);
        vp.scrollLeft = Math.round(clamp(presenterView.viewportX, 0, 1) * maxX);
        vp.scrollTop = Math.round(clamp(presenterView.viewportY, 0, 1) * maxY);
      });
      return () => cancelAnimationFrame(raf);
    }
  }, [asset.id, displaySize, renderedPageIndex, safePageIndex, isPresenter, isFollowing, presenterView.viewportX, presenterView.viewportY]);

  const handleViewportScroll: React.UIEventHandler<HTMLDivElement> = useCallback(
    (e) => {
      if (performance.now() < suppressScrollSyncUntilRef.current) return;
      const el = e.currentTarget;
      const maxX = Math.max(0, el.scrollWidth - el.clientWidth);
      const maxY = Math.max(0, el.scrollHeight - el.clientHeight);
      if (!canControlView) {
        // Lock Follow Presenter viewport so participants cannot accidentally scroll out of sync.
        const targetX = Math.round(clamp(presenterView.viewportX, 0, 1) * maxX);
        const targetY = Math.round(clamp(presenterView.viewportY, 0, 1) * maxY);
        if (Math.abs(el.scrollLeft - targetX) > 1 || Math.abs(el.scrollTop - targetY) > 1) {
          suppressScrollSyncUntilRef.current = performance.now() + 140;
          el.scrollLeft = targetX;
          el.scrollTop = targetY;
        }
        return;
      }
      const viewportX = maxX > 0 ? Math.round((el.scrollLeft / maxX) * 10000) / 10000 : 0;
      const viewportY = maxY > 0 ? Math.round((el.scrollTop / maxY) * 10000) / 10000 : 0;
      applyViewUpdate({ viewportX, viewportY }, false);
    },
    [canControlView, presenterView.viewportX, presenterView.viewportY, applyViewUpdate],
  );

  const handleViewportWheel: React.WheelEventHandler<HTMLDivElement> = useCallback(
    (e) => {
      if (!canControlView || (!e.ctrlKey && !e.metaKey)) return;
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.15 : -0.15;
      const nextZoom = clamp(Math.round((effectiveZoom + delta) * 100) / 100, MIN_ZOOM, MAX_ZOOM);
      applyViewUpdate({ fitMode: 'custom', zoom: nextZoom }, false);
    },
    [canControlView, effectiveZoom, applyViewUpdate],
  );

  const commitPageInput = () => {
    if (!canControlView || numPages <= 0) {
      setPageInput(String(safePageIndex + 1));
      return;
    }
    const parsed = Math.trunc(Number(pageInput));
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > numPages) {
      setPageInput(String(safePageIndex + 1));
      return;
    }
    applyViewUpdate({ pageIndex: parsed - 1, viewportX: 0, viewportY: 0 }, true);
  };

  const commitZoomInput = () => {
    if (!canControlView) {
      setZoomInput(String(zoomPercent));
      return;
    }
    const cleaned = Number(zoomInput.replace(/[^0-9.]/g, ''));
    if (!Number.isFinite(cleaned) || cleaned <= 0) {
      setZoomInput(String(zoomPercent));
      return;
    }
    const nextZoom = clamp(Math.round(cleaned) / 100, MIN_ZOOM, MAX_ZOOM);
    applyViewUpdate({ fitMode: 'custom', zoom: nextZoom }, true);
    setZoomInput(String(Math.round(nextZoom * 100)));
  };

  const handleZoomStep = (direction: 1 | -1) => {
    if (!canControlView) return;
    const snapped =
      direction > 0
        ? Math.floor((effectiveZoom + 0.001) / ZOOM_STEP) * ZOOM_STEP + ZOOM_STEP
        : Math.ceil((effectiveZoom - 0.001) / ZOOM_STEP) * ZOOM_STEP - ZOOM_STEP;
    const nextZoom = clamp(Math.round(snapped * 100) / 100, MIN_ZOOM, MAX_ZOOM);
    applyViewUpdate({ fitMode: 'custom', zoom: nextZoom }, true);
  };

  const handleReturnClick = () => {
    lastRestoreSigRef.current = '';
    onReturnToPresenter();
  };

  const aspectRatio = pageDims && pageDims.height > 0 ? pageDims.width / pageDims.height : 16 / 9;
  const logicalWidth = 1280;
  const logicalHeight = Math.max(320, Math.round(logicalWidth / aspectRatio));
  const presenterDiffers =
    isIndependent &&
    (presenterView.pageIndex !== safePageIndex ||
      presenterView.fitMode !== activeView.fitMode ||
      Math.abs(presenterView.zoom - activeView.zoom) > 0.02);

  if (error) {
    return (
      <div className="h-full min-h-[320px] flex flex-col items-center justify-center gap-3 p-6 text-center">
        <div className="text-[var(--vr-danger)] font-semibold">{isFa ? 'باز کردن PDF ناموفق بود' : 'PDF could not be opened'}</div>
        <p className="max-w-xl text-xs text-[var(--vr-muted)]">{error}</p>
      </div>
    );
  }

  return (
    <div className="h-full min-h-0 w-full flex flex-col gap-2">
      {/* Document Viewing Mode, Page & Zoom Toolbar */}
      <div className="vr-card px-2 sm:px-2.5 py-1.5 sm:py-2 flex flex-col gap-1.5 shrink-0">
        <div className="flex flex-wrap items-center justify-between gap-1.5 sm:gap-2">
          {/* View Mode Controls & Live Status */}
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 overflow-x-auto fv-palette-scroll-hide max-w-full">
            {isPresenter ? (
              <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[var(--vr-radius-md)] bg-[var(--vr-success-soft)] text-[var(--vr-success)] text-[11px] sm:text-xs font-semibold whitespace-nowrap">
                  <Radio className="w-3.5 h-3.5 shrink-0" />
                  <span className="sm:hidden">{isFa ? 'ارائه زنده' : 'Presenting Live'}</span>
                  <span className="hidden sm:inline">{isFa ? 'در حال ارائه — نمای شما برای کلاس همگام است' : 'Presenting Live — View synced to room'}</span>
                </div>
                {allowIndependentSwitch && (
                  <button
                    type="button"
                    aria-pressed={false}
                    onClick={() => onChangeViewMode('independent')}
                    className="min-h-[40px] sm:min-h-0 sm:h-7 px-2.5 rounded-[var(--vr-radius-sm)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap bg-[var(--vr-surface-subtle)] border border-[var(--vr-border)] text-[var(--vr-ink)] hover:bg-[var(--vr-surface)]"
                  >
                    <Eye className="w-3.5 h-3.5 shrink-0" />
                    <span>{isFa ? 'نمای مستقل' : 'Independent View'}</span>
                  </button>
                )}
              </div>
            ) : (
              <>
                <div
                  role="group"
                  aria-label={isFa ? 'حالت نمایش سند' : 'Document viewing mode'}
                  className="inline-flex items-center p-0.5 rounded-[var(--vr-radius-md)] bg-[var(--vr-surface-subtle)] border border-[var(--vr-border)] shrink-0"
                >
                  <button
                    type="button"
                    aria-pressed={isFollowing}
                    onClick={() => (isFollowing ? undefined : handleReturnClick())}
                    className={`min-h-[38px] sm:min-h-0 sm:h-7 px-2.5 rounded-[var(--vr-radius-sm)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
                      isFollowing
                        ? 'bg-[var(--vr-primary)] text-[var(--vr-primary-ink)] shadow-[var(--vr-shadow-xs)]'
                        : 'text-[var(--vr-ink)] hover:bg-[var(--vr-surface)]'
                    }`}
                  >
                    <Radio className="w-3.5 h-3.5 shrink-0" />
                    <span>{isFa ? 'همگام با مدرس' : 'Follow Presenter'}</span>
                  </button>
                  <button
                    type="button"
                    aria-pressed={isIndependent}
                    onClick={() => onChangeViewMode('independent')}
                    className={`min-h-[38px] sm:min-h-0 sm:h-7 px-2.5 rounded-[var(--vr-radius-sm)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
                      isIndependent
                        ? 'bg-[var(--vr-warm)] text-white shadow-[var(--vr-shadow-xs)]'
                        : 'text-[var(--vr-ink)] hover:bg-[var(--vr-surface)]'
                    }`}
                  >
                    <Eye className="w-3.5 h-3.5 shrink-0" />
                    <span>{isFa ? 'نمای مستقل' : 'Independent View'}</span>
                  </button>
                </div>

                {isFollowing ? (
                  <span
                    data-testid="pdf-view-status"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[var(--vr-radius-sm)] bg-[var(--vr-success-soft)] text-[var(--vr-success)] text-[11px] font-semibold whitespace-nowrap shrink-0"
                  >
                    <Lock className="w-3 h-3 shrink-0" />
                    <span>{isFa ? 'در حال دنبال کردن مدرس' : 'Following Presenter'}</span>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={handleReturnClick}
                    className="min-h-[40px] sm:min-h-0 sm:h-8 px-3 rounded-[var(--vr-radius-md)] bg-[var(--vr-primary)] hover:bg-[var(--vr-primary-hover)] text-[var(--vr-primary-ink)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shadow-[var(--vr-shadow-xs)] whitespace-nowrap transition-colors shrink-0"
                  >
                    <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                    <span>{isFa ? 'بازگشت به نمای مدرس' : 'Return to Presenter'}</span>
                    {presenterDiffers && numPages > 0 && (
                      <span className="opacity-85 font-mono-tabular text-[11px]">
                        ({isFa ? `ص ${formatNumber(presenterView.pageIndex + 1, locale)}` : `p.${presenterView.pageIndex + 1}`})
                      </span>
                    )}
                  </button>
                )}
              </>
            )}
          </div>

          {/* Page Navigation & Zoom / Fit Controls */}
          <div className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto fv-palette-scroll-hide max-w-full">
            {/* Page Controls */}
            <div
              className="flex items-center gap-1 bg-[var(--vr-surface-subtle)] px-1 py-0.5 rounded-[var(--vr-radius-md)] border border-[var(--vr-border)] shrink-0"
              title={
                isFollowing
                  ? isFa
                    ? 'برای جابجایی بین صفحات، «نمای مستقل» را فعال کنید'
                    : 'Switch to Independent View to navigate pages'
                  : undefined
              }
            >
              <button
                type="button"
                disabled={!canControlView || safePageIndex <= 0}
                onClick={() => applyViewUpdate({ pageIndex: safePageIndex - 1, viewportX: 0, viewportY: 0 }, true)}
                aria-label={isFa ? 'صفحه قبل' : 'Previous page'}
                className="min-h-[38px] min-w-[38px] sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7 rounded-[var(--vr-radius-sm)] bg-[var(--vr-surface)] border border-[var(--vr-border)] text-[var(--vr-ink)] inline-flex items-center justify-center disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
              >
                {isFa ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronLeft className="w-3.5 h-3.5" />}
              </button>
              <input
                type="number"
                disabled={!canControlView || numPages <= 0}
                min={1}
                max={Math.max(1, numPages)}
                value={pageInput}
                onChange={(e) => {
                  setPageInput(e.target.value);
                  const val = Math.trunc(Number(e.target.value));
                  if (Number.isFinite(val) && val >= 1 && val <= numPages) {
                    applyViewUpdate({ pageIndex: val - 1, viewportX: 0, viewportY: 0 }, true);
                  }
                }}
                onBlur={commitPageInput}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    commitPageInput();
                    e.currentTarget.blur();
                  }
                }}
                aria-label={isFa ? 'شماره صفحه' : 'Page number'}
                className="w-11 sm:w-12 h-8 sm:h-7 text-center rounded-[var(--vr-radius-sm)] border border-[var(--vr-border-strong)] bg-[var(--vr-surface)] text-[var(--vr-ink)] text-xs font-mono-tabular disabled:opacity-60"
              />
              <span className="text-[11px] text-[var(--vr-muted)] tabular-nums px-0.5">
                / {formatNumber(numPages || 1, locale)}
              </span>
              <button
                type="button"
                disabled={!canControlView || numPages <= 0 || safePageIndex >= numPages - 1}
                onClick={() => applyViewUpdate({ pageIndex: safePageIndex + 1, viewportX: 0, viewportY: 0 }, true)}
                aria-label={isFa ? 'صفحه بعد' : 'Next page'}
                className="min-h-[38px] min-w-[38px] sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7 rounded-[var(--vr-radius-sm)] bg-[var(--vr-surface)] border border-[var(--vr-border)] text-[var(--vr-ink)] inline-flex items-center justify-center disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
              >
                {isFa ? <ChevronLeft className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
              </button>
            </div>

            {/* Zoom Controls */}
            <div className="flex items-center gap-1 bg-[var(--vr-surface-subtle)] px-1 py-0.5 rounded-[var(--vr-radius-md)] border border-[var(--vr-border)] shrink-0">
              <button
                type="button"
                disabled={!canControlView || effectiveZoom <= MIN_ZOOM + 0.01}
                onClick={() => handleZoomStep(-1)}
                title={isFa ? 'کوچک‌نمایی' : 'Zoom out'}
                aria-label={isFa ? 'کوچک‌نمایی' : 'Zoom out'}
                className="min-h-[38px] min-w-[38px] sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7 rounded-[var(--vr-radius-sm)] bg-[var(--vr-surface)] border border-[var(--vr-border)] text-[var(--vr-ink)] inline-flex items-center justify-center disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <div className="inline-flex items-center rounded-[var(--vr-radius-sm)] border border-[var(--vr-border-strong)] bg-[var(--vr-surface)] px-1 h-8 sm:h-7">
                <input
                  type="text"
                  inputMode="numeric"
                  disabled={!canControlView}
                  value={zoomInput}
                  onChange={(e) => setZoomInput(e.target.value)}
                  onBlur={commitZoomInput}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      commitZoomInput();
                      e.currentTarget.blur();
                    }
                  }}
                  aria-label={isFa ? 'درصد بزرگ‌نمایی' : 'Zoom percentage'}
                  className="w-9 sm:w-10 text-center bg-transparent text-[var(--vr-ink)] text-xs font-mono-tabular outline-none disabled:opacity-60"
                />
                <span className="text-[11px] text-[var(--vr-muted)] select-none">%</span>
              </div>
              <button
                type="button"
                disabled={!canControlView || effectiveZoom >= MAX_ZOOM - 0.01}
                onClick={() => handleZoomStep(1)}
                title={isFa ? 'بزرگ‌نمایی' : 'Zoom in'}
                aria-label={isFa ? 'بزرگ‌نمایی' : 'Zoom in'}
                className="min-h-[38px] min-w-[38px] sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7 rounded-[var(--vr-radius-sm)] bg-[var(--vr-surface)] border border-[var(--vr-border)] text-[var(--vr-ink)] inline-flex items-center justify-center disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                disabled={!canControlView}
                aria-pressed={activeView.fitMode === 'fit-width'}
                onClick={() => applyViewUpdate({ fitMode: 'fit-width' }, true)}
                title={isFa ? 'هم‌اندازه عرض' : 'Fit Width'}
                className={`min-h-[38px] sm:min-h-0 sm:h-7 px-2 rounded-[var(--vr-radius-sm)] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap ${
                  activeView.fitMode === 'fit-width'
                    ? 'bg-[var(--vr-primary)] text-[var(--vr-primary-ink)]'
                    : 'bg-[var(--vr-surface)] border border-[var(--vr-border)] text-[var(--vr-ink)] hover:bg-[var(--vr-surface-elevated)]'
                }`}
              >
                <MoveHorizontal className="w-3 h-3 shrink-0" />
                <span className="hidden sm:inline">{isFa ? 'عرض' : 'Fit Width'}</span>
              </button>

              <button
                type="button"
                disabled={!canControlView}
                aria-pressed={activeView.fitMode === 'fit-page'}
                onClick={() => applyViewUpdate({ fitMode: 'fit-page', viewportX: 0, viewportY: 0 }, true)}
                title={isFa ? 'هم‌اندازه صفحه' : 'Fit Page'}
                className={`min-h-[38px] sm:min-h-0 sm:h-7 px-2 rounded-[var(--vr-radius-sm)] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap ${
                  activeView.fitMode === 'fit-page'
                    ? 'bg-[var(--vr-primary)] text-[var(--vr-primary-ink)]'
                    : 'bg-[var(--vr-surface)] border border-[var(--vr-border)] text-[var(--vr-ink)] hover:bg-[var(--vr-surface-elevated)]'
                }`}
              >
                <Maximize2 className="w-3 h-3 shrink-0" />
                <span className="hidden sm:inline">{isFa ? 'کل صفحه' : 'Fit Page'}</span>
              </button>

              {canDraw && canControlView && (
                <button
                  type="button"
                  aria-pressed={panMode}
                  onClick={() => setPanMode((p) => !p)}
                  title={isFa ? 'ابزار جابجایی صفحه (یا Space)' : 'Pan / Hand tool (or hold Space)'}
                  className={`min-h-[38px] sm:min-h-0 sm:h-7 px-2 rounded-[var(--vr-radius-sm)] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                    panMode
                      ? 'bg-[var(--vr-accent)] text-white'
                      : 'bg-[var(--vr-surface)] border border-[var(--vr-border)] text-[var(--vr-ink)] hover:bg-[var(--vr-surface-elevated)]'
                  }`}
                >
                  <Hand className="w-3 h-3 shrink-0" />
                  <span className="hidden md:inline">{isFa ? 'جابجایی' : 'Pan'}</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Independent View Subtle Privacy Banner */}
        {isIndependent && (
          <div
            data-testid="pdf-independent-banner"
            className="px-2.5 py-1 rounded-[var(--vr-radius-sm)] bg-[var(--vr-warm-soft)] border border-[var(--vr-warm)]/30 text-[11px] font-medium text-[var(--vr-ink)] flex flex-wrap items-center justify-between gap-2"
          >
            <div className="flex items-center gap-1.5">
              <Eye className="w-3.5 h-3.5 text-[var(--vr-warm)] shrink-0" />
              <span>
                {isFa
                  ? 'نمای مستقل — نمای سند شما خصوصی است و روی نمای مدرس یا دیگران تأثیری ندارد.'
                  : 'Independent View — Your document view is private.'}
              </span>
            </div>
            <span className="text-[var(--vr-muted)]">
              {isFa
                ? 'حاشیه‌نویسی‌ها همچنان برای کل کلاس همگام می‌شوند.'
                : 'Annotations remain globally synchronized.'}
            </span>
          </div>
        )}
      </div>

      {/* PDF Page + Global Annotation Layer */}
      <div className="flex-1 min-h-0 relative">
        {loading || !pdfDocument || !backdropUrl || !displaySize ? (
          <div className="h-full min-h-[280px] flex flex-col items-center justify-center gap-3 text-[var(--vr-muted)] rounded-[var(--vr-radius-lg)] border border-[var(--vr-border)] bg-[var(--vr-surface)]">
            <div className="w-9 h-9 rounded-full border-[3px] border-[var(--vr-accent)]/20 border-t-[var(--vr-primary)] animate-spin" />
            <span className="text-sm">{isFa ? 'در حال آماده‌سازی سند...' : 'Preparing PDF presentation…'}</span>
          </div>
        ) : (
          <WhiteboardCanvas
            key={`pdf-board-${asset.id}`}
            ops={ops}
            canDraw={canDraw}
            locale={locale}
            authorKey={authorKey}
            remoteDrafts={remoteDrafts}
            remoteLasers={remoteLasers}
            controlledPageIndex={safePageIndex}
            hidePageControls={true}
            explicitSurfaceSize={displaySize}
            viewportRef={viewportRef}
            onViewportScroll={handleViewportScroll}
            onViewportWheel={handleViewportWheel}
            panMode={panMode && canControlView}
            canPan={canControlView}
            onEmitOp={onEmitOp}
            onEmitDraft={onEmitDraft}
            onEmitLaser={onEmitLaser}
            canNavigatePages={canControlView}
            allowImageBackdrop={false}
            documentAssetId={asset.id}
            pageCountOverride={numPages}
            surfaceAspectRatio={aspectRatio}
            logicalWidth={logicalWidth}
            logicalHeight={logicalHeight}
            backdropImageUrl={backdropUrl}
            backdropOpacity={1}
          />
        )}

        {/* Bottom Corner Compact Pager Pill + Stage Fullscreen Toggle (matches tablet showcase) */}
        {!loading && pdfDocument && numPages > 0 && (
          <div className="pointer-events-none absolute inset-x-3 bottom-3 z-30 flex items-center justify-between gap-2">
            <div className="pointer-events-auto inline-flex items-center gap-1 px-1.5 py-1 rounded-[12px] bg-[#0B0910]/82 border border-white/12 text-[#F5F1F8] shadow-md">
              <button
                type="button"
                disabled={!canControlView || safePageIndex <= 0}
                onClick={() => applyViewUpdate({ pageIndex: safePageIndex - 1, viewportX: 0, viewportY: 0 }, true)}
                aria-label={isFa ? 'صفحه قبل' : 'Previous slide'}
                className="h-8 w-8 rounded-[8px] inline-flex items-center justify-center hover:bg-white/10 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
              >
                {isFa ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
              </button>
              <span className="px-1.5 text-xs font-mono-tabular font-medium">
                {formatNumber(safePageIndex + 1, locale)} / {formatNumber(numPages, locale)}
              </span>
              <button
                type="button"
                disabled={!canControlView || safePageIndex >= numPages - 1}
                onClick={() => applyViewUpdate({ pageIndex: safePageIndex + 1, viewportX: 0, viewportY: 0 }, true)}
                aria-label={isFa ? 'صفحه بعد' : 'Next slide'}
                className="h-8 w-8 rounded-[8px] inline-flex items-center justify-center hover:bg-white/10 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
              >
                {isFa ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
              </button>
            </div>

            {onToggleFullscreen && (
              <button
                type="button"
                onClick={onToggleFullscreen}
                aria-label={isFullscreen ? (isFa ? 'خروج از تمام‌صفحه' : 'Exit fullscreen') : isFa ? 'تمام‌صفحه سند' : 'Fullscreen presentation'}
                className="pointer-events-auto h-10 w-10 rounded-[12px] bg-[#0B0910]/82 border border-white/12 text-[#F5F1F8] inline-flex items-center justify-center hover:bg-white/15 shadow-md cursor-pointer"
              >
                {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
