'use client';
import {useEffect, useState} from 'react';
import w from '../app/workspace.module.css';
import {IconDownload, IconRefresh, IconSearch} from './Icons';

type HistoryItem = {
  id: string;
  documentId: string;
  version: number;
  revision: string;
  createdAt: string;
  year: number;
  department: string;
  code: string;
  title: string;
  pages: string;
  beforeText: string;
  afterText: string;
  note: string;
  actorName: string;
};

function fmtDateDot(value: string) {
  try {
    const d = new Date(String(value).replace(' ', 'T'));
    return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`;
  } catch {
    return value;
  }
}

export function RevisionHistory({canEdit, onOpen}: {canEdit: boolean; onOpen: (docId: string) => void}) {
  const [items, setItems] = useState<HistoryItem[]>([]);
  const [departments, setDepartments] = useState<string[]>([]);
  const [years, setYears] = useState<number[]>([]);
  const [department, setDepartment] = useState('');
  const [year, setYear] = useState('');
  const [sort, setSort] = useState('date');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<HistoryItem | null>(null);
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);

  const selectedIds = items.filter(it => selected[it.id]).map(it => it.id);
  const allSelected = items.length > 0 && selectedIds.length === items.length;

  async function deleteHistory(mode: 'selected' | 'all') {
    const msg = mode === 'all'
      ? `Hapus SEMUA (${items.length}) baris dari Daftar Riwayat? Dokumen aktif dan file asli tidak ikut terhapus.`
      : `Hapus ${selectedIds.length} baris terpilih dari Daftar Riwayat? Dokumen aktif dan file asli tidak ikut terhapus.`;
    if (!window.confirm(msg)) return;
    setBusy(true);
    setError('');
    try {
      const r = await fetch('/api/v2/revision-history/delete', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({mode, ids: mode === 'selected' ? selectedIds : []})
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Gagal menghapus riwayat');
      setSelected({});
      await load();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const queryString = () => {
    const p = new URLSearchParams();
    if (department) p.set('department', department);
    if (year) p.set('year', year);
    if (sort) p.set('sort', sort);
    if (search.trim()) p.set('search', search.trim());
    return p.toString();
  };

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const r = await fetch('/api/v2/revision-history?' + queryString());
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Gagal memuat daftar riwayat');
      setItems(d.items || []);
      setDepartments(d.departments || []);
      setYears(d.years || []);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, [department, year, sort]);

  async function saveEdit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editing) return;
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError('');
    try {
      const r = await fetch('/api/v2/revision-history/' + editing.id, {
        method: 'PATCH',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          pages: String(f.get('pages') || '-'),
          beforeText: String(f.get('beforeText') || '-'),
          afterText: String(f.get('afterText') || '-'),
          note: String(f.get('note') || '')
        })
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Gagal menyimpan catatan riwayat');
      setEditing(null);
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
          <h1>Daftar Riwayat Perubahan Dokumen</h1>
          <p>Rekap otomatis seluruh perubahan dokumen mutu lintas bidang dalam format tabel resmi siap audit &amp; unduh Excel.</p>
        </div>
        <div className={w.actions}>
          <a className={w.primary} href={'/api/v2/revision-history?' + queryString() + '&export=csv'}>
            <IconDownload size={15} />Download Excel (CSV)
          </a>
          <button type="button" className={w.secondary} onClick={load} disabled={loading}>
            <IconRefresh size={15} />Muat ulang
          </button>
        </div>
      </div>

      {error && <div role="alert" className={w.error}>{error}</div>}

      <section className={w.panel}>
        <form
          onSubmit={e => { e.preventDefault(); void load(); }}
          style={{display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'flex-end', marginBottom: 16}}
        >
          <label style={{display: 'grid', gap: 4, flex: '1 1 220px', fontSize: 12, fontWeight: 600}}>
            Cari Dokumen / Perubahan
            <input
              type="search"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Nomor dokumen, judul, atau uraian…"
            />
          </label>
          <label style={{display: 'grid', gap: 4, minWidth: 180, fontSize: 12, fontWeight: 600}}>
            Filter Bidang
            <select value={department} onChange={e => setDepartment(e.target.value)}>
              <option value="">Semua bidang</option>
              {departments.map(d => <option key={d} value={d}>{d}</option>)}
            </select>
          </label>
          <label style={{display: 'grid', gap: 4, minWidth: 120, fontSize: 12, fontWeight: 600}}>
            Filter Tahun
            <select value={year} onChange={e => setYear(e.target.value)}>
              <option value="">Semua tahun</option>
              {years.map(y => <option key={y} value={String(y)}>{y}</option>)}
            </select>
          </label>
          <label style={{display: 'grid', gap: 4, minWidth: 160, fontSize: 12, fontWeight: 600}}>
            Urutkan
            <select value={sort} onChange={e => setSort(e.target.value)}>
              <option value="date">Terbaru</option>
              <option value="department">By Bidang</option>
              <option value="year">By Tahun &amp; Bidang</option>
            </select>
          </label>
          <button type="submit" className={w.secondary}><IconSearch size={15} />Cari</button>
        </form>

        {editing && (
          <form onSubmit={saveEdit} className={w.form} style={{padding: 16, marginBottom: 16, border: '1px solid var(--brand-border)', borderRadius: 10, background: 'var(--brand-soft)'}}>
            <h3 style={{fontSize: 14, color: 'var(--pln-deep)'}}>Edit Detail Riwayat · {editing.code} (Revisi {editing.revision})</h3>
            <div className={w.formGrid}>
              <label>Halaman / Lokasi<input name="pages" defaultValue={editing.pages} maxLength={120} placeholder="Contoh: 5, 6, 7" /></label>
              <label>Keterangan<input name="note" defaultValue={editing.note} maxLength={1000} placeholder="Opsional" /></label>
            </div>
            <div className={w.formGrid}>
              <label>Perubahan — Sebelum<textarea name="beforeText" rows={3} defaultValue={editing.beforeText} maxLength={4000} /></label>
              <label>Perubahan — Sesudah<textarea name="afterText" rows={3} defaultValue={editing.afterText} maxLength={4000} /></label>
            </div>
            <div className={w.actions}>
              <button type="submit" className={w.primary} disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan Catatan'}</button>
              <button type="button" className={w.secondary} onClick={() => setEditing(null)}>Batal</button>
            </div>
          </form>
        )}

        {canEdit && items.length > 0 && (
          <div style={{display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 12, padding: '8px 12px', borderRadius: 8, background: 'var(--surface-subtle)', border: '1px solid var(--line)'}}>
            <span style={{fontSize: 12.5, color: 'var(--ink-secondary)'}}>
              {selectedIds.length > 0 ? `${selectedIds.length} dari ${items.length} baris dipilih` : `Total ${items.length} baris riwayat`}
            </span>
            <div className={w.actions}>
              <button type="button" className={w.danger} disabled={busy || selectedIds.length === 0} onClick={() => void deleteHistory('selected')}>
                Hapus Terpilih ({selectedIds.length})
              </button>
              <button type="button" className={w.danger} disabled={busy} onClick={() => void deleteHistory('all')}>
                Hapus Semua Riwayat
              </button>
            </div>
          </div>
        )}

        {loading ? (
          <p role="status" className={w.empty}>Memuat daftar riwayat perubahan…</p>
        ) : !items.length ? (
          <p className={w.empty}>Belum ada data riwayat perubahan yang sesuai filter.</p>
        ) : (
          <div className={w.tableScroll} style={{maxHeight: '62vh', overflow: 'auto', position: 'relative'}}>
            <table style={{width: '100%', borderCollapse: 'separate', borderSpacing: 0, fontSize: 12.5}}>
              <thead style={{position: 'sticky', top: 0, zIndex: 3}}>
                <tr>
                  {canEdit && (
                    <th rowSpan={2} style={{textAlign: 'center', width: 36, background: 'var(--surface-subtle)', borderRight: '1px solid var(--line)', borderBottom: '1px solid var(--line)'}}>
                      <input
                        type="checkbox"
                        aria-label="Pilih semua riwayat"
                        checked={allSelected}
                        onChange={e => {
                          if (e.target.checked) {
                            const next: Record<string, boolean> = {};
                            items.forEach(it => { next[it.id] = true; });
                            setSelected(next);
                          } else {
                            setSelected({});
                          }
                        }}
                      />
                    </th>
                  )}
                  <th rowSpan={2} style={{textAlign: 'center', width: 40, background: 'var(--surface-subtle)', borderRight: '1px solid var(--line)', borderBottom: '1px solid var(--line)'}}>No</th>
                  <th rowSpan={2} style={{whiteSpace: 'nowrap', background: 'var(--surface-subtle)', borderRight: '1px solid var(--line)', borderBottom: '1px solid var(--line)'}}>Tanggal Perubahan</th>
                  <th rowSpan={2} style={{minWidth: 130, background: 'var(--surface-subtle)', borderRight: '1px solid var(--line)', borderBottom: '1px solid var(--line)'}}>Bidang</th>
                  <th rowSpan={2} style={{background: 'var(--surface-subtle)', borderRight: '1px solid var(--line)', borderBottom: '1px solid var(--line)'}}>Halaman</th>
                  <th rowSpan={2} style={{minWidth: 150, background: 'var(--surface-subtle)', borderRight: '1px solid var(--line)', borderBottom: '1px solid var(--line)'}}>No Dokumen</th>
                  <th rowSpan={2} style={{textAlign: 'center', background: 'var(--surface-subtle)', borderRight: '1px solid var(--line)', borderBottom: '1px solid var(--line)'}}>Revisi</th>
                  <th colSpan={2} style={{textAlign: 'center', background: 'var(--surface-subtle)', borderRight: '1px solid var(--line)', borderBottom: '1px solid var(--line)'}}>Perubahan</th>
                  <th rowSpan={2} style={{minWidth: 100, background: 'var(--surface-subtle)', borderRight: '1px solid var(--line)', borderBottom: '1px solid var(--line)'}}>Keterangan</th>
                  {canEdit && (
                    <th rowSpan={2} style={{position: 'sticky', right: 0, zIndex: 4, background: 'var(--surface-subtle)', borderLeft: '1px solid var(--line)', borderBottom: '1px solid var(--line)', boxShadow: '-4px 0 8px rgba(15, 23, 42, 0.06)'}}>Aksi</th>
                  )}
                </tr>
                <tr>
                  <th style={{minWidth: 150, background: 'var(--surface-subtle)', borderRight: '1px solid var(--line)', borderBottom: '1px solid var(--line)'}}>Sebelum</th>
                  <th style={{minWidth: 170, background: 'var(--surface-subtle)', borderRight: '1px solid var(--line)', borderBottom: '1px solid var(--line)'}}>Sesudah</th>
                </tr>
              </thead>
              <tbody>
                {items.map((it, idx) => (
                  <tr key={it.id}>
                    {canEdit && (
                      <td style={{textAlign: 'center'}}>
                        <input
                          type="checkbox"
                          aria-label={'Pilih riwayat ' + it.code}
                          checked={!!selected[it.id]}
                          onChange={e => setSelected(prev => ({...prev, [it.id]: e.target.checked}))}
                        />
                      </td>
                    )}
                    <td style={{textAlign: 'center'}}>{idx + 1}</td>
                    <td className={w.nowrap}>{fmtDateDot(it.createdAt)}</td>
                    <td>{it.department}</td>
                    <td>{it.pages}</td>
                    <td>
                      <button type="button" className={w.docTitle} style={{fontSize: 12.5}} onClick={() => onOpen(it.documentId)}>
                        {it.code}
                      </button>
                      <span className={w.subline}>{it.title}</span>
                    </td>
                    <td style={{textAlign: 'center'}}>{it.revision}</td>
                    <td style={{whiteSpace: 'pre-wrap'}}>{it.beforeText}</td>
                    <td style={{whiteSpace: 'pre-wrap'}}>{it.afterText}</td>
                    <td>{it.note || '-'}</td>
                    {canEdit && (
                      <td style={{position: 'sticky', right: 0, zIndex: 1, background: '#fff', borderLeft: '1px solid var(--line)', boxShadow: '-4px 0 8px rgba(15, 23, 42, 0.06)'}}>
                        <button type="button" className={w.secondary} style={{minHeight: 28, padding: '3px 8px', fontSize: 11.5}} onClick={() => setEditing(it)}>
                          Edit
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
