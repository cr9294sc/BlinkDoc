export async function buildPatchedWorkbookBytes(options: {
  sourceBytes: Uint8Array;
  sheetPatches: ReadonlyMap<string, ReadonlyMap<string, string>>;
}): Promise<Uint8Array> {
  const XLSX = await import('xlsx');
  const workbook = XLSX.read(options.sourceBytes, { type: 'array', cellFormula: true });

  for (const [sheetName, cellMap] of options.sheetPatches.entries()) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;

    const currentRange = sheet['!ref']
      ? XLSX.utils.decode_range(sheet['!ref'])
      : { s: { r: 0, c: 0 }, e: { r: 0, c: 0 } };

    for (const [coordKey, nextValue] of cellMap.entries()) {
      const [rowStr, colStr] = coordKey.split(':');
      const rowOffset = Number(rowStr);
      const colOffset = Number(colStr);
      if (Number.isNaN(rowOffset) || Number.isNaN(colOffset)) continue;

      const targetRow = currentRange.s.r + rowOffset;
      const targetCol = currentRange.s.c + colOffset;
      const cellAddress = XLSX.utils.encode_cell({ r: targetRow, c: targetCol });

      const numericCandidate = nextValue.trim() !== '' ? Number(nextValue) : Number.NaN;
      const existingCell = sheet[cellAddress] as Record<string, unknown> | undefined;

      if (nextValue.startsWith('=')) {
        sheet[cellAddress] = { ...(existingCell ?? {}), t: 'n', f: nextValue.slice(1) };
      } else if (!Number.isNaN(numericCandidate) && Number.isFinite(numericCandidate)) {
        const nextCell: Record<string, unknown> = { ...(existingCell ?? {}), t: 'n', v: numericCandidate };
        delete nextCell.f;
        delete nextCell.w;
        sheet[cellAddress] = nextCell;
      } else {
        const nextCell: Record<string, unknown> = { ...(existingCell ?? {}), t: 's', v: nextValue };
        delete nextCell.f;
        delete nextCell.w;
        sheet[cellAddress] = nextCell;
      }

      if (targetRow > currentRange.e.r) currentRange.e.r = targetRow;
      if (targetCol > currentRange.e.c) currentRange.e.c = targetCol;
    }

    sheet['!ref'] = XLSX.utils.encode_range(currentRange);
  }

  const output = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
  return new Uint8Array(output);
}
