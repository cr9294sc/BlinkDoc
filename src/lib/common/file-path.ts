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
  if (lastSlash < 0) return '';
  if (lastSlash === 0) return '/';
  return filePath.slice(0, lastSlash);
}

export function joinChildPath(parentDirectory: string, childName: string): string {
  const separator = parentDirectory.includes('\\') && !parentDirectory.includes('/') ? '\\' : '/';
  const trimmedParent =
    parentDirectory.length > 1 ? parentDirectory.replace(/[\\/]+$/, '') : parentDirectory;
  if (trimmedParent === '/' || trimmedParent === '\\') {
    return `${trimmedParent}${childName}`;
  }
  return `${trimmedParent}${separator}${childName}`;
}

export function isPathInsideDirectory(candidatePath: string, directoryPath: string): boolean {
  if (!candidatePath || !directoryPath) return false;
  const normalize = (rawPath: string) =>
    rawPath
      .replace(/\\/g, '/')
      .replace(/\/+$/, '')
      .replace(/^([A-Za-z]):/, (_, drive: string) => `${drive.toLowerCase()}:`);
  const normalizedCandidate = normalize(candidatePath);
  const normalizedDirectory = normalize(directoryPath);
  if (normalizedDirectory === '') return normalizedCandidate.startsWith('/');
  return (
    normalizedCandidate === normalizedDirectory ||
    normalizedCandidate.startsWith(`${normalizedDirectory}/`)
  );
}

export function toSafeFileBaseName(rawTitle: string): string {
  const cleaned = rawTitle.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/\.[^.]+$/, '');
  return cleaned || 'document';
}
