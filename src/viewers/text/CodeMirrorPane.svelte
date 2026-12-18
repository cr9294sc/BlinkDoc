<script module lang="ts">
  import type { CursorPosition } from '$lib/types/document';

  export interface CodeMirrorPaneHandle {
    triggerSearch: () => void;
    triggerGotoLine: () => void;
  }

  export interface CodeMirrorPaneProps {
    content: string;
    extension: string;
    isDark: boolean;
    isWordWrapEnabled: boolean;
    isInvisiblesVisible: boolean;
    onContentChange: (newContent: string) => void;
    onCursorChange: (position: CursorPosition) => void;
    onRegisterPaneHandle?: (handle: CodeMirrorPaneHandle | null) => void;
  }
</script>

<script lang="ts">
  import { onDestroy, onMount, untrack } from 'svelte';
  import {
    closeSearchPanel,
    gotoLine,
    openSearchPanel,
    search,
    searchKeymap,
  } from '@codemirror/search';
  import { Compartment, EditorState } from '@codemirror/state';
  import { oneDark } from '@codemirror/theme-one-dark';
  import { EditorView, highlightWhitespace, keymap } from '@codemirror/view';
  import { basicSetup } from 'codemirror';
  import { createLatestOnly, isAbortError } from '$lib/common/latest-only';
  import { getCodeMirrorPhrases, getLocale } from '$lib/i18n/index.svelte';
  import { loadLanguageExtension } from './language-loader';

  let {
    content = '',
    extension = '',
    isDark = true,
    isWordWrapEnabled = false,
    isInvisiblesVisible = false,
    onContentChange = () => {},
    onCursorChange = () => {},
    onRegisterPaneHandle = () => {},
  }: CodeMirrorPaneProps = $props();

  let editorHost: HTMLDivElement;
  let editorView: EditorView | null = null;
  let isDisposed = false;

  const languageConf = new Compartment();
  const themeConf = new Compartment();
  const wordWrapConf = new Compartment();
  const invisiblesConf = new Compartment();
  const phrasesConf = new Compartment();
  const runLanguageLoad = createLatestOnly();

  export function triggerSearch(): void {
    if (editorView) openSearchPanel(editorView);
  }

  export function triggerGotoLine(): void {
    if (editorView) gotoLine(editorView);
  }

  onMount(async () => {
    const initialLang = await loadLanguageExtension(extension);
    if (isDisposed || !editorHost) return;

    const state = EditorState.create({
      doc: content,
      extensions: [
        basicSetup,
        EditorState.allowMultipleSelections.of(true),
        search({ top: true }),
        keymap.of(searchKeymap),
        languageConf.of(initialLang),
        themeConf.of(isDark ? oneDark : []),
        wordWrapConf.of(isWordWrapEnabled ? EditorView.lineWrapping : []),
        invisiblesConf.of(isInvisiblesVisible ? highlightWhitespace() : []),
        phrasesConf.of(EditorState.phrases.of(getCodeMirrorPhrases(getLocale()))),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            const nextContent = update.state.doc.toString();
            if (nextContent !== content) {
              onContentChange(nextContent);
            }
          }
          if (update.selectionSet || update.docChanged) {
            const selection = update.state.selection.main;
            const line = update.state.doc.lineAt(selection.head);
            onCursorChange({
              line: line.number,
              col: selection.head - line.from + 1,
              selectionLen: Math.abs(selection.to - selection.from),
            });
          }
        }),
        EditorView.theme({
          '&': {
            height: '100%',
            fontSize: '13.5px',
            backgroundColor: 'var(--canvas-bg)',
            color: 'var(--text-primary)',
            fontFamily:
              'ui-monospace, SFMono-Regular, "JetBrains Mono", Menlo, Monaco, Consolas, monospace',
          },
          '.cm-gutters': {
            backgroundColor: 'var(--canvas-bg)',
            color: 'var(--text-muted)',
            borderRight: '1px solid var(--border-subtle)',
          },
          '.cm-activeLineGutter': {
            backgroundColor: 'var(--control-hover-bg)',
            color: 'var(--text-primary)',
          },
          '.cm-content': {
            padding: '14px 18px',
            userSelect: 'text',
            webkitUserSelect: 'text',
          },
          '.cm-scroller': { overflow: 'auto' },
        }),
      ],
    });

    editorView = new EditorView({ state, parent: editorHost });
    onRegisterPaneHandle({ triggerSearch, triggerGotoLine });
  });

  onDestroy(() => {
    isDisposed = true;
    onRegisterPaneHandle(null);
    editorView?.destroy();
    editorView = null;
  });

  $effect(() => {
    const ext = extension;
    if (!editorView) return;
    void untrack(async () => {
      try {
        const langExt = await runLanguageLoad(() => loadLanguageExtension(ext));
        if (!isDisposed && editorView) {
          editorView.dispatch({ effects: languageConf.reconfigure(langExt) });
        }
      } catch (reason) {
        if (!isAbortError(reason)) {
          // Keep current language mode if lazy language chunk fails to load.
        }
      }
    });
  });

  $effect(() => {
    const darkEnabled = isDark;
    if (!editorView) return;
    editorView.dispatch({ effects: themeConf.reconfigure(darkEnabled ? oneDark : []) });
  });

  $effect(() => {
    const wrapEnabled = isWordWrapEnabled;
    if (!editorView) return;
    editorView.dispatch({
      effects: wordWrapConf.reconfigure(wrapEnabled ? EditorView.lineWrapping : []),
    });
  });

  $effect(() => {
    const invisiblesOn = isInvisiblesVisible;
    if (!editorView) return;
    editorView.dispatch({
      effects: invisiblesConf.reconfigure(invisiblesOn ? highlightWhitespace() : []),
    });
  });

  $effect(() => {
    const locale = getLocale();
    if (!editorView) return;
    editorView.dispatch({
      effects: phrasesConf.reconfigure(EditorState.phrases.of(getCodeMirrorPhrases(locale))),
    });
    if (editorHost?.querySelector('.cm-search')) {
      closeSearchPanel(editorView);
      openSearchPanel(editorView);
    }
  });

  $effect(() => {
    const nextDoc = content;
    if (!editorView) return;
    if (nextDoc !== editorView.state.doc.toString()) {
      editorView.dispatch({
        changes: { from: 0, to: editorView.state.doc.length, insert: nextDoc },
      });
    }
  });
</script>

<div bind:this={editorHost} class="codemirror-host selectable-content"></div>

<style>
  .codemirror-host {
    width: 100%;
    height: 100%;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
  }
</style>
