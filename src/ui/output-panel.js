// Step 3: output. Writer + validator from core; diff preview; Copy / Download.

import { buildOutput } from '../core/apply.js';
import { pruneRemovals } from './remove-panel.js';
import { lineDiff, toHunks, diffStats } from '../core/diff.js';
import { splitText, truncate, BOM } from '../core/text.js';
import { progress } from '../core/items.js';
import { h, clear, toast, downloadText, copyText, fmt } from './dom.js';
import { baseName } from './tools.js';
import { changedFiles, lineMap, markerIndex, tmdlViewScript, isScriptable } from '../core/multifile.js';
import { buildZip } from '../core/zip.js';
import { mergeIntoScript, keyLabel, tablesNeeded } from '../core/merge.js';

// Element.append writes null / false as text ("null"): leave optional parts out instead.
const appendAll = (el, ...kids) => el.append(...kids.filter((k) => k != null && k !== false));

const DIFF_LINE_MAX = 2000;
const MAX_HUNKS = 300;

/**
 * Build output + validation for a document.
 * @param {any} doc
 */
export function computeOutput(doc) {
  return buildOutput(doc.text, doc.edits, doc.removals || new Set(), { parsed: doc.parsed, parseOpt: { refTablesOk: !!doc.multi } });
}

/**
 * @param {any} app
 * @param {HTMLElement} root
 */
