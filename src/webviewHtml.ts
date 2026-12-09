import * as vscode from 'vscode';

export interface WebviewInitOptions {
  fileName: string;
  minScale: number;
  maxScale: number;
}

function getNonce(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let result = '';
  for (let i = 0; i < 32; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

export function buildWebviewHtml(
  webview: vscode.Webview,
  extensionUri: vscode.Uri,
  opts: WebviewInitOptions
): string {
  const nonce = getNonce();
  const pdfJsUri = webview.asWebviewUri(
    vscode.Uri.joinPath(extensionUri, 'media', 'pdfjs', 'pdf.min.mjs')
  );
  const pdfWorkerUri = webview.asWebviewUri(
    vscode.Uri.joinPath(extensionUri, 'media', 'pdfjs', 'pdf.worker.min.mjs')
  );
  const cMapBaseUri = webview
    .asWebviewUri(vscode.Uri.joinPath(extensionUri, 'media', 'pdfjs', 'cmaps'))
    .toString()
    .replace(/\/?$/, '/');
  const stdFontBaseUri = webview
    .asWebviewUri(vscode.Uri.joinPath(extensionUri, 'media', 'pdfjs', 'standard_fonts'))
    .toString()
    .replace(/\/?$/, '/');

  const csp = [
    `default-src 'none'`,
    `img-src ${webview.cspSource} data: blob:`,
    `style-src ${webview.cspSource} 'unsafe-inline'`,
    `script-src ${webview.cspSource} blob: 'nonce-${nonce}'`,
    `connect-src ${webview.cspSource} data: blob:`,
    `worker-src ${webview.cspSource} blob:`
  ].join('; ');

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="${csp}" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(opts.fileName)} - TrueDocx</title>
  <style>
    :root {
      --bg: var(--vscode-editor-background, #181a1f);
      --fg: var(--vscode-editor-foreground, #dcdfe4);
      --bar-bg: var(--vscode-editorGroupHeader-tabsBackground, rgba(28, 30, 36, 0.92));
      --border: var(--vscode-panel-border, rgba(255, 255, 255, 0.1));
      --btn-bg: var(--vscode-button-secondaryBackground, rgba(255, 255, 255, 0.06));
      --btn-hover: var(--vscode-button-secondaryHoverBackground, rgba(255, 255, 255, 0.12));
      --accent: var(--vscode-button-background, #4f46e5);
      --accent-fg: var(--vscode-button-foreground, #ffffff);
      --canvas-bg: var(--vscode-editorWidget-background, #212329);
    }

    * { box-sizing: border-box; }
    ::-webkit-scrollbar { width: 8px; height: 8px; }
    ::-webkit-scrollbar-track { background: transparent; }
    ::-webkit-scrollbar-thumb { background: rgba(128, 128, 128, 0.28); border-radius: 99px; }
    ::-webkit-scrollbar-thumb:hover { background: rgba(128, 128, 128, 0.45); }

    html, body {
      margin: 0;
      padding: 0;
      width: 100%;
      height: 100%;
      overflow: hidden;
      background: var(--canvas-bg);
      color: var(--fg);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif;
      font-size: 12px;
      -webkit-font-smoothing: antialiased;
    }

    .app {
      display: flex;
      flex-direction: column;
      width: 100%;
      height: 100%;
    }

    .toolbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      padding: 5px 10px;
      background: var(--bar-bg);
      backdrop-filter: blur(14px);
      border-bottom: 1px solid var(--border);
      flex-shrink: 0;
      flex-wrap: wrap;
      min-height: 36px;
      z-index: 15;
    }

    .tb-group {
      display: flex;
      align-items: center;
      gap: 4px;
    }

    .seg-group {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      padding: 2px;
      border-radius: 6px;
      background: rgba(128, 128, 128, 0.08);
      border: 1px solid rgba(128, 128, 128, 0.12);
    }

    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
      background: var(--btn-bg);
      color: var(--fg);
      border: 1px solid transparent;
      border-radius: 5px;
      padding: 3px 8px;
      cursor: pointer;
      font-size: 12px;
      line-height: 18px;
      white-space: nowrap;
      transition: all 0.14s ease;
    }
    .seg-group .btn { background: transparent; }
    .btn:hover { background: var(--btn-hover); }
    .btn.active {
      background: var(--accent);
      color: var(--accent-fg);
    }
    .ico { width: 13px; height: 13px; flex-shrink: 0; }

    .badge {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 2px 7px;
      border-radius: 5px;
      background: rgba(128, 128, 128, 0.12);
      border: 1px solid rgba(128, 128, 128, 0.14);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
      color: var(--fg);
      font-size: 11.5px;
    }

    .page-jump {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 1px 6px;
      border-radius: 5px;
      background: rgba(128, 128, 128, 0.12);
      border: 1px solid rgba(128, 128, 128, 0.14);
      font-variant-numeric: tabular-nums;
    }
    .page-jump input {
      width: 32px;
      background: transparent;
      border: none;
      outline: none;
      color: var(--fg);
      text-align: right;
      font-size: 11.5px;
      font-family: inherit;
      font-variant-numeric: tabular-nums;
      padding: 1px 2px;
    }
    .page-jump input:focus {
      background: rgba(128, 128, 128, 0.2);
      border-radius: 3px;
    }

    .sync-dot {
      display: none;
      width: 11px;
      height: 11px;
      border: 1.8px solid rgba(128, 128, 128, 0.3);
      border-top-color: #38bdf8;
      border-radius: 50%;
      animation: spin 0.75s linear infinite;
    }
    .sync-dot.active { display: inline-block; }

    .scale-label {
      min-width: 42px;
      text-align: center;
      font-variant-numeric: tabular-nums;
      font-size: 11.5px;
    }

    .workspace {
      position: relative;
      display: flex;
      flex: 1;
      min-height: 0;
      overflow: hidden;
    }

    /* Floating search bar (Ctrl+F) */
    .find-bar {
      position: absolute;
      top: 10px;
      right: 18px;
      z-index: 30;
      display: flex;
      align-items: center;
      gap: 5px;
      padding: 5px 8px;
      border-radius: 8px;
      background: var(--bg);
      border: 1px solid var(--border);
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.42);
    }
    .find-bar.hidden { display: none; }
    .find-bar input {
      width: 170px;
      background: var(--vscode-input-background, rgba(128, 128, 128, 0.12));
      color: var(--vscode-input-foreground, var(--fg));
      border: 1px solid var(--border);
      border-radius: 4px;
      padding: 3px 7px;
      font-size: 12px;
      outline: none;
    }
    .find-bar input:focus { border-color: var(--accent); }
    .find-count {
      min-width: 44px;
      text-align: center;
      font-size: 11px;
      opacity: 0.78;
      font-variant-numeric: tabular-nums;
    }

    #viewerContainer {
      flex: 1;
      overflow: auto;
      padding: 16px 14px 32px;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 16px;
    }

    .page-wrapper {
      position: relative;
      background: #ffffff;
      box-shadow: 0 4px 20px rgba(0, 0, 0, 0.36), 0 0 0 1px rgba(0, 0, 0, 0.08);
      flex-shrink: 0;
      border-radius: 3px;
      overflow: hidden;
    }

    .page-wrapper canvas {
      display: block;
      width: 100%;
      height: 100%;
    }

    .text-layer {
      position: absolute;
      inset: 0;
      overflow: hidden;
      line-height: 1;
      user-select: text;
      -webkit-user-select: text;
    }

    .text-layer span {
      position: absolute;
      color: transparent;
      white-space: pre;
      cursor: text;
      transform-origin: 0% 0%;
    }

    .text-layer span:hover {
      background: rgba(79, 70, 229, 0.09);
      border-radius: 2px;
    }

    .text-layer span.search-hit {
      background: rgba(250, 204, 21, 0.42);
      border-radius: 2px;
    }
    .text-layer span.search-hit-active {
      background: rgba(249, 115, 22, 0.62);
      outline: 1.5px solid #ea580c;
      border-radius: 2px;
    }

    .text-layer ::selection {
      background: rgba(79, 70, 229, 0.28);
    }

    .page-placeholder {
      display: flex;
      align-items: center;
      justify-content: center;
      color: #888;
      font-size: 12px;
      width: 100%;
      height: 100%;
    }

    .overlay {
      position: absolute;
      inset: 0;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 10px;
      background: rgba(24, 26, 31, 0.84);
      backdrop-filter: blur(6px);
      z-index: 20;
      padding: 24px;
      text-align: center;
    }
    .overlay.hidden { display: none; }

    .spinner {
      width: 22px;
      height: 22px;
      border: 2.5px solid rgba(255, 255, 255, 0.2);
      border-top-color: #38bdf8;
      border-radius: 50%;
      animation: spin 0.75s linear infinite;
    }
    @keyframes spin { to { transform: rotate(360deg); } }

    .error-box {
      max-width: 560px;
      background: #3a1d1d;
      border: 1px solid #a14444;
      color: #ffd7d7;
      padding: 12px 14px;
      border-radius: 6px;
      white-space: pre-wrap;
      text-align: left;
      font-family: Consolas, monospace;
      font-size: 11px;
    }

    .inline-editor {
      position: fixed;
      z-index: 40;
      width: min(520px, calc(100vw - 24px));
      background: var(--bg);
      border: 1px solid var(--accent);
      border-radius: 8px;
      box-shadow: 0 12px 36px rgba(0, 0, 0, 0.6);
      padding: 10px 12px;
      display: flex;
      flex-direction: column;
      gap: 7px;
    }
    .inline-editor.hidden { display: none; }
    .inline-editor-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 11.5px;
      font-weight: 500;
      opacity: 0.9;
    }
    .inline-editor textarea {
      width: 100%;
      min-height: 76px;
      resize: vertical;
      background: var(--vscode-input-background, #26282e);
      color: var(--vscode-input-foreground, #e8e8e8);
      border: 1px solid var(--border);
      border-radius: 5px;
      padding: 7px 9px;
      font-family: "Microsoft YaHei", sans-serif;
      font-size: 13px;
      line-height: 1.55;
      outline: none;
    }
    .inline-editor textarea:focus { border-color: var(--accent); }
    .inline-editor-foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 11px;
      opacity: 0.8;
    }
  </style>
</head>
<body>
  <div class="app">
    <div class="toolbar">
      <div class="tb-group">
        <div class="page-jump" title="输入页码回车可快速跳转">
          <input id="pageInput" type="text" value="-" aria-label="当前页码" />
          <span>/</span>
          <span id="pageTotal">-</span>
        </div>
        <span class="badge" title="当前渲染引擎与耗时">
          <span class="sync-dot" id="syncDot"></span>
          <span id="engineBadge">准备中</span>
        </span>
      </div>

      <div class="seg-group">
        <button class="btn active" id="btnFitWidth" title="根据视窗宽度自动适应">适宽</button>
        <button class="btn" id="btnFitPage" title="整页适应视窗高度">适页</button>
        <button class="btn" id="btnZoomOut" title="缩小">−</button>
        <span class="scale-label" id="scaleLabel">100%</span>
        <button class="btn" id="btnZoomIn" title="放大">+</button>
        <button class="btn" id="btnReset100" title="原始 100% 大小">100%</button>
      </div>

      <div class="tb-group">
        <button class="btn" id="btnFindToggle" title="页内搜索 (Ctrl+F)">
          <svg class="ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><circle cx="7" cy="7" r="4.6"/><path d="m10.6 10.6 3 3"/></svg>
          搜索
        </button>
        <button class="btn" id="btnExportPdf" title="导出高清 PDF 文件">导出PDF</button>
        <button class="btn" id="btnOpenExternal" title="用本机 WPS / Word 打开编辑">外部打开</button>
        <button class="btn" id="btnCaptureWindow" title="截取整个 VS Code 窗口并复制到剪贴板">截屏</button>
        <button class="btn" id="btnReload" title="重新渲染当前文档">刷新</button>
      </div>
    </div>

    <div class="workspace">
      <div class="find-bar hidden" id="findBar">
        <input id="findInput" type="text" placeholder="查找文档内容..." />
        <span class="find-count" id="findCount">0 / 0</span>
        <button class="btn" id="btnFindPrev" title="上一个 (Shift+Enter)">↑</button>
        <button class="btn" id="btnFindNext" title="下一个 (Enter)">↓</button>
        <button class="btn" id="btnFindClose" title="关闭 (Esc)">✕</button>
      </div>

      <div id="viewerContainer" title="双击页面正文可直接就地改字"></div>

      <div class="inline-editor hidden" id="inlineEditor">
        <div class="inline-editor-head">
          <span id="inlineTitle">就地编辑段落（保留原排版样式）</span>
          <button class="btn" id="btnInlineCancel">取消</button>
        </div>
        <textarea id="inlineTextarea"></textarea>
        <div class="inline-editor-foot">
          <span>支持换行 · Ctrl+Enter 保存 · Esc 取消</span>
          <button class="btn active" id="btnInlineSave">保存并刷新</button>
        </div>
      </div>

      <div class="overlay" id="loadingOverlay">
        <div class="spinner"></div>
        <div id="loadingText">正在加载文档...</div>
      </div>

      <div class="overlay hidden" id="errorOverlay">
        <div style="font-weight:600;font-size:13px;">渲染失败</div>
        <div class="error-box" id="errorText"></div>
        <div class="tb-group">
          <button class="btn" id="btnErrRetry">重试</button>
          <button class="btn" id="btnErrOpenExternal">用本机 WPS / Word 打开</button>
        </div>
      </div>
    </div>
  </div>

  <script type="module" nonce="${nonce}">
    import * as pdfjsLib from '${pdfJsUri}';

    const workerReadyPromise = (async () => {
      try {
        const resp = await fetch('${pdfWorkerUri}');
        if (!resp.ok) throw new Error('HTTP ' + resp.status);
        const code = await resp.text();
        const blobUrl = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
        pdfjsLib.GlobalWorkerOptions.workerSrc = blobUrl;
      } catch {
        pdfjsLib.GlobalWorkerOptions.workerSrc = '${pdfWorkerUri}';
      }
    })();

    const vscode = acquireVsCodeApi();

    const viewerContainer = document.getElementById('viewerContainer');
    const pageInput = document.getElementById('pageInput');
    const pageTotal = document.getElementById('pageTotal');
    const engineBadge = document.getElementById('engineBadge');
    const syncDot = document.getElementById('syncDot');
    const scaleLabel = document.getElementById('scaleLabel');
    const loadingOverlay = document.getElementById('loadingOverlay');
    const loadingText = document.getElementById('loadingText');
    const errorOverlay = document.getElementById('errorOverlay');
    const errorText = document.getElementById('errorText');

    const findBar = document.getElementById('findBar');
    const findInput = document.getElementById('findInput');
    const findCount = document.getElementById('findCount');
    const btnFindToggle = document.getElementById('btnFindToggle');
    const btnFindPrev = document.getElementById('btnFindPrev');
    const btnFindNext = document.getElementById('btnFindNext');
    const btnFindClose = document.getElementById('btnFindClose');

    const inlineEditor = document.getElementById('inlineEditor');
    const inlineTitle = document.getElementById('inlineTitle');
    const inlineTextarea = document.getElementById('inlineTextarea');
    const btnInlineSave = document.getElementById('btnInlineSave');
    const btnInlineCancel = document.getElementById('btnInlineCancel');

    const btnFitWidth = document.getElementById('btnFitWidth');
    const btnFitPage = document.getElementById('btnFitPage');
    const btnZoomOut = document.getElementById('btnZoomOut');
    const btnZoomIn = document.getElementById('btnZoomIn');
    const btnReset100 = document.getElementById('btnReset100');
    const btnExportPdf = document.getElementById('btnExportPdf');
    const btnOpenExternal = document.getElementById('btnOpenExternal');
    const btnCaptureWindow = document.getElementById('btnCaptureWindow');
    const btnReload = document.getElementById('btnReload');
    const btnErrRetry = document.getElementById('btnErrRetry');
    const btnErrOpenExternal = document.getElementById('btnErrOpenExternal');

    let pdfDoc = null;
    let pageDims = []; // per-page { width, height } at scale 1.0 (supports mixed portrait/landscape)
    let pageTexts = []; // cached lower-case strings per page for instant Ctrl+F search
    let searchMatches = []; // [{ pageNum, itemIdx }]
    let activeMatchIdx = -1;

    let scaleMode = 'fit-width';
    let currentScale = 1.0;
    let minComfortableScale = ${opts.minScale};
    let maxComfortableScale = ${opts.maxScale};
    let renderGeneration = 0;
    let currentEngineInfo = '';
    let editingParagraphIndex = null;

    const pageStates = new Map();
    let intersectionObserver = null;

    function clamp(val, min, max) {
      return Math.max(min, Math.min(max, val));
    }

    function updateModeButtons() {
      btnFitWidth.classList.toggle('active', scaleMode === 'fit-width');
      btnFitPage.classList.toggle('active', scaleMode === 'fit-page');
      scaleLabel.textContent = Math.round(currentScale * 100) + '%';
    }

    function getBaseDim(pageNum) {
      return pageDims[pageNum - 1] || pageDims[0] || { width: 595.28, height: 841.89 };
    }

    function computeTargetScale() {
      const cw = viewerContainer.clientWidth;
      const ch = viewerContainer.clientHeight;
      if (cw <= 60) return currentScale;
      const availW = cw - 32;
      const availH = Math.max(200, ch - 32);
      const base = getBaseDim(1);

      if (scaleMode === 'fit-width') {
        return clamp(availW / base.width, minComfortableScale, maxComfortableScale);
      }
      if (scaleMode === 'fit-page') {
        return clamp(Math.min(availW / base.width, availH / base.height), minComfortableScale, maxComfortableScale);
      }
      return clamp(currentScale, 0.3, 3.0);
    }

    function updatePageIndicator() {
      if (!pdfDoc) return;
      const midY = viewerContainer.scrollTop + viewerContainer.clientHeight * 0.35;
      let activePage = 1;
      for (const [pageNum, state] of pageStates.entries()) {
        const top = state.wrapper.offsetTop;
        const bottom = top + state.wrapper.offsetHeight;
        if (midY >= top && midY <= bottom) {
          activePage = pageNum;
          break;
        }
        if (top <= midY) activePage = pageNum;
      }
      if (document.activeElement !== pageInput) {
        pageInput.value = String(activePage);
      }
      pageTotal.textContent = String(pdfDoc.numPages);
    }

    function scrollToPage(pageNum) {
      if (!pdfDoc) return;
      const target = clamp(Math.floor(pageNum), 1, pdfDoc.numPages);
      const state = pageStates.get(target);
      if (state) {
        viewerContainer.scrollTo({ top: Math.max(0, state.wrapper.offsetTop - 10), behavior: 'smooth' });
        pageInput.value = String(target);
      }
    }

    function isPageNearViewport(wrapper) {
      const top = wrapper.offsetTop;
      const bottom = top + wrapper.offsetHeight;
      const viewTop = viewerContainer.scrollTop - 450;
      const viewBottom = viewerContainer.scrollTop + viewerContainer.clientHeight + 450;
      return bottom >= viewTop && top <= viewBottom;
    }

    function applyInstantCssScale(nextScale) {
      if (!pdfDoc) return;
      const prevMax = Math.max(1, viewerContainer.scrollHeight - viewerContainer.clientHeight);
      const ratio = viewerContainer.scrollTop / prevMax;

      currentScale = nextScale;
      updateModeButtons();

      for (const [pageNum, state] of pageStates.entries()) {
        const base = getBaseDim(pageNum);
        state.wrapper.style.width = (base.width * currentScale).toFixed(2) + 'px';
        state.wrapper.style.height = (base.height * currentScale).toFixed(2) + 'px';
      }

      if (ratio > 0) {
        const nextMax = Math.max(1, viewerContainer.scrollHeight - viewerContainer.clientHeight);
        viewerContainer.scrollTop = Math.round(ratio * nextMax);
      }
    }

    function applySearchHighlightsToPage(pageNum) {
      const state = pageStates.get(pageNum);
      if (!state || !state.textLayer) return;
      const spans = state.textLayer.querySelectorAll('span');
      spans.forEach((sp) => {
        sp.classList.remove('search-hit', 'search-hit-active');
      });
      if (!searchMatches.length) return;
      searchMatches.forEach((m, idx) => {
        if (m.pageNum !== pageNum) return;
        const sp = spans[m.spanIdx];
        if (sp) {
          sp.classList.add('search-hit');
          if (idx === activeMatchIdx) sp.classList.add('search-hit-active');
        }
      });
    }

    async function renderPageTextLayer(pageNum, page, viewport, textLayerEl, gen) {
      const textContent = await page.getTextContent();
      if (gen !== renderGeneration) return;
      textLayerEl.innerHTML = '';

      const spanTexts = [];
      for (const item of textContent.items) {
        if (!('str' in item) || !item.str) continue;
        const tx = pdfjsLib.Util.transform(viewport.transform, item.transform);
        const fontHeight = Math.hypot(tx[2], tx[3]);
        const span = document.createElement('span');
        span.textContent = item.str;
        span.style.left = tx[4].toFixed(2) + 'px';
        span.style.top = (tx[5] - fontHeight).toFixed(2) + 'px';
        span.style.fontSize = Math.max(6, fontHeight).toFixed(2) + 'px';
        if (item.width > 0) {
          span.style.width = (item.width * viewport.scale).toFixed(2) + 'px';
        }
        textLayerEl.appendChild(span);
        spanTexts.push(item.str.toLowerCase());
      }
      pageTexts[pageNum - 1] = spanTexts;
      applySearchHighlightsToPage(pageNum);
    }

    async function renderPageCanvas(pageNum, gen) {
      if (!pdfDoc || gen !== renderGeneration) return;
      const state = pageStates.get(pageNum);
      if (!state) return;
      if (state.rendering || Math.abs((state.renderedScale || 0) - currentScale) < 0.01) return;

      state.rendering = true;
      try {
        const page = await pdfDoc.getPage(pageNum);
        if (gen !== renderGeneration) return;

        const viewport = page.getViewport({ scale: currentScale });
        const dpr = Math.min(window.devicePixelRatio || 1, 2.5);

        const canvas = document.createElement('canvas');
        canvas.width = Math.round(viewport.width * dpr);
        canvas.height = Math.round(viewport.height * dpr);

        const ctx = canvas.getContext('2d', { alpha: false });
        const transform = dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined;

        await page.render({ canvasContext: ctx, viewport, transform }).promise;
        if (gen !== renderGeneration) return;

        state.wrapper.style.width = viewport.width.toFixed(2) + 'px';
        state.wrapper.style.height = viewport.height.toFixed(2) + 'px';

        if (state.canvas) {
          state.canvas.replaceWith(canvas);
        } else {
          state.wrapper.innerHTML = '';
          state.wrapper.appendChild(canvas);
          const tl = document.createElement('div');
          tl.className = 'text-layer';
          state.wrapper.appendChild(tl);
          state.textLayer = tl;
        }
        state.canvas = canvas;
        state.renderedScale = currentScale;

        if (state.textLayer) {
          await renderPageTextLayer(pageNum, page, viewport, state.textLayer, gen);
        }
      } finally {
        state.rendering = false;
      }
    }

    function rerenderVisiblePages() {
      if (!pdfDoc) return;
      renderGeneration++;
      const gen = renderGeneration;
      for (const [pageNum, state] of pageStates.entries()) {
        if (isPageNearViewport(state.wrapper)) {
          void renderPageCanvas(pageNum, gen);
        }
      }
    }

    async function buildInitialPages(preserveScroll) {
      if (!pdfDoc) return;
      const prevMax = Math.max(1, viewerContainer.scrollHeight - viewerContainer.clientHeight);
      const scrollRatio = preserveScroll ? viewerContainer.scrollTop / prevMax : 0;

      if (viewerContainer.clientWidth <= 60) {
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      }

      renderGeneration++;
      const gen = renderGeneration;
      currentScale = computeTargetScale();
      updateModeButtons();

      if (intersectionObserver) intersectionObserver.disconnect();
      viewerContainer.innerHTML = '';
      pageStates.clear();

      for (let i = 1; i <= pdfDoc.numPages; i++) {
        const base = getBaseDim(i);
        const wrapper = document.createElement('div');
        wrapper.className = 'page-wrapper';
        wrapper.dataset.page = String(i);
        wrapper.style.width = (base.width * currentScale).toFixed(2) + 'px';
        wrapper.style.height = (base.height * currentScale).toFixed(2) + 'px';
        wrapper.innerHTML = '<div class="page-placeholder">第 ' + i + ' 页</div>';
        viewerContainer.appendChild(wrapper);
        pageStates.set(i, {
          wrapper,
          canvas: null,
          textLayer: null,
          renderedScale: 0,
          rendering: false
        });
      }

      if (preserveScroll && scrollRatio > 0) {
        const nextMax = Math.max(1, viewerContainer.scrollHeight - viewerContainer.clientHeight);
        viewerContainer.scrollTop = Math.round(scrollRatio * nextMax);
      }

      intersectionObserver = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting) {
              const p = Number(entry.target.dataset.page);
              void renderPageCanvas(p, renderGeneration);
              if (p + 1 <= pdfDoc.numPages) void renderPageCanvas(p + 1, renderGeneration);
            }
          }
        },
        { root: viewerContainer, rootMargin: '450px 0px' }
      );

      for (const state of pageStates.values()) {
        intersectionObserver.observe(state.wrapper);
      }

      await renderPageCanvas(1, gen);
      if (pdfDoc.numPages >= 2) void renderPageCanvas(2, gen);
      updatePageIndicator();
    }

    async function loadPdfFromUri(pdfUri, preserveScroll) {
      errorOverlay.classList.add('hidden');
      await workerReadyPromise;
      const resp = await fetch(pdfUri);
      if (!resp.ok) throw new Error('读取渲染缓存失败: HTTP ' + resp.status);
      const data = new Uint8Array(await resp.arrayBuffer());
      const loadingTask = pdfjsLib.getDocument({
        data,
        cMapUrl: '${cMapBaseUri}',
        cMapPacked: true,
        standardFontDataUrl: '${stdFontBaseUri}'
      });
      pdfDoc = await loadingTask.promise;

      // Read exact per-page dimensions so mixed portrait/landscape pages never distort
      const dims = [];
      for (let i = 1; i <= pdfDoc.numPages; i++) {
        const p = await pdfDoc.getPage(i);
        const vp = p.getViewport({ scale: 1.0 });
        dims.push({ width: vp.width, height: vp.height });
      }
      pageDims = dims;
      pageTexts = new Array(pdfDoc.numPages).fill(null);

      await buildInitialPages(preserveScroll);
      loadingOverlay.classList.add('hidden');
      syncDot.classList.remove('active');

      if (!findBar.classList.contains('hidden') && findInput.value.trim()) {
        void runDocumentSearch(findInput.value.trim());
      }
    }

    // In-document search (Ctrl+F)
    async function ensureAllPageTexts() {
      if (!pdfDoc) return;
      for (let i = 1; i <= pdfDoc.numPages; i++) {
        if (!pageTexts[i - 1]) {
          const p = await pdfDoc.getPage(i);
          const tc = await p.getTextContent();
          const arr = [];
          for (const item of tc.items) {
            if ('str' in item && item.str) arr.push(item.str.toLowerCase());
          }
          pageTexts[i - 1] = arr;
        }
      }
    }

    async function runDocumentSearch(rawQuery) {
      const q = rawQuery.trim().toLowerCase();
      searchMatches = [];
      activeMatchIdx = -1;
      if (!pdfDoc || !q) {
        findCount.textContent = '0 / 0';
        for (const p of pageStates.keys()) applySearchHighlightsToPage(p);
        return;
      }
      await ensureAllPageTexts();
      for (let p = 1; p <= pdfDoc.numPages; p++) {
        const spans = pageTexts[p - 1] || [];
        for (let idx = 0; idx < spans.length; idx++) {
          if (spans[idx].includes(q)) {
            searchMatches.push({ pageNum: p, spanIdx: idx });
          }
        }
      }
      if (searchMatches.length > 0) {
        activeMatchIdx = 0;
        await focusActiveSearchMatch();
      } else {
        findCount.textContent = '0 / 0';
      }
      for (const p of pageStates.keys()) applySearchHighlightsToPage(p);
    }

    async function focusActiveSearchMatch() {
      if (!searchMatches.length || activeMatchIdx < 0) return;
      findCount.textContent = (activeMatchIdx + 1) + ' / ' + searchMatches.length;
      const m = searchMatches[activeMatchIdx];
      await renderPageCanvas(m.pageNum, renderGeneration);
      for (const p of pageStates.keys()) applySearchHighlightsToPage(p);
      const state = pageStates.get(m.pageNum);
      const sp = state?.textLayer?.querySelectorAll('span')?.[m.spanIdx];
      if (sp) {
        sp.scrollIntoView({ block: 'center', behavior: 'smooth' });
      } else if (state) {
        scrollToPage(m.pageNum);
      }
    }

    function stepSearch(delta) {
      if (!searchMatches.length) return;
      activeMatchIdx = (activeMatchIdx + delta + searchMatches.length) % searchMatches.length;
      void focusActiveSearchMatch();
    }

    function openFindBar() {
      findBar.classList.remove('hidden');
      findInput.focus();
      findInput.select();
    }

    function closeFindBar() {
      findBar.classList.add('hidden');
      searchMatches = [];
      activeMatchIdx = -1;
      for (const p of pageStates.keys()) applySearchHighlightsToPage(p);
    }

    btnFindToggle.addEventListener('click', () => {
      if (findBar.classList.contains('hidden')) openFindBar();
      else closeFindBar();
    });
    btnFindClose.addEventListener('click', closeFindBar);
    btnFindNext.addEventListener('click', () => stepSearch(1));
    btnFindPrev.addEventListener('click', () => stepSearch(-1));
    let findTimer = null;
    findInput.addEventListener('input', () => {
      clearTimeout(findTimer);
      findTimer = setTimeout(() => void runDocumentSearch(findInput.value), 160);
    });
    findInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        stepSearch(e.shiftKey ? -1 : 1);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        closeFindBar();
      }
    });

    pageInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        const n = Number(pageInput.value);
        if (!Number.isNaN(n)) scrollToPage(n);
        pageInput.blur();
      }
    });

    window.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        openFindBar();
      }
    });

    let crispTimer = null;
    const resizeObserver = new ResizeObserver(() => {
      if (!pdfDoc || scaleMode === 'manual') return;
      const nextScale = computeTargetScale();
      if (Math.abs(nextScale - currentScale) >= 0.005) {
        applyInstantCssScale(nextScale);
        clearTimeout(crispTimer);
        crispTimer = setTimeout(rerenderVisiblePages, 200);
      }
    });
    resizeObserver.observe(viewerContainer);

    viewerContainer.addEventListener('scroll', updatePageIndicator, { passive: true });

    viewerContainer.addEventListener(
      'wheel',
      (e) => {
        if (!e.ctrlKey || !pdfDoc) return;
        e.preventDefault();
        scaleMode = 'manual';
        const nextScale = clamp(currentScale + (e.deltaY < 0 ? 0.1 : -0.1), 0.3, 3.0);
        applyInstantCssScale(nextScale);
        clearTimeout(crispTimer);
        crispTimer = setTimeout(rerenderVisiblePages, 160);
      },
      { passive: false }
    );

    viewerContainer.addEventListener('dblclick', (e) => {
      const target = e.target;
      if (!(target instanceof HTMLElement)) return;
      if (!target.closest('.text-layer')) return;

      const selected = window.getSelection()?.toString()?.trim() || '';
      const spanText = target.textContent?.trim() || '';
      const snippet = selected.length >= 2 ? selected : spanText;
      if (!snippet) return;

      vscode.postMessage({
        type: 'locateParagraph',
        snippet,
        anchorX: e.clientX,
        anchorY: e.clientY
      });
    });

    function closeInlineEditor() {
      inlineEditor.classList.add('hidden');
      editingParagraphIndex = null;
    }

    function openInlineEditor(match, x, y) {
      editingParagraphIndex = match.index;
      inlineTitle.textContent = '就地编辑段落 #' + match.index + '（保留原排版样式）';
      inlineTextarea.value = match.text;
      inlineEditor.classList.remove('hidden');

      const boxW = Math.min(520, window.innerWidth - 24);
      const left = clamp(x - boxW / 2, 12, Math.max(12, window.innerWidth - boxW - 12));
      const top = clamp(y + 12, 44, Math.max(44, window.innerHeight - 200));
      inlineEditor.style.left = left + 'px';
      inlineEditor.style.top = top + 'px';
      inlineTextarea.focus();
      inlineTextarea.select();
    }

    function submitInlineEdit() {
      if (editingParagraphIndex === null) return;
      btnInlineSave.disabled = true;
      btnInlineSave.textContent = '保存中...';
      vscode.postMessage({
        type: 'saveParagraph',
        index: editingParagraphIndex,
        text: inlineTextarea.value
      });
    }

    btnInlineSave.addEventListener('click', submitInlineEdit);
    btnInlineCancel.addEventListener('click', closeInlineEditor);
    inlineTextarea.addEventListener('keydown', (e) => {
      if (e.ctrlKey && e.key === 'Enter') {
        e.preventDefault();
        submitInlineEdit();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        closeInlineEditor();
      }
    });

    btnFitWidth.addEventListener('click', () => {
      scaleMode = 'fit-width';
      applyInstantCssScale(computeTargetScale());
      rerenderVisiblePages();
    });
    btnFitPage.addEventListener('click', () => {
      scaleMode = 'fit-page';
      applyInstantCssScale(computeTargetScale());
      rerenderVisiblePages();
    });
    btnZoomOut.addEventListener('click', () => {
      scaleMode = 'manual';
      applyInstantCssScale(clamp(currentScale - 0.1, 0.3, 3.0));
      rerenderVisiblePages();
    });
    btnZoomIn.addEventListener('click', () => {
      scaleMode = 'manual';
      applyInstantCssScale(clamp(currentScale + 0.1, 0.3, 3.0));
      rerenderVisiblePages();
    });
    btnReset100.addEventListener('click', () => {
      scaleMode = 'manual';
      applyInstantCssScale(1.0);
      rerenderVisiblePages();
    });
    btnExportPdf.addEventListener('click', () => vscode.postMessage({ type: 'exportPdf' }));
    btnOpenExternal.addEventListener('click', () => vscode.postMessage({ type: 'openExternal' }));
    btnErrOpenExternal.addEventListener('click', () => vscode.postMessage({ type: 'openExternal' }));
    btnReload.addEventListener('click', () => vscode.postMessage({ type: 'reload' }));
    btnErrRetry.addEventListener('click', () => vscode.postMessage({ type: 'reload' }));
    btnCaptureWindow.addEventListener('click', () => {
      vscode.postMessage({
        type: 'captureWindow',
        meta: {
          viewportWidth: viewerContainer.clientWidth,
          viewportHeight: viewerContainer.clientHeight,
          scale: Number(currentScale.toFixed(3)),
          scaleMode,
          page: pageInput.value + '/' + pageTotal.textContent,
          engine: currentEngineInfo
        }
      });
    });

    window.addEventListener('message', async (event) => {
      const msg = event.data;
      if (msg.type === 'status') {
        if (msg.blocking && !pdfDoc) {
          loadingText.textContent = msg.message || '正在处理...';
          loadingOverlay.classList.remove('hidden');
        } else {
          syncDot.classList.add('active');
        }
      } else if (msg.type === 'pdfReady') {
        minComfortableScale = msg.minScale ?? minComfortableScale;
        maxComfortableScale = msg.maxScale ?? maxComfortableScale;
        currentEngineInfo = msg.engineUsed + (msg.cached ? ' · 缓存 ' : ' · ') + msg.durationMs + 'ms';
        engineBadge.textContent = currentEngineInfo;
        try {
          await loadPdfFromUri(msg.pdfUri, Boolean(msg.preserveScroll));
        } catch (err) {
          loadingOverlay.classList.add('hidden');
          syncDot.classList.remove('active');
          errorText.textContent = String(err);
          errorOverlay.classList.remove('hidden');
        }
      } else if (msg.type === 'error') {
        loadingOverlay.classList.add('hidden');
        syncDot.classList.remove('active');
        errorText.textContent = msg.message || 'Unknown error';
        errorOverlay.classList.remove('hidden');
      } else if (msg.type === 'paragraphLocated') {
        if (msg.match) {
          openInlineEditor(msg.match, msg.anchorX || 200, msg.anchorY || 120);
        }
      } else if (msg.type === 'paragraphSaved') {
        btnInlineSave.disabled = false;
        btnInlineSave.textContent = '保存并刷新';
        closeInlineEditor();
      } else if (msg.type === 'paragraphSaveError') {
        btnInlineSave.disabled = false;
        btnInlineSave.textContent = '保存并刷新';
      }
    });

    vscode.postMessage({ type: 'ready' });
  </script>
</body>
</html>`;
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
