import {query} from './db.mjs';
import {reviewColumns, reviewStatusSql} from './review-schedule.mjs';

const SYNONYMS = {
  sop: 'prosedur',
  pedoman: 'manual',
  sk: 'ketetapan',
  regulasi: 'peraturan',
  form: 'formulir'
};

function cleanTokens(text) {
  const stop = new Set([
    'cari', 'carikan', 'tampilkan', 'lihat', 'buka', 'tolong', 'dong', 'ya', 'yang', 'di', 'ke', 'dari',
    'untuk', 'tentang', 'dokumen', 'file', 'berkas', 'data', 'apa', 'mana', 'berapa', 'ada', 'saja',
    'saya', 'aku', 'mau', 'ingin', 'tanya', 'semua', 'daftar', 'list', 'info', 'informasi', 'cek', 'periksa'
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
      answer: 'Halo! Saya **UPS Smart Assistant**. Bapak/Ibu bisa mencari dokumen mutu, mengecek kesiapan audit, melihat statistik, mencari entri Form Zoho, atau langsung berpindah ke menu mana saja.',
      documents: [],
      actions: [],
      suggestions: ['Statistik dokumen', 'Cek kesiapan audit', 'Dokumen perlu direview', 'Cari prosedur BMK', 'Daftar peraturan KAN']
    };
  }

  const lower = q.toLowerCase();
  const isAdmin = user?.role === 'Super user';

  // 1. Navigasi Langsung ke Menu
  if (/^\s*(buka|ke|pergi ke|menuju|tampilkan menu)\b/.test(lower)) {
    if (/peta/.test(lower)) return {answer: 'Silakan klik tombol di bawah untuk langsung membuka **Peta Dokumen**:', documents: [], actions: [{label: 'Buka Peta Dokumen', tab: 'map'}], suggestions: ['Statistik dokumen', 'Cek kesiapan audit']};
    if (/riwayat/.test(lower)) return {answer: 'Silakan klik tombol di bawah untuk langsung membuka **Daftar Riwayat Perubahan**:', documents: [], actions: [{label: 'Buka Daftar Riwayat', tab: 'history'}], suggestions: ['Riwayat perubahan terbaru', 'Statistik dokumen']};
    if (/peraturan/.test(lower)) return {answer: 'Silakan pilih halaman **Peraturan** yang ingin dibuka:', documents: [], actions: [{label: 'Peraturan / Lembaga', tab: 'documents', category: 'Peraturan/Lembaga'}, {label: 'Peraturan / Internal', tab: 'documents', category: 'Peraturan/Internal'}], suggestions: ['Daftar peraturan KAN', 'Daftar peraturan DJK', 'Daftar peraturan BNSP']};
    if (/ketetapan/.test(lower)) return {answer: 'Silakan pilih halaman **Ketetapan** yang ingin dibuka:', documents: [], actions: [{label: 'Ketetapan / Lembaga', tab: 'documents', category: 'Ketetapan/Lembaga'}, {label: 'Ketetapan / Internal', tab: 'documents', category: 'Ketetapan/Internal'}], suggestions: ['Statistik dokumen']};
    if (/zoho|form/.test(lower)) return {answer: 'Silakan klik tombol di bawah untuk membuka menu **Form (Zoho Realtime)**:', documents: [], actions: [{label: 'Buka Menu Form', tab: 'forms'}], suggestions: ['Info Form Zoho']};
    if (/upload|unggah|impor/.test(lower)) return {answer: 'Silakan klik tombol di bawah untuk membuka halaman **Upload & Impor**:', documents: [], actions: [{label: 'Buka Upload & Impor', tab: 'upload'}], suggestions: ['Cara upload dokumen']};
    if (/pengguna|user/.test(lower) && isAdmin) return {answer: 'Silakan klik tombol di bawah untuk membuka **Kelola Pengguna**:', documents: [], actions: [{label: 'Buka Kelola Pengguna', tab: 'users'}], suggestions: ['Siapa saja pengguna aktif?']};
    if (/sertifikasi|master/.test(lower)) return {answer: 'Silakan klik tombol di bawah untuk membuka **Master Dokumen Sertifikasi**:', documents: [], actions: [{label: 'Buka Sertifikasi', tab: 'documents', category: 'Sertifikasi'}], suggestions: ['Cari prosedur BMK', 'Cek kesiapan audit']};
  }

  // 2. Panduan / Bantuan Penggunaan Aplikasi
  if (/\b(cara|bagaimana|gimana|panduan|bantuan|help|tutorial)\b/.test(lower)) {
    if (/\b(tanda tangan|ttd|sign|pengesahan)\b/.test(lower)) {
      return {
        answer: '**Cara Tanda Tangan / Pengesahan PDF:**\n1. Buka detail dokumen PDF yang ingin disahkan.\n2. Klik **Tanda Tangani PDF** (khusus akun yang memiliki izin tanda tangan di *Kelola Pengguna*).\n3. Gambar/unggah tanda tangan PNG/JPG, atur posisi, masukkan nama penandatangan & password akun, lalu klik **Simpan Salinan Bertanda Tangan**.',
        documents: [],
        actions: [{label: 'Buka Sertifikasi', tab: 'documents', category: 'Sertifikasi'}],
        suggestions: ['Cara edit Word di web', 'Cara review tahunan', 'Cek kesiapan audit']
      };
    }
    if (/\b(word|edit|onlyoffice|editor|ubah isi)\b/.test(lower)) {
      return {
        answer: '**Cara Edit Dokumen Word Langsung di Web:**\n1. Buka detail dokumen yang memiliki file `.docx`.\n2. Klik **Edit di Web (OnlyOffice)**.\n3. Perubahan otomatis tersimpan (*autosave*) dan tercatat di **Histori Revisi** serta **Daftar Riwayat**.',
        documents: [],
        actions: [{label: 'Buka Daftar Riwayat', tab: 'history'}],
        suggestions: ['Cara tanda tangan PDF', 'Cara upload dokumen', 'Riwayat perubahan terbaru']
      };
    }
    if (/\b(upload|unggah|tambah|impor|zip)\b/.test(lower)) {
      return {
        answer: '**Cara Upload / Tambah Dokumen:**\n• **Dokumen Mutu (Sertifikasi):** Buka *Kelola Dokumen → Upload & Impor* (PDF/DOCX/XLSX atau ZIP).\n• **Ketetapan / Peraturan Lembaga:** Buka *Ketetapan → Lembaga* atau *Peraturan → Lembaga*, klik **+ Tambah**, pilih lembaga (`KAN`/`DJK`/`BNSP`), lalu pilih file PDF & Word.\n• **Update Versi Terbaru:** Klik **Upload** di kanan baris dokumen.',
        documents: [],
        actions: [{label: 'Buka Upload & Impor', tab: 'upload'}, {label: 'Peraturan / Lembaga', tab: 'documents', category: 'Peraturan/Lembaga'}],
        suggestions: ['Cara atur urutan peraturan', 'Cara review tahunan']
      };
    }
    if (/\b(urut|urutan|geser|sort)\b/.test(lower)) {
      return {
        answer: '**Cara Mengatur Urutan Dokumen di Ketetapan / Peraturan Lembaga:**\nKlik panah **▲ / ▼** di kolom **No** pada baris dokumen yang ingin digeser. Urutan baru langsung tersimpan permanen di database.',
        documents: [],
        actions: [{label: 'Peraturan / Lembaga', tab: 'documents', category: 'Peraturan/Lembaga'}],
        suggestions: ['Daftar peraturan KAN', 'Daftar peraturan DJK']
      };
    }
    if (/\b(review|tahunan|tandai)\b/.test(lower)) {
      return {
        answer: '**Cara Review Tahunan Dokumen:**\nDokumen yang belum direview, versi berubah, atau lewat 1 tahun akan berstatus **Perlu direview**. Klik **✓ Tandai direview** pada baris dokumen untuk mencatat review aktif.',
        documents: [],
        actions: [{label: 'Buka Sertifikasi', tab: 'documents', category: 'Sertifikasi'}],
        suggestions: ['Dokumen perlu direview', 'Cek kesiapan audit']
      };
    }
    return {
      answer: '**Panduan Singkat EDMS PLN UP Sertifikasi:**\n• **Master Dokumen → Sertifikasi:** Telusuri dokumen mutu (MM, BMK, BMA, BST), filter Prosedur/Formulir, edit revisi, & review tahunan.\n• **Peta Dokumen:** Hierarki Level 1–5 dari Manual Mutu hingga Formulir.\n• **Daftar Riwayat:** Rekap perubahan dokumen lintas bidang siap unduh Excel.\n• **Ketetapan & Peraturan:** Kelola regulasi `KAN`, `DJK`, `BNSP` & Internal.\n• **Form:** Pantau entri Zoho Forms realtime & cetak Lembar Formulir Resmi.',
      documents: [],
      actions: [
        {label: 'Buka Sertifikasi', tab: 'documents', category: 'Sertifikasi'},
        {label: 'Buka Peta Dokumen', tab: 'map'},
        {label: 'Buka Daftar Riwayat', tab: 'history'}
      ],
      suggestions: ['Cara upload dokumen', 'Cara tanda tangan PDF', 'Cek kesiapan audit', 'Statistik dokumen']
    };
  }

  // 3. Cek Kesiapan Audit (Audit Readiness)
  if (/\b(audit|kelengkapan|belum punya word|tanpa word|belum ada tanggal|tanpa tanggal|tanggal pengesahan)\b/.test(lower)) {
    const [noDate] = await query("SELECT COUNT(*) total FROM v2_documents WHERE status='Aktif' AND document_date IS NULL AND COALESCE(category,'') NOT LIKE 'Ketetapan%' AND COALESCE(category,'') NOT LIKE 'Peraturan%'");
    const [noWord] = await query(`
      SELECT COUNT(*) total FROM v2_documents d
      WHERE d.status='Aktif'
        AND COALESCE(d.category,'') NOT LIKE 'Ketetapan%'
        AND COALESCE(d.category,'') NOT LIKE 'Peraturan%'
        AND NOT EXISTS (
          SELECT 1 FROM v2_files f JOIN v2_versions v ON v.id=f.version_id
          WHERE v.document_id=d.id AND v.number=d.active_version AND LOWER(f.extension)='docx'
        )
    `);
    const [dueCnt] = await query(`SELECT COUNT(*) total FROM v2_documents d WHERE d.status='Aktif' AND (${reviewStatusSql}) <> 'current' AND COALESCE(d.category,'') NOT LIKE 'Ketetapan%' AND COALESCE(d.category,'') NOT LIKE 'Peraturan%'`);

    let sample = [];
    if (/word/.test(lower)) {
      sample = await query(`
        ${DOC_SELECT}
        AND COALESCE(d.category,'') NOT LIKE 'Ketetapan%' AND COALESCE(d.category,'') NOT LIKE 'Peraturan%'
        AND NOT EXISTS (SELECT 1 FROM v2_files f JOIN v2_versions v ON v.id=f.version_id WHERE v.document_id=d.id AND v.number=d.active_version AND LOWER(f.extension)='docx')
        ORDER BY d.updated_at DESC LIMIT 6
      `);
    } else if (/tanggal|pengesahan/.test(lower)) {
      sample = await query(`${DOC_SELECT} AND d.document_date IS NULL AND COALESCE(d.category,'') NOT LIKE 'Ketetapan%' AND COALESCE(d.category,'') NOT LIKE 'Peraturan%' ORDER BY d.updated_at DESC LIMIT 6`);
    }

    return {
      answer: `**Laporan Kesiapan Audit Dokumen Mutu:**\n• Belum memiliki **Tanggal Pengesahan**: **${noDate.total}** dokumen\n• Belum memiliki **File Word (.docx)**: **${noWord.total}** dokumen\n• Berstatus **Perlu direview**: **${dueCnt.total}** dokumen${sample.length ? `\n\nMenampilkan ${sample.length} contoh dokumen terkait:` : '\n\nKlik saran di bawah untuk melihat daftar dokumennya.'}`,
      documents: sample.map(mapDocCard),
      actions: [{label: 'Buka Sertifikasi', tab: 'documents', category: 'Sertifikasi'}, {label: 'Buka Peta Dokumen', tab: 'map'}],
      suggestions: ['Dokumen belum ada tanggal pengesahan', 'Dokumen belum punya Word', 'Dokumen perlu direview']
    };
  }

  // 4. Super user: Pengguna Aktif & Aktivitas Terakhir
  if (isAdmin && /\b(pengguna|user|akun aktif|siapa saja)\b/.test(lower)) {
    const users = await query("SELECT u.full_name, u.username, u.bidang, r.name role FROM users u JOIN roles r ON r.id=u.role_id WHERE u.is_active=1 ORDER BY r.id, u.full_name LIMIT 20");
    const lines = users.map((u, i) => `${i + 1}. **${u.full_name}** (\`${u.username}\`) — ${u.role}${u.bidang ? ` · ${u.bidang}` : ''}`).join('\n');
    return {
      answer: `**Daftar Pengguna Aktif (${users.length} akun):**\n${lines}`,
      documents: [],
      actions: [{label: 'Buka Kelola Pengguna', tab: 'users'}],
      suggestions: ['Aktivitas terakhir sistem', 'Statistik dokumen']
    };
  }
  if (isAdmin && /\b(aktivitas|audit log|log sistem)\b/.test(lower)) {
    const logs = await query("SELECT a.action, a.created_at, u.full_name FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_id ORDER BY a.created_at DESC LIMIT 8").catch(() => []);
    const lines = logs.map(l => `• **${l.action}** oleh ${l.full_name || 'Sistem'} (${String(l.created_at).slice(0, 16)})`).join('\n');
    return {
      answer: logs.length ? `**8 Aktivitas Terakhir di Sistem:**\n${lines}` : 'Belum ada catatan aktivitas terbaru.',
      documents: [],
      actions: [{label: 'Buka Histori Aktivitas', tab: 'audit'}],
      suggestions: ['Siapa saja pengguna aktif?', 'Statistik dokumen']
    };
  }

  // 5. Statistik Keseluruhan Web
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
      actions: [{label: 'Buka Dashboard', tab: 'dashboard'}, {label: 'Buka Daftar Riwayat', tab: 'history'}],
      suggestions: ['Cek kesiapan audit', 'Dokumen perlu direview', 'Daftar peraturan KAN', 'Info Form Zoho']
    };
  }

  // 6. Status Review Tahunan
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
      actions: [{label: 'Buka Sertifikasi', tab: 'documents', category: 'Sertifikasi'}],
      suggestions: ['Cek kesiapan audit', 'Statistik dokumen', 'Riwayat perubahan terbaru']
    };
  }

  // 7. Riwayat Perubahan Terbaru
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
      actions: [{label: 'Buka Daftar Riwayat', tab: 'history'}],
      suggestions: ['Statistik dokumen', 'Dokumen perlu direview', 'Cari prosedur BMK']
    };
  }

  // 8. Info & Pencarian Entri Form Zoho
  if (/\b(zoho|entri|formulir online)\b/.test(lower) || (/\bform\b/.test(lower) && !/\bfr\.ups\b/i.test(lower))) {
    const searchTokens = cleanTokens(q).filter(t => !['zoho', 'entri', 'form', 'formulir', 'online', 'atas', 'nama'].includes(t));
    if (searchTokens.length > 0) {
      const term = `%${searchTokens.join('%')}%`;
      const hits = await query(`
        SELECT e.received_at, e.payload_json, f.title formTitle
        FROM v2_zoho_entries e JOIN v2_zoho_forms f ON f.slug=e.form_slug
        WHERE e.payload_json LIKE ?
        ORDER BY e.received_at DESC LIMIT 6
      `, [term]).catch(() => []);
      if (hits.length) {
        const lines = hits.map((h, i) => {
          let preview = '';
          try {
            const obj = JSON.parse(h.payload_json);
            preview = Object.entries(obj).slice(0, 2).map(([k, v]) => `${k}: ${String(v ?? '').slice(0, 40)}`).join(' · ');
          } catch {}
          return `${i + 1}. **${h.formTitle}** (${String(h.received_at).slice(0, 16)})\n   ${preview}`;
        }).join('\n');
        return {
          answer: `Ditemukan **${hits.length} entri Zoho** yang cocok dengan **"${searchTokens.join(' ')}"**:\n${lines}`,
          documents: [],
          actions: [{label: 'Buka Menu Form', tab: 'forms'}],
          suggestions: ['Info Form Zoho', 'Statistik dokumen']
        };
      }
    }
    const forms = await query(`
      SELECT f.title, (SELECT COUNT(*) FROM v2_zoho_entries e WHERE e.form_slug=f.slug) entries
      FROM v2_zoho_forms f ORDER BY f.sort_order, f.title
    `).catch(() => []);
    if (forms.length) {
      const lines = forms.map((f, i) => `${i + 1}. **${f.title}** — ${f.entries} entri`).join('\n');
      return {
        answer: `**Daftar Form Zoho Realtime di EDMS (${forms.length} form):**\n${lines}\n\nAnda juga bisa ketik *"cari entri Zoho [nama/kata kunci]"* untuk mencari langsung di isi jawaban.`,
        documents: [],
        actions: [{label: 'Buka Menu Form', tab: 'forms'}],
        suggestions: ['Statistik dokumen', 'Dokumen perlu direview']
      };
    }
  }

  // 9. Pencarian Dokumen (dengan Sinonim PLN)
  const rawTokens = cleanTokens(q);
  if (!rawTokens.length) {
    return {
      answer: 'Silakan ketik kata kunci dokumen, nomor mutu (`PR.UPS` / `FR.UPS`), bidang (`BMK`, `BMA`, `BST`, `MM`), atau lembaga (`KAN`, `DJK`, `BNSP`).',
      documents: [],
      actions: [{label: 'Buka Sertifikasi', tab: 'documents', category: 'Sertifikasi'}],
      suggestions: ['Cari prosedur BMK', 'Daftar peraturan KAN', 'Cek kesiapan audit', 'Statistik dokumen']
    };
  }

  const clauses = [];
  const args = [];
  for (const t of rawTokens.slice(0, 6)) {
    const syn = SYNONYMS[t];
    if (syn) {
      clauses.push('(d.code LIKE ? OR d.title LIKE ? OR d.department LIKE ? OR d.category LIKE ? OR d.kind LIKE ? OR d.title LIKE ? OR d.kind LIKE ? OR d.category LIKE ?)');
      const pat = `%${t}%`, patSyn = `%${syn}%`;
      args.push(pat, pat, pat, pat, pat, patSyn, patSyn, patSyn);
    } else {
      clauses.push('(d.code LIKE ? OR d.title LIKE ? OR d.department LIKE ? OR d.category LIKE ? OR d.kind LIKE ?)');
      const pat = `%${t}%`;
      args.push(pat, pat, pat, pat, pat);
    }
  }

  const whereAnd = clauses.join(' AND ');
  let matched = await query(`${DOC_SELECT} AND ${whereAnd} ORDER BY d.updated_at DESC LIMIT 8`, args);
  let totalFound = matched.length;

  if (matched.length > 0) {
    const [cnt] = await query(`SELECT COUNT(*) total FROM v2_documents d WHERE d.status='Aktif' AND ${whereAnd}`, args);
    totalFound = Number(cnt.total);
  } else if (rawTokens.length > 1) {
    const whereOr = clauses.join(' OR ');
    matched = await query(`${DOC_SELECT} AND (${whereOr}) ORDER BY d.updated_at DESC LIMIT 8`, args);
    const [cnt] = await query(`SELECT COUNT(*) total FROM v2_documents d WHERE d.status='Aktif' AND (${whereOr})`, args);
    totalFound = Number(cnt.total);
  }

  if (matched.length > 0) {
    return {
      answer: `Ditemukan **${totalFound} dokumen** untuk pencarian **"${q}"**. Menampilkan ${matched.length} hasil teratas — klik **Lihat** untuk langsung membuka dokumen:`,
      documents: matched.map(mapDocCard),
      actions: [],
      suggestions: ['Cek kesiapan audit', 'Dokumen perlu direview', 'Statistik dokumen', 'Daftar peraturan KAN']
    };
  }

  return {
    answer: `Maaf, tidak ditemukan dokumen yang cocok dengan **"${q}"**. Coba kata kunci yang lebih singkat (misal \`PR.UPS\`, \`BMK\`, \`BMA\`, \`BST\`, \`KAN\`, \`DJK\`, atau \`BNSP\`).`,
    documents: [],
    actions: [{label: 'Buka Sertifikasi', tab: 'documents', category: 'Sertifikasi'}, {label: 'Peraturan / Lembaga', tab: 'documents', category: 'Peraturan/Lembaga'}],
    suggestions: ['Statistik dokumen', 'Cek kesiapan audit', 'Daftar peraturan KAN', 'Panduan aplikasi']
  };
}
