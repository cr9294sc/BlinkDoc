import type { CellPatch, TabularPage } from '$lib/types/document';

function parseDelimitedRows(text: string, isTsv: boolean): string[][] {
  const delimiter = isTsv ? '\t' : ',';
  const parsedRows: string[][] = [];
  let currentRow: string[] = [];
  let cell = '';
  let isQuoted = false;

  for (let idx = 0; idx < text.length; idx++) {
    const ch = text[idx];
    if (isQuoted) {
      if (ch === '"' && text[idx + 1] === '"') {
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
  if (currentRow.some((entry) => entry.length > 0)) {
    parsedRows.push(currentRow);
  }
  return parsedRows;
}

function escapeDelimitedCell(value: string, delimiter: string): string {
  const needsQuotes =
    value.includes(delimiter) ||
    value.includes('"') ||
    value.includes('\n') ||
    value.includes('\r');
  if (!needsQuotes) {
    return value;
  }
  return `"${value.replace(/"/g, '""')}"`;
}

export function buildInMemoryCsvPage(options: {
  text: string;
  isTsv: boolean;
  searchQuery: string;
  pageIndex: number;
  pageSize: number;
}): TabularPage {
  const parsedRows = parseDelimitedRows(options.text, options.isTsv);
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

export function serializePatchedInMemoryCsv(options: {
  text: string;
  isTsv: boolean;
  targetIsTsv?: boolean;
  patches: CellPatch[];
}): string {
  const outputDelimiter = (options.targetIsTsv ?? options.isTsv) ? '\t' : ',';
  const rows = parseDelimitedRows(options.text, options.isTsv);
  if (rows.length === 0 && options.patches.length > 0) {
    rows.push([]);
  }

  for (const patch of options.patches) {
    while (rows.length <= patch.rowIndex) {
      rows.push(new Array<string>(rows[0]?.length ?? 0).fill(''));
    }
    const targetRow = rows[patch.rowIndex];
    while (targetRow.length <= patch.colIndex) {
      targetRow.push('');
    }
    targetRow[patch.colIndex] = patch.value;
  }

  return rows
    .map((row) =>
      row.map((cell) => escapeDelimitedCell(cell, outputDelimiter)).join(outputDelimiter),
    )
    .join('\n');
}
