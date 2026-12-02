import assert from 'node:assert/strict';
import puppeteer from 'puppeteer';
import fs from 'node:fs/promises';
import {categoryRoots,policyMenus,policySections} from '../src/lib/register-category.mjs';

const base=new URL(process.env.TEST_BASE_URL||'http://127.0.0.1:3100');
assert(['localhost','127.0.0.1'].includes(base.hostname));
const folders=[];
function folder(id,name,parent=null){
 const category=parent?.category??name;
 const relativePath=parent?[parent.relativePath,name].filter(Boolean).join('/'):'';
 const entry={id,name,category,relativePath,parentId:parent?.id??null,department:'TEST',canManage:true};
 folders.push(entry);
 return entry;
}
const cert=folder('cert','Sertifikasi');
const groups=folder('groups','Kelompok Dokumen',cert);
const child=folder('manual','DUMMY Pedoman',groups);
folder('second','DUMMY Bidang Kedua',groups);
for(const menu of policyMenus){
 const root=folder(menu,menu);
 for(const section of policySections)folder(menu+'-'+section,section,root);
}
const browser=await puppeteer.launch({headless:true,args:['--no-sandbox']});
try{
 const page=await browser.newPage();
 await page.setViewport({width:1440,height:900});
 await page.setRequestInterception(true);
 page.on('request',req=>{
  const url=new URL(req.url());
  if(url.origin!==base.origin)return req.abort();
  if(!url.pathname.startsWith('/api/v2/'))return req.continue();
  const params=url.searchParams;
  let data={};
  if(url.pathname.endsWith('/me'))data={user:{role:'Super user',fullName:'DUMMY Admin'},canUpload:true};
  if(url.pathname.endsWith('/folders')){
   if(params.has('catalog'))data={folders};
   else if(params.has('folderId')){
    const f=folders.find(item=>item.id===params.get('folderId'));
    assert.ok(f);
    const subfolders=folders.filter(item=>item.parentId===f.id);
    data={folder:f,breadcrumb:f.parentId?[folders.find(item=>item.id===f.parentId),f]:[f],folders:subfolders,
     documents:subfolders.length?[]:[{id:'doc-'+f.id,title:'DUMMY '+f.id,code:f.id,kind:'Dokumen',department:'TEST',activeVersion:1,revision:'02',formats:'docx,pdf'}]};
   }
  }
  return req.respond({contentType:'application/json',body:JSON.stringify(data)});
 });
 await page.goto(base.origin+'/?view=documents&category=Sertifikasi');
 await page.waitForSelector('button[aria-label="DUMMY Pedoman"]');
 const banners=await page.$$eval('main ol li',items=>items.map(el=>{const r=el.getBoundingClientRect();return {left:r.left,width:r.width,top:r.top,bottom:r.bottom}}));
 assert.equal(banners.length,2);assert.equal(banners[0].left,banners[1].left);assert.equal(banners[0].width,banners[1].width);assert.ok(banners[1].top>=banners[0].bottom);
 await fs.mkdir('tests/output',{recursive:true});await page.screenshot({path:'tests/output/register-sertifikasi-bidang.png',fullPage:true});
 await page.locator('button[aria-label="'+child.name+'"]').click();
 await page.waitForFunction(()=>document.querySelector('main ul[aria-label="Daftar dokumen"]')?.textContent.includes('DUMMY manual'));
 await page.click('#master-documents-menu button');
 await page.waitForSelector('button[aria-label="'+child.name+'"]');
 for(const menu of policyMenus){
  await page.click('button[aria-controls="nav-'+menu+'"]');
  for(const [index,section] of policySections.entries()){
   await page.click('#nav-'+menu+' button:nth-child('+(index+1)+')');
   const scope=menu+'/'+section;
   const target=categoryRoots(folders,scope).explicit;
   assert.equal(target.parentId,menu);
   await page.waitForFunction(title=>document.querySelector('main ul[aria-label="Daftar dokumen"]')?.textContent.includes(title),{}, 'DUMMY '+target.id);
   const rows=await page.$$eval('main ul[aria-label="Daftar dokumen"] li',list=>list.map(li=>li.innerText));
   assert.equal(rows.length,1);
   assert.match(rows[0],/^1\./);
   const disclosure=await page.$('main li details');
   assert.equal(await disclosure.evaluate(el=>el.open),false);
   await disclosure.$eval('summary',el=>el.click());
   const info=await disclosure.evaluate(el=>el.innerText);
   assert.match(info,/Versi aktif 1 · Revisi 02/);assert.match(info,/Word \(\.docx\), PDF/);
   assert.equal(new URL(page.url()).searchParams.get('category'),scope);
   await page.screenshot({path:'tests/output/register-'+menu.toLowerCase()+'-'+section.toLowerCase()+'.png',fullPage:true});
   await page.locator('button::-p-text(Upload dokumen)').click();
   await page.waitForSelector('input[readonly]');
   assert.equal(await page.$eval('input[readonly]',el=>el.value),scope.replace('/',' / '));
   await page.reload();await page.waitForSelector('input[readonly]');
   assert.equal(await page.$eval('input[readonly]',el=>el.value),scope.replace('/',' / '));
   await page.goBack();await page.waitForSelector('main li details');
   if(!await page.$('#nav-'+menu))await page.click('button[aria-controls="nav-'+menu+'"]');
  }
 }
 await page.reload();
 await page.waitForFunction(()=>document.querySelector('main')?.innerText.includes('DUMMY Peraturan-Internal'));
 folders.splice(folders.findIndex(f=>f.id==='Ketetapan-Lembaga'),1);
 await page.goto(base.origin+'/?view=documents&category=Ketetapan%2FLembaga');
 await page.waitForFunction(()=>document.querySelector('main')?.innerText.includes('Belum ada dokumen pada bagian ini.'));
 assert.equal(await page.$('main ul[aria-label="Daftar dokumen"]'),null);
 console.log('PASS: Sertifikasi re-entry, four scoped submenus and numbering');
}finally{await browser.close();}
