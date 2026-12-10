#!/usr/bin/env node
/**
 * Re-import Dokumen Final (folder atau kumpulan .zip) dengan struktur rapi:
 * - Menghapus folder terpisah "Formulir Versi PDF" / "Formulir Versi Word"
 * - Menggabungkan pasangan PDF + Word (DOCX/XLSX) ke dalam 1 dokumen yang sama
 * - Jika --reset-docs diberikan, HANYA menghapus data dokumen/folder/job lama
 *   (TIDAK menyentuh tabel users, roles, departments, master values, sessions).
 *
 * Pemakaian (di dalam container edms-ups-app atau lingkungan dengan env DB_* & STORAGE_ROOT):
 *   node scripts/reimport-merged-documents.mjs --source /path/to/DokumenFinal --reset-docs
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import {query, pool} from '../src/lib/db.mjs';
import {publish} from '../src/lib/documents.mjs';
import {ensure} from '../src/lib/core.mjs';
import {departmentCode, departmentLabels} from '../src/lib/document-classification.mjs';
import {filenameIdentity} from '../src/lib/filename-identity.mjs';

const args = process.argv.slice(2);
const srcIdx = args.indexOf('--source');
const srcDir = srcIdx >= 0 ? args[srcIdx + 1] : process.env.IMPORT_SOURCE_DIR;
const resetDocs = args.includes('--reset-docs');

if (!srcDir) {
  console.error('Usage: node scripts/reimport-merged-documents.mjs --source <dir> [--reset-docs]');
  process.exit(1);
}

function normalizeFolderParts(folderParts) {
  return folderParts.filter(p => !/^(formulir\s+)?versi\s+(word|pdf|excel|edit)$/i.test(p.trim()));
}

function docPairKey(category, normRel, fileName) {
  const idInfo = filenameIdentity(fileName);
  const base = (idInfo.code || fileName.replace(/\.[^.]+$/, '')).toLowerCase().replace(/[^a-z0-9]+/g, '');
  return `${category.toLowerCase()}|${normRel.toLowerCase()}|${base}`;
}

async function collectFromDirectory(rootDir) {
  const entries = [];
  async function walk(dir, relParts) {
    const dirents = await fs.readdir(dir, {withFileTypes: true});
    for (const d of dirents) {
      if (d.name.startsWith('~$') || d.name === '.DS_Store' || d.name === 'Thumbs.db') continue;
      const full = path.join(dir, d.name);
      if (d.isDirectory()) {
        await walk(full, [...relParts, d.name.trim()]);
      } else if (d.isFile()) {
        const ext = path.extname(d.name).toLowerCase().slice(1);
        if (['pdf', 'docx', 'xlsx'].includes(ext)) {
          entries.push({
            rawParts: [...relParts, d.name.trim()],
            readBuffer: () => fs.readFile(full)
          });
        }
      }
    }
  }
  await walk(rootDir, []);
  return entries;
}

async function collectEntries(sourceDir) {
  const items = await fs.readdir(sourceDir, {withFileTypes: true});
  const zips = items.filter(i => i.isFile() && i.name.toLowerCase().endsWith('.zip')).map(i => i.name).sort();
  if (zips.length > 0) {
    const entries = [];
    for (const zName of zips) {
      console.log('Reading ZIP:', zName);
      const buf = await fs.readFile(path.join(sourceDir, zName));
      const zip = await JSZip.loadAsync(buf);
      for (const entry of Object.values(zip.files)) {
        if (entry.dir) continue;
        const rawParts = entry.name.replace(/\\/g, '/').split('/').map(p => p.trim()).filter(Boolean);
        if (!rawParts.length) continue;
        const fileName = rawParts[rawParts.length - 1];
        if (fileName.startsWith('~$') || fileName === '.DS_Store' || fileName === 'Thumbs.db') continue;
        const ext = path.extname(fileName).toLowerCase().slice(1);
        if (!['pdf', 'docx', 'xlsx'].includes(ext)) continue;
        entries.push({rawParts, readBuffer: () => entry.async('nodebuffer')});
      }
    }
    return entries;
  }
  return collectFromDirectory(sourceDir);
}

await ensure();
await query("INSERT IGNORE INTO v2_master_values(type,value,is_active) VALUES('department','Semua Bidang',1)").catch(() => {});

const [adminUser] = await query(
  "SELECT u.id,u.username,u.full_name fullName,u.bidang,r.name role FROM users u JOIN roles r ON r.id=u.role_id WHERE u.is_active=1 AND r.name IN ('super_admin','admin') ORDER BY u.id LIMIT 1"
);
if (!adminUser) throw new Error('Akun admin/super_admin aktif tidak ditemukan');

if (resetDocs) {
  console.log('Membersihkan data dokumen & folder lama (akun/roles/master tetap utuh)...');
  const tables = [
    'v2_conversion_jobs',
    'v2_document_reviews',
    'v2_favorites',
    'v2_revision_history',
    'v2_files',
    'v2_versions',
    'v2_documents',
    'v2_folder_nodes',
    'v2_import_items',
    'v2_import_batches'
  ];
  await query('SET FOREIGN_KEY_CHECKS=0');
  for (const tbl of tables) {
    await query(`DELETE FROM ${tbl}`).catch(() => {});
  }
  await query('SET FOREIGN_KEY_CHECKS=1');
}

const [defaultKindRow] = await query("SELECT value FROM v2_master_values WHERE type='kind' AND is_active=1 LIMIT 1");
const fallbackKind = defaultKindRow?.value || 'Formulir Mutu';
const entries = await collectEntries(srcDir);

// PDF duluan supaya PDF jadi utama dan DOCX/XLSX langsung menempel ke dokumen yang sama
entries.sort((a, b) => {
  const ea = path.extname(a.rawParts[a.rawParts.length - 1]).toLowerCase();
  const eb = path.extname(b.rawParts[b.rawParts.length - 1]).toLowerCase();
  return (ea === '.pdf' ? 0 : 1) - (eb === '.pdf' ? 0 : 1);
});

const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'edms-merged-import-'));
const req = {headers: new Headers({'user-agent': 'nas-reimport-merged'})};
let scanned = 0, createdDocs = 0, attachedPairs = 0;
const failed = [];
const docByKey = new Map();

try {
  for (const item of entries) {
    const rawParts = item.rawParts;
    const fileName = rawParts[rawParts.length - 1];
    const ext = path.extname(fileName).toLowerCase().slice(1);
    scanned++;

    const cleanRel = rawParts.join('/');
    const category = rawParts[0] || '';
    const normRel = normalizeFolderParts(rawParts.slice(1, -1)).join('/');
    const deptCode = departmentCode(category) || departmentCode(cleanRel);
    const dept = (deptCode && departmentLabels[deptCode]) || (/^0\.\s*MM\b/i.test(category) ? 'Semua Bidang' : adminUser.bidang || 'Semua Bidang');
    const guessedKind = /lampiran/i.test(normRel) || /^lampiran/i.test(fileName) ? 'Lampiran'
      : /^0\.\s*MM\b/i.test(category) ? 'Manual Mutu'
      : /\bPR\b|prosedur/i.test(fileName) ? 'SOP/Prosedur'
      : /\bIK\b|instruksi/i.test(fileName) ? 'Instruksi Kerja'
      : /\bFR\b|formulir|form/i.test(fileName) ? 'Formulir Mutu'
      : fallbackKind;

    const pairKey = docPairKey(category, normRel, fileName);
    const existing = docByKey.get(pairKey);
    const tmpFile = path.join(tmpDir, `item-${scanned}.${ext}`);

    try {
      const data = await item.readBuffer();
      await fs.writeFile(tmpFile, data);

      if (existing && !existing.exts.has(ext)) {
        const [dRow] = await query('SELECT active_version,lock_version FROM v2_documents WHERE id=?', [existing.id]);
        const [vRow] = await query('SELECT revision FROM v2_versions WHERE document_id=? AND number=?', [existing.id, dRow.active_version]);
        await publish(
          tmpFile,
          fileName,
          {
            documentId: existing.id,
            mode: 'attach',
            expectedVersion: Number(dRow.active_version),
            expectedLockVersion: Number(dRow.lock_version),
            revision: String(vRow.revision || '0'),
            originalPath: cleanRel,
            summary: 'Format pendamping (' + ext.toUpperCase() + ')'
          },
          adminUser,
          req
        );
        existing.exts.add(ext);
        attachedPairs++;
      } else {
        const pub = await publish(
          tmpFile,
          fileName,
          {
            originalPath: cleanRel,
            department: dept,
            kind: guessedKind,
            summary: 'Dokumen awal'
          },
          adminUser,
          req,
          {location: {category, relativePath: normRel, department: dept}}
        );
        if (!existing) docByKey.set(pairKey, {id: pub.documentId, exts: new Set([ext])});
        createdDocs++;
      }
    } catch (err) {
      failed.push({path: cleanRel, error: err.message});
    } finally {
      await fs.unlink(tmpFile).catch(() => {});
    }
  }
} finally {
  await fs.rm(tmpDir, {recursive: true, force: true}).catch(() => {});
}

const [docTotal] = await query("SELECT COUNT(*) total FROM v2_documents WHERE status='Aktif'");
const [fileTotal] = await query('SELECT COUNT(*) total FROM v2_files');
const [folderTotal] = await query('SELECT COUNT(*) total FROM v2_folder_nodes WHERE is_deleted=0');
console.log(JSON.stringify({
  ok: true,
  scanned,
  createdDocs,
  attachedPairs,
  failedCount: failed.length,
  failedSample: failed.slice(0, 10),
  docTotal: Number(docTotal.total),
  fileTotal: Number(fileTotal.total),
  folderTotal: Number(folderTotal.total)
}, null, 2));
await pool().end();
