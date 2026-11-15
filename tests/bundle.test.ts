import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, stat, truncate, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import Fastify from 'fastify';
import JSZip from 'jszip';
import { createStore } from '../server/db.ts';
import { createBundle, registerFiles, type StorageAdapter } from '../server/files.ts';
import type { User } from '../server/common.ts';

const date = '2026-01-01T00:00:00.000Z';
const scope = { kind: 'task', id: 'task', permission: 'homework.exportFiles' } as const;
const student: User = {
  id: 'student-a', username: 'student-a', name: '同学甲', role: 'student',
  inClass: true, active: true, financeManage: false, mustChangePassword: false, version: 1,
};
const secondStudent: User = { ...student, id: 'student-b', username: 'student-b', name: '同学乙' };
const manager: User = { ...student, id: 'manager', username: 'manager', role: 'committee' };
const otherManager: User = { ...manager, id: 'other-manager', username: 'other-manager' };
const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

async function setup(t: TestContext, contents: Buffer[], overrides: Partial<StorageAdapter> = {}) {
  const db = createStore();
  const app = Fastify();
  t.after(async () => { await app.close(); db.close(); });
  for (const user of [student, secondStudent, manager, otherManager]) {
    db.run('INSERT INTO users(id,username,name,password_hash,role,finance_manage,in_class,must_change_password,created_at) VALUES(?,?,?,?,?,?,?,?,?)',
      user.id, user.username, user.name, 'x', user.role, 0, 1, 0, date);
  }
  db.run("INSERT INTO tasks(id,kind,title,status,author_id,created_at,updated_at) VALUES('task','homework','附件导出','published',?,?,?)",
    manager.id, date, date);
  const sources = contents.map((bytes, index) => {
    const owner = index % 2 === 0 ? student : secondStudent;
    const id = 'source-' + index;
    const key = 'private/' + id;
    const name = '实验报告.pdf';
    db.run('INSERT INTO files(id,name,size,mime,object_key,purpose,entity_id,owner_id,status,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)',
      id, name, bytes.length, 'application/pdf', key, 'submission', scope.id, owner.id, 'ready', date);
    return { id, key, bytes, owner, archiveName: `${owner.name}/${index + 1}-${name}` };
  });
  for (const owner of [student, secondStudent]) {
    const ids = sources.filter(source => source.owner.id === owner.id).map(source => source.id);
    db.run('INSERT INTO submissions(id,task_id,user_id,attachments,task_title,version,created_at) VALUES(?,?,?,?,?,?,?)',
      'answer-' + owner.id, scope.id, owner.id, JSON.stringify(ids), '附件导出', 1, date);
  }
  const uploads: { key: string; bytes: Buffer; mime: string }[] = [];
  const reads: string[] = [];
  const downloads: { key: string; name: string }[] = [];
  const storage: StorageAdapter = {
    configured: true,
    uploadUrl: async () => { throw new Error('Unexpected upload URL request'); },
    head: async () => { throw new Error('Unexpected object metadata request'); },
    readHead: async () => { throw new Error('Unexpected header read'); },
    read: async key => {
      reads.push(key);
      const source = sources.find(source => source.key === key);
      assert.ok(source, `Unexpected source: ${key}`);
      return source.bytes;
    },
    downloadUrl: async (key, name) => {
      downloads.push({ key, name });
      return 'https://download.example/export.zip';
    },
    put: async (key, bytes, mime) => { uploads.push({ key, bytes, mime }); },
    remove: async () => {},
    ...overrides,
  };
  let currentUser: User | null = manager;
  app.decorateRequest('user', null);
  app.addHook('onRequest', async request => { request.user = currentUser; });
  app.setErrorHandler((error: any, _request, reply) => reply.code(error.statusCode ?? 500).send({ message: error.message }));
  registerFiles(app, db, storage);
  await app.ready();
  return { app, db, sources, storage, uploads, reads, downloads, setUser: (user: User | null) => { currentUser = user; } };
}

