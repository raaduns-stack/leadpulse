import test from 'node:test';
import assert from 'node:assert/strict';
import xlsx from 'xlsx';
import { extractDocument, closeDocumentWorkers } from '../../src/crawler/documentWorker.ts';
test.after(async () => closeDocumentWorkers());
test('CSV document parsing runs in worker', async () => assert.deepEqual((await extractDocument('csv', Buffer.from('name,email\nAda,ada@example.com\n'))).rows, [['name','email'],['Ada','ada@example.com']]));
test('XLSX and XLS documents parse in worker threads', async () => {
  const book = xlsx.utils.book_new(); xlsx.utils.book_append_sheet(book, xlsx.utils.aoa_to_sheet([['name','email'],['Ada','ada@example.com']]), 'Contacts');
  for (const kind of ['xlsx','xls']) { const bytes = xlsx.write(book, { type:'buffer', bookType:kind }); const result = await extractDocument(kind, bytes); assert.deepEqual(result.rows[1], ['Ada','ada@example.com']); }
});
function minimalPdf() {
 const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << >> /Contents 4 0 R >>','<< /Length 0 >>\nstream\n\nendstream'];
 let body='%PDF-1.4\n'; const offsets=[0];
 for(let i=0;i<objects.length;i++){offsets.push(Buffer.byteLength(body));body+=`${i+1} 0 obj\n${objects[i]}\nendobj\n`;}
 const xref=Buffer.byteLength(body); body+=`xref\n0 ${objects.length+1}\n0000000000 65535 f \n`;
 for(let i=1;i<offsets.length;i++)body+=`${String(offsets[i]).padStart(10,'0')} 00000 n \n`;
 body+=`trailer\n<< /Size ${objects.length+1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
 return Buffer.from(body);
}
test('valid PDF parsing runs in the worker thread', async () => { const result=await extractDocument('pdf',minimalPdf()); assert.equal(result.pages,1); assert.equal(result.rows.length,1); });
test('malformed PDF is rejected and worker remains reusable', async () => { await assert.rejects(extractDocument('pdf', Buffer.from('not a pdf'))); assert.deepEqual((await extractDocument('csv', Buffer.from('a\nb'))).rows, [['a'],['b']]); });
test('document parser rejects inputs above 15 MiB before dispatch', async () => assert.rejects(extractDocument('csv', new Uint8Array(15*1024*1024+1)), /15 MiB/));
