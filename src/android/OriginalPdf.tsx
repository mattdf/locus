import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";

GlobalWorkerOptions.workerSrc = workerUrl;

export default function OriginalPdf({ source, initialPage, onClose }: {
  source: Blob | string;
  initialPage: number;
  onClose: () => void;
}) {
  const [document, setDocument] = useState<PDFDocumentProxy>();
  const [page, setPage] = useState(initialPage);
  const [pageInput, setPageInput] = useState(String(initialPage));
  const [zoom, setZoom] = useState(1);
  const [width, setWidth] = useState(0);
  const [error, setError] = useState("");
  const [rendering, setRendering] = useState(true);
  const canvas = useRef<HTMLCanvasElement>(null);
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const url = typeof source === "string" ? source : URL.createObjectURL(source);
    const task = getDocument({
      url,
      cMapUrl: `${import.meta.env.BASE_URL}pdfjs/cmaps/`,
      standardFontDataUrl: `${import.meta.env.BASE_URL}pdfjs/standard_fonts/`,
      wasmUrl: `${import.meta.env.BASE_URL}pdfjs/wasm/`,
      enableXfa: false,
    });
    let live = true;
    void task.promise.then((pdf) => {
      if (!live) return;
      setDocument(pdf);
      setPage(Math.min(pdf.numPages, initialPage));
      setPageInput(String(Math.min(pdf.numPages, initialPage)));
    }).catch((reason) => { if (live) setError(reason instanceof Error ? reason.message : "Could not open the original PDF."); });
    return () => {
      live = false;
      void task.destroy().catch(() => {});
      if (typeof source !== "string") URL.revokeObjectURL(url);
    };
  }, [source, initialPage]);

  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setWidth(element.clientWidth));
    observer.observe(element);
    setWidth(element.clientWidth);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!document || !canvas.current || !width) return;
    const target = canvas.current;
    let task: ReturnType<Awaited<ReturnType<PDFDocumentProxy["getPage"]>>["render"]> | undefined;
    let live = true;
    setRendering(true);
    setError("");
    void document.getPage(page).then(async (pdfPage) => {
      if (!live) return;
      const baseWidth = pdfPage.getViewport({ scale: 1 }).width;
      const viewport = pdfPage.getViewport({ scale: Math.max(1, width - 24) * zoom / baseWidth });
      const density = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(8_000_000 / (viewport.width * viewport.height)));
      target.width = Math.ceil(viewport.width * density);
      target.height = Math.ceil(viewport.height * density);
      target.style.width = `${Math.ceil(viewport.width)}px`;
      target.style.height = `${Math.ceil(viewport.height)}px`;
      task = pdfPage.render({ canvas: target, viewport, transform: [density, 0, 0, density, 0, 0] });
      await task.promise;
      if (live) setRendering(false);
    }).catch((reason) => {
      if (live) setError(reason instanceof Error ? reason.message : "Could not render this page.");
    });
    return () => { live = false; task?.cancel(); };
  }, [document, page, width, zoom]);

  function jump(next: number) {
    if (!document) return;
    const index = Math.max(1, Math.min(document.numPages, Math.trunc(next) || page));
    setPage(index);
    setPageInput(String(index));
    scroller.current?.scrollTo(0, 0);
  }

  return (
    <div className="android-original" role="dialog" aria-label="Original PDF">
      <header className="android-library__bar">
        <button type="button" onClick={onClose}><ChevronLeft size={16} /> Back to study</button>
        <span>Original PDF</span>
      </header>
      <div className="android-original__controls">
        <button type="button" aria-label="Previous PDF page" disabled={page <= 1} onClick={() => jump(page - 1)}><ChevronLeft size={16} /></button>
        <form onSubmit={(event) => { event.preventDefault(); jump(Number(pageInput)); }}>
          <input inputMode="numeric" aria-label="Original PDF page" value={pageInput} onChange={(event) => setPageInput(event.target.value)} />
          <span> / {document?.numPages ?? "…"}</span>
        </form>
        <button type="button" aria-label="Next PDF page" disabled={!document || page >= document.numPages} onClick={() => jump(page + 1)}><ChevronRight size={16} /></button>
        <button type="button" aria-label="Zoom out" disabled={zoom <= 1} onClick={() => setZoom((value) => Math.max(1, value - 0.25))}>−</button>
        <button type="button" aria-label="Zoom in" disabled={zoom >= 3} onClick={() => setZoom((value) => Math.min(3, value + 0.25))}>+</button>
      </div>
      <div className="android-original__page" ref={scroller}>
        {error ? <p role="alert">{error}</p> : rendering && <p role="status">Rendering page…</p>}
        <canvas ref={canvas} aria-label={`Original PDF page ${page}`} hidden={Boolean(error) || rendering} />
      </div>
    </div>
  );
}
