import { test } from 'node:test';
import assert from 'node:assert/strict';
import { combineFiles, splitFiles, changedFiles, isFileMarker, lineMap } from '../src/core/multifile.js';
import { parseTmdl } from '../src/core/parser.js';
import { buildItems } from '../src/core/items.js';
import { collectQueries } from '../src/core/mquery.js';
import { applyDescriptions } from '../src/core/writer.js';
import { validateRoundTrip } from '../src/core/validator.js';

const FILES = [
  { path: 'M.SemanticModel/definition/database.tmdl', text: 'database\n\tcompatibilityLevel: 1600\n' },
  { path: 'M.SemanticModel/definition/model.tmdl', text: 'model Model\n\tculture: id-ID\n\nref table Sales\nref table Dim\n\nref cultureInfo id-ID\n' },
  { path: 'M.SemanticModel/definition/expressions.tmdl', text: '/// Server\nexpression Srv = "x" meta [IsParameterQuery=true]\n' },
  { path: 'M.SemanticModel/definition/tables/Sales.tmdl', text: 'table Sales\n\tdataCategory: Time\n\n\tcolumn Amount\n\t\tdataType: decimal\n\n\tpartition Sales = m\n\t\tmode: import\n\t\tsource =\n\t\t\t\tlet\n\t\t\t\t    Source = Srv,\n\t\t\t\t    Typed = Source\n\t\t\t\tin\n\t\t\t\t    Typed\n' },
  { path: 'M.SemanticModel/definition/tables/Dim.tmdl', text: '/// Dimensi\ntable Dim\n\tmeasure X = 1' }, // no trailing newline
];

test('combine + split round-trips every file exactly', () => {
  const { text, multi } = combineFiles(FILES);
  assert.deepEqual(splitFiles(text, multi), FILES);
  assert.equal(text.split('\n').filter(isFileMarker).length, FILES.length);
});

test('combined text parses like one model; ref tables are not duplicates', () => {
  const { text } = combineFiles(FILES);
  const parsed = parseTmdl(text, { refTablesOk: true });
  assert.deepEqual(parsed.warnings, []);
  const { tables, byKey } = buildItems(parsed, { refTablesOk: true });
  assert.deepEqual(tables.map((t) => t.name), ['Sales', 'Dim']);
  const sales = byKey.get('table|sales|sales');
  assert.equal(sales.occurrences, 1);
  assert.equal(sales.editable, true);
  assert.equal(sales.dataCategory, 'Time');
  assert.equal(byKey.get('table|dim|dim').originalDesc, 'Dimensi');
  assert.equal(byKey.get('measure|dim|x').editable, true);
  const qs = collectQueries(parsed);
  assert.deepEqual(qs.map((q) => `${q.name}:${q.steps.length}`), ['Srv:0', 'Sales:2']);
  // without the option the usual duplicate warning stays (script behaviour unchanged)
  assert.equal(parseTmdl(text).warnings.length, 2);
});

test('edits land in the right files; only changed files are reported', () => {
  const { text, multi } = combineFiles(FILES);
  const parsed = parseTmdl(text, { refTablesOk: true });
  const steps = collectQueries(parsed).find((q) => q.name === 'Sales').steps;
  const edits = new Map([
    ['table|sales|sales', 'Penjualan'],
    ['measure|dim|x', 'Selalu satu'],
    [steps[1].key, 'Ubah tipe'],
  ]);
  const out = applyDescriptions(parsed, edits);
  assert.equal(validateRoundTrip(text, out).ok, true);
  const changed = changedFiles(text, out, multi);
  assert.deepEqual(changed.map((f) => f.path.split('/').pop()), ['Sales.tmdl', 'Dim.tmdl']);
  assert.match(changed[0].text, /^\/\/\/ Penjualan\ntable Sales\n/);
  assert.match(changed[0].text, /\t\t\t\t    \/\/ Ubah tipe\n\t\t\t\t    Typed = Source/);
  assert.equal(changed[1].text, '/// Dimensi\ntable Dim\n\t/// Selalu satu\n\tmeasure X = 1');
  // model.tmdl keeps its ref lines untouched
  assert.equal(splitFiles(out, multi)[1].text, FILES[1].text);
});

