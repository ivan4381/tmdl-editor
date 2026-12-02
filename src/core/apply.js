// Output of a document: removals (whole measure / calculated column blocks) first, then description edits.
// Validation is split the same way: the removal is checked against the input (only whole lines deleted, the right
// objects gone), the descriptions against the reduced text (only description lines differ).

import { parseTmdl } from './parser.js';
import { applyDescriptions } from './writer.js';
import { validateRoundTrip } from './validator.js';
import { removeObjects, checkRemoval, restoreScript } from './remover.js';

/**
 * @param {string} text
 * @param {Map<string,string>} edits
 * @param {Set<string>} [removals]  measure|table|name / column|table|name keys
 * @param {{parsed?:any, parseOpt?:any}} [opt]  parsed: parse of `text` (reused when nothing is removed)
 * @returns {{output:string, validation:{ok:boolean, errors:any[]}, unchanged:boolean, removal:null|{removed:any[], missing:string[], restore:{text:string, skipped:number}, count:number}}}
 */
export function buildOutput(text, edits, removals = new Set(), opt = {}) {
  if (!removals.size) {
    const parsed = opt.parsed || parseTmdl(text, opt.parseOpt);
    const output = applyDescriptions(parsed, edits);
    return { output, validation: validateRoundTrip(text, output), unchanged: output === text, removal: null };
  }
  const r = removeObjects(text, removals);
  const output = applyDescriptions(parseTmdl(r.text, opt.parseOpt), edits);
  const vd = validateRoundTrip(r.text, output);
  const found = new Set([...removals].filter((k) => !r.missing.includes(k)));
  const vr = checkRemoval(text, r.text, found);
  const errors = [
    ...vr.errors.map((message) => ({ line: 0, message })),
    ...r.missing.map((k) => ({ line: 0, message: `Objek yang akan dihapus tidak ditemukan: ${k}` })),
    ...vd.errors,
  ];
  return {
    output,
    validation: { ok: errors.length === 0, errors },
    unchanged: output === text,
    removal: { removed: r.removed, missing: r.missing, restore: restoreScript(r.removed, parseTmdl(text)), count: found.size },
  };
}
