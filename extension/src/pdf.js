/* Veil extension — basic PDF text extraction, on-device.
 *
 * A deliberately small extractor for simple, unencrypted PDFs: it inflates
 * FlateDecode content streams with the platform DecompressionStream and
 * pulls literal/hex strings shown with Tj/TJ. PDFs with custom font
 * encodings, scanned images, or encryption may yield little or no text —
 * callers must treat an empty result as "couldn't read", never "clean".
 * (Full-fidelity extraction needs a PDF engine such as pdf.js; this keeps
 * the extension dependency-free and auditable.)
 *
 * Pure-ish module: no DOM, no chrome.* — safe to unit-test in Node.
 */
(function (root) {
  'use strict';

  function latin1Decode(bytes) {
    return new TextDecoder('windows-1252').decode(bytes);
  }

  function contentStreamToText(content) {
    const text = String(content || '');
    let out = '';
    let pending = '';
    let i = 0;
    while (i < text.length) {
      const ch = text[i];
      if (ch === '(') {
        i += 1;
        let depth = 1;
        let value = '';
        while (i < text.length && depth > 0) {
          const c = text[i];
          i += 1;
          if (c === '\\') {
            if (i >= text.length) break;
            const esc = text[i];
            i += 1;
            if (esc === 'n') value += '\n';
            else if (esc === 'r') value += '\r';
            else if (esc === 't') value += '\t';
            else if (esc === '\n') { /* line continuation */ }
            else if (esc === '\r') { if (text[i] === '\n') i += 1; }
            else if (esc >= '0' && esc <= '7') {
              let octal = esc;
              while (octal.length < 3 && i < text.length && text[i] >= '0' && text[i] <= '7') {
                octal += text[i];
                i += 1;
              }
              value += String.fromCharCode(parseInt(octal, 8) % 256);
            } else {
              value += esc;
            }
          } else if (c === '(') {
            depth += 1;
            value += c;
          } else if (c === ')') {
            depth -= 1;
            if (depth > 0) value += c;
          } else {
            value += c;
          }
        }
        pending += value;
        continue;
      }
      if (ch === '<' && text[i + 1] !== '<') {
        const end = text.indexOf('>', i + 1);
        if (end === -1) break;
        const hex = text.slice(i + 1, end).replace(/\s+/g, '');
        if (/^[0-9A-Fa-f]*$/.test(hex) && hex.length >= 2) {
          const padded = hex.length % 2 ? hex + '0' : hex;
          for (let p = 0; p < padded.length; p += 2) {
            pending += String.fromCharCode(parseInt(padded.slice(p, p + 2), 16));
          }
        }
        i = end + 1;
        continue;
      }
      if (/[A-Za-z]/.test(ch)) {
        let j = i;
        while (j < text.length && /[A-Za-z]/.test(text[j])) j += 1;
        const word = text.slice(i, j);
        i = j;
        if (word === 'Tj' || word === 'TJ') {
          out += pending + ' ';
          pending = '';
        } else if (word === 'Td' || word === 'TD' || word === 'Tm' || word === 'TL') {
          out += ' ';
        }
        continue;
      }
      if (ch === "'" || ch === '"') {
        out += pending + ' ';
        pending = '';
      }
      i += 1;
    }
    return (out + pending).replace(/\s+/g, ' ').trim();
  }

  async function inflateFlate(bytes) {
    let lastError = null;
    for (const format of ['deflate', 'deflate-raw']) {
      try {
        const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format));
        const buffer = await new Response(stream).arrayBuffer();
        return new Uint8Array(buffer);
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError || new Error('PDF stream decompression failed');
  }

  function findByteSequence(bytes, sequence, from) {
    outer: for (let i = from; i <= bytes.length - sequence.length; i += 1) {
      for (let j = 0; j < sequence.length; j += 1) {
        if (bytes[i + j] !== sequence[j]) continue outer;
      }
      return i;
    }
    return -1;
  }

  async function extractPdfText(input) {
    const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
    const STREAM = [115, 116, 114, 101, 97, 109]; // "stream"
    const ENDSTREAM = [101, 110, 100, 115, 116, 114, 101, 97, 109]; // "endstream"
    let text = '';
    let cursor = 0;
    let processed = 0;
    while (cursor < bytes.length && processed < 200) {
      const streamAt = findByteSequence(bytes, STREAM, cursor);
      if (streamAt === -1) break;
      let dataStart = streamAt + STREAM.length;
      if (bytes[dataStart] === 13 && bytes[dataStart + 1] === 10) dataStart += 2;
      else if (bytes[dataStart] === 10 || bytes[dataStart] === 13) dataStart += 1;
      const endAt = findByteSequence(bytes, ENDSTREAM, dataStart);
      if (endAt === -1) break;
      let dataEnd = endAt;
      while (dataEnd > dataStart && (bytes[dataEnd - 1] === 10 || bytes[dataEnd - 1] === 13)) dataEnd -= 1;
      const dictionary = latin1Decode(bytes.subarray(Math.max(0, streamAt - 1024), streamAt));
      let data = bytes.subarray(dataStart, dataEnd);
      if (dictionary.includes('FlateDecode')) {
        try {
          data = await inflateFlate(data);
        } catch {
          cursor = endAt + ENDSTREAM.length;
          processed += 1;
          continue;
        }
      }
      const decoded = latin1Decode(data);
      if (decoded.includes('Tj') || decoded.includes('TJ')) {
        text += contentStreamToText(decoded) + ' ';
      }
      cursor = endAt + ENDSTREAM.length;
      processed += 1;
    }
    return text.replace(/\s+/g, ' ').trim();
  }

  const api = { extractPdfText, contentStreamToText };
  root.VeilPdf = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
