'use client';
import {FormEvent, useEffect, useRef, useState} from 'react';
import s from './SmartAssistant.module.css';

type DocCard = {
  id: string;
  code: string;
  title: string;
  department: string;
  category: string;
  kind: string;
  revision: string;
  reviewStatus: string;
};

type NavAction = {
  label: string;
  tab: string;
  category?: string;
};

type Message = {
  id: string;
  role: 'user' | 'bot';
  text: string;
  documents?: DocCard[];
  actions?: NavAction[];
  suggestions?: string[];
  time: string;
};

function nowTime() {
  return new Date().toLocaleTimeString('id-ID', {hour: '2-digit', minute: '2-digit'});
}

function BotSvg({size = 24}: {size?: number}) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="8" width="18" height="11" rx="3" />
      <path d="M12 8V4" />
      <circle cx="12" cy="3" r="1" />
      <circle cx="9" cy="13.5" r="1" />
      <circle cx="15" cy="13.5" r="1" />
      <path d="M9 17h6" />
    </svg>
  );
}

function renderFormatted(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, i) =>
    part.startsWith('**') && part.endsWith('**')
      ? <strong key={i}>{part.slice(2, -2)}</strong>
      : <span key={i}>{part}</span>
  );
}

const WELCOME: Message = {
  id: 'welcome',
  role: 'bot',
  text: 'Halo! Saya **UPS Smart Assistant**. Saya siap membantu mencari dokumen mutu, mengecek status review tahunan, melihat statistik, atau menjawab pertanyaan seputar penggunaan aplikasi EDMS ini.',
  suggestions: ['Statistik dokumen', 'Dokumen perlu direview', 'Cari prosedur BMK', 'Daftar peraturan KAN', 'Panduan aplikasi'],
  time: ''
};

