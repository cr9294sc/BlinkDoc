export function createLatestOnly() {
  let activeController: AbortController | null = null;

  return async function runLatest<T>(task: (signal: AbortSignal) => Promise<T>): Promise<T> {
    activeController?.abort();
    const controller = new AbortController();
    activeController = controller;

    const result = await task(controller.signal);
    if (controller.signal.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    return result;
  };
}

export function isAbortError(reason: unknown): boolean {
  return reason instanceof DOMException && reason.name === 'AbortError';
}
