import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import puppeteer from 'puppeteer';

const base=new URL(process.env.TEST_BASE_URL||'http://127.0.0.1:3100');
assert(['localhost','127.0.0.1'].includes(base.hostname));
const root={id:'test-mm',name:'0. MM - Pedoman Sistem Manajemen Mutu',parentId:null,department:'UP Sertifikasi',canManage:true,updatedAt:'2026-11-24'};
root.category=root.name;
const attachment={...root,id:'test-attachment',parentId:root.id,name:'Lampiran',relativePath:'Lampiran'};
const doc={id:'DUMMY-MM',title:'Pedoman Sistem Manajemen Mutu',code:'DUMMY-MM.01',category:root.name,department:root.department,kind:'Manual Mutu',activeVersion:2,revision:'04',lockVersion:1,documentDate:'2025-11-24',dateStatus:'verified',updatedAt:'2026-11-24',canEdit:true,canReview:true,reviewStatus:'overdue',reviewDue:true,reviewDueAt:'2026-11-26T01:00:00Z',reviewClock:'2026-11-29T01:00:00Z'};
const files=[
 {...doc,id:'DUMMY-L1',code:'DUMMY-LMP.01',title:'Lampiran 1 - Struktur organisasi dan tanggung jawab UP Sertifikasi',kind:'Lampiran',reviewDue:false,reviewStatus:'current',reviewDueAt:'2027-11-24T02:00:00Z'},
 {...doc,id:'DUMMY-L2',code:'DUMMY-LMP.02',title:'Lampiran 2 - Daftar acuan sistem manajemen mutu',kind:'Lampiran',reviewDueAt:null,reviewStatus:'unreviewed'},
];
const browser=await puppeteer.launch({headless:true,args:['--no-sandbox']});
try{
 const page=await browser.newPage();
 await fs.mkdir('tests/output',{recursive:true});
 await page.setRequestInterception(true);
 page.on('request',request=>{
  const url=new URL(request.url());
  if(url.origin!==base.origin)return request.abort();
  if(!url.pathname.startsWith('/api/v2/'))return request.continue();
  let data={};const q=url.searchParams;
  if(url.pathname.endsWith('/me'))data={user:{role:'Super user',fullName:'Pengguna Uji',bidang:'BMK'},canUpload:true};
  if(url.pathname.endsWith('/folders')){
   if(q.has('catalog'))data={folders:[root,attachment]};
   else if(q.has('trash'))data={folders:[]};
   else if(q.has('attachmentsUnder'))data={groups:[{folder:attachment,documents:files}]};
   else if(q.has('folderId'))data={folder:root,breadcrumb:[root],folders:[attachment],documents:[doc]};
   else data={folder:null,breadcrumb:[],folders:[root],documents:[]};
  }
  return request.respond({status:200,contentType:'application/json',body:JSON.stringify(data)});
 });
 await page.goto(base.origin+'/?view=documents&category=Sertifikasi');
 await page.locator('button[aria-label="'+root.name+'"]').click();
 await page.waitForSelector('button[aria-label="Opsi dokumen '+files[0].title+'"]');
 const link=await page.locator('button::-p-text(Struktur organisasi dan tanggung jawab UP Sertifikasi)').waitHandle();
 assert.equal(await link.evaluate(el=>el.textContent),'Struktur organisasi dan tanggung jawab UP Sertifikasi');
 const row=await link.evaluate(el=>el.closest('li').innerText);
 assert.match(row,/Lampiran 1/);assert.match(row,/Revisi · 04/);assert.match(row,/24 Nov 2025/);
 assert.ok(await link.evaluate(el=>{const meta=el.nextElementSibling;return Math.abs(el.getBoundingClientRect().left-meta.getBoundingClientRect().left)<1&&el.getBoundingClientRect().bottom<=meta.getBoundingClientRect().top;}));
 assert.equal(await page.$$eval('ul[aria-label="Daftar dokumen"]',lists=>lists.length),2);
 assert.equal(await page.$$eval('button[aria-label^="Tandai direview:"]',buttons=>buttons.length),2);
 for(const width of [1440,1024,820,390,320]){
  await page.setViewport({width,height:1000});
  await page.evaluate(()=>document.fonts.ready);
  const problems=await page.evaluate(()=>[...document.querySelectorAll('main ul,main li,main button')].filter(el=>{
   if(!el.getClientRects().length)return false;
   const r=el.getBoundingClientRect();
   return r.left< -1||r.right>innerWidth+1||el.scrollWidth>el.clientWidth+1;
  }).map(el=>el.textContent.slice(0,60)));
  assert.deepEqual(problems,[],'Overflow at '+width);
  if(width===1440||width===390)await page.screenshot({path:'tests/output/register-vertikal-'+width+'.png',fullPage:true});
 }
 console.log('PASS register and attachments at 320, 390, 820, 1024 and 1440px');
}finally{await browser.close();}
