<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import type { ViewerProps } from '$lib/types/viewer';

  const MIN_SVG_ZOOM_PCT = 25;
  const MAX_SVG_ZOOM_PCT = 400;
  const SVG_ZOOM_STEP_PCT = 25;

  let { tab, onRegisterHandle }: ViewerProps = $props();

  let zoomPct = $state(100);
  let viewportPreset = $state<'desktop' | 'tablet' | 'mobile'>('desktop');
  let sanitizedSvg = $state('');

  let isSvg = $derived(tab.extension === 'svg');
  let frameWidth = $derived(
    viewportPreset === 'mobile' ? '375px' : viewportPreset === 'tablet' ? '768px' : '100%',
  );

  async function sanitizeSvgSource(rawSvg: string): Promise<void> {
    const DOMPurifyModule = await import('dompurify');
    sanitizedSvg = DOMPurifyModule.default.sanitize(rawSvg, {
      USE_PROFILES: { svg: true, svgFilters: true },
    });
  }

  $effect(() => {
    if (isSvg) {
      const source = tab.content;
      untrack(() => sanitizeSvgSource(source));
    }
  });

  $effect(() => {
    onRegisterHandle({
      getPlainText: () => tab.content,
      getExportHtml: () => (isSvg ? sanitizedSvg : tab.content),
    });
  });

  onDestroy(() => {
    onRegisterHandle(null);
  });
</script>

<div class="web-preview-root">
  {#if isSvg}
    <div class="preview-toolbar">
      <span class="preview-title">SVG Preview</span>
      <div class="controls">
        <button class="tool-btn" onclick={() => (zoomPct = Math.max(MIN_SVG_ZOOM_PCT, zoomPct - SVG_ZOOM_STEP_PCT))}>-</button>
        <span class="zoom-readout">{zoomPct}%</span>
        <button class="tool-btn" onclick={() => (zoomPct = Math.min(MAX_SVG_ZOOM_PCT, zoomPct + SVG_ZOOM_STEP_PCT))}>+</button>
        <button class="tool-btn" onclick={() => (zoomPct = 100)}>100%</button>
      </div>
    </div>
    <div class="svg-wrapper">
      <div class="svg-stage" style="transform: scale({zoomPct / 100});">
        {@html sanitizedSvg}
      </div>
    </div>
  {:else}
    <div class="preview-toolbar">
      <span class="preview-title">HTML Preview</span>
      <div class="controls">
        <button class="tool-btn" class:active={viewportPreset === 'desktop'} onclick={() => (viewportPreset = 'desktop')}>Desktop</button>
        <button class="tool-btn" class:active={viewportPreset === 'tablet'} onclick={() => (viewportPreset = 'tablet')}>Tablet</button>
        <button class="tool-btn" class:active={viewportPreset === 'mobile'} onclick={() => (viewportPreset = 'mobile')}>Mobile</button>
      </div>
    </div>
    <div class="frame-stage">
      <iframe
        title="HTML Live Preview"
        srcdoc={tab.content}
        sandbox="allow-scripts"
        style="width: {frameWidth};"
        class="preview-frame"
      ></iframe>
    </div>
  {/if}
</div>

<style>
  .web-preview-root { display: flex; flex-direction: column; width: 100%; height: 100%; background: #0f172a; color: #f8fafc; }
  .preview-toolbar {
    display: flex; align-items: center; justify-content: space-between;
    padding: 7px 14px; background: var(--surface-secondary, #1e293b);
    border-bottom: 1px solid var(--border-color, #334155); font-size: 12px;
  }
  .preview-title { font-weight: 600; color: #38bdf8; }
  .controls { display: flex; align-items: center; gap: 6px; }
  .tool-btn {
    background: #334155; color: #e2e8f0; border: 1px solid #475569;
    border-radius: 4px; padding: 3px 9px; font-size: 11px; cursor: pointer;
  }
  .tool-btn.active { background: #0284c7; border-color: #0284c7; color: #fff; }
  .zoom-readout { font-size: 11px; min-width: 40px; text-align: center; }
  .svg-wrapper {
    flex: 1; display: flex; align-items: center; justify-content: center; overflow: auto;
    background-image: radial-gradient(#334155 1px, transparent 1px); background-size: 20px 20px;
  }
  .svg-stage { transform-origin: center; }
  .frame-stage { flex: 1; display: flex; justify-content: center; padding: 14px; background: #090d16; overflow: auto; }
  .preview-frame { height: 100%; border: 1px solid #334155; border-radius: 6px; background: #fff; }
</style>
