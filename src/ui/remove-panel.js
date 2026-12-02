// Edit mode "Hapus tidak dipakai" (hosted in SIDIK only): measures and calculated columns that SIDIK's report usage
// marks "Safe to delete". The editor deletes whole blocks (plus their perspective / translation lines) in the output;
// nothing is removed until the user picks objects here. Data columns are listed but cannot be removed (Power Query).

import { makeKey } from '../core/parser.js';
import { truncate } from '../core/text.js';
import { h, clear, fmt } from './dom.js';

/**
 * @typedef {{type:string, table:string, name:string}} Ref
 * @typedef {{type:'measure'|'column', table:string, name:string, calculated?:boolean, status:string, by?:Ref[], why?:string[]}} UsageObject
 * @typedef {{reports?:{name:string, format?:string}[], otherReports?:number|null, savedAt?:string, objects:UsageObject[]}} HostUsage
 */

const keyOf = (r) => makeKey(r.type, r.table, r.name);

/**
 * Candidates and their users (closure) from the host's usage, checked against the document.
 * @param {HostUsage} usage
 * @param {any} doc
 */
export function removalCandidates(usage, doc) {
  const unused = new Map();
  for (const o of usage.objects || []) if (o.status === 'unused') unused.set(keyOf(o), o);
  const rows = [];
  let dataColumns = 0;
  for (const [key, o] of unused) {
    if (o.type === 'column' && !o.calculated) { dataColumns++; continue; }
    if (o.type !== 'measure' && o.type !== 'column') continue;
    const item = doc.byKey.get(key);
    const users = (o.by || []).map((r) => ({ ...r, key: keyOf(r) }));
    // a user that cannot be removed here (calculation item, data column, not in the editor) blocks the removal
    const blocker = users.find((u) => !(u.type === 'measure' || u.type === 'column') || !unused.has(u.key)
      || (u.type === 'column' && !unused.get(u.key).calculated) || !doc.byKey.get(u.key)?.editable);
    rows.push({
      key, type: o.type, table: o.table, name: o.name, item, users,
      reason: !item ? 'tidak ada di dokumen editor' : !item.editable ? 'objek read-only (ref table)'
        : blocker ? `dipakai ${blocker.type === 'calcItem' ? 'calculation item' : blocker.type} ${blocker.table ? blocker.table + ' › ' : ''}${blocker.name} yang tidak bisa dihapus di sini` : '',
    });
  }
  const byKey = new Map(rows.map((r) => [r.key, r]));
  // users of users: removing X removes everything that (directly or not) uses it
  const closure = (key, seen = new Set()) => {
    for (const u of byKey.get(key)?.users || []) if (!seen.has(u.key)) { seen.add(u.key); closure(u.key, seen); }
    return seen;
  };
  for (const r of rows) {
    r.closure = closure(r.key);
    if (!r.reason) for (const k of r.closure) if (byKey.get(k)?.reason) { r.reason = 'dipakai objek lain yang tidak bisa dihapus'; break; }
  }
  rows.sort((a, b) => a.table.localeCompare(b.table) || (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'measure' ? -1 : 1));
  return { rows, byKey, dataColumns };
}

/** Usage from the host (SIDIK), or null (no report loaded, older host, standalone page). */
export function hostUsage(host) {
  try {
    return host && typeof host.getUsage === 'function' ? host.getUsage() : null;
  } catch (e) {
    console.error(e);
    return null;
  }
}

/**
 * Drop picks that are no longer safe (the host's report or usage changed since they were made).
 * @returns {{rows:any[], byKey:Map<string,any>, dataColumns:number, usage:HostUsage|null, blocked:boolean}}
 */
export function pruneRemovals(host, doc) {
  const usage = hostUsage(host);
  const blocked = !!usage && (usage.otherReports || 0) > 0;
  const c = usage ? removalCandidates(usage, doc) : { rows: [], byKey: new Map(), dataColumns: 0 };
  for (const k of [...doc.removals]) if (!c.byKey.has(k) || c.byKey.get(k).reason || blocked) doc.removals.delete(k);
  return { ...c, usage, blocked };
}

/**
 * @param {any} app
 * @param {HTMLElement} root
 */
