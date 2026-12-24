import {isPolicySection} from './register-category.mjs';
import {askAssistant} from './assistant.mjs';
import {assertVersionPair,inspectVersion} from './version-inspection.mjs';
import {reviewStatusSql,reviewColumns,reviewFields} from './review-schedule.mjs';
import {NextResponse} from 'next/server';
import bcrypt from 'bcryptjs';
import fs from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {Readable} from 'node:stream';
import {query,withTransaction,rows} from './db.mjs';
import {id,hash,safePath,ensure,fail,text,validName,extension,editable,mime} from './core.mjs';
import {actor,origin,rate,audit,requireEditor,cookie,token,verify} from './security.mjs';
import {document,detail,listDocuments,reorderDocuments,uploadedFile,assemble} from './documents.mjs';
import {management} from './management-api.mjs';
import {mutateDocument} from './management.mjs';
import {requireMaster} from './masters.mjs';
import {filenameIdentity} from './filename-identity.mjs';
import {skipImportItem,resolveImportItem} from './import-actions.mjs';
import {editsAllDepartments} from './document-classification.mjs';
import {listDocumentMap,updateDocumentMap,readRegisteredDocumentDate} from './document-map.mjs';
import {markDocumentReviewed,resetDocumentReview,scheduleDocumentReview} from './document-review.mjs';
import {getPdfPagePreview,applyPdfSignature,readDocxEditableContent,saveDocxEditableContent} from './document-editor.mjs';
import {getOnlyOfficeConfig,handleOnlyOfficePublic} from './onlyoffice.mjs';
import {zohoWebhook,zohoForms} from './zoho.mjs';
const MAX_CHUNK=4*1024*1024;
async function body(req,max=32768){const reader=req.body?.getReader();if(!reader)return Buffer.alloc(0);let size=0;const chunks=[];while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>max){await reader.cancel();fail('Payload terlalu besar',413);}chunks.push(value);}return Buffer.concat(chunks);}
const json=async req=>{try{return JSON.parse((await body(req,131072)).toString());}catch(e){if(e.status)throw e;fail('JSON tidak valid');}};
function response(value,status=200){return NextResponse.json(value,{status,headers:{'Cache-Control':'no-store'}});}
function uuid(value){if(!/^[a-f0-9-]{36}$/i.test(value||''))fail('ID tidak valid');return value;}
async function getFile(fileId,user){const [f]=await query('SELECT f.*,v.document_id,v.number,d.active_version,d.owner_id,d.department,d.status FROM v2_files f JOIN v2_versions v ON v.id=f.version_id JOIN v2_documents d ON d.id=v.document_id WHERE f.id=?',[uuid(fileId)]);if(!f)fail('File tidak ditemukan',404);if(f.status==='Sampah')fail('Pulihkan dokumen dari Sampah sebelum download',403);if((f.number!==f.active_version||f.status!=='Aktif')&&!editable(user,{ownerId:f.owner_id,department:f.department}))fail('Tidak memiliki akses versi arsip',403);return f;}
export async function handle(req,segments){try{
 const method=req.method,url=new URL(req.url),[area,key,operation]=segments;
 // Webhook Zoho datang dari server Zoho (tanpa Origin/sesi); dilindungi kunci per form.
 const hook=await zohoWebhook(req,segments,{body,response});if(hook)return hook;
 const ooPublic=await handleOnlyOfficePublic(req,segments,{json,response});if(ooPublic)return ooPublic;
 if(method!=='GET'&&method!=='HEAD')origin(req);
 if(area==='health'&&method==='GET'){try{await query('SELECT 1');await ensure();return response({ok:true,version:'2.1.11',database:true});}catch{return response({ok:false,error:'Database atau storage belum siap'},503);}}
 if(area==='login'&&method==='POST'){
  await rate(req,'login',20);const data=await json(req),username=text(data.username,60);const [u]=await query('SELECT u.id,u.username,u.full_name fullName,u.password_hash,u.bidang,r.name role FROM users u JOIN roles r ON r.id=u.role_id WHERE u.username=? AND u.is_active=1',[username]);
  if(!u||typeof data.password!=='string'||data.password.length>200||!await bcrypt.compare(data.password,u.password_hash))fail('Username atau password salah',401);
  const result=response({user:{id:u.id,username:u.username,fullName:u.fullName,role:u.role,bidang:u.bidang}});result.cookies.set(cookie(),await token({uid:u.id}),{httpOnly:true,secure:process.env.COOKIE_SECURE==='true'||url.protocol==='https:',sameSite:'lax',path:'/',maxAge:28800});await audit(null,u,req,'LOGIN');return result;
 }
 const user=await actor(req);
 if(area==='assistant'&&method==='POST'){
  const data=await json(req);
  return response(await askAssistant(data?.question||'',user));
 }
 if(area==='revision-history'){
  if(method==='GET'&&!key){
   const dept=url.searchParams.get('department')?.trim()||'';
   const year=url.searchParams.get('year')?.trim()||'';
   const search=url.searchParams.get('search')?.trim()||'';
   const sort=url.searchParams.get('sort')||'date';
   const clauses=["d.status<>'Sampah'","COALESCE(d.category,'') NOT LIKE 'Ketetapan%'","COALESCE(d.category,'') NOT LIKE 'Peraturan%'"];
   const args=[];
   if(dept){clauses.push('d.department=?');args.push(dept);}
   if(year&&/^\d{4}$/.test(year)){clauses.push('YEAR(v.created_at)=?');args.push(Number(year));}
   if(search){const term='%'+search+'%';clauses.push('(d.code LIKE ? OR d.title LIKE ? OR d.department LIKE ? OR v.summary LIKE ? OR v.revision LIKE ?)');args.push(term,term,term,term,term);}
   const orderSql=sort==='department'?'d.department ASC, v.created_at DESC':sort==='year'?'YEAR(v.created_at) DESC, d.department ASC, v.created_at DESC':'v.created_at DESC, v.number DESC';
   const rowsFound=await query(`SELECT v.id,v.document_id documentId,v.number,v.revision,v.summary,v.snapshot_json snapshotJson,v.created_at createdAt,YEAR(v.created_at) year,d.code,d.title,d.department,d.category,u.full_name actorName FROM v2_versions v JOIN v2_documents d ON d.id=v.document_id LEFT JOIN users u ON u.id=v.actor_id WHERE ${clauses.join(' AND ')} ORDER BY ${orderSql} LIMIT 500`,args);
   const items=rowsFound.map(r=>{
    let snap={};try{snap=r.snapshotJson?JSON.parse(r.snapshotJson):{};}catch{}
    if(snap.historyHidden)return null;
    const hm=snap.historyMeta||{};
    return {id:r.id,documentId:r.documentId,version:Number(r.number),revision:r.revision||'00',createdAt:r.createdAt,year:Number(r.year),department:r.department,code:r.code,title:r.title,pages:hm.pages||'-',beforeText:hm.beforeText||'-',afterText:hm.afterText||r.summary||'-',note:hm.note||'',actorName:r.actorName||'-'};
   }).filter(Boolean);
   if(url.searchParams.get('export')==='csv'){
    const esc=v=>'"'+String(v??'').replaceAll('"','""').replace(/^[=+@-]/,"'$&")+'"';
    const fmtDate=v=>{try{const d=new Date(String(v).replace(' ','T'));return `${String(d.getDate()).padStart(2,'0')}.${String(d.getMonth()+1).padStart(2,'0')}.${d.getFullYear()}`;}catch{return String(v||'');}};
    const header=['No','Tanggal Perubahan','Bidang','Halaman','No Dokumen','Judul Dokumen','Revisi','Perubahan - Sebelum','Perubahan - Sesudah','Keterangan'];
    const csv='\uFEFF'+[header,...items.map((it,i)=>[i+1,fmtDate(it.createdAt),it.department,it.pages,it.code,it.title,it.revision,it.beforeText,it.afterText,it.note])].map(row=>row.map(esc).join(',')).join('\r\n');
    const today=new Date().toISOString().slice(0,10);
    return new Response(csv,{headers:{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':`attachment; filename="Riwayat-Perubahan-Dokumen-Mutu-${today}.csv"`,'Cache-Control':'private, no-store'}});
   }
   const depts=await query("SELECT DISTINCT department FROM v2_documents WHERE status<>'Sampah' AND COALESCE(category,'') NOT LIKE 'Ketetapan%' AND COALESCE(category,'') NOT LIKE 'Peraturan%' AND department<>'' ORDER BY department");
   const years=await query("SELECT DISTINCT YEAR(created_at) y FROM v2_versions ORDER BY y DESC");
   return response({items,departments:depts.map(x=>x.department),years:years.map(x=>Number(x.y)).filter(Boolean)});
  }
  if(method==='POST'&&key==='delete'){
   requireEditor(user);
   const data=await json(req);
   const mode=data.mode==='all'?'all':'selected';
   const ids=Array.isArray(data.ids)?data.ids.filter(x=>typeof x==='string'&&/^[a-f0-9-]{36}$/i.test(x)):[];
   if(mode==='selected'&&!ids.length)fail('Pilih minimal satu baris riwayat untuk dihapus.',400);
   let removed=0;
   await withTransaction(async c=>{
    const targets=mode==='all'
     ?await rows(c,"SELECT v.id,v.snapshot_json FROM v2_versions v JOIN v2_documents d ON d.id=v.document_id WHERE d.status<>'Sampah'")
     :await rows(c,'SELECT id,snapshot_json FROM v2_versions WHERE id IN ('+ids.map(()=>'?').join(',')+')',ids);
    for(const v of targets){
     let snap={};try{snap=v.snapshot_json?JSON.parse(v.snapshot_json):{};}catch{}
     if(!snap.historyHidden){
      snap.historyHidden=true;
      await rows(c,'UPDATE v2_versions SET snapshot_json=? WHERE id=?',[JSON.stringify(snap),v.id]);
      removed++;
     }
    }
    await audit(c,user,req,'CLEAR_REVISION_HISTORY',null,{mode,removed});
   });
   return response({ok:true,removed});
  }
  if(method==='PATCH'&&key){
   requireEditor(user);
   const verId=uuid(key);
   const data=await json(req);
   await withTransaction(async c=>{
    const [v]=await rows(c,'SELECT v.*,d.department,d.owner_id FROM v2_versions v JOIN v2_documents d ON d.id=v.document_id WHERE v.id=? FOR UPDATE',[verId]);
    if(!v)fail('Baris riwayat tidak ditemukan',404);
    requireEditor(user,{ownerId:v.owner_id,department:v.department});
    let snap={};try{snap=v.snapshot_json?JSON.parse(v.snapshot_json):{};}catch{}
    snap.historyMeta={
     pages:String(data.pages??'-').slice(0,120),
     beforeText:String(data.beforeText??'-').slice(0,4000),
     afterText:String(data.afterText??v.summary??'-').slice(0,4000),
     note:String(data.note??'').slice(0,1000)
    };
    await rows(c,'UPDATE v2_versions SET snapshot_json=? WHERE id=?',[JSON.stringify(snap),verId]);
    await audit(c,user,req,'EDIT_REVISION_HISTORY',v.document_id,{versionId:verId,version:v.number});
   });
   return response({ok:true});
  }
  fail('Metode Daftar Riwayat tidak didukung',405);
 }
 if(area==='document-map'){
  if(method==='GET'&&!key)return response(await listDocumentMap());
  if(method==='PATCH'&&key)return response(await updateDocumentMap(key,await json(req),user,req));
  if(method==='POST'&&key&&operation==='read-date')return response(await readRegisteredDocumentDate(key,user,req));
  fail('Aksi Peta Dokumen tidak didukung',405);
 }
 const managed=await management(req,segments,user,json,response);if(managed)return managed;
 const formResult=await zohoForms(req,segments,user,{body,response});if(formResult)return formResult;
 if(area==='me')return response({user,canUpload:editable(user),canSign:Boolean(user.canSign)});
 if(area==='logout'&&method==='POST'){await audit(null,user,req,'LOGOUT');const r=response({ok:true});r.cookies.set(cookie(),'',{httpOnly:true,path:'/',maxAge:0});return r;}
 if(area==='stats'&&method==='GET'){
  const [stats]=await query("SELECT COUNT(*) documents,COALESCE(SUM(active_version-1),0) revisions,COUNT(DISTINCT department) departments,COALESCE(SUM(CASE WHEN ("+reviewStatusSql+") <> 'current' THEN 1 ELSE 0 END),0) reviewDue,COALESCE(SUM(CASE WHEN ("+reviewStatusSql+") = 'current' THEN 1 ELSE 0 END),0) reviewCurrent,COALESCE(SUM(CASE WHEN ("+reviewStatusSql+") = 'overdue' THEN 1 ELSE 0 END),0) reviewOverdue,COALESCE(SUM(CASE WHEN ("+reviewStatusSql+") = 'version_changed' THEN 1 ELSE 0 END),0) reviewVersionChanged,COALESCE(SUM(CASE WHEN ("+reviewStatusSql+") = 'unreviewed' THEN 1 ELSE 0 END),0) reviewUnreviewed FROM v2_documents d WHERE status='Aktif'");
  const [files]=await query('SELECT COUNT(*) files,COALESCE(SUM(size),0) bytes FROM v2_files');
  const recent=await query("SELECT d.id,d.code,d.title,d.department,d.kind,d.document_date documentDate,d.active_version activeVersion,d.updated_at updatedAt,(SELECT v.revision FROM v2_versions v WHERE v.document_id=d.id AND v.number=d.active_version LIMIT 1) revision,(SELECT GROUP_CONCAT(DISTINCT f.extension ORDER BY f.extension SEPARATOR ',') FROM v2_files f JOIN v2_versions v ON v.id=f.version_id WHERE v.document_id=d.id AND v.number=d.active_version) formats,("+reviewStatusSql+") reviewStatus FROM v2_documents d WHERE d.status='Aktif' ORDER BY d.updated_at DESC LIMIT 6");
  const dueList=await query("SELECT d.id,d.code,d.title,d.department,d.kind,d.active_version activeVersion,("+reviewStatusSql+") reviewStatus FROM v2_documents d WHERE d.status='Aktif' AND ("+reviewStatusSql+") <> 'current' ORDER BY FIELD(("+reviewStatusSql+"),'overdue','version_changed','unreviewed'),d.updated_at DESC LIMIT 5");
  const byKind=await query("SELECT kind label,COUNT(*) total FROM v2_documents WHERE status='Aktif' GROUP BY kind ORDER BY total DESC");
  const byDepartment=await query("SELECT department label,COUNT(*) total FROM v2_documents WHERE status='Aktif' GROUP BY department ORDER BY total DESC");
  const byFormat=await query("SELECT f.extension ext,COUNT(DISTINCT d.id) total FROM v2_documents d JOIN v2_versions v ON v.document_id=d.id AND v.number=d.active_version JOIN v2_files f ON f.version_id=v.id WHERE d.status='Aktif' GROUP BY f.extension ORDER BY total DESC");
  const byPillar=await query("SELECT pillar code,COUNT(*) total,SUM(due) reviewDue FROM (SELECT CASE WHEN d.category LIKE '0. MM%' OR d.category LIKE '%/0. MM%' OR d.category LIKE '%Dokumen Wajib%' THEN 'MM' WHEN d.category LIKE '1. BMK%' OR d.category LIKE '%BMK%' THEN 'BMK' WHEN d.category LIKE '2. BMA%' OR d.category LIKE '%BMA%' THEN 'BMA' WHEN d.category LIKE '3. BST%' OR d.category LIKE '%BST%' THEN 'BST' ELSE 'OTHER' END pillar,CASE WHEN ("+reviewStatusSql+") <> 'current' THEN 1 ELSE 0 END due FROM v2_documents d WHERE d.status='Aktif') p GROUP BY pillar");
  const pillarFolderRows=await query("SELECT id,name,relative_path relativePath,category FROM v2_folder_nodes WHERE is_deleted=0 AND (name LIKE '0. MM%' OR name LIKE '1. BMK%' OR name LIKE '2. BMA%' OR name LIKE '3. BST%') ORDER BY LENGTH(relative_path),name");
  const pillarFolders={};
  for(const row of pillarFolderRows){
   const key=/^0\.\s*MM\b/i.test(row.name)?'MM':/^1\.\s*BMK\b/i.test(row.name)?'BMK':/^2\.\s*BMA\b/i.test(row.name)?'BMA':/^3\.\s*BST\b/i.test(row.name)?'BST':'';
   if(key&&!pillarFolders[key])pillarFolders[key]=row.id;
  }
  const [auditMeta]=await query("SELECT SUM(CASE WHEN document_date IS NULL THEN 1 ELSE 0 END) missingDate,SUM(CASE WHEN code LIKE 'DOC-%' THEN 1 ELSE 0 END) missingCode FROM v2_documents WHERE status='Aktif'");
  const auditSample=await query("SELECT id,code,title,department,document_date documentDate FROM v2_documents WHERE status='Aktif' AND (document_date IS NULL OR code LIKE 'DOC-%') ORDER BY updated_at DESC LIMIT 5");
  const recentAudit=await query('SELECT id,actor_name actorName,action,document_id documentId,created_at createdAt FROM v2_audit'+(user.role==='Super user'?'':' WHERE actor_id=?')+' ORDER BY id DESC LIMIT 5',user.role==='Super user'?[]:[user.id]);
  return response({...stats,...files,recent,dueList,byKind,byDepartment,byFormat,byPillar,pillarFolders,auditChecklist:{missingDate:Number(auditMeta?.missingDate||0),missingCode:Number(auditMeta?.missingCode||0),sample:auditSample},recentAudit});
 }
 if(area==='notifications'&&key==='dispatch'&&method==='POST'){
  if(user.role!=='Super user')fail('Hanya Super user yang dapat mengirim pengingat notifikasi.',403);
  const overdueRows=await query("SELECT d.code,d.title,d.department,"+reviewColumns+" FROM v2_documents d WHERE d.status='Aktif' AND ("+reviewStatusSql+")='overdue' ORDER BY review_due_at ASC LIMIT 50");
  const lines=overdueRows.map((r,i)=>`${i+1}. ${r.code} - ${r.title} (${r.department})`);
  const message=overdueRows.length?`Pengingat Review Ulang EDMS PLN UP Sertifikasi (${overdueRows.length} dokumen jatuh tempo):\n`+lines.join('\n'):'Tidak ada dokumen yang jatuh tempo review ulang saat ini.';
  const hookUrl=String(process.env.REVIEW_WEBHOOK_URL||'').trim();
  let dispatched=false;
  if(hookUrl&&overdueRows.length){
   const r=await fetch(hookUrl,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text:message,count:overdueRows.length,items:overdueRows.map(r=>({code:r.code,title:r.title,department:r.department}))}),signal:AbortSignal.timeout(10000)});
   if(!r.ok)fail('Gagal mengirim ke webhook pengingat ('+r.status+')',502);
   dispatched=true;
  }
  await audit(null,user,req,'DISPATCH_REVIEW_REMINDER',null,{count:overdueRows.length,dispatched});
  return response({ok:true,count:overdueRows.length,dispatched,message});
 }
 if(area==='notifications'&&method==='GET'){
  const [countRow]=await query("SELECT COUNT(*) total FROM v2_documents d WHERE d.status='Aktif' AND ("+reviewStatusSql+")='overdue'");
  const overdueRows=await query("SELECT d.id,d.code,d.title,d.department,d.category,d.active_version activeVersion,d.review_due_override_utc,review_user.full_name last_reviewed_by_name,f.category folder_category,f.relative_path folder_relative_path,"+reviewColumns+" FROM v2_documents d LEFT JOIN users review_user ON review_user.id=d.last_reviewed_by LEFT JOIN v2_document_folders df ON df.document_id=d.id LEFT JOIN v2_folder_nodes f ON f.id=df.folder_id AND f.is_deleted=0 WHERE d.status='Aktif' AND ("+reviewStatusSql+")='overdue' ORDER BY review_due_at ASC,d.title ASC LIMIT 50");
  const items=overdueRows.map(r=>({id:r.id,code:r.code,title:r.title,department:r.department,category:r.category,folderPath:r.folder_category?(r.folder_relative_path?r.folder_category+'/'+r.folder_relative_path:r.folder_category):r.category||'',activeVersion:Number(r.activeVersion),lastReviewedByName:r.last_reviewed_by_name||null,...reviewFields(r)}));
  return response({total:Number(countRow?.total||0),items});
 }
 if(area==='documents'){
  if(key==='reorder'&&method==='POST')return response(await reorderDocuments((await json(req))?.orderedIds,user,req));
  if(key==='export-register'&&method==='GET'){
   const list=await query("SELECT d.code,d.title,d.kind,d.department,d.category,d.active_version activeVersion,d.document_date documentDate,d.updated_at updatedAt,(SELECT v.revision FROM v2_versions v WHERE v.document_id=d.id AND v.number=d.active_version LIMIT 1) revision,"+reviewColumns+" FROM v2_documents d WHERE d.status='Aktif' ORDER BY d.category,d.code,d.title");
   const esc=v=>'"'+String(v??'').replaceAll('"','""').replace(/^[=+@-]/,"'$&")+'"';
   const statusLabel=s=>s==='current'?'Sudah direview':s==='overdue'?'Jatuh tempo review':s==='version_changed'?'Versi berubah':'Belum direview';
   const header=['No','Nomor Mutu','Judul Dokumen','Jenis','Bidang','Kelompok/Kategori','Versi Aktif','Revisi','Tanggal Pengesahan','Status Review','Diperbarui'];
   const csv='\uFEFF'+[header,...list.map((r,i)=>[i+1,r.code,r.title,r.kind,r.department,r.category,r.activeVersion,r.revision??'00',r.documentDate?String(r.documentDate).slice(0,10):'',statusLabel(r.review_status),r.updatedAt])].map(row=>row.map(esc).join(',')).join('\r\n');
   await audit(null,user,req,'EXPORT_MASTER_REGISTER',null,{total:list.length});
   const today=new Date().toISOString().slice(0,10);
   return new Response(csv,{headers:{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':`attachment; filename="Daftar-Induk-Dokumen-Mutu-${today}.csv"`,'Cache-Control':'private, no-store'}});
  }
  if(key&&operation==='review'&&method==='POST')return response(await markDocumentReviewed(key,await json(req),user,req));
  if(key&&operation==='review-schedule'&&method==='PATCH')return response(await scheduleDocumentReview(key,await json(req),user,req));
  if(key&&operation==='review-reset'&&method==='POST')return response(await resetDocumentReview(key,await json(req),user,req));
  if(key&&operation==='versions'&&segments[3]&&method==='PATCH'){
   const docId=uuid(key),verNum=Number(segments[3]);
   if(!Number.isInteger(verNum)||verNum<1)fail('Nomor versi tidak valid',400);
   const data=await json(req);
   const nextRev=text(String(data.revision??''),40);
   const nextSummary=text(String(data.summary??''),2000);
   await withTransaction(async c=>{
    const [d]=await rows(c,'SELECT * FROM v2_documents WHERE id=? FOR UPDATE',[docId]);
    if(!d)fail('Dokumen tidak ditemukan',404);
    requireEditor(user,{ownerId:d.owner_id,department:d.department});
    const [v]=await rows(c,'SELECT * FROM v2_versions WHERE document_id=? AND number=? FOR UPDATE',[docId,verNum]);
    if(!v)fail('Versi tidak ditemukan',404);
    await rows(c,'UPDATE v2_versions SET revision=?,summary=? WHERE id=?',[nextRev,nextSummary,v.id]);
    await rows(c,'UPDATE v2_documents SET lock_version=lock_version+1,updated_at=NOW(3) WHERE id=?',[docId]);
    await audit(c,user,req,'EDIT_VERSION',docId,{version:verNum,oldRevision:v.revision,newRevision:nextRev,summary:nextSummary});
   });
   return response({ok:true,version:verNum,revision:nextRev,summary:nextSummary});
  }
  if(key&&operation==='versions'&&segments[3]&&method==='DELETE'){
   if(user.role!=='Super user')fail('Hanya Super user yang dapat menghapus versi arsip.',403);
   const docId=uuid(key),verNum=Number(segments[3]);
   if(!Number.isInteger(verNum)||verNum<1)fail('Nomor versi tidak valid',400);
   const removedFiles=[];
   await withTransaction(async c=>{
    const [d]=await rows(c,'SELECT * FROM v2_documents WHERE id=? FOR UPDATE',[docId]);
    if(!d)fail('Dokumen tidak ditemukan',404);
    if(Number(d.active_version)===verNum)fail('Versi aktif tidak dapat dihapus. Hanya versi arsip lama yang dapat dihapus.',409);
    const [v]=await rows(c,'SELECT * FROM v2_versions WHERE document_id=? AND number=? FOR UPDATE',[docId,verNum]);
    if(!v)fail('Versi tidak ditemukan',404);
    const files=await rows(c,'SELECT id,disk_path FROM v2_files WHERE version_id=?',[v.id]);
    for(const f of files)removedFiles.push(f.disk_path);
    await rows(c,'DELETE FROM v2_files WHERE version_id=?',[v.id]);
    await rows(c,'DELETE FROM v2_versions WHERE id=?',[v.id]);
    // Rapikan penomoran versi yang tersisa secara otomatis menjadi 1, 2, 3, ...
    const remaining=await rows(c,'SELECT id,number FROM v2_versions WHERE document_id=? ORDER BY number ASC',[docId]);
    let newActive=Number(d.active_version),newReviewed=d.last_reviewed_version==null?null:Number(d.last_reviewed_version);
    for(let i=0;i<remaining.length;i++){
     await rows(c,'UPDATE v2_versions SET number=? WHERE id=?',[10000+i+1,remaining[i].id]);
    }
    for(let i=0;i<remaining.length;i++){
     const seq=i+1;
     if(Number(remaining[i].number)===Number(d.active_version))newActive=seq;
     if(newReviewed!==null&&Number(remaining[i].number)===Number(d.last_reviewed_version))newReviewed=seq;
     await rows(c,'UPDATE v2_versions SET number=? WHERE id=?',[seq,remaining[i].id]);
    }
    await rows(c,'UPDATE v2_documents SET active_version=?,last_reviewed_version=?,lock_version=lock_version+1,updated_at=NOW(3) WHERE id=?',[newActive,newReviewed,docId]);
    await audit(c,user,req,'DELETE_VERSION',docId,{version:verNum,revision:v.revision,deletedFiles:files.length,renumberedCount:remaining.length});
   });
   for(const rel of removedFiles){await fs.unlink(safePath(rel)).catch(()=>{});}
   return response({ok:true,deletedVersion:verNum});
  }
  if(!key&&method==='GET')return response(await listDocuments(url,user));
  if(key&&method==='GET')return response(await detail(uuid(key),user));
  if(key&&method==='PATCH'){const data=await json(req);if(!['Aktif','Diarsipkan'].includes(data.status))fail('Status tidak valid');return response(await mutateDocument({id:uuid(key),lockVersion:data.lockVersion,expectedVersion:data.expectedVersion},data.status==='Aktif'?'unarchive':'archive',data,user,req));}
 }
 if(area==='uploads'){
  requireEditor(user);
  if(!key&&method==='POST'){
   await rate(req,'upload:'+user.id,150);const data=await json(req),name=validName(data.name);if(!['pdf','docx','xlsx','zip'].includes(extension(name)))fail('Pilih PDF, DOCX, XLSX atau ZIP');const size=Number(data.size),max=Number(process.env.MAX_UPLOAD_BYTES||524288000);if(!Number.isSafeInteger(size)||size<=0||size>max)fail('Ukuran upload melebihi batas '+Math.round(max/1048576)+' MB');
   const metadata=data.metadata||{};if(typeof metadata!=='object'||Array.isArray(metadata))fail('Metadata tidak valid');if(metadata.documentId){const d=await document(uuid(metadata.documentId));requireEditor(user,d);if(extension(name)==='zip')fail('Revisi menggunakan file individual, bukan ZIP');}
   if(metadata.policySection&&(!isPolicySection(metadata.policySection)||metadata.documentId))fail('Lokasi unggahan kebijakan tidak valid');
   if(metadata.mode&&!metadata.documentId)fail('Mode update memerlukan dokumen tujuan');if(metadata.mode&&!['update','attach'].includes(metadata.mode))fail('Mode update tidak valid');
   if(!metadata.documentId){
    const zip=extension(name)==='zip',identified=zip?null:filenameIdentity(name);
    if(zip&&metadata.manualDepartment)fail('Bidang manual hanya dapat dipilih untuk file individual',400);
    metadata.manualDepartment=metadata.manualDepartment===true;
    const selectedDepartment=metadata.manualDepartment?text(metadata.department,80):null;
    if(identified?.recognized){metadata.code=identified.code;metadata.revision=identified.revision;metadata.kind=identified.kind;metadata.department=selectedDepartment||identified.department||metadata.department;
     if(!editable(user,{department:metadata.department}))fail('Kode dokumen berada di luar bidang akun Anda',403);
    }else if(!zip){metadata.kind=identified?.kind||text(metadata.kind,80);metadata.department=text(metadata.department||user.bidang||'Umum',80);}
    else{metadata.kind=metadata.kind?text(metadata.kind,80):null;metadata.department=metadata.department?text(metadata.department,80):(editsAllDepartments(user)?null:user.bidang);}
    const isPolicySub=Boolean(metadata.policySection&&typeof metadata.category==='string'&&metadata.category.startsWith(metadata.policySection+'/'));
    metadata.category=isPolicySub?text(metadata.category,500):(!metadata.policySection&&metadata.category?text(metadata.category,500):'');
    if(metadata.kind)await requireMaster('kind',metadata.kind);
    if(metadata.department){if(!editable(user,{department:metadata.department}))fail('Bidang berada di luar lingkup akun Anda',403);await requireMaster('department',metadata.department);}
    if(metadata.category&&!isPolicySub)await requireMaster('category',metadata.category);
   }
   if(metadata.testTag&&!/^DUMMY-[A-Za-z0-9_-]{1,70}$/.test(metadata.testTag))fail('Penanda dummy tidak valid');delete metadata.originalPath;metadata._request={ip:req.headers.get('x-forwarded-for')||'',device:req.headers.get('user-agent')||''};
   await ensure();const stat=await fs.statfs(safePath('staging'));if(Number(stat.bavail)*Number(stat.bsize)<size+100*1024*1024)fail('Storage tidak cukup',507);const uploadId=id();await fs.mkdir(safePath('staging/'+uploadId));const parts=Math.ceil(size/MAX_CHUNK);
   await withTransaction(async c=>{await rows(c,'SELECT id FROM users WHERE id=? FOR UPDATE',[user.id]);const [quota]=await rows(c,"SELECT COALESCE(SUM(size),0) size FROM v2_uploads WHERE actor_id=? AND state IN ('uploading','queued') AND expires_at>NOW()",[user.id]);if(Number(quota.size)+size>2*1024**3)fail('Kuota upload sementara 2 GB terlampaui',429);await rows(c,'INSERT INTO v2_uploads(id,actor_id,name,size,parts,metadata,expires_at) VALUES(?,?,?,?,?,?,DATE_ADD(NOW(),INTERVAL 24 HOUR))',[uploadId,user.id,name,size,parts,JSON.stringify(metadata)]);await audit(c,user,req,'BEGIN_UPLOAD',metadata.documentId||null,{uploadId,name,size});});return response({id:uploadId,name,parts,chunkSize:MAX_CHUNK});
  }
  const u=await uploadedFile(user,uuid(key));
  if(method==='GET'){const parts=await query('SELECT number FROM v2_parts WHERE upload_id=?',[u.id]);return response({id:u.id,state:u.state,name:u.name,parts:u.parts,chunkSize:MAX_CHUNK,received:parts.map(p=>p.number)});}
  if(operation==='part'&&method==='PUT'){
   if(u.state!=='uploading')fail('Sesi tidak menerima potongan lagi',409);const n=Number(url.searchParams.get('number'));if(!Number.isInteger(n)||n<0||n>=u.parts)fail('Nomor potongan tidak valid');const data=await body(req,MAX_CHUNK);const expected=n===u.parts-1?Number(u.size)-n*MAX_CHUNK:MAX_CHUNK;if(data.length!==expected)fail('Ukuran potongan tidak cocok');const digest=hash(data);const temp=safePath('staging/'+u.id+'/'+n+'-'+id());await fs.writeFile(temp,data,{flag:'wx'});
   try{await withTransaction(async c=>{const [lock]=await rows(c,'SELECT state FROM v2_uploads WHERE id=? FOR UPDATE',[u.id]);if(lock.state!=='uploading')fail('Sesi telah difinalisasi',409);const [old]=await rows(c,'SELECT sha256 FROM v2_parts WHERE upload_id=? AND number=?',[u.id,n]);if(old&&old.sha256!==digest)fail('Potongan sebelumnya berbeda',409);if(!old){await fs.rename(temp,safePath('staging/'+u.id+'/'+n));await rows(c,'INSERT INTO v2_parts(upload_id,number,size,sha256) VALUES(?,?,?,?)',[u.id,n,data.length,digest]);}});}finally{await fs.unlink(temp).catch(()=>{});}return response({ok:true,number:n});
  }
  if(operation==='complete'&&method==='POST'){
   const result=await withTransaction(async c=>{const [locked]=await rows(c,'SELECT * FROM v2_uploads WHERE id=? FOR UPDATE',[u.id]);const [existing]=await rows(c,"SELECT id FROM v2_jobs WHERE upload_id=? AND kind='import' LIMIT 1",[u.id]);if(existing)return existing.id;if(locked.state!=='uploading')fail('Sesi tidak dapat difinalisasi',409);const [count]=await rows(c,'SELECT COUNT(*) total FROM v2_parts WHERE upload_id=?',[u.id]);if(count.total!==u.parts)fail('Potongan belum lengkap',409);const jobId=id();await rows(c,"UPDATE v2_uploads SET state='queued' WHERE id=?",[u.id]);await rows(c,"INSERT INTO v2_jobs(id,actor_id,kind,upload_id) VALUES(?,?,'import',?)",[jobId,user.id,u.id]);return jobId;});return response({jobId:result});
  }
  if(method==='DELETE'){await query("UPDATE v2_uploads SET state='cancelled' WHERE id=? AND state='uploading'",[u.id]);return response({ok:true});}
 }
 if(area==='jobs'){
  if(!key&&method==='GET'){const jobs=await query('SELECT * FROM v2_jobs WHERE '+(user.role==='Super user'?'1=1':'actor_id=?')+' ORDER BY created_at DESC LIMIT 100',user.role==='Super user'?[]:[user.id]);return response({jobs:jobs.map(j=>({id:j.id,kind:j.kind,state:j.state,progress:j.progress,error:j.error,createdAt:j.created_at,target:j.target}))});}
  const [j]=await query('SELECT * FROM v2_jobs WHERE id=?',[uuid(key)]);if(!j||j.actor_id!==user.id&&user.role!=='Super user')fail('Job tidak ditemukan',404);
  const items=await query('SELECT id,original_path originalPath,state,stage,error,document_id documentId FROM v2_import_items WHERE job_id=? ORDER BY created_at',[j.id]);
  if(operation==='retry'&&method==='POST'){requireEditor(user);return response(await withTransaction(async c=>{const [job]=await rows(c,'SELECT * FROM v2_jobs WHERE id=? FOR UPDATE',[j.id]);if(!job||job.actor_id!==user.id&&user.role!=='Super user')fail('Job tidak ditemukan',404);if(!['done','failed','partial'].includes(job.state))fail('Proses masih berjalan',409);await rows(c,"UPDATE v2_jobs SET state='queued',error=NULL,attempts=0,lease_until=NULL WHERE id=?",[job.id]);await audit(c,user,req,'RETRY_JOB',null,{jobId:job.id});return {ok:true};}));}
  if(operation==='csv'&&method==='GET'){const escape=v=>'"'+String(v||'').replaceAll('"','""').replace(/^[=+@-]/,"'$&")+'"';const csv='\uFEFF'+[['File','Status','Tahap','Error'],...items.map(i=>[i.originalPath,i.state,i.stage,i.error])].map(line=>line.map(escape).join(',')).join('\r\n');return new Response(csv,{headers:{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="import-'+j.id+'.csv"','Cache-Control':'no-store'}});}
  if(operation==='resolve'&&method==='POST')return response(await resolveImportItem(j.id,await json(req),user,req));
  if(operation==='skip'&&method==='POST')return response(await skipImportItem(j.id,await json(req),user,req));
  return response({id:j.id,kind:j.kind,state:j.state,progress:j.progress,error:j.error,items});
 }
 if(area==='files'){
  const f=await getFile(key,user);
  if(method==='GET'&&operation==='pdf-page'){
   await rate(req,'pdf-page:'+user.id,120);
   return response(await getPdfPagePreview(f.id,url.searchParams.get('page'),user));
  }
  if(method==='POST'&&operation==='sign'){
   await rate(req,'sign:'+user.id,30);
   const data=JSON.parse((await body(req,3*1024*1024)).toString());
   return response(await applyPdfSignature(f.id,data,user,req));
  }
  if(method==='GET'&&operation==='onlyoffice-config'){
   await rate(req,'docx-edit:'+user.id,60);
   return response(await getOnlyOfficeConfig(f.id,user,req));
  }
  if(method==='GET'&&operation==='docx-content'){
   await rate(req,'docx-edit:'+user.id,60);
   return response(await readDocxEditableContent(f.id,user));
  }
  if(method==='POST'&&operation==='docx-save'){
   await rate(req,'docx-save:'+user.id,30);
   const data=JSON.parse((await body(req,4*1024*1024)).toString());
   return response(await saveDocxEditableContent(f.id,data,user,req));
  }
  if(method==='GET'&&operation==='sheet'){
   if(f.extension!=='xlsx')fail('Pilih file Excel.',400);
   await rate(req,'sheet:'+user.id,120);
   const result=await inspectVersion('sheet',f,null,Number(url.searchParams.get('sheet')),Number(url.searchParams.get('page')));
   await audit(null,user,req,'PREVIEW',f.document_id,{fileId:f.id,version:f.number});return response(result);
  }
  if(method==='GET'&&operation==='compare'){
   const before=await getFile(url.searchParams.get('before'),user);assertVersionPair(before,f);
   await rate(req,'compare:'+user.id,40);
   const result=await inspectVersion('compare',before,f);
   await audit(null,user,req,'COMPARE_VERSIONS',f.document_id,{before:before.id,after:f.id});return response(result);
  }
  if(operation==='convert'&&method==='POST'){
   requireEditor(user,{department:f.department});
   const data=await json(req);const target=data.target;if(!((f.extension==='pdf'&&target==='docx')||(['docx','xlsx'].includes(f.extension)&&target==='pdf')))fail('Arah konversi tidak didukung');const [existing]=await query('SELECT id FROM v2_files WHERE source_id=? AND extension=?',[f.id,target]);if(existing)return response({fileId:existing.id});const jobId=await withTransaction(async c=>{await rows(c,'SELECT id FROM v2_files WHERE id=? FOR UPDATE',[f.id]);const [old]=await rows(c,"SELECT id FROM v2_jobs WHERE source_id=? AND target=? AND state IN ('queued','running')",[f.id,target]);if(old)return old.id;const next=id();await rows(c,"INSERT INTO v2_jobs(id,actor_id,kind,source_id,target) VALUES(?,?,'convert',?,?)",[next,user.id,f.id,target]);await audit(c,user,req,'REQUEST_CONVERSION',f.document_id,{sourceId:f.id,target,jobId:next});return next;});return response({jobId});
  }
  if(method==='DELETE'&&!operation){
   requireEditor(user,{ownerId:f.owner_id,department:f.department});
   await withTransaction(async c=>{
    await rows(c,'DELETE FROM v2_files WHERE id=?',[f.id]);
    await rows(c,'UPDATE v2_documents SET lock_version=lock_version+1,updated_at=NOW(3) WHERE id=?',[f.document_id]);
    await audit(c,user,req,'DELETE_FILE',f.document_id,{fileId:f.id,name:f.name,origin:f.origin});
   });
   await fs.unlink(safePath(f.disk_path)).catch(()=>{});
   return response({ok:true,deletedFileId:f.id});
  }
  if(operation==='ticket'&&method==='POST'){const data=await json(req);if(f.origin==='converted'&&f.extension==='docx'&&data.acknowledged!==true)fail('Peringatan konversi harus dikonfirmasi',400);await audit(null,user,req,'ACKNOWLEDGE_CONVERSION',f.document_id,{fileId:f.id});return response({ticket:await token({uid:user.id,fileId:f.id},'download','2m')});}
  if(method==='GET'){
   if(f.origin==='converted'&&f.extension==='docx'){try{const p=await verify(url.searchParams.get('ticket')||'','download');if(p.uid!==user.id||p.fileId!==f.id)throw new Error();}catch{fail('Konfirmasi peringatan konversi terlebih dahulu',403);}}
   const inline=url.searchParams.get('preview')==='1'&&f.extension==='pdf';
   const useWatermark=url.searchParams.get('watermark')==='1'&&f.extension==='pdf';
   await audit(null,user,req,inline?'PREVIEW':'DOWNLOAD',f.document_id,{fileId:f.id,version:f.number,origin:f.origin,watermark:useWatermark});
   if(useWatermark){
    const {PDFDocument,StandardFonts,rgb,degrees}=await import('pdf-lib');
    const src=await fs.readFile(safePath(f.disk_path));
    const pdfDoc=await PDFDocument.load(src);
    const font=await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    const stampDate=new Intl.DateTimeFormat('id-ID',{dateStyle:'medium',timeStyle:'short'}).format(new Date());
    const footerText=`TERKENDALI · Diunduh oleh ${user.fullName} · ${stampDate}`;
    for(const p of pdfDoc.getPages()){
     const {width,height}=p.getSize();
     p.drawText('DOKUMEN TERKENDALI - PLN UP SERTIFIKASI',{x:width*0.16,y:height*0.48,size:22,font,color:rgb(0.012,0.357,0.443),opacity:0.13,rotate:degrees(32)});
     p.drawText(footerText,{x:24,y:14,size:8.5,font,color:rgb(0.25,0.32,0.4),opacity:0.75});
    }
    const out=Buffer.from(await pdfDoc.save());
    return new Response(out,{headers:{'Content-Type':'application/pdf','Content-Length':String(out.length),'Content-Disposition':`${inline?'inline':'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name)}`,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
   }
   const stat=await fs.stat(safePath(f.disk_path));return new Response(Readable.toWeb(createReadStream(safePath(f.disk_path))),{headers:{'Content-Type':mime(f.extension),'Content-Length':String(stat.size),'Content-Disposition':`${inline?'inline':'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name)}`,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
  }
 }
 if(area==='audit'&&method==='GET'){const page=Math.max(1,Number(url.searchParams.get('page'))||1);const args=[],clauses=[];if(user.role!=='Super user'){clauses.push('actor_id=?');args.push(user.id);}if(url.searchParams.get('documentId')){const d=await document(uuid(url.searchParams.get('documentId')));if(!editable(user,d))fail('Tidak berhak melihat histori lengkap',403);clauses.push('document_id=?');args.push(d.id);}const where=clauses.length?' WHERE '+clauses.join(' AND '):'';const [count]=await query('SELECT COUNT(*) total FROM v2_audit'+where,args);return response({total:count.total,page,events:await query('SELECT id,actor_name actorName,action,document_id documentId,context_json context,created_at createdAt FROM v2_audit'+where+' ORDER BY id DESC LIMIT 30 OFFSET '+((page-1)*30),args)});}
 fail('Endpoint tidak ditemukan',404);
 }catch(e){if(e.code==='ER_DUP_ENTRY'){e.status=409;e.message='Username atau kode sudah digunakan';}const known=Number(e.status)||0;const status=known>=400&&known<600?known:503;if(!known)console.error('API error',e.code||e.name);return response({error:known?e.message:'Layanan belum siap. Periksa database/storage atau coba kembali.',...(known&&e.fields&&{fields:e.fields}),...(known&&e.loginRequired&&{loginRequired:true}),...(known&&e.versionChanged&&{versionChanged:true})},status);}}
