#!/usr/bin/env node
/**
 * Import folder atau file .zip Regulasi ke menu Peraturan (Lembaga: DJK/KAN/BNSP & Internal).
 * Non-destruktif: TIDAK menghapus data dokumen/akun lama, dan otomatis melewati dokumen yang sudah ada.
 *
 * Pemakaian (di dalam container edms-ups-app):
 *   node scripts/import-regulasi.mjs --source /path/to/Regulasi.zip
 *   node scripts/import-regulasi.mjs --source /path/to/Regulasi
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import {query, pool} from '../src/lib/db.mjs';
import {publish} from '../src/lib/documents.mjs';
import {ensure} from '../src/lib/core.mjs';

const args = process.argv.slice(2);
const srcIdx = args.indexOf('--source');
const srcPath = srcIdx >= 0 ? args[srcIdx + 1] : process.env.REGULASI_SOURCE;

if (!srcPath) {
  console.error('Usage: node scripts/import-regulasi.mjs --source <Regulasi.zip|folder>');
  process.exit(1);
}

function resolveTarget(relParts) {
  // Hapus prefix folder "Regulasi" jika ada
  const parts = relParts.filter(Boolean);
  const start = parts.findIndex(p => /^regulasi$/i.test(p));
  const sub = start >= 0 ? parts.slice(start + 1) : parts;
  if (sub.length === 0) return null;
  const folder = sub.length > 1 ? sub[0] : '';
  if (/djk/i.test(folder)) return {category: 'Peraturan/Lembaga/DJK', relPath: 'Lembaga/DJK', policySection: 'Peraturan/Lembaga'};
  if (/kan/i.test(folder)) return {category: 'Peraturan/Lembaga/KAN', relPath: 'Lembaga/KAN', policySection: 'Peraturan/Lembaga'};
  if (/bnsp/i.test(folder)) return {category: 'Peraturan/Lembaga/BNSP', relPath: 'Lembaga/BNSP', policySection: 'Peraturan/Lembaga'};
  return {category: 'Peraturan/Internal', relPath: 'Internal', policySection: 'Peraturan/Internal'};
}

async function collectEntries(inputPath) {
  const st = await fs.stat(inputPath);
  const items = [];
  if (st.isFile() && inputPath.toLowerCase().endsWith('.zip')) {
    const buf = await fs.readFile(inputPath);
    const zip = await JSZip.loadAsync(buf);
    for (const entry of Object.values(zip.files)) {
      if (entry.dir) continue;
      const rawParts = entry.name.replace(/\\/g, '/').split('/').map(p => p.trim()).filter(Boolean);
      if (!rawParts.length) continue;
      const fileName = rawParts[rawParts.length - 1];
      if (fileName.startsWith('~$') || fileName === '.DS_Store' || fileName === 'Thumbs.db') continue;
      const ext = path.extname(fileName).toLowerCase().slice(1);
      if (!['pdf', 'docx', 'xlsx'].includes(ext)) continue;
      items.push({rawParts, fileName, ext, readBuffer: () => entry.async('nodebuffer')});
    }
    return items;
  }
  async function walk(dir, rel) {
    const dirents = await fs.readdir(dir, {withFileTypes: true});
    for (const d of dirents) {
      if (d.name.startsWith('~$') || d.name === '.DS_Store' || d.name === 'Thumbs.db') continue;
      const full = path.join(dir, d.name);
      if (d.isDirectory()) await walk(full, [...rel, d.name.trim()]);
      else if (d.isFile()) {
        const ext = path.extname(d.name).toLowerCase().slice(1);
        if (!['pdf', 'docx', 'xlsx'].includes(ext)) continue;
        items.push({rawParts: [...rel, d.name.trim()], fileName: d.name.trim(), ext, readBuffer: () => fs.readFile(full)});
      }
    }
  }
  await walk(inputPath, []);
  return items;
}

await ensure();
await query("INSERT IGNORE INTO v2_master_values(type,value,is_active) VALUES('department','Semua Bidang',1)").catch(() => {});

const [adminUser] = await query(
  "SELECT u.id,u.username,u.full_name fullName,u.bidang,r.name role FROM users u JOIN roles r ON r.id=u.role_id WHERE u.is_active=1 AND r.name IN ('Super user','super_admin','admin') ORDER BY u.id LIMIT 1"
);
if (!adminUser) throw new Error('Akun admin/Super user aktif tidak ditemukan');

const entries = await collectEntries(srcPath);
const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'edms-regulasi-nas-'));
const req = {headers: new Headers({'user-agent': 'import-regulasi-nas'})};
const summary = {imported: 0, skipped: 0, failed: []};

try {
  for (const item of entries) {
    const target = resolveTarget(item.rawParts);
    if (!target) continue;
    const title = item.fileName.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim();
    const [exists] = await query("SELECT id FROM v2_documents WHERE status='Aktif' AND category=? AND title=? LIMIT 1", [target.category, title]);
    if (exists) {
      summary.skipped++;
      continue;
    }
    const tmpFile = path.join(tmpDir, `${Date.now()}-${Math.random().toString(36).slice(2)}.${item.ext}`);
    try {
      const data = await item.readBuffer();
      await fs.writeFile(tmpFile, data);
      await publish(
        tmpFile,
        item.fileName,
        {
          title,
          department: 'Semua Bidang',
          kind: 'Manual Mutu',
          policySection: target.policySection,
          category: target.category,
          revision: '00',
          summary: `Impor Regulasi (${target.category})`
        },
        adminUser,
        req,
        {location: {category: 'Peraturan', relativePath: target.relPath, department: 'Semua Bidang'}}
      );
      summary.imported++;
    } catch (err) {
      summary.failed.push({file: item.fileName, category: target.category, error: err.message});
    } finally {
      await fs.unlink(tmpFile).catch(() => {});
    }
  }
} finally {
  await fs.rm(tmpDir, {recursive: true, force: true}).catch(() => {});
}

const counts = await query("SELECT category, COUNT(*) total FROM v2_documents WHERE status='Aktif' AND category LIKE 'Peraturan%' GROUP BY category ORDER BY category");
console.log(JSON.stringify({ok: true, summary, counts}, null, 2));
await pool().end();