async function setupFileStorage(t: TestContext, contents: Buffer[]) {
  const fixture = await setup(t, contents, {
    read: async () => { throw new Error('File storage must not buffer source reads'); },
    put: async () => { throw new Error('File storage must not buffer archive uploads'); },
  });
  const scratchPaths: string[] = [];
  const removed: string[] = [];
  fixture.storage.downloadTo = async (key, path) => {
    scratchPaths.push(path);
    fixture.reads.push(key);
    const source = fixture.sources.find(source => source.key === key);
    assert.ok(source);
    await writeFile(path, source.bytes, { flag: 'wx' });
  };
  fixture.storage.putFile = async (key, path, mime) => {
    scratchPaths.push(path);
    fixture.uploads.push({ key, bytes: await readFile(path), mime });
  };
  fixture.storage.remove = async key => { removed.push(key); };
  return { ...fixture, scratchPaths, removed };
}

async function assertScratchRemoved(paths: string[]) {
  const directories = [...new Set(paths.map(dirname))];
  assert.equal(directories.length, 1, 'All temporary files should share one request directory');
  await assert.rejects(stat(directories[0]), { code: 'ENOENT' });
}

test('submission bundles export more than 100 MiB with every attachment intact and owner-only downloads', async t => {
  // Six real, distinct files stay below the per-file 20 MiB upload limit.
  // Repeated bytes compress quickly, but the uncompressed bundle totals 108 MiB.
  const contents = Array.from({ length: 6 }, (_, index) => {
    const bytes = Buffer.alloc(18 * 1024 * 1024, 65 + index);
    bytes.write(`%PDF-1.7\nsource-${index}\n`);
    return bytes;
  });
  assert.ok(contents.reduce((size, bytes) => size + bytes.length, 0) > 100 * 1024 * 1024);
  const expectedHashes = contents.map(digest);
  const { app, db, sources, uploads, reads, downloads, scratchPaths, setUser } = await setupFileStorage(t, contents);
  const startedAt = Date.now();
  const ids = sources.map(source => source.id);
  const result = await createBundle(db, manager, [...ids, ids[0]], '11月:作业', scope);
  await assertScratchRemoved(scratchPaths);

  assert.equal(uploads.length, 1);
  const uploaded = uploads[0];
  assert.equal(uploaded.mime, 'application/zip');
  assert.deepEqual(reads, sources.map(source => source.key));
  const archive = await JSZip.loadAsync(uploaded.bytes);
  const entries = Object.values(archive.files).filter(entry => !entry.dir);
  assert.deepEqual(entries.map(entry => entry.name).sort(), sources.map(source => source.archiveName).sort());
  for (const [index, source] of sources.entries()) {
    const entry = archive.file(source.archiveName);
    assert.ok(entry);
    assert.equal(entry.unsafeOriginalName, source.archiveName);
    const extracted = await entry.async('nodebuffer');
    assert.equal(extracted.length, source.bytes.length);
    assert.equal(digest(extracted), expectedHashes[index]);
    assert.ok(extracted.equals(source.bytes));
  }

  const exported = db.get('SELECT * FROM files WHERE id=?', result.fileId);
  assert.equal(exported.name, '11月_作业.zip');
  assert.equal(exported.size, uploaded.bytes.length);
  assert.equal(exported.object_key, uploaded.key);
  assert.equal(exported.mime, 'application/zip');
  assert.equal(exported.status, 'ready');
  assert.equal(exported.purpose, 'export');
  assert.equal(exported.owner_id, manager.id);
  assert.equal(exported.entity_id, scope.id);
  assert.deepEqual(JSON.parse(exported.scope), scope);
  const expiresAt = Date.parse(exported.expires_at);
  assert.ok(expiresAt >= startedAt + 86400000 && expiresAt <= Date.now() + 86400000);

  const fileUrl = '/api/files/' + result.fileId;
  const metadata = await app.inject(fileUrl);
  assert.equal(metadata.statusCode, 200, metadata.body);
  assert.equal(metadata.json().name, exported.name);
  assert.equal(metadata.json().size, uploaded.bytes.length);
  const download = await app.inject({ method: 'POST', url: fileUrl + '/download' });
  assert.equal(download.statusCode, 200, download.body);
  assert.equal(download.json().url, 'https://download.example/export.zip');
  assert.deepEqual(downloads, [{ key: uploaded.key, name: exported.name }]);

  for (const user of [student, otherManager]) {
    setUser(user);
    assert.equal((await app.inject(fileUrl)).statusCode, 403);
    assert.equal((await app.inject({ method: 'POST', url: fileUrl + '/download' })).statusCode, 403);
  }
  setUser(null);
  assert.equal((await app.inject({ method: 'POST', url: fileUrl + '/download' })).statusCode, 401);
  setUser(manager);
  db.run("UPDATE users SET role='student' WHERE id=?", manager.id);
  assert.equal((await app.inject({ method: 'POST', url: fileUrl + '/download' })).statusCode, 403);
  assert.equal(downloads.length, 1, 'Denied requests must not sign the archive URL');
});

