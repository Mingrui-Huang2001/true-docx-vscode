import * as crypto from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ChildProcessWithoutNullStreams, execFile, spawn } from 'child_process';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

export type RenderEngine = 'auto' | 'wps' | 'word' | 'libreoffice';

export interface ConversionResult {
  pdfPath: string;
  engineUsed: string;
  cached: boolean;
  durationMs: number;
}

interface PendingJob {
  resolve: (engineLabel: string) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

/**
 * Persistent background PowerShell worker that keeps a single hidden WPS/Word COM instance alive
 * for fast repeated conversions (~0.5-1.5s warm instead of ~8s cold start), auto-closing after idle.
 */
class WindowsComWorker {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private currentEngine: 'wps' | 'word' | null = null;
  private queue: Array<{
    inPath: string;
    outPath: string;
    resolve: (engineLabel: string) => void;
    reject: (err: Error) => void;
  }> = [];
  private activeJob: PendingJob | null = null;
  private stdoutBuf = '';
  private idleTimer: NodeJS.Timeout | null = null;
  private readonly idleMs = 3 * 60 * 1000;

  public convert(
    inPath: string,
    outPath: string,
    preferred: 'wps' | 'word'
  ): Promise<string> {
    return new Promise((resolve, reject) => {
      this.queue.push({ inPath, outPath, resolve, reject });
      this.pump(preferred);
    });
  }

  private pump(preferred: 'wps' | 'word'): void {
    if (this.activeJob || this.queue.length === 0) return;
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }

    const next = this.queue.shift()!;
    if (!this.proc || this.proc.killed || this.currentEngine !== preferred) {
      this.dispose();
      this.startWorker(preferred);
    }

    const timer = setTimeout(() => {
      if (this.activeJob) {
        const job = this.activeJob;
        this.activeJob = null;
        this.dispose();
        job.reject(new Error('COM worker conversion timed out (45s)'));
        this.pump(preferred);
      }
    }, 45000);

    this.activeJob = {
      resolve: (label) => {
        clearTimeout(timer);
        next.resolve(label);
      },
      reject: (err) => {
        clearTimeout(timer);
        next.reject(err);
      },
      timer
    };

    const payload = JSON.stringify({ inPath: next.inPath, outPath: next.outPath }) + '\n';
    try {
      this.proc!.stdin.write(payload, 'utf8');
    } catch (err) {
      const job = this.activeJob;
      this.activeJob = null;
      this.dispose();
      job?.reject(err instanceof Error ? err : new Error(String(err)));
    }
  }

  private startWorker(preferred: 'wps' | 'word'): void {
    this.currentEngine = preferred;
    const order =
      preferred === 'wps'
        ? 'KWPS.Application:WPS,WPS.Application:WPS,Word.Application:Word'
        : 'Word.Application:Word,KWPS.Application:WPS,WPS.Application:WPS';

    const script = `
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$pairs = $env:TRUEDOCX_ORDER -split ','
$app = $null
$engineLabel = ''
foreach ($p in $pairs) {
  $parts = $p -split ':'
  try {
    $app = New-Object -ComObject $parts[0]
    if ($null -ne $app) {
      $engineLabel = $parts[1]
      break
    }
  } catch {}
}

if ($null -eq $app) {
  Write-Output ('{"ok":false,"error":"No WPS or Word COM available"}')
  exit 1
}

try { $app.Visible = $false } catch {}
try { $app.DisplayAlerts = 0 } catch {}

try {
  while ($true) {
    $line = [Console]::In.ReadLine()
    if ($null -eq $line) { break }
    $line = $line.Trim()
    if ($line -eq '' -or $line -eq 'EXIT') { break }
    try {
      $req = $line | ConvertFrom-Json
      $doc = $null
      try {
        $doc = $app.Documents.Open($req.inPath, $false, $true, $false)
        try {
          $doc.ExportAsFixedFormat($req.outPath, 17)
        } catch {
          $doc.SaveAs2($req.outPath, 17)
        }
        Write-Output ('{"ok":true,"engine":"' + $engineLabel + '"}')
      } finally {
        if ($null -ne $doc) {
          try { $doc.Close(0) } catch {}
          try { [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($doc) } catch {}
        }
      }
    } catch {
      $msg = ($_.Exception.Message -replace '\\\\', '\\\\\\\\' -replace '"', '\\"' -replace '\\r|\\n', ' ')
      Write-Output ('{"ok":false,"error":"' + $msg + '"}')
    }
  }
} finally {
  if ($null -ne $app) {
    try { $app.Quit() } catch {}
    try { [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($app) } catch {}
  }
}
`;

    this.stdoutBuf = '';
    const proc = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      {
        windowsHide: true,
        env: { ...process.env, TRUEDOCX_ORDER: order }
      }
    );

    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', (chunk: string) => {
      this.stdoutBuf += chunk;
      let idx: number;
      while ((idx = this.stdoutBuf.indexOf('\n')) !== -1) {
        const line = this.stdoutBuf.slice(0, idx).trim();
        this.stdoutBuf = this.stdoutBuf.slice(idx + 1);
        if (!line.startsWith('{')) continue;

        const job = this.activeJob;
        this.activeJob = null;
        if (job) {
          try {
            const parsed = JSON.parse(line);
            if (parsed.ok) {
              job.resolve(parsed.engine || 'COM');
            } else {
              job.reject(new Error(parsed.error || 'COM conversion failed'));
            }
          } catch (e) {
            job.reject(e instanceof Error ? e : new Error(String(e)));
          }
        }
        this.scheduleIdleShutdown();
        if (this.currentEngine) this.pump(this.currentEngine);
      }
    });

    proc.on('exit', () => {
      if (this.proc === proc) {
        this.proc = null;
      }
      if (this.activeJob) {
        const job = this.activeJob;
        this.activeJob = null;
        job.reject(new Error('COM worker exited unexpectedly'));
      }
    });

    this.proc = proc;
  }

  private scheduleIdleShutdown(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    if (this.queue.length > 0 || this.activeJob) return;
    this.idleTimer = setTimeout(() => this.dispose(), this.idleMs);
  }

  public dispose(): void {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    if (this.proc) {
      try {
        this.proc.stdin.write('EXIT\n');
        this.proc.stdin.end();
      } catch {
        // ignore
      }
      const p = this.proc;
      this.proc = null;
      setTimeout(() => {
        try {
          if (!p.killed) p.kill();
        } catch {
          // ignore
        }
      }, 1500);
    }
  }
}

