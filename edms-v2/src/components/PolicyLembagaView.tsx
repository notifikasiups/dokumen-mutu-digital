'use client';
import {useEffect, useRef, useState} from 'react';
import w from '../app/workspace.module.css';
import {IconDownload, IconEditor, IconPlus, IconRefresh, IconSearch} from './Icons';

type PolicyDoc = {
  id: string;
  code: string;
  title: string;
  department: string;
  activeVersion: number;
  lockVersion: number;
  updatedAt: string;
  formats: string;
  canEdit: boolean;
  folderPath?: string;
};

const LEMBAGA_LIST = ['KAN', 'DJK', 'BNSP'] as const;

function fmtDate(value: string) {
  try {
    return new Intl.DateTimeFormat('id-ID', {dateStyle: 'medium', timeStyle: 'short'}).format(new Date(String(value).replace(' ', 'T')));
  } catch {
    return value;
  }
}

export function PolicyLembagaView({
  menu,
  canUpload,
  userDepartment,
  onOpen
}: {
  menu: 'Ketetapan' | 'Peraturan';
  canUpload: boolean;
  userDepartment?: string;
  onOpen: (id: string) => void;
}) {
  const [lembaga, setLembaga] = useState<(typeof LEMBAGA_LIST)[number]>('KAN');
  const [uploadLembaga, setUploadLembaga] = useState<(typeof LEMBAGA_LIST)[number]>('KAN');
  const [search, setSearch] = useState('');
  const [sortMode, setSortMode] = useState<'custom' | 'title' | 'newest'>('custom');
  const [docs, setDocs] = useState<PolicyDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [editing, setEditing] = useState<PolicyDoc | null>(null);
  const [adding, setAdding] = useState(false);
  const rowUploadRef = useRef<HTMLInputElement>(null);
  const [uploadTarget, setUploadTarget] = useState<PolicyDoc | null>(null);

  const scopePath = `${menu}/Lembaga/${lembaga}`;

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams({category: scopePath, limit: '200'});
      if (search.trim()) qs.set('search', search.trim());
      const r = await fetch(`/api/v2/documents?${qs.toString()}`);
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Gagal memuat daftar dokumen');
      setDocs(d.documents || []);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, [menu, lembaga]);

  async function waitJob(jobId: string): Promise<string | null> {
    for (let i = 0; i < 60; i++) {
      await new Promise(res => setTimeout(res, 500));
      const r = await fetch(`/api/v2/jobs/${jobId}`);
      if (!r.ok) continue;
      const j = await r.json();
      if (j.state === 'failed') throw new Error(j.error || j.items?.[0]?.error || 'Proses upload gagal di server');
      if (j.state === 'done' || j.state === 'partial') {
        const docId = j.items?.find((it: any) => it.documentId)?.documentId || null;
        if (!docId && j.items?.[0]?.error) throw new Error(j.items[0].error);
        return docId;
      }
    }
    return null;
  }

  async function uploadPair(pdfFile: File, wordFile: File, targetLembaga: (typeof LEMBAGA_LIST)[number], customTitle?: string, customCode?: string) {
    setBusy(true);
    setError('');
    setNotice('');
    const targetScope = `${menu}/Lembaga/${targetLembaga}`;
    try {
      const pdfMeta: any = {
        title: customTitle || pdfFile.name.replace(/\.[^.]+$/, ''),
        code: customCode || undefined,
        department: userDepartment || 'Semua Bidang',
        kind: 'Manual Mutu',
        policySection: `${menu}/Lembaga`,
        category: targetScope,
        revision: '00',
        summary: `Unggah baru pada ${targetScope}`
      };
      const first = await uploadSingle(pdfFile, pdfMeta);
      const docId = first?.jobId ? await waitJob(first.jobId) : (first?.documentId || first?.document?.id);
      if (docId) {
        const second = await uploadSingle(wordFile, {
          documentId: docId,
          mode: 'attach',
          expectedVersion: 1,
          expectedLockVersion: 0,
          revision: '00',
          summary: `Format pendamping Word (${wordFile.name})`
        });
        if (second?.jobId) await waitJob(second.jobId);
      }
      setNotice(`Dokumen PDF + Word berhasil diunggah ke ${targetScope}.`);
      setAdding(false);
      if (targetLembaga !== lembaga) setLembaga(targetLembaga);
      else await load();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function uploadSingle(file: File, metadata: any) {
    const startRes = await fetch('/api/v2/uploads', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({name: file.name, size: file.size, metadata})
    });
    const session = await startRes.json();
    if (!startRes.ok) throw new Error(session.error || 'Gagal memulai upload');

    for (let n = 0; n < session.parts; n++) {
      const partRes = await fetch(`/api/v2/uploads/${session.id}/part?number=${n}`, {
        method: 'PUT',
        headers: {'Content-Type': 'application/octet-stream'},
        body: file.slice(n * session.chunkSize, Math.min(file.size, (n + 1) * session.chunkSize))
      });
      if (!partRes.ok) throw new Error('Gagal mengirim potongan file');
    }

    const compRes = await fetch(`/api/v2/uploads/${session.id}/complete`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: '{}'
    });
    const comp = await compRes.json();
    if (!compRes.ok) throw new Error(comp.error || 'Gagal menyelesaikan upload');
    return comp;
  }

  async function uploadFile(file: File, targetDoc: PolicyDoc | null, customTitle?: string, customCode?: string) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const metadata: any = targetDoc
        ? {
            documentId: targetDoc.id,
            expectedVersion: targetDoc.activeVersion,
            expectedLockVersion: targetDoc.lockVersion,
            title: targetDoc.title,
            mode: 'update',
            revision: '00',
            summary: `Pembaruan file terbaru (${file.name})`
          }
        : {
            title: customTitle || file.name.replace(/\.[^.]+$/, ''),
            code: customCode || undefined,
            department: userDepartment || 'Semua Bidang',
            kind: 'Manual Mutu',
            policySection: `${menu}/Lembaga`,
            category: scopePath,
            revision: '00',
            summary: `Unggah baru pada ${scopePath}`
          };
      await uploadSingle(file, metadata);
      setNotice(targetDoc ? `Dokumen "${targetDoc.title}" diperbarui dengan file terbaru.` : `Dokumen baru berhasil diunggah ke ${scopePath}.`);
      setAdding(false);
      await load();
      setTimeout(() => void load(), 1500);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
      setUploadTarget(null);
    }
  }

  async function moveOrder(index: number, delta: -1 | 1) {
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= displayedDocs.length) return;
    const reordered = [...displayedDocs];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(nextIdx, 0, moved);
    setDocs(reordered);
    setSortMode('custom');
    setBusy(true);
    setError('');
    try {
      const r = await fetch('/api/v2/documents/reorder', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({orderedIds: reordered.map(d => d.id)})
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Gagal menyimpan urutan');
    } catch (err: any) {
      setError(err.message);
      await load();
    } finally {
      setBusy(false);
    }
  }

  const displayedDocs = sortMode === 'title'
    ? [...docs].sort((a, b) => a.title.localeCompare(b.title, 'id', {numeric: true, sensitivity: 'base'}))
    : sortMode === 'newest'
      ? [...docs].sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
      : docs;

  async function deleteDoc(doc: PolicyDoc) {
    if (!window.confirm(`Hapus dokumen "${doc.title}" dari ${menu} / Lembaga?`)) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const r = await fetch('/api/v2/document-actions', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          action: 'trash',
          reason: `Hapus dokumen pada ${scopePath}`,
          documents: [{id: doc.id, lockVersion: doc.lockVersion, expectedVersion: doc.activeVersion}]
        })
      });
      const d = await r.json();
      if (!r.ok || !d.results?.[0]?.ok) throw new Error(d.results?.[0]?.error || d.error || 'Gagal menghapus dokumen');
      setNotice(`Dokumen "${doc.title}" berhasil dihapus.`);
      await load();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function saveEdit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editing) return;
    const f = new FormData(e.currentTarget);
    const title = String(f.get('title') || '').trim();
    const code = String(f.get('code') || '').trim();
    if (!title) return;
    setBusy(true);
    setError('');
    try {
      const r = await fetch('/api/v2/document-actions', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          action: 'metadata',
          title,
          ...(code ? {code} : {}),
          reason: 'Koreksi judul / nomor surat pada ' + scopePath,
          documents: [{id: editing.id, lockVersion: editing.lockVersion, expectedVersion: editing.activeVersion}]
        })
      });
      const d = await r.json();
      if (!r.ok || !d.results?.[0]?.ok) throw new Error(d.results?.[0]?.error || d.error || 'Gagal menyimpan perubahan');
      setEditing(null);
      setNotice('Judul dan nomor surat berhasil diperbarui.');
      await load();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className={w.pageHead}>
        <div>
          <h1>{menu} / Lembaga</h1>
          <p>Pilih lembaga (KAN, DJK, BNSP) untuk melihat, mengunggah, memperbarui, atau mengoreksi judul dan nomor surat.</p>
        </div>
        <button type="button" className={w.secondary} onClick={load} disabled={loading || busy}>
          <IconRefresh size={15} />Muat ulang
        </button>
      </div>

      {error && <div role="alert" className={w.error}>{error}</div>}
      {notice && <div role="status" className={w.notice}>{notice}</div>}

      <input
        ref={rowUploadRef}
        type="file"
        accept=".pdf,.docx,.xlsx"
        style={{display: 'none'}}
        onChange={e => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f && uploadTarget) void uploadFile(f, uploadTarget);
        }}
      />

      <section className={w.panel}>
        <div style={{display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 16, paddingBottom: 14, borderBottom: '1px solid var(--line)'}}>
          <div style={{display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap'}}>
            <label style={{display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 650, color: 'var(--pln-deep)'}}>
              Lembaga:
              <select value={lembaga} onChange={e => setLembaga(e.target.value as any)} style={{minWidth: 150, fontWeight: 650}}>
                {LEMBAGA_LIST.map(l => <option key={l} value={l}>{l}</option>)}
              </select>
            </label>
          </div>

          <div style={{display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap'}}>
            <label style={{display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 600, color: 'var(--muted)'}}>
              Urutkan:
              <select value={sortMode} onChange={e => setSortMode(e.target.value as any)} style={{minWidth: 130}}>
                <option value="custom">Urutan Kustom</option>
                <option value="title">Judul A–Z</option>
                <option value="newest">Terbaru</option>
              </select>
            </label>
            <form onSubmit={e => { e.preventDefault(); void load(); }} style={{display: 'inline-flex', gap: 6}}>
              <input
                type="search"
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Cari judul / nomor surat…"
                style={{width: 210}}
              />
              <button type="submit" className={w.secondary}><IconSearch size={14} /></button>
            </form>
            {canUpload && (
              <button type="button" className={w.primary} onClick={() => { setUploadLembaga(lembaga); setAdding(v => !v); }} disabled={busy}>
                <IconPlus size={15} />Tambah
              </button>
            )}
          </div>
        </div>

        {adding && (
          <form
            className={w.form}
            style={{padding: 16, marginBottom: 16, border: '1px solid var(--brand-border)', borderRadius: 10, background: 'var(--brand-soft)'}}
            onSubmit={e => {
              e.preventDefault();
              const fd = new FormData(e.currentTarget);
              const pdfFile = fd.get('pdfFile') as File | null;
              const wordFile = fd.get('wordFile') as File | null;
              if (!pdfFile || !pdfFile.size || !wordFile || !wordFile.size) {
                setError('Wajib memilih kedua file: 1 file PDF dan 1 file Word (.docx).');
                return;
              }
              void uploadPair(pdfFile, wordFile, uploadLembaga, String(fd.get('title') || '').trim(), String(fd.get('code') || '').trim());
            }}
          >
            <h3 style={{fontSize: 14, color: 'var(--pln-deep)'}}>Tambah Dokumen Baru — {uploadLembaga}</h3>
            <div className={w.formGrid}>
              <label>Judul Dokumen<input name="title" maxLength={500} placeholder="Opsional (otomatis dari nama file)" /></label>
              <label>Nomor Surat<input name="code" maxLength={160} placeholder={`Contoh: 001/${uploadLembaga}/2026`} /></label>
            </div>
            <div style={{display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12}}>
              <label>Lembaga Tujuan
                <select value={uploadLembaga} onChange={e => setUploadLembaga(e.target.value as any)}>
                  {LEMBAGA_LIST.map(l => <option key={l} value={l}>{l}</option>)}
                </select>
              </label>
              <label>File PDF (Wajib)<input type="file" name="pdfFile" accept=".pdf,application/pdf" required /></label>
              <label>File Word .docx (Wajib)<input type="file" name="wordFile" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" required /></label>
            </div>
            <div className={w.actions}>
              <button type="submit" className={w.primary} disabled={busy}>{busy ? 'Mengunggah…' : 'Upload Sekarang'}</button>
              <button type="button" className={w.secondary} onClick={() => setAdding(false)}>Batal</button>
            </div>
          </form>
        )}

        {editing && (
          <form onSubmit={saveEdit} className={w.form} style={{padding: 16, marginBottom: 16, border: '1px solid var(--brand-border)', borderRadius: 10, background: 'var(--brand-soft)'}}>
            <h3 style={{fontSize: 14, color: 'var(--pln-deep)'}}>Edit Judul &amp; Nomor Surat</h3>
            <div className={w.formGrid}>
              <label>Judul Dokumen<input name="title" required maxLength={500} defaultValue={editing.title} /></label>
              <label>Nomor Surat<input name="code" maxLength={160} defaultValue={editing.code} /></label>
            </div>
            <div className={w.actions}>
              <button type="submit" className={w.primary} disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan'}</button>
              <button type="button" className={w.secondary} onClick={() => setEditing(null)}>Batal</button>
            </div>
          </form>
        )}

        <div style={{border: '1px solid var(--line)', borderRadius: 10, overflow: 'hidden'}}>
          <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 14px', background: '#F7FBFD', borderBottom: '1px solid var(--line)', fontSize: 13, fontWeight: 680, color: 'var(--pln-deep)'}}>
            <span>Daftar {menu} · {lembaga} ({docs.length} dokumen)</span>
            <span style={{fontSize: 11.5, fontWeight: 500, color: 'var(--muted)'}}>Scroll ke bawah jika data lebih dari 10</span>
          </div>

          {loading ? (
            <p role="status" className={w.empty}>Memuat daftar {lembaga}…</p>
          ) : !docs.length ? (
            <p className={w.empty}>Belum ada dokumen pada {lembaga}. Klik &ldquo;Tambah di {lembaga}&rdquo; untuk mengunggah.</p>
          ) : (
              <div style={{maxHeight: 520, overflowY: 'auto'}}>
                <table style={{width: '100%', borderCollapse: 'collapse', fontSize: 13}}>
                  <thead>
                    <tr>
                      <th style={{width: 40, textAlign: 'center'}}>No</th>
                      <th>Judul &amp; Terakhir Upload</th>
                      <th>Nomor Surat</th>
                      <th>Versi Word / Format</th>
                      <th style={{textAlign: 'right'}}>Tindakan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {displayedDocs.map((doc, idx) => {
                      const hasWord = (doc.formats || '').toLowerCase().includes('docx');
                      return (
                        <tr key={doc.id}>
                          <td style={{textAlign: 'center', whiteSpace: 'nowrap'}}>
                            <div style={{display: 'inline-flex', alignItems: 'center', gap: 4}}>
                              {doc.canEdit && !search.trim() && (
                                <span style={{display: 'inline-flex', flexDirection: 'column', gap: 1}}>
                                  <button type="button" title="Geser ke atas" aria-label={`Geser ${doc.title} ke atas`} disabled={busy || idx === 0} onClick={() => void moveOrder(idx, -1)} style={{border: '1px solid var(--line)', background: '#fff', borderRadius: 3, padding: '0 4px', fontSize: 9, lineHeight: '13px', cursor: idx === 0 ? 'default' : 'pointer', opacity: idx === 0 ? 0.35 : 1}}>▲</button>
                                  <button type="button" title="Geser ke bawah" aria-label={`Geser ${doc.title} ke bawah`} disabled={busy || idx === displayedDocs.length - 1} onClick={() => void moveOrder(idx, 1)} style={{border: '1px solid var(--line)', background: '#fff', borderRadius: 3, padding: '0 4px', fontSize: 9, lineHeight: '13px', cursor: idx === displayedDocs.length - 1 ? 'default' : 'pointer', opacity: idx === displayedDocs.length - 1 ? 0.35 : 1}}>▼</button>
                                </span>
                              )}
                              <span>{idx + 1}</span>
                            </div>
                          </td>
                          <td>
                            <button type="button" className={w.docTitle} onClick={() => onOpen(doc.id)}>{doc.title}</button>
                            <span className={w.subline}>Terakhir upload: {fmtDate(doc.updatedAt)}</span>
                          </td>
                          <td className={w.nowrap}>{/^DOC-[a-f0-9]{8}$/i.test(doc.code) ? 'Belum tercatat' : doc.code}</td>
                          <td>
                            <button type="button" className={w.secondary} style={{minHeight: 30, padding: '4px 10px', fontSize: 12}} onClick={() => onOpen(doc.id)}>
                              <IconDownload size={14} />{hasWord ? 'Versi Word' : 'Buka PDF'}
                            </button>
                          </td>
                          <td style={{textAlign: 'right'}}>
                            <div className={w.actions} style={{justifyContent: 'flex-end'}}>
                              {doc.canEdit && (
                                <button
                                  type="button"
                                  className={w.primary}
                                  style={{minHeight: 30, padding: '4px 10px', fontSize: 12}}
                                  disabled={busy}
                                  onClick={() => { setUploadTarget(doc); rowUploadRef.current?.click(); }}
                                >
                                  Upload
                                </button>
                              )}
                              {doc.canEdit && (
                                <button
                                  type="button"
                                  className={w.secondary}
                                  style={{minHeight: 30, padding: '4px 10px', fontSize: 12}}
                                  disabled={busy}
                                  onClick={() => setEditing(doc)}
                                >
                                  <IconEditor size={14} />Edit
                                </button>
                              )}
                              {doc.canEdit && (
                                <button
                                  type="button"
                                  className={w.danger}
                                  style={{minHeight: 30, padding: '4px 10px', fontSize: 12}}
                                  disabled={busy}
                                  onClick={() => void deleteDoc(doc)}
                                >
                                  Hapus
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
          )}
        </div>
      </section>
    </>
  );
}