for (const failure of ['read', 'size'] as const) {
  test(`submission bundle ${failure} failure never uploads or publishes an incomplete archive`, async t => {
    const contents = [Buffer.from('%PDF-1.7 first'), Buffer.from('%PDF-1.7 second')];
    let reads = 0;
    const { db, sources, uploads } = await setup(t, contents, {
      read: async () => {
        const index = reads++;
        if (index === 0) return contents[0];
        if (failure === 'read') throw new Error('storage unavailable');
        return contents[1].subarray(0, contents[1].length - 1);
      },
    });
    await assert.rejects(
      createBundle(db, manager, sources.map(source => source.id), '附件', scope),
      failure === 'read' ? /storage unavailable/ : { statusCode: 502 },
    );
    assert.equal(reads, 2);
    assert.equal(uploads.length, 0);
    assert.equal(db.get("SELECT COUNT(*) AS count FROM files WHERE purpose='export' AND status='ready'").count, 0);
    assert.equal(db.get("SELECT COUNT(*) AS count FROM files WHERE purpose='submission' AND status='ready'").count, contents.length);
  });
}

for (const failure of ['download', 'size', 'upload'] as const) {
  test(`file-based submission bundle cleans scratch files after ${failure} failure`, async t => {
    const contents = [Buffer.from('%PDF-1.7 first'), Buffer.from('%PDF-1.7 second')];
    const { db, sources, storage, uploads, scratchPaths, removed } = await setupFileStorage(t, contents);
    const downloadTo = storage.downloadTo!;
    const putFile = storage.putFile!;
    storage.downloadTo = async (key, path) => {
      await downloadTo(key, path);
      if (key !== sources[1].key) return;
      if (failure === 'download') throw new Error('storage download interrupted');
      if (failure === 'size') await truncate(path, contents[1].length - 1);
    };
    storage.putFile = async (key, path, mime) => {
      await putFile(key, path, mime);
      if (failure === 'upload') throw new Error('storage upload interrupted');
    };

    await assert.rejects(
      createBundle(db, manager, sources.map(source => source.id), '附件', scope),
      failure === 'size' ? { statusCode: 502 } : /storage (download|upload) interrupted/,
    );
    await assertScratchRemoved(scratchPaths);
    assert.equal(uploads.length, failure === 'upload' ? 1 : 0);
    assert.deepEqual(removed, failure === 'upload' ? [uploads[0].key] : []);
    assert.equal(db.get("SELECT COUNT(*) AS count FROM files WHERE purpose='export'").count, 0);
  });
}

for (const stage of ['download', 'upload'] as const) {
  test(`file-based submission bundle rechecks grants after ${stage} and removes unpublished data`, async t => {
    const { db, sources, storage, uploads, scratchPaths, removed } = await setupFileStorage(t, [Buffer.from('%PDF-1.7 answer')]);
    const revoke = () => { db.run("UPDATE users SET role='student' WHERE id=?", manager.id); };
    if (stage === 'download') {
      const downloadTo = storage.downloadTo!;
      storage.downloadTo = async (key, path) => { await downloadTo(key, path); revoke(); };
    } else {
      const putFile = storage.putFile!;
      storage.putFile = async (key, path, mime) => { await putFile(key, path, mime); revoke(); };
    }

    await assert.rejects(createBundle(db, manager, sources.map(source => source.id), '附件', scope), { statusCode: 403 });
    await assertScratchRemoved(scratchPaths);
    assert.equal(uploads.length, stage === 'upload' ? 1 : 0);
    assert.deepEqual(removed, stage === 'upload' ? [uploads[0].key] : []);
    assert.equal(db.get("SELECT COUNT(*) AS count FROM files WHERE purpose='export'").count, 0);
  });
}
