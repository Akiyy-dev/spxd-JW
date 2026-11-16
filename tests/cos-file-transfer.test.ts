import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { WriteStream } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CosStorage } from '../server/files.ts';

type Callback = (error: Error | null, result?: unknown) => void;
type ObjectParams = { Bucket: string; Region: string; Key: string };
type DownloadParams = ObjectParams & { Output: WriteStream };
type UploadParams = ObjectParams & {
  FilePath: string;
  ContentType: string;
  SliceSize: number;
  ChunkSize: number;
  Body?: unknown;
  onTaskReady: (id: string) => void;
};

function storageWithClient(client: Record<string, unknown>) {
  const storage = new CosStorage();
  // Only replace the external SDK boundary; the adapter and filesystem are real.
  Object.assign(storage, { client, bucket: 'test-bucket', region: 'test-region' });
  return storage;
}

test('large direct uploads receive a bounded size-sensitive signing window and preserve signed length',async()=>{
  const requests:any[]=[];
  const storage=storageWithClient({getObjectUrl(params:any,callback:Callback){requests.push(params);callback(null,{Url:'https://storage.test/upload'})}});
  for(const size of [20*1024*1024,1024*1024*1024,5120*1024*1024])await storage.uploadUrl('video','video/mp4',size);
  assert.deepEqual(requests.map(request=>request.Expires),[600,4396,14400]);
  assert.deepEqual(requests.map(request=>request.Headers['Content-Length']),['20971520','1073741824','5368709120']);
  assert.ok(requests.every(request=>request.Method==='PUT'&&request.Headers['x-cos-forbid-overwrite']==='true'));
});

test('COS disk downloads wait until the destination is fully closed', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'classroom-cos-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, 'attachment');
  const content = Buffer.from('附件内容');
  let output: WriteStream | undefined;
  const storage = storageWithClient({
    getObject(params: DownloadParams, callback: Callback) {
      assert.equal(params.Bucket, 'test-bucket');
      assert.equal(params.Region, 'test-region');
      assert.equal(params.Key, 'submission/source');
      output = params.Output;
      output.on('error', callback);
      // The real SDK callback waits for finish, which precedes descriptor close.
      output.once('finish', () => callback(null, {}));
      output.end(content);
    },
  });

  await storage.downloadTo('submission/source', path);
  assert.equal(output?.closed, true);
  assert.deepEqual(await readFile(path), content);
});

test('COS failed disk downloads close the partial destination and preserve the original error', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'classroom-cos-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const failure = new Error('download interrupted');
  let output: WriteStream | undefined;
  const storage = storageWithClient({
    getObject(params: DownloadParams, callback: Callback) {
      output = params.Output;
      output.write('partial data', () => callback(failure));
    },
  });

  await assert.rejects(storage.downloadTo('submission/source', join(directory, 'attachment')), error => error === failure);
  assert.equal(output?.closed, true);
  await rm(directory, { recursive: true });
});

test('COS file upload passes a disk path and multipart settings without buffering the archive', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'classroom-cos-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, 'archive.zip');
  await writeFile(path, 'archive contents');
  let request: UploadParams | undefined;
  const storage = storageWithClient({
    uploadFile(params: UploadParams, callback: Callback) {
      request = params;
      callback(null, {});
    },
  });

  await storage.putFile('exports/archive.zip', path, 'application/zip');
  assert.ok(request);
  assert.equal(request.Bucket, 'test-bucket');
  assert.equal(request.Region, 'test-region');
  assert.equal(request.Key, 'exports/archive.zip');
  assert.equal(request.FilePath, path);
  assert.equal(request.ContentType, 'application/zip');
  assert.equal(request.Body, undefined);
  assert.ok(Number.isSafeInteger(request.SliceSize) && request.SliceSize > 0);
  assert.ok(Number.isSafeInteger(request.ChunkSize) && request.ChunkSize > 0);
});

for (const abortFails of [false, true]) {
  test(`COS failed multipart upload cancels sibling parts before aborting${abortFails ? ' and preserves the upload error if abort fails' : ''}`, async () => {
    const failure = Object.assign(new Error('upload interrupted'), { UploadId: 'upload-id' });
    const calls: string[] = [];
    const storage = storageWithClient({
      uploadFile(params: UploadParams, callback: Callback) {
        calls.push('upload');
        params.onTaskReady('task-id');
        callback(failure);
      },
      cancelTask(id: string) { calls.push(`cancel:${id}`); },
      multipartAbort(params: ObjectParams & { UploadId: string }, callback: Callback) {
        calls.push(`abort:${params.UploadId}`);
        assert.equal(params.Bucket, 'test-bucket');
        assert.equal(params.Region, 'test-region');
        assert.equal(params.Key, 'exports/archive.zip');
        callback(abortFails ? new Error('abort unavailable') : null, {});
      },
    });

    await assert.rejects(storage.putFile('exports/archive.zip', 'unused-local-path', 'application/zip'), error => error === failure);
    assert.deepEqual(calls, ['upload', 'cancel:task-id', 'abort:upload-id']);
  });
}

test('COS multipart failure can abort without a task id', async () => {
  const failure = Object.assign(new Error('upload interrupted before task notification'), { UploadId: 'upload-id' });
  let aborted: string | undefined;
  const storage = storageWithClient({
    uploadFile(_params: UploadParams, callback: Callback) { callback(failure); },
    multipartAbort(params: ObjectParams & { UploadId: string }, callback: Callback) {
      aborted = params.UploadId;
      callback(null, {});
    },
  });

  await assert.rejects(storage.putFile('exports/archive.zip', 'unused-local-path', 'application/zip'), error => error === failure);
  assert.equal(aborted, 'upload-id');
});

test('COS failed simple file upload preserves the error without aborting an unrelated multipart upload', async () => {
  const failure = new Error('file unavailable');
  const storage = storageWithClient({
    uploadFile(_params: UploadParams, callback: Callback) { callback(failure); },
  });

  await assert.rejects(storage.putFile('exports/archive.zip', 'unused-local-path', 'application/zip'), error => error === failure);
});
