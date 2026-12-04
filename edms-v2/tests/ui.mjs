import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer';
const output=path.resolve('tests/output');await fs.mkdir(output,{recursive:true});
const browser=await puppeteer.launch({headless:true,args:['--no-sandbox','--disable-setuid-sandbox']});
const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
const uid='10000000-0000-4000-8000-000000000001',fileId='10000000-0000-4000-8000-000000000002';
const sample={id:uid,code:'DUMMY-PR.01',title:'DUMMY Prosedur pengelolaan dokumen mutu',department:'BMK',kind:'SOP/Prosedur',category:'DUMMY Test',activeVersion:2,lockVersion:0,status:'Aktif',reviewStatus:'unreviewed',reviewDue:true,canReview:true,lastReviewedAt:null,lastReviewedByName:null,reviewDueAt:null,updatedAt:'2026-10-22 15:00:00',canEdit:true,versions:[{id:'v2',number:2,revision:'1',summary:'DUMMY: perbaikan langkah pemeriksaan',actorName:'Pengguna Uji',createdAt:'2026-10-22 15:00:00',files:[{id:fileId,name:'DUMMY-prosedur-hasil-konversi.docx',extension:'docx',origin:'converted',size:10000,note:'Teks dapat diedit; periksa tata letak.'},{id:'pdf-original',name:'DUMMY-prosedur.pdf',extension:'pdf',origin:'original',size:25000}]},{id:'v1',number:1,revision:'0',summary:'DUMMY: unggah awal',actorName:'Pengguna Uji',createdAt:'2026-10-21 12:00:00',files:[]}]};
const workbook={id:'xlsx-new',extension:'xlsx',origin:'original',name:'DUMMY-daftar.xlsx',size:1800};
sample.versions[0].files.push(workbook);
sample.versions[1].files.push({...workbook,id:'xlsx-old'});
sample.documentDate='2026-11-26';
const rootFolder={id:'20000000-0000-4000-8000-000000000001',parentId:null,category:'Sertifikasi',relativePath:'',name:'Sertifikasi',department:'BMK',canManage:true,path:'Sertifikasi',updatedAt:'2026-10-22 15:00:00'};
const childFolder={id:'20000000-0000-4000-8000-000000000002',parentId:rootFolder.id,category:rootFolder.category,relativePath:'DUMMY Subfolder',name:'DUMMY Subfolder',department:'BMK',canManage:true,path:rootFolder.path+'/DUMMY Subfolder',updatedAt:'2026-10-22 15:00:00'};
let bulkFixture=false,createdUserPayload,skippedImport=false,reviewRequests=0,reviewed=false;
let authenticated=false,tickets=0,completed=0,parts=0,createdUser=false,edited=false,permanentRequest=null,masterCreated=false;
let scheduled=false;
const withReviewState=row=>({...row,reviewStatus:reviewed?'current':'unreviewed',reviewDue:!reviewed,canReview:true,lastReviewedAt:reviewed?'2026-11-26 10:00:00':null,lastReviewedByName:reviewed?'Pengguna Uji':null,customSchedule:scheduled,reviewClock:scheduled?'2026-11-26T00:59:59.000Z':'2026-11-26T00:00:00.000Z',reviewDueAt:reviewed?(scheduled?'2026-11-26T01:00:00.000Z':'2027-11-26T00:00:00.000Z'):null});
await page.setRequestInterception(true);page.on('request',async req=>{const url=new URL(req.url());if(!url.pathname.startsWith('/api/v2/'))return req.continue();const p=url.pathname.slice('/api/v2/'.length);let data={};let status=200;
 if(p==='me'){if(!authenticated){status=401;data={error:'Silakan login terlebih dahulu'};}else data={user:{id:1,username:'dummy',fullName:'Pengguna Uji',role:'Super user',bidang:'BMK'},canUpload:true};}
 else if(p==='login'){authenticated=true;data={user:{id:1,fullName:'Pengguna Uji',role:'Super user',bidang:'BMK'}};}
 else if(p==='masters'){if(req.method()==='POST'){masterCreated=true;data={ok:true,id:'DUMMY-master-created'};}else{data={values:[...['Manual Mutu','SOP/Prosedur','Instruksi Kerja','Formulir Mutu'].map((value,i)=>({id:'DUMMY-kind-'+i,type:'kind',value,label:value,isActive:1,lockVersion:0})),...['BMK','TEST','Umum'].map((value,i)=>({id:'DUMMY-dept-'+i,type:'department',value,label:value,isActive:1,lockVersion:0})),{id:'DUMMY-category',type:'category',value:'DUMMY Test',label:'DUMMY Test',isActive:1,lockVersion:0}],canManage:true};if(masterCreated)data.values.push({id:'DUMMY-master-created',type:'category',value:'DUMMY-FOLDER',label:'DUMMY Folder Baru',isActive:1,lockVersion:0});}}
 else if(p==='folders'){
  if(url.searchParams.get('catalog')==='1')data={folders:[rootFolder,childFolder]};
  else if(url.searchParams.get('trash')==='1')data={folders:[]};
  else if(url.searchParams.has('search'))data={searchResults:[withReviewState({...sample,folderPath:childFolder.path,formats:'pdf'})]};
  else if(url.searchParams.get('folderId')===rootFolder.id)data={folder:rootFolder,breadcrumb:[rootFolder],folders:[childFolder],documents:[]};
  else if(url.searchParams.get('folderId')===childFolder.id)data={folder:childFolder,breadcrumb:[rootFolder,childFolder],folders:[],documents:[withReviewState({...sample,formats:'pdf'})]};
  else data={folder:null,breadcrumb:[],folders:[rootFolder],documents:[withReviewState({...sample,title:'DUMMY Pedoman Pengendalian Dokumen',formats:'pdf'})]};
 }
 else if(p.endsWith('/review-schedule')){scheduled=true;assert.equal(JSON.parse(req.postData()).dueAtWib,'2026-11-26T08:00');data={ok:true};}
 else if(p==='zoho-forms')data={forms:[
  {slug:'dummy-evaluasi',title:'Evaluasi layanan sertifikasi',entries:12,lastAt:'2026-11-24 08:00:00',hasKey:true},
  {slug:'dummy-pendaftaran',title:'Pendaftaran peserta sertifikasi',entries:3,lastAt:'2026-11-25 10:30:00',hasKey:true},
 ]};
 else if(p==='stats')data={reviewDue:1,documents:1,revisions:1,departments:1,bytes:35000,recent:[sample]};
 else if(p==='register'){const records=bulkFixture?Array.from({length:21},(_,i)=>({...sample,id:'10000000-0000-4000-8000-'+String(i+10).padStart(12,'0'),code:'DUMMY-BULK-'+i,status:'Sampah'})):[sample];const n=Number(url.searchParams.get('page')||1);data={documents:records.slice((n-1)*20,n*20),total:records.length,page:n,pages:Math.ceil(records.length/20)};}
 else if(p==='users'&&req.method()==='GET')data={users:[],roles:[{id:1,name:'Super user'},{id:2,name:'Viewer'},{id:3,name:'Editor'}]};
 else if(p==='users'&&req.method()==='POST'){createdUser=true;createdUserPayload=JSON.parse(req.postData()||'{}');data={ok:true,id:9};}
 else if(p==='duplicates')data={groups:[{value:'dummy-sha',count:2,documents:[{...sample,name:'DUMMY-prosedur.pdf'}]}],page:1,more:false,note:'Isi identik berdasarkan SHA-256'};
 else if(p==='document-actions'){edited=true;const action=JSON.parse(req.postData()||'{}');if(action.action==='permanent-delete')permanentRequest=action;data={results:[{id:uid,ok:true}]};}
 else if(p==='documents')data={documents:url.searchParams.get('search')==='tidak-ada'?[]:[sample],total:1,page:1,pages:1};
 else if(p==='documents/'+uid+'/review'&&req.method()==='POST'){reviewRequests++;reviewed=true;data={ok:true,documentId:uid,reviewedVersion:2};}
 else if(p==='documents/'+uid)data=withReviewState(sample);
 else if(p==='jobs')data={jobs:[]};
 else if(p==='jobs/dummy-job/skip'){skippedImport=true;data={ok:true};}
 else if(p.startsWith('jobs/'))data={id:'dummy-job',kind:'import',state:skippedImport?'done':'partial',progress:100,items:[{id:'dummy-item',originalPath:'DUMMY-rusak.pdf',state:skippedImport?'skipped':'failed',stage:'validasi',error:'PDF rusak atau tidak valid'}]};
 else if(p==='uploads')data={id:'dummy-upload',parts:1,chunkSize:4194304};
 else if(p==='uploads/dummy-upload/part'){parts++;data={ok:true};}
 else if(p==='uploads/dummy-upload/complete'){completed++;data={jobId:'dummy-job'};}
 else if(p==='files/xlsx-new/sheet')data={sheets:['Daftar','Rekap'],cells:[{address:'A1',value:'DUMMY Status'},{address:'B1',value:'Selesai'}],pages:1,total:2};
 else if(p==='files/xlsx-new/compare')data={total:1,changes:[{location:'Daftar!B1',before:'Dalam proses',after:'Selesai'}]};
 else if(p==='files/'+fileId+'/ticket'){tickets++;data={ticket:'dummy-ticket'};}
 else if(p==='audit')data={total:1,page:1,events:[{id:1,actorName:'Pengguna Uji',action:'UPDATE_DOCUMENT',createdAt:'2026-10-22 15:00:00',documentId:uid,context:'{"summary":"DUMMY test"}'}]};
 await req.respond({status,contentType:'application/json',body:JSON.stringify(data)});
});
async function captureOperationalPage(name){
 const original=page.viewport();
 for(const width of [1440,390,320]){
  await page.setViewport({width,height:900});
  const clipped=await page.evaluate(()=>[...document.querySelectorAll('main button,main select,main input,main [data-record-region],main summary')].filter(el=>{
   if(!el.getClientRects().length)return false;
   const bounds=el.getBoundingClientRect();
   return bounds.width>0&&(bounds.x< -1||bounds.right>innerWidth+1||el.matches('[data-record-region]')&&el.scrollWidth>el.clientWidth+1);
  }).map(el=>el.textContent.trim().slice(0,60)));
  assert.deepEqual(clipped,[],name+' exceeds '+width+'px');
  if(width!==320)await page.screenshot({path:path.join(output,name+'-'+width+'.png'),fullPage:true});
 }
 await page.setViewport(original);
}
async function clickText(text){const handle=await page.waitForFunction(t=>Array.from(document.querySelectorAll('button')).find(e=>e.textContent?.trim()===t),{},text);await handle.asElement().click();}
async function clickFolder(name){const handle=await page.waitForFunction(n=>{return Array.from(document.querySelectorAll('section[aria-labelledby=folder-index-heading] li button')).find(e=>(e.getAttribute('aria-label')||e.textContent?.trim())===n);},{},name);await handle.asElement().click();}
async function openNavigation(){
 const toggle=await page.$('button[aria-controls=workspace-navigation][aria-expanded=false]');
 if(toggle&&await toggle.isVisible())await toggle.click();
}
async function openRegisterRoot(){
 const root='nav[aria-label="Lokasi dokumen"] > button';
 if(await page.$(root+'[aria-current=page]')) return;
 await openNavigation();await page.click('#master-documents-menu button:first-child');
 await page.waitForSelector('nav[aria-label="Lokasi dokumen"] span button[aria-current=page]');
 await page.click(root);
 await page.waitForSelector(root+'[aria-current=page]');
}
async function visible(text){await page.waitForFunction(t=>document.body.innerText.includes(t),{},text).catch(e=>{throw new Error('Missing visible text: '+text,{cause:e});});}
try{
await page.setViewport({width:1440,height:1000});await page.goto(process.env.TEST_BASE_URL||'http://localhost:3100',{waitUntil:'networkidle0'});await visible('Selamat datang kembali');await page.screenshot({path:path.join(output,'login-desktop.png'),fullPage:true});await page.type('[name=username]','DUMMY');await page.type('[name=password]','DUMMY-only');await clickText('Masuk ke ruang dokumen');await visible('Dashboard');await visible(sample.title);await page.screenshot({path:path.join(output,'dashboard-desktop.png'),fullPage:true});for(const [label,endpoint] of [['Peta Dokumen','document-map'],['Form','zoho-forms'],['Histori Aktivitas','audit']]){
 const loaded=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/v2/'+endpoint);
 await clickText(label);await loaded;
 if(label==='Form'){
  await visible('Evaluasi layanan sertifikasi');
  await captureOperationalPage('form');
 }
}
await page.goto((process.env.TEST_BASE_URL||'http://localhost:3100')+'/?view=documents&category=Asesmen');
await page.waitForFunction(()=>document.querySelector('main h1')?.textContent==='Master Dokumen');
await page.waitForSelector('#master-search');
await page.type('#master-search','DUMMY');
await page.waitForSelector('section[role=search] li button');
await page.click('section[role=search] li button');await visible('Format tersedia');
await page.goBack();await page.waitForSelector('#master-search');
await visible('Asesmen');await visible('Konsultasi Sistem Manajemen');await page.screenshot({path:path.join(output,'master-services.png')});
await page.setViewport({width:390,height:820});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
await page.screenshot({path:path.join(output,'master-services-mobile.png'),fullPage:true});await page.setViewport({width:1440,height:1000});assert.equal(await page.evaluate(()=>[...document.querySelectorAll('nav button')].some(b=>b.textContent.includes('File Explorer'))),false);await page.evaluate(()=>[...document.querySelectorAll('main button')].find(b=>b.textContent.trim()==='Sertifikasi')?.click());await visible('Dokumen Mutu Sertifikasi');await visible(childFolder.name);
await clickFolder(childFolder.name);await visible(sample.title);await clickText(sample.title);await visible('Format tersedia');
await page.waitForSelector('input[name=approvalDate]');
assert.equal(await page.$eval('input[name=approvalDate]',input=>input.value),'2026-11-26');
await page.$$eval('main strong',titles=>{
 const label=titles.find(title=>title.textContent==='DUMMY-daftar.xlsx');
 const button=[...label.parentElement.parentElement.querySelectorAll('button')].find(item=>item.textContent==='Preview');
 button.click();
});
await visible('DUMMY Status');
await page.locator('button::-p-text(Bandingkan dengan versi 1)').click();
await visible('Daftar!B1');
await page.screenshot({path:path.join(output,'excel-riwayat-revisi.png'),fullPage:true});
await clickText('Kembali');await visible(sample.title);
assert.equal(await page.$eval('nav[aria-label="Lokasi dokumen"] [aria-current=page]',el=>el.textContent),childFolder.name);
const searchRequest=page.waitForRequest(r=>new URL(r.url()).searchParams.has('search'));
await page.type('input[aria-label="Cari file dan folder"]','DUMMY');await clickText('Cari');
assert.equal(new URL((await searchRequest).url()).searchParams.get('category'),'Sertifikasi');await visible('Hasil pencarian');await clickText('Kembali ke folder');
await openRegisterRoot();await visible('DUMMY Pedoman Pengendalian Dokumen');await visible('Belum pernah direview');await page.screenshot({path:path.join(output,'documents-desktop.png'),fullPage:true});assert(await page.$('button[aria-label^="Tandai direview:"]'));await clickText('Tandai direview');await visible('Review dokumen dicatat.');assert.equal(reviewRequests,1);assert.equal(await page.$('button[aria-label^="Tandai direview:"]'),null);await page.locator('button[aria-label^="Opsi dokumen"]').click();await page.waitForSelector('input[name=dueAtWib]');await clickText('Dalam 2 menit');await page.$eval('input[name=dueAtWib]',el=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'2026-11-26T08:00');el.dispatchEvent(new Event('input',{bubbles:true}));});await clickText('Simpan jadwal');await visible('Review jatuh tempo');await page.waitForSelector('button[aria-label^="Tandai direview:"]');await page.screenshot({path:path.join(output,'review-jatuh-tempo.png')});await clickText('DUMMY Pedoman Pengendalian Dokumen');await visible('Format tersedia');await clickText('Edit metadata');await page.waitForSelector('select[name=department]');assert(await page.$('select[name=category]'));assert.equal(await page.$('input[name=department]'),null);await clickText('Batal edit');await page.screenshot({path:path.join(output,'detail-desktop.png'),fullPage:true});
 await openRegisterRoot();await visible(rootFolder.name);await visible('DUMMY Pedoman Pengendalian Dokumen');await page.screenshot({path:path.join(output,'explorer-desktop.png'),fullPage:true});await clickFolder(rootFolder.name);await visible(childFolder.name);await clickFolder(childFolder.name);await visible(sample.title);await clickText('Kembali');await visible(childFolder.name);await clickText('Kembali');await visible('DUMMY Pedoman Pengendalian Dokumen');await page.click('button[aria-label="Kelola folder '+rootFolder.name+'"]');await page.waitForSelector('dialog[open]');assert(await page.evaluate(()=>{const r=document.querySelector('dialog[open]').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight}),'Explorer dialog outside desktop viewport');await page.screenshot({path:path.join(output,'explorer-dialog-desktop.png'),fullPage:true});await page.keyboard.press('Escape');await page.waitForSelector('dialog[open]',{hidden:true});await clickFolder(rootFolder.name);await visible(childFolder.name);await clickFolder(childFolder.name);await visible(sample.title);await page.type('[aria-label="Cari file dan folder"]','DUMMY');await clickText('Cari');await visible('Hasil pencarian');await visible(childFolder.path);await clickText('Kembali ke folder');await clickText(sample.title);await visible('Format tersedia');
