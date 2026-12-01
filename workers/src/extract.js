import { inflateSync } from 'node:zlib';

function latin1(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
  return out;
}

function stringsFrom(raw) {
  const out = [];
  const tj = /\((?:\\\)|\\.|[^)]){2,}\)\s*Tj/g;
  let match;
  while ((match = tj.exec(raw))) {
    out.push(match[0].slice(1, match[0].lastIndexOf(')')).replace(/\\n/g, '\n').replace(/\\(.)/g, '$1'));
  }
  const tjArray = /\[(.*?)\]\s*TJ/gs;
  while ((match = tjArray.exec(raw))) {
    const parts = match[1].match(/\((?:\\\)|\\.|[^)])*\)/g) || [];
    out.push(parts.map((p) => p.slice(1, -1).replace(/\\(.)/g, '$1')).join(''));
  }
  return out.filter(Boolean);
}

function inflateStreams(raw) {
  const extra = [];
  const re = /stream\r?\n([\s\S]*?)endstream/g;
  let match;
  while ((match = re.exec(raw))) {
    const body = match[1];
    const bytes = Uint8Array.from(body, (ch) => ch.charCodeAt(0) & 0xff);
    try {
      extra.push(latin1(inflateSync(bytes)));
    } catch (e) { /* not a compressed stream */ }
  }
  return extra;
}

export function extractText(bytes, fileType) {
  if (fileType === 'text/plain') return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  const raw = latin1(bytes);
  const pieces = stringsFrom(raw);
  inflateStreams(raw).forEach((stream) => pieces.push(...stringsFrom(stream)));
  const text = pieces.join('\n').replace(/\s+\n/g, '\n').trim();
  if (text.length >= 12) return text;
  return '';
}

export function chunkText(text) {
  const pages = String(text || '').split('\f');
  const chunks = [];
  pages.forEach((page, pageIndex) => {
    const locator = pages.length > 1 ? 'p.' + (pageIndex + 1) : 'section 1';
    for (let start = 0; start < page.length; start += 3500) {
      const body = page.slice(start, start + 4000).trim();
      if (body.length < 12) continue;
      chunks.push({
        locator: start === 0 ? locator : locator + ' part ' + (Math.floor(start / 3500) + 1),
        body: body.slice(0, 11000)
      });
      if (chunks.length >= 80) return;
    }
  });
  return chunks;
}
