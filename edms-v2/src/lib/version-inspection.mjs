import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import path from 'node:path';
import {safePath,fail} from './core.mjs';

const run=promisify(execFile);
let inUse=false;
export function assertVersionPair(before,after){
 if(before.document_id!==after.document_id||Number(before.number)+1!==Number(after.number)
  ||before.extension!==after.extension||before.origin!=='original'||after.origin!=='original')
  fail('Pilih dua file asli berformat sama dari revisi berurutan pada dokumen ini.',400);
}
export async function inspectVersion(operation,file,other=null,sheet=0,page=0){
 if(inUse)fail('Pratinjau sedang digunakan. Coba lagi sebentar.',429);
 inUse=true;
 try{
  const script=path.join(process.cwd(),'scripts','inspect-version.mjs');
  const {stdout}=await run(process.execPath,['--max-old-space-size=384',script,operation,file.extension,safePath(file.disk_path),other?safePath(other.disk_path):'',String(sheet),String(page)],{windowsHide:true,timeout:120000,killSignal:'SIGKILL',maxBuffer:2*1024*1024});
  const output=JSON.parse(stdout.trim().split('\n').at(-1));
  if(output.error)fail(output.error,output.status);
  return output.result;
 }catch(e){
  if(e.status)throw e;
  fail('Analisis tidak selesai dalam batas sumber daya. Buka file asli atau coba kembali.',422);
 }finally{inUse=false;}
}
