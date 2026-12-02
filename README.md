# TMDL Description Editor

Aplikasi web **satu file HTML, offline, tanpa dependency** untuk mengisi atau mengubah deskripsi
**tabel, kolom, dan measure**, serta deskripsi **query dan step Power Query (M)**, pada script TMDL dari
Power BI Desktop. Saran deskripsi dan refactor query M dengan AI tersedia secara opsional (BYOK).

Output-nya identik byte-per-byte dengan input **kecuali baris deskripsi** (`///` di atas objek dan komentar
`//` di atas step M). Hal ini dijamin oleh validator: kalau ada perubahan lain, tombol Copy dan Download diblokir.
Satu-satunya pengecualian adalah mode **Hapus tidak dipakai** di dalam SIDIK, yang menghapus blok measure/kolom kalkulasi
yang Anda pilih secara utuh dan divalidasi terpisah (lihat *Mode tersemat di SIDIK*).

## Cara pakai (pengguna)

1. Buka `dist/tmdl-description-editor.html` dengan double-click. Tidak perlu internet, server, atau instalasi.
2. Di Power BI Desktop, buka **TMDL view**, lalu seret node **Semantic model** (atau tabel tertentu) dari
   Data pane ke editor. Bisa juga klik kanan → *Script TMDL* → *Clipboard*.
3. Salin seluruh script, tempel di aplikasi, lalu klik **Parse**. File `.tmdl` dari folder PBIP juga bisa
   di-drag. Beberapa file sekaligus diperbolehkan, dan tiap file punya output sendiri.
4. Isi deskripsi di langkah **Edit**:
   - `Enter` menyimpan dan pindah ke baris berikutnya, `Shift+Enter` membuat baris baru,
     `Esc` membatalkan perubahan sel, dan `Ctrl+F` membuka pencarian.
   - Kolom tipe berupa chip teks **Tabel / Kolom / Measure**. Progres total dan per tabel ditampilkan sebagai
     jumlah dan persentase.
   - Filter status (Semua / Kosong / Terisi / Diubah) dan filter tipe (Semua tipe / Hanya Kolom / Hanya Measure)
     bekerja bersamaan, misalnya Hanya Kolom + Terisi. Ada juga opsi sembunyikan objek hidden dan progres per tabel.
   - Paginasi di bawah grid: 10, 25 (default), atau 50 baris per halaman; pilihan diingat browser.
   - Sidebar dikelompokkan otomatis (bisa di-expand/collapse): **Special Table** (kalender: nama seperti Calendar/DimDate/
     Date Table, `dataCategory: Time`, tabel tanggal otomatis; tabel measure: nama seperti Measures Table/_Measures, atau
     tabel yang hanya berisi measure), **Fact Table** (`Fact…`), **Dimension Table** (`Dim…`), **Lainnya**. Huruf setelah
     awalan tidak boleh huruf kecil (`Factory`, `Dimonitor` masuk Lainnya). Setiap kategori menampilkan jumlah anggotanya,
     dan posisi scroll sidebar tetap saat memilih tabel. Di mode Power Query ditambah **Staging**
     (`Staging…`/`stg…` atau query group "Staging") dan **Fungsi & Parameter** (`fn…`/`fx…`, `PBI_ResultType = Function`,
     fungsi `(x) =>`, atau `meta [IsParameterQuery = true]`). Query yang tidak dimuat ke model ditulis *miring*.
   - **✨ Saran AI** per objek (tombol ✨ di setiap baris) atau sekaligus lewat **✨ Isi dengan AI…**
     (hanya yang kosong, atau semua objek). Deskripsi yang sudah terisi tidak ditimpa tanpa konfirmasi.
   - Isi massal dengan template `{name}`, `{table}`, `{type}`, cari & ganti, serta **export/import Excel (.xlsx)** untuk SME.
   - Draft tersimpan otomatis di browser (localStorage) dan ditawarkan kembali saat script yang sama di-parse lagi.
   - Mode **Power Query (M)** (tombol di atas grid): deskripsi **per step** M dan **deskripsi query**, termasuk ✨ AI.
     Lihat bagian di bawah.
5. Di langkah **Output**, periksa diff dan status validasi, lalu **Copy to clipboard**. Di TMDL view, buka tab baru,
   paste, lalu klik **Apply**. Simpan PBIP atau commit git dulu sebelum Apply. Untuk script seluruh model, simpan juga
   salinan aslinya lewat **Download original**.