test('CRLF and BOM input are normalised to LF', () => {
  const { text, multi } = combineFiles([{ path: 'a.tmdl', text: '﻿table A\r\n\tcolumn B\r\n' }]);
  assert.equal(splitFiles(text, multi)[0].text, 'table A\n\tcolumn B\n');
});

test('split refuses text whose markers were damaged', () => {
  const { text, multi } = combineFiles(FILES);
  assert.throws(() => splitFiles(text.replace('//@@tmdl-editor:file 2@@\n', ''), multi), /penanda/i);
});

test('lineMap gives file-relative line numbers', () => {
  const { text } = combineFiles([{ path: 'a', text: 'x\ny\n' }, { path: 'b', text: 'z' }]);
  assert.deepEqual(lineMap(text.split('\n').slice(0, -1)), [
    { file: 0, line: 0 }, { file: 0, line: 1 }, { file: 0, line: 2 }, { file: 1, line: 0 }, { file: 1, line: 1 },
  ]);
});

test('TMDL view script: changed files nested under createOrReplace, fenced bodies shifted too', async () => {
  const { tmdlViewScript, isScriptable } = await import('../src/core/multifile.js');
  const table = '/// Penjualan\ntable Sales\n\n\tmeasure X = ```\n\t\t\tVAR a = 1\n\n\t\t\tRETURN a\n\t\t\t```\n\n\tcolumn Amount\n\t\tdataType: double\n';
  const expr = 'expression Srv = "x" meta [IsParameterQuery=true]\n';
  const script = tmdlViewScript([{ path: 'tables/Sales.tmdl', text: table }, { path: 'expressions.tmdl', text: expr }]);
  assert.equal(script,
    'createOrReplace\n\n\t/// Penjualan\n\ttable Sales\n\n\t\tmeasure X = ```\n\t\t\t\tVAR a = 1\n\n\t\t\t\tRETURN a\n\t\t\t\t```\n\n\t\tcolumn Amount\n\t\t\tdataType: double\n\n'
    + '\texpression Srv = "x" meta [IsParameterQuery=true]\n');
  // the script parses to the same objects and descriptions as the files
  const p = parseTmdl(script);
  assert.equal(p.hasCreateOrReplace, true);
  assert.deepEqual(p.objects.map((o) => [o.type, o.name, o.originalDesc]),
    [['table', 'Sales', 'Penjualan'], ['measure', 'X', ''], ['column', 'Amount', ''], ['expression', 'Srv', '']]);
  assert.deepEqual(p.warnings, []);
  assert.equal(isScriptable('tables/Sales.tmdl'), true);
  assert.equal(isScriptable('Model/model.tmdl'), false);
  assert.equal(isScriptable('M.SemanticModel/definition/cultures/id-ID.tmdl'), true); // changes only when objects are removed
});

test('TMDL view script from an edited folder model matches the edited files', () => {
  const { text, multi } = combineFiles(FILES);
  const parsed = parseTmdl(text, { refTablesOk: true });
  const out = applyDescriptions(parsed, new Map([['table|sales|sales', 'Penjualan'], ['expression||srv', 'Server DWH']]));
  const changed = changedFiles(text, out, multi);
  return import('../src/core/multifile.js').then(({ tmdlViewScript }) => {
    const script = tmdlViewScript(changed);
    const objs = parseTmdl(script).objects.map((o) => `${o.type}:${o.name}:${o.originalDesc}`);
    assert.ok(objs.includes('table:Sales:Penjualan'), objs.join(' | '));
    assert.ok(objs.includes('expression:Srv:Server DWH'), objs.join(' | '));
    assert.ok(!objs.some((o) => o.startsWith('table:Dim')), 'unchanged tables are left out');
  });
});