const downloads=await page.$$('button');const first=await page.waitForFunction(()=>Array.from(document.querySelectorAll('button')).find(e=>e.textContent?.trim()==='Download'));await first.asElement().click();await page.waitForSelector('dialog[open]');await visible('Dokumen ini merupakan hasil konversi PDF');assert.equal(tickets,0);await clickText('Batal');assert.equal(await page.$('dialog[open]'),null);assert.equal(tickets,0);await first.asElement().click();await page.waitForSelector('dialog[open]');await page.screenshot({path:path.join(output,'warning-desktop.png'),fullPage:true});await clickText('Batal');
await clickText('Update dokumen');await visible('Ringkasan perubahan');await page.screenshot({path:path.join(output,'update-desktop.png'),fullPage:true});await clickText('Upload & Impor');await visible('Pilih file dokumen atau ZIP');const fileInput=await page.$('input[type=file]');await fileInput.uploadFile(path.join(output,'DUMMY-prosedur.pdf'));await page.waitForSelector('input[name=manualDepartment]');await page.click('input[name=manualDepartment]');await page.select('select[name=department]','BMK');assert(await page.$eval('input[name=manualDepartment]',input=>input.checked));await page.screenshot({path:path.join(output,'upload-manual-checkbox.png'),fullPage:true});await fileInput.uploadFile(path.join(output,'DUMMY-campuran.zip'));await page.waitForFunction(()=>!document.querySelector('input[name=manualDepartment]'));await clickText('Upload dan proses');await visible('Hasil pemrosesan');await visible('DUMMY-rusak.pdf');assert.equal(parts,1);assert.equal(completed,1);await page.screenshot({path:path.join(output,'upload-log-desktop.png'),fullPage:true});page.once('dialog',dialog=>dialog.accept());await clickText('Lewati dari impor');await visible('Dilewati');assert.equal(skippedImport,true);await visible('Selesai');await page.screenshot({path:path.join(output,'upload-skipped-desktop.png'),fullPage:true});
 for(const [width,name] of [[820,'tablet'],[390,'mobile']]){await page.setViewport({width,height:1000});await openRegisterRoot();await visible('DUMMY Pedoman Pengendalian Dokumen');assert(await page.$eval('aside img[alt=PLN]',img=>img.complete&&img.naturalWidth>0&&img.getBoundingClientRect().width>=90),'PLN logo too small');await clickText('Filter & urutan');await page.waitForSelector('#register-filters:not([hidden])');await clickText('Filter & urutan');await page.screenshot({path:path.join(output,'documents-'+name+'.png'),fullPage:true});const overflow=await page.evaluate(()=>{const w=innerWidth;const offenders=[...document.querySelectorAll('*')].map(e=>{const r=e.getBoundingClientRect();return {tag:e.tagName,cls:String(e.className||'').slice(0,100),left:Math.round(r.left),right:Math.round(r.right),width:Math.round(r.width),scrollWidth:e.scrollWidth}}).filter(x=>x.right>w+1||x.left< -1).sort((a,b)=>b.right-a.right);return {innerWidth:w,documentWidth:document.documentElement.scrollWidth,bodyWidth:document.body.scrollWidth,offenders:offenders.slice(0,8)}});assert(overflow.documentWidth<=overflow.innerWidth+1,'Viewport overflow '+name+' '+JSON.stringify(overflow));if(width===390){await openRegisterRoot();await visible(rootFolder.name);assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'File Explorer mobile viewport overflow');await page.screenshot({path:path.join(output,'explorer-mobile.png'),fullPage:true});await page.click('button[aria-label="Kelola folder '+rootFolder.name+'"]');await page.waitForSelector('dialog[open]');assert(await page.evaluate(()=>{const r=document.querySelector('dialog[open]').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight}),'Explorer dialog outside mobile viewport');await page.screenshot({path:path.join(output,'explorer-dialog-mobile.png'),fullPage:true});await page.keyboard.press('Escape');}}
 await page.setViewport({width:390,height:1000});await openRegisterRoot();await visible('DUMMY Pedoman Pengendalian Dokumen');
