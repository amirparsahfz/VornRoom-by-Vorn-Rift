import React, { useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { WhiteboardDraftState, WhiteboardLaserState, WhiteboardOp } from '../shared/types.ts';
import { type BoardShape, WhiteboardCanvas } from './WhiteboardCanvas.tsx';

// Keep the worker bundled with the exact same PDF.js package version as the display layer.
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface PdfAsset {
  id: string;
  filename: string;
}

interface PdfPresentationProps {
  asset: PdfAsset;
  url: string;
  pageIndex: number;
  locale: 'fa' | 'en';
  canDraw: boolean;
  canNavigatePages: boolean;
  authorKey: string;
  ops: WhiteboardOp[];
  remoteDrafts: Record<string, WhiteboardDraftState>;
  remoteLasers: Record<string, WhiteboardLaserState>;
  onEmitOp: (op: Omit<WhiteboardOp, 'seq'>) => void;
  onEmitDraft: (pageIndex: number, objectId: string, shape: BoardShape | null) => void;
  onEmitLaser: (pageIndex: number, x: number, y: number, active: boolean) => void;
  onPageChange: (pageIndex: number) => void;
}

export const PdfPresentation: React.FC<PdfPresentationProps> = ({
  asset,
  url,
  pageIndex,
  locale,
  canDraw,
  canNavigatePages,
  authorKey,
  ops,
  remoteDrafts,
  remoteLasers,
  onEmitOp,
  onEmitDraft,
  onEmitLaser,
  onPageChange,
}) => {
  const isFa = locale === 'fa';
  const hostRef = useRef<HTMLDivElement | null>(null);
  const renderTaskRef = useRef<{ cancel: () => void } | null>(null);
  const [pdfDocument, setPdfDocument] = useState<any>(null);
  const [numPages, setNumPages] = useState(0);
  const [backdropUrl, setBackdropUrl] = useState<string | null>(null);
  const [aspectRatio, setAspectRatio] = useState<number | null>(null);
  const [containerSize, setContainerSize] = useState({ width: 0, height: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    const abortController = new AbortController();
    let loadingTask: ReturnType<typeof pdfjsLib.getDocument> | null = null;
    setLoading(true);
    setError('');
    setBackdropUrl(null);
    setPdfDocument(null);
    setNumPages(0);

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

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const update = () => {
      const rect = host.getBoundingClientRect();
      setContainerSize({ width: rect.width, height: rect.height });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(host);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!pdfDocument || !containerSize.width || !containerSize.height || numPages <= 0) return;
    let cancelled = false;
    let renderTask: { cancel: () => void; promise: Promise<void> } | null = null;
    renderTaskRef.current?.cancel();

    const renderPage = async () => {
      setError('');
      try {
        const safePage = Math.max(0, Math.min(numPages - 1, Math.trunc(pageIndex)));
        const page = await pdfDocument.getPage(safePage + 1);
        if (cancelled) return;
        const baseViewport = page.getViewport({ scale: 1 });
        const ratio = baseViewport.width / baseViewport.height;
        setAspectRatio(ratio);

        // Reserve space for the annotation toolbar and keep raster output sharp without
        // generating huge canvases on Retina / high-DPI displays.
        const fitWidth = Math.max(240, containerSize.width - 28);
        const fitHeight = Math.max(240, containerSize.height - 118);
        const fitScale = Math.min(fitWidth / baseViewport.width, fitHeight / baseViewport.height);
        const pixelScale = Math.max(0.35, Math.min(2.2, fitScale * Math.min(window.devicePixelRatio || 1, 2)));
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
        setError('');
        page.cleanup();
        canvas.width = 1;
        canvas.height = 1;
      } catch (cause) {
        if (!cancelled) {
          const message = cause instanceof Error ? cause.message : 'Unable to render this PDF page.';
          setError(message);
        }
      }
    };

    void renderPage();
    return () => {
      cancelled = true;
      renderTask?.cancel();
      if (renderTaskRef.current === renderTask) renderTaskRef.current = null;
    };
  }, [pdfDocument, pageIndex, numPages, containerSize.width, containerSize.height]);

  const logicalWidth = 1280;
  const logicalHeight = aspectRatio && aspectRatio > 0 ? Math.max(320, Math.round(logicalWidth / aspectRatio)) : 720;

  if (error) {
    return (
      <div className="h-full min-h-[320px] flex flex-col items-center justify-center gap-3 p-6 text-center">
        <div className="text-[var(--vr-danger)] font-semibold">{isFa ? 'باز کردن PDF ناموفق بود' : 'PDF could not be opened'}</div>
        <p className="max-w-xl text-xs text-[var(--vr-muted)]">{error}</p>
      </div>
    );
  }

  return (
    <div ref={hostRef} className="h-full min-h-0 w-full relative">
      {loading || !pdfDocument || !backdropUrl || !aspectRatio ? (
        <div className="h-full min-h-[320px] flex flex-col items-center justify-center gap-3 text-[var(--vr-muted)]">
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
          syncedPageIndex={pageIndex}
          onEmitOp={onEmitOp}
          onEmitDraft={onEmitDraft}
          onEmitLaser={onEmitLaser}
          onEmitPageChange={onPageChange}
          canNavigatePages={canNavigatePages}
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
    </div>
  );
};