export function initRemovePanel(app, root) {
  const host = app.host;
  const visible = () => app.step === 'edit' && app.editMode === 'remove';

  function render() {
    clear(root);
    const doc = app.doc();
    if (!doc) return;
    const { rows, byKey, dataColumns, usage, blocked } = pruneRemovals(host, doc);
    if (!usage) {
      root.append(h('div', { class: 'card empty-state', id: 'rm-no-usage' },
        h('p', null, h('strong', { text: 'Belum ada data pemakaian report.' })),
        h('p', { class: 'muted', text: `Muat model bersama report-nya di ${host ? host.name : 'host'} (PBIP, pbi-tools, Fabric, Report Server, From Power BI Desktop), atau tambahkan report dari PBIX di tab Usage, lalu buka tab ini lagi.` })));
      return;
    }
    const sel = doc.removals;

    const set = (next) => app.setRemovals(next);
    const toggle = (r, on) => {
      const next = new Set(sel);
      if (on) { next.add(r.key); for (const k of r.closure) next.add(k); } // its users go too
      else {
        next.delete(r.key);
        for (const x of rows) if (next.has(x.key) && x.closure.has(r.key)) next.delete(x.key); // what this one needs stays
      }
      set(next);
    };
    const removable = rows.filter((r) => !r.reason);
    const reports = (usage.reports || []).map((r) => r.name + (r.format ? ` (${r.format})` : '')).join(', ');
    const nMeasure = [...sel].filter((k) => k.startsWith('measure|')).length;

    root.append(h('div', { class: 'card rm-head' },
      h('div', { class: 'card-head' }, h('h2', { text: 'Hapus measure dan kolom kalkulasi yang tidak dipakai' })),
      h('p', null, 'Daftar dari ', h('strong', { text: 'Safe to delete' }), ` ${host.name}: tidak dipakai di visual, filter, bookmark, DAX lain, maupun struktur model, untuk report `, h('strong', { text: reports || '(tanpa nama)' }), '.'),
      h('div', { class: 'banner warn', id: 'rm-scope' },
        h('strong', { text: 'Hanya report ini yang dicek. ' }),
        'Report lain, Analyze in Excel, paginated report, dan model lain yang memakai model ini tidak ikut diperiksa.'
        + (usage.savedAt ? ` Report dibaca dari file yang disimpan ${new Date(usage.savedAt).toLocaleString('id-ID')}.` : '')),
      blocked ? h('div', { class: 'banner error', id: 'rm-blocked' },
        h('strong', { text: 'Penghapusan diblokir. ' }),
        `${fmt(usage.otherReports)} report lain di workspace ini memakai model yang sama dan tidak dicek. Pastikan objeknya tidak dipakai di sana, lalu hapus langsung di Power BI Desktop.`) : null,
      h('div', { class: 'toolbar' },
        h('button', { type: 'button', class: 'btn small', id: 'rm-all', disabled: blocked || !removable.length, text: `Pilih semua yang aman (${fmt(removable.length)})`,
          onclick: () => set(new Set(removable.map((r) => r.key))) }),
        h('button', { type: 'button', class: 'btn small ghost', id: 'rm-none', disabled: !sel.size, text: 'Kosongkan', onclick: () => set(new Set()) }),
        h('span', { class: 'muted', id: 'rm-count', text: sel.size ? `${fmt(sel.size)} dipilih: ${fmt(nMeasure)} measure, ${fmt(sel.size - nMeasure)} kolom kalkulasi. Penghapusan terjadi di langkah Output.` : 'Belum ada yang dipilih.' })),
      dataColumns ? h('p', { class: 'muted small', id: 'rm-data-cols' }, `${fmt(dataColumns)} kolom data juga tidak dipakai, tetapi tidak bisa dihapus di sini: kolom data berasal dari Power Query (hapus kolomnya di Power Query).`) : null));

    if (!rows.length) {
      root.append(h('div', { class: 'card empty-state', id: 'rm-empty' }, h('p', { text: 'Tidak ada measure atau kolom kalkulasi yang tidak dipakai di report ini.' })));
      return;
    }
    const tables = new Map();
    for (const r of rows) (tables.get(r.table) ?? tables.set(r.table, []).get(r.table)).push(r);
    const wrap = h('div', { class: 'grid-wrap' });
    const table = h('table', { class: 'grid rm-grid' },
      h('thead', null, h('tr', null,
        h('th', { class: 'c-sel' }), h('th', { class: 'c-type', text: 'Tipe' }), h('th', { class: 'c-name', text: 'Nama' }),
        h('th', { class: 'c-expr', text: 'Ekspresi' }), h('th', { text: 'Catatan' }))));
    const tbody = h('tbody');
    for (const [t, list] of tables) {
      tbody.append(h('tr', { class: 'rm-table-row' }, h('td', { colspan: '5' }, h('strong', { text: t }), h('span', { class: 'muted', text: ` · ${fmt(list.length)}` }))));
      for (const r of list) {
        const cb = /** @type {HTMLInputElement} */ (h('input', { type: 'checkbox', 'aria-label': `Hapus ${r.table} › ${r.name}`, disabled: blocked || !!r.reason }));
        cb.checked = sel.has(r.key);
        cb.addEventListener('change', () => toggle(r, cb.checked));
        const users = r.users.filter((u) => byKey.has(u.key));
        tbody.append(h('tr', { class: 'row' + (sel.has(r.key) ? ' rm-selected' : '') + (r.reason ? ' is-readonly' : ''), dataset: { key: r.key } },
          h('td', { class: 'c-sel' }, cb),
          h('td', { class: 'c-type' }, h('span', { class: 'type-badge ' + r.type, text: r.type === 'measure' ? 'Measure' : 'Kolom' })),
          h('td', { class: 'c-name' }, h('span', { class: 'obj-name', text: r.name })),
          h('td', { class: 'c-expr' }, h('pre', { class: 'expr', text: truncate(r.item?.expression || '', 300) })),
          h('td', { class: 'small' },
            r.reason ? h('span', { class: 'warn-text', text: 'Tidak bisa dihapus: ' + r.reason })
              : users.length ? h('span', { class: 'muted', text: `Dipakai ${users.map((u) => u.name).join(', ')} (juga tidak dipakai; ikut dihapus)` }) : null)));
      }
    }
    table.append(tbody);
    wrap.append(table);
    root.append(wrap);
  }

  app.on('editmode', (mode) => { if (mode === 'remove') render(); });
  app.on('step', () => { if (visible()) render(); });
  app.on('docs', () => { if (visible()) render(); });
  app.on('active', () => { if (visible()) render(); });
  app.on('removals', () => { if (visible()) render(); });
  return { render };
}
