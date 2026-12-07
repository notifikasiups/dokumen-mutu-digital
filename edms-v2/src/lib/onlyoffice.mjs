import fs from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {Readable} from 'node:stream';
import {SignJWT, jwtVerify} from 'jose';
import {id, safePath, fail, ensure, mime} from './core.mjs';
import {query} from './db.mjs';
import {publish} from './documents.mjs';
import {requireEditor} from './security.mjs';

function onlyOfficeUrl() {
  return String(process.env.ONLYOFFICE_URL || '').trim().replace(/\/+$/, '');
}

function onlyOfficeSecret() {
  const s = String(process.env.ONLYOFFICE_JWT_SECRET || process.env.JWT_SECRET || '').trim();
  if (!s) fail('ONLYOFFICE_JWT_SECRET belum dikonfigurasi', 503);
  return new TextEncoder().encode(s);
}

function callbackBase(req) {
  const explicit = String(process.env.ONLYOFFICE_CALLBACK_BASE || '').trim().replace(/\/+$/, '');
  if (explicit) return explicit;
  const u = new URL(req.url);
  return `${u.protocol}//${u.host}`;
}

export async function getOnlyOfficeConfig(fileId, user, req) {
  const serverUrl = onlyOfficeUrl();
  if (!serverUrl) {
    return {
      enabled: false,
      error: 'OnlyOffice Document Server belum diaktifkan (ONLYOFFICE_URL belum diatur).'
    };
  }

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
    fail('Hanya file pada versi aktif dokumen yang dapat diedit', 409);
  }
  if (!['docx', 'xlsx'].includes(f.extension)) {
    fail('Editor OnlyOffice mendukung file Word (.docx) dan Excel (.xlsx).', 400);
  }
  requireEditor(user, {ownerId: f.owner_id, department: f.department});

  const secret = onlyOfficeSecret();
  const base = callbackBase(req);

  const fileToken = await new SignJWT({purpose: 'oo_file', fileId: f.id})
    .setProtectedHeader({alg: 'HS256'})
    .setIssuedAt()
    .setExpirationTime('2h')
    .sign(secret);

  const cbToken = await new SignJWT({
    purpose: 'oo_cb',
    fileId: f.id,
    documentId: f.document_id,
    userId: user.id,
    expectedVersion: Number(f.active_version),
    expectedLockVersion: Number(f.lock_version),
    revision: String(f.revision || '0'),
    title: f.title,
    fileName: f.name
  })
    .setProtectedHeader({alg: 'HS256'})
    .setIssuedAt()
    .setExpirationTime('8h')
    .sign(secret);

  const docKey = `${f.id}-${f.lock_version}-${f.sha256.slice(0, 12)}`.slice(0, 120);
  const config = {
    documentType: f.extension === 'xlsx' ? 'cell' : 'word',
    document: {
      fileType: f.extension,
      key: docKey,
      title: f.name,
      url: `${base}/api/v2/onlyoffice/file?token=${encodeURIComponent(fileToken)}`,
      permissions: {
        edit: true,
        download: true,
        print: true,
        review: false,
        comment: false
      }
    },
    editorConfig: {
      mode: 'edit',
      lang: 'id',
      callbackUrl: `${base}/api/v2/onlyoffice/callback?token=${encodeURIComponent(cbToken)}`,
      user: {
        id: String(user.id),
        name: user.fullName || user.username || 'Editor EDMS'
      },
      customization: {
        autosave: false,
        forcesave: true,
        compactHeader: true,
        toolbarNoTabs: false,
        help: false,
        feedback: false
      }
    }
  };

  const token = await new SignJWT(config)
    .setProtectedHeader({alg: 'HS256'})
    .setIssuedAt()
    .setExpirationTime('2h')
    .sign(secret);

  return {enabled: true, documentServerUrl: serverUrl, config, token};
}

export async function handleOnlyOfficePublic(req, segments, {json, response}) {
  if (segments[0] !== 'onlyoffice') return null;
  const action = segments[1];
  const url = new URL(req.url);
  const tokenParam = url.searchParams.get('token') || '';
  if (!tokenParam) fail('Token OnlyOffice tidak ditemukan', 401);

  let payload;
  try {
    const verified = await jwtVerify(tokenParam, onlyOfficeSecret());
    payload = verified.payload;
  } catch {
    fail('Token OnlyOffice tidak valid atau kedaluwarsa', 401);
  }

  if (action === 'file' && req.method === 'GET') {
    if (payload.purpose !== 'oo_file' || !payload.fileId) fail('Token file tidak valid', 401);
    const [f] = await query('SELECT * FROM v2_files WHERE id = ?', [payload.fileId]);
    if (!f) fail('File tidak ditemukan', 404);
    const disk = safePath(f.disk_path);
    const stat = await fs.stat(disk);
    return new Response(Readable.toWeb(createReadStream(disk)), {
      headers: {
        'Content-Type': mime(f.extension),
        'Content-Length': String(stat.size),
        'Content-Disposition': `inline; filename="${f.name.replace(/["\\]/g, '_')}"`,
        'Cache-Control': 'private, no-store'
      }
    });
  }

  if (action === 'callback' && req.method === 'POST') {
    if (payload.purpose !== 'oo_cb' || !payload.documentId) fail('Token callback tidak valid', 401);
    const body = await json(req);
    const status = Number(body.status || 0);
    // status 2 = ready for saving (closed), status 6 = force save (Ctrl+S / Save button)
    if ((status === 2 || status === 6) && body.url) {
      const [u] = await query(
        'SELECT u.id,u.username,u.full_name fullName,u.bidang,r.name role FROM users u JOIN roles r ON r.id=u.role_id WHERE u.id=? AND u.is_active=1',
        [payload.userId]
      );
      if (!u) return response({error: 1});
      const [docRow] = await query('SELECT active_version, lock_version FROM v2_documents WHERE id=?', [payload.documentId]);
      if (!docRow) return response({error: 1});

      let downloadUrl = String(body.url);
      const pubUrl = onlyOfficeUrl();
      const internalUrl = String(process.env.ONLYOFFICE_INTERNAL_URL || '').trim().replace(/\/+$/, '');
      if (pubUrl && internalUrl && downloadUrl.startsWith(pubUrl)) {
        downloadUrl = internalUrl + downloadUrl.slice(pubUrl.length);
      }
      const downloadRes = await fetch(downloadUrl, {signal: AbortSignal.timeout(30000)});
      if (!downloadRes.ok) {
        console.error('OnlyOffice download failed:', downloadRes.status, downloadUrl);
        return response({error: 1});
      }
      const bytes = Buffer.from(await downloadRes.arrayBuffer());

      await ensure();
      const ext = String(payload.fileName || '').toLowerCase().endsWith('.xlsx') ? 'xlsx' : 'docx';
      const tempPath = safePath(`work/oo-${id()}.${ext}`);
      await fs.writeFile(tempPath, bytes);
      try {
        await publish(
          tempPath,
          String(payload.fileName || `dokumen.${ext}`),
          {
            documentId: String(payload.documentId),
            expectedVersion: Number(docRow.active_version),
            expectedLockVersion: Number(docRow.lock_version),
            revision: String(payload.revision || '0'),
            summary: 'Pembaruan isi dokumen melalui Editor Office Web',
            title: String(payload.title || ''),
            mode: 'update'
          },
          u,
          req
        );
      } finally {
        await fs.unlink(tempPath).catch(() => {});
      }
    }
    return response({error: 0});
  }

  fail('Endpoint OnlyOffice tidak didukung', 404);
}
