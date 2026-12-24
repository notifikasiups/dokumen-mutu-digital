import {query} from './db.mjs';
import {reviewColumns, reviewStatusSql} from './review-schedule.mjs';

function cleanTokens(text) {
  const stop = new Set([
    'cari', 'carikan', 'tampilkan', 'lihat', 'buka', 'tolong', 'dong', 'ya', 'yang', 'di', 'ke', 'dari',
    'untuk', 'tentang', 'dokumen', 'file', 'berkas', 'data', 'apa', 'mana', 'berapa', 'ada', 'saja',
    'saya', 'aku', 'mau', 'ingin', 'tanya', 'dong', 'semua', 'daftar', 'list', 'info', 'informasi'
  ]);
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9.\-/\s]/g, ' ')
    .split(/\s+/)
    .filter(t => t.length >= 2 && !stop.has(t));
}

function mapDocCard(r) {
  return {
    id: r.id,
    code: /^DOC-[a-f0-9]{8}$/i.test(r.code || '') ? 'Belum tercatat' : (r.code || '-'),
    title: r.title,
    department: r.department || 'Semua Bidang',
    category: r.category || '-',
    kind: r.kind || '-',
    revision: r.revision || '00',
    reviewStatus: r.review_status || 'never',
    updatedAt: r.updated_at
  };
}

const DOC_SELECT = `
  SELECT d.id, d.code, d.title, d.department, d.kind, d.category, d.updated_at,
    (SELECT v.revision FROM v2_versions v WHERE v.document_id=d.id AND v.number=d.active_version LIMIT 1) revision,
    ${reviewColumns}
  FROM v2_documents d
  WHERE d.status='Aktif'
`;

