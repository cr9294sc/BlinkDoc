export async function buildPatchedWorkbookBytes(options: {
  sourceBytes: Uint8Array;
  sheetPatches: ReadonlyMap<string, ReadonlyMap<string, string>>;
}): Promise<Uint8Array> {
  const XLSX = await import('xlsx');
  const workbook = XLSX.read(options.sourceBytes, { type: 'array' });

  for (const [sheetName, cellMap] of options.sheetPatches.entries()) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;
    const matrix = XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1, defval: '' });

    for (const [coordKey, nextValue] of cellMap.entries()) {
      const [rowStr, colStr] = coordKey.split(':');
      const rowIdx = Number(rowStr);
      const colIdx = Number(colStr);
      if (Number.isNaN(rowIdx) || Number.isNaN(colIdx)) continue;
      while (matrix.length <= rowIdx) matrix.push([]);
      while (matrix[rowIdx].length <= colIdx) matrix[rowIdx].push('');
      matrix[rowIdx][colIdx] = nextValue;
    }

    workbook.Sheets[sheetName] = XLSX.utils.aoa_to_sheet(matrix);
  }

  const output = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
  return new Uint8Array(output);
}
