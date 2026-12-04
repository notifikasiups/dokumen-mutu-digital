import test from 'node:test';
import assert from 'node:assert/strict';
import {editable} from '../src/lib/core.mjs';
import {roleTarget} from '../scripts/role-migration.mjs';
test('Editor permission follows exact assigned department, including owned documents',()=>{
 const editor={id:1,role:'Editor',bidang:'Umum'};
 assert.equal(editable(editor,{ownerId:1,department:'PMA'}),false);
 assert.equal(editable(editor,{ownerId:99,department:'Umum'}),true);
 assert.equal(editable({...editor,bidang:''}),false);
 assert.equal(editable({...editor,role:'Viewer'},{ownerId:1,department:'Umum'}),false);
 assert.equal(editable({...editor,role:'Admin Sistem'},{ownerId:1,department:'Umum'}),false);
 assert.equal(editable({...editor,role:'Super user'},{department:'PMA'}),true);
});
test('legacy roles migrate deterministically without promoting read-only accounts',()=>{
 for(const name of ['Tim Mutu','Manager Bidang','Pimpinan Unit','Viewer'])assert.equal(roleTarget(name),'Viewer');
 assert.equal(roleTarget('Admin Sistem'),'Super user');assert.equal(roleTarget('Penyusun Dokumen'),'Editor');
 assert.throws(()=>roleTarget('unrecognized'));
});
test('Editor BMK dan alias resminya dapat mengubah dokumen di semua bidang',()=>{
 for(const bidang of ['BMK','Bidang Mutu dan Kinerja','Bidang Pengendalian Mutu, Kinerja, Keuangan dan Umum']){
  assert.equal(editable({role:'Editor',bidang},{department:'BST'}),true);
  assert.equal(editable({role:'Editor',bidang},{department:'Umum'}),true);
  assert.equal(editable({role:'Viewer',bidang},{department:'BST'}),false);
 }
});
test('penghapusan melindungi diri sendiri dan Super user aktif terakhir',async()=>{
 const {validateAccountDeletion}=await import('../src/lib/management.mjs');
 assert.equal(typeof validateAccountDeletion,'function');
 assert.throws(()=>validateAccountDeletion(1,1,true,2),/sendiri/);
 assert.throws(()=>validateAccountDeletion(1,2,true,1),/Admin aktif/);
 assert.doesNotThrow(()=>validateAccountDeletion(1,2,false,1));
});
