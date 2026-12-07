import fs from 'node:fs/promises';
import {workbookPreview,compareContent} from '../src/lib/version-content.mjs';

const [operation,extension,before,after,sheet,page]=process.argv.slice(2);
try{
 const read=async file=>{
  if((await fs.stat(file)).size>64*1024*1024)throw new Error('size');
  return fs.readFile(file);
 };
 const result=operation==='sheet'
  ?await workbookPreview(await read(before),Number(sheet),Number(page))
  :await compareContent(extension,await read(before),await read(after));
 console.log(JSON.stringify({result}));
}catch(error){
 const message=error.status?error.message:error.message==='size'?'Batas analisis per file adalah 32 MB.':'Isi file tidak dapat dianalisis. Periksa melalui file asli.';
 console.log(JSON.stringify({error:message,status:error.status||422}));
}
