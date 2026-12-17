import { escapeHtml } from '$lib/services/export';

const PRINT_FRAME_TIMEOUT_MS = 60_000;
const PRINT_READY_DELAY_MS = 250;
const PDF_PRINT_RENDER_SCALE = 1.5;

export async function printPdfDocument(options: {
  pdfDoc: {
    numPages: number;
    getPage: (pageNumber: number) => Promise<{
      getViewport: (opts: { scale: number; rotation: number }) => { width: number; height: number };
      render: (opts: {
        canvasContext: CanvasRenderingContext2D;
        viewport: { width: number; height: number };
      }) => { promise: Promise<void> };
    }>;
  };
  title: string;
  rotationDegrees: number;
}): Promise<void> {
  const { pdfDoc, title, rotationDegrees } = options;
  const tempCanvas = document.createElement('canvas');
  const tempCtx = tempCanvas.getContext('2d');
  if (!tempCtx) return;

  const pageImages: string[] = [];
  for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
    const page = await pdfDoc.getPage(pageNum);
    const viewport = page.getViewport({ scale: PDF_PRINT_RENDER_SCALE, rotation: rotationDegrees });
    tempCanvas.width = viewport.width;
    tempCanvas.height = viewport.height;
    await page.render({ canvasContext: tempCtx, viewport }).promise;
    pageImages.push(tempCanvas.toDataURL('image/png'));
  }

  const pagesHtml = pageImages
    .map(
      (imgSrc, idx) =>
        `<div class="pdf-print-page" style="page-break-after:${idx < pageImages.length - 1 ? 'always' : 'auto'}"><img src="${imgSrc}" /></div>`,
    )
    .join('');

  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
    <style>
      @page { size: auto; margin: 8mm; }
      html, body { margin: 0; padding: 0; background: #fff; }
      .pdf-print-page { text-align: center; page-break-inside: avoid; }
      img { max-width: 100%; height: auto; display: block; margin: 0 auto; }
    </style></head><body>${pagesHtml}</body></html>`;

  const frame = document.createElement('iframe');
  frame.style.position = 'absolute';
  frame.style.width = '0';
  frame.style.height = '0';
  frame.style.border = 'none';
  document.body.appendChild(frame);

  const frameDoc = frame.contentWindow?.document;
  if (!frameDoc || !frame.contentWindow) {
    document.body.removeChild(frame);
    return;
  }

  frameDoc.open();
  frameDoc.write(html);
  frameDoc.close();

  const removeFrame = () => {
    if (document.body.contains(frame)) document.body.removeChild(frame);
  };
  frame.contentWindow.addEventListener('afterprint', removeFrame);
  setTimeout(() => {
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
    setTimeout(removeFrame, PRINT_FRAME_TIMEOUT_MS);
  }, PRINT_READY_DELAY_MS);
}
