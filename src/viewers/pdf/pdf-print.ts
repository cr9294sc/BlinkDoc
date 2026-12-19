import type { PDFDocumentProxy } from 'pdfjs-dist';
import { escapeHtml } from '$lib/services/export';

const PRINT_FRAME_TIMEOUT_MS = 60_000;
const PDF_PRINT_RENDER_SCALE = 1.5;

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/png');
  });
}

function revokeObjectUrls(urls: string[]): void {
  for (const url of urls) {
    URL.revokeObjectURL(url);
  }
  urls.length = 0;
}

async function waitForImagesDecoded(doc: Document): Promise<void> {
  const images = Array.from(doc.querySelectorAll('img'));
  await Promise.all(
    images.map(async (img) => {
      if (img.complete) {
        await img.decode().catch(() => {});
        return;
      }
      await new Promise<void>((resolve) => {
        img.addEventListener('load', () => resolve(), { once: true });
        img.addEventListener('error', () => resolve(), { once: true });
      });
      await img.decode().catch(() => {});
    }),
  );
}

export async function printPdfDocument(options: {
  pdfDoc: PDFDocumentProxy;
  title: string;
  rotationDegrees: number;
}): Promise<void> {
  const { pdfDoc, title, rotationDegrees } = options;
  const tempCanvas = document.createElement('canvas');
  const tempCtx = tempCanvas.getContext('2d');
  if (!tempCtx) return;

  const blobUrls: string[] = [];
  try {
    for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
      const page = await pdfDoc.getPage(pageNum);
      const viewport = page.getViewport({ scale: PDF_PRINT_RENDER_SCALE, rotation: rotationDegrees });
      tempCanvas.width = viewport.width;
      tempCanvas.height = viewport.height;
      await page.render({ canvasContext: tempCtx, viewport }).promise;
      const blob = await canvasToPngBlob(tempCanvas);
      if (blob) {
        blobUrls.push(URL.createObjectURL(blob));
      }
    }
  } catch (reason) {
    revokeObjectUrls(blobUrls);
    throw reason;
  }

  if (blobUrls.length === 0) {
    return;
  }

  const pagesHtml = blobUrls
    .map(
      (imgSrc, idx) =>
        `<div class="pdf-print-page" style="page-break-after:${idx < blobUrls.length - 1 ? 'always' : 'auto'}"><img src="${imgSrc}" /></div>`,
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

  const removeFrame = () => {
    revokeObjectUrls(blobUrls);
    if (document.body.contains(frame)) {
      document.body.removeChild(frame);
    }
  };

  const frameDoc = frame.contentWindow?.document;
  if (!frameDoc || !frame.contentWindow) {
    removeFrame();
    return;
  }

  frameDoc.open();
  frameDoc.write(html);
  frameDoc.close();

  frame.contentWindow.addEventListener('afterprint', removeFrame, { once: true });
  await waitForImagesDecoded(frameDoc);
  frame.contentWindow?.focus();
  frame.contentWindow?.print();
  setTimeout(removeFrame, PRINT_FRAME_TIMEOUT_MS);
}
