# BlinkDoc — Agent Engineering & Git Guidelines

All agents and contributors modifying **BlinkDoc** must follow these rules. Project-specific conventions here override generic defaults.

---

## 1. Architecture & Directory Boundaries

**Stack**: Tauri v2 + Rust (`src-tauri/`) + SvelteKit (SPA, `ssr = false`) + Svelte 5 (Runes) + TypeScript (`strict`) + CodeMirror 6.

```text
src/
├── app.html             # App HTML shell
├── app.d.ts             # Global ambient TypeScript declarations
├── routes/              # Page entrypoints (+layout.ts, +page.svelte)
├── shell/               # Frameless workbench chrome (WorkbenchTitleBar, WindowResizeHandles, Sidebar, FileTree, OutlinePane, CommandPalette, StatusBar, ViewerHost, modals, theme.css)
├── viewers/             # Format-specific direct editors/viewers (csv, excel, markdown, pdf, text, word, shared/ContextToolbar)
└── lib/                 # Shared services (ipc, shortcuts, handoff), state (tabs, workspace, preferences), i18n, viewer registry, types ($lib/*)
src-tauri/
└── src/                 # Rust backend: commands/ (fs, tabular, workspace, shell, window), io/, parsers/ (csv_engine, excel_engine, docx_patcher), window/, error.rs, lib.rs
```

### Layering & Workbench Conventions
- **Rust backend (`src-tauri/src/`)**: File I/O, path validation, single-layer/bounded directory browsing, OS/window integration, and lossless in-place Office patching (`umya-spreadsheet` for `.xlsx`/`.xlsm`, `zip` + `quick-xml` for `.docx`). Validate all untrusted paths before disk access and write critical files via temp file + atomic rename.
- **Frontend (`src/`)**: Direct-edit workbench orchestration (`WorkbenchTitleBar` 36px frameless chrome, `Sidebar` with sibling-folder auto-open and Outline pane, `CommandPalette` via native `<dialog>`, 5-tab lightweight LRU keep-alive in `ViewerHost`, and external default-app handoff auto-exit). Keep shared pure logic in `src/lib/`.
- **Frontend (`src/`)**: Reactive UI state, CodeMirror/viewer orchestration, and presentation. Keep components focused; extract shared pure logic into `src/lib/` (`_helper.ts` for directory-private helpers).
- **External Inputs**: Validate untrusted inputs (`localStorage` payloads, IPC return values, opened file contents, HTML/SVG strings via `DOMPurify`) at boundaries before rendering or mutating state.

---

## 2. Natural Language Naming Rules (Strictly Enforced)

Arbitrary, cryptic, or generic naming is prohibited. Every identifier must read like clear domain prose.

1. **Domain Vocabulary & Banned Names**
   - Use exact business terms (`activeTab`, `outlineHeadings`, `exportHtml`, `cursorPosition`, `lineEnding`).
   - **Never use vague placeholders**: `data`, `info`, `tmp`, `obj`, `item`, `val`, `res`, `utils`, `manager`, `helper`, `handleStuff`.
   - Use **one word per concept** across the entire codebase (e.g., always `tab`, never mixing `tab`/`pane`/`sheet` for the same entity).
2. **Verb Lexicon**
   - `get*`: Synchronous pure read or derived calculation. *(Rust idioms omit `get_` on plain getters.)*
   - `query*` / `fetch*`: Asynchronous I/O or IPC calls that callers must `await`.
   - `is*` / `has*` / `should*`: Positive, symmetric boolean predicates (`isDirty`, `hasUnsavedChanges`, `isWordWrapEnabled`). Avoid double negations (`isNotDisabled`).
   - `on*` vs `handle*`: `on*` for semantic business/component props & callbacks (`onSaveDocument`, `onCloseTab`); `handle*` for low-level DOM/Tauri/protocol event handlers (`handleKeydown`, `handleWindowDrop`).
   - `create*` vs `gen*`: `create*` constructs rich domain objects (`createEmptyTab`); `gen*` produces deterministic IDs/keys (`genTabId`).
   - `to*` / `parse*`: Pure data mapping or parsing without mutating inputs (`toStandaloneHtml`, `parseDelimitedRows`).
   - `update*` / `set*`: Explicit state mutation; `with*`: immutable option/config enhancers.
3. **Lifecycle & File Naming**
   - Pair lifecycle states consistently: `raw*` -> `remote*` -> `local*`; `committed` vs `uncommitted`; `prev` vs `next`.
   - Components: `PascalCase.svelte` under `src/shell/` or `src/viewers/<format>/`.
   - TS modules: `camelCase.ts` or `*.svelte.ts` under `src/lib/`.
   - Rust modules: `snake_case.rs` under `src-tauri/src/`; use `pub(crate)` for internal boundaries.

