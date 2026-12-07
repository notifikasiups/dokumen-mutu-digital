'use client';
import {useEffect, useRef, useState, FormEvent, PointerEvent} from 'react';
import s from './DocumentStudio.module.css';
import w from '../app/workspace.module.css';
import {IconCheck, IconPlus, IconRefresh} from './Icons';

type StudioDoc = {
  id: string;
  code: string;
  title: string;
  activeVersion: number;
  lockVersion: number;
  revision: string;
};

export function PdfSignatureStudio({
  fileId,
  fileName,
  doc,
  defaultSigner,
  onSaved,
  onClose
}: {
  fileId: string;
  fileName: string;
  doc: StudioDoc;
  defaultSigner: string;
  onSaved: () => void;
  onClose: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const drawing = useRef(false);
  const lastPt = useRef<{x: number; y: number} | null>(null);

  const [inkColor, setInkColor] = useState('#0a2e5c');
  const [signatureUrl, setSignatureUrl] = useState<string>('');
  const [signerName, setSignerName] = useState(defaultSigner);
  const [page, setPage] = useState(1);
  const [pageData, setPageData] = useState<{totalPages: number; page: number; imageDataUrl: string} | null>(null);
  const [loadingPage, setLoadingPage] = useState(true);
  const [box, setBox] = useState({x: 0.62, y: 0.74, w: 0.24, h: 0.09});
  const [revision, setRevision] = useState(doc.revision || '0');
  const [summary, setSummary] = useState('Pembubuhan tanda tangan digital pada dokumen');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoadingPage(true);
    setError('');
    fetch(`/api/v2/files/${fileId}/pdf-page?page=${page}`)
      .then(async r => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || 'Gagal memuat halaman PDF');
        if (active) setPageData(d);
      })
      .catch(e => { if (active) setError(e.message); })
      .finally(() => { if (active) setLoadingPage(false); });
    return () => { active = false; };
  }, [fileId, page]);

  function clearCanvas() {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, c.width, c.height);
    setSignatureUrl('');
  }

  function handleUploadSignature(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/i.test(file.type)) {
      setError('Format gambar tanda tangan harus PNG, JPG, atau WEBP.');
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      setError('Ukuran gambar tanda tangan maksimal 4 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const c = canvasRef.current;
        if (!c) return;
        const ctx = c.getContext('2d');
        if (!ctx) return;
        ctx.clearRect(0, 0, c.width, c.height);
        const pad = 16;
        const maxW = c.width - pad * 2;
        const maxH = c.height - pad * 2;
        const ratio = Math.min(maxW / img.width, maxH / img.height);
        const drawW = img.width * ratio;
        const drawH = img.height * ratio;
        ctx.drawImage(img, (c.width - drawW) / 2, (c.height - drawH) / 2, drawW, drawH);
        setError('');
        setSignatureUrl(c.toDataURL('image/png'));
      };
      img.onerror = () => setError('Gambar tanda tangan tidak dapat dibaca.');
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  }

  function canvasPoint(e: PointerEvent<HTMLCanvasElement>) {
    const c = canvasRef.current!;
    const rect = c.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * c.width,
      y: ((e.clientY - rect.top) / rect.height) * c.height
    };
  }

  function startDraw(e: React.MouseEvent<HTMLCanvasElement> | React.PointerEvent<HTMLCanvasElement>) {
    if ('pointerId' in e && e.currentTarget.setPointerCapture) {
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
    }
    drawing.current = true;
    const pt = canvasPoint(e as PointerEvent<HTMLCanvasElement>);
    lastPt.current = pt;
    const ctx = canvasRef.current?.getContext('2d');
    if (ctx) {
      ctx.fillStyle = inkColor;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function moveDraw(e: PointerEvent<HTMLCanvasElement>) {
    if (!drawing.current || !canvasRef.current || !lastPt.current) return;
    const ctx = canvasRef.current.getContext('2d');
    if (!ctx) return;
    const pt = canvasPoint(e);
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(lastPt.current.x, lastPt.current.y);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
    lastPt.current = pt;
  }

  function endDraw() {
    if (!drawing.current || !canvasRef.current) return;
    drawing.current = false;
    lastPt.current = null;
    setSignatureUrl(canvasRef.current.toDataURL('image/png'));
  }

  const dragOffset = useRef<{dx: number; dy: number} | null>(null);
  function startDragBox(e: PointerEvent<HTMLDivElement>) {
    if (!stageRef.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const rect = stageRef.current.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    dragOffset.current = {dx: px - box.x, dy: py - box.y};
  }

  function moveDragBox(e: PointerEvent<HTMLDivElement>) {
    if (!dragOffset.current || !stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    const nx = Math.max(0, Math.min(1 - box.w, px - dragOffset.current.dx));
    const ny = Math.max(0, Math.min(1 - box.h, py - dragOffset.current.dy));
    setBox(prev => ({...prev, x: nx, y: ny}));
  }

  function endDragBox() {
    dragOffset.current = null;
  }

  async function saveSignedPdf(e: FormEvent) {
    e.preventDefault();
    if (!signatureUrl) {
      setError('Goreskan tanda tangan terlebih dahulu pada kotak tanda tangan di sebelah kiri.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const r = await fetch(`/api/v2/files/${fileId}/sign`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          signatureDataUrl: signatureUrl,
          page,
          xRatio: box.x,
          yRatio: box.y,
          widthRatio: box.w,
          heightRatio: box.h,
          signerName,
          confirmPassword,
          revision,
          summary,
          expectedVersion: doc.activeVersion,
          expectedLockVersion: doc.lockVersion
        })
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Gagal menyimpan tanda tangan');
      onSaved();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={s.studio} aria-label="Tanda tangan dokumen PDF">
      <div className={s.studioHead}>
        <div>
          <h3>Bubuhkan Tanda Tangan · {fileName}</h3>
          <p>Goreskan tanda tangan langsung atau upload gambar tanda tangan (PNG/JPG), lalu geser kotak tanda tangan ke posisi yang diinginkan pada halaman dokumen. Hasilnya disimpan sebagai salinan bertanda tangan pada versi aktif tanpa menambah versi revisi.</p>
        </div>
        <button type="button" className={w.secondary} onClick={onClose} disabled={busy}>Tutup</button>
      </div>

      {error && <div role="alert" className={w.error}>{error}</div>}

      <div className={s.signLayout}>
        <div className={s.padCard}>
          <div className={s.padLabel}>
            <span>1. Goreskan atau Upload TTD</span>
            <button type="button" className={w.textButton} onClick={clearCanvas}>Bersihkan</button>
          </div>
          <label style={{display: 'grid', gap: 5, fontSize: 12, fontWeight: 600, color: 'var(--ink-secondary)'}}>
            Upload Gambar Tanda Tangan (PNG transparan / JPG)
            <input type="file" accept="image/png,image/jpeg,image/webp" onChange={handleUploadSignature} disabled={busy} />
          </label>
          <div className={s.padCanvasWrap}>
            <canvas
              ref={canvasRef}
              width={520}
              height={240}
              className={s.padCanvas}
              aria-label="Kanvas tanda tangan kursor"
              onPointerDown={startDraw}
              onPointerMove={moveDraw}
              onPointerUp={endDraw}
              onPointerLeave={endDraw}
              onPointerCancel={endDraw}
              onMouseDown={startDraw}
              onMouseMove={e => moveDraw(e as unknown as PointerEvent<HTMLCanvasElement>)}
              onMouseUp={endDraw}
              onMouseLeave={endDraw}
            />
          </div>
          <div className={s.padLabel}>
            <span>Warna Tinta</span>
            <div className={s.inkSwatches}>
              {[
                ['#0a2e5c', 'Biru Tinta Resmi'],
                ['#111827', 'Hitam Pekat'],
                ['#006d87', 'Biru PLN']
              ].map(([hex, label]) => (
                <button
                  key={hex}
                  type="button"
                  title={label}
                  aria-label={label}
                  style={{background: hex}}
                  className={`${s.swatch} ${inkColor === hex ? s.swatchActive : ''}`}
                  onClick={() => setInkColor(hex)}
                />
              ))}
            </div>
          </div>

          <label style={{display: 'grid', gap: 5, fontSize: 12.5, fontWeight: 640}}>
            Nama Penandatangan (opsional di bawah TTD)
            <input value={signerName} onChange={e => setSignerName(e.target.value)} maxLength={80} placeholder="Kosongkan jika nama sudah tertulis di dokumen" />
          </label>

          <label style={{display: 'grid', gap: 5, fontSize: 12.5, fontWeight: 640}}>
            Ukuran Tanda Tangan ({Math.round(box.w * 100)}% lebar halaman)
            <input
              type="range"
              min={10}
              max={45}
              value={Math.round(box.w * 100)}
              onChange={e => {
                const wRatio = Number(e.target.value) / 100;
                const hRatio = Number((wRatio * 0.42).toFixed(3));
                setBox(prev => ({
                  x: Math.min(prev.x, 1 - wRatio),
                  y: Math.min(prev.y, 1 - hRatio),
                  w: wRatio,
                  h: hRatio
                }));
              }}
            />
          </label>
        </div>

        <div className={s.pageViewer}>
          <div className={s.pageToolbar}>
            <strong>2. Geser posisi tanda tangan pada halaman dokumen</strong>
            {pageData && (
              <div style={{display: 'flex', alignItems: 'center', gap: 8}}>
                <button type="button" className={w.secondary} disabled={page <= 1 || loadingPage} onClick={() => setPage(p => p - 1)}>‹ Hal Sebelumnya</button>
                <span>Halaman {pageData.page} / {pageData.totalPages}</span>
                <button type="button" className={w.secondary} disabled={page >= pageData.totalPages || loadingPage} onClick={() => setPage(p => p + 1)}>Hal Berikutnya ›</button>
              </div>
            )}
          </div>

          {loadingPage ? (
            <p role="status" className={w.empty}>Merender pratinjau halaman PDF…</p>
          ) : pageData?.imageDataUrl ? (
            <div ref={stageRef} className={s.pageStage}>
              <img src={pageData.imageDataUrl} alt={`Halaman ${pageData.page}`} className={s.pageImage} />
              <div
                className={s.sigBox}
                style={{
                  left: `${box.x * 100}%`,
                  top: `${box.y * 100}%`,
                  width: `${box.w * 100}%`,
                  height: `${box.h * 100}%`
                }}
                onPointerDown={startDragBox}
                onPointerMove={moveDragBox}
                onPointerUp={endDragBox}
                onPointerCancel={endDragBox}
                title="Geser kotak ini ke tempat tanda tangan yang diinginkan"
              >
                {signatureUrl ? (
                  <img src={signatureUrl} alt="Tanda tangan" />
                ) : (
                  <span style={{fontSize: 11, fontWeight: 650, color: '#005f78', textAlign: 'center'}}>Area TTD (Geser)</span>
                )}
                {signerName.trim() && <span className={s.sigSigner}>{signerName.trim()}</span>}
              </div>
            </div>
          ) : null}
        </div>
      </div>

      <form className={s.saveBar} onSubmit={saveSignedPdf}>
        <label>
          Konfirmasi Password Akun (Wajib)
          <input type="password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} required autoComplete="current-password" placeholder="Masukkan password akun Anda" />
        </label>
        <label>
          Catatan Penandatanganan
          <input value={summary} onChange={e => setSummary(e.target.value)} required maxLength={2000} placeholder="Contoh: Pengesahan tanda tangan Manager Unit" />
        </label>
        <button type="submit" className={w.primary} disabled={busy || loadingPage || !confirmPassword}>
          <IconCheck size={16} />
          {busy ? 'Menyimpan salinan bertanda tangan…' : 'Simpan Dokumen Bertanda Tangan'}
        </button>
      </form>
    </section>
  );
}

export function DocxWebEditor({
  fileId,
  fileName,
  doc,
  onSaved,
  onClose
}: {
  fileId: string;
  fileName: string;
  doc: StudioDoc;
  onSaved: (savedNewVersion?: boolean) => void;
  onClose: () => void;
}) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const editorRef = useRef<any>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');

    fetch(`/api/v2/files/${fileId}/onlyoffice-config`)
      .then(async r => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || 'Gagal memuat konfigurasi OnlyOffice');
        if (!d.enabled) throw new Error(d.error || 'OnlyOffice Document Server belum aktif.');
        return d;
      })
      .then(d => new Promise<void>((resolve, reject) => {
        const scriptId = 'onlyoffice-api-js';
        const mountEditor = () => {
          if (!active) return resolve();
          const DocsAPI = (window as any).DocsAPI;
          if (!DocsAPI?.DocEditor) {
            return reject(new Error('Skrip OnlyOffice tidak dapat dimuat dari ' + d.documentServerUrl));
          }
          try { editorRef.current?.destroyEditor?.(); } catch {}
          editorRef.current = new DocsAPI.DocEditor('onlyoffice-editor-root', {
            ...d.config,
            token: d.token,
            width: '100%',
            height: '100%'
          });
          resolve();
        };
        const existing = document.getElementById(scriptId) as HTMLScriptElement | null;
        if (existing && (window as any).DocsAPI?.DocEditor) {
          mountEditor();
          return;
        }
        const script = existing || document.createElement('script');
        script.id = scriptId;
        script.src = `${d.documentServerUrl}/web-apps/apps/api/documents/api.js`;
        script.async = true;
        script.onload = () => mountEditor();
        script.onerror = () => reject(new Error(`Tidak dapat terhubung ke OnlyOffice Document Server di ${d.documentServerUrl}. Pastikan container OnlyOffice sedang berjalan.`));
        if (!existing) document.head.appendChild(script);
      }))
      .catch(e => { if (active) setError(e.message); })
      .finally(() => { if (active) setLoading(false); });

    return () => {
      active = false;
      try { editorRef.current?.destroyEditor?.(); } catch {}
      editorRef.current = null;
    };
  }, [fileId]);

  const [finishing, setFinishing] = useState(false);

  async function finishAndReload() {
    setFinishing(true);
    const startVersion = doc.activeVersion;
    try { editorRef.current?.destroyEditor?.(); } catch {}
    editorRef.current = null;
    // Tunggu OnlyOffice mengirim callback simpan (status 2/6) dan versi aktif bertambah (maks 12 detik)
    let savedNewVersion = false;
    for (let i = 0; i < 12; i++) {
      await new Promise(r => setTimeout(r, 1000));
      try {
        const res = await fetch(`/api/v2/documents/${doc.id}`);
        if (res.ok) {
          const latest = await res.json();
          if (Number(latest.activeVersion) > startVersion) {
            savedNewVersion = true;
            break;
          }
        }
      } catch {}
    }
    setFinishing(false);
    onSaved(savedNewVersion);
  }

  return (
    <section className={s.studio} aria-label="Editor Dokumen Office Web (OnlyOffice)">
      <div className={s.studioHead}>
        <div>
          <h3>Editor Office Web · {fileName}</h3>
          <p>Edit langsung seperti Microsoft Word/Excel. Tekan <strong>Simpan (Ctrl+S)</strong> di dalam editor, lalu klik <strong>Selesai &amp; Muat Ulang</strong> agar versi baru langsung tampil di Histori Revisi.</p>
        </div>
        <div style={{display: 'flex', gap: 8}}>
          <button type="button" className={w.primary} onClick={finishAndReload} disabled={finishing}><IconCheck size={15} />{finishing ? 'Menyinkronkan versi baru…' : 'Selesai & Muat Ulang'}</button>
          <button type="button" className={w.secondary} onClick={onClose} disabled={finishing}>Tutup</button>
        </div>
      </div>

      {error && <div role="alert" className={w.error}>{error}</div>}
      {loading && <p role="status" className={w.empty}>Menghubungkan ke OnlyOffice Document Server…</p>}

      <div style={{width: '100%', height: '78vh', minHeight: 620, border: '1px solid var(--line-strong)', borderRadius: 10, overflow: 'hidden', background: '#F1F5F9', display: error ? 'none' : 'block'}}>
        <div id="onlyoffice-editor-root" style={{width: '100%', height: '100%'}} />
      </div>
    </section>
  );
}