// The document table retains its action heading and keeps the last action reachable in its own mobile scroller.
const list=await page.$('ul[aria-label="Daftar dokumen"]');
assert(list);
assert(await list.evaluate(el=>{
 const bounds=el.getBoundingClientRect();
 return el.scrollWidth<=el.clientWidth+1&&[...el.querySelectorAll('button')].every(button=>{
  const rect=button.getBoundingClientRect();
  return rect.left>=bounds.left-1&&rect.right<=Math.min(innerWidth,bounds.right)+1;
 });
}),'Document list or actions require horizontal scrolling');

await page.setViewport({width:1440,height:1000});await page.click('#manage-documents-menu button:nth-child(2)');await visible('Kelola register');assert(await page.evaluate(()=>['Bidang','Kategori'].every(name=>[...document.querySelectorAll('label')].some(l=>l.textContent.startsWith(name)&&l.querySelector('input[role=combobox]')))));await page.waitForSelector('input[aria-label="Pilih '+sample.code+'"]');await page.click('input[aria-label="Pilih '+sample.code+'"]');await visible('1 dipilih');await page.select('select[aria-label="Aksi massal"]','trash');await visible('Konfirmasi perubahan 1 dokumen');await page.type('textarea[name=reason]','DUMMY UI trash');await clickText('Konfirmasi perubahan');await visible('Hasil perubahan');assert(edited);
await page.select('main select','Sampah');await page.waitForSelector('input[aria-label="Pilih '+sample.code+'"]');await page.click('input[aria-label="Pilih '+sample.code+'"]');await page.select('select[aria-label="Aksi massal"]','permanent-delete');await visible('Hapus permanen 1 dokumen');assert.equal(permanentRequest,null);assert.equal(await page.$eval('input[name=confirmation]',e=>e.form.checkValidity()),false);await page.type('textarea[name=reason]','DUMMY permanent deletion UI only');await page.type('input[name=confirmation]','HAPUS PERMANEN');await clickText('Hapus permanen');await visible('Hasil perubahan');assert.equal(permanentRequest.confirmation,'HAPUS PERMANEN');assert.equal(permanentRequest.documents.length,1);
await clickText('Deteksi Duplikat');await visible('dengan isi identik');
console.log('UI_STEP: trash selection capped at 20');bulkFixture=true;await page.click('#manage-documents-menu button:nth-child(2)');await visible('Kelola register');await page.select('main select','Sampah');await visible('21 hasil');await clickText('Pilih maksimal 20 hasil');await visible('20 dipilih');assert.equal(await page.$$eval('tbody input[type=checkbox]:checked',v=>v.length),20);bulkFixture=false;
await clickText('Kelola Pengguna');await clickText('Tambah user baru');await page.type('input[name=username]','DUMMY-new-user');await page.type('input[name=fullName]','DUMMY User');await page.select('select[name=roleId]','3');await page.waitForSelector('select[name=bidang]');assert.equal(await page.$eval('select[name=bidang]',e=>e.required),true);await page.select('select[name=bidang]','BMK');await page.type('input[name=password]','DUMMY-only123');await clickText('Simpan akun');await visible('Akun baru berhasil dibuat');assert(createdUser);assert.equal(createdUserPayload.roleId,3);assert.equal(createdUserPayload.bidang,'BMK');
const dismissUpload=await page.$('button[aria-label="Tutup status upload"]')||await page.evaluateHandle(()=>[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Tutup status upload'));
if(dismissUpload.asElement())await dismissUpload.asElement().click();
for(const [width,name] of [[1440,'desktop'],[390,'mobile']]){await page.setViewport({width,height:1000});for(const label of ['Kelola Dokumen','Deteksi Duplikat','Kelola Pengguna']){await openNavigation();if(label==='Kelola Dokumen')await page.click('#manage-documents-menu button:nth-child(2)');else await clickText(label);await page.waitForNetworkIdle();await page.screenshot({path:path.join(output,label.replaceAll(' ','-')+'-'+name+'.png'),fullPage:true});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1&&[...document.querySelectorAll('[data-record-region]')].every(r=>r.scrollWidth<=r.clientWidth+1)),'Management viewport overflow: '+label+' '+name);}}
await page.setViewport({width:1440,height:1000});await clickText('Kelola Master');await visible('Kelola master');await clickText('Jenis dokumen');await visible('SOP/Prosedur');await captureOperationalPage('kelola-master');await clickText('Kategori / folder');await clickText('Tambah master');await page.type('input[name=value]','DUMMY-FOLDER');await page.type('input[name=label]','DUMMY Folder Baru');await clickText('Simpan master');await visible('Master tersimpan.');assert(masterCreated);await clickText('Upload & Impor');await visible('Pilih file dokumen atau ZIP');await page.waitForFunction(()=>document.querySelector('select[name=category] option[value="DUMMY-FOLDER"]'));assert.equal(await page.$('input[name=department]'),null);assert.equal(await page.$('input[name=category]'),null);await page.select('select[name=category]','DUMMY-FOLDER');
assert.equal(errors.length,0,errors.join('\n'));await fs.writeFile(path.join(output,'ui-result.json'),JSON.stringify({kind:'UI integration with mocked API; not real database upload',passed:true,assertions:['login navigation','Master Dokumen categories and dashboard','annual review status and action','document list/detail/history','folder tree inside Daftar Dokumen','mobile folder browsing viewport','conversion warning cancel no download','dummy ZIP chunk and completion request','partial error log display','tablet/mobile overflow','trash selection capped at 20','Editor requires department'],parts,completed,errors},null,2));console.log('UI_PASS: folder browsing in Daftar Dokumen, annual review action, mocked API interactions, dummy ZIP request flow, warning cancel and responsive checks');
}catch(error){
 await page.screenshot({path:path.join(output,'ui-failure.png'),fullPage:true}).catch(()=>{});
 await fs.writeFile(path.join(output,'ui-failure.json'),JSON.stringify({message:error.message,errors,text:await page.evaluate(()=>document.body.innerText).catch(()=>''),url:page.url()},null,2));
 throw error;
}finally{await browser.close();}
