'use client';
import {useState} from 'react';
import {IconBuilding,IconCheckCircle,IconDocuments} from './Icons';
import {useResource} from './useResource';
import s from './MasterDocumentsDashboard.module.css';

const categories = [
 {name:'Sertifikasi', Icon:IconCheckCircle, comingSoon:false},
 {name:'Asesmen', Icon:IconBuilding, comingSoon:true},
 {name:'Konsultasi Sistem Manajemen', Icon:IconDocuments, comingSoon:true}
];

export function MasterDocumentsDashboard({onSelect,onOpen}:{onSelect:(category:string)=>void;onOpen:(id:string)=>void}){
 const [search,setSearch]=useState('');
 const term=search.trim();
 const results=useResource<{searchResults:{id:string;title:string;code:string;folderPath:string}[]}>(
  term?'folders?category=Sertifikasi&search='+encodeURIComponent(term):null,250
 );
 return <div className={s.dashboard}>
  <header className={s.header}><h1>Master Dokumen</h1><p>Pilih layanan utama untuk menelusuri kategori, prosedur, dan standar dokumen mutu.</p></header>
  <section className={s.searchPanel} role="search" aria-label="Pencarian dokumen">
   <label htmlFor="master-search">Cari dokumen</label>
   <div className={s.searchField}><input id="master-search" type="search" value={search} placeholder="Judul atau nomor mutu Sertifikasi" onChange={e=>setSearch(e.target.value)}/>
    {search&&<button type="button" className={s.refresh} onClick={()=>{setSearch('');document.getElementById('master-search')?.focus();}}>Hapus</button>}
   </div>
   {term&&<><p role="status">{results.loading?'Mencari dokumen…':results.error?'':results.data?.searchResults.length?results.data.searchResults.length+' dokumen ditemukan':'Tidak ada dokumen yang cocok.'}</p>
    {results.error&&<p role="alert">{results.error} <button type="button" className={s.refresh} onClick={results.reload}>Coba lagi</button></p>}
    {!!results.data?.searchResults.length&&<ul>{results.data.searchResults.map(doc=><li key={doc.id}><button type="button" onClick={()=>onOpen(doc.id)}>{doc.title}</button><small>{doc.code} · {doc.folderPath}</small></li>)}</ul>}
   </>}
  </section>
  <section className={s.cards} aria-label="Kelompok Master Dokumen">
   {categories.map(({name,Icon,comingSoon})=>(
    <button type="button" key={name} className={s.card} disabled={comingSoon} onClick={()=>onSelect(name)}>
     <span className={s.cardIcon} aria-hidden="true"><Icon size={22}/></span>
     <span className={s.cardTitle}>{name}</span>
     {comingSoon?<span className={s.watermark}>COMING SOON</span>:
      <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75"><path d="m9 5 7 7-7 7"/></svg>}
    </button>
   ))}
  </section>

 </div>;
}