export async function askAssistant(rawQuestion, user) {
  const q = String(rawQuestion || '').trim();
  if (!q) {
    return {
      answer: 'Halo! Saya **UPS Smart Assistant**. Bapak/Ibu bisa mencari dokumen mutu, mengecek status review tahunan, melihat statistik, atau menanyakan cara menggunakan fitur di aplikasi ini.',
      documents: [],
      suggestions: ['Statistik dokumen', 'Dokumen perlu direview', 'Cari prosedur BMK', 'Daftar peraturan KAN', 'Cara tanda tangan PDF']
    };
  }

  const lower = q.toLowerCase();

  // 1. Panduan / Bantuan Penggunaan Aplikasi
  if (/\b(cara|bagaimana|gimana|panduan|bantuan|help|tutorial)\b/.test(lower)) {
    if (/\b(tanda tangan|ttd|sign|pengesahan)\b/.test(lower)) {
      return {
        answer: '**Cara Tanda Tangan / Pengesahan PDF:**\n1. Buka detail dokumen PDF yang ingin disahkan.\n2. Klik tombol **Tanda Tangani PDF** (hanya muncul untuk akun yang memiliki izin tanda tangan di *Kelola Pengguna*).\n3. Gambar tanda tangan atau unggah gambar PNG/JPG, atur posisi di halaman, masukkan nama penandatangan & password akun Anda, lalu klik **Simpan Salinan Bertanda Tangan**.',
        documents: [],
        suggestions: ['Cara edit Word di web', 'Cara review tahunan', 'Statistik dokumen']
      };
    }
    if (/\b(word|edit|onlyoffice|editor|ubah isi)\b/.test(lower)) {
      return {
        answer: '**Cara Edit Dokumen Word Langsung di Web:**\n1. Buka detail dokumen yang memiliki file `.docx`.\n2. Klik tombol **Edit di Web (OnlyOffice)**.\n3. Lakukan perubahan; sistem otomatis menyimpan (*autosave*) dan mencatat revisi baru di **Histori Revisi** serta **Daftar Riwayat**.',
        documents: [],
        suggestions: ['Cara tanda tangan PDF', 'Cara upload dokumen', 'Riwayat perubahan terbaru']
      };
    }
    if (/\b(upload|unggah|tambah|impor|zip)\b/.test(lower)) {
      return {
        answer: '**Cara Upload / Tambah Dokumen:**\n- **Dokumen Mutu (Sertifikasi):** Buka *Kelola Dokumen → Upload & Impor*, pilih file PDF/DOCX/XLSX atau arsip ZIP.\n- **Ketetapan / Peraturan Lembaga:** Buka *Ketetapan → Lembaga* atau *Peraturan → Lembaga*, klik **+ Tambah**, pilih lembaga tujuan (`KAN`/`DJK`/`BNSP`), lalu pilih file PDF & Word.\n- **Update Versi Terbaru:** Klik tombol **Upload** di sebelah kanan baris dokumen.',
        documents: [],
        suggestions: ['Cara atur urutan peraturan', 'Cara review tahunan', 'Statistik dokumen']
      };
    }
    if (/\b(urut|urutan|geser|sort)\b/.test(lower)) {
      return {
        answer: '**Cara Mengatur Urutan Dokumen di Ketetapan / Peraturan Lembaga:**\nBuka menu **Ketetapan → Lembaga** atau **Peraturan → Lembaga**, lalu klik tombol panah **▲ / ▼** di kolom **No** pada baris yang ingin digeser. Urutan baru langsung tersimpan otomatis ke database untuk semua pengguna.',
        documents: [],
        suggestions: ['Daftar peraturan KAN', 'Daftar peraturan DJK', 'Daftar peraturan BNSP']
      };
    }
    if (/\b(review|tahunan|tandai)\b/.test(lower)) {
      return {
        answer: '**Cara Review Tahunan Dokumen:**\nDokumen yang belum direview, versi aktifnya berubah, atau sudah 1 tahun sejak review terakhir akan berstatus **Perlu direview**. Klik tombol **✓ Tandai direview** pada baris dokumen untuk mencatat review aktif.',
        documents: [],
        suggestions: ['Dokumen perlu direview', 'Statistik dokumen']
      };
    }
    return {
      answer: '**Panduan Singkat EDMS PLN UP Sertifikasi:**\n• **Master Dokumen → Sertifikasi:** Telusuri dokumen mutu (MM, BMK, BMA, BST), filter Prosedur/Formulir, edit revisi, & tandai review.\n• **Peta Dokumen:** Lihat hierarki hubungan Manual Mutu → Prosedur → Formulir.\n• **Daftar Riwayat:** Rekap seluruh perubahan dokumen lintas bidang siap unduh Excel.\n• **Ketetapan & Peraturan:** Kelola regulasi Lembaga (`KAN`, `DJK`, `BNSP`) dan Internal.\n• **Form:** Pantau entri Zoho Forms secara realtime & cetak Lembar Formulir Resmi.',
      documents: [],
      suggestions: ['Cara upload dokumen', 'Cara tanda tangan PDF', 'Cara edit Word di web', 'Statistik dokumen']
    };
  }

  // 2. Statistik Keseluruhan Web
  if (/\b(statistik|rekap|ringkasan|jumlah|total|berapa banyak|overview)\b/.test(lower)) {
    const [totals] = await query(`
      SELECT COUNT(*) total,
        SUM(CASE WHEN (${reviewStatusSql}) = 'current' THEN 1 ELSE 0 END) reviewed,
        SUM(CASE WHEN (${reviewStatusSql}) <> 'current' THEN 1 ELSE 0 END) due
      FROM v2_documents d WHERE d.status='Aktif'
    `);
    const byDept = await query(`
      SELECT COALESCE(NULLIF(department,''),'Semua Bidang') dept, COUNT(*) total
      FROM v2_documents WHERE status='Aktif'
        AND COALESCE(category,'') NOT LIKE 'Ketetapan%'
        AND COALESCE(category,'') NOT LIKE 'Peraturan%'
      GROUP BY dept ORDER BY total DESC LIMIT 8
    `);
    const byPolicy = await query(`
      SELECT category, COUNT(*) total
      FROM v2_documents WHERE status='Aktif'
        AND (category LIKE 'Ketetapan%' OR category LIKE 'Peraturan%')
      GROUP BY category ORDER BY category
    `);
    const [zohoCount] = await query('SELECT COUNT(*) forms, (SELECT COUNT(*) FROM v2_zoho_entries) entries FROM v2_zoho_forms').catch(() => [{forms: 0, entries: 0}]);

    const deptLines = byDept.map(r => `• ${r.dept}: **${r.total}** dokumen`).join('\n');
    const policyLines = byPolicy.length
      ? '\n\n**Ketetapan & Peraturan:**\n' + byPolicy.map(r => `• ${r.category}: **${r.total}** dokumen`).join('\n')
      : '';

    return {
      answer: `**Statistik EDMS PLN UP Sertifikasi saat ini:**\n• Total dokumen aktif: **${totals.total}** dokumen\n• Sudah direview: **${totals.reviewed || 0}** · Perlu direview: **${totals.due || 0}**\n• Form Zoho aktif: **${zohoCount?.forms || 0}** form (**${zohoCount?.entries || 0}** total entri)\n\n**Dokumen Mutu per Bidang:**\n${deptLines || 'Belum ada data'}${policyLines}`,
      documents: [],
      suggestions: ['Dokumen perlu direview', 'Riwayat perubahan terbaru', 'Daftar peraturan KAN', 'Info Form Zoho']
    };
  }

  // 3. Status Review Tahunan
  if (/\b(review|jatuh tempo|overdue|belum direview|perlu direview)\b/.test(lower)) {
    const tokens = cleanTokens(q).filter(t => !['review', 'status', 'jatuh', 'tempo', 'overdue', 'belum', 'direview', 'perlu', 'tahunan'].includes(t));
    const args = [];
    let extra = '';
    if (tokens.length) {
      extra = ' AND (' + tokens.map(() => '(d.department LIKE ? OR d.category LIKE ? OR d.title LIKE ? OR d.code LIKE ?)').join(' OR ') + ')';
      for (const t of tokens) args.push(`%${t}%`, `%${t}%`, `%${t}%`, `%${t}%`);
    }
    const dueRows = await query(
      `${DOC_SELECT} AND (${reviewStatusSql}) <> 'current' AND COALESCE(d.category,'') NOT LIKE 'Ketetapan%' AND COALESCE(d.category,'') NOT LIKE 'Peraturan%' ${extra} ORDER BY d.updated_at DESC LIMIT 8`,
      args
    );
    const [cnt] = await query(
      `SELECT COUNT(*) total FROM v2_documents d WHERE d.status='Aktif' AND (${reviewStatusSql}) <> 'current' AND COALESCE(d.category,'') NOT LIKE 'Ketetapan%' AND COALESCE(d.category,'') NOT LIKE 'Peraturan%' ${extra}`,
      args
    );
    return {
      answer: Number(cnt.total) > 0
        ? `Ditemukan **${cnt.total} dokumen** yang saat ini berstatus **Perlu direview**${tokens.length ? ` untuk "${tokens.join(' ')}"` : ''}. Berikut ${dueRows.length} dokumen teratas:`
        : 'Semua dokumen mutu yang sesuai sudah berstatus **Sudah direview**!',
      documents: dueRows.map(mapDocCard),
      suggestions: ['Statistik dokumen', 'Cara review tahunan', 'Riwayat perubahan terbaru']
    };
  }

  // 4. Riwayat Perubahan Terbaru
  if (/\b(riwayat|perubahan terbaru|baru diubah|revisi terbaru|log perubahan)\b/.test(lower)) {
    const recent = await query(`
      SELECT d.id, d.code, d.title, d.department, d.kind, d.category, v.revision, v.summary, v.created_at updated_at, ${reviewColumns}
      FROM v2_versions v
      JOIN v2_documents d ON d.id=v.document_id
      WHERE d.status='Aktif'
        AND COALESCE(d.category,'') NOT LIKE 'Ketetapan%'
        AND COALESCE(d.category,'') NOT LIKE 'Peraturan%'
      ORDER BY v.created_at DESC LIMIT 6
    `);
    return {
      answer: recent.length
        ? `Berikut **${recent.length} pembaruan / revisi dokumen terbaru** di EDMS:`
        : 'Belum ada riwayat perubahan dokumen terbaru.',
      documents: recent.map(mapDocCard),
      suggestions: ['Statistik dokumen', 'Dokumen perlu direview', 'Cari prosedur BMK']
    };
  }

  // 5. Info Form Zoho
  if (/\b(zoho|form|entri|formulir online)\b/.test(lower) && !/\bfr\.ups\b/i.test(lower)) {
    const forms = await query(`
      SELECT f.title, (SELECT COUNT(*) FROM v2_zoho_entries e WHERE e.form_slug=f.slug) entries
      FROM v2_zoho_forms f ORDER BY f.sort_order, f.title
    `).catch(() => []);
    if (forms.length) {
      const lines = forms.map((f, i) => `${i + 1}. **${f.title}** — ${f.entries} entri`).join('\n');
      return {
        answer: `**Daftar Form Zoho Realtime di EDMS (${forms.length} form):**\n${lines}\n\nBuka menu **Form** di sidebar kiri untuk melihat tabel entri lengkap, mencari jawaban, atau mencetak Lembar Formulir Resmi.`,
        documents: [],
        suggestions: ['Statistik dokumen', 'Dokumen perlu direview', 'Daftar peraturan KAN']
      };
    }
  }

  // 6. Pencarian Dokumen (Default & Paling Utama — meliputi Sertifikasi, Ketetapan, Peraturan)
  const tokens = cleanTokens(q);
  if (!tokens.length) {
    return {
      answer: 'Silakan ketik kata kunci dokumen, nomor mutu (misal `PR.UPS` / `FR.UPS`), nama bidang (`BMK`, `BMA`, `BST`, `MM`), atau lembaga (`KAN`, `DJK`, `BNSP`).',
      documents: [],
      suggestions: ['Cari prosedur BMK', 'Daftar peraturan KAN', 'Daftar peraturan DJK', 'Statistik dokumen']
    };
  }

  const clauses = [];
  const args = [];
  for (const t of tokens.slice(0, 6)) {
    clauses.push('(d.code LIKE ? OR d.title LIKE ? OR d.department LIKE ? OR d.category LIKE ? OR d.kind LIKE ?)');
    const pat = `%${t}%`;
    args.push(pat, pat, pat, pat, pat);
  }
  const whereAnd = clauses.join(' AND ');
  let matched = await query(`${DOC_SELECT} AND ${whereAnd} ORDER BY d.updated_at DESC LIMIT 8`, args);
  let totalFound = matched.length;

  if (matched.length > 0) {
    const [cnt] = await query(`SELECT COUNT(*) total FROM v2_documents d WHERE d.status='Aktif' AND ${whereAnd}`, args);
    totalFound = Number(cnt.total);
  } else if (tokens.length > 1) {
    // Fallback OR jika semua kata sekaligus tidak cocok
    const whereOr = clauses.join(' OR ');
    matched = await query(`${DOC_SELECT} AND (${whereOr}) ORDER BY d.updated_at DESC LIMIT 8`, args);
    const [cnt] = await query(`SELECT COUNT(*) total FROM v2_documents d WHERE d.status='Aktif' AND (${whereOr})`, args);
    totalFound = Number(cnt.total);
  }

  if (matched.length > 0) {
    return {
      answer: `Ditemukan **${totalFound} dokumen** untuk pencarian **"${q}"**. Menampilkan ${matched.length} hasil teratas — klik **Lihat** untuk langsung membuka dokumen:`,
      documents: matched.map(mapDocCard),
      suggestions: ['Dokumen perlu direview', 'Statistik dokumen', 'Daftar peraturan KAN', 'Daftar peraturan BNSP']
    };
  }

  return {
    answer: `Maaf, tidak ditemukan dokumen yang cocok dengan **"${q}"**. Coba gunakan kata kunci yang lebih singkat (misal nomor mutu ` + '`PR.UPS`' + `, nama bidang ` + '`BMK`/`BMA`/`BST`' + `, atau lembaga ` + '`KAN`/`DJK`/`BNSP`' + `).`,
    documents: [],
    suggestions: ['Statistik dokumen', 'Dokumen perlu direview', 'Daftar peraturan KAN', 'Panduan aplikasi']
  };
}
