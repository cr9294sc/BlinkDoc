const binaryBytesByTabId = new Map<string, Uint8Array>();

export function getTabBinaryBytes(tabId: string): Uint8Array | null {
  return binaryBytesByTabId.get(tabId) ?? null;
}

export function setTabBinaryBytes(tabId: string, bytes: Uint8Array): void {
  binaryBytesByTabId.set(tabId, bytes);
}

export function deleteTabBinaryBytes(tabId: string): void {
  binaryBytesByTabId.delete(tabId);
}

export function hasTabBinaryBytes(tabId: string): boolean {
  return binaryBytesByTabId.has(tabId);
}