---

## 3. Readability, Structure & Comment Discipline

- **Stepdown Rule**: High-level functions read top-down like a table of contents (`validate -> normalize -> persist`), keeping implementation details in well-named helpers below. Do not mix high-level orchestration with string/index plumbing in one function.
- **Explaining Variables**: Extract compound boolean conditions into named predicates (`const canCloseSafely = ...`) instead of inline multi-clause `if` checks.
- **Guard Clauses**: Validate edge cases and return early (`if (!activeTab) return`) to keep the happy path flat (shallow nesting).
- **No Magic Values**: Extract numeric/string literals into named constants with units (`MAX_FILE_SIZE_BYTES`, `TRANSFER_TTL_MS`, `SAVE_DEBOUNCE_MS`).
- **No Boolean Flag Parameters**: Replace `save(force: boolean)` with named option objects (`saveDocument({ promptSaveAs: true })`) or distinct functions (`saveFile` / `saveFileAs`).
- **Comment Discipline**:
  - Do **not** write comments explaining *what* the code does—rename variables/functions until the code is self-explanatory.
  - Keep only high-entropy notes: *why* a non-obvious trade-off exists, `// SAFETY:` proofs for Rust `unsafe`, data-flow contracts, and OS/WebView quirks.
  - Delete commented-out code immediately.

---

## 4. Safety, Reactivity & Toolchain Standards

### Frontend (Svelte 5 + TypeScript)
- Keep heavy imperative instances (CodeMirror `EditorView`, PDF.js documents/render tasks) outside `$state` deep proxies and always dispose/destroy them in `onDestroy` / effect cleanup.
- Handle async race conditions with cancellation or monotonic sequence checks so stale reads never overwrite newer tabs.
- Reuse existing CSS custom properties (`--text-color`, `--border-color`, `--button-hover`, etc.). Do not invent arbitrary colors or add global `!important` overrides.

### Backend (Rust + Tauri v2)
- Propagate recoverable failures with `Result<T, String>` (or typed errors) and `?`.
- **No unguarded `.unwrap()` or `.expect()`** in production paths outside tests unless accompanied by an invariant comment proving panic is impossible.
- Minimize `unsafe` (only for unavoidable platform FFI, e.g. Win32 window hit-testing); every `unsafe` block requires a `// SAFETY:` comment.
- Do not block async executor threads with heavy synchronous loops or large file reads.

---

## 5. Git Commit & PR Standards

### Commit Messages (Conventional Commits)
Format: `<type>(<scope>): <concise summary>`

- **Allowed `type`**:
  - `feat`: New user-facing feature
  - `fix`: Bug fix
  - `refactor`: Code restructuring without behavior change
  - `perf`: Performance improvement
  - `style`: Visual/CSS or formatting adjustments (no logic change)
  - `test`: Adding or updating tests
  - `docs`: Documentation (`README.md`, `AGENTS.md`)
  - `chore` / `build` / `ci`: Tooling, dependencies, build scripts, or workflows
- **Recommended `scope`**: `editor`, `viewer`, `tabs`, `i18n`, `export`, `tauri`, `icons`, `deps`.
- **Rules**:
  - One logical change per commit; keep diffs scoped and exclude unrelated formatting churn.
  - Never commit generated build artifacts (`build/`, `dist/`, `target/`, `node_modules/`, `.svelte-kit/`), `.env` secrets, personal credentials, or unverified binary blobs.

### Pull Request Description
Structure PRs around four concise sections:
1. **What**: Summary of changes.
2. **Why**: Problem solved or goal.
3. **How verified**: Exact commands run and observed results.
4. **Risk**: Potential side effects or platform caveats (e.g., Windows WebView2 vs Linux WebKitGTK).

---

## 6. Pre-Commit Verification Checklist

Before finishing any code change or creating a commit, run and verify all checks pass after the final edit:

```bash
npm run check
npm run build
cargo check --manifest-path src-tauri/Cargo.toml
```

- [ ] `npm run check` passes with **0 errors**.
- [ ] `npm run build` succeeds cleanly.
- [ ] `cargo check --manifest-path src-tauri/Cargo.toml` passes with **0 errors** (and no new warnings).
- [ ] All new/modified identifiers follow Section 2 (no vague names, consistent verb lexicon, no magic numbers or boolean flag params).
- [ ] No redundant "what" comments, commented-out dead code, or hardcoded personal/external URLs remain.
