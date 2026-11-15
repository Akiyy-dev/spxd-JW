import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import JSZip from 'jszip';
import { writeBundleArchive } from '../server/archive.ts';

test('bundle archives preserve Chinese entry names and file bytes with ZIP64 records', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'classroom-archive-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const first = join(directory, 'first');
  const second = join(directory, 'second');
  const output = join(directory, 'bundle.zip');
  await writeFile(first, '第一份附件\n');
  await writeFile(second, Buffer.from([0, 1, 127, 128, 255]));

  await writeBundleArchive([
    { path: first, name: '张三/1-作业.txt' },
    { path: second, name: '李四/2-附件.bin' },
  ], output);

  const bytes = await readFile(output);
  // Small archives deliberately exercise the same ZIP64 format as large bundles.
  assert.ok(bytes.includes(Buffer.from([0x50, 0x4b, 0x06, 0x06])));
  const archive = await JSZip.loadAsync(bytes, { checkCRC32: true });
  assert.deepEqual(Object.keys(archive.files), ['张三/1-作业.txt', '李四/2-附件.bin']);
  assert.equal(await archive.file('张三/1-作业.txt')!.async('string'), '第一份附件\n');
  assert.deepEqual(await archive.file('李四/2-附件.bin')!.async('nodebuffer'), Buffer.from([0, 1, 127, 128, 255]));
});

test('bundle archive rejects an unreadable input and settles before temporary files are removed', { timeout: 5000 }, async t => {
  const directory = await mkdtemp(join(tmpdir(), 'classroom-archive-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const source = join(directory, 'source');
  await writeFile(source, 'first entry');

  await assert.rejects(writeBundleArchive([
    { path: source, name: 'first.txt' },
    { path: join(directory, 'missing'), name: 'missing.txt' },
    { path: source, name: 'never-read.txt' },
  ], join(directory, 'bundle.zip')), { code: 'ENOENT' });

  await rm(directory, { recursive: true });
});

test('bundle archive rejects output failures without leaving source streams running', { timeout: 5000 }, async t => {
  const directory = await mkdtemp(join(tmpdir(), 'classroom-archive-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const source = join(directory, 'source');
  await writeFile(source, Buffer.alloc(1024 * 1024, 42));

  await assert.rejects(writeBundleArchive([
    { path: source, name: 'source.bin' },
    { path: source, name: 'queued.bin' },
  ], join(directory, 'missing-directory', 'bundle.zip')), { code: 'ENOENT' });

  await rm(directory, { recursive: true });
});

test('bundle archive opens at most one source file at a time', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'classroom-archive-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const source = join(directory, 'source');
  await writeFile(source, Buffer.alloc(1024 * 1024, 42));
  const createReadStream = fs.createReadStream;
  let active = 0;
  let peak = 0;
  let opened = 0;
  t.mock.method(fs, 'createReadStream', (...args: Parameters<typeof createReadStream>) => {
    const stream = createReadStream(...args);
    stream.once('open', () => { opened++; active++; peak = Math.max(peak, active); });
    stream.once('close', () => { active--; });
    return stream;
  });
  syncBuiltinESMExports();
  t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports(); });

  await writeBundleArchive(Array.from({ length: 12 }, (_, index) => ({
    path: source, name: `学生/${index + 1}.bin`,
  })), join(directory, 'bundle.zip'));

  assert.equal(opened, 12);
  assert.equal(peak, 1);
  assert.equal(active, 0);
});
