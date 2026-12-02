import { test } from 'node:test';
import assert from 'node:assert/strict';
import { removeObjects, checkRemoval, restoreScript, removalRanges, outline } from '../src/core/remover.js';
import { parseTmdl } from '../src/core/parser.js';
import { applyDescriptions } from '../src/core/writer.js';
import { validateRoundTrip } from '../src/core/validator.js';
import { splitText } from '../src/core/text.js';

const T = (rows) => rows.join('\n') + '\n';
const MODEL = T([
  'createOrReplace',
  '',
  '\tmodel Model',
  '\t\tculture: en-US',
  '',
  '\t/// Penjualan',
  '\ttable Sales',
  '\t\tlineageTag: t-1',
  '',
  '\t\t/// Dipakai',
  '\t\tmeasure Total = SUM(Sales[Amount])',
  '\t\t\tformatString: #,0',
  '\t\t\tlineageTag: m-1',
  '',
  '\t\t/// Tidak dipakai',
  '\t\tmeasure Unused = ```',
  '\t\t\t\tVAR x = 1',
  '',
  '\t\t\t\tRETURN x',
  '\t\t\t\t```',
  '\t\t\tlineageTag: m-2',
  '',
  "\t\tmeasure 'Old KPI' =",
  '\t\t\t\tCALCULATE(',
  '\t\t\t\t    [Total],',
  '\t\t\t\t    ALL(Sales)',
  '\t\t\t\t)',
  '\t\t\tlineageTag: m-3',
  '\t\t\tannotation PBI_FormatHint = {"isGeneralNumber":true}',
  '',
  '\t\tcolumn Amount',
  '\t\t\tdataType: double',
  '\t\t\tlineageTag: c-1',
  '\t\t\tsourceColumn: Amount',
  '',
  '\t\tcolumn Doubled = Sales[Amount] * 2',
  '\t\t\tdataType: double',
  '\t\t\tlineageTag: c-2',
  '',
  '\t\tpartition Sales = m',
  '\t\t\tmode: import',
  '\t\t\tsource = #table({}, {})',
  '',
  '\ttable Other',
  '\t\tmeasure Last = 1',
  '\t\t\tlineageTag: m-9',
  '',
  '\tperspective Main',
  '\t\tperspectiveTable Sales',
  '\t\t\tperspectiveMeasure Total',
  "\t\t\tperspectiveMeasure 'Old KPI'",
  '\t\t\tperspectiveColumn Doubled',
  '',
  '\tcultureInfo id-ID',
  '\t\ttranslations',
  '\t\t\tmodel Model',
  '\t\t\t\ttable Sales',
  '\t\t\t\t\ttranslatedCaption: Penjualan',
  "\t\t\t\t\tmeasure 'Old KPI'",
  '\t\t\t\t\t\ttranslatedCaption: KPI lama',
  '\t\t\t\t\tcolumn Doubled',
  '\t\t\t\t\t\ttranslatedCaption: Dua kali',
  '\t\t\t\t\tmeasure Total',
  '\t\t\t\t\t\ttranslatedCaption: Total',
]);
const KEYS = new Set(['measure|sales|unused', 'measure|sales|old kpi', 'column|sales|doubled']);

test('whole blocks go, with their perspective and translation lines; everything else stays', () => {
  const r = removeObjects(MODEL, KEYS);
  assert.deepEqual(r.missing, []);
  const out = r.text;
  for (const gone of ['measure Unused', 'VAR x = 1', "measure 'Old KPI'", 'CALCULATE(', 'm-2', 'm-3', 'PBI_FormatHint', 'column Doubled', 'c-2',
    "perspectiveMeasure 'Old KPI'", 'perspectiveColumn Doubled', 'KPI lama', 'Dua kali', '/// Tidak dipakai']) {
    assert.ok(!out.includes(gone), 'still there: ' + gone);
  }
  for (const kept of ['/// Dipakai', 'measure Total = SUM', 'm-1', 'column Amount', 'c-1', 'partition Sales', 'measure Last', 'perspectiveMeasure Total',
    'translatedCaption: Penjualan', 'translatedCaption: Total']) {
    assert.ok(out.includes(kept), 'missing: ' + kept);
  }
  // blank-line rhythm kept: one blank line between the remaining siblings
  assert.match(out, /\t\t\tlineageTag: m-1\n\n\t\tcolumn Amount\n/);
  assert.match(out, /\t\t\tlineageTag: c-1\n\t\t\tsourceColumn: Amount\n\n\t\tpartition Sales = m\n/);
  const chk = checkRemoval(MODEL, out, KEYS);
  assert.equal(chk.ok, true, chk.errors.join(' '));
  assert.deepEqual(parseTmdl(out).warnings, []);
});