export class DocxConverter {
  private readonly cacheDir: string;
  private readonly inflight = new Map<string, Promise<ConversionResult>>();
  private readonly comWorker = new WindowsComWorker();

  constructor(cacheBaseDir?: string) {
    this.cacheDir = cacheBaseDir || path.join(os.tmpdir(), 'true-docx-vscode-cache');
    fs.mkdirSync(this.cacheDir, { recursive: true });
    void this.pruneStaleCache();
  }

  public getCacheDir(): string {
    return this.cacheDir;
  }

  public dispose(): void {
    this.comWorker.dispose();
  }

  public async pruneStaleCache(maxAgeMs = 7 * 24 * 60 * 60 * 1000): Promise<void> {
    if (!fs.existsSync(this.cacheDir)) return;
    const cutoff = Date.now() - maxAgeMs;
    try {
      const entries = await fs.promises.readdir(this.cacheDir);
      for (const entry of entries) {
        const full = path.join(this.cacheDir, entry);
        try {
          const st = await fs.promises.stat(full);
          if (st.mtimeMs < cutoff) {
            await fs.promises.rm(full, { recursive: true, force: true });
          }
        } catch {
          // ignore
        }
      }
    } catch {
      // ignore
    }
  }

  public async invalidateFileCache(docxPath: string): Promise<void> {
    try {
      const key = await this.computeFileKey(docxPath);
      for (const ext of ['.pdf', '.json']) {
        const p = path.join(this.cacheDir, `${key}${ext}`);
        if (fs.existsSync(p)) {
          await fs.promises.rm(p, { force: true });
        }
      }
    } catch {
      // ignore
    }
  }

  public clearCache(): void {
    if (!fs.existsSync(this.cacheDir)) return;
    for (const entry of fs.readdirSync(this.cacheDir)) {
      const full = path.join(this.cacheDir, entry);
      try {
        fs.rmSync(full, { recursive: true, force: true });
      } catch {
        // ignore locked files
      }
    }
  }

  private async computeFileKey(docxPath: string): Promise<string> {
    const stat = await fs.promises.stat(docxPath);
    const hash = crypto.createHash('sha256');
    hash.update(docxPath);
    hash.update(String(stat.size));
    hash.update(String(Math.floor(stat.mtimeMs)));
    const fd = await fs.promises.open(docxPath, 'r');
    try {
      const headSize = Math.min(65536, stat.size);
      const headBuf = Buffer.alloc(headSize);
      await fd.read(headBuf, 0, headSize, 0);
      hash.update(headBuf);
      if (stat.size > headSize) {
        const tailSize = Math.min(65536, stat.size - headSize);
        const tailBuf = Buffer.alloc(tailSize);
        await fd.read(tailBuf, 0, tailSize, stat.size - tailSize);
        hash.update(tailBuf);
      }
    } finally {
      await fd.close();
    }
    return hash.digest('hex').slice(0, 24);
  }

