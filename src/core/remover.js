// Remove whole measure / calculated column blocks (and the lines that name them in perspectives and translations)
// from a TMDL text, and build a script that puts them back.
//
// Only lines are deleted, never rewritten: the result is the input minus whole line ranges, which
// checkRemoval() verifies independently. Descriptions are applied afterwards by the writer as usual.

import { splitText, joinText, leadingWhitespace, measureIndent, indentDepth } from './text.js';
import { parseTmdl } from './parser.js';
import { parseObjectName, quoteName } from './names.js';

const FENCE_OPEN_RE = /=\s*(`{3,})$/;
const OBJ_RE = /^(ref\s+)?([A-Za-z]+)(?:\s+(.*))?$/;
const lc = (s) => String(s).toLowerCase();

/** Name at the start of `rest`: 'quoted ''name''' or a bare token up to whitespace / = / : */
function readName(rest) {
  rest = rest.trim();
  if (rest[0] === "'") {
    let i = 1;
    for (; i < rest.length; i++) {
      if (rest[i] === "'") {
        if (rest[i + 1] === "'") i++;
        else break;
      }
    }
    return parseObjectName(rest.slice(0, i + 1));
  }
  const m = /^[^\s=:]+/.exec(rest);
  return m ? m[0] : '';
}

/**
 * Per line: blank, inside a ``` fence, or a content line with its depth and (when it looks like one) object keyword + name.
 * @param {string[]} lines
 */
export function outline(lines) {
  const unit = measureIndent(lines);
  const out = new Array(lines.length);
  let fence = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (fence) {
      out[i] = { fence: true };
      if (line.trim() === fence) fence = null;
      continue;
    }
    if (line.trim() === '') { out[i] = { blank: true }; continue; }
    const ws = leadingWhitespace(line);
    const text = line.slice(ws.length);
    const o = { depth: indentDepth(ws, unit), text, kw: '', name: '' };
    if (!text.startsWith('//')) {
      const m = OBJ_RE.exec(text);
      if (m && m[3] !== undefined && !/^\s*:/.test(m[3])) { o.kw = m[2]; o.name = readName(m[3]); o.ref = !!m[1]; }
      else if (m && m[3] === undefined && !m[1]) o.kw = m[2]; // bare section keyword: translations, calculationGroup, …
      const f = FENCE_OPEN_RE.exec(text.trimEnd());
      if (f) fence = f[1];
    }
    out[i] = o;
  }
  return out;
}

/** Last line of the block that starts at `decl` (children, deeper expression lines, fences, trailing blank lines). */
function blockEnd(ol, decl) {
  const d = ol[decl].depth;
  let j = decl + 1;
  while (j < ol.length) {
    const o = ol[j];
    if (o.fence || o.blank || o.depth > d) j++;
    else break;
  }
  return j - 1;
}

/**
 * Line ranges to delete for the given object keys (measure|table|name, column|table|name).
 * @param {string[]} lines
 * @param {import('./parser.js').ParseResult} parsed  parse of the same lines
 * @param {Set<string>} keys
 * @returns {{ranges:{start:number,end:number,key:string,kind:'object'|'perspective'|'translation'}[], found:Set<string>}}
 */
export function removalRanges(lines, parsed, keys) {
  const ol = outline(lines);
  const ranges = [];
  const found = new Set();
  const targets = new Map(); // "table|name" (lower) → key, for perspectives / translations
  for (const o of parsed.objects) {
    if (!keys.has(o.key) || !o.editable || (o.type !== 'measure' && o.type !== 'column')) continue;
    found.add(o.key);
    targets.set(lc(o.table) + '|' + lc(o.name), o.key);
    let start = o.descStart;
    const end = blockEnd(ol, o.declLine);
    if (end === lines.length - 1) while (start > 0 && ol[start - 1].blank) start--; // last block: no blank line left dangling
    ranges.push({ start, end, key: o.key, kind: 'object' });
  }
  // perspectiveTable T › perspectiveMeasure/perspectiveColumn N  ·  translations › … › table T › measure/column N
  const stack = [];
  for (let i = 0; i < lines.length; i++) {
    const o = ol[i];
    if (o.blank || o.fence || !o.kw) continue;
    while (stack.length && stack[stack.length - 1].depth >= o.depth) stack.pop();
    const parent = stack[stack.length - 1];
    let hit = null;
    if (/^perspective(Measure|Column)$/.test(o.kw) && parent && parent.kw === 'perspectiveTable') {
      hit = { key: targets.get(lc(parent.name) + '|' + lc(o.name)), kind: 'perspective' };
    } else if ((o.kw === 'measure' || o.kw === 'column') && parent && parent.kw === 'table' && stack.some((s) => s.kw === 'translations')) {
      hit = { key: targets.get(lc(parent.name) + '|' + lc(o.name)), kind: 'translation' };
    }
    if (hit && hit.key) {
      const end = blockEnd(ol, i);
      ranges.push({ start: i, end, key: hit.key, kind: hit.kind });
      i = end;
      continue;
    }
    stack.push({ depth: o.depth, kw: o.kw, name: o.name });
  }
  ranges.sort((a, b) => a.start - b.start);
  return { ranges, found };
}

