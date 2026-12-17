<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { closeBrackets } from '@codemirror/autocomplete';
  import { foldGutter, bracketMatching } from '@codemirror/language';
  import {
    closeSearchPanel,
    gotoLine,
    highlightSelectionMatches,
    openSearchPanel,
    search,
    searchKeymap,
  } from '@codemirror/search';
  import { Compartment, EditorState } from '@codemirror/state';
  import { oneDark } from '@codemirror/theme-one-dark';
  import { EditorView, highlightWhitespace, keymap } from '@codemirror/view';
  import { basicSetup } from 'codemirror';
  import { getCodeMirrorPhrases, getLocale } from '$lib/i18n/index.svelte';
  import type { CursorPosition } from '$lib/types/document';
  import { loadLanguageExtension } from './language-loader';

  interface Props {
    content: string;
    extension: string;
    isDark: boolean;
    isWordWrapEnabled: boolean;
    isInvisiblesVisible: boolean;
    onContentChange: (newContent: string) => void;
    onCursorChange: (position: CursorPosition) => void;
    onRegisterPaneHandle?: (handle: { triggerSearch: () => void; triggerGotoLine: () => void } | null) => void;
  }

  let {
    content = '',
    extension = '',
    isDark = true,
    isWordWrapEnabled = false,
    isInvisiblesVisible = false,
    onContentChange = () => {},
    onCursorChange = () => {},
    onRegisterPaneHandle = () => {},
  }: Props = $props();

  let editorHost: HTMLDivElement;
  let editorView: EditorView | null = null;

  const languageConf = new Compartment();
  const themeConf = new Compartment();
  const wordWrapConf = new Compartment();
  const invisiblesConf = new Compartment();
  const phrasesConf = new Compartment();

  export function triggerSearch(): void {
    if (editorView) openSearchPanel(editorView);
  }

  export function triggerGotoLine(): void {
    if (editorView) gotoLine(editorView);
  }

  onMount(async () => {
    const initialLang = await loadLanguageExtension(extension);
    const state = EditorState.create({
      doc: content,
      extensions: [
        basicSetup,
        EditorState.allowMultipleSelections.of(true),
        bracketMatching(),
        closeBrackets(),
        foldGutter(),
        search({ top: true }),
        highlightSelectionMatches(),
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
            fontSize: '14px',
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
          },
          '.cm-content': { padding: '14px 18px' },
          '.cm-scroller': { overflow: 'auto' },
        }),
      ],
    });

    editorView = new EditorView({ state, parent: editorHost });
    onRegisterPaneHandle({ triggerSearch, triggerGotoLine });
  });

  onDestroy(() => {
    onRegisterPaneHandle(null);
    editorView?.destroy();
    editorView = null;
  });

  $effect(() => {
    const ext = extension;
    if (!editorView) return;
    loadLanguageExtension(ext).then((langExt) => {
      editorView?.dispatch({ effects: languageConf.reconfigure(langExt) });
    });
  });

  $effect(() => {
    if (editorView) {
      editorView.dispatch({ effects: themeConf.reconfigure(isDark ? oneDark : []) });
    }
  });

  $effect(() => {
    if (editorView) {
      editorView.dispatch({
        effects: wordWrapConf.reconfigure(isWordWrapEnabled ? EditorView.lineWrapping : []),
      });
    }
  });

  $effect(() => {
    if (editorView) {
      editorView.dispatch({
        effects: invisiblesConf.reconfigure(isInvisiblesVisible ? highlightWhitespace() : []),
      });
    }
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
    if (editorView && content !== editorView.state.doc.toString()) {
      editorView.dispatch({
        changes: { from: 0, to: editorView.state.doc.length, insert: content },
      });
    }
  });
</script>

<div bind:this={editorHost} class="codemirror-host"></div>

<style>
  .codemirror-host {
    width: 100%;
    height: 100%;
    overflow: hidden;
  }
</style>
