'use client';
import {editsAllDepartments,departmentsMatch} from '../lib/document-classification.mjs';
import {isPolicySection,policyMenus,policySections} from '../lib/register-category.mjs';
import {useEffect,useState,useRef,FormEvent,ReactNode} from 'react';
import {IconDashboard,IconDocuments,IconFolder,IconPeta,IconPlus,IconSearch,IconDownload,IconClock,IconBell,IconLogout,IconArrowLeft,IconRefresh,IconFileText,IconBuilding,IconCheckCircle,IconAlertCircle,IconUser,IconTemplate,IconEditor} from '@/components/Icons';
import s from './workspace.module.css';
import {DocumentManager,DuplicateManager,UserManager,DocumentTools,RestoreVersion} from '@/components/Management';
import {WorkbookPreview,RevisionComparison} from '@/components/VersionContent';
import {PdfSignatureStudio,DocxWebEditor} from '@/components/DocumentStudio';
import {useResource} from '@/components/useResource';
import {PairPicker} from '@/components/PairPicker';
import {MasterManager,MasterValue} from '@/components/MasterManager';
import {FileExplorer} from '@/components/FileExplorer';
import {MasterDocumentsDashboard} from '@/components/MasterDocumentsDashboard';
import {DocumentMap} from '@/components/DocumentMap';
import {RevisionHistory} from '@/components/RevisionHistory';
import {PolicyLembagaView} from '@/components/PolicyLembagaView';
import {FormsWorkspace} from '@/components/FormsWorkspace';
import {SmartAssistant} from '@/components/SmartAssistant';
import {documentDisplayTitle,filenameIdentity} from '@/lib/filename-identity.mjs';
type FileInfo={id:string;name:string;extension:string;origin:string;size:number;note?:string};
type Version={id:string;number:number;revision:string;summary:string;actorName:string;createdAt:string;files:FileInfo[]};
type Doc={id:string;code:string;title:string;department:string;kind:string;category:string;activeVersion:number;lockVersion:number;documentDate:string|null;status:string;updatedAt:string;canEdit:boolean;versions?:Version[]};
type User={id:number;fullName:string;username:string;role:string;bidang?:string};
type Item={id:string;originalPath:string;state:string;stage:string;error?:string;documentId?:string};
type Job={id:string;kind:string;state:string;progress:number;error?:string;createdAt?:string;items?:Item[]};
async function api(path:string,options:RequestInit={}){const r=await fetch('/api/v2/'+path,{...options,headers:{...(options.body&&typeof options.body==='string'?{'Content-Type':'application/json'}:{}),...options.headers}});const data=await r.json();if(!r.ok)throw Object.assign(new Error(data.error||'Permintaan gagal'),{status:r.status});return data;}
const post=(path:string,data:unknown)=>api(path,{method:'POST',body:JSON.stringify(data)});
const date=(value:string)=>new Intl.DateTimeFormat('id-ID',{dateStyle:'medium',timeStyle:'short'}).format(new Date(value.replace(' ','T')));
const bytes=(n:number)=>n>1048576?(n/1048576).toFixed(1)+' MB':Math.ceil(n/1024)+' KB';

