// Put the descriptions edited on one copy of a model onto another copy: the TMDL view script Power BI Desktop
// itself produced. Used when the model in the editor came from a pbi-tools extract, which leaves out
// lineageTag (and possibly newer TOM properties): applying a script built from those files would change the
// model, while this keeps Desktop's script byte for byte except the description lines.
//
// Keys are the same on both copies (type|table|name, expression||name, step|<query key>|<step>), so an edit
// lands on the object with the same name. Edits whose object is not in the pasted script are reported, never guessed.

import { parseTmdl } from './parser.js';
import { collectQueries } from './mquery.js';
import { applyDescriptions } from './writer.js';
import { validateRoundTrip } from './validator.js';
import { removeObjects, checkRemoval, restoreScript } from './remover.js';

/**
 * @param {string} scriptText  script pasted from TMDL view (one table, several, or the whole model)
 * @param {Map<string,string>} edits  key → new description (the editor's changed entries)
 * @param {Set<string>} [removals]  measures / calculated columns to delete (needs the whole Semantic model script)
 * @returns {{output:string, applied:string[], missing:string[], validation:any, parsed:any, removal:any, needsWholeModel:boolean}}
 */
export function mergeIntoScript(scriptText, edits, removals = new Set()) {
  const parsed = parseTmdl(scriptText);
  // Removing objects changes perspectives and translations too: only a whole-model script carries them.
  const needsWholeModel = removals.size > 0 && !parsed.hasModel;
  const base = removals.size && !needsWholeModel ? removeObjects(scriptText, removals) : null;
  const baseText = base ? base.text : scriptText;
  const p2 = base ? parseTmdl(baseText) : parsed;
  const available = new Set();
  for (const o of p2.objects) if (o.editable) available.add(o.key);
  for (const q of collectQueries(p2)) if (q.editable) for (const st of q.steps) if (st.commentable) available.add(st.key);
  const use = new Map();
  const missing = [];
  for (const [k, v] of edits) {
    if (removals.has(k)) continue; // removed anyway
    if (available.has(k)) use.set(k, v);
    else missing.push(k);
  }
  const output = applyDescriptions(p2, use);
  const vd = validateRoundTrip(baseText, output);
  let validation = vd;
  let removal = null;
  if (base) {
    const found = new Set([...removals].filter((k) => !base.missing.includes(k)));
    const vr = checkRemoval(scriptText, baseText, found);
    validation = { ok: vd.ok && vr.ok, errors: [...vr.errors.map((message) => ({ line: 0, message })), ...vd.errors] };
    removal = { removed: base.removed, missing: base.missing, count: found.size, restore: restoreScript(base.removed, parsed) };
  }
  return { output, applied: [...use.keys()], missing, validation, parsed, removal, needsWholeModel };
}

/**
 * Readable label for an entry key, for "not found" lists: Sales › Amount, query Sales › step Filtered.
 * @param {string} key
 */
export function keyLabel(key) {
  const parts = key.split('|');
  const [type, a, b] = parts;
  if (type === 'step') {
    // step|partition|<table>|<partition>|<step> · step|expression||<name>|<step> (the step name may hold '|')
    return `step ${parts.slice(4).join('|')} (query ${a === 'partition' ? b : parts[3]})`;
  }
  if (type === 'table') return `tabel ${a}`;
  if (type === 'expression') return `query ${b}`;
  return `${type === 'column' ? 'kolom' : 'measure'} ${a} › ${b}`;
}

/** Tables (and whether shared expressions) a script must contain for these edits. */
export function tablesNeeded(edits) {
  const tables = new Set();
  let expressions = false;
  for (const k of edits.keys()) {
    const [type, a, b] = k.split('|');
    if (type === 'step') {
      if (a === 'partition') tables.add(b);
      else expressions = true;
    } else if (type === 'expression') expressions = true;
    else tables.add(a);
  }
  return { tables: [...tables], expressions };
}
