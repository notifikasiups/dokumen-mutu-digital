import JSZip from 'jszip';
import {SaxesParser} from 'saxes';
import path from 'node:path';
import {hash,fail} from './core.mjs';

const tooLarge=()=>fail('Dokumen melebihi batas analisis. Buka file asli untuk memeriksa seluruh isi.',422);
const snippet=value=>value.length>350?value.slice(0,349)+'…':value;

async function openOffice(buffer){
 const zip=await JSZip.loadAsync(buffer);
 let total=0;
 for(const entry of Object.values(zip.files)){
  total+=entry._data?.uncompressedSize||0;
  if(total>48*1024*1024)tooLarge();
 }
 return zip;
}
async function parsePart(zip,name,handlers,optional=false){
 const entry=zip.file(name);
 if(!entry){if(optional)return;fail('Bagian dokumen Office tidak tersedia.',422);}
 if(entry._data.uncompressedSize>12*1024*1024)tooLarge();
 const parser=new SaxesParser();
 parser.on('doctype',()=>fail('Deklarasi DTD tidak didukung.',422));
 const local=q=>q.split(':').pop();
 parser.on('opentag',tag=>handlers.open?.(local(tag.name),tag.attributes));
 parser.on('closetag',tag=>handlers.close?.(local(tag.name)));
 parser.on('text',value=>handlers.text?.(value));
 parser.on('cdata',value=>handlers.text?.(value));
 parser.write(await entry.async('string')).close();
}
async function readWorkbook(buffer){
 const zip=await openOffice(buffer),targets=new Map(),sheets=[],strings=[];
 await parsePart(zip,'xl/_rels/workbook.xml.rels',{open(tag,a){
  if(tag==='Relationship'&&a.TargetMode!=='External'&&a.Type?.endsWith('/worksheet')){
   const target=a.Target.startsWith('/')?a.Target.slice(1):path.posix.normalize('xl/'+a.Target);
   if(target.startsWith('xl/'))targets.set(a.Id,target);
  }
 }});
 await parsePart(zip,'xl/workbook.xml',{open(tag,a){
  if(tag==='sheet'&&(!a.state||a.state==='visible')){
   const rel=Object.keys(a).find(k=>k.endsWith(':id')),target=targets.get(a[rel]);
   if(target)sheets.push({name:a.name,target});
  }
 }});
 if(!sheets.length)fail('Workbook tidak memiliki lembar kerja yang dapat ditampilkan.',422);
 let shared='',inText=false;
 await parsePart(zip,'xl/sharedStrings.xml',{
  open(tag){if(tag==='si')shared='';if(tag==='t')inText=true;},
  text(v){if(inText)shared+=v;},
  close(tag){if(tag==='t')inText=false;if(tag==='si'){strings.push(shared);if(strings.length>150000)tooLarge();}}
 },true);
 return {sheets,async read(i,visit){
  let cell=null,field='';
  await parsePart(zip,sheets[i].target,{
   open(tag,a){
    if(tag==='c')cell={address:a.r,type:a.t,v:'',f:'',t:''};
    if(cell&&['t','v','f'].includes(tag))field=tag;
   },
   text(v){if(cell&&field)cell[field]+=v;},
   close(tag){
    if(tag===field)field='';
    if(tag==='c'&&cell){
     const {address,type,v,f,t}=cell;
     if(!/^[A-Z]{1,3}[1-9]\d{0,6}$/.test(address))fail('Alamat sel tidak tersedia atau tidak valid.',422);
     const value=type==='s'?(strings[Number(v)]??''):type==='inlineStr'?t:type==='b'?(v==='1'?'TRUE':'FALSE'):v;
     const display=f?'='+f+(value?' → '+value:''):value;
     if(display)visit(address,display);
     cell=null;
    }
   }
  });
 }};
}
export async function workbookPreview(data,sheet=0,page=0){
 const book=await readWorkbook(data);
 if(!Number.isSafeInteger(sheet)||!book.sheets[sheet]||!Number.isSafeInteger(page)||page<0)fail('Pilihan lembar atau halaman tidak valid.',400);
 const cells=[],limit=120;let total=0;
 await book.read(sheet,(address,value)=>{
  if(total>=page*limit&&cells.length<limit)cells.push({address,value:snippet(value)});
  total++;
 });
 return {sheets:book.sheets.map(s=>s.name),cells,page,pages:Math.max(1,Math.ceil(total/limit)),total};
}
async function officeLocations(ext,data){
 const values=new Map();
 function add(key,value){if(values.size>=50000)tooLarge();values.set(key,value);}
 if(ext==='xlsx'){
  const book=await readWorkbook(data);
  for(const [i,sheet] of book.sheets.entries())await book.read(i,(address,value)=>add(sheet.name+'!'+address,value));
 }else{
  const zip=await openOffice(data);
  let paragraph='',index=0,inText=false;
  await parsePart(zip,'word/document.xml',{
   open(tag){if(tag==='p'){paragraph='';index++;}if(tag==='t')inText=true;if(tag==='tab')paragraph+='\t';if(tag==='br')paragraph+='\n';},
   text(v){if(inText)paragraph+=v;},
   close(tag){if(tag==='t')inText=false;if(tag==='p'&&paragraph)add('Paragraf '+index,paragraph);}
  });
 }
 return values;
}
async function pdfLocations(data){
 const {PDFParse}=await import('pdf-parse');
 const parser=new PDFParse({data:new Uint8Array(data),maxImageSize:16000000,isEvalSupported:false});
 try{
  if((await parser.getInfo()).total>500)tooLarge();
  const info=await parser.getInfo({parsePageInfo:true}),pages=new Map();
  const textResult=await parser.getText().catch(()=>null);
  const pageTexts=new Map((textResult?.pages||[]).map(p=>[Number(p.num),String(p.text||'').replace(/\s+/g,' ').trim()]));
  for(const p of info.pages){
   const txt=pageTexts.get(p.pageNumber)||'';
   if(txt){
    pages.set('Halaman '+p.pageNumber,{key:hash(txt),text:txt});
   }else{
    const scale=Math.min(1,768/Math.max(p.width,p.height));
    if(!Number.isFinite(scale)||scale<=0)fail('Ukuran halaman PDF tidak valid.',422);
    const image=await parser.getScreenshot({partial:[p.pageNumber],scale,imageDataUrl:false,imageBuffer:true});
    pages.set('Halaman '+p.pageNumber,{key:hash(image.pages[0].data),text:'Perubahan visual pada halaman (PDF pindai)'});
   }
  }
  return pages;
 }finally{await parser.destroy();}
}
export async function compareContent(ext,before,after){
 if(!['pdf','xlsx','docx'].includes(ext))fail('Format perbandingan tidak didukung.',422);
 const read=ext==='pdf'?pdfLocations:data=>officeLocations(ext,data);
 const old=await read(before),current=await read(after),changes=[];let total=0;
 for(const location of new Set([...old.keys(),...current.keys()])){
  const a=old.get(location),b=current.get(location);
  const keyA=ext==='pdf'?a?.key:a,keyB=ext==='pdf'?b?.key:b;
  if(keyA===keyB)continue;
  total++;
  if(changes.length<100){
   const label=value=>value===undefined?null:ext==='pdf'?snippet(value.text):snippet(value);
   changes.push({location,before:label(a),after:label(b)});
  }
 }
 return {changes,total};
}