test('descriptions are written on the reduced text and validated against it', () => {
  const r = removeObjects(MODEL, KEYS);
  const out = applyDescriptions(parseTmdl(r.text), new Map([['measure|sales|total', 'Total penjualan'], ['column|sales|amount', 'Nilai']]));
  assert.equal(validateRoundTrip(r.text, out).ok, true);
  assert.match(out, /\t\t\/\/\/ Total penjualan\n\t\tmeasure Total/);
});

test('CRLF, BOM and the last block of the file', () => {
  const crlf = '﻿' + MODEL.replace(/\n/g, '\r\n');
  const r = removeObjects(crlf, new Set(['measure|other|last']));
  assert.ok(r.text.startsWith('﻿') && r.text.includes('\r\n') && !/[^\r]\n/.test(r.text));
  assert.equal(checkRemoval(crlf, r.text, new Set(['measure|other|last'])).ok, true);
  const tail = removeObjects(T(['table A', '\tmeasure X = 1', '', '\tmeasure Y = 2', '', '']), new Set(['measure|a|y']));
  assert.equal(tail.text, 'table A\n\tmeasure X = 1\n', 'no blank line left before the end of the file');
});

test('missing keys are reported; data columns and tables are never removed by this', () => {
  const r = removeObjects(MODEL, new Set(['measure|sales|nope', 'table|sales|sales']));
  assert.deepEqual(r.missing.sort(), ['measure|sales|nope', 'table|sales|sales']);
  assert.equal(r.text, MODEL);
});

test('checkRemoval catches a rewritten line or a lost object', () => {
  const r = removeObjects(MODEL, KEYS);
  assert.equal(checkRemoval(MODEL, r.text.replace('formatString: #,0', 'formatString: 0'), KEYS).ok, false);
  assert.equal(checkRemoval(MODEL, r.text.replace(/\t\tcolumn Amount[\s\S]*?sourceColumn: Amount\n\n/, ''), KEYS).ok, false);
});

test('restore script puts the blocks back under ref table, descriptions included', () => {
  const r = removeObjects(MODEL, KEYS);
  const { text, skipped } = restoreScript(r.removed, parseTmdl(MODEL));
  assert.equal(skipped, 4); // 2 perspective + 2 translation entries
  assert.ok(text.startsWith('createOrReplace\n\n\tref table Sales\n\n\t\t/// Tidak dipakai\n\t\tmeasure Unused = ```\n\t\t\t\tVAR x = 1\n\n\t\t\t\tRETURN x\n\t\t\t\t```\n'));
  // applying it to the reduced model gives back the same objects
  const back = parseTmdl(text);
  assert.deepEqual(back.objects.filter((o) => o.type !== 'table').map((o) => o.key).sort(), [...KEYS].sort());
  assert.ok(back.objects.find((o) => o.key === 'measure|sales|unused').originalDesc === 'Tidak dipakai');
  assert.deepEqual(back.warnings, []);
});

test('outline ignores lines inside fences', () => {
  const ol = outline(splitText(MODEL).lines);
  const i = splitText(MODEL).lines.indexOf('\t\t\t\tVAR x = 1');
  assert.equal(ol[i].fence, true);
  const { ranges } = removalRanges(splitText(MODEL).lines, parseTmdl(MODEL), new Set(['measure|sales|unused']));
  assert.equal(ranges.length, 1);
});

test('buildOutput: removals + descriptions, one validation', async () => {
  const { buildOutput } = await import('../src/core/apply.js');
  const r = buildOutput(MODEL, new Map([['measure|sales|total', 'Total penjualan'], ['measure|sales|unused', 'diabaikan']]), KEYS);
  assert.equal(r.validation.ok, true, JSON.stringify(r.validation.errors));
  assert.equal(r.removal.count, 3);
  assert.ok(!r.output.includes('measure Unused') && r.output.includes('/// Total penjualan'));
  assert.ok(r.removal.restore.text.includes('ref table Sales'));
  const none = buildOutput(MODEL, new Map(), new Set());
  assert.equal(none.removal, null);
  assert.equal(none.output, MODEL);
});

test('mergeIntoScript: removals onto the pasted Desktop script need the whole model', async () => {
  const { mergeIntoScript } = await import('../src/core/merge.js');
  const whole = mergeIntoScript(MODEL, new Map([['column|sales|amount', 'Nilai']]), KEYS);
  assert.equal(whole.needsWholeModel, false);
  assert.equal(whole.validation.ok, true, JSON.stringify(whole.validation.errors));
  assert.equal(whole.removal.count, 3);
  assert.ok(!whole.output.includes("measure 'Old KPI'") && !whole.output.includes('KPI lama') && whole.output.includes('/// Nilai'));
  const oneTable = T(['createOrReplace', '', '\ttable Sales', '\t\tmeasure Unused = 1', '\t\tmeasure Total = 2', '']);
  const part = mergeIntoScript(oneTable, new Map(), new Set(['measure|sales|unused']));
  assert.equal(part.needsWholeModel, true);
  assert.equal(part.output, oneTable, 'nothing removed from a partial script');
});
