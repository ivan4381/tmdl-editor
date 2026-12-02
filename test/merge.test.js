import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeIntoScript, keyLabel, tablesNeeded } from '../src/core/merge.js';
import { collectQueries } from '../src/core/mquery.js';
import { parseTmdl } from '../src/core/parser.js';

// What TMDL view scripts (with lineageTag) vs what a pbi-tools extract gave the editor (without)
const DESKTOP_SCRIPT = [
  'createOrReplace', '',
  '\ttable Sales', '\t\tlineageTag: 67bffa99-900e-49bf-98c9-954bf636c47f', '',
  '\t\tmeasure Total = SUM(Sales[Amount])', '\t\t\tlineageTag: 11111111-2222-3333-4444-555555555555', '',
  '\t\tcolumn Amount', '\t\t\tdataType: double', '\t\t\tlineageTag: e1c0f2e1-5594-4ae3-9b28-ff624eed153f',
  '\t\t\tsummarizeBy: sum', '\t\t\tsourceColumn: Amount', '',
  '\t\tpartition Sales = m', '\t\t\tmode: import', '\t\t\tsource =', '\t\t\t\t\tlet', '\t\t\t\t\t    Source = 1,',
  '\t\t\t\t\t    Typed = Source', '\t\t\t\t\tin', '\t\t\t\t\t    Typed', '',
  '\t\tannotation PBI_ResultType = Table', '',
].join('\r\n');

test('edits land on the Desktop script, which stays byte-identical otherwise (lineageTag kept, CRLF kept)', () => {
  const steps = collectQueries(parseTmdl(DESKTOP_SCRIPT))[0].steps;
  const edits = new Map([
    ['table|sales|sales', 'Penjualan harian'],
    ['measure|sales|total', 'Total nilai penjualan'],
    ['column|sales|amount', 'Nilai transaksi'],
    [steps[1].key, 'Ubah tipe kolom'],
    ['table|product|product', 'Tidak ada di script ini'],
    ['expression||srv', 'Juga tidak ada'],
  ]);
  const r = mergeIntoScript(DESKTOP_SCRIPT, edits);
  assert.equal(r.validation.ok, true, JSON.stringify(r.validation.errors));
  assert.deepEqual(r.missing.sort(), ['expression||srv', 'table|product|product']);
  assert.equal(r.applied.length, 4);
  assert.match(r.output, /\t\/\/\/ Penjualan harian\r\n\ttable Sales\r\n\t\tlineageTag: 67bffa99/);
  assert.match(r.output, /\t\t\/\/\/ Total nilai penjualan\r\n\t\tmeasure Total/);
  assert.match(r.output, /\t\t\t\t\t    \/\/ Ubah tipe kolom\r\n\t\t\t\t\t    Typed = Source/);
  // everything but the new description lines is the pasted script, byte for byte
  const strip = (t) => t.split('\r\n').filter((l) => !/^\t*\/\/\/ |^\t* *\/\/ Ubah/.test(l)).join('\r\n');
  assert.equal(strip(r.output), DESKTOP_SCRIPT);
  assert.equal((r.output.match(/lineageTag/g) || []).length, 3);
});

test('labels and the tables a script must hold', () => {
  assert.equal(keyLabel('column|sales|amount'), 'kolom sales › amount');
  assert.equal(keyLabel('table|sales|sales'), 'tabel sales');
  assert.equal(keyLabel('expression||srv'), 'query srv');
  assert.equal(keyLabel('step|partition|sales|sales|#"Changed Type"'), 'step #"Changed Type" (query sales)');
  assert.equal(keyLabel('step|expression||fn|A|B'), 'step A|B (query fn)');
  assert.deepEqual(tablesNeeded(new Map([['column|sales|amount', 'x'], ['step|partition|dim|dim|S', 'y'], ['expression||p', 'z']])),
    { tables: ['sales', 'dim'], expressions: true });
});
