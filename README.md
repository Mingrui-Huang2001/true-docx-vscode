# TrueDocx (`true-docx-vscode`)

[简体中文](./README.zh-CN.md)

Pixel-perfect Word (`.docx`) preview, PDF exporter, and lossless inline text editor for **VS Code**, built to solve broken Chinese/academic typography and cramped side-by-side panes in pure-JS DOCX viewers.

## Why TrueDocx?

Pure-JS DOCX viewers (`docx-preview`, `mammoth`, etc.) approximate OOXML in HTML/CSS and frequently break on formal documents:
- Chinese justified paragraphs stretched with huge gaps
- Broken TOC dot leaders, equations, and misaligned headers/footers
- Distorted mixed portrait/landscape pages and fixed page widths overflowing narrow IDE splits

**TrueDocx** solves this cleanly:
1. **Pixel-Perfect Layout**: Silently delegates rendering to your native office engine (**WPS Office / Microsoft Word** on Windows via warm persistent COM worker, **LibreOffice** cross-platform) and renders via embedded HiDPI `PDF.js`.
2. **Smart Auto Fit-to-Width & Mixed Orientation**: Watches pane width via `ResizeObserver` (0ms CSS scaling while dragging + crisp re-render on settle) and preserves exact per-page dimensions for mixed portrait/landscape documents.
3. **Zero-Bloat Binary Streaming, Cache & Hot Reload**: Streams cached PDFs directly via Webview binary URIs (`<100ms` reopen, automatic 7-day stale cache pruning) and hot-reloads external changes seamlessly without black-screen flicker.
4. **In-Document Search (`Ctrl+F`), Page Jump & 1-Click PDF Export**: Full-text search across all pages with match highlighting, instant page-number jump, and instant export to `.pdf` (toolbar button or Explorer right-click menu).
5. **Lossless Quick Text Edit**: Double-click any paragraph on the page to fix typos or multiline text (`\n` → OOXML `<w:br/>`) with atomic disk writes — preserving all styles, numbering, headers, tables, and figures.
6. **One-Click Window Screenshot**: Captures the active VS Code window (DWM borderless bounds) directly to clipboard and `.feedback/latest.png`.

## Requirements

At least one of the following installed locally:
- **Windows**: WPS Office or Microsoft Word (recommended, fastest warm COM rendering) or LibreOffice
- **macOS / Linux**: LibreOffice (`soffice`)

## Installation

Download `true-docx-vscode-0.3.0.vsix` from [Releases](https://github.com/Mingrui-Huang2001/true-docx-vscode/releases) and install:

```bash
code --install-extension true-docx-vscode-0.3.0.vsix
```

## Development

```bash
npm install
npm run typecheck
npm run build
npm run package
```

## License

MIT