Catatan:
- Di grid utama hanya `table`, `column`, dan `measure` yang bisa diedit. Deskripsi `expression` (parameter, fungsi,
  staging) diedit di mode Power Query (M). Deskripsi `queryGroup`, `model`, dan objek lain dibiarkan apa adanya.
- `ref table X` (script parsial) ditampilkan read-only. Measure dan kolom di bawahnya tetap bisa diedit.
- Teks yang **ditempel** ke textarea selalu dinormalkan browser ke line ending LF (aturan standar `<textarea>`).
  TMDL view menerima LF. File yang di-drag mempertahankan CRLF dan BOM persis.
- Halaman memasang Content-Security-Policy yang hanya mengizinkan koneksi ke `generativelanguage.googleapis.com`,
  `api.anthropic.com`, dan `batik-copilotku-proxy.ivan-saja.workers.dev`, dan itu pun hanya dipakai saat tombol ✨
  ditekan. Selain itu tidak ada request jaringan.

### Saran AI (opsional, BYOK)

- Buka **⚙ AI** di toolbar, isi API key **Google Gemini**, **Anthropic Claude**, dan/atau **Copilotku** milik Anda sendiri, klik
  *Muat daftar model*, lalu pilih model, bahasa deskripsi, dan (opsional) konteks bisnis.
- Key disimpan di `sessionStorage` (hilang saat tab ditutup), atau di `localStorage` jika *Ingat key* dicentang.
  Key hanya dikirim ke API provider-nya.
- **Data yang dikirim:** untuk objek yang diminta saja: nama, tipe, tabel, data type, ekspresi DAX (dipotong),
  deskripsi yang ada, nama kolom/measure lain di tabel yang sama, dan konteks bisnis. Script lengkap, partition/M,
  dan objek lain tidak dikirim. Untuk fitur Power Query (deskripsi step dan refactor), kode M query yang diminta ikut
  dikirim (bisa disensor, lihat di bawah). Fitur ini perlu persetujuan eksplisit di pengaturan.
- Hasil AI ditandai **✨ saran AI** dan bergaris putus-putus di grid sampai Anda menyuntingnya. Validator tetap berlaku.
- **Pemakaian token** ditampilkan setelah setiap pemanggilan AI: notifikasi untuk ✨ satu objek/step dan refactor,
  ringkasan akhir untuk isi massal, dan total sejak halaman dibuka di ⚙ AI. Angka berasal dari laporan provider
  (token keluar termasuk token "berpikir" bila ada); bila provider tidak melaporkan, ditulis "tidak dilaporkan".
- **Copilotku** dipanggil lewat Cloudflare Worker yang sama dengan BATIK web (`batik-copilotku-proxy`), karena API
  Copilotku tidak mendukung CORS. Worker hanya meneruskan `GET /v1/models` dan `POST /v1/chat/completions` dan tidak
  menyimpan key. **Syarat:** `ALLOWED_ORIGINS` di `web/copilotku-proxy/wrangler.toml` (repo dama-explorer) harus
  memuat `null` (origin halaman `file://`), lalu `npx wrangler deploy`. Tanpa itu, Copilotku gagal dengan pesan yang
  menjelaskan langkah ini.

### Power Query (M): deskripsi step dan query

- Deskripsi step ditulis sebagai komentar `//` tepat di atas baris step pada `let … in` tingkat atas. Power Query
  menampilkannya sebagai deskripsi step (ikon dan tooltip di Applied Steps), sama seperti deskripsi yang diisi lewat
  klik kanan step → Properties. Komentar yang sudah ada di atas step terbaca sebagai deskripsi.
- Deskripsi query tabel = deskripsi tabel (tampil di Data pane, tooltip, dan Query properties). Deskripsi
  parameter/fungsi/staging = `///` di atas `expression`.
