import * as vscode from 'vscode';
import { DocxConverter } from './converter';
import { TrueDocxEditorProvider } from './docxEditorProvider';

let converterInstance: DocxConverter | undefined;

export function activate(context: vscode.ExtensionContext): void {
  const converter = new DocxConverter();
  converterInstance = converter;

  const snapItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 95);
  snapItem.text = '$(device-camera) 截屏';
  snapItem.tooltip = '截取整个 VS Code 窗口到剪贴板并保存到 .feedback/latest.png';
  snapItem.command = 'trueDocx.captureWindow';
  context.subscriptions.push(snapItem);

  let provider: TrueDocxEditorProvider;
  const syncStatusBarVisibility = () => {
    const alwaysShow = vscode.workspace
      .getConfiguration('trueDocx')
      .get<boolean>('showCaptureStatusBar', false);
    if (alwaysShow || provider.hasOpenPanels()) {
      snapItem.show();
    } else {
      snapItem.hide();
    }
  };

  provider = new TrueDocxEditorProvider(context, converter, syncStatusBarVisibility);
  syncStatusBarVisibility();

  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('trueDocx.showCaptureStatusBar')) {
        syncStatusBarVisibility();
      }
    })
  );

  context.subscriptions.push(
    vscode.window.registerCustomEditorProvider(TrueDocxEditorProvider.viewType, provider, {
      webviewOptions: {
        retainContextWhenHidden: true
      },
      supportsMultipleEditorsPerDocument: false
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('trueDocx.openWithTrueDocx', async (uri?: vscode.Uri) => {
      const target = uri || provider.getActiveDocxUri() || vscode.window.activeTextEditor?.document.uri;
      if (!target) {
        vscode.window.showWarningMessage('请先选择一个 .docx 文件。');
        return;
      }
      await vscode.commands.executeCommand('vscode.openWith', target, TrueDocxEditorProvider.viewType);
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('trueDocx.exportPdf', async (uri?: vscode.Uri) => {
      const target = uri || provider.getActiveDocxUri();
      if (!target) {
        vscode.window.showWarningMessage('请先打开或在资源管理器中右键选择一个 .docx 文件。');
        return;
      }
      await provider.exportDocxToPdf(target.fsPath);
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('trueDocx.clearCache', () => {
      converter.clearCache();
      vscode.window.showInformationMessage('TrueDocx 渲染缓存已清理。');
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('trueDocx.captureWindow', async () => {
      await provider.captureVsCodeWindow(provider.getActiveDocxUri()?.fsPath);
    })
  );
}

export function deactivate(): void {
  converterInstance?.dispose();
}