export function SmartAssistant({
  onOpenDocument,
  onNavigate
}: {
  onOpenDocument: (docId: string) => void;
  onNavigate?: (tab: string, category?: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [messages, setMessages] = useState<Message[]>([{...WELCOME, time: nowTime()}]);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) endRef.current?.scrollIntoView({behavior: 'smooth'});
  }, [messages, open]);

  async function sendQuestion(question: string) {
    const q = question.trim();
    if (!q || busy) return;
    setInput('');
    const userMsg: Message = {id: 'u-' + Date.now(), role: 'user', text: q, time: nowTime()};
    setMessages(prev => [...prev, userMsg]);
    setBusy(true);
    try {
      const r = await fetch('/api/v2/assistant', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({question: q})
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Asisten sedang tidak dapat merespons');
      setMessages(prev => [
        ...prev,
        {
          id: 'b-' + Date.now(),
          role: 'bot',
          text: d.answer || 'Tidak ada jawaban.',
          documents: d.documents || [],
          actions: d.actions || [],
          suggestions: d.suggestions || [],
          time: nowTime()
        }
      ]);
    } catch (e: any) {
      setMessages(prev => [
        ...prev,
        {id: 'e-' + Date.now(), role: 'bot', text: 'Maaf, terjadi kendala: ' + e.message, time: nowTime()}
      ]);
    } finally {
      setBusy(false);
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void sendQuestion(input);
  }

  return (
    <>
      {open && (
        <section
          className={`${s.panel} ${expanded ? s.panelExpanded : ''}`}
          role="dialog"
          aria-label="UPS Smart Assistant"
        >
          <header className={s.header}>
            <div className={s.headerLeft}>
              <span className={s.avatar}><BotSvg size={22} /></span>
              <div>
                <h2 className={s.title}>UPS Smart Assistant</h2>
                <p className={s.status}><span className={s.statusDot} />Asisten Dokumen Mutu Online</p>
              </div>
            </div>
            <div className={s.headerActions}>
              <button
                type="button"
                className={s.iconBtn}
                title="Mulai ulang percakapan"
                aria-label="Mulai ulang percakapan"
                onClick={() => setMessages([{...WELCOME, time: nowTime()}])}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /></svg>
              </button>
              <button
                type="button"
                className={s.iconBtn}
                title={expanded ? 'Perkecil' : 'Perbesar'}
                aria-label={expanded ? 'Perkecil jendela' : 'Perbesar jendela'}
                onClick={() => setExpanded(v => !v)}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d="M15 3h6v6" /><path d="M9 21H3v-6" /><path d="M21 3l-7 7" /><path d="M3 21l7-7" /></svg>
              </button>
              <button
                type="button"
                className={s.iconBtn}
                title="Tutup"
                aria-label="Tutup asisten"
                onClick={() => setOpen(false)}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d="M18 6 6 18" /><path d="m6 6 12 12" /></svg>
              </button>
            </div>
          </header>

          <div className={s.chips} aria-label="Aksi cepat">
            <button type="button" className={s.chip} onClick={() => void sendQuestion('Cari prosedur')}>Cari Dokumen</button>
            <button type="button" className={s.chip} onClick={() => void sendQuestion('Cek kesiapan audit')}>Kesiapan Audit</button>
            <button type="button" className={s.chip} onClick={() => void sendQuestion('Dokumen perlu direview')}>Status Review</button>
            <button type="button" className={s.chip} onClick={() => void sendQuestion('Statistik dokumen')}>Statistik</button>
            <button type="button" className={s.chip} onClick={() => void sendQuestion('Peraturan KAN')}>Peraturan</button>
            <button type="button" className={s.chip} onClick={() => void sendQuestion('Info Form Zoho')}>Form Zoho</button>
          </div>

          <div className={s.messages}>
            {messages.map(m => (
              <div key={m.id} className={`${s.bubble} ${m.role === 'user' ? s.bubbleUser : s.bubbleBot}`}>
                <div className={s.answerText}>{renderFormatted(m.text)}</div>

                {m.documents && m.documents.length > 0 && (
                  <div className={s.docList}>
                    {m.documents.map(doc => (
                      <div key={doc.id} className={s.docCard}>
                        <div className={s.docInfo}>
                          <div className={s.docCode}>{doc.code}</div>
                          <div className={s.docTitle}>{doc.title}</div>
                          <div className={s.docMeta}>
                            {doc.department} · Rev {doc.revision} · {doc.reviewStatus === 'current' ? 'Sudah direview' : 'Perlu direview'}
                          </div>
                        </div>
                        <button
                          type="button"
                          className={s.openBtn}
                          onClick={() => { onOpenDocument(doc.id); setOpen(false); }}
                        >
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" /><polyline points="15 3 21 3 21 9" /><line x1="10" y1="14" x2="21" y2="3" /></svg>
                          Lihat
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {m.actions && m.actions.length > 0 && onNavigate && (
                  <div style={{display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 9}}>
                    {m.actions.map((act, i) => (
                      <button
                        key={i}
                        type="button"
                        className={s.chip}
                        style={{background: '#0d7483', color: '#fff', borderColor: '#0d7483'}}
                        onClick={() => { onNavigate(act.tab, act.category); setOpen(false); }}
                      >
                        {act.label} →
                      </button>
                    ))}
                  </div>
                )}

                {m.suggestions && m.suggestions.length > 0 && (
                  <div className={s.suggestions}>
                    <span>Saran:</span>
                    {m.suggestions.map(sug => (
                      <button key={sug} type="button" className={s.sugBtn} onClick={() => void sendQuestion(sug)}>
                        {sug}
                      </button>
                    ))}
                  </div>
                )}

                <div className={s.time}>{m.time}</div>
              </div>
            ))}
            {busy && <div className={`${s.bubble} ${s.bubbleBot}`}>Mencari data…</div>}
            <div ref={endRef} />
          </div>

          <footer className={s.footer}>
            <form className={s.inputWrap} onSubmit={onSubmit}>
              <input
                className={s.input}
                value={input}
                onChange={e => setInput(e.target.value)}
                placeholder="Cari dokumen, status review, statistik, atau panduan…"
                disabled={busy}
              />
              <button type="submit" className={s.sendBtn} disabled={busy || !input.trim()} aria-label="Kirim pertanyaan">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><line x1="22" y1="2" x2="11" y2="13" /><polygon points="22 2 15 22 11 13 2 9 22 2" /></svg>
              </button>
            </form>
            <p className={s.guardNote}>Jawaban mengikuti role dan hak akses akun aktif</p>
          </footer>
        </section>
      )}

      <button
        type="button"
        className={s.fab}
        onClick={() => setOpen(v => !v)}
        aria-label={open ? 'Tutup UPS Smart Assistant' : 'Buka UPS Smart Assistant'}
        title="UPS Smart Assistant"
      >
        <BotSvg size={26} />
        <span className={s.fabDot} aria-hidden="true" />
      </button>
    </>
  );
}
