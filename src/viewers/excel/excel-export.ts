import { escapeHtml } from '$lib/services/export';
import type { TabularPage } from '$lib/types/document';

export function buildExcelExportHtml(options: {
  sheetName: string;
  page: TabularPage | null;
  patchedCells: ReadonlyMap<string, string>;
}): string {
  if (!options.page) return '';
  const headCells = options.page.headers.map((header) => `<th>${escapeHtml(header)}</th>`).join('');
  const bodyRows = options.page.rows
    .map((row) => {
      const cells = row.cells
        .map((cell, colIdx) => {
          const patched = options.patchedCells.get(`${row.rowIndex}:${colIdx}`) ?? cell;
          return `<td>${escapeHtml(patched)}</td>`;
        })
        .join('');
      return `<tr>${cells}</tr>`;
    })
    .join('');
  return `<h2>${escapeHtml(options.sheetName)}</h2><table><thead><tr>${headCells}</tr></thead><tbody>${bodyRows}</tbody></table>`;
}

export function toExcelPlainText(page: TabularPage | null): string {
  if (!page) return '';
  return [page.headers.join('\t'), ...page.rows.map((row) => row.cells.join('\t'))].join('\n');
}
