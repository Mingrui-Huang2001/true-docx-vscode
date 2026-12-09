import * as esbuild from 'esbuild';
import * as fs from 'fs';
import * as path from 'path';

const isWatch = process.argv.includes('--watch');

function copyDirSync(src, dest) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirSync(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function copyPdfJsAssets() {
  const mediaPdfDir = path.resolve('media', 'pdfjs');
  fs.mkdirSync(mediaPdfDir, { recursive: true });

  const pdfDist = path.resolve('node_modules', 'pdfjs-dist');
  const buildDir = path.join(pdfDist, 'build');

  for (const file of ['pdf.min.mjs', 'pdf.worker.min.mjs']) {
    const src = path.join(buildDir, file);
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, path.join(mediaPdfDir, file));
    }
  }

  copyDirSync(path.join(pdfDist, 'cmaps'), path.join(mediaPdfDir, 'cmaps'));
  copyDirSync(path.join(pdfDist, 'standard_fonts'), path.join(mediaPdfDir, 'standard_fonts'));
  console.log('[esbuild] Copied pdfjs-dist assets to media/pdfjs');
}

copyPdfJsAssets();

const ctx = await esbuild.context({
  entryPoints: ['src/extension.ts'],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node18',
  outfile: 'dist/extension.js',
  external: ['vscode'],
  sourcemap: true,
  logLevel: 'info'
});

if (isWatch) {
  await ctx.watch();
  console.log('[esbuild] Watching...');
} else {
  await ctx.rebuild();
  await ctx.dispose();
}
