import fs from 'node:fs/promises';
import bcrypt from 'bcryptjs';
import JSZip from 'jszip';
import {SaxesParser} from 'saxes';
import {PDFDocument, StandardFonts} from 'pdf-lib';
import {id, hash, safePath, fail, text, editable, ensure} from './core.mjs';
import {query, rows, withTransaction} from './db.mjs';
import {document, publish} from './documents.mjs';
import {audit, requireEditor} from './security.mjs';

function xmlEscape(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

async function getEditableActiveFile(fileId, user) {
  const [f] = await query(
    `SELECT f.*, v.document_id, v.number, v.revision, d.active_version, d.lock_version, d.owner_id, d.department, d.status, d.title
     FROM v2_files f
     JOIN v2_versions v ON v.id = f.version_id
     JOIN v2_documents d ON d.id = v.document_id
     WHERE f.id = ?`,
    [fileId]
  );
  if (!f) fail('File tidak ditemukan', 404);
  if (f.status !== 'Aktif' || Number(f.number) !== Number(f.active_version)) {
    fail('Hanya file pada versi aktif dokumen yang dapat diedit atau ditandatangani', 409);
  }
  requireEditor(user, {ownerId: f.owner_id, department: f.department});
  return f;
}

export async function getPdfPagePreview(fileId, pageNumber, user) {
  const f = await getEditableActiveFile(fileId, user);
  if (f.extension !== 'pdf') fail('Tanda tangan visual diterapkan pada file PDF.', 400);
  const data = await fs.readFile(safePath(f.disk_path));
  const {PDFParse} = await import('pdf-parse');
  const parser = new PDFParse({data: new Uint8Array(data), maxImageSize: 16000000, isEvalSupported: false});
  try {
    const info = await parser.getInfo({parsePageInfo: true});
    const total = Number(info.total || 0);
    if (!total) fail('PDF tidak memiliki halaman.', 422);
    const pageNum = Math.max(1, Math.min(total, Math.trunc(Number(pageNumber) || 1)));
    const pageInfo = info.pages.find(p => p.pageNumber === pageNum) || info.pages[0];
    const scale = Math.min(1.6, 1100 / Math.max(pageInfo.width, pageInfo.height));
    const shot = await parser.getScreenshot({partial: [pageNum], scale, imageDataUrl: true, imageBuffer: false});
    return {
      totalPages: total,
      page: pageNum,
      width: pageInfo.width,
      height: pageInfo.height,
      imageDataUrl: shot.pages[0]?.dataUrl || ''
    };
  } finally {
    await parser.destroy();
  }
}

export async function applyPdfSignature(fileId, payload, user, req) {
  if (!user?.canSign && user?.role !== 'Super user') {
    fail('Akun Anda tidak memiliki izin khusus Penandatangan dokumen. Hubungi Super user.', 403);
  }
  const confirmPassword = String(payload.confirmPassword || '');
  if (!confirmPassword || confirmPassword.length > 200) {
    fail('Masukkan password akun Anda untuk konfirmasi keamanan penandatanganan.', 400);
  }
  const [uRow] = await query('SELECT password_hash FROM users WHERE id=? AND is_active=1', [user.id]);
  if (!uRow || !(await bcrypt.compare(confirmPassword, uRow.password_hash))) {
    fail('Password konfirmasi salah. Penandatanganan ditolak.', 403);
  }

  const f = await getEditableActiveFile(fileId, user);
  if (f.extension !== 'pdf') fail('Pilih file PDF untuk membubuhkan tanda tangan.', 400);

  const expectedVersion = Number(payload.expectedVersion);
  const expectedLockVersion = Number(payload.expectedLockVersion);
  if (expectedVersion !== Number(f.active_version) || expectedLockVersion !== Number(f.lock_version)) {
    fail('Versi dokumen telah berubah. Muat ulang halaman sebelum menyimpan tanda tangan.', 409);
  }

  const signatureDataUrl = String(payload.signatureDataUrl || '');
  const prefix = 'data:image/png;base64,';
  if (!signatureDataUrl.startsWith(prefix) || signatureDataUrl.length > 2 * 1024 * 1024) {
    fail('Gambar tanda tangan tidak valid atau terlalu besar.', 400);
  }
  const pngBytes = Buffer.from(signatureDataUrl.slice(prefix.length), 'base64');
  if (pngBytes.length < 32 || pngBytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') {
    fail('Format tanda tangan harus PNG transparan yang valid.', 400);
  }

  const xRatio = Number(payload.xRatio);
  const yRatio = Number(payload.yRatio);
  const widthRatio = Number(payload.widthRatio);
  const heightRatio = Number(payload.heightRatio);
  if (
    ![xRatio, yRatio, widthRatio, heightRatio].every(Number.isFinite) ||
    widthRatio <= 0.02 || widthRatio > 0.9 ||
    heightRatio <= 0.01 || heightRatio > 0.6 ||
    xRatio < 0 || yRatio < 0 || xRatio + widthRatio > 1.01 || yRatio + heightRatio > 1.01
  ) {
    fail('Posisi atau ukuran tanda tangan berada di luar halaman dokumen.', 400);
  }

  const summary = text(payload.summary || 'Penambahan tanda tangan pada dokumen PDF', 2000);
  const revision = text(String(payload.revision ?? f.revision ?? '0'), 40);

  const pdfBytes = await fs.readFile(safePath(f.disk_path));
  const pdfDoc = await PDFDocument.load(pdfBytes);
  const pages = pdfDoc.getPages();
  const pageIndex = Math.max(0, Math.min(pages.length - 1, (Math.trunc(Number(payload.page)) || 1) - 1));
  const page = pages[pageIndex];
  const {width: pageWidth, height: pageHeight} = page.getSize();

  const sigImage = await pdfDoc.embedPng(pngBytes);
  const drawWidth = widthRatio * pageWidth;
  const drawHeight = heightRatio * pageHeight;
  const drawX = Math.max(0, Math.min(pageWidth - drawWidth, xRatio * pageWidth));
  const drawY = Math.max(0, Math.min(pageHeight - drawHeight, pageHeight - (yRatio * pageHeight) - drawHeight));

  page.drawImage(sigImage, {
    x: drawX,
    y: drawY,
    width: drawWidth,
    height: drawHeight
  });

  if (payload.signerName && String(payload.signerName).trim()) {
    const label = String(payload.signerName).trim().slice(0, 80);
    const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    const textWidth = font.widthOfTextAtSize(label, 9);
    const centeredX = Math.max(4, Math.min(pageWidth - textWidth - 4, drawX + (drawWidth - textWidth) / 2));
    page.drawText(label, {
      x: centeredX,
      y: Math.max(4, drawY - 12),
      size: 9,
      font
    });
  }

  await ensure();
  const signedBytes = Buffer.from(await pdfDoc.save());
  const newFileId = id();
  const relative = 'derived/' + newFileId + '.pdf';
  const destination = safePath(relative);
  await fs.writeFile(destination, signedBytes, {flag: 'wx'});
  try {
    const outName = f.name.replace(/\.pdf$/i, '') + '-bertanda-tangan.pdf';
    const digest = hash(signedBytes);
    await withTransaction(async c => {
      await rows(
        c,
        "INSERT INTO v2_files(id,version_id,name,original_path,extension,origin,source_id,disk_path,sha256,size,note) VALUES(?,?,?,?,?,'converted',?,?,?,?,?)",
        [newFileId, f.version_id, outName, f.original_path, 'pdf', f.id, relative, digest, signedBytes.length, 'Salinan bertanda tangan · ' + summary]
      );
      await audit(c, user, req, 'SIGN_DOCUMENT', f.document_id, {
        sourceFileId: f.id,
        signedFileId: newFileId,
        version: Number(f.active_version),
        page: pageIndex + 1
      });
    });
    return {documentId: f.document_id, fileId: newFileId, version: Number(f.active_version), signed: true};
  } catch (e) {
    await fs.unlink(destination).catch(() => {});
    throw e;
  }
}

export async function readDocxEditableContent(fileId, user) {
  const f = await getEditableActiveFile(fileId, user);
  if (f.extension !== 'docx') fail('Editor teks langsung digunakan untuk file Word (.docx).', 400);
  const buffer = await fs.readFile(safePath(f.disk_path));
  const zip = await JSZip.loadAsync(buffer);
  const entry = zip.file('word/document.xml');
  if (!entry) fail('Isi dokumen Word tidak ditemukan.', 422);
  const xml = await entry.async('string');

  const paragraphs = [];
  const blocks = [];
  const parser = new SaxesParser();
  const local = q => q.split(':').pop();
  let inP = false, inT = false, current = '', style = 'normal', align = 'left', bold = false;
  let tableDepth = 0, currentTable = null, currentRow = null, currentCell = null;

  parser.on('opentag', tag => {
    const name = local(tag.name);
    if (name === 'tbl') {
      tableDepth++;
      if (tableDepth === 1) {
        currentTable = {type: 'table', rows: []};
        blocks.push(currentTable);
      }
    } else if (name === 'tr' && tableDepth === 1 && currentTable) {
      currentRow = {cells: []};
      currentTable.rows.push(currentRow);
    } else if (name === 'tc' && tableDepth === 1 && currentRow) {
      currentCell = {pIndices: []};
      currentRow.cells.push(currentCell);
    } else if (name === 'p') {
      inP = true;
      current = '';
      style = 'normal';
      align = 'left';
      bold = false;
    } else if (inP && name === 'pStyle') {
      const val = Object.entries(tag.attributes).find(([k]) => local(k) === 'val')?.[1] || '';
      if (/heading1|judul1|title/i.test(val)) style = 'h1';
      else if (/heading2|judul2|subtitle/i.test(val)) style = 'h2';
    } else if (inP && name === 'jc') {
      const val = Object.entries(tag.attributes).find(([k]) => local(k) === 'val')?.[1] || '';
      if (['center', 'right', 'both'].includes(val)) align = val === 'both' ? 'justify' : val;
    } else if (inP && name === 'b') {
      const val = Object.entries(tag.attributes).find(([k]) => local(k) === 'val')?.[1];
      if (val !== '0' && val !== 'false') bold = true;
    } else if (inP && name === 't') {
      inT = true;
    } else if (inP && name === 'tab') {
      current += '\t';
    } else if (inP && name === 'br') {
      current += '\n';
    }
  });
  parser.on('text', v => { if (inP && inT) current += v; });
  parser.on('cdata', v => { if (inP && inT) current += v; });
  parser.on('closetag', tag => {
    const name = local(tag.name);
    if (name === 't') inT = false;
    if (name === 'p' && inP) {
      inP = false;
      const idx = paragraphs.length;
      paragraphs.push({index: idx, text: current, style, align, bold});
      if (tableDepth >= 1 && currentCell) {
        currentCell.pIndices.push(idx);
      } else if (tableDepth === 0) {
        blocks.push({type: 'paragraph', index: idx});
      }
    } else if (name === 'tc' && tableDepth === 1) {
      currentCell = null;
    } else if (name === 'tr' && tableDepth === 1) {
      currentRow = null;
    } else if (name === 'tbl') {
      if (tableDepth === 1) currentTable = null;
      tableDepth = Math.max(0, tableDepth - 1);
    }
  });
  parser.write(xml).close();

  return {
    fileId: f.id,
    fileName: f.name,
    revision: f.revision,
    activeVersion: Number(f.active_version),
    lockVersion: Number(f.lock_version),
    paragraphs,
    blocks
  };
}

function replaceDocxParagraphTexts(xml, updatedTexts) {
  // Replace text inside each top-level <w:p ...>...</w:p> while preserving paragraph properties (<w:pPr>)
  // when text changes, or leaving unchanged paragraphs untouched byte-for-byte.
  let pIndex = 0;
  return xml.replace(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g, match => {
    const idx = pIndex++;
    if (idx >= updatedTexts.length) return match;

    // Extract current plain text of this paragraph
    let oldText = '';
    const tokenRe = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\s*\/>|<w:br(?:\s[^>]*)?\/>/g;
    let m;
    while ((m = tokenRe.exec(match)) !== null) {
      if (m[0].startsWith('<w:tab')) oldText += '\t';
      else if (m[0].startsWith('<w:br')) oldText += '\n';
      else oldText += m[1].replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&apos;', "'").replaceAll('&amp;', '&');
    }
    const nextText = String(updatedTexts[idx] ?? '');
    if (nextText === oldText) return match;

    const openTagMatch = /^<w:p(?:\s[^>]*)?>/.exec(match);
    const openTag = openTagMatch ? openTagMatch[0] : '<w:p>';
    const pPrMatch = /<w:pPr(?:\s[^>]*)?>[\s\S]*?<\/w:pPr>/.exec(match);
    const pPr = pPrMatch ? pPrMatch[0] : '';
    const rPrMatch = /<w:rPr(?:\s[^>]*)?>[\s\S]*?<\/w:rPr>/.exec(match);
    const rPr = rPrMatch ? rPrMatch[0] : '';

    if (!nextText) {
      return `${openTag}${pPr}</w:p>`;
    }

    const lines = nextText.split('\n');
    const runs = lines.map((line, i) => {
      const escaped = xmlEscape(line);
      const br = i > 0 ? '<w:br/>' : '';
      return `${br}<w:t xml:space="preserve">${escaped}</w:t>`;
    }).join('');

    return `${openTag}${pPr}<w:r>${rPr}${runs}</w:r></w:p>`;
  });
}

export async function saveDocxEditableContent(fileId, payload, user, req) {
  const f = await getEditableActiveFile(fileId, user);
  if (f.extension !== 'docx') fail('Hanya file Word (.docx) yang dapat disimpan melalui editor ini.', 400);

  const expectedVersion = Number(payload.expectedVersion);
  const expectedLockVersion = Number(payload.expectedLockVersion);
  if (expectedVersion !== Number(f.active_version) || expectedLockVersion !== Number(f.lock_version)) {
    fail('Versi dokumen telah berubah. Muat ulang halaman sebelum menyimpan perubahan.', 409);
  }

  if (!Array.isArray(payload.paragraphs) || payload.paragraphs.length > 20000) {
    fail('Isi paragraf dokumen tidak valid.', 400);
  }
  const summary = text(payload.summary || 'Edit isi dokumen langsung melalui aplikasi web', 2000);
  const revision = text(String(payload.revision ?? f.revision ?? '0'), 40);

  const buffer = await fs.readFile(safePath(f.disk_path));
  const zip = await JSZip.loadAsync(buffer);
  const entry = zip.file('word/document.xml');
  if (!entry) fail('Struktur Word tidak valid.', 422);

  const originalXml = await entry.async('string');
  const updatedTexts = payload.paragraphs.map(p => (typeof p === 'string' ? p : String(p?.text ?? '')));
  let nextXml = replaceDocxParagraphTexts(originalXml, updatedTexts);

  // If user added extra paragraphs at the end of the document, append them before </w:body>
  const existingCount = (originalXml.match(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g) || []).length;
  if (updatedTexts.length > existingCount) {
    const extraXml = updatedTexts.slice(existingCount)
      .filter(line => line.trim().length > 0)
      .map(line => `<w:p><w:r><w:t xml:space="preserve">${xmlEscape(line)}</w:t></w:r></w:p>`)
      .join('');
    if (extraXml) {
      nextXml = nextXml.replace(/<\/w:body>/, `${extraXml}</w:body>`);
    }
  }

  zip.file('word/document.xml', nextXml);

  await ensure();
  const tempPath = safePath('work/edited-' + id() + '.docx');
  const outBuffer = await zip.generateAsync({type: 'nodebuffer', compression: 'DEFLATE'});
  await fs.writeFile(tempPath, outBuffer);

  try {
    const published = await publish(
      tempPath,
      f.name,
      {
        documentId: f.document_id,
        expectedVersion,
        expectedLockVersion,
        revision,
        summary,
        title: f.title,
        mode: 'update'
      },
      user,
      req
    );
    await audit(null, user, req, 'WEB_EDIT_DOCUMENT', f.document_id, {
      sourceFileId: f.id,
      newVersion: published.version
    });
    return published;
  } finally {
    await fs.unlink(tempPath).catch(() => {});
  }
}
