export async function buildDocxBytesFromHtml(bodyHtml: string): Promise<Uint8Array> {
  const fullHtml = `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body>${bodyHtml}</body></html>`;
  const { asBlob } = await import('html-docx-js-typescript');
  const rawResult = (await asBlob(fullHtml)) as ArrayBuffer | Blob | Uint8Array;

  if (rawResult instanceof Uint8Array) {
    return rawResult;
  }
  if (rawResult instanceof ArrayBuffer) {
    return new Uint8Array(rawResult);
  }
  return new Uint8Array(await rawResult.arrayBuffer());
}
