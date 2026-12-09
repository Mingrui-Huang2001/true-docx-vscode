# TrueDocx (`true-docx-vscode`)

[English](./README.md)

面向 **VS Code** 的像素级高保真 Word（`.docx`）预览、一键导出 PDF 与无损就地改字扩展，专为解决纯前端 JS 预览器在中文公文、学术论文、软著说明书与分屏窄窗下的排版崩坏问题而设计。

## 为什么需要 TrueDocx？

市面上的纯 JS `.docx` 预览插件（基于 `docx-preview`、`mammoth` 等）用 HTML/CSS 近似模拟 OOXML，在正式文档中极易翻车：
- 中文两端对齐段落被拉出巨大空白间隙
- 目录前导符虚线错位、页眉页脚与编号丢失、公式图表跑版
- 横竖混排页变形、三栏分屏窄视窗横向溢出

**TrueDocx 的核心能力（v0.3.0）：**
1. **100% 原生排版保真**：后台常驻轻量化隐藏引擎（Windows 优先复用 **WPS / Microsoft Word** 热实例，跨平台支持 **LibreOffice**）渲染高分 `PDF.js` 图层，与打印效果完全一致。
2. **丝滑自适应视窗 & 横竖混排精准支持**：拖拽分屏边框时 0ms 瞬时缩放、松手自动重绘高清画布；逐页读取真实页面尺寸，A4 竖版正文与横版宽表/大图混排零变形。
3. **二进制直传流、毫秒级缓存与无闪烁热更新**：告别 Base64 内存膨胀，命中指纹缓存 `<100ms` 秒开（自动清理超 7 天旧缓存）；外部程序（WPS/Word/`python-docx`/AI）修改保存后自动无遮挡平滑刷新并保持阅读位置。
4. **页内全文搜索（`Ctrl+F`）、页码直达与一键导出 PDF**：支持跨页关键词检索高亮跳转、输入页码回车直达、工具栏或资源管理器右键一键导出高清 `.pdf`。
5. **无损双击就地改字**：双击页面任意段落即可弹出就地编辑框，支持多行软换行（`\n` → `<w:br/>`）与原子防损写盘（遇外部 WPS/Word 独占锁自动友好提醒），不破坏任何原有样式、编号、表格与页眉页脚。
6. **一键整窗截屏**：自动剔除 Windows 透明阴影边框，一键截取当前 VS Code 窗口写入剪贴板（直接 `Ctrl+V` 粘贴）并保存至 `.feedback/latest.png`。

## 环境要求

本机装有以下任意一款办公软件即可：
- **Windows**：WPS Office 或 Microsoft Word（推荐，常驻热实例响应最快），或 LibreOffice
- **macOS / Linux**：LibreOffice（`soffice`）

## 安装方式

从 [Releases](https://github.com/Mingrui-Huang2001/true-docx-vscode/releases) 下载 `true-docx-vscode-0.3.0.vsix` 后安装：

```bash
code --install-extension true-docx-vscode-0.3.0.vsix
```
（或在 VS Code 扩展面板右上角 `...` → **从 VSIX 安装...**）

## 本地开发与打包

```bash
npm install
npm run typecheck
npm run build
npm run package
```

## 开源协议

MIT
