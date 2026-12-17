# BlinkDoc

轻量、高性能的 Windows 桌面端文本、代码与文档查看及编辑工具，基于 Tauri v2、Rust、Svelte 5 与 CodeMirror 6 构建。

## 核心特性

- **多格式文本与代码编辑**：基于 CodeMirror 6，支持 Markdown、JSON、YAML、TOML、XML、SQL、Python、Rust、JS/TS、HTML/CSS、C/C++ 等语法高亮与查找替换。
- **结构化与文档预览**：内置 Markdown 实时预览、HTML/SVG 渲染、JSON/YAML 树形浏览器、CSV/TSV 表格视图、`.env`/`.ini`/`.conf` 配置检查、日志分析、PDF 阅读与 Word/Excel 基础查看编辑。
- **多标签与多窗口**：支持跨窗口标签拖拽分离与会话状态持久化。
- **离线导出与打印**：支持独立 HTML 导出与打印输出为 PDF。

## 技术栈

- **桌面壳层 / 后端**：Tauri v2 + Rust (`blinkdoc_lib`)
- **前端框架**：SvelteKit (`@sveltejs/adapter-static`) + Svelte 5 + TypeScript
- **编辑器内核**：CodeMirror 6

## 目录结构

```text
├── src/
│   ├── app.html
│   ├── app.d.ts
│   ├── routes/        # 极薄 SPA 页面入口 (<110 行)
│   ├── shell/         # 顶部栏、标签栏、状态栏、弹窗与 Viewer 懒加载宿主
│   ├── viewers/       # 独立格式插件 (text/markdown/csv/excel/word/pdf/extras) 与共享轻组件
│   └── lib/           # 类型、冻结注册表、Tauri IPC 通信层、状态管理与双语 i18n
├── src-tauri/         # 模块化 Rust 后端 (io / parsers / window / commands) 与桌面图标
├── static/            # 静态资源与 Favicon
├── package.json
└── README.md
```

## 本地开发与构建

```bash
# 安装前端依赖
npm install

# 前端类型检查与构建
npm run check
npm run build

# 启动 Tauri 桌面端开发模式（Windows）
npm run tauri dev

# 构建 Windows 桌面端安装包（NSIS / MSI）
npm run tauri build
```

## 图标说明

`src-tauri/icons/` 与 `static/` 中的应用图标与 Favicon 均为遵循中性极简几何风格生成的 BlinkDoc 初始桌面图标资源，后续可根据需要直接替换为正式设计稿。

## 许可证

[MIT](LICENSE) &copy; 2026 cr9294sc