/**
 * Remove the objects (and their perspective / translation lines). Description edits are applied separately.
 * @param {string} text
 * @param {Set<string>} keys
 * @returns {{text:string, removed:{key:string, kind:string, lines:string[], start:number}[], missing:string[]}}
 */
export function removeObjects(text, keys) {
  const meta = splitText(text);
  const parsed = parseTmdl(text);
  const { ranges, found } = removalRanges(meta.lines, parsed, keys);
  const drop = new Uint8Array(meta.lines.length);
  const removed = [];
  for (const r of ranges) {
    removed.push({ key: r.key, kind: r.kind, start: r.start, lines: meta.lines.slice(r.start, r.end + 1) });
    for (let i = r.start; i <= r.end; i++) drop[i] = 1;
  }
  const kept = meta.lines.filter((_, i) => !drop[i]);
  return { text: joinText(kept, meta), removed, missing: [...keys].filter((k) => !found.has(k)) };
}

/**
 * Independent check of a removal: `reduced` must be `original` with whole lines deleted (order kept), the removed
 * objects gone, and every other object still there in the same order.
 * @returns {{ok:boolean, errors:string[]}}
 */
export function checkRemoval(original, reduced, keys) {
  const errors = [];
  const a = splitText(original);
  const b = splitText(reduced);
  if (a.eol !== b.eol || a.hasBom !== b.hasBom || a.trailingNewline !== b.trailingNewline) errors.push('Line ending, BOM, atau newline akhir berubah.');
  let j = 0;
  for (let i = 0; i < a.lines.length && j < b.lines.length; i++) if (a.lines[i] === b.lines[j]) j++;
  if (j !== b.lines.length) errors.push('Ada baris yang berubah atau berpindah (bukan hanya dihapus).');
  const pa = parseTmdl(original).objects.map((o) => o.key);
  const pb = parseTmdl(reduced).objects.map((o) => o.key);
  const expected = pa.filter((k) => !keys.has(k));
  if (expected.join('\n') !== pb.join('\n')) errors.push('Daftar objek setelah penghapusan tidak sesuai (objek lain ikut hilang atau berubah).');
  for (const k of keys) if (pb.includes(k)) errors.push(`Objek ${k} masih ada.`);
  return { ok: errors.length === 0, errors };
}

/**
 * TMDL view script that puts the removed measures / columns back (`createOrReplace` › `ref table` › blocks).
 * Perspective and translation lines are not restored (listed in the result's `skipped`).
 * @param {{key:string, kind:string, lines:string[]}[]} removed
 * @param {import('./parser.js').ParseResult} parsedOriginal
 */
export function restoreScript(removed, parsedOriginal) {
  const byKey = new Map(parsedOriginal.objects.map((o) => [o.key, o]));
  const tables = new Map(); // table name → blocks
  let skipped = 0;
  for (const r of removed) {
    if (r.kind !== 'object') { skipped++; continue; }
    const o = byKey.get(r.key);
    if (!o) continue;
    const lines = r.lines.slice();
    while (lines.length && lines[lines.length - 1].trim() === '') lines.pop();
    while (lines.length && lines[0].trim() === '') lines.shift();
    const block = lines.map((l) => (l.trim() === '' ? '' : '\t\t' + (l.startsWith(o.indent) ? l.slice(o.indent.length) : l.trimStart())));
    if (!tables.has(o.table)) tables.set(o.table, []);
    tables.get(o.table).push(block.join('\n'));
  }
  const parts = [...tables].map(([t, blocks]) => `\tref table ${quoteName(t)}\n\n` + blocks.join('\n\n'));
  return { text: parts.length ? 'createOrReplace\n\n' + parts.join('\n\n') + '\n' : '', skipped };
}