- Mencakup partition `= m` dan semua `expression` (termasuk yang ber-fence ```). Step yang berbagi baris dengan
  step lain, atau query yang strukturnya tidak dikenali, tidak bisa diberi komentar (ditandai di layar).
- AI tidak pernah mengubah kode M: ia hanya memberi teks deskripsi, dan validator memastikan kode M (selain komentar
  deskripsi step) tetap identik byte-per-byte. Opsi **sensor** di ⚙ AI mengganti URL, server, path, dan email di kode M
  dengan placeholder (`<URL_1>`, `<SERVER_1>`, …) sebelum dikirim.
- Sidebar query dikelompokkan seperti sidebar tabel (lihat di atas), kategorinya bisa di-collapse dan berwarna aksen.
  Query yang deskripsinya sudah diubah ditandai **titik oranye**.
- Tabel step menampilkan potongan kode tiap step; klik **selengkapnya** bila kode terpotong (tanpa tooltip, juga untuk
  ekspresi DAX di grid). **Kode M lengkap** di bawahnya selalu menampilkan deskripsi step terkini (termasuk yang baru diisi atau diubah
  di layar). Komentar M ditampilkan berwarna hijau di semua tampilan kode (pratinjau, kode lengkap, hasil refactor, diff).
- Diuji manual di Power BI Desktop: komentar step tampil sebagai deskripsi step; Apply tidak menghapus data dan tidak
  meminta refresh; deskripsi tabel dan expression tampil di Query properties.

### Refactor query M dengan AI

- Tombol **🛠 Refactor dengan AI** di mode Power Query (M), aktif hanya jika API key dan model AI sudah diatur di ⚙ AI.
  Satu refactor untuk satu query; bahasa komentar (Bahasa Indonesia / English) dipilih setiap kali.
- Prompt refactor tertanam di aplikasi (`src/core/refactor.js`, `REFACTOR_PROMPT`; terbaca di source HTML), ditambah aturan
  pengaman (kolom output, sumber data, referensi query, RangeStart/RangeEnd tidak boleh berubah) dan format jawaban JSON.
- Hasil tampil di sub-tab **Hasil refactor** (query diberi tanda 🛠 di sidebar): kode refactor, versi alternatif (jika
  ada), perbandingan dengan kode asli, jumlah baris kode dan step sebelum → sesudah (tanpa komentar dan baris kosong),
  pemeriksaan otomatis, dan penjelasan perubahan (bisa dibuka/tutup). **Copy**, **Download .pq**, atau **Refactor ulang**
  ada di satu baris di atas kode; hasilnya ditempel sendiri di Advanced Editor.
- Hasil refactor **tidak pernah mengubah script TMDL** dan hanya disimpan selama tab terbuka. Belum diuji: refresh dan
  bandingkan hasil di Power BI setelah menempel.

## Mode tersemat di SIDIK (Edit Descriptions)

File `dist` yang sama juga dipakai di dalam **SIDIK** (repo `ivan4381/dama-tmdl-explorer`) lewat tombol header
**Edit Descriptions**. SIDIK menyematkan halaman ini (base64, `packaging/embed_tmdl_editor.py` di repo SIDIK) dan
menjalankannya di `<iframe srcdoc>`. Editor mendeteksi host lewat `window.parent.__sidikEditorHost` (kontrak v1, `src/ui/host.js`):

- **Input** diambil dari model yang sedang dibuka di SIDIK; langkah 1 menjadi **Model** dengan tombol *Muat ulang dari SIDIK*.
  Script (paste/file) dipakai apa adanya. Model berbentuk folder (PBIP, pbi-tools, .zip, Fabric, Report Server) digabung
  menjadi satu dokumen (`src/core/multifile.js`, baris penanda per file), sehingga semua tabel tampil dalam satu grid.
- **Output** untuk folder:
  - **Copy script untuk TMDL view**: `createOrReplace` berisi hanya tabel dan expression yang berubah (file model
    diindentasi satu tab, termasuk isi blok ```` ``` ````, seperti cara Desktop sendiri). Untuk PBIX/PBIP yang terbuka di
    Power BI Desktop atau Desktop for Report Server: TMDL view → tab baru → Paste → Apply → Save.
  - **Download ZIP** berisi hanya file yang berubah (path relatif ke folder `definition`/`Model`), plus download per file.
  - **Model yang dibaca lewat pbi-tools** (PBIX dari Desktop, Report Server): pbi-tools tidak menyertakan `lineageTag`,
    jadi script dan ZIP dari file itu **tidak ditawarkan** (Apply akan mengubah identitas objek). Sebagai gantinya:
    seret tabel yang diubah (atau seluruh Semantic model) ke TMDL view, Copy, tempel di editor, klik **Pasang deskripsi**,
    lalu **Copy script hasil** → TMDL view → Apply. Hasilnya identik byte-per-byte dengan script Desktop kecuali baris
    deskripsi (`src/core/merge.js`); perubahan untuk objek yang tidak ada di script yang ditempel dilaporkan.
    Untuk model folder lain, cara ini tersedia sebagai opsi.
  - Diff menampilkan nama file dan nomor baris per file. Model di SIDIK, Fabric, atau Report Server tidak pernah diubah.
- **AI**: tidak ada kolom API key. Key Gemini/Claude/Copilotku dibaca langsung dari Ask AI SIDIK setiap kali dipakai.
  **⚙ AI** menjadi *Opsi AI editor*: model khusus editor (default Flash-Lite, lalu Haiku; Opus tidak pernah dipilih
  otomatis), bahasa, konteks bisnis, sensor M, dan persetujuan.
