import * as fs from 'fs';
import * as path from 'path';
import JSZip from 'jszip';

export interface ParagraphMatch {
  index: number;
  text: string;
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function encodeXmlEntities(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function normalizeForSearch(str: string): string {
  return str.replace(/\s+/g, '').toLowerCase();
}

/**
 * Matches innermost <w:p>...</w:p> blocks without swallowing nested <w:p> inside <w:txbxContent>.
 */
const INNER_P_REGEX = /<w:p\b[^>]*>(?:(?!<w:p\b)[\s\S])*?<\/w:p>/g;

function extractParagraphPlainText(pXml: string): string {
  const tokenRegex = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>|<w:(?:br|cr)\b[^>]*\/>|<w:tab\b[^>]*\/>/g;
  let text = '';
  let m: RegExpExecArray | null;
  while ((m = tokenRegex.exec(pXml)) !== null) {
    if (m[1] !== undefined) {
      text += decodeXmlEntities(m[1]);
    } else if (m[0].startsWith('<w:tab')) {
      text += '\t';
    } else {
      text += '\n';
    }
  }
  return text;
}

/**
 * Find the best matching paragraph in word/document.xml for a clicked text snippet from the rendered page.
 */
export async function findParagraphBySnippet(
  docxPath: string,
  snippet: string
): Promise<ParagraphMatch | null> {
  const query = normalizeForSearch(snippet);
  if (!query) return null;

  const buf = await fs.promises.readFile(docxPath);
  const zip = await JSZip.loadAsync(buf);
  const docFile = zip.file('word/document.xml');
  if (!docFile) throw new Error('Invalid .docx file: word/document.xml not found');

  const xml = await docFile.async('string');
  const pRegex = new RegExp(INNER_P_REGEX.source, 'g');

  let match: RegExpExecArray | null;
  let idx = 0;
  let best: { index: number; text: string; score: number } | null = null;

  while ((match = pRegex.exec(xml)) !== null) {
    const pXml = match[0];
    const text = extractParagraphPlainText(pXml);
    const norm = normalizeForSearch(text);
    if (norm.length > 0) {
      if (norm === query) {
        return { index: idx, text };
      }
      if (norm.includes(query)) {
        const score = query.length / norm.length + 1;
        if (!best || score > best.score) {
          best = { index: idx, text, score };
        }
      } else if (query.length >= 4 && query.includes(norm) && norm.length >= 2) {
        const score = norm.length / query.length;
        if (!best || score > best.score) {
          best = { index: idx, text, score };
        }
      }
    }
    idx++;
  }

  return best ? { index: best.index, text: best.text } : null;
}

function buildReplacementRunsXml(newText: string, firstAttrs: string): string {
  const normalized = newText.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const parts: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = encodeXmlEntities(lines[i]);
    const needsPreserve = /^\s|\s$|\s{2,}/.test(lines[i]);
    if (i === 0) {
      const hasPreserve = /xml:space=/.test(firstAttrs);
      const attrs = needsPreserve && !hasPreserve ? `${firstAttrs} xml:space="preserve"` : firstAttrs;
      parts.push(`<w:t${attrs}>${line}</w:t>`);
    } else {
      const attrs = needsPreserve ? ' xml:space="preserve"' : '';
      parts.push(`<w:br/><w:t${attrs}>${line}</w:t>`);
    }
  }
  return parts.join('');
}

/**
 * Losslessly update text of a specific paragraph by index:
 * Preserves all <w:pPr>, <w:rPr>, numbering, styles, headers, footers, images, and tables,
 * converts multiline \n into OOXML <w:br/>, and writes atomically to disk.
 */
export async function updateDocxParagraphText(
  docxPath: string,
  paragraphIndex: number,
  newText: string
): Promise<void> {
  const buf = await fs.promises.readFile(docxPath);
  const zip = await JSZip.loadAsync(buf);
  const docFile = zip.file('word/document.xml');
  if (!docFile) throw new Error('Invalid .docx file: word/document.xml not found');

  const xml = await docFile.async('string');
  const pRegex = new RegExp(INNER_P_REGEX.source, 'g');
  let currentIdx = 0;
  let replaced = false;

  const updatedXml = xml.replace(pRegex, (pXml) => {
    const isTarget = currentIdx === paragraphIndex;
    currentIdx++;
    if (!isTarget) return pXml;

    // Clear prior soft breaks inside runs so repeated edits don't duplicate <w:br/>
    const cleanedP = pXml.replace(/<w:(?:br|cr)\b[^>]*\/>/g, '');
    let firstT = true;
    const updatedP = cleanedP.replace(/<w:t(\b[^>]*)>[\s\S]*?<\/w:t>/g, (_full, attrs: string) => {
      if (firstT) {
        firstT = false;
        return buildReplacementRunsXml(newText, attrs);
      }
      return `<w:t${attrs}></w:t>`;
    });

    if (!firstT) replaced = true;
    return updatedP;
  });

  if (!replaced) {
    throw new Error(`Paragraph #${paragraphIndex} has no editable text runs`);
  }

  zip.file('word/document.xml', updatedXml);
  const outBuf = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 }
  });

  const tmpPath = path.join(
    path.dirname(docxPath),
    `.~truedocx-${process.pid}-${Date.now()}.tmp`
  );
  try {
    await fs.promises.writeFile(tmpPath, outBuf);
    await fs.promises.rename(tmpPath, docxPath);
  } catch (err) {
    await fs.promises.rm(tmpPath, { force: true }).catch(() => {});
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'EBUSY' || code === 'EPERM' || code === 'EACCES') {
      throw new Error('该文档正被 WPS / Word 等外部程序打开占用，请先关闭外部窗口后再保存。');
    }
    throw err;
  }
}