  public async convertToPdf(
    docxPath: string,
    preferredEngine: RenderEngine = 'auto',
    forceRefresh = false
  ): Promise<ConversionResult> {
    const start = Date.now();
    if (forceRefresh) {
      await this.invalidateFileCache(docxPath);
    }
    const key = await this.computeFileKey(docxPath);
    const cachedPdf = path.join(this.cacheDir, `${key}.pdf`);
    const metaPath = path.join(this.cacheDir, `${key}.json`);

    if (fs.existsSync(cachedPdf)) {
      let engineUsed = 'cache';
      try {
        if (fs.existsSync(metaPath)) {
          const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
          engineUsed = meta.engineUsed || 'cache';
        }
      } catch {
        // ignore
      }
      return {
        pdfPath: cachedPdf,
        engineUsed,
        cached: true,
        durationMs: Date.now() - start
      };
    }

    const existing = this.inflight.get(key);
    if (existing) {
      return existing;
    }

    const job = this.doConvert(docxPath, cachedPdf, metaPath, preferredEngine, start).finally(() => {
      this.inflight.delete(key);
    });
    this.inflight.set(key, job);
    return job;
  }

  private async doConvert(
    docxPath: string,
    outputPdf: string,
    metaPath: string,
    preferredEngine: RenderEngine,
    start: number
  ): Promise<ConversionResult> {
    const tempDir = await fs.promises.mkdtemp(path.join(this.cacheDir, 'work-'));
    const tempDocx = path.join(tempDir, 'input.docx');
    const tempPdf = path.join(tempDir, 'output.pdf');
    await fs.promises.copyFile(docxPath, tempDocx);

    const errors: string[] = [];

    try {
      if (process.platform === 'win32' && preferredEngine !== 'libreoffice') {
        try {
          const pref = preferredEngine === 'word' ? 'word' : 'wps';
          const engineLabel = await this.comWorker.convert(tempDocx, tempPdf, pref);
          if (fs.existsSync(tempPdf) && fs.statSync(tempPdf).size > 0) {
            await fs.promises.copyFile(tempPdf, outputPdf);
            await fs.promises.writeFile(
              metaPath,
              JSON.stringify({ engineUsed: engineLabel, createdAt: Date.now() }),
              'utf8'
            );
            return {
              pdfPath: outputPdf,
              engineUsed: engineLabel,
              cached: false,
              durationMs: Date.now() - start
            };
          }
        } catch (err) {
          errors.push(`COM: ${err instanceof Error ? err.message : String(err)}`);
        }
      }

      try {
        await this.convertViaLibreOffice(tempDocx, tempDir, tempPdf);
        if (fs.existsSync(tempPdf) && fs.statSync(tempPdf).size > 0) {
          await fs.promises.copyFile(tempPdf, outputPdf);
          await fs.promises.writeFile(
            metaPath,
            JSON.stringify({ engineUsed: 'LibreOffice', createdAt: Date.now() }),
            'utf8'
          );
          return {
            pdfPath: outputPdf,
            engineUsed: 'LibreOffice',
            cached: false,
            durationMs: Date.now() - start
          };
        }
      } catch (err) {
        errors.push(`LibreOffice: ${err instanceof Error ? err.message : String(err)}`);
      }

      throw new Error(`Unable to convert .docx to PDF.\n${errors.join('\n')}`);
    } finally {
      try {
        await fs.promises.rm(tempDir, { recursive: true, force: true });
      } catch {
        // ignore
      }
    }
  }

  private async convertViaLibreOffice(
    inputDocx: string,
    outDir: string,
    expectedPdf: string
  ): Promise<void> {
    const candidates =
      process.platform === 'win32'
        ? [
            'soffice',
            'C:\\Program Files\\LibreOffice\\program\\soffice.exe',
            'C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe'
          ]
        : process.platform === 'darwin'
          ? ['soffice', '/Applications/LibreOffice.app/Contents/MacOS/soffice']
          : ['soffice', 'libreoffice'];

    let lastErr: unknown = null;
    for (const bin of candidates) {
      try {
        await execFileAsync(
          bin,
          ['--headless', '--norestore', '--convert-to', 'pdf', '--outdir', outDir, inputDocx],
          { timeout: 60000, windowsHide: true }
        );
        const generated = path.join(outDir, 'input.pdf');
        if (fs.existsSync(generated)) {
          await fs.promises.rename(generated, expectedPdf);
          return;
        }
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr || new Error('LibreOffice (soffice) not found');
  }
}