const stateNames:Record<string,string>={queued:'Dalam antrean',running:'Diproses',done:'Selesai',partial:'Perlu perhatian',failed:'Gagal',success:'Berhasil',duplicate:'Duplikat',needs_review:'Perlu pemeriksaan',retry:'Menunggu ulang',skipped:'Dilewati'};
const warning='Dokumen ini merupakan hasil konversi PDF. Tata letak, tabel, dan isi mungkin berbeda dari dokumen asli. Periksa kembali sebelum digunakan.';
function Badge({children,tone='blue'}:{children:ReactNode;tone?:string}){return <span className={`${s.badge} ${s[tone]||''}`}>{children}</span>}
function Brand(){return <div className={s.brand}><img src="/brand/danantara.svg" alt="Danantara"/><span/><img src="/brand/pln.png" alt="PLN"/></div>}
function resolveView(view:string,category:string|null,user:User|null,canUpload:boolean){
 if(view==='explorer')view='documents';
 if(view==='documents'&&category&&category!=='Sertifikasi'&&!isPolicySection(category))return 'masterDashboard';
 if(['users','masters'].includes(view)&&user?.role!=='Super user')return 'dashboard';
 if(['forms','duplicates','upload'].includes(view)&&!canUpload)return 'dashboard';
 return view;
}
export default function Workspace(){
 const [user,setUser]=useState<User|null>(null),[boot,setBoot]=useState(true),[view,setView]=useState('dashboard'),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[canUpload,setCanUpload]=useState(false),[canSign,setCanSign]=useState(false),[useWatermark,setUseWatermark]=useState(true),[favorites,setFavorites]=useState<{id:string;code:string;title:string;department:string}[]>([]);
 useEffect(()=>{if(!user)return;try{const raw=localStorage.getItem('edms-favorites:'+user.id);setFavorites(raw?JSON.parse(raw):[]);}catch{setFavorites([]);}},[user?.id]);
 const isFav=(id:string)=>favorites.some(f=>f.id===id);
 const toggleFav=(d:{id:string;code:string;title:string;department:string})=>{if(!user)return;setFavorites(prev=>{const next=prev.some(f=>f.id===d.id)?prev.filter(f=>f.id!==d.id):[{id:d.id,code:d.code,title:d.title,department:d.department},...prev].slice(0,20);try{localStorage.setItem('edms-favorites:'+user.id,JSON.stringify(next));}catch{}return next;});};
 const [mobileMenu,setMobileMenu]=useState(false);
 const [registerVisit,setRegisterVisit]=useState(0),[openPolicy,setOpenPolicy]=useState(''),[targetFolderId,setTargetFolderId]=useState<string|null>(null);
 const [dashQuery,setDashQuery]=useState('');
 const [notifOpen,setNotifOpen]=useState(false);
 const notifRef=useRef<HTMLDivElement>(null);
 const [masterCategory,setMasterCategory]=useState(''),[navMasterOpen,setNavMasterOpen]=useState(true),[navManageOpen,setNavManageOpen]=useState(true),[docId,setDocId]=useState<string|null>(null),[selectedJob,setSelectedJob]=useState<Job|null>(null),[auditPage,setAuditPage]=useState(1);
 const [files,setFiles]=useState<File[]>([]),[progress,setProgress]=useState<{name:string;percent:number}|null>(null),[revisionMode,setRevisionMode]=useState(false),[pairMode,setPairMode]=useState(false),[converted,setConverted]=useState<FileInfo|null>(null),[preview,setPreview]=useState<FileInfo|null>(null),[studio,setStudio]=useState<{mode:'sign'|'docx';file:FileInfo}|null>(null),[uploadJobIds,setUploadJobIds]=useState<string[]>([]);
 const dialog=useRef<HTMLDialogElement>(null),cancelUpload=useRef(false),uploadBusy=useRef(false),revisionDirty=useRef(false),currentHref=useRef('');
 const [draft,setDraft]=useState<Record<string,string>>({}),[formEpoch,setFormEpoch]=useState(0),[cancelRequested,setCancelRequested]=useState(false);
 const revisionSnapshot=useRef<Doc|null>(null);
 const path=!user?null:view==='dashboard'?'stats':view==='upload'?'jobs':view==='audit'?'audit?page='+auditPage:null;
 const resource=useResource(path);
 const detail=useResource<Doc>(user&&view==='detail'&&docId?'documents/'+docId:null);
 const stats=view==='dashboard'?resource.data:null,jobs:Job[]=view==='upload'?resource.data?.jobs||[]:[],events:any[]=view==='audit'?resource.data?.events||[]:[],auditTotal=resource.data?.total||0,doc=detail.data||null;
 const masters=useResource<{values:MasterValue[]}>(user&&(view==='upload'||view==='detail')?'masters':null);
 const masterValues=masters.data?.values||[];
 const activeMasters=(type:string)=>masterValues.filter(v=>v.type===type&&v.isActive);
 useEffect(()=>{if(user&&view==='upload')masters.reload();},[user,view]);
 const uploadScope=view==='upload'&&isPolicySection(masterCategory)?masterCategory:'';
 const singleIdentity=files.length===1&&!/\.zip$/i.test(files[0].name)?filenameIdentity(files[0].name):null;
 const dashSearch=useResource<{searchResults:{id:string;title:string;code:string;department:string;folderPath:string}[]}>(user&&view==='dashboard'&&dashQuery.trim().length>=2?'folders?category=Sertifikasi&search='+encodeURIComponent(dashQuery.trim()):null,220);
 const notifs=useResource<{total:number;items:{id:string;code:string;title:string;department:string;folderPath:string;activeVersion:number;lastReviewedAt:string|null;reviewDueAt:string|null}[]}>(user?'notifications':null);
 const notifCount=Number(notifs.data?.total||0);
 const notifItems=notifs.data?.items||[];
 useEffect(()=>{if(!user)return;const t=setInterval(()=>notifs.reload(),45000);return()=>clearInterval(t);},[user]);
 useEffect(()=>{if(user)notifs.reload();},[view]);
 useEffect(()=>{if(!notifOpen)return;const onDown=(e:MouseEvent)=>{if(notifRef.current&&!notifRef.current.contains(e.target as Node))setNotifOpen(false);};const onKey=(e:KeyboardEvent)=>{if(e.key==='Escape')setNotifOpen(false);};document.addEventListener('mousedown',onDown);document.addEventListener('keydown',onKey);return()=>{document.removeEventListener('mousedown',onDown);document.removeEventListener('keydown',onKey);};},[notifOpen]);
 const loadView=resource.reload;
 async function loadDoc(id:string){if(id!==docId)setDocId(id);else detail.reload();}
 function leaveRevision(){if(revisionDirty.current&&!uploadBusy.current&&!window.confirm('Isian revisi belum dikirim. Tinggalkan halaman dan buang isian revisi?'))return false;revisionDirty.current=false;setRevisionMode(false);revisionSnapshot.current=null;setDraft({});setFormEpoch(n=>n+1);if(!uploadBusy.current)setFiles([]);return true;}
 useEffect(()=>{if(isPolicySection(masterCategory))setOpenPolicy(masterCategory.split('/')[0]);},[masterCategory]);
 const navigate=(next:string,id?:string,category?:string,folderId?:string|null)=>{if(!leaveRevision())return false;setMobileMenu(false);if(next==='documents'){setRegisterVisit(v=>v+1);setTargetFolderId(folderId||null);}else setTargetFolderId(null);const activeCategory=category??((next==='detail'||next==='documents')?masterCategory:'');if(next==='documents'||next==='detail'||next==='upload')setMasterCategory(activeCategory);else setMasterCategory('');setError('');setNotice('');setView(next);setPreview(null);setStudio(null);setDocId(next==='detail'?id||null:null);setSelectedJob(null);history.pushState(next==='detail'?{fromView:view}:{},'','/?view='+next+(id?'&doc='+id:'')+(activeCategory?'&category='+encodeURIComponent(activeCategory):''));currentHref.current=location.href;return true;};
 const viewState=resource.loading&&!resource.data?<p role="status" className={s.empty}>Memuat data…</p>:resource.error?<div role="alert" className={s.error}>{resource.error}<button onClick={loadView}>Coba lagi</button></div>:null;
 useEffect(()=>{api('me').then(d=>{setUser(d.user);setCanUpload(d.canUpload);setCanSign(Boolean(d.canSign));const q=new URLSearchParams(location.search),v=q.get('view')||'dashboard';const nextView=resolveView(v,q.get('category'),d.user,d.canUpload);setView(['dashboard','masterDashboard','documents','map','history','detail','upload','audit','management','duplicates','users','masters','forms'].includes(nextView)?nextView:'dashboard');setMasterCategory(['documents','detail','upload'].includes(nextView)?q.get('category')||'':'');if(nextView==='detail'&&q.get('doc'))loadDoc(q.get('doc')!);}).catch(e=>{if(e.status!==401)setError(e.message);}).finally(()=>setBoot(false));},[]);
 useEffect(()=>{currentHref.current=location.href;const onPop=()=>{if(!leaveRevision()){history.pushState({},'',currentHref.current);return;}const q=new URLSearchParams(location.search);const next=q.get('view')||'dashboard';const nextView=resolveView(next,q.get('category'),user,canUpload);setView(['dashboard','masterDashboard','documents','map','history','detail','upload','audit','management','duplicates','users','masters','forms'].includes(nextView)?nextView:'dashboard');setMasterCategory(['documents','detail','upload'].includes(nextView)?q.get('category')||'':'');setDocId(nextView==='detail'?q.get('doc'):null);setPreview(null);setSelectedJob(null);setError('');setNotice('');currentHref.current=location.href;};window.addEventListener('popstate',onPop);return()=>window.removeEventListener('popstate',onPop);},[user,canUpload]);
 useEffect(()=>{const beforeUnload=(e:BeforeUnloadEvent)=>{if(uploadBusy.current||revisionDirty.current){e.preventDefault();e.returnValue='';}};window.addEventListener('beforeunload',beforeUnload);return()=>window.removeEventListener('beforeunload',beforeUnload);},[]);

 useEffect(()=>{if(!user)return;let active=true;const t=setInterval(async()=>{try{if(selectedJob&&['queued','running'].includes(selectedJob.state)){const result=await api('jobs/'+selectedJob.id);if(active)setSelectedJob(result);}if(active&&view==='upload'&&!resource.loading)loadView();if(active&&view==='detail'&&doc&&!revisionMode&&!studio&&!preview&&!detail.loading)detail.reload();}catch{}},3500);return()=>{active=false;clearInterval(t);};},[user,view,selectedJob?.id,selectedJob?.state,doc?.id,revisionMode,studio?.mode,preview?.id,resource.loading,detail.loading]);
 useEffect(()=>{if(selectedJob?.kind==='import'&&['done','partial'].includes(selectedJob.state))masters.reload();},[selectedJob?.id,selectedJob?.state]);
 useEffect(()=>{if(converted)dialog.current?.showModal();else dialog.current?.close();},[converted]);
 async function login(e:FormEvent<HTMLFormElement>){e.preventDefault();setBusy(true);setError('');const f=new FormData(e.currentTarget);try{const d=await post('login',{username:f.get('username'),password:f.get('password')});setUser(d.user);const me=await api('me');setCanUpload(me.canUpload);setCanSign(Boolean(me.canSign));navigate('dashboard');}catch(e:any){setError(e.message);}finally{setBusy(false);}}
 async function logout(){if(uploadBusy.current){setError('Upload sedang berjalan. Batalkan atau tunggu selesai sebelum keluar.');return;}if(!leaveRevision())return;try{await post('logout',{});setUser(null);setDocId(null);setSelectedJob(null);setFiles([]);setUploadJobIds([]);setConverted(null);navigate('dashboard');}catch(e:any){setError(e.message);}}
 async function download(f:FileInfo){if(f.origin==='converted'&&f.extension==='docx'){setConverted(f);return;}window.location.assign('/api/v2/files/'+f.id+(f.extension==='pdf'&&useWatermark?'?watermark=1':''));}
 async function confirmDownload(){if(!converted)return;setBusy(true);try{const d=await post('files/'+converted.id+'/ticket',{acknowledged:true});window.location.assign('/api/v2/files/'+converted.id+'?ticket='+encodeURIComponent(d.ticket));setConverted(null);}catch(e:any){setError(e.message);}finally{setBusy(false);}}
 async function convert(f:FileInfo,target:string){setBusy(true);setError('');try{const d=await post('files/'+f.id+'/convert',{target});if(d.fileId){await loadDoc(doc!.id);setNotice('Hasil konversi sudah tersedia pada daftar format.');}else{setSelectedJob(await api('jobs/'+d.jobId));setNotice('Konversi masuk antrean. Format akan muncul setelah selesai.');}}catch(e:any){setError(e.message);}finally{setBusy(false);}}
 async function upload(e:FormEvent<HTMLFormElement>){e.preventDefault();if(uploadBusy.current)return;if(!files.length){setError('Pilih file terlebih dahulu.');return;}const f=new FormData(e.currentTarget);const source=revisionSnapshot.current||doc;const metadata:any={title:f.get('title')||undefined,code:f.get('code')||undefined,department:f.get('department')||source?.department||user?.bidang||undefined,kind:f.get('kind')||source?.kind||undefined,category:f.get('category')||'',policySection:uploadScope||undefined,manualDepartment:!revisionMode&&files.length===1&&!/\.zip$/i.test(files[0].name)&&f.get('manualDepartment')==='on',revision:f.get('revision')||'0',summary:f.get('summary')||'Unggah awal'};if(revisionMode&&source)Object.assign(metadata,{documentId:source.id,expectedVersion:source.activeVersion,expectedLockVersion:source.lockVersion,title:source.title,mode:pairMode?'attach':'update'});if(files.some(x=>x.name.startsWith('DUMMY-')))metadata.testTag='DUMMY-UI-TEST';setBusy(true);uploadBusy.current=true;cancelUpload.current=false;setCancelRequested(false);setError('');const completed:string[]=[];setUploadJobIds([]);setProgress({name:files[0].name,percent:0});
 try{for(const file of files){if(cancelUpload.current)break;setProgress({name:file.name,percent:0});const resumeKey='edms-upload:'+user!.id+':'+file.name+':'+file.size+':'+file.lastModified+':'+(doc?.id||'new')+':'+JSON.stringify(metadata);let session:any;const saved=localStorage.getItem(resumeKey);if(saved){try{session=await api('uploads/'+saved);if(session.state!=='uploading')session=null;}catch{session=null;}}if(!session){session=await post('uploads',{name:file.name,size:file.size,metadata});localStorage.setItem(resumeKey,session.id);}if(session.name&&session.name!==file.name)throw new Error('Nama file yang diterima server berbeda dari nama yang dipilih. Upload dihentikan; pilih ulang file.');const received=new Set(session.received||[]);for(let n=0;n<session.parts;n++){if(cancelUpload.current)break;if(!received.has(n))await api('uploads/'+session.id+'/part?number='+n,{method:'PUT',headers:{'Content-Type':'application/octet-stream'},body:file.slice(n*session.chunkSize,Math.min(file.size,(n+1)*session.chunkSize))});setProgress({name:file.name,percent:Math.round((n+1)/session.parts*100)});}if(cancelUpload.current){await api('uploads/'+session.id,{method:'DELETE'});localStorage.removeItem(resumeKey);break;}const result=await post('uploads/'+session.id+'/complete',{});completed.push(result.jobId);setUploadJobIds([...completed]);localStorage.removeItem(resumeKey);setSelectedJob(await api('jobs/'+result.jobId));}setUploadJobIds(completed);if(!cancelUpload.current){revisionDirty.current=false;setDraft({});setFormEpoch(n=>n+1);setFiles([]);setRevisionMode(false);revisionSnapshot.current=null;}setNotice(cancelUpload.current?'Upload dibatalkan. File yang sudah selesai tetap tercatat.':'Upload selesai dikirim. Periksa hasil pemrosesan dan log di bawah.');await loadView();}catch(e:any){setError(e.message+' Pilih file yang sama untuk melanjutkan upload.');}finally{setBusy(false);uploadBusy.current=false;setProgress(null);}}
 async function retry(job:Job){setBusy(true);try{await post('jobs/'+job.id+'/retry',{});setSelectedJob(await api('jobs/'+job.id));setNotice('Pekerjaan dimasukkan ulang ke antrean.');}catch(e:any){setError(e.message);}finally{setBusy(false);}}
 async function resolveItem(e:FormEvent<HTMLFormElement>,item:Item){e.preventDefault();const f=new FormData(e.currentTarget);setBusy(true);try{if(f.get('pairSelection')&&!f.get('documentId'))throw new Error('Tunggu pemeriksaan pasangan selesai atau batalkan pilihan pasangan.');const existing=String(f.get('documentId')||'').trim();let metadata:any={code:f.get('code'),title:f.get('title')||undefined,kind:f.get('kind')||undefined,department:f.get('department')||user?.bidang||undefined};const identity=filenameIdentity(item.originalPath);if(!existing&&identity.shortName&&(!String(f.get('code')||'').trim()||!String(f.get('title')||'').trim()))throw new Error('Nama pendek Windows perlu kode dan judul lengkap, atau pilih pasangan yang sesuai.');if(existing){const target=await api('documents/'+existing);if(!target.canEdit||target.status!=='Aktif')throw new Error('Pasangan tidak dapat diperbarui. Pilih dokumen aktif lain.');if(target.activeVersion!==Number(f.get('pairExpectedVersion'))||target.lockVersion!==Number(f.get('pairExpectedLockVersion')))throw new Error('Pasangan berubah sejak dipilih. Pilih ulang untuk memeriksa revisi terbaru.');metadata={documentId:existing,mode:'attach',expectedVersion:target.activeVersion,expectedLockVersion:target.lockVersion,revision:String(f.get('pairRevision'))};}await post('jobs/'+selectedJob!.id+'/resolve',{itemId:item.id,metadata});setSelectedJob(await api('jobs/'+selectedJob!.id));}catch(e:any){setError(e.message);}finally{setBusy(false);}}
 async function skipItem(job:Job,item:Item){if(!window.confirm('Lewati item ini dari impor? Item tetap tercatat di log; dokumen lain tidak dihapus.'))return;setBusy(true);setError('');try{await post('jobs/'+job.id+'/skip',{itemId:item.id});setSelectedJob(await api('jobs/'+job.id));await loadView();setNotice('Item dilewati dari impor.');}catch(e:any){setError(e.message);}finally{setBusy(false);}}
 const jobPanel=(job:Job)=><section className={s.panel}><div className={s.sectionHead}><div><h2>Hasil pemrosesan</h2><p>{job.kind==='convert'?'Konversi dokumen':'Impor dokumen'} · {job.id.slice(0,8)}</p></div><Badge tone={job.state==='failed'||job.state==='partial'?'yellow':'blue'}>{stateNames[job.state]||job.state}</Badge></div>{['queued','running'].includes(job.state)&&<p role="status">{job.state==='queued'?'Menunggu giliran worker…':'File sedang diperiksa dan disimpan…'}</p>}{job.error&&<p className={s.error}>{job.error}</p>}{job.items?.length?<div className={s.importItems}>{job.items.map(item=><div key={item.id} className={s.importItem}><div><strong>{item.originalPath}</strong><Badge tone={item.state==='skipped'?'blue':item.state==='failed'||item.state==='needs_review'?'yellow':'green'}>{stateNames[item.state]||item.state}</Badge></div>{item.state!=='skipped'&&item.error&&<p>{item.error}</p>}{item.documentId&&<button className={s.textButton} onClick={()=>navigate('detail',item.documentId)}>Buka dokumen</button>}{['failed','needs_review'].includes(item.state)&&canUpload&&['done','failed','partial'].includes(job.state)&&<button className={s.secondary} disabled={busy} onClick={()=>skipItem(job,item)}>Lewati dari impor</button>}{['failed','needs_review'].includes(item.state)&&item.stage!=='folder'&&canUpload&&['done','failed','partial'].includes(job.state)&&<details><summary>Perbaiki identitas / pasangkan format</summary><form className={s.form} onSubmit={e=>resolveItem(e,item)}><label>Kode baru (untuk dokumen berbeda)<input name="code"/></label><label>Judul baru<input name="title"/></label><label>Jenis dokumen<select name="kind" defaultValue={filenameIdentity(item.originalPath).kind||''}><option value="">Pilih jenis</option>{activeMasters('kind').map(v=><option key={v.id} value={v.value}>{v.label}</option>)}</select></label><label>Bidang<select name="department" defaultValue={editsAllDepartments(user)?'':user?.bidang||''}><option value="">Pilih bidang</option>{activeMasters('department').filter(v=>editsAllDepartments(user)||departmentsMatch(v.value,user?.bidang)).map(v=><option key={v.id} value={v.value}>{v.label}</option>)}</select></label><small>Bidang pilihan berlaku khusus file ini. Bidang folder dan file lain tetap mengikuti hasil pemeriksaan awal.</small><PairPicker disabled={busy}/><small>Pasangkan hanya jika identitas dan revisinya sama. Format asli yang sudah ada tidak ditimpa.</small><button className={s.primary} disabled={busy}>Simpan dan proses ulang</button></form></details>}</div>)}</div>:null}<div className={s.actions}>{job.kind==='import'&&<a className={s.secondary} href={'/api/v2/jobs/'+job.id+'/csv'}><IconDownload/>Log CSV</a>}{canUpload&&['failed','partial'].includes(job.state)&&<button className={s.secondary} disabled={busy} onClick={()=>retry(job)}><IconRefresh/>Coba ulang yang gagal</button>}</div></section>;
 const uploadForm=()=><form key={formEpoch} className={s.form} onSubmit={upload} onChange={e=>{if(revisionMode)revisionDirty.current=true;const values:Record<string,string>={};new FormData(e.currentTarget).forEach((v,k)=>{if(typeof v==='string')values[k]=v;});setDraft(values);}}><fieldset className={s.uploadFields} disabled={busy||(!revisionMode&&(masters.loading||!!masters.error))}><div className={s.dropzone}><IconDocuments size={30}/><h3>{revisionMode?'Pilih file revisi':'Pilih file dokumen atau ZIP'}</h3><p>PDF, Word (.docx), Excel (.xlsx){!revisionMode?' atau ZIP bersubfolder':''}. Maksimal 100 MB per dokumen, 500 MB per upload.</p>{!revisionMode&&<p>Setiap file disimpan sebagai dokumen baru, termasuk bila nama, kode, atau isinya sama. Untuk revisi, gunakan Update Dokumen.</p>}<input aria-label="Pilih file" type="file" accept={revisionMode?'.pdf,.docx,.xlsx':'.pdf,.docx,.xlsx,.zip'} multiple={!revisionMode} disabled={busy} onChange={e=>{setFiles(Array.from(e.target.files||[]));setUploadJobIds([]);}}/>{files.length>0&&<ul>{files.map((f,i)=>{const identified=filenameIdentity(f.name);return <li key={i}><strong>Nama yang diterima browser: {f.name}</strong> <span>{bytes(f.size)}</span>{!revisionMode&&!/\.zip$/i.test(f.name)&&<><small className={s.subline}>Kode otomatis: {identified.code||(identified.shortName?'Perlu diisi manual':'DOC-… (kode dibuat saat penyimpanan)')}</small><small className={s.subline}>Judul otomatis: {identified.title}</small>{identified.kind&&<small className={s.subline}>Jenis otomatis: {identified.kind}{identified.department?' · '+identified.department:' · bidang dipilih manual'}</small>}{identified.shortName&&<p className={s.callout}>Nama pendek Windows terdeteksi. Nama panjang tidak dapat dipulihkan dari alias ini. {files.length===1?'Pilih ulang file dengan nama lengkap atau isi kode dan judul di bawah.':'File ini akan berstatus Perlu Pemeriksaan sampai kode dan judul lengkap diisi.'}</p>}</>}</li>;})}</ul>}</div><div className={s.formGrid}>{!revisionMode&&<><label>Kode dokumen <small>Opsional; otomatis dari nama</small><input name="code" defaultValue={draft.code||''} placeholder={singleIdentity?.code||'Otomatis dari nama lengkap'} required={!!singleIdentity?.shortName} maxLength={160} disabled={files.length!==1||files[0]?.name.endsWith('.zip')}/></label><label>Judul <small>Opsional; otomatis dari nama</small><input name="title" defaultValue={draft.title||''} placeholder={singleIdentity?.shortName?'Isi judul lengkap':singleIdentity?.title||'Otomatis dari nama lengkap'} required={!!singleIdentity?.shortName} maxLength={500} disabled={files.length!==1||files[0]?.name.endsWith('.zip')}/></label><label>Jenis dokumen<select name="kind" value={singleIdentity?.kind||draft.kind||''} required={!singleIdentity?.kind&&files.length===1&&!files[0]?.name.toLowerCase().endsWith('.zip')} disabled={!!singleIdentity?.kind} onChange={e=>setDraft(v=>({...v,kind:e.target.value}))}><option value="" disabled>Pilih jenis dokumen</option>{activeMasters('kind').map(v=><option key={v.id} value={v.value}>{v.label}</option>)}</select></label><label>Bidang<select name="department" value={(draft.manualDepartment==='on'?null:singleIdentity?.department)|| (draft.department??(editsAllDepartments(user)?'':user?.bidang||''))} required={!singleIdentity?.department&&files.length===1&&!files[0]?.name.toLowerCase().endsWith('.zip')&&editsAllDepartments(user)} disabled={!!singleIdentity?.department&&draft.manualDepartment!=='on'||!editsAllDepartments(user)} onChange={e=>setDraft(v=>({...v,department:e.target.value}))}><option value="" disabled>Pilih bidang</option>{activeMasters('department').filter(v=>editsAllDepartments(user)||departmentsMatch(v.value,user?.bidang)).map(v=><option key={v.id} value={v.value}>{v.label}</option>)}</select>{!editsAllDepartments(user)&&<small>Bidang mengikuti lingkup akun Anda.</small>}</label>{files.length===1&&!/\.zip$/i.test(files[0].name)&&<label className={s.manualDepartment}><span><input type="checkbox" name="manualDepartment" checked={draft.manualDepartment==='on'} onChange={e=>setDraft(value=>({...value,manualDepartment:e.target.checked?'on':''}))}/>Gunakan bidang pilihan untuk file ini</span><small>Pilihan manual dapat berbeda dari kode atau folder. Hak akses akun tetap berlaku.</small></label>}{uploadScope?<label>Lokasi unggahan<input readOnly value={uploadScope.replace('/', ' / ')}/></label>:<label>Kategori / folder<select name="category" value={draft.category||''} onChange={e=>setDraft(v=>({...v,category:e.target.value}))}><option value="">Tanpa kategori</option>{activeMasters('category').map(v=><option key={v.id} value={v.value}>{v.label}</option>)}</select><small>Untuk file biasa, pilih folder tujuan. Untuk ZIP, aplikasi mempertahankan struktur arsip persis seperti yang diunggah.</small></label>}</>}<label>Nomor revisi resmi<input name="revision" required defaultValue={draft.revision??(singleIdentity?.recognized?singleIdentity.revision:(pairMode?doc?.versions?.[0]?.revision||'0':'0'))} maxLength={40}/></label></div><label>{revisionMode?'Ringkasan perubahan':'Keterangan upload'}<textarea name="summary" defaultValue={draft.summary||''} required={revisionMode} rows={3} maxLength={2000} placeholder={revisionMode?'Jelaskan bagian yang diubah…':'Opsional'}/></label>{revisionMode&&<p className={s.callout}>{pairMode?'Format pendamping harus berasal dari identitas dan revisi yang sama.':'Revisi baru langsung aktif setelah validasi. Versi sebelumnya tetap disimpan dalam histori.'}</p>}{progress&&<div role="status"><span>{progress.name} · {progress.percent}%</span><progress value={progress.percent} max={100}/></div>}<div className={s.actions}><button className={s.primary} disabled={busy||!files.length}><IconPlus/>{busy?'Mengunggah…':pairMode?'Tambah format':revisionMode?'Upload revisi':'Upload dan proses'}</button>{revisionMode&&<button type="button" className={s.secondary} disabled={busy} onClick={()=>leaveRevision()}>Kembali ke detail</button>}</div>{uploadJobIds.length>1&&<p>{uploadJobIds.length} pekerjaan dibuat. Semua hasil dapat dibuka di Upload & Impor.</p>}</fieldset></form>;
 if(boot)return <main className={s.boot} role="status">Memuat ruang dokumen…</main>;
 if(!user)return <main className={s.login}><section className={s.loginIntro}><div className={s.loginMasthead}><Brand/></div><div className={s.loginCopy}><p className={s.loginUnit}>PT PLN (Persero) · Unit Pelaksana Sertifikasi</p><h1>Pengendalian dokumen mutu dalam satu register resmi.</h1><p className={s.loginDesc}>Pusat penyimpanan informasi terdokumentasi, penelusuran nomor mutu, riwayat revisi, dan evaluasi tahunan antarbidang.</p></div><div className={s.loginSpecs}><div><strong>Berkas Asli Utuh</strong><span>PDF, Word, dan Excel tervalidasi SHA-256</span></div><div><strong>Revisi Terkendali</strong><span>Perbandingan perubahan versi otomatis</span></div><div><strong>Evaluasi Tahunan</strong><span>Pencatatan status review dan audit</span></div></div></section><section className={s.loginForm}><h2>Selamat datang kembali</h2><p>Masuk menggunakan akun internal Anda.</p>{error&&<div role="alert" className={s.error}>{error}</div>}<form className={s.form} onSubmit={login}><label>Username<input name="username" autoComplete="username" required maxLength={60} placeholder="Masukkan username akun"/></label><label>Password<input name="password" type="password" autoComplete="current-password" required maxLength={200} placeholder="Masukkan password"/></label><button className={s.primary} disabled={busy}>{busy?'Memeriksa akun…':'Masuk ke ruang dokumen'}</button></form><small>Akses terbatas untuk pengguna internal PLN UP Sertifikasi yang berwenang.</small></section></main>;
 return <div className={s.shell}><aside className={s.sidebar} data-expanded={mobileMenu}><Brand/><button type="button" className={s.mobileMenu} aria-expanded={mobileMenu} aria-controls="workspace-navigation" onClick={()=>setMobileMenu(!mobileMenu)}>{mobileMenu?'Tutup menu':'Menu'}</button><div className={s.productName}>EDMS Dokumen Mutu<span>PLN UP Sertifikasi</span></div><nav id="workspace-navigation" aria-label="Navigasi utama"><div className={s.navSectionLabel}>Menu Utama</div><button aria-current={view==='dashboard'?'page':undefined} className={view==='dashboard'?s.navActive:''} onClick={()=>navigate('dashboard')}><IconDashboard/>Dashboard</button><div className={s.navGroup}><div className={`${s.navMasterHeader} ${view==='masterDashboard'?s.navMasterHeaderActive:''}`}><button aria-current={view==='masterDashboard'?'page':undefined} className={`${s.navMasterLink} ${view==='masterDashboard'?s.navActive:''}`} onClick={()=>navigate('masterDashboard')}><IconDocuments/>Master Dokumen</button><button type="button" className={`${s.navMasterToggle} ${view==='masterDashboard'?s.navMasterToggleActive:''}`} aria-expanded={navMasterOpen} aria-controls="master-documents-menu" aria-label="Tampilkan kategori Master Dokumen" onClick={()=>setNavMasterOpen(value=>!value)}><svg className={s.navChevron} aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75"><path d="m6 9 6 6 6-6"/></svg></button></div>{navMasterOpen&&<div id="master-documents-menu" className={s.navChildren}>{[['Sertifikasi','Sertifikasi',false],['Asesmen','Asesmen',true],['Konsultasi Sistem Manajemen','Konsultasi Sistem Manajemen',true]].map(([category,label,comingSoon]:any)=><button type="button" key={category} disabled={comingSoon} aria-current={masterCategory===category&&(view==='documents'||view==='detail')?'page':undefined} className={masterCategory===category&&(view==='documents'||view==='detail')?s.navActive:comingSoon?s.navDisabled:''} onClick={()=>{if(!comingSoon)navigate('documents',undefined,category);}}><IconFolder/>{label}{comingSoon&&<span className={s.navSoon}>Segera hadir</span>}</button>)}</div>}</div><button aria-current={view==='map'?'page':undefined} className={view==='map'?s.navActive:''} onClick={()=>navigate('map')}><IconPeta/>Peta Dokumen</button><button aria-current={view==='history'?'page':undefined} className={view==='history'?s.navActive:''} onClick={()=>navigate('history')}><IconClock/>Daftar Riwayat</button><div className={s.navSectionLabel}>Regulasi &amp; Operasional</div>
 {policyMenus.map(menu=><div key={menu} className={s.navGroup}>
  <button type="button" className={s.navGroupToggle} aria-expanded={openPolicy===menu} aria-controls={'nav-'+menu} onClick={()=>setOpenPolicy(openPolicy===menu?'':menu)}><IconDocuments/>{menu}<svg className={s.navChevron} aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75"><path d="m6 9 6 6 6-6"/></svg></button>
  <div id={'nav-'+menu} className={s.navChildren} hidden={openPolicy!==menu}>{openPolicy===menu&&policySections.map(section=>{
   const category=menu+'/'+section,active=category===masterCategory;
   return <button key={category} aria-current={active?'page':undefined} className={active?s.navActive:''} onClick={()=>navigate('documents',undefined,category)}><IconFolder/>{section}</button>;
  })}</div>
 </div>)}<div className={s.navGroup}><button className={s.navGroupToggle} aria-expanded={navManageOpen} aria-controls="manage-documents-menu" onClick={()=>setNavManageOpen(value=>!value)}><IconFolder/>Kelola Dokumen<svg className={s.navChevron} aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75"><path d="m6 9 6 6 6-6"/></svg></button>{navManageOpen&&<div id="manage-documents-menu" className={s.navChildren}>{[...(canUpload?[['upload','Upload & Impor',IconPlus]]:[]),['management','Kelola Dokumen',IconDocuments],...(canUpload?[['duplicates','Deteksi Duplikat',IconSearch]]:[])].map(([key,label,Icon]:any)=><button key={key} aria-current={view===key?'page':undefined} className={view===key?s.navActive:''} onClick={()=>navigate(key)}><Icon/>{label}</button>)}</div>}</div>{[...(canUpload?[['forms','Form',IconTemplate]]:[]),...(user.role==='Super user'?[['masters','Kelola Master',IconBuilding],['users','Kelola Pengguna',IconUser]]:[]),['audit','Histori Aktivitas',IconClock]].map(([key,label,Icon]:any)=><button key={key} aria-current={view===key?'page':undefined} className={view===key?s.navActive:''} onClick={()=>navigate(key)}><Icon/>{label}</button>)}</nav><div className={s.sidebarBottom}><div className={s.avatar}><IconUser size={16}/></div><div><strong>{user.fullName}</strong><span>{user.role}{user.bidang?' · '+user.bidang:''}</span></div><button title="Keluar" aria-label="Keluar" onClick={logout}><IconLogout/></button></div></aside><div className={s.workspace}><header className={s.topbar}><span className={s.topPath}><span className={s.topOrgBadge}>PT PLN (Persero) · UP Sertifikasi</span><span className={s.topSep}>/</span><strong>{view==='detail'?'Detail Dokumen':({dashboard:'Dashboard',masterDashboard:'Master Dokumen',documents:masterCategory?masterCategory.replace('/', ' / '):'Register Dokumen',map:'Peta Dokumen',history:'Daftar Riwayat',upload:'Upload & Impor',audit:'Histori Aktivitas',management:'Kelola Dokumen',duplicates:'Deteksi Duplikat',users:'Kelola Pengguna',masters:'Kelola Master',forms:'Form'} as Record<string,string>)[view]}</strong></span><div className={s.topRight}><button type="button" className={s.topQuickSearch} onClick={()=>navigate('masterDashboard')}><IconSearch size={15}/>Cari nomor mutu atau judul…<kbd>Cari</kbd></button><div className={s.notifWrap} ref={notifRef}><button type="button" className={s.notifButton} aria-label={notifCount>0?`Notifikasi review ulang (${notifCount} dokumen jatuh tempo)`:'Notifikasi review ulang'} aria-expanded={notifOpen} aria-haspopup="dialog" onClick={()=>{const next=!notifOpen;setNotifOpen(next);if(next)notifs.reload();}}><IconBell size={17}/>{notifCount>0&&<span className={s.notifBadge}>{notifCount>99?'99+':notifCount}</span>}</button>{notifOpen&&<section className={s.notifPopover} role="dialog" aria-label="Notifikasi review ulang dokumen"><div className={s.notifHead}><div><strong>Notifikasi Review Ulang</strong><span>Dokumen yang sudah direview dan melewati tenggat</span></div><button type="button" className={s.notifRefresh} onClick={()=>notifs.reload()} title="Perbarui notifikasi" aria-label="Perbarui notifikasi"><IconRefresh size={14}/></button></div><div className={s.notifBody}>{notifs.loading&&!notifs.data?<p className={s.notifEmpty} role="status">Memuat notifikasi…</p>:notifItems.length>0?<ul className={s.notifList}>{notifItems.map(item=><li key={item.id}><button type="button" className={s.notifItem} onClick={()=>{setNotifOpen(false);navigate('detail',item.id);}}><div className={s.notifItemTop}><strong>{documentDisplayTitle(item.title)}</strong><span className={s.notifDueTag}>Perlu review ulang</span></div><span className={s.notifItemMeta}>{item.code} · {item.department}</span><span className={s.notifItemDate}>{item.reviewDueAt?'Lewat tenggat · '+date(item.reviewDueAt):'Sudah jatuh tempo review'}{item.lastReviewedAt?' · Review terakhir '+date(item.lastReviewedAt):''}</span></button></li>)}</ul>:<p className={s.notifEmpty}>Tidak ada dokumen yang melewati tenggat review ulang saat ini.</p>}</div></section>}</div></div></header><main className={s.main} data-view={view}>
 {progress&&<section className={s.uploadStatus} aria-label="Upload berjalan"><p role="status"><strong>Mengunggah {progress.name}</strong> · {progress.percent}% · Anda dapat berpindah menu. Jangan tutup tab sampai selesai.</p><progress aria-label="Progres upload" value={progress.percent} max={100}/><button type="button" className={s.secondary} disabled={cancelRequested} onClick={()=>{cancelUpload.current=true;setCancelRequested(true);}}>{cancelRequested?'Membatalkan setelah bagian berjalan selesai…':'Batalkan upload berjalan'}</button></section>}
 {!progress&&uploadJobIds.length>0&&<section className={s.uploadStatus}><p role="status">{uploadJobIds.length} file telah dikirim untuk diproses. Periksa hasil validasi per pekerjaan.</p><button className={s.secondary} onClick={()=>navigate('upload')}>Lihat hasil upload</button><button className={s.textButton} onClick={()=>setUploadJobIds([])}>Tutup status upload</button></section>}
 {error&&<div role="alert" className={s.error}><IconAlertCircle/>{error}<button onClick={()=>setError('')} aria-label="Tutup pesan">Tutup</button></div>}{notice&&<div role="status" className={s.notice}><IconCheckCircle/>{notice}<button onClick={()=>setNotice('')}>Tutup</button></div>}
 {view==='masterDashboard'&&<MasterDocumentsDashboard onOpen={id=>navigate('detail',id,'Sertifikasi')} onSelect={category=>navigate('documents',undefined,category)}/> }
 {view==='masters'&&user.role==='Super user'&&<MasterManager changed={masters.reload}/>}{view==='map'&&<DocumentMap admin={user.role==='Super user'} onOpen={id=>navigate('detail',id)}/>}{view==='history'&&<RevisionHistory canEdit={canUpload} onOpen={id=>navigate('detail',id)}/>}
 {view==='forms'&&canUpload&&<FormsWorkspace user={user}/>}{view==='management'&&<DocumentManager user={user} open={id=>navigate('detail',id)}/>}
 {view==='duplicates'&&canUpload&&<DuplicateManager user={user} open={id=>navigate('detail',id)}/>}
 {view==='users'&&user.role==='Super user'&&<UserManager currentUserId={user.id}/>}
 {view==='dashboard'&&(()=>{
  const totalDocs=Number(stats?.documents||0);
  const dueDocs=Number(stats?.reviewDue||0);
  const currentDocs=Math.max(0,Number(stats?.reviewCurrent??(totalDocs-dueDocs)));
  const compliancePct=totalDocs>0?Math.round((currentDocs/totalDocs)*100):100;
  const ringCircumference=2*Math.PI*50;
  const currentDash=(compliancePct/100)*ringCircumference;
  const kindColors=['#035B71','#008BA3','#0D9488','#D97706','#64748B'];
  const kindsList:{label:string;total:number}[]=Array.isArray(stats?.byKind)&&stats.byKind.length?stats.byKind:[];
  const formatList:{ext:string;total:number}[]=Array.isArray(stats?.byFormat)?stats.byFormat:[];
  const pillarInfoMap=new Map<string,{total:number;reviewDue:number}>((stats?.byPillar||[]).map((p:any)=>[String(p.code),{total:Number(p.total||0),reviewDue:Number(p.reviewDue||0)}]));
  const pillarFolders:Record<string,string>=stats?.pillarFolders||{};
  const todayLabel=new Intl.DateTimeFormat('id-ID',{weekday:'long',day:'numeric',month:'long',year:'numeric'}).format(new Date());
  const quickHits=dashSearch.data?.searchResults||[];
  return <>
   <header className={s.workspaceHeader}>
    <div className={s.workspaceHeaderTop}>
     <div className={s.workspaceTitle}>
      <div className={s.workspaceMetaLine}>
       <span>{todayLabel}</span>
       <span aria-hidden="true">·</span>
       <span className={s.workspaceRoleTag}>{user.role}{user.bidang?' · '+user.bidang:''}</span>
      </div>
      <h1>Dashboard</h1>
      <p>Ringkasan dokumen mutu aktif dan evaluasi tahunan untuk <strong>{user.fullName}</strong>.</p>
     </div>
     <div className={s.workspaceActions}>
      <button type="button" className={s.secondary} onClick={()=>navigate('map')}><IconPeta size={15}/>Peta Dokumen</button>
      {canUpload&&<button type="button" className={s.primary} onClick={()=>navigate('upload')}><IconPlus size={15}/>Upload dokumen</button>}
     </div>
    </div>

    <div className={s.heroSearchWrap} role="search" aria-label="Pencarian cepat dokumen">
     <div className={s.heroSearchBox}>
      <IconSearch size={16}/>
      <input
       type="search"
       aria-label="Cari dokumen mutu langsung dari Dashboard"
       placeholder="Cari cepat berdasarkan judul atau nomor mutu Sertifikasi (minimal 2 huruf)…"
       value={dashQuery}
       onChange={e=>setDashQuery(e.target.value)}
      />
      {dashQuery&&<button type="button" className={s.heroSearchClear} onClick={()=>setDashQuery('')}>Bersihkan</button>}
      <button type="button" className={s.heroSearchAll} onClick={()=>navigate('masterDashboard')}>Master Dokumen</button>
     </div>
     {dashQuery.trim().length>=2&&(
      <div className={s.heroSearchResults}>
       {dashSearch.loading?<p className={s.heroSearchState} role="status">Mencari dokumen…</p>:
        dashSearch.error?<p className={s.heroSearchState} role="alert">{dashSearch.error}</p>:
        quickHits.length>0?<ul>{quickHits.slice(0,6).map(item=>(
         <li key={item.id}>
          <button type="button" onClick={()=>{setDashQuery('');navigate('detail',item.id,'Sertifikasi');}}>
           <strong>{documentDisplayTitle(item.title)}</strong>
           <span>{item.code} · {item.folderPath||item.department}</span>
          </button>
         </li>
        ))}</ul>:<p className={s.heroSearchState}>Tidak ditemukan dokumen yang cocok dengan “{dashQuery.trim()}”.</p>}
      </div>
     )}
    </div>
   </header>

   <section className={s.summaryStrip} aria-label="Ikhtisar dokumen">
    <div className={s.kpiCard}>
     <div className={s.kpiTop}>
      <span className={s.kpiLabel}>Dokumen Aktif</span>
      <span className={s.kpiIconBox} aria-hidden="true"><IconDocuments size={18}/></span>
     </div>
     <div className={s.kpiValueRow}><strong className={s.kpiValue}>{stats?.documents??'-'}</strong></div>
     <span className={s.kpiFoot}>{stats?.files?`${stats.files} berkas tersimpan (${bytes(Number(stats.bytes||0))})`:'Berkas tervalidasi SHA-256'}</span>
    </div>
    <div className={s.kpiCard}>
     <div className={s.kpiTop}>
      <span className={s.kpiLabel}>Perlu Direview</span>
      <span className={`${s.kpiIconBox} ${dueDocs>0?s.kpiIconWarn:s.kpiIconOk}`} aria-hidden="true"><IconAlertCircle size={18}/></span>
     </div>
     <div className={s.kpiValueRow}>
      <strong className={s.kpiValue}>{stats?.reviewDue??'-'}</strong>
      {stats?.reviewDue!==undefined&&<span className={dueDocs>0?s.kpiStatusWarn:s.kpiStatusOk}>{dueDocs>0?'Perlu tindakan':'Terkendali'}</span>}
     </div>
     <span className={s.kpiFoot}>{dueDocs>0?'Menunggu pemeriksaan berkala':'Seluruh dokumen telah direview'}</span>
    </div>
    <div className={s.kpiCard}>
     <div className={s.kpiTop}>
      <span className={s.kpiLabel}>Revisi Tercatat</span>
      <span className={`${s.kpiIconBox} ${s.kpiIconOk}`} aria-hidden="true"><IconCheckCircle size={18}/></span>
     </div>
     <div className={s.kpiValueRow}><strong className={s.kpiValue}>{stats?.revisions??'-'}</strong></div>
     <span className={s.kpiFoot}>Riwayat penerbitan versi aktif</span>
    </div>
    <div className={s.kpiCard}>
     <div className={s.kpiTop}>
      <span className={s.kpiLabel}>Bidang Terdaftar</span>
      <span className={s.kpiIconBox} aria-hidden="true"><IconBuilding size={18}/></span>
     </div>
     <div className={s.kpiValueRow}><strong className={s.kpiValue}>{stats?.departments??'-'}</strong></div>
     <span className={s.kpiFoot}>Cakupan unit kerja pemilik dokumen</span>
    </div>
   </section>

   <section className={s.directoryPanel} aria-labelledby="home-service">
    <div className={s.directoryHead}>
     <div>
      <h2 id="home-service">Dokumen Mutu Sertifikasi</h2>
      <p>Pilih kelompok bidang untuk langsung membuka daftar dokumen dan lampirannya.</p>
     </div>
     <div style={{display:'flex',gap:8,flexWrap:'wrap'}}><a className={s.secondary} href="/api/v2/documents/export-register"><IconDownload size={15}/>Export Daftar Induk (CSV)</a><button type="button" className={s.secondary} onClick={()=>navigate('documents',undefined,'Sertifikasi')}>Lihat Semua Kelompok</button></div>
    </div>
    <div className={s.pillarTable}>
     {[
      ['0. MM','MM','Pedoman Sistem Manajemen Mutu','Manual Mutu dan Lampiran 1 sampai 12'],
      ['1. BMK','BMK','Pengendalian Mutu, Kinerja & Umum','Prosedur dan Formulir bidang BMK'],
      ['2. BMA','BMA','Pengembangan Materi','Prosedur dan Formulir bidang BMA'],
      ['3. BST','BST','Sertifikasi Person dan Umum','Prosedur, Instruksi Kerja, dan Formulir BST']
     ].map(([badge,key,title,desc])=>{
      const info=pillarInfoMap.get(key);
      const targetId=pillarFolders[key]||null;
      return <button type="button" key={badge} className={s.pillarRow} onClick={()=>navigate('documents',undefined,'Sertifikasi',targetId)}>
       <div className={s.pillarLeft}>
        <span className={s.pillarCode}>{badge}</span>
        <div className={s.pillarInfo}>
         <strong>{title}</strong>
         <span>{desc}</span>
        </div>
       </div>
       <div className={s.pillarRight}>
        {info!==undefined&&<span className={s.pillarCount}>{info.total} dokumen</span>}
        {info!==undefined&&<span className={info.reviewDue>0?s.pillarStateWarn:s.pillarStateOk}>{info.reviewDue>0?`${info.reviewDue} perlu review`:'Terkendali'}</span>}
       </div>
      </button>;
     })}
    </div>
   </section>

   <div className={s.analyticsGrid}>
    <section className={s.panel} aria-label="Komposisi jenis dokumen">
     <div className={s.sectionHead}>
      <div><h2>Komposisi Jenis Dokumen</h2><p>Proporsi dokumen aktif menurut hierarki dokumen mutu.</p></div>
      <Badge>{totalDocs||'0'} total</Badge>
     </div>
     {kindsList.length>0&&totalDocs>0?(
      <>
       <div className={s.stackedBar} aria-hidden="true">
        {kindsList.map((k,i)=>(
         <div key={k.label} className={s.stackedSegment} style={{width:`${Math.max(2,(Number(k.total)/totalDocs)*100)}%`,background:kindColors[i%kindColors.length]}} title={`${k.label}: ${k.total}`}/>
        ))}
       </div>
       <div className={s.distList}>
        {kindsList.slice(0,5).map((k,i)=>{
         const pct=Math.round((Number(k.total)/totalDocs)*100);
         return <div key={k.label} className={s.distRow}>
          <span className={s.distDot} style={{background:kindColors[i%kindColors.length]}}/>
          <span className={s.distName}>{k.label}</span>
          <span className={s.distCount}>{k.total} dok</span>
          <span className={s.distPct}>{pct}%</span>
         </div>;
        })}
       </div>
       {formatList.length>0&&(
        <div className={s.formatSummaryRow}>
         {formatList.map(f=>(
          <span key={f.ext} className={s.formatChip}>
           <span className={s.docFormatPill} data-ext={f.ext}>{f.ext}</span>
           <strong>{f.total}</strong>
           <span>dokumen</span>
          </span>
         ))}
        </div>
       )}
      </>
     ):<p className={s.muted}>Komposisi akan terisi setelah dokumen tersedia di register.</p>}
    </section>

    <section className={s.panel} aria-label="Status kepatuhan review tahunan">
     <div className={s.sectionHead}>
      <div><h2>Status Review Tahunan</h2><p>Rasio dokumen yang sudah diperiksa terhadap antrean review.</p></div>
     </div>
     <div className={s.donutLayout}>
      <div className={s.donutWrap}>
       <svg width="142" height="142" viewBox="0 0 136 136" aria-hidden="true">
        <circle cx="68" cy="68" r="50" fill="none" stroke="#EDF2F7" strokeWidth="13"/>
        {totalDocs>0&&dueDocs>0&&<circle cx="68" cy="68" r="50" fill="none" stroke="#F59E0B" strokeWidth="13" strokeDasharray={`${ringCircumference} ${ringCircumference}`} transform="rotate(-90 68 68)"/>}
        <circle cx="68" cy="68" r="50" fill="none" stroke="#008BA3" strokeWidth="13" strokeDasharray={`${currentDash} ${ringCircumference}`} transform="rotate(-90 68 68)"/>
       </svg>
       <div className={s.donutCenter}>
        <strong>{compliancePct}%</strong>
        <span>Tereview</span>
       </div>
      </div>
      <div className={s.donutLegend}>
       <div className={s.donutLegendItem}>
        <span className={s.donutLegendLabel}><span className={s.distDot} style={{background:'#008BA3'}}/>Sudah direview</span>
        <strong>{currentDocs}</strong>
       </div>
       <div className={s.donutLegendItem}>
        <span className={s.donutLegendLabel}><span className={s.distDot} style={{background:'#F59E0B'}}/>Perlu direview</span>
        <strong>{dueDocs}</strong>
       </div>
       <button type="button" className={s.secondary} style={{width:'100%',marginTop:2}} onClick={()=>navigate('documents',undefined,'Sertifikasi')}>Buka daftar review</button>
      </div>
     </div>
    </section>
   </div>

   <div className={s.dashboardColumns}>
    <section className={s.panel}>
     <div className={s.sectionHead}>
      <div><h2>Dokumen terbaru</h2><p>Pembaruan terakhir pada daftar dokumen aktif.</p></div>
      <button className={s.textButton} onClick={()=>navigate('documents',undefined,'')}>Lihat semua</button>
     </div>
     {viewState||(stats?.recent?.length?<div className={s.recentList}>{stats.recent.map((d:any)=>{const ext=d.formats?String(d.formats).split(',')[0].toLowerCase():'';return <button className={s.recentRow} key={d.id} onClick={()=>navigate('detail',d.id)}><div className={s.fileIcon}><IconFileText size={17}/></div><div className={s.recentMain}><strong>{documentDisplayTitle(d.title)}</strong><span>{ext&&<span className={s.docFormatPill} data-ext={ext}>{ext}</span>}{d.code} · {d.department}{d.updatedAt?' · '+date(d.updatedAt):''}</span></div><div className={s.recentEnd}><Badge>Versi {d.activeVersion}</Badge>{d.revision!==undefined&&d.revision!==null&&<small>Rev {d.revision}</small>}</div></button>;})}</div>:<div className={s.empty}><IconDocuments size={34}/><h3>Daftar dokumen siap diisi</h3><p>Belum ada dokumen. Upload file atau ZIP untuk mulai menyusun daftar dokumen.</p>{canUpload&&<button className={s.secondary} onClick={()=>navigate('upload')}>Upload pertama</button>}</div>)}
    </section>

    <section className={s.panel}>
     <div className={s.sectionHead}>
      <div><h2>Akses Tata Kelola</h2><p>Modul relasi dokumen, regulasi internal, dan log audit.</p></div>
     </div>
     <div className={s.attentionCard}>
      <div className={s.attentionItem}><div><strong>Peta Hubungan Dokumen</strong><p>Hierarki Level 1 sampai 5 dari Pedoman Mutu hingga Formulir.</p></div><button className={s.secondary} onClick={()=>navigate('map')}>Buka Peta</button></div>
      <div className={s.attentionItem}><div><strong>Ketetapan &amp; Peraturan</strong><p>Direktori regulasi Lembaga dan ketetapan Internal.</p></div><button className={s.secondary} onClick={()=>navigate('documents',undefined,'Peraturan/Internal')}>Telusuri</button></div>
      <div className={s.attentionItem}><div><strong>Histori Aktivitas</strong><p>Catatan unggahan, revisi, konversi, dan unduhan pengguna.</p></div><button className={s.secondary} onClick={()=>navigate('audit')}>Riwayat</button></div>
      {(stats?.auditChecklist?.missingDate>0||stats?.auditChecklist?.missingCode>0)&&<div className={s.attentionItem}><div><strong>Pemeriksaan Metadata (Siap Audit)</strong><p>{stats.auditChecklist.missingDate} tanpa tgl pengesahan · {stats.auditChecklist.missingCode} tanpa nomor mutu resmi.</p></div><button className={s.secondary} onClick={()=>navigate('detail',stats.auditChecklist.sample?.[0]?.id)}>Lengkapi</button></div>}
     </div>
     {favorites.length>0&&<div style={{marginTop:16,paddingTop:14,borderTop:'1px solid var(--line)'}}><h3 style={{fontSize:14,marginBottom:8}}>Dokumen Favorit Saya ({favorites.length})</h3><div className={s.recentList}>{favorites.slice(0,5).map(fav=><button key={fav.id} className={s.recentRow} onClick={()=>navigate('detail',fav.id)}><div className={s.recentMain}><strong>{documentDisplayTitle(fav.title)}</strong><span>{fav.code} · {fav.department}</span></div></button>)}</div></div>}
    </section>
   </div>
  </>;
 })()}
 {view==='documents'&&(masterCategory==='Ketetapan/Lembaga'||masterCategory==='Peraturan/Lembaga'?<PolicyLembagaView menu={masterCategory.startsWith('Ketetapan')?'Ketetapan':'Peraturan'} canUpload={canUpload} userDepartment={user.bidang} onOpen={id=>navigate('detail',id)}/>:<FileExplorer key={(masterCategory||'all')+'-'+(targetFolderId||'root')+'-'+registerVisit} initialCategory={masterCategory||undefined} initialFolderId={targetFolderId} onAll={()=>navigate('documents',undefined,'')} user={user} open={id=>navigate('detail',id)} onUpload={()=>navigate('upload',undefined,isPolicySection(masterCategory)?masterCategory:'')} canUpload={canUpload}/>)}
 {view==='upload'&&<><div className={s.pageHead}><div><h1>Upload & impor</h1><p>File asli disimpan utuh. Kegagalan tiap file tercatat dan dapat ditindaklanjuti.</p></div></div>{canUpload?<section className={s.panel}>{masters.loading&&<p role="status">Memuat pilihan master…</p>}{masters.error&&<p role="alert" className={s.error}>{masters.error}<button onClick={masters.reload}>Coba lagi pilihan master</button></p>}{!masters.loading&&!masters.error&&(!activeMasters('kind').length||!activeMasters('department').some(v=>editsAllDepartments(user)||departmentsMatch(v.value,user?.bidang)))&&<p className={s.callout}>Pilihan jenis atau bidang belum tersedia untuk akun ini. Hubungi Admin untuk mengaktifkan master.</p>}{uploadForm()}</section>:<p>Anda tidak mempunyai hak upload.</p>}{selectedJob&&jobPanel(selectedJob)}<section className={s.panel}><div className={s.sectionHead}><h2>Aktivitas pemrosesan</h2><button className={s.textButton} onClick={()=>loadView()}>Muat ulang</button></div>{viewState|| (jobs.length?jobs.map(j=><button key={j.id} className={s.recentRow} onClick={async()=>{try{setSelectedJob(await api('jobs/'+j.id));}catch(e:any){setError(e.message);}}}><IconClock/><div><strong>{j.kind==='import'?'Impor dokumen':'Konversi format'}</strong><span>{j.id.slice(0,8)}{j.createdAt?' · '+date(j.createdAt):''}</span></div><Badge tone={['failed','partial'].includes(j.state)?'yellow':'blue'}>{stateNames[j.state]||j.state}</Badge></button>):<p className={s.muted}>Belum ada pekerjaan.</p>)}</section></>}
 {view==='detail'&&<><button className={s.back} onClick={()=>{if(history.state?.fromView)history.back();else navigate('documents');}}><IconArrowLeft/>Kembali</button>{doc?<><div className={s.pageHead}><div><div className={s.documentCode}>{doc.code} · Revisi {doc.versions?.find(v=>v.number===doc.activeVersion)?.revision??'belum tercatat'}</div><h1>{documentDisplayTitle(doc.title)}</h1><p>{doc.kind} · {doc.department}{doc.category?' · '+doc.category:''}</p></div><div style={{display:'flex',alignItems:'center',gap:8}}><button type="button" className={s.secondary} onClick={()=>toggleFav({id:doc.id,code:doc.code,title:doc.title,department:doc.department})}>{isFav(doc.id)?'★ Tersimpan di Favorit':'☆ Simpan ke Favorit'}</button><Badge tone="green">{doc.status} · Versi {doc.activeVersion}</Badge></div></div><div className={s.detailGrid}><section><div className={s.panel}>{revisionMode?<><h2>{pairMode?'Tambah format pendamping':'Update dokumen'}</h2><p>Basis versi {doc.activeVersion} · {doc.code}</p>{uploadForm()}</>:<><div className={s.sectionHead}><h2>Format tersedia</h2>{doc.canEdit&&<button className={s.primary} disabled={uploadBusy.current} onClick={()=>{setFiles([]);setDraft({});revisionDirty.current=false;revisionSnapshot.current=doc;setPairMode(false);setRevisionMode(true);}}><IconPlus/>Update dokumen</button>}</div>{doc.versions?.[0]?.files.some(f=>f.extension==='pdf')&&<label style={{display:'inline-flex',alignItems:'center',gap:8,fontSize:12.5,fontWeight:560,color:'var(--ink-secondary)',marginBottom:12,cursor:'pointer'}}><input type="checkbox" checked={useWatermark} onChange={e=>setUseWatermark(e.target.checked)} style={{width:15,height:15,accentColor:'var(--pln-deep)'}}/>Sertakan watermark kendali (TERKENDALI · Nama &amp; Tanggal) saat unduh PDF</label>}{doc.versions?.[0]?.files.map(f=><div className={s.formatRow} key={f.id}><div className={`${s.extension} ${f.extension==='pdf'?s.pdf:''}`}>{f.extension.toUpperCase()}</div><div><strong>{f.name}</strong><span className={s.subline}>{f.origin==='converted'?'Hasil konversi':'File asli'} · {bytes(f.size)}</span>{f.note&&<p className={s.fileNote}>{f.note}</p>}</div><div className={s.actions}>{['pdf','xlsx'].includes(f.extension)&&<button className={s.secondary} onClick={()=>setPreview(f)}>Preview</button>}{doc.canEdit&&canSign&&!['Ketetapan','Peraturan'].includes(doc.category?.split('/')[0]||'')&&f.extension==='pdf'&&<button className={s.secondary} onClick={()=>{setPreview(null);setStudio({mode:'sign',file:f});}}><IconEditor size={15}/>Tanda tangan</button>}{doc.canEdit&&['docx','xlsx'].includes(f.extension)&&<button className={s.secondary} onClick={()=>{setPreview(null);setStudio({mode:'docx',file:f});}}><IconEditor size={15}/>Edit di web</button>}<button className={s.secondary} onClick={()=>download(f)}><IconDownload/>Download</button>{doc.canEdit&&f.origin==='original'&&<button className={s.textButton} disabled={busy} onClick={()=>convert(f,f.extension==='pdf'?'docx':'pdf')}>{f.extension==='pdf'?'Konversi ke Word':'Konversi ke PDF'}</button>}{doc.canEdit&&<button type="button" className={s.danger} disabled={busy} onClick={async()=>{if(!window.confirm(`Hapus file "${f.name}"?`))return;setBusy(true);setError('');try{await api('files/'+f.id,{method:'DELETE'});setNotice('File berhasil dihapus.');await loadDoc(doc.id);}catch(e:any){setError(e.message);}finally{setBusy(false);}}}>Hapus</button>}</div></div>)}{doc.canEdit&&<button className={s.textButton} disabled={uploadBusy.current} onClick={()=>{setFiles([]);setDraft({});revisionDirty.current=false;revisionSnapshot.current=doc;setPairMode(true);setRevisionMode(true);}}>Tambah format untuk revisi yang sama</button>}{studio?.mode==='sign'&&<PdfSignatureStudio key={'sign-'+studio.file.id+'-'+doc.activeVersion} fileId={studio.file.id} fileName={studio.file.name} doc={{id:doc.id,code:doc.code,title:doc.title,activeVersion:doc.activeVersion,lockVersion:doc.lockVersion,revision:doc.versions?.[0]?.revision||'0'}} defaultSigner={user.fullName} onClose={()=>setStudio(null)} onSaved={async()=>{setStudio(null);setNotice('Salinan PDF bertanda tangan berhasil disimpan pada versi aktif ini.');await loadDoc(doc.id);}}/>}{studio?.mode==='docx'&&<DocxWebEditor key={'docx-'+studio.file.id+'-'+doc.activeVersion} fileId={studio.file.id} fileName={studio.file.name} doc={{id:doc.id,code:doc.code,title:doc.title,activeVersion:doc.activeVersion,lockVersion:doc.lockVersion,revision:doc.versions?.[0]?.revision||'0'}} onClose={()=>setStudio(null)} onSaved={async(savedNewVersion)=>{setStudio(null);setNotice(savedNewVersion?'Perubahan dokumen berhasil disimpan sebagai versi aktif baru dan tercatat di Histori Revisi.':'Editor ditutup. Belum ada versi baru yang tersimpan — pastikan Anda mengedit lalu menekan Ctrl+S di dalam editor.');await loadDoc(doc.id);}}/>}{preview&&<div className={s.preview}><div className={s.sectionHead}><h3>Preview {preview.extension==='xlsx'?'Excel':'PDF'}</h3><button className={s.textButton} onClick={()=>setPreview(null)}>Tutup preview</button></div>{preview.extension==='xlsx'?<WorkbookPreview key={preview.id} fileId={preview.id}/>:<iframe title={'Preview '+preview.name} src={'/api/v2/files/'+preview.id+'?preview=1'}/>}</div>}</>}</div>{selectedJob&&jobPanel(selectedJob)}</section><aside className={s.panel}><h2>Identitas dokumen</h2><dl><dt>Kode</dt><dd>{doc.code}</dd><dt>Versi aktif</dt><dd>{doc.activeVersion}</dd><dt>Revisi resmi</dt><dd>{doc.versions?.[0]?.revision}</dd><dt>Tanggal pengesahan</dt><dd>{doc.documentDate?new Intl.DateTimeFormat('id-ID',{dateStyle:'long',timeZone:'UTC'}).format(new Date(doc.documentDate.slice(0,10)+'T00:00:00Z')):'Belum tercatat'}</dd><dt>Diperbarui</dt><dd>{date(doc.updatedAt)}</dd><dt>ID dokumen</dt><dd className={s.id}>{doc.id}</dd></dl>{user.role==='Super user'&&doc.canEdit&&<form key={doc.lockVersion} className={s.form} onSubmit={async e=>{
     e.preventDefault();const documentDate=String(new FormData(e.currentTarget).get('approvalDate')||'')||null;
     if(!documentDate&&(!doc.documentDate||!window.confirm('Hapus tanggal pengesahan dokumen ini?')))return;
     setBusy(true);setError('');try{const result=await post('document-actions',{action:'metadata',reason:'Pengaturan tanggal pengesahan',documentDate,documents:[{id:doc.id,expectedVersion:doc.activeVersion,lockVersion:doc.lockVersion}]});
      if(!result.results?.[0]?.ok)throw new Error(result.results?.[0]?.error||'Gagal menyimpan tanggal pengesahan.');
      setNotice('Tanggal pengesahan tersimpan.');await loadDoc(doc.id);
     }catch(e:any){setError(e.message);}finally{setBusy(false);}
    }}><label>Ubah tanggal pengesahan<input type="date" name="approvalDate" defaultValue={doc.documentDate?.slice(0,10)||''}/></label><button className={s.secondary} disabled={busy}>Simpan tanggal pengesahan</button></form>}<p className={s.muted}>Pasangkan format melalui pencarian kode atau judul pada hasil impor.</p></aside></div><section className={s.panel}><div className={s.sectionHead}><div><h2>Histori revisi ({doc.versions?.length||0} versi)</h2><p>Riwayat perubahan khusus dokumen ini. Versi arsip lama dapat dipulihkan atau dihapus agar tidak menumpuk.</p></div></div>{doc.versions?.map((v,index,versions)=><details key={v.id} className={s.version} open={v.number===doc.activeVersion}><summary>Versi {v.number} · Revisi {v.revision} {v.number===doc.activeVersion?<Badge tone="green">Versi Aktif</Badge>:<Badge tone="blue">Arsip</Badge>} <span>{date(v.createdAt)}</span></summary><p><strong>Ringkasan:</strong> {v.summary}</p><small>Pengubah: {v.actorName} · Berkas: {v.files.map(f=>`${f.name} (${bytes(f.size)})`).join(', ')}</small>{versions[index+1]&&<RevisionComparison before={versions[index+1]} after={v}/>} {doc.canEdit&&doc.status==='Aktif'&&v.number!==doc.activeVersion&&<RestoreVersion doc={doc} version={v.number} refresh={()=>loadDoc(doc.id)}/>}<div className={s.actions}>{v.files.map(f=><button key={f.id} className={s.secondary} onClick={()=>download(f)}><IconDownload/>{f.extension.toUpperCase()}{f.origin==='converted'?' (turunan)':''}</button>)}{doc.canEdit&&<button type="button" className={s.secondary} disabled={busy} onClick={async()=>{const nextRev=window.prompt('Nomor revisi resmi (mis. 00, 01, 02):',v.revision);if(nextRev===null||!nextRev.trim())return;const nextSum=window.prompt('Ringkasan / nama perubahan versi ini:',v.summary);if(nextSum===null||!nextSum.trim())return;setBusy(true);setError('');try{await api(`documents/${doc.id}/versions/${v.number}`,{method:'PATCH',body:JSON.stringify({revision:nextRev.trim(),summary:nextSum.trim()})});setNotice(`Versi ${v.number} diperbarui menjadi Revisi ${nextRev.trim()}.`);await loadDoc(doc.id);}catch(e:any){setError(e.message);}finally{setBusy(false);}}}>Edit revisi</button>}{user.role==='Super user'&&v.number!==doc.activeVersion&&<button type="button" className={s.danger} disabled={busy} onClick={async()=>{if(!window.confirm(`Hapus permanen Versi ${v.number} (Revisi ${v.revision}) dari histori dokumen ini? Penomoran versi yang tersisa akan dirapikan otomatis.`))return;setBusy(true);setError('');try{await api(`documents/${doc.id}/versions/${v.number}`,{method:'DELETE'});setNotice(`Versi ${v.number} berhasil dihapus dan penomoran versi dirapikan otomatis.`);await loadDoc(doc.id);}catch(e:any){setError(e.message);}finally{setBusy(false);}}}>Hapus versi ini</button>}</div></details>)}</section></>:<div>{detail.error?<div role="alert" className={s.error}>{detail.error}<button onClick={detail.reload}>Coba lagi detail</button></div>:docId?<p role="status">Memuat detail dokumen…</p>:<p role="alert">Pilih dokumen dari daftar untuk membuka detail.</p>}</div>}</>}
 {view==='detail'&&doc&&<DocumentTools key={doc.id} doc={doc} user={user} refresh={()=>loadDoc(doc.id)}/>}
 {view==='audit'&&<><div className={s.pageHead}><div><h1>Histori aktivitas</h1><p>{user.role==='Super user'?'Jejak perubahan dan akses seluruh pengguna.':'Jejak aktivitas akun Anda.'}</p></div></div><section className={s.panel}>{viewState|| (events.length?<div className={s.tableScroll} data-record-region><table><thead><tr><th>Waktu</th><th>Pengguna</th><th>Aktivitas</th><th>Rincian</th></tr></thead><tbody>{events.map(e=><tr key={e.id}><td data-label="Waktu" className={s.nowrap}>{date(e.createdAt)}</td><td data-label="Pengguna">{e.actorName}</td><td data-label="Aktivitas">{e.action.replaceAll('_',' ')}</td><td data-label="Rincian"><details><summary>Lihat rincian</summary><pre>{JSON.stringify(typeof e.context==='string'?JSON.parse(e.context):e.context,null,2)}</pre></details>{e.documentId&&<button className={s.textButton} onClick={()=>navigate('detail',e.documentId)}>Buka dokumen</button>}</td></tr>)}</tbody></table></div>:<div className={s.empty}><IconClock size={35}/><h3>Belum ada aktivitas</h3></div>)}<div className={s.pagination}><span>Halaman {auditPage} · {auditTotal} aktivitas</span><button className={s.secondary} disabled={resource.loading||!!resource.error||auditPage<=1} onClick={()=>setAuditPage(p=>p-1)}>Sebelumnya</button><button className={s.secondary} disabled={resource.loading||!!resource.error||auditPage*30>=auditTotal} onClick={()=>setAuditPage(p=>p+1)}>Berikutnya</button></div></section></>}
 </main><footer className={s.footer}><span>PT PLN (Persero) Unit Pelaksana Sertifikasi</span><span>Electronic Document Management System</span></footer></div><dialog ref={dialog} className={s.dialog} aria-labelledby="conversion-warning-title" aria-describedby="conversion-warning-text" onCancel={()=>setConverted(null)} onClose={()=>setConverted(null)}><div className={s.dialogIcon}><IconAlertCircle size={27}/></div><h2 id="conversion-warning-title">Periksa dokumen hasil konversi</h2><p id="conversion-warning-text">{warning}</p>{converted?.note&&<p className={s.callout}>{converted.note}</p>}<div className={s.actions}><button className={s.secondary} autoFocus onClick={()=>setConverted(null)}>Batal</button><button className={s.primary} disabled={busy} onClick={confirmDownload}>Lanjutkan Download</button></div></dialog><SmartAssistant onOpenDocument={id=>navigate('detail',id)} onNavigate={(t,cat)=>navigate(t,undefined,cat)}/></div>;
}
