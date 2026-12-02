import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import {PDFDocument,rgb} from 'pdf-lib';
import {toXlsx} from '../src/lib/xlsx.mjs';
import {docxFromPages} from '../src/lib/conversion.mjs';
import {workbookPreview,compareContent} from '../src/lib/version-content.mjs';

async function workbook(value){
 const zip=await JSZip.loadAsync(await toXlsx([['DUMMY',value]]));
 const xml=await zip.file('xl/workbook.xml').async('string');
 zip.file('xl/workbook.xml',xml.replace('</sheets>','<sheet name="TEST kedua" sheetId="2" r:id="second"/></sheets>'));
 const rel=await zip.file('xl/_rels/workbook.xml.rels').async('string');
 zip.file('xl/_rels/workbook.xml.rels',rel.replace('</Relationships>','<Relationship Id="second" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="/xl/worksheets/other.xml"/></Relationships>'));
 zip.file('xl/worksheets/other.xml','<worksheet><sheetData><row r="5"><c r="D5" t="inlineStr"><is><t>DUMMY &amp; TEST</t></is></c></row></sheetData></worksheet>');
 return zip.generateAsync({type:'nodebuffer'});
}

test('preview selects a related worksheet and preserves sparse addresses',async()=>{
 const data=await workbook('lama'),preview=await workbookPreview(data,1);
 assert.deepEqual(preview.sheets,['Jawaban','TEST kedua']);
 assert.deepEqual(preview.cells,[{address:'D5',value:'DUMMY & TEST'}]);
 await assert.rejects(workbookPreview(data,2));
});
test('revision locates a changed Excel cell across sheets',async()=>{
 const result=await compareContent('xlsx',await workbook('lama'),await workbook('baru'));
 assert.deepEqual(result.changes,[{location:'Jawaban!B1',before:'lama',after:'baru'}]);
});
test('revision locates changed Word paragraph',async()=>{
 const doc=text=>docxFromPages([{text:'DUMMY\n'+text}]);
 assert.deepEqual((await compareContent('docx',await doc('lama'),await doc('baru'))).changes,[{location:'Paragraf 2',before:'lama',after:'baru'}]);
});
test('revision detects a visual PDF page change without selectable text',async()=>{
 async function pdf(color){const doc=await PDFDocument.create();doc.setTitle('DUMMY');doc.addPage([100,100]);doc.addPage([100,100]).drawRectangle({x:5,y:5,width:50,height:50,color});return Buffer.from(await doc.save());}
 const result=await compareContent('pdf',await pdf(rgb(1,0,0)),await pdf(rgb(0,0,1)));
 assert.deepEqual(result.changes.map(c=>c.location),['Halaman 2']);
});
