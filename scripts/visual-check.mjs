import * as fs from 'fs';
import * as http from 'http';
import * as path from 'path';
import { spawn, execFile } from 'child_process';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

const ROOT = path.resolve('.');
const SAMPLE_DOCX = process.argv[2] || process.env.SAMPLE_DOCX || '';
if (!SAMPLE_DOCX) {
  console.error('Usage: node scripts/visual-check.mjs <path-to-sample.docx>');
  process.exit(1);
}
const OUT_DIR = path.join(ROOT, '.feedback');
fs.mkdirSync(OUT_DIR, { recursive: true });

async function convertViaWpsOrWord(inputDocx, outputPdf) {
  const tempDocx = path.join(OUT_DIR, 'temp-sample.docx');
  fs.copyFileSync(inputDocx, tempDocx);
  const psScript = `
$ErrorActionPreference = 'Stop'
$inPath = $env:TRUEDOCX_IN
$outPath = $env:TRUEDOCX_OUT
$app = $null
$engine = ''
foreach ($pair in @(@('KWPS.Application','WPS'), @('Word.Application','Word'))) {
  try {
    $app = New-Object -ComObject $pair[0]
    if ($null -ne $app) { $engine = $pair[1]; break }
  } catch {}
}
if ($null -eq $app) { throw 'No WPS or Word COM available' }
$doc = $null
try {
  try { $app.Visible = $false } catch {}
  try { $app.DisplayAlerts = 0 } catch {}
  $doc = $app.Documents.Open($inPath, $false, $true, $false)
  try { $doc.ExportAsFixedFormat($outPath, 17) } catch { $doc.SaveAs2($outPath, 17) }
  Write-Output "ENGINE=$engine"
} finally {
  if ($null -ne $doc) { try { $doc.Close(0) } catch {} }
  if ($null -ne $app) { try { $app.Quit() } catch {} }
}
`;
  const t0 = Date.now();
  try {
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psScript],
      {
        timeout: 60000,
        windowsHide: true,
        env: { ...process.env, TRUEDOCX_IN: tempDocx, TRUEDOCX_OUT: outputPdf }
      }
    );
    const engineMatch = stdout.match(/ENGINE=(\w+)/);
    return { engine: engineMatch ? engineMatch[1] : 'COM', ms: Date.now() - t0 };
  } finally {
    try { fs.rmSync(tempDocx, { force: true }); } catch {}
  }
}

function findBrowser() {
  const candidates = [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

function buildTestHtml(pageNum, outName) {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<style>
  * { box-sizing: border-box; }
  html, body { margin:0; padding:0; width:100%; height:100%; background:#2b2d30; color:#ddd; font-family:"Segoe UI","Microsoft YaHei",sans-serif; font-size:12px; overflow:hidden; }
  #viewer { width:100%; height:100%; overflow:auto; padding:12px; display:flex; flex-direction:column; align-items:center; }
  .page { background:#fff; box-shadow:0 3px 14px rgba(0,0,0,0.45); border-radius:2px; overflow:hidden; }
  canvas { display:block; }
</style>
</head>
<body>
  <div id="viewer"></div>
  <script type="module">
    import * as pdfjsLib from '/pdfjs/pdf.min.mjs';
    pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.mjs';
    const viewer = document.getElementById('viewer');
    try {
      const pdf = await pdfjsLib.getDocument({
        url: '/sample.pdf',
        cMapUrl: '/pdfjs/cmaps/',
        cMapPacked: true,
        standardFontDataUrl: '/pdfjs/standard_fonts/'
      }).promise;

      const p = await pdf.getPage(${pageNum});
      const baseVp = p.getViewport({ scale: 1.0 });
      const vw = viewer.clientWidth;
      const vh = viewer.clientHeight;
      const containerW = Math.max(200, vw - 24);
      const scale = Math.max(0.55, Math.min(1.5, containerW / baseVp.width));
      const vp = p.getViewport({ scale });
      const dpr = 2;

      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(vp.width * dpr);
      canvas.height = Math.floor(vp.height * dpr);
      canvas.style.width = Math.floor(vp.width) + 'px';
      canvas.style.height = Math.floor(vp.height) + 'px';
      const ctx = canvas.getContext('2d', { alpha: false });
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      await p.render({ canvasContext: ctx, viewport: vp }).promise;

      const wrap = document.createElement('div');
      wrap.className = 'page';
      wrap.appendChild(canvas);
      viewer.appendChild(wrap);

      // Composite viewport screenshot (same logic as extension 📷 button)
      const barH = 26;
      const out = document.createElement('canvas');
      out.width = Math.floor(vw * dpr);
      out.height = Math.floor((vh + barH) * dpr);
      const octx = out.getContext('2d');
      octx.setTransform(dpr, 0, 0, dpr, 0, 0);
      octx.fillStyle = '#2b2d30';
      octx.fillRect(0, 0, vw, vh + barH);
      octx.fillStyle = '#1e1e1e';
      octx.fillRect(0, 0, vw, barH);
      octx.fillStyle = '#d4d4d4';
      octx.font = '12px Consolas, "Microsoft YaHei", sans-serif';
      const overflowX = viewer.scrollWidth > viewer.clientWidth;
      const info = 'TrueDocx 自检 | 视窗 ' + vw + 'x' + vh + ' | 适宽 ' + Math.round(scale * 100) + '% | 第 ${pageNum}/' + pdf.numPages + ' 页 | 横向溢出: ' + (overflowX ? 'YES' : 'NO');
      octx.fillText(info, 10, 17);

      const cRect = viewer.getBoundingClientRect();
      const pRect = wrap.getBoundingClientRect();
      octx.drawImage(canvas, pRect.left - cRect.left, pRect.top - cRect.top + barH, pRect.width, pRect.height);

      await fetch('/upload?name=${encodeURIComponent(outName)}', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dataUrl: out.toDataURL('image/png'), info, overflowX, scale, numPages: pdf.numPages })
      });
    } catch (err) {
      await fetch('/error', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ error: err?.stack || String(err) })
      });
    }
  </script>
