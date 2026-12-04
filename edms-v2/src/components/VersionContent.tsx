'use client';
import {useState} from 'react';
import {useResource} from './useResource';
import s from '../app/workspace.module.css';
import css from './VersionContent.module.css';

type FileEntry={id:string;extension:string;origin:string;name:string};
type Snapshot={number:number;revision:string;title?:string;files:FileEntry[]};
type Preview={sheets:string[];cells:{address:string;value:string}[];pages:number;total:number};
type Comparison={total:number;changes:{location:string;before:string|null;after:string|null}[]};

function LoadStatus({error,reload}:{error:string;reload:()=>void}){
 return error?<div role="alert" className={s.error}>{error}<button onClick={reload}>Coba lagi</button></div>:<p role="status">Memuat isi file…</p>;
}

export function WorkbookPreview({fileId}:{fileId:string}){
 const [sheet,setSheet]=useState(0),[page,setPage]=useState(0);
 const result=useResource<Preview>(`files/${fileId}/sheet?sheet=${sheet}&page=${page}`);
 const data=result.data;
 if(!data)return <LoadStatus error={result.error} reload={result.reload}/>;
 const rows=new Map<string,Map<string,string>>(),cols=new Set<string>();
 for(const cell of data.cells){
  const [,column,row]=/^([A-Z]+)(\d+)$/.exec(cell.address)!;
  cols.add(column);
  if(!rows.has(row))rows.set(row,new Map());
  rows.get(row)!.set(column,cell.value);
 }
 const columns=[...cols].sort((a,b)=>a.length-b.length||a.localeCompare(b));
 return <section aria-label="Isi workbook" className={css.panel}>
  <label>Lembar kerja <select value={sheet} onChange={e=>{setSheet(Number(e.target.value));setPage(0);}}>{data.sheets.map((name,i)=><option key={i} value={i}>{name}</option>)}</select></label>
  {rows.size?<div className={css.scroll} tabIndex={0} role="region" aria-label="Sel lembar kerja"><table className={css.sheet}><thead><tr><th>Baris</th>{columns.map(col=><th scope="col" key={col}>{col}</th>)}</tr></thead><tbody>{[...rows].map(([num,values])=><tr key={num}><th scope="row">{num}</th>{columns.map(col=><td key={col}>{values.get(col)||''}</td>)}</tr>)}</tbody></table></div>:<p>Lembar kerja ini kosong.</p>}
  <small>Nilai dan rumus tersimpan ditampilkan sebagai teks. Sel panjang ditampilkan hingga 350 karakter.</small>
  {data.pages>1&&<div className={s.pagination}><span>Halaman {page+1} dari {data.pages} · {data.total} sel terisi</span><button className={s.secondary} disabled={!page} onClick={()=>setPage(page-1)}>Sebelumnya</button><button className={s.secondary} disabled={page+1>=data.pages} onClick={()=>setPage(page+1)}>Berikutnya</button></div>}
 </section>;
}

export function RevisionComparison({before,after,autoOpen=false}:{before:Snapshot;after:Snapshot;autoOpen?:boolean}){
 const [open,setOpen]=useState(autoOpen),[left,setLeft]=useState(''),[right,setRight]=useState('');
 const earlier=before.files.filter(f=>f.origin==='original'),later=after.files.filter(f=>f.origin==='original');
 const matched=later.filter(f=>earlier.some(old=>old.extension===f.extension));
 const current=matched.find(f=>f.id===right)||matched[0],options=earlier.filter(f=>f.extension===current?.extension);
 const previous=options.find(f=>f.id===left)||options[0];
 const result=useResource<Comparison>(open&&current&&previous?`files/${current.id}/compare?before=${previous.id}`:null);
 function side(label:string,version:Snapshot,files:FileEntry[],selected:FileEntry|undefined,select:(id:string)=>void){
  return <div><strong>{label} · Versi {version.number}</strong><p>{version.title} · Revisi {version.revision}</p>{files.length>1?<label>File {label.toLowerCase()}<select value={selected?.id} onChange={e=>select(e.target.value)}>{files.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></label>:<small>{selected?.name||version.files.filter(f=>f.origin==='original').map(f=>f.name).join(', ')}</small>}</div>;
 }
 function value(text:string|null,id:string,location:string){
  if(text===null)return '-';
  if(current.extension==='pdf')return <a href={`/api/v2/files/${id}?preview=1#page=${location.split(' ')[1]}`} target="_blank" rel="noreferrer">Buka {location.toLowerCase()}</a>;
  return text;
 }
 return <div className={css.compare}><button className={s.secondary} aria-expanded={open} onClick={()=>setOpen(!open)}>{open?'Tutup perbandingan':'Bandingkan dengan versi '+before.number}</button>
 {open&&<section aria-label="Perbandingan revisi" className={css.panel}><div className={css.sides}>{side('Sebelum',before,options,previous,setLeft)}{side('Sesudah',after,matched,current,setRight)}</div>
 {!matched.length?<p>Kedua versi tidak memiliki file asli dengan format yang sama.</p>:!result.data?<LoadStatus error={result.error} reload={result.reload}/>:<>
 <p role="status">{result.data.total?result.data.total+' lokasi berubah':'Tidak ditemukan perbedaan pada bagian yang diperiksa.'}</p>
 {result.data.total>0&&<div className={css.scroll} tabIndex={0} role="region" aria-label="Rincian perubahan"><table><thead><tr><th>Lokasi</th><th>Sebelum</th><th>Sesudah</th></tr></thead><tbody>{result.data.changes.map(change=><tr key={change.location}><th scope="row">{change.location}</th><td>{value(change.before,previous.id,change.location)}</td><td>{value(change.after,current.id,change.location)}</td></tr>)}</tbody></table></div>}
 <small>{current.extension==='pdf'?'Perbandingan tampilan per halaman pada resolusi pratinjau.':current.extension==='docx'?'Perbandingan teks berdasarkan nomor paragraf dalam isi utama.':'Perbandingan nilai dan rumus berdasarkan nama lembar dan alamat sel.'} {result.data.total>100&&'100 lokasi pertama ditampilkan.'}</small>
 </>}
 </section>}</div>;
}
