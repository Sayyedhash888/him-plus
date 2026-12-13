import { useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import PdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?worker';
import {
  ChevronLeft,
  ChevronRight,
  FileText,
  FolderOpen,
  Minus,
  Plus,
  RotateCw,
  Search,
} from 'lucide-react';
import { him } from '../../lib/bridge';
import { cn } from '../../lib/utils';

let workerConfigured = false;
function ensurePdfWorker(): void {
  if (workerConfigured) return;
  workerConfigured = true;
  pdfjsLib.GlobalWorkerOptions.workerPort = new PdfWorker();
}

function PdfPageCanvas({
  doc,
  pageNumber,
  scale,
  rotation,
  isMatched,
  registerRef,
}: {
  doc: pdfjsLib.PDFDocumentProxy;
  pageNumber: number;
  scale: number;
  rotation: number;
  isMatched: boolean;
  registerRef(page: number, el: HTMLDivElement | null): void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);

  useEffect(() => {
    let cancelled = false;
    let renderTask: pdfjsLib.RenderTask | null = null;

    const render = async () => {
      const page = await doc.getPage(pageNumber);
      if (cancelled) return;
      const viewport = page.getViewport({ scale, rotation });
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      setSize({ width: Math.ceil(viewport.width), height: Math.ceil(viewport.height) });

      const canvas = canvasRef.current;
      if (!canvas) return;
      canvas.width = Math.floor(viewport.width * dpr);
      canvas.height = Math.floor(viewport.height * dpr);
      canvas.style.width = `${Math.ceil(viewport.width)}px`;
      canvas.style.height = `${Math.ceil(viewport.height)}px`;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      renderTask = page.render({ canvasContext: ctx, viewport });
      await renderTask.promise;
    };

    void render().catch(() => undefined);

    return () => {
      cancelled = true;
      renderTask?.cancel();
    };
  }, [doc, pageNumber, scale, rotation]);

  return (
    <div
      ref={(el) => registerRef(pageNumber, el)}
      data-page={pageNumber}
      className={cn(
        'relative mx-auto bg-white shadow-panel transition-shadow',
        isMatched && 'ring-2 ring-accent',
      )}
      style={size ? { width: size.width, height: size.height } : undefined}
    >
      <canvas ref={canvasRef} className="block" />
      <span className="pointer-events-none absolute bottom-2 right-2 rounded bg-ink-900/75 px-1.5 py-0.5 font-mono text-[8.5px] text-mist-dim">
        {pageNumber}
      </span>
    </div>
  );
}

/** In-app PDF viewer powered by pdfjs-dist for cheatsheets, specs, and docs. */
export function PdfViewer({
  pdfBytes,
  name,
  path,
}: {
  pdfBytes?: Uint8Array;
  name: string;
  path: string;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const pageRefs = useRef(new Map<number, HTMLDivElement>());
  const [doc, setDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageInput, setPageInput] = useState('1');
  const [zoom, setZoom] = useState(1.1);
  const [fitWidth, setFitWidth] = useState(true);
  const [rotation, setRotation] = useState(0);
  const [baseWidth, setBaseWidth] = useState(612);
  const [containerWidth, setContainerWidth] = useState(800);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [matchedPages, setMatchedPages] = useState<number[]>([]);
  const [matchIndex, setMatchIndex] = useState(0);

  useEffect(() => {
    const container = scrollRef.current;
    if (!container) return;
    const updateWidth = () => {
      setContainerWidth(Math.max(320, container.clientWidth - 48));
    };
    updateWidth();
    const observer = new ResizeObserver(updateWidth);
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!pdfBytes) return;
    let cancelled = false;
    let loadedDoc: pdfjsLib.PDFDocumentProxy | null = null;
    setError(null);
    setDoc(null);
    setNumPages(0);
    setCurrentPage(1);
    setPageInput('1');
    setMatchedPages([]);
    setMatchIndex(0);

    ensurePdfWorker();
    const loadingTask = pdfjsLib.getDocument({ data: pdfBytes.slice() });
    void loadingTask.promise
      .then(async (pdf) => {
        if (cancelled) {
          await pdf.destroy();
          return;
        }
        loadedDoc = pdf;
        const firstPage = await pdf.getPage(1);
        const vp = firstPage.getViewport({ scale: 1, rotation: 0 });
        if (!cancelled) {
          setBaseWidth(vp.width || 612);
          setNumPages(pdf.numPages);
          setDoc(pdf);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Could not render PDF.');
        }
      });

    return () => {
      cancelled = true;
      void loadingTask.destroy().catch(() => undefined);
      if (loadedDoc) void loadedDoc.destroy().catch(() => undefined);
    };
  }, [pdfBytes]);

  useEffect(() => {
    if (!doc || !searchQuery.trim()) {
      setMatchedPages([]);
      setMatchIndex(0);
      return;
    }
    let cancelled = false;
    const q = searchQuery.trim().toLowerCase();
    void (async () => {
      const hits: number[] = [];
      for (let i = 1; i <= doc.numPages; i += 1) {
        if (cancelled) return;
        const page = await doc.getPage(i);
        const content = await page.getTextContent();
        const text = content.items
          .map((item) => ('str' in item ? item.str : ''))
          .join(' ')
          .toLowerCase();
        if (text.includes(q)) hits.push(i);
      }
      if (!cancelled) {
        setMatchedPages(hits);
        setMatchIndex(0);
        if (hits[0]) jumpToPage(hits[0]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [doc, searchQuery]);

  const jumpToPage = (page: number) => {
    const clamped = Math.max(1, Math.min(numPages || 1, page));
    setCurrentPage(clamped);
    setPageInput(String(clamped));
    pageRefs.current.get(clamped)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleScroll = () => {
    const container = scrollRef.current;
    if (!container || numPages === 0) return;
    const top = container.scrollTop + 40;
    let visible = 1;
    for (let i = 1; i <= numPages; i += 1) {
      const el = pageRefs.current.get(i);
      if (el && el.offsetTop <= top) visible = i;
    }
    if (visible !== currentPage) {
      setCurrentPage(visible);
      setPageInput(String(visible));
    }
  };

  if (!pdfBytes) {
    return (
      <div className="flex h-full items-center justify-center bg-ink-950 text-[10px] text-mist-faint">
        Loading PDF…
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex h-full flex-col items-center justify-center bg-ink-950 px-6 text-center">
        <div className="text-[11px] font-medium text-coral-soft">Could not open PDF</div>
        <p className="mt-1 max-w-[360px] text-[10px] text-mist-faint">{error}</p>
      </div>
    );
  }

  const effectiveScale = fitWidth
    ? Math.max(0.4, Math.min(3, containerWidth / baseWidth))
    : zoom;

  const changeZoom = (next: number) => {
    setFitWidth(false);
    setZoom(Math.min(3, Math.max(0.4, next)));
  };

  const stepMatch = (delta: number) => {
    if (matchedPages.length === 0) return;
    const next = (matchIndex + delta + matchedPages.length) % matchedPages.length;
    setMatchIndex(next);
    jumpToPage(matchedPages[next]);
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-ink-950">
      <div className="flex h-8 shrink-0 items-center gap-1.5 border-b border-line bg-ink-900/60 px-2.5">
        <FileText size={11} className="shrink-0 text-coral-soft" />
        <span className="shrink-0 text-[9px] uppercase tracking-[0.1em] text-mist-ghost">
          PDF
        </span>
        <span className="min-w-0 max-w-[180px] truncate font-mono text-[9.5px] text-mist-dim">
          {name}
        </span>

        {numPages > 0 && (
          <div className="ml-2 flex items-center gap-0.5 border-l border-line pl-2">
            <button
              onClick={() => jumpToPage(currentPage - 1)}
              disabled={currentPage <= 1}
              className="flex h-5 w-5 items-center justify-center rounded text-mist-faint hover:bg-ink-750 hover:text-mist disabled:opacity-35"
              title="Previous page"
            >
              <ChevronLeft size={10} />
            </button>
            <input
              value={pageInput}
              onChange={(e) => setPageInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  const parsed = Number(pageInput);
                  if (Number.isFinite(parsed)) jumpToPage(Math.floor(parsed));
                }
              }}
              onBlur={() => {
                const parsed = Number(pageInput);
                if (Number.isFinite(parsed)) jumpToPage(Math.floor(parsed));
                else setPageInput(String(currentPage));
              }}
              className="h-5 w-9 rounded border border-line bg-ink-950 text-center font-mono text-[9px] text-mist outline-none focus:border-accent/50"
              aria-label="Page number"
            />
            <span className="px-1 font-mono text-[8.5px] text-mist-ghost">/ {numPages}</span>
            <button
              onClick={() => jumpToPage(currentPage + 1)}
              disabled={currentPage >= numPages}
              className="flex h-5 w-5 items-center justify-center rounded text-mist-faint hover:bg-ink-750 hover:text-mist disabled:opacity-35"
              title="Next page"
            >
              <ChevronRight size={10} />
            </button>
          </div>
        )}

        <div className="ml-auto flex shrink-0 items-center gap-1">
          <div className="hidden items-center gap-1 rounded border border-line bg-ink-950/80 px-1.5 sm:flex">
            <Search size={9} className="text-mist-ghost" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') stepMatch(e.shiftKey ? -1 : 1);
              }}
              placeholder="Find in PDF…"
              className="h-5 w-24 bg-transparent text-[9px] text-mist placeholder:text-mist-ghost outline-none"
            />
            {searchQuery.trim() && (
              <span className="font-mono text-[8px] text-mist-faint">
                {matchedPages.length > 0 ? `${matchIndex + 1}/${matchedPages.length}` : '0'}
              </span>
            )}
          </div>

          <button
            onClick={() => changeZoom(effectiveScale / 1.15)}
            className="flex h-5 w-5 items-center justify-center rounded text-mist-faint hover:bg-ink-750 hover:text-mist"
            title="Zoom out"
          >
            <Minus size={10} />
          </button>
          <span className="w-10 text-center font-mono text-[8.5px] text-mist-faint">
            {fitWidth ? 'Fit' : `${Math.round(effectiveScale * 100)}%`}
          </span>
          <button
            onClick={() => changeZoom(effectiveScale * 1.15)}
            className="flex h-5 w-5 items-center justify-center rounded text-mist-faint hover:bg-ink-750 hover:text-mist"
            title="Zoom in"
          >
            <Plus size={10} />
          </button>
          <button
            onClick={() => setFitWidth(true)}
            className={cn(
              'flex h-5 items-center rounded border px-1.5 text-[8.5px]',
              fitWidth
                ? 'border-accent/25 bg-accent/[0.06] text-accent-soft'
                : 'border-line text-mist-faint hover:text-mist',
            )}
            title="Fit width"
          >
            Fit
          </button>
          <button
            onClick={() => changeZoom(1)}
            className="flex h-5 items-center rounded border border-line px-1.5 text-[8.5px] text-mist-faint hover:text-mist"
            title="100%"
          >
            100%
          </button>
          <button
            onClick={() => setRotation((r) => (r + 90) % 360)}
            className="flex h-5 w-5 items-center justify-center rounded text-mist-faint hover:bg-ink-750 hover:text-mist"
            title="Rotate 90°"
          >
            <RotateCw size={10} />
          </button>
          <button
            onClick={() => him.app.showItemInFolder(path)}
            className="flex h-5 w-5 items-center justify-center rounded text-mist-faint hover:bg-ink-750 hover:text-mist"
            title="Reveal in file explorer"
          >
            <FolderOpen size={10} />
          </button>
        </div>
      </div>

      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="thin-scrollbar min-h-0 flex-1 overflow-y-auto bg-ink-950 p-4"
      >
        {!doc ? (
          <div className="flex h-full items-center justify-center text-[10px] text-mist-faint">
            Rendering PDF…
          </div>
        ) : (
          <div className="space-y-4 pb-8">
            {Array.from({ length: numPages }, (_, idx) => {
              const pageNum = idx + 1;
              return (
                <PdfPageCanvas
                  key={`${pageNum}-${rotation}`}
                  doc={doc}
                  pageNumber={pageNum}
                  scale={effectiveScale}
                  rotation={rotation}
                  isMatched={matchedPages.includes(pageNum)}
                  registerRef={(p, el) => {
                    if (el) pageRefs.current.set(p, el);
                    else pageRefs.current.delete(p);
                  }}
                />
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