</body>
</html>`;
}

async function main() {
  if (!fs.existsSync(SAMPLE_DOCX)) {
    throw new Error(`Sample docx not found: ${SAMPLE_DOCX}`);
  }
  const pdfPath = path.join(OUT_DIR, 'sample.pdf');
  if (!fs.existsSync(pdfPath) || process.argv.includes('--force')) {
    console.log('[visual-check] Converting sample docx...');
    const conv = await convertViaWpsOrWord(SAMPLE_DOCX, pdfPath);
    console.log(`[visual-check] Converted via ${conv.engine} in ${conv.ms}ms -> ${pdfPath}`);
  } else {
    console.log(`[visual-check] Reusing cached ${pdfPath}`);
  }

  const browser = findBrowser();
  if (!browser) throw new Error('No Edge/Chrome found');

  const mimeMap = {
    '.html': 'text/html; charset=utf-8',
    '.mjs': 'application/javascript; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.pdf': 'application/pdf',
    '.bcmap': 'application/octet-stream',
    '.pfb': 'application/octet-stream'
  };

  let resolver = null;

  const server = http.createServer((req, res) => {
    const u = new URL(req.url || '/', 'http://127.0.0.1');
    if (u.pathname === '/check') {
      const page = Number(u.searchParams.get('page') || '1');
      const name = u.searchParams.get('name') || 'out.png';
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(buildTestHtml(page, name));
      return;
    }
    if (u.pathname === '/upload' && req.method === 'POST') {
      let body = '';
      req.on('data', (chunk) => (body += chunk));
      req.on('end', () => {
        const parsed = JSON.parse(body);
        const name = u.searchParams.get('name') || 'out.png';
        const outPng = path.join(OUT_DIR, name);
        const buf = Buffer.from(parsed.dataUrl.replace(/^data:image\/png;base64,/, ''), 'base64');
        fs.writeFileSync(outPng, buf);
        console.log(`[visual-check] Captured ${name} | ${parsed.info}`);
        res.writeHead(200);
        res.end('ok');
        if (resolver) resolver({ ok: true, ...parsed });
      });
      return;
    }
    if (u.pathname === '/error' && req.method === 'POST') {
      let body = '';
      req.on('data', (chunk) => (body += chunk));
      req.on('end', () => {
        console.error('[visual-check] Browser error:', body);
        res.writeHead(200);
        res.end('ok');
        if (resolver) resolver({ ok: false, error: body });
      });
      return;
    }
    if (u.pathname === '/sample.pdf') {
      res.writeHead(200, { 'Content-Type': 'application/pdf' });
      fs.createReadStream(pdfPath).pipe(res);
      return;
    }
    if (u.pathname.startsWith('/pdfjs/')) {
      const rel = u.pathname.replace('/pdfjs/', '');
      const full = path.join(ROOT, 'media', 'pdfjs', rel);
      if (fs.existsSync(full) && fs.statSync(full).isFile()) {
        const ext = path.extname(full);
        res.writeHead(200, { 'Content-Type': mimeMap[ext] || 'application/octet-stream' });
        fs.createReadStream(full).pipe(res);
        return;
      }
    }
    res.writeHead(404);
    res.end('Not found');
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;

  try {
    const cases = [
      { name: 'page1-toc-680.png', page: 1, width: 680, height: 920 },
      { name: 'page2-body-680.png', page: 2, width: 680, height: 920 }
    ];
    for (const c of cases) {
      const done = new Promise((r) => (resolver = r));
      const proc = spawn(
        browser,
        [
          '--headless=new',
          '--disable-gpu',
          '--no-sandbox',
          `--window-size=${c.width},${c.height}`,
          `http://127.0.0.1:${port}/check?page=${c.page}&name=${encodeURIComponent(c.name)}`
        ],
        { windowsHide: true, stdio: 'ignore' }
      );
      const result = await Promise.race([
        done,
        new Promise((r) => setTimeout(() => r({ ok: false, error: 'timeout' }), 20000))
      ]);
      try { proc.kill(); } catch {}
      if (!result.ok) {
        throw new Error(`Visual check failed for ${c.name}: ${result.error}`);
      }
    }
  } finally {
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
