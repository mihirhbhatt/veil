/* Veil extension — DOCX text extraction, on-device.
 *
 * A .docx is a ZIP of XML parts. This parses the ZIP central directory,
 * inflates matching parts with the platform DecompressionStream (no bundled
 * library, no network), and extracts text from the body AND the places PII
 * hides: comments, headers/footers, footnotes/endnotes and document
 * properties (word/*.xml and docProps/*.xml). Tracked-change text lives in
 * <w:t> nodes, so insertions are included automatically.
 *
 * Pure-ish module: no DOM, no chrome.* — safe to unit-test in Node.
 */
(function (root) {
  'use strict';

  function xmlToText(xml) {
    return String(xml || '')
      .replace(/<w:tab\b[^>]*\/?>/g, ' ')
      .replace(/<w:br\b[^>]*\/?>/g, ' ')
      .replace(/<\/w:p>/g, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&#(\d+);/g, function (_m, n) {
        const code = Number(n);
        return code >= 32 && code < 0x110000 ? String.fromCodePoint(code) : ' ';
      })
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, '&')
      .replace(/\s+/g, ' ')
      .trim();
  }

  async function decompress(bytes, method) {
    if (method === 0) return bytes;
    if (method !== 8) throw new Error('unsupported zip compression method ' + method);
    let lastError = null;
    for (const format of ['deflate-raw', 'deflate']) {
      try {
        const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format));
        const buffer = await new Response(stream).arrayBuffer();
        return new Uint8Array(buffer);
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError || new Error('zip decompression failed');
  }

  function zipEntries(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let eocd = -1;
    for (let i = bytes.length - 22; i >= 0; i -= 1) {
      if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('not a zip file (no end-of-central-directory)');
    const total = view.getUint16(eocd + 10, true);
    let cursor = view.getUint32(eocd + 16, true);
    const entries = [];
    const decoder = new TextDecoder();
    for (let n = 0; n < total; n += 1) {
      if (cursor + 46 > bytes.length || view.getUint32(cursor, true) !== 0x02014b50) break;
      const method = view.getUint16(cursor + 10, true);
      const compressedSize = view.getUint32(cursor + 20, true);
      const nameLength = view.getUint16(cursor + 28, true);
      const extraLength = view.getUint16(cursor + 30, true);
      const commentLength = view.getUint16(cursor + 32, true);
      const localOffset = view.getUint32(cursor + 42, true);
      const name = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength));
      const localNameLength = view.getUint16(localOffset + 26, true);
      const localExtraLength = view.getUint16(localOffset + 28, true);
      const dataStart = localOffset + 30 + localNameLength + localExtraLength;
      entries.push({ name, method, dataStart, compressedSize });
      cursor += 46 + nameLength + extraLength + commentLength;
    }
    return entries;
  }

  async function extractDocxText(input) {
    const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
    let entries;
    try {
      entries = zipEntries(bytes);
    } catch {
      return '';
    }
    let xml = '';
    for (const entry of entries) {
      if (!/^(word\/.*\.xml|docProps\/.*\.xml)$/i.test(entry.name)) continue;
      try {
        const data = await decompress(bytes.subarray(entry.dataStart, entry.dataStart + entry.compressedSize), entry.method);
        xml += ' ' + new TextDecoder('utf-8').decode(data);
      } catch {
        /* skip unreadable part */
      }
    }
    return xmlToText(xml);
  }

  const api = { extractDocxText, xmlToText, zipEntries };
  root.VeilDocx = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
