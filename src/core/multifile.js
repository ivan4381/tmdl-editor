// Many .tmdl files (PBIP / pbi-tools folder) edited as one document.
//
// The files are joined with a marker line before each file. A marker sits at
// column 0 and is a `//` comment, so the parser closes any open table there
// and never takes it for a description (`///`). The writer only touches
// `///` lines and step `//` lines (always indented), so markers pass through
// unchanged and the output can be split back into the original files.

const MARK_RE = /^\/\/@@tmdl-editor:file (\d+)@@$/;
const mark = (i) => `//@@tmdl-editor:file ${i}@@`;

/**
 * @typedef {Object} MultiFile
 * @property {{path:string, trailingNewline:boolean}[]} files
 */

/**
 * @param {{path:string, text:string}[]} files  LF text (CRLF is normalised to LF)
 * @returns {{text:string, multi:MultiFile}}
 */
export function combineFiles(files) {
  const parts = [];
  const meta = [];
  files.forEach((f, i) => {
    let t = String(f.text).replace(/^﻿/, '').replace(/\r\n?/g, '\n');
    const trailingNewline = t.endsWith('\n');
    if (trailingNewline) t = t.slice(0, -1);
    meta.push({ path: f.path, trailingNewline });
    parts.push(mark(i), t);
  });
  return { text: parts.join('\n') + '\n', multi: { files: meta } };
}

/** True for a marker line (used to hide markers in the diff). */
export function isFileMarker(line) {
  return MARK_RE.test(line);
}

/** Index of the file a marker line opens, or -1. */
export function markerIndex(line) {
  const m = MARK_RE.exec(line);
  return m ? Number(m[1]) : -1;
}

/**
 * Split a combined (possibly edited) text back into files.
 * @param {string} text
 * @param {MultiFile} multi
 * @returns {{path:string, text:string}[]}
 */
export function splitFiles(text, multi) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  /** @type {string[][]} */
  const bodies = multi.files.map(() => []);
  let cur = -1;
  let expect = 0;
  for (const line of lines) {
    const i = markerIndex(line);
    if (i >= 0) {
      if (i !== expect) throw new Error(`Penanda file ke-${expect + 1} hilang atau tertukar.`);
      cur = i;
      expect++;
      continue;
    }
    if (cur < 0) throw new Error('Teks sebelum penanda file pertama.');
    bodies[cur].push(line);
  }
  if (expect !== multi.files.length) throw new Error(`Hanya ${expect} dari ${multi.files.length} penanda file yang ditemukan.`);
  return multi.files.map((f, i) => ({ path: f.path, text: bodies[i].join('\n') + (f.trailingNewline ? '\n' : '') }));
}

/**
 * Files whose text differs between two combined texts.
 * @returns {{path:string, text:string}[]}  changed files with their new text
 */
export function changedFiles(originalText, outputText, multi) {
  const a = splitFiles(originalText, multi);
  const b = splitFiles(outputText, multi);
  return b.filter((f, i) => f.text !== a[i].text);
}

/**
 * Per line of a combined text: the file it belongs to and its 1-based line in that file
 * (0 for marker lines). Used to show file-relative line numbers in the diff.
 * @param {string[]} lines
 * @returns {{file:number, line:number}[]}
 */
export function lineMap(lines) {
  const out = [];
  let file = -1;
  let n = 0;
  for (const l of lines) {
    const i = markerIndex(l);
    if (i >= 0) {
      file = i;
      n = 0;
      out.push({ file, line: 0 });
    } else {
      out.push({ file, line: ++n });
    }
  }
  return out;
}
