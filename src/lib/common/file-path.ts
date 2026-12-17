export function getFileName(filePath: string): string {
  if (!filePath) return '';
  const segments = filePath.split(/[\\/]/);
  return segments[segments.length - 1] || filePath;
}

export function getFileExtension(filePathOrName: string): string {
  const fileName = getFileName(filePathOrName);
  const dotIndex = fileName.lastIndexOf('.');
  if (dotIndex <= 0) return '';
  return fileName.slice(dotIndex + 1).toLowerCase();
}

export function getParentDirectory(filePath: string): string {
  const lastSlash = Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\'));
  if (lastSlash <= 0) return '';
  return filePath.slice(0, lastSlash);
}

export function toSafeFileBaseName(rawTitle: string): string {
  const cleaned = rawTitle.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/\.[^.]+$/, '');
  return cleaned || 'document';
}
