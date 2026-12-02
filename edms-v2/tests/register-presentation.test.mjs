import assert from 'node:assert/strict';
import test from 'node:test';
import {attachmentLabel,policyUploadLocation} from '../src/lib/register-category.mjs';

test('nomor lampiran resmi tetap sama setelah filter atau pengurutan',()=>{
 assert.deepEqual(attachmentLabel('Lampiran 02. Struktur organisasi',4),{number:'2',title:'Struktur organisasi'});
 assert.deepEqual(attachmentLabel('Lampiran 3 - Lampiran: Daftar acuan',0),{number:'3',title:'Daftar acuan'});
 assert.deepEqual(attachmentLabel('Daftar lampiran audit',1),{number:'2',title:'Daftar lampiran audit'});
});
test('empat lokasi unggah kebijakan dipilih dari daftar tetap',()=>{
 for(const menu of ['Ketetapan','Peraturan'])for(const section of ['Lembaga','Internal']){
  assert.deepEqual(policyUploadLocation(menu+'/'+section),{category:menu,relativePath:section});
 }
 assert.equal(policyUploadLocation('Peraturan/../Lembaga'),null);
});