export function initOutput(app, root) {
  const body = h('div', { class: 'output-layout' });
  root.append(body);

  function render() {
    clear(body);
    const doc = app.doc();
    if (!doc) return;
    if (app.host && doc.removals.size) pruneRemovals(app.host, doc); // the host's report may have changed
    const { output, validation, unchanged, removal } = computeOutput(doc);
    const p = progress(doc.items, doc.edits);
    const isFullModel = doc.parsed.hasModel && doc.parsed.hasCreateOrReplace;
    const outName = doc.fromFile ? doc.name : baseName(doc.name) + '.tmdl';

    // Status.
    const status = validation.ok
      ? h('div', { class: 'banner ok', id: 'validation-status' },
        h('strong', { text: '✓ Validasi lolos.' }),
        removal ? ' Selain baris deskripsi, hanya blok objek yang dihapus (dan barisnya di perspective/terjemahan) yang berbeda dari input. '
          : ' Hanya baris deskripsi yang berbeda dari input. ',
        unchanged ? 'Belum ada perubahan deskripsi.' : `${fmt(p.changed)} deskripsi diubah.`)
      : h('div', { class: 'banner error', id: 'validation-status' },
        h('strong', { text: '✕ Validasi gagal. Copy dan Download diblokir.' }),
        ' Ada perubahan di luar baris deskripsi. Ini bug, jadi mohon laporkan beserta contoh input.',
        h('ul', { class: 'errors' }, validation.errors.map((e) => h('li', null,
          e.line ? `Baris ${e.line}: ` : '', e.message,
          e.expected !== undefined ? h('div', { class: 'mono small' }, 'diharapkan: ', truncate(e.expected, 300)) : null,
          e.actual !== undefined ? h('div', { class: 'mono small' }, 'didapat: ', truncate(e.actual, 300)) : null))));

    if (doc.multi) {
      // pbi-tools leaves out lineageTag: files from it must not be applied; the edits go onto Desktop's own script
      if (doc.extractedBy === 'pbi-tools') {
        body.append(mergeCard(doc, validation, status, true));
        if (removal) body.append(removalCard(doc, removal, false));
      }
      else {
        body.append(multiCard(doc, output, validation, status));
        if (removal) body.append(removalCard(doc, removal, true));
        body.append(mergeCard(doc, validation, null, false));
      }
      if (doc.extractedBy !== 'pbi-tools' || !doc.merge) body.append(diffView(doc.text, output, doc.multi));
      return;
    }

    const copyBtn = h('button', {
      type: 'button', class: 'btn primary', id: 'copy-btn', disabled: !validation.ok, text: 'Copy to clipboard',
      onclick: async () => {
        // The clipboard never carries a BOM; TMDL view does not need it.
        const text = output.startsWith(BOM) ? output.slice(1) : output;
        const ok = await copyText(text);
        toast(ok ? 'Script disalin. Tempel di tab baru TMDL view lalu klik Apply.' : 'Gagal menyalin. Pakai Download.', ok ? 'ok' : 'error');
      },
    });
    const dlBtn = h('button', {
      type: 'button', class: 'btn', id: 'download-btn', disabled: !validation.ok, text: 'Download .tmdl',
      onclick: () => downloadText(outName, output),
    });
    const dlOrig = h('button', {
      type: 'button', class: 'btn ghost', id: 'download-original', text: 'Download original (backup)',
      onclick: () => downloadText(baseName(doc.name) + '.original.tmdl', doc.text),
    });

    body.append(
      h('div', { class: 'card' },
        h('div', { class: 'card-head' }, h('h1', { text: 'Output' }), h('span', { class: 'muted', text: doc.name })),
        status,
        isFullModel ? h('div', { class: 'banner warn' },
          h('strong', { text: 'Script seluruh model.' }),
          ' Apply akan menjalankan createOrReplace untuk seluruh model. Validator menjamin hanya deskripsi yang berubah, tetapi tetap simpan salinan script asli (tombol "Download original") dan simpan PBIP/commit git sebelum Apply.') : null,
        h('div', { class: 'actions' }, copyBtn, dlBtn, dlOrig),
        guide()),
    );
    if (removal) body.append(removalCard(doc, removal, true));
    body.append(diffView(doc.text, output));
    if (app.docs.length > 1) body.append(allDocs());
  }

  /** Output of a folder model (many files): changed files as a ZIP, one download per file. */
  /** Output of a folder model (many files): a TMDL view script of the changed files, or the files as a ZIP. */
  function multiCard(doc, output, validation, status) {
    const changed = validation.ok ? changedFiles(doc.text, output, doc.multi) : [];
    const base = baseName(doc.name.replace(/\s*\(\d[\d.]* file\)$/, ''));
    const scriptFiles = changed.filter((f) => isScriptable(f.path));
    const script = scriptFiles.length ? tmdlViewScript(scriptFiles) : '';
    const copyBtn = h('button', {
      type: 'button', class: 'btn primary', id: 'copy-script', disabled: !script,
      text: `Copy script untuk TMDL view (${fmt(scriptFiles.length)} file)`,
      onclick: async () => {
        const ok = await copyText(script);
        toast(ok ? 'Script disalin. Di Power BI Desktop: TMDL view → tab baru → Paste → Apply, lalu Save.' : 'Gagal menyalin. Pakai Download script.', ok ? 'ok' : 'error');
      },
    });
    const dlScript = h('button', {
      type: 'button', class: 'btn', id: 'download-script', disabled: !script, text: 'Download script .tmdl',
      onclick: () => downloadText(base + '.descriptions.tmdl', script),
    });
    const zipBtn = h('button', {
      type: 'button', class: 'btn', id: 'download-zip', disabled: !changed.length,
      text: `Download ZIP (${fmt(changed.length)} file berubah)`,
      onclick: () => downloadText(base + '.descriptions.zip', buildZip(changed.map((f) => ({ name: f.path, data: f.text }))), 'application/zip'),
    });
    const list = h('ul', { class: 'doc-list', id: 'changed-files' }, changed.map((f) => h('li', null,
      h('span', { class: 'dot ok' }),
      h('span', { class: 'mono small', text: f.path }),
      h('button', { type: 'button', class: 'btn small', text: 'Download', onclick: () => downloadText(f.path.split('/').pop(), f.text) }))));
    return h('div', { class: 'card' },
      h('div', { class: 'card-head' }, h('h1', { text: 'Output' }), h('span', { class: 'muted', text: doc.name })),
      status,
      doc.extractedBy === 'pbi-tools' && script ? h('div', { class: 'banner warn', id: 'pbitools-note' },
        h('strong', { text: 'Script disusun dari ekstrak pbi-tools. ' }),
        'Sebelum Apply yang pertama kali, bandingkan dengan script tabel yang sama dari TMDL view (seret tabel itu ke TMDL view): isinya harus sama kecuali deskripsi. Bila pbi-tools versi lama melewatkan properti baru, Apply akan menghapus properti itu.') : null,
      h('div', { class: 'actions' }, copyBtn, dlScript, zipBtn),
      changed.length ? list : h('p', { class: 'muted', text: 'Belum ada file yang berubah.' }),
      h('details', { class: 'guide', open: true },
        h('summary', { text: 'Cara menerapkan' }),
        h('ol', null,
          h('li', null, h('strong', { text: 'File yang terbuka di Power BI Desktop (PBIX atau PBIP, termasuk Desktop for Report Server): ' }),
            'simpan dulu (Save, atau commit git untuk PBIP). Klik Copy script, buka TMDL view, buat tab baru, Paste, lalu Apply. Hanya tabel dan expression yang berubah yang di-Apply; tidak ada refresh data. Setelah itu Save.'),
          h('li', null, h('strong', { text: 'PBIP yang tidak sedang terbuka: ' }),
            'ekstrak ZIP ke folder definition model (<nama>.SemanticModel/definition; untuk pbi-tools: folder Model) dan timpa file yang sama, lalu buka file .pbip.'),
          h('li', null, h('strong', { text: 'Model dari Fabric atau Report Server: ' }),
            'model di server tidak diubah. Buka PBIX-nya di Power BI Desktop dan pakai script di atas, lalu publish/upload ulang; atau berikan script/ZIP ke pemilik model.'),
          h('li', { text: 'Script dan file ditulis dengan line ending LF; Power BI Desktop menerima LF maupun CRLF.' }))));
  }

  /** Objects deleted by the output, with the restore script (unless it comes from the merge step instead). */
  function removalCard(doc, removal, withRestore) {
    const objs = removal.removed.filter((r) => r.kind === 'object');
    const refs = removal.removed.length - objs.length;
    const base = baseName(doc.name.replace(/\s*\(\d[\d.]* file\)$/, ''));
    const restore = removal.restore;
    return h('div', { class: 'card', id: 'removal-card' },
      h('div', { class: 'card-head' }, h('h2', { text: `Objek yang dihapus (${fmt(objs.length || removal.count)})` })),
      h('div', { class: 'banner warn', id: 'removal-warn' },
        h('strong', { text: 'Apply langsung menghapus objek ini dari model. ' }),
        'Simpan dulu file-nya (Save, atau commit git untuk PBIP) dan simpan script pemulihan. Report lain yang memakai model ini tidak ikut dicek.'),
      h('ul', { class: 'doc-list', id: 'removal-list' }, (objs.length ? objs.map((r) => r.key) : [...doc.removals]).map((k) => h('li', null,
        h('span', { class: 'dot error' }), h('span', { text: entryLabel(doc, k) })))),
      refs ? h('p', { class: 'muted small', text: `${fmt(refs)} baris perspective/terjemahan yang menyebut objek ini ikut dihapus.` }) : null,
      withRestore && restore.text ? h('div', { class: 'actions' },
        h('button', { type: 'button', class: 'btn', id: 'restore-download', text: 'Download script pemulihan',
          onclick: () => downloadText(base + '.restore.tmdl', restore.text) }),
        h('span', { class: 'muted small', text: 'Untuk mengembalikan: TMDL view → tab baru → Paste → Apply.' + (restore.skipped ? ' Keanggotaan perspective dan terjemahan tidak ikut dikembalikan.' : '') })) : null,
      !withRestore ? h('p', { class: 'muted small', text: 'Script pemulihan tersedia setelah script dari TMDL view ditempel di atas (diambil dari script asli Power BI Desktop, lengkap dengan lineageTag).' }) : null);
  }

  /** Readable name for an entry key, using the doc's own names (proper case). */
  function entryLabel(doc, key) {
    const it = doc.byKey.get(key);
    if (it) return it.type === 'table' ? `tabel ${it.table}` : `${it.type === 'column' ? 'kolom' : 'measure'} ${it.table} › ${it.name}`;
    const ex = doc.parsed.objects.find((o) => o.key === key && o.type === 'expression');
    return ex ? `query ${ex.name}` : keyLabel(key);
  }

  /**
   * Put the edits onto a script pasted from TMDL view (Desktop's own serialization: lineageTag and every other
   * property kept). Primary output for models read through pbi-tools; an option for the other folder models.
   */
  function mergeCard(doc, validation, status, primary) {
    const edits = doc.edits;
    const removals = doc.removals || new Set();
    const wholeModel = removals.size > 0; // perspectives and translations live outside the tables
    const need = tablesNeeded(edits);
    const tableNames = need.tables.map((lc) => (doc.tables.find((t) => t.key === lc) || { name: lc }).name);
    const input = /** @type {HTMLTextAreaElement} */ (h('textarea', {
      class: 'input-text merge-input', id: 'merge-input', spellcheck: false, autocomplete: 'off', wrap: 'off',
      placeholder: 'Tempel di sini script dari TMDL view (Ctrl+V)…', 'aria-label': 'Script dari TMDL view',
    }));
    input.value = doc.merge ? doc.merge.text : '';
    const result = h('div', { id: 'merge-result' });
    const run = () => {
      clear(result);
      const text = input.value;
      if (!text.trim()) { doc.merge = null; return; }
      const r = mergeIntoScript(text, edits, removals);
      doc.merge = { text };
      const nRemoved = r.removal ? r.removal.count : 0;
      const ok = r.validation.ok && !r.needsWholeModel && (r.applied.length > 0 || nRemoved > 0) && !(r.removal && r.removal.missing.length);
      const restore = r.removal && r.removal.restore;
      appendAll(result,
        r.needsWholeModel ? h('div', { class: 'banner error', id: 'merge-whole' },
          h('strong', { text: 'Penghapusan butuh script seluruh model. ' }),
          'Di TMDL view seret ', h('strong', { text: 'Semantic model' }), ' (paling atas di Data pane) ke editor, salin semuanya, lalu tempel di sini. Perspective dan terjemahan yang menyebut objek yang dihapus hanya ada di script seluruh model.') : null,
        r.removal && r.removal.missing.length ? h('div', { class: 'banner error', id: 'merge-rm-missing' },
          h('strong', { text: `${fmt(r.removal.missing.length)} objek yang akan dihapus tidak ada di script ini: ` }),
          r.removal.missing.slice(0, 12).map((k) => entryLabel(doc, k)).join(', ') + '. Muat ulang model di SIDIK atau tempel script yang terbaru.') : null,
        r.validation.ok && nRemoved ? h('div', { class: 'banner ok', id: 'merge-removed' },
          h('strong', { text: `✓ ${fmt(nRemoved)} objek dihapus dari script.` }), ' Hanya blok objek itu (dan barisnya di perspective/terjemahan) yang hilang.') : null,
        r.validation.ok && !edits.size ? null
        : r.validation.ok
          ? h('div', { class: r.applied.length ? 'banner ok' : 'banner warn', id: 'merge-status' },
            h('strong', { text: r.applied.length ? `✓ ${fmt(r.applied.length)} deskripsi dipasang.` : 'Tidak ada perubahan yang cocok dengan script ini.' }),
            r.applied.length ? ' Selain baris deskripsi, script identik dengan yang ditempel (lineageTag dan properti lain tetap).' : ' Pastikan tabel yang diubah ikut di-script.')
          : h('div', { class: 'banner error', id: 'merge-status' }, h('strong', { text: '✕ Validasi gagal. Copy diblokir.' }),
            ' ', r.validation.errors.slice(0, 3).map((e) => e.message).join(' · ')),
        r.missing.length ? h('div', { class: 'banner warn', id: 'merge-missing' },
          h('strong', { text: `${fmt(r.missing.length)} perubahan tidak ada di script yang ditempel: ` }),
          r.missing.slice(0, 12).map((k) => entryLabel(doc, k)).join(', ') + (r.missing.length > 12 ? `, …(+${fmt(r.missing.length - 12)})` : '') + '. ',
          'Script tabel/expression itu juga lalu tempel di sini (boleh seluruh Semantic model).') : null,
        h('div', { class: 'actions' },
          h('button', {
            type: 'button', class: 'btn primary', id: 'merge-copy', disabled: !ok, text: 'Copy script hasil',
            onclick: async () => {
              const out = r.output.startsWith(BOM) ? r.output.slice(1) : r.output;
              const done = await copyText(out);
              toast(done ? 'Script disalin. TMDL view → tab baru → Paste → Apply, lalu Save.' : 'Gagal menyalin. Pakai Download.', done ? 'ok' : 'error');
            },
          }),
          h('button', { type: 'button', class: 'btn', id: 'merge-download', disabled: !ok, text: 'Download .tmdl',
            onclick: () => downloadText(baseName(doc.name.replace(/\s*\(\d[\d.]* file\)$/, '')) + '.descriptions.tmdl', r.output) }),
          restore && restore.text ? h('button', { type: 'button', class: 'btn', id: 'merge-restore', text: 'Download script pemulihan',
            onclick: () => downloadText(baseName(doc.name.replace(/\s*\(\d[\d.]* file\)$/, '')) + '.restore.tmdl', restore.text) }) : null),
        ok ? diffView(text, r.output) : null);
    };
    input.addEventListener('input', () => { if (!input.value.trim()) { clear(result); doc.merge = null; } });
    const card = h(primary ? 'div' : 'details', { class: primary ? 'card' : 'card merge-alt', id: 'merge-card' },
      primary
        ? h('div', { class: 'card-head' }, h('h1', { text: 'Output' }), h('span', { class: 'muted', text: doc.name }))
        : h('summary', { text: 'Atau: pasang deskripsi ke script dari TMDL view (lineageTag dan properti lain dijamin sama)' }),
      status,
      primary ? h('div', { class: 'banner info', id: 'merge-why' },
        h('strong', { text: 'Model ini dibaca lewat pbi-tools, ' }),
        'yang tidak menyertakan lineageTag (dan mungkin properti baru lain). Script dari file itu akan mengubah identitas objek di model, jadi deskripsi dipasang ke script asli dari Power BI Desktop.') : null,
      edits.size || wholeModel ? h('ol', { class: 'merge-steps' },
        wholeModel
          ? h('li', null, 'Di Power BI Desktop buka ', h('strong', { text: 'TMDL view' }), ', lalu seret ', h('strong', { text: 'Semantic model' }), ' (seluruh model) ke editor: penghapusan juga mengubah perspective dan terjemahan.')
          : h('li', null, 'Di Power BI Desktop buka ', h('strong', { text: 'TMDL view' }), ', lalu seret ke editor: ',
            tableNames.length ? h('strong', { text: tableNames.join(', ') }) : null,
            need.expressions ? (tableNames.length ? ' dan ' : '') : null,
            need.expressions ? h('strong', { text: 'seluruh Semantic model' }) : null,
            need.expressions ? ' (expression/parameter hanya ikut bila seluruh model di-script).' : ' (atau seluruh Semantic model).'),
        h('li', { text: 'Klik di editor TMDL view, Ctrl+A, Ctrl+C, lalu tempel di kotak di bawah dan klik tombol di bawahnya.' }),
        h('li', { text: 'Copy script hasil → buat tab baru di TMDL view → Paste → Apply. Tidak ada refresh data. Lalu Save.' }))
        : h('p', { class: 'muted', text: 'Belum ada deskripsi yang diubah.' }),
      input,
      h('div', { class: 'actions' }, h('button', { type: 'button', class: primary ? 'btn primary' : 'btn', id: 'merge-btn', disabled: !edits.size && !wholeModel, text: wholeModel ? 'Pasang deskripsi dan hapus objek' : 'Pasang deskripsi', onclick: run })),
      result);
    if (doc.merge) run();
    return card;
  }

  function guide() {
    return h('details', { class: 'guide', open: true },
      h('summary', { text: 'Cara menerapkan di Power BI Desktop' }),
      h('ol', null,
        h('li', { text: 'Simpan dulu: save sebagai PBIP atau commit git, supaya mudah kembali kalau perlu.' }),
        h('li', { text: 'Buka TMDL view, lalu buat tab baru (+).' }),
        h('li', { text: 'Tempel script hasil Copy (Ctrl+V).' }),
        h('li', { text: 'Klik Apply. Tidak ada refresh data yang dipicu.' }),
        h('li', { text: 'Cek deskripsi di Model view (panel Properties) atau dengan hover di Data pane.' })));
  }

  function diffView(original, output, multi = null) {
    const a = splitText(original).lines;
    const b = splitText(output).lines;
    const mapA = multi ? lineMap(a) : null;
    const mapB = multi ? lineMap(b) : null;
    const lnA = (i) => (i < 0 ? '' : mapA ? (mapA[i].line ? String(mapA[i].line) : '') : String(i + 1));
    const lnB = (i) => (i < 0 ? '' : mapB ? (mapB[i].line ? String(mapB[i].line) : '') : String(i + 1));
    const ops = lineDiff(a, b);
    const st = diffStats(ops);
    const hunks = toHunks(ops, 2);
    const wrap = h('div', { class: 'card' },
      h('div', { class: 'card-head' },
        h('h2', { text: 'Perubahan' }),
        h('span', { class: 'muted', id: 'diff-stats', text: `+${fmt(st.added)} / −${fmt(st.removed)} baris · ${fmt(hunks.length)} blok` })));
    if (!hunks.length) {
      wrap.append(h('p', { class: 'muted', text: 'Tidak ada perbedaan. Output identik byte-per-byte dengan input.' }));
      return wrap;
    }
    const diff = h('div', { class: 'diff', role: 'region', 'aria-label': 'Diff' });
    for (const hk of hunks.slice(0, MAX_HUNKS)) {
      const block = h('div', { class: 'hunk' });
      let ops = hk.ops;
      if (multi) {
        // Context never crosses into a neighbouring file: keep only the files that have a change.
        const fileOf = (o) => (o.b >= 0 ? mapB[o.b].file : mapA[o.a].file);
        const changedIn = new Set(ops.filter((o) => o.type !== 'eq').map(fileOf));
        ops = ops.filter((o) => changedIn.has(fileOf(o)));
      }
      if (multi) {
        const first = ops.find((o) => o.b >= 0);
        const f = first ? mapB[first.b].file : -1;
        if (f >= 0 && markerIndex(ops[0].text) < 0) block.append(h('div', { class: 'hunk-file mono small', text: multi.files[f].path }));
      }
      for (const op of ops) {
        if (multi && markerIndex(op.text) >= 0) {
          const f = markerIndex(op.text);
          block.append(h('div', { class: 'hunk-file mono small', text: multi.files[f] ? multi.files[f].path : '' }));
          continue;
        }
        block.append(h('div', { class: 'dl ' + op.type },
          h('span', { class: 'ln', text: lnA(op.a) }),
          h('span', { class: 'ln', text: lnB(op.b) }),
          h('span', { class: 'sign', text: op.type === 'add' ? '+' : op.type === 'del' ? '−' : ' ' }),
          h('span', { class: 'code', text: truncate(op.text, DIFF_LINE_MAX) })));
      }
      diff.append(block);
    }
    wrap.append(diff);
    if (hunks.length > MAX_HUNKS) wrap.append(h('p', { class: 'muted', text: `…dan ${fmt(hunks.length - MAX_HUNKS)} blok lagi (tidak ditampilkan).` }));
    return wrap;
  }

  function allDocs() {
    const card = h('div', { class: 'card' }, h('h2', { text: 'Semua dokumen' }));
    const list = h('ul', { class: 'doc-list' });
    app.docs.forEach((d, i) => {
      const r = computeOutput(d);
      const pr = progress(d.items, d.edits);
      list.append(h('li', null,
        h('span', { class: r.validation.ok ? 'dot ok' : 'dot error' }),
        h('button', { type: 'button', class: 'link-btn', text: d.name, onclick: () => app.setActive(i) }),
        h('span', { class: 'muted', text: ` · ${fmt(pr.changed)} diubah` }),
        h('button', {
          type: 'button', class: 'btn small', text: 'Download', disabled: !r.validation.ok,
          onclick: () => downloadText(d.fromFile ? d.name : baseName(d.name) + '.tmdl', r.output),
        })));
    });
    card.append(list);
    return card;
  }

  app.on('step', (s) => {
    if (s === 'output') render();
  });
  app.on('active', () => {
    if (app.step === 'output') render();
  });
  app.on('docs', () => clear(body));
}
