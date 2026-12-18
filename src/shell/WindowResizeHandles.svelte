<script lang="ts">
  import { getCurrentWindow } from '@tauri-apps/api/window';

  type ResizeEdgeDirection =
    | 'East'
    | 'North'
    | 'NorthEast'
    | 'NorthWest'
    | 'South'
    | 'SouthEast'
    | 'SouthWest'
    | 'West';

  const RESIZE_HANDLES: ReadonlyArray<{ direction: ResizeEdgeDirection; className: string }> = [
    { direction: 'North', className: 'edge-n' },
    { direction: 'South', className: 'edge-s' },
    { direction: 'East', className: 'edge-e' },
    { direction: 'West', className: 'edge-w' },
    { direction: 'NorthWest', className: 'corner-nw' },
    { direction: 'NorthEast', className: 'corner-ne' },
    { direction: 'SouthWest', className: 'corner-sw' },
    { direction: 'SouthEast', className: 'corner-se' },
  ];

  interface Props {
    isMaximized: boolean;
  }

  let { isMaximized }: Props = $props();

  async function handleResizePointerDown(
    event: PointerEvent,
    direction: ResizeEdgeDirection,
  ): Promise<void> {
    if (event.button !== 0 || isMaximized) return;
    if (
      typeof window === 'undefined' ||
      !('__TAURI_INTERNALS__' in window) ||
      '__BLINKDOC_TEST__' in window
    ) {
      return;
    }
    event.preventDefault();
    try {
      await getCurrentWindow().startResizeDragging(direction);
    } catch {
      // Ignore unsupported resize edge gestures in headless or browser hosts.
    }
  }
</script>

{#if !isMaximized}
  <div class="window-resize-layer" aria-hidden="true">
    {#each RESIZE_HANDLES as handle (handle.direction)}
      <div
        role="presentation"
        class="resize-handle {handle.className}"
        onpointerdown={(event) => void handleResizePointerDown(event, handle.direction)}
      ></div>
    {/each}
  </div>
{/if}

<style>
  .window-resize-layer {
    position: fixed;
    inset: 0;
    pointer-events: none;
    z-index: 400;
  }

  .resize-handle {
    position: fixed;
    pointer-events: auto;
    user-select: none;
    touch-action: none;
  }

  .edge-n {
    top: 0;
    left: 6px;
    right: 6px;
    height: 4px;
    cursor: n-resize;
  }

  .edge-s {
    bottom: 0;
    left: 6px;
    right: 6px;
    height: 4px;
    cursor: s-resize;
  }

  .edge-w {
    top: 6px;
    bottom: 6px;
    left: 0;
    width: 4px;
    cursor: w-resize;
  }

  .edge-e {
    top: 6px;
    bottom: 6px;
    right: 0;
    width: 4px;
    cursor: e-resize;
  }

  .corner-nw {
    top: 0;
    left: 0;
    width: 8px;
    height: 8px;
    z-index: 1;
    cursor: nw-resize;
  }

  .corner-ne {
    top: 0;
    right: 0;
    width: 8px;
    height: 8px;
    z-index: 1;
    cursor: ne-resize;
  }

  .corner-sw {
    bottom: 0;
    left: 0;
    width: 8px;
    height: 8px;
    z-index: 1;
    cursor: sw-resize;
  }

  .corner-se {
    bottom: 0;
    right: 0;
    width: 8px;
    height: 8px;
    z-index: 1;
    cursor: se-resize;
  }
</style>