- **Tema persis SIDIK** (skin `data-skin="sidik"`): ketiga tema SIDIK (**Dark**, **Standard** Pertamina, **Blueprint**) dengan nilai warna yang sama, font yang sama (Bricolage Grotesque, Manrope, JetBrains Mono, diberikan host), panel kaca, header biru Pertamina dengan garis brand (Standard), dan kotak bergaris tanpa sudut membulat (Blueprint). Ganti tema di SIDIK langsung berlaku di editor. Kontras WCAG AA diperiksa ulang dengan axe-core (0 pelanggaran di ketiga tema).
- **Hapus tidak dipakai** (mode ketiga di langkah Edit, hanya bila host punya `getUsage()`): daftar measure dan kolom
  kalkulasi berstatus *Safe to delete* di tab Usage SIDIK (tidak dipakai di visual, filter, DAX lain, maupun struktur
  model) untuk report yang dimuat bersama model. Memilih satu objek ikut memilih objek tak terpakai yang memakainya
  (rantai `by`); objek yang dipakai calculation item atau objek lain yang tidak bisa dihapus dinonaktifkan. Kolom data
  hanya dihitung (dihapus lewat Power Query). Bila Fabric melaporkan report lain di workspace yang memakai model yang
  sama, penghapusan **diblokir**. Output menghapus seluruh blok objek beserta barisnya di perspective dan terjemahan
  (`src/core/remover.js`), divalidasi terpisah (hanya baris yang dihapus, objek lain utuh dan urutannya sama), dan
  menyediakan **script pemulihan** (`createOrReplace` › `ref table` › blok yang dihapus). Untuk model folder, script
  TMDL view berisi tabel dan culture yang berubah; untuk model lewat pbi-tools, penghapusan dipasang ke script
  **seluruh Semantic model** dari TMDL view (perspective dan terjemahan hanya ada di sana).
- **Jalan pintas** dari SIDIK: `✎ Edit` di panel Details membuka objek itu (tabel/kolom/measure di grid, query di mode
  Power Query); *Fill in Edit Descriptions* di Checks membuka "Semua yang kosong". Tombol **✕ Tutup** atau `Esc` kembali ke SIDIK.

Setelah mengubah editor: `npm test && npm run build`, lalu di repo SIDIK jalankan `python packaging/embed_tmdl_editor.py`.

## Pengembangan

Butuh Node.js ≥ 18. Tidak ada `npm install` karena tidak ada dependency.

```bash
npm test         # node --test (139 test): parser, writer, validator, M, refactor, klasifikasi, xlsx, penghapusan, AI (fetch tiruan, tanpa jaringan)
npm run build    # menghasilkan dist/tmdl-description-editor.html
```

Struktur:

```
src/core/   pure functions tanpa DOM: text, names, parser, mquery, refactor, classify, multifile, merge, remover, apply, writer, validator, diff, zip, xlsx, sheet, bulk, items, ai-prompt
src/ai/     klien AI BYOK (Gemini, Claude, Copilotku via Worker) lewat fetch; dipanggil hanya dari src/ui/ai.js
src/ui/     DOM: app (state), host (mode tersemat), input-panel, grid, mquery-panel, side-groups (sidebar berkelompok), tools (Excel/bulk/replace),
            ai (pengaturan, ✨, isi massal, refactor, pemakaian token), remove-panel (Hapus tidak dipakai), output-panel, storage, dom
src/index.html, src/styles.css   template; build.mjs meng-inline CSS dan JS ke satu file
test/       node:test + fixtures (TAB asli, lihat .editorconfig dan .gitattributes)
reference/  prototipe Python algoritma parser (hanya acuan, tidak ikut build)
```

- `build.mjs` membundel modul ES (import/export bernama) menjadi registry modul di dalam satu IIFE, lalu memeriksa
  sintaks hasil bundel (build gagal bila ada error sintaks, misalnya deklarasi ganda).
- Fixture 18 (model sintetis 200 tabel / 5.000 kolom + baris JSON 200.000 karakter) dibuat di memori oleh
  `test/gen-full-model-large.mjs`. Jalankan `node test/gen-full-model-large.mjs out.tmdl` untuk menulisnya ke file.
- Sampel model asli jangan di-commit. Simpan di `local-samples/` (sudah ada di `.gitignore`).

Detail algoritma dan keputusan desain ada di [`plan.md`](plan.md).
