<script module lang="ts">
  import type { CursorPosition } from '$lib/types/document';

  export type MarkdownFormatCommand =
    | 'h1'
    | 'h2'
    | 'h3'
    | 'bold'
    | 'italic'
    | 'list'
    | 'quote'
    | 'code'
    | 'table';

  export interface CodeMirrorPaneHandle {
    triggerSearch: () => void;
    triggerGotoLine: () => void;
    applyMarkdownFormat: (command: MarkdownFormatCommand) => void;
    scrollToLine: (lineNumber: number) => void;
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

  export function scrollToLine(lineNumber: number): void {
    if (!editorView) return;
    const clampedLine = Math.max(1, Math.min(editorView.state.doc.lines, lineNumber));
    const line = editorView.state.doc.line(clampedLine);
    editorView.dispatch({
      selection: { anchor: line.from },
      effects: EditorView.scrollIntoView(line.from, { y: 'start', yMargin: 20 }),
    });
    editorView.focus();
  }

  export function applyMarkdownFormat(command: MarkdownFormatCommand): void {
    if (!editorView) return;
    const view = editorView;
    const selection = view.state.selection.main;
    const selectedText = view.state.sliceDoc(selection.from, selection.to);

    const inlineWrapperMap: Partial<Record<MarkdownFormatCommand, { marker: string; placeholder: string }>> = {
      bold: { marker: '**', placeholder: 'bold text' },
      italic: { marker: '*', placeholder: 'italic text' },
    };

    const inlineSpec = inlineWrapperMap[command];
    if (inlineSpec) {
      const inner = selectedText || inlineSpec.placeholder;
      const inserted = `${inlineSpec.marker}${inner}${inlineSpec.marker}`;
      const cursorFrom = selection.from + inlineSpec.marker.length;
      const cursorTo = cursorFrom + inner.length;
      view.dispatch({
        changes: { from: selection.from, to: selection.to, insert: inserted },
        selection: { anchor: cursorFrom, head: cursorTo },
      });
      view.focus();
      return;
    }

    const linePrefixMap: Partial<Record<MarkdownFormatCommand, string>> = {
      h1: '# ',
      h2: '## ',
      h3: '### ',
      list: '- ',
      quote: '> ',
    };

    const linePrefix = linePrefixMap[command];
    if (linePrefix) {
      const line = view.state.doc.lineAt(selection.from);
      const headingStripMatch = line.text.match(/^#{1,6}\s+/);
      const replaceLen =
        command.startsWith('h') && headingStripMatch ? headingStripMatch[0].length : 0;
      const nextInsert = line.text.startsWith(linePrefix) ? '' : linePrefix;
      const fromPos = line.from;
      const toPos = line.from + (nextInsert === '' ? linePrefix.length : replaceLen);
      view.dispatch({
        changes: { from: fromPos, to: toPos, insert: nextInsert },
        selection: { anchor: line.to - (toPos - fromPos) + nextInsert.length },
      });
      view.focus();
      return;
    }

    const blockTemplates: Partial<Record<MarkdownFormatCommand, { prefix: string; body: string; suffix: string }>> = {
      code: {
        prefix: '\n```\n',
        body: selectedText || 'code',
        suffix: '\n```\n',
      },
      table: {
        prefix: '\n| Column 1 | Column 2 | Column 3 |\n| --- | --- | --- |\n| ',
        body: 'Cell 1',
        suffix: ' | Cell 2 | Cell 3 |\n',
      },
    };

    const template = blockTemplates[command];
    if (template) {
      const inserted = `${template.prefix}${template.body}${template.suffix}`;
      const anchor = selection.from + template.prefix.length;
      view.dispatch({
        changes: { from: selection.from, to: selection.to, insert: inserted },
        selection: { anchor, head: anchor + template.body.length },
      });
      view.focus();
    }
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
    onRegisterPaneHandle({ triggerSearch, triggerGotoLine, applyMarkdownFormat, scrollToLine });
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
