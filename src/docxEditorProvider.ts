import * as fs from 'fs';
import * as path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import * as vscode from 'vscode';
import { DocxConverter, RenderEngine } from './converter';
import { findParagraphBySnippet, updateDocxParagraphText } from './docxTextEditor';
import { buildWebviewHtml } from './webviewHtml';

const execFileAsync = promisify(execFile);

class TrueDocxDocument implements vscode.CustomDocument {
  constructor(public readonly uri: vscode.Uri) {}
  dispose(): void {
    // noop
  }
}

export class TrueDocxEditorProvider implements vscode.CustomReadonlyEditorProvider<TrueDocxDocument> {
  public static readonly viewType = 'trueDocx.viewer';
  private readonly openPanels = new Map<vscode.WebviewPanel, vscode.Uri>();
  private lastActiveUri: vscode.Uri | undefined;

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly converter: DocxConverter,
    private readonly onPanelsChanged?: () => void
  ) {}

  public hasOpenPanels(): boolean {
    return this.openPanels.size > 0;
  }

  public getActiveDocxUri(): vscode.Uri | undefined {
    for (const [panel, uri] of this.openPanels.entries()) {
      if (panel.active) return uri;
    }
    return this.lastActiveUri;
  }

  async openCustomDocument(uri: vscode.Uri): Promise<TrueDocxDocument> {
    return new TrueDocxDocument(uri);
  }

  async resolveCustomEditor(
    document: TrueDocxDocument,
    webviewPanel: vscode.WebviewPanel
  ): Promise<void> {
    this.openPanels.set(webviewPanel, document.uri);
    this.lastActiveUri = document.uri;
    this.onPanelsChanged?.();

    webviewPanel.onDidChangeViewState(() => {
      if (webviewPanel.active) {
        this.lastActiveUri = document.uri;
      }
    });

    const mediaRoot = vscode.Uri.joinPath(this.context.extensionUri, 'media');
    const cacheRoot = vscode.Uri.file(this.converter.getCacheDir());

    webviewPanel.webview.options = {
      enableScripts: true,
      localResourceRoots: [mediaRoot, cacheRoot]
    };

    const config = this.readConfig();
    webviewPanel.webview.html = buildWebviewHtml(webviewPanel.webview, this.context.extensionUri, {
      fileName: path.basename(document.uri.fsPath),
      minScale: config.minComfortableScale,
      maxScale: config.maxComfortableScale
    });

    let disposed = false;
    let reloadTimer: NodeJS.Timeout | undefined;
    let suppressNextWatch = false;

    const renderDocument = async (reason: 'initial' | 'reload' | 'watch' | 'edit') => {
      if (disposed) return;
      const cfg = this.readConfig();
      webviewPanel.webview.postMessage({
        type: 'status',
        loading: true,
        blocking: reason === 'initial',
        message: reason === 'initial' ? '正在渲染文档...' : '正在同步更新...'
      });

      try {
        const result = await this.converter.convertToPdf(
          document.uri.fsPath,
          cfg.engine,
          reason === 'reload'
        );
        if (disposed) return;

        // Stream binary PDF directly via local webview URI (zero Base64 memory bloat)
        const pdfUri =
          webviewPanel.webview.asWebviewUri(vscode.Uri.file(result.pdfPath)).toString() +
          `?t=${Date.now()}`;

        webviewPanel.webview.postMessage({
          type: 'pdfReady',
          pdfUri,
          engineUsed: result.engineUsed,
          cached: result.cached,
          durationMs: result.durationMs,
          minScale: cfg.minComfortableScale,
          maxScale: cfg.maxComfortableScale,
          preserveScroll: reason !== 'initial'
        });
      } catch (err) {
        if (disposed) return;
        const msg = err instanceof Error ? err.message : String(err);
        webviewPanel.webview.postMessage({
          type: 'error',
          message: msg
        });
      }
    };

    const dir = path.dirname(document.uri.fsPath);
    const base = path.basename(document.uri.fsPath);
    const watcher = vscode.workspace.createFileSystemWatcher(
      new vscode.RelativePattern(vscode.Uri.file(dir), base)
    );

    const scheduleWatchReload = () => {
      if (suppressNextWatch) {
        suppressNextWatch = false;
        return;
      }
      if (reloadTimer) clearTimeout(reloadTimer);
      reloadTimer = setTimeout(() => {
        void renderDocument('watch');
      }, 450);
    };

    watcher.onDidChange(scheduleWatchReload);
    watcher.onDidCreate(scheduleWatchReload);

    webviewPanel.webview.onDidReceiveMessage(async (msg) => {
      switch (msg.type) {
        case 'ready': {
          await renderDocument('initial');
          break;
        }
        case 'reload': {
          await renderDocument('reload');
          break;
        }
        case 'exportPdf': {
          await this.exportDocxToPdf(document.uri.fsPath);
          break;
        }
        case 'openExternal': {
          await this.openWithSystemApp(document.uri.fsPath);
          break;
        }
        case 'locateParagraph': {
          try {
            const match = await findParagraphBySnippet(
              document.uri.fsPath,
              String(msg.snippet ?? '')
            );
            webviewPanel.webview.postMessage({
              type: 'paragraphLocated',
              match,
              anchorX: msg.anchorX,
              anchorY: msg.anchorY
            });
          } catch (err) {
            vscode.window.showErrorMessage(
              `定位段落失败: ${err instanceof Error ? err.message : String(err)}`
            );
          }
          break;
        }
        case 'saveParagraph': {
          try {
            suppressNextWatch = true;
            await updateDocxParagraphText(
              document.uri.fsPath,
              Number(msg.index),
              String(msg.text ?? '')
            );
            webviewPanel.webview.postMessage({ type: 'paragraphSaved' });
            await renderDocument('edit');
          } catch (err) {
            suppressNextWatch = false;
            const errMsg = err instanceof Error ? err.message : String(err);
            vscode.window.showErrorMessage(`保存失败: ${errMsg}`);
            webviewPanel.webview.postMessage({ type: 'paragraphSaveError', message: errMsg });
          }
          break;
        }
        case 'captureWindow': {
          await this.captureVsCodeWindow(document.uri.fsPath, msg.meta || {});
          break;
        }
      }
    });

    webviewPanel.onDidDispose(() => {
      disposed = true;
      if (reloadTimer) clearTimeout(reloadTimer);
      watcher.dispose();
      this.openPanels.delete(webviewPanel);
      if (this.lastActiveUri?.fsPath === document.uri.fsPath) {
        this.lastActiveUri = this.openPanels.values().next().value;
      }
      this.onPanelsChanged?.();
    });
  }

  public async exportDocxToPdf(docxPath: string): Promise<void> {
    const defaultPdf = path.join(
      path.dirname(docxPath),
      `${path.basename(docxPath, path.extname(docxPath))}.pdf`
    );
    const saveUri = await vscode.window.showSaveDialog({
      defaultUri: vscode.Uri.file(defaultPdf),
      filters: { 'PDF Document': ['pdf'] },
      saveLabel: '导出 PDF'
    });
    if (!saveUri) return;

    try {
      const cfg = this.readConfig();
      const res = await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: `TrueDocx: 正在导出 ${path.basename(saveUri.fsPath)}...`
        },
        () => this.converter.convertToPdf(docxPath, cfg.engine, false)
      );
      await fs.promises.copyFile(res.pdfPath, saveUri.fsPath);
      const openBtn = '打开 PDF';
      const picked = await vscode.window.showInformationMessage(
        `已导出 PDF：${saveUri.fsPath}`,
        openBtn
      );
      if (picked === openBtn) {
        await this.openWithSystemApp(saveUri.fsPath);
      }
    } catch (err) {
      vscode.window.showErrorMessage(
        `导出 PDF 失败: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  private async openWithSystemApp(fsPath: string): Promise<void> {
    try {
      if (process.platform === 'win32') {
        await execFileAsync(
          'powershell.exe',
          [
            '-NoProfile',
            '-NonInteractive',
            '-ExecutionPolicy',
            'Bypass',
            '-Command',
            'Start-Process -FilePath $env:TRUEDOCX_OPEN'
          ],
          {
            timeout: 10000,
            windowsHide: true,
            env: { ...process.env, TRUEDOCX_OPEN: fsPath }
          }
        );
      } else {
        await vscode.env.openExternal(vscode.Uri.file(fsPath));
      }
    } catch (err) {
      vscode.window.showErrorMessage(
        `打开外部程序失败: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  /**
   * Captures the entire active VS Code window on Windows via Win32 DWM bounds + CopyFromScreen,
   * copies it to clipboard, and saves it to .feedback/latest.png.
   */
  public async captureVsCodeWindow(
    docxPath?: string,
    meta: Record<string, unknown> = {}
  ): Promise<void> {
    if (process.platform !== 'win32') {
      vscode.window.showWarningMessage('整窗截屏目前仅支持 Windows。');
      return;
    }

    try {
      const cfg = this.readConfig();
      const wsFolder = docxPath
        ? vscode.workspace.getWorkspaceFolder(vscode.Uri.file(docxPath))?.uri.fsPath
        : vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
      const feedbackDir = cfg.feedbackPath
        ? cfg.feedbackPath
        : path.join(wsFolder || this.context.extensionUri.fsPath, '.feedback');
      fs.mkdirSync(feedbackDir, { recursive: true });

      const latestPng = path.join(feedbackDir, 'latest.png');
      const latestMeta = path.join(feedbackDir, 'latest.json');

      const ps = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class WinCapture {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out RECT pvAttribute, int cbAttribute);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
}
"@
[void][WinCapture]::SetProcessDPIAware()
$hwnd = [WinCapture]::GetForegroundWindow()
$rect = New-Object WinCapture+RECT
$hr = [WinCapture]::DwmGetWindowAttribute($hwnd, 9, [ref]$rect, [System.Runtime.InteropServices.Marshal]::SizeOf($rect))
if ($hr -ne 0) {
  [void][WinCapture]::GetWindowRect($hwnd, [ref]$rect)
}
$w = [Math]::Max(1, $rect.Right - $rect.Left)
$h = [Math]::Max(1, $rect.Bottom - $rect.Top)
$bmp = New-Object System.Drawing.Bitmap($w, $h)
$g = [System.Drawing.Graphics]::FromImage($bmp)
try {
  $g.CopyFromScreen($rect.Left, $rect.Top, 0, 0, (New-Object System.Drawing.Size($w, $h)))
  $bmp.Save($env:TRUEDOCX_IMG, [System.Drawing.Imaging.ImageFormat]::Png)
  [System.Windows.Forms.Clipboard]::SetImage($bmp)
  Write-Output "$w,$h"
} finally {
  $g.Dispose()
  $bmp.Dispose()
}
`;

      const { stdout } = await execFileAsync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-STA', '-Command', ps],
        {
          timeout: 10000,
          windowsHide: true,
          env: { ...process.env, TRUEDOCX_IMG: latestPng }
        }
      );

      const dims = stdout.trim();
      await fs.promises.writeFile(
        latestMeta,
        JSON.stringify(
          {
            ...meta,
            windowPixels: dims,
            docxPath: docxPath || null,
            capturedAt: new Date().toISOString()
          },
          null,
          2
        ),
        'utf8'
      );

      const openFileAction = '在资源管理器定位';
      const picked = await vscode.window.showInformationMessage(
        `已截取 VS Code 整窗并复制到剪贴板（Ctrl+V 可直接粘贴），已保存至 ${latestPng}`,
        openFileAction
      );
      if (picked === openFileAction) {
        await execFileAsync('explorer.exe', [`/select,${latestPng}`]).catch(() => {});
      }
    } catch (err) {
      vscode.window.showErrorMessage(
        `整窗截屏失败: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  private readConfig(): {
    engine: RenderEngine;
    minComfortableScale: number;
    maxComfortableScale: number;
    feedbackPath: string;
  } {
    const cfg = vscode.workspace.getConfiguration('trueDocx');
    return {
      engine: cfg.get<RenderEngine>('engine', 'auto'),
      minComfortableScale: cfg.get<number>('minComfortableScale', 0.55),
      maxComfortableScale: cfg.get<number>('maxComfortableScale', 1.5),
      feedbackPath: cfg.get<string>('feedbackPath', '')
    };
  }
}
