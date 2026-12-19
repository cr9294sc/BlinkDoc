const PRINT_CLEANUP_TIMEOUT_MS = 60_000;
const PRINT_READY_DELAY_MS = 250;

export function escapeHtml(rawText: string): string {
  return rawText
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export function buildPrintableHtml(options: { title: string; bodyHtml: string }): string {
  const safeTitle = escapeHtml(options.title);
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>${safeTitle} — BlinkDoc</title>
  <style>
    @page { size: auto; margin: 14mm 16mm; }
    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #0f172a;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
      line-height: 1.65;
    }
    h1, h2, h3, h4 {
      border-bottom: 1px solid #e2e8f0;
      padding-bottom: 0.25em;
      break-after: avoid;
      page-break-after: avoid;
    }
    pre {
      background: #f8fafc;
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      padding: 12px 14px;
      white-space: pre-wrap;
      word-break: break-word;
      font-size: 9pt;
    }
    code {
      background: #f1f5f9;
      padding: 1px 4px;
      border-radius: 4px;
      font-family: 'JetBrains Mono', Consolas, monospace;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin: 14px 0;
      font-size: 9.5pt;
    }
    th, td {
      border: 1px solid #cbd5e1;
      padding: 6px 10px;
      text-align: left;
    }
    th { background: #f1f5f9; }
    tr { break-inside: avoid; page-break-inside: avoid; }
    img { max-width: 100%; height: auto; page-break-inside: avoid; }
    .print-header {
      display: flex;
      justify-content: space-between;
      border-bottom: 1px solid #cbd5e1;
      padding-bottom: 6px;
      margin-bottom: 14px;
      font-size: 10px;
      color: #64748b;
    }
  </style>
</head>
<body>
  <header class="print-header">
    <strong>BLINKDOC</strong>
    <span>${safeTitle}</span>
  </header>
  <main>${options.bodyHtml}</main>
</body>
</html>`;
}

export async function printHtmlDocument(options: {
  title: string;
  bodyHtml: string;
}): Promise<void> {
  const DOMPurifyModule = await import('dompurify');
  const safeBodyHtml = DOMPurifyModule.default.sanitize(options.bodyHtml);

  const frame = document.createElement('iframe');
  frame.style.position = 'absolute';
  frame.style.width = '0px';
  frame.style.height = '0px';
  frame.style.border = 'none';
  document.body.appendChild(frame);

  const frameDoc = frame.contentWindow?.document;
  if (!frameDoc || !frame.contentWindow) {
    document.body.removeChild(frame);
    return;
  }

  frameDoc.open();
  frameDoc.write(buildPrintableHtml({ title: options.title, bodyHtml: safeBodyHtml }));
  frameDoc.close();

  const removeFrame = () => {
    if (document.body.contains(frame)) {
      document.body.removeChild(frame);
    }
  };

  frame.contentWindow.addEventListener('afterprint', removeFrame);
  setTimeout(() => {
    if (frame.contentWindow) {
      frame.contentWindow.focus();
      frame.contentWindow.print();
    }
    setTimeout(removeFrame, PRINT_CLEANUP_TIMEOUT_MS);
  }, PRINT_READY_DELAY_MS);
}

export async function copyPlainText(text: string): Promise<void> {
  await navigator.clipboard.writeText(text);
}
