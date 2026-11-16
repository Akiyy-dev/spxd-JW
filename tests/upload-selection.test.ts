import assert from 'node:assert/strict';
import test from 'node:test';
import {DEFAULT_UPLOAD_POLICY} from '../shared/upload-policy.ts';
import {createUploadLock, uploadAttachmentCapacity, uploadSelectionError} from '../src/upload-selection.ts';

test('submission fields share the record attachment cap and duplicate references count once', () => {
  const policy = {...DEFAULT_UPLOAD_POLICY, maxAttachments:3};
  const own = ['a'], record = ['a','b','b'];
  assert.deepEqual(uploadAttachmentCapacity(policy, 'submission', own, record), {limit:3, used:2, remaining:1});
  assert.equal(uploadSelectionError(policy, 'submission', [{name:'one.pdf',size:10}], own, record), null);
  assert.match(uploadSelectionError(policy, 'submission', [{name:'one.pdf',size:10},{name:'two.pdf',size:10}], own, record)!, /还可上传 1 个/);
});

test('a lowered cap blocks new uploads without a negative remaining count, and pictures keep their one-image cap', () => {
  const policy = {...DEFAULT_UPLOAD_POLICY, maxAttachments:1};
  assert.deepEqual(uploadAttachmentCapacity(policy, 'resource', ['a','b']), {limit:1, used:2, remaining:0});
  assert.match(uploadSelectionError(policy, 'resource', [{name:'one.pdf',size:10}], ['a','b'])!, /还可上传 0 个/);
  assert.equal(uploadAttachmentCapacity(DEFAULT_UPLOAD_POLICY, 'avatar', [], [], 5).limit, 1);
  assert.equal(uploadAttachmentCapacity(DEFAULT_UPLOAD_POLICY, 'class-photo', []).limit, 1);
});

test('batch validation rejects disabled formats before any file starts transferring', () => {
  const policy = {...DEFAULT_UPLOAD_POLICY, allowedExtensions:['.pdf']};
  const error = uploadSelectionError(policy, 'resource', [{name:'valid.pdf',size:10},{name:'invalid.mp4',size:10}], []);
  assert.match(error!, /invalid.mp4/);
});

test('a shared upload lock acquires before async status refresh and releases after success or failure', async () => {
  const lock = createUploadLock();
  const busy: boolean[] = [];
  let complete!: () => void;
  const status = new Promise<void>(resolve => {complete=resolve});
  let transfers = 0;
  const first = lock.run(async () => {await status; transfers++}, value => busy.push(value));
  assert.deepEqual(busy, [true]);
  assert.equal(await lock.run(async () => {transfers++}, value => busy.push(value)), false);
  assert.equal(transfers, 0, 'a sibling must not transfer while policy refresh is pending');
  complete();
  assert.equal(await first, true);
  assert.equal(transfers, 1);
  assert.deepEqual(busy, [true,false]);
  await assert.rejects(lock.run(async () => {throw new Error('upload failed')}, value => busy.push(value)), /upload failed/);
  assert.equal(await lock.run(async () => {transfers++}, value => busy.push(value)), true);
  assert.equal(transfers, 2);
  assert.deepEqual(busy, [true,false,true,false,true,false]);
});
