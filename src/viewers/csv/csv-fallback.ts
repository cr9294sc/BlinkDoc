import type { TabularPage } from '$lib/types/document';

export function buildInMemoryCsvPage(options: {
  text: string;
  isTsv: boolean;
  searchQuery: string;
  pageIndex: number;
  pageSize: number;
}): TabularPage {
  const delimiter = options.isTsv ? '\t' : ',';
  const parsedRows: string[][] = [];
  let currentRow: string[] = [];
  let cell = '';
  let isQuoted = false;

  for (let idx = 0; idx < options.text.length; idx++) {
    const ch = options.text[idx];
    if (isQuoted) {
      if (ch === '"' && options.text[idx + 1] === '"') {
        cell += '"';
        idx += 1;
      } else if (ch === '"') {
        isQuoted = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      isQuoted = true;
    } else if (ch === delimiter) {
      currentRow.push(cell);
      cell = '';
    } else if (ch === '\n') {
      currentRow.push(cell);
      parsedRows.push(currentRow);
      currentRow = [];
      cell = '';
    } else if (ch !== '\r') {
      cell += ch;
    }
  }
  currentRow.push(cell);
  if (currentRow.some((entry) => entry.length > 0)) parsedRows.push(currentRow);

  const headers = parsedRows[0] ?? [];
  const rows = parsedRows.slice(1);
  const cleanQuery = options.searchQuery.trim().toLowerCase();
  const matched = rows
    .map((cells, idx) => ({ rowIndex: idx + 1, cells }))
    .filter(
      (row) => !cleanQuery || row.cells.some((value) => value.toLowerCase().includes(cleanQuery)),
    );

  const safePage = Math.min(options.pageIndex, Math.max(1, Math.ceil(matched.length / options.pageSize)));
  const start = (safePage - 1) * options.pageSize;
  return {
    headers,
    rows: matched.slice(start, start + options.pageSize),
    pageIndex: safePage,
    pageSize: options.pageSize,
    totalRows: rows.length,
    totalMatchedRows: matched.length,
    totalColumns: headers.length,
  };
}
