import assert from 'node:assert/strict';
import {test,type TestContext} from 'node:test';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {buildApp} from '../server/app.ts';
import {createStore} from '../server/db.ts';
import type {StorageAdapter} from '../server/files.ts';
import {PERMISSION_KEYS} from '../shared/permissions.ts';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

const MiB=1024*1024;
const defaults={version:1,enabled:true,allowedExtensions:['.pdf','.png','.jpg','.jpeg','.webp','.gif','.txt','.csv','.zip','.doc','.docx','.xls','.xlsx','.ppt','.pptx','.mp4','.mov','.webm','.mkv','.avi'],maxFileMiB:20,maxVideoMiB:1024,maxAttachments:5};
async function fixture(t:TestContext,path?:string){
  const db=createStore(path),cookies:Record<string,Record<string,string>>={};
  for(const role of ['super_admin','admin','committee','student']){
    db.run('INSERT INTO users(id,username,name,password_hash,role,in_class,must_change_password,permissions,created_at) VALUES(?,?,?,?,?,1,0,?,?)',role,role,role,'x',role,JSON.stringify(PERMISSION_KEYS),new Date().toISOString());
    const token=randomBytes(32).toString('base64url');cookies[role]={class_session:token};
    db.run('INSERT INTO sessions VALUES(?,?,?)',createHash('sha256').update(token).digest('hex'),role,new Date(Date.now()+3600000).toISOString());
  }
  const storage:StorageAdapter={configured:true,uploadUrl:async()=>({url:'https://storage.test/upload',headers:{}}),head:async()=>({size:20,mime:'application/pdf'}),readHead:async()=>Buffer.from('%PDF-1.7'),downloadUrl:async()=> 'https://storage.test/download',put:async()=>{},remove:async()=>{}};
  const app=await buildApp({db,storage});let closed=false;
  const close=async()=>{if(!closed){closed=true;await app.close();db.close()}};t.after(close);
  const request=(method:'GET'|'POST'|'PUT',url:string,payload?:any,role='super_admin')=>app.inject({method,url,payload,cookies:cookies[role]});
  const settings=(changes:Record<string,unknown>={})=>request('PUT','/api/admin/upload-settings',{...defaults,...changes});
  const upload=(changes:Record<string,unknown>={})=>request('POST','/api/files/upload',{name:'test.pdf',size:20,purpose:'resource',...changes});
  function staged(purpose:string,count:number,entityId:string|null=null,owner='super_admin',context?:string){
    return Array.from({length:count},()=>{const id=randomUUID();db.run('INSERT INTO files(id,name,size,mime,object_key,purpose,entity_id,owner_id,status,scope,created_at,expires_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',id,'test.pdf',20,'application/pdf',id,purpose,entityId,owner,'ready',context?JSON.stringify({context}):null,new Date().toISOString(),new Date(Date.now()+3600000).toISOString());return id});
  }
  return {db,app,storage,cookies,request,settings,upload,staged,close};
}

test('disabled settings may clear formats, but re-enabling requires a supported selection',async t=>{
  const f=await fixture(t);
  assert.equal((await f.settings({enabled:false,allowedExtensions:[]})).statusCode,200);
  assert.equal((await f.settings({version:2,enabled:true,allowedExtensions:[]})).statusCode,400);
  assert.equal((await f.upload()).statusCode,400);
});

for(const change of ['role','active','password','session'])test(`settings recheck ${change} after the request authentication snapshot`,async t=>{
  const f=await fixture(t);
  f.app.addHook('preHandler',async request=>{
    if(request.url!=='/api/admin/upload-settings')return;
    if(change==='role')f.db.run("UPDATE users SET role='admin' WHERE id='super_admin'");
    if(change==='active')f.db.run("UPDATE users SET active=0 WHERE id='super_admin'");
    if(change==='password')f.db.run("UPDATE users SET must_change_password=1 WHERE id='super_admin'");
    if(change==='session')f.db.run("DELETE FROM sessions WHERE user_id='super_admin'");
  });
  const response=await f.settings();assert.equal(response.statusCode,change==='active'||change==='session'?401:403,response.body);
  assert.equal(f.db.get('SELECT value FROM settings WHERE key=?','upload_policy'),undefined);
});

test('concurrent setting saves have one winner and audit failures roll back the entire change',async t=>{
  const f=await fixture(t),results=await Promise.all([6,7].map(maxAttachments=>f.settings({maxAttachments})));
  assert.deepEqual(results.map(result=>result.statusCode).sort(),[200,409]);
  const winner=results.find(result=>result.statusCode===200)!.json().policy;
  f.db.sqlite.exec("CREATE TRIGGER reject_upload_policy_audit BEFORE INSERT ON audit WHEN NEW.action='upload-policy.update' BEGIN SELECT RAISE(ABORT,'audit unavailable'); END;");
  assert.equal((await f.settings({version:2,maxAttachments:9})).statusCode,500);
  assert.deepEqual((await f.request('GET','/api/admin/upload-settings')).json().policy,winner);
});

test('saved upload policy survives closing and reopening the database',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'classroom-upload-policy-')),path=join(directory,'test.sqlite');
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const f=await fixture(t,path),saved=await f.settings({maxVideoMiB:2048,maxAttachments:12});assert.equal(saved.statusCode,200);
  await f.close();
  const db=createStore(path),app=await buildApp({db,storage:f.storage});
  try{assert.deepEqual((await app.inject({url:'/api/status',cookies:f.cookies.student})).json().uploadPolicy,saved.json().policy)}finally{await app.close();db.close()}
});

test('upload settings are authenticated, only Admin may change them, and status exposes defaults',async t=>{
  const f=await fixture(t);
  assert.equal((await f.app.inject('/api/admin/upload-settings')).statusCode,401);
  for(const role of ['admin','committee','student']){
    assert.equal((await f.request('GET','/api/admin/upload-settings',undefined,role)).statusCode,403);
    assert.equal((await f.request('PUT','/api/admin/upload-settings',defaults,role)).statusCode,403);
    assert.deepEqual((await f.request('GET','/api/status',undefined,role)).json().uploadPolicy,defaults);
  }
  assert.deepEqual((await f.request('GET','/api/admin/upload-settings')).json(),{policy:defaults});
  const updated=await f.settings({maxFileMiB:50,maxVideoMiB:2048,maxAttachments:8});
  assert.equal(updated.statusCode,200,updated.body);assert.equal(updated.json().policy.version,2);
  assert.equal(f.db.setting<any>('upload_policy',{}).maxAttachments,8);
  assert.equal(f.db.get('SELECT COUNT(*) n FROM audit WHERE action=?','upload-policy.update').n,1);
  assert.equal((await f.settings({enabled:false})).statusCode,409);
  assert.deepEqual((await f.request('GET','/api/status')).json().uploadPolicy,updated.json().policy);
});

test('invalid settings never mutate policy or audit and enforce storage safety bounds',async t=>{
  const f=await fixture(t);
  for(const changes of [{allowedExtensions:['.exe']},{allowedExtensions:['.pdf','.pdf']},{allowedExtensions:[]},{maxFileMiB:0},{maxVideoMiB:5121},{maxFileMiB:1.5},{maxAttachments:101},{maxAttachments:0},{enabled:'true'},{version:0}]){
    const result=await f.settings(changes);assert.equal(result.statusCode,400,result.body);
  }
  assert.equal(f.db.get('SELECT COUNT(*) n FROM audit').n,0);
  assert.equal(f.db.get('SELECT value FROM settings WHERE key=?','upload_policy'),undefined);
  assert.equal((await f.settings({maxFileMiB:5120,maxVideoMiB:5120,maxAttachments:100})).statusCode,200);
});

test('presign applies global enablement, extension choice, separate video limits and image-only purposes',async t=>{
  const f=await fixture(t);
  assert.equal((await f.upload({name:'lesson.MP4',size:1024*MiB})).statusCode,200);
  assert.equal((await f.upload({name:'lesson.mp4',size:1024*MiB+1})).statusCode,400);
  assert.equal((await f.upload({size:20*MiB+1})).statusCode,400);
  assert.equal((await f.upload({name:'lesson.mp4',purpose:'avatar',entityId:'super_admin'})).statusCode,400);
  assert.equal((await f.upload({name:'lesson.mp4',purpose:'class-photo'})).statusCode,400);
  assert.equal((await f.upload({name:'face.png',purpose:'avatar',entityId:'super_admin',size:5*MiB+1})).statusCode,400);
  assert.equal((await f.settings({allowedExtensions:['.png'],maxFileMiB:2})).statusCode,200);
  assert.equal((await f.upload()).statusCode,400);
  assert.equal((await f.upload({name:'photo.png',size:2*MiB+1})).statusCode,400);
  assert.equal((await f.settings({version:2,enabled:false})).statusCode,200);
  assert.equal((await f.upload()).statusCode,400);
});

test('policy changes while presign or confirm awaits storage cannot create or confirm stale uploads',async t=>{
  const f=await fixture(t);
  f.storage.uploadUrl=async()=>{f.db.setSetting('upload_policy',{...defaults,enabled:false,version:2});return {url:'https://storage.test',headers:{}}};
  assert.equal((await f.upload()).statusCode,400);assert.equal(f.db.get('SELECT COUNT(*) n FROM files').n,0);
  f.db.setSetting('upload_policy',defaults);f.storage.uploadUrl=async()=>({url:'https://storage.test',headers:{}});
  const id=(await f.upload()).json().fileId;
  f.storage.readHead=async()=>{f.db.setSetting('upload_policy',{...defaults,allowedExtensions:['.png'],version:2});return Buffer.from('%PDF-1.7')};
  assert.equal((await f.request('POST',`/api/files/${id}/confirm`)).statusCode,400);
  assert.equal(f.db.get('SELECT status FROM files WHERE id=?',id).status,'pending');
  f.db.setSetting('upload_policy',{...defaults,enabled:false});
  f.storage.head=async()=>{throw new Error('disabled upload must not contact COS')};
  assert.equal((await f.request('POST',`/api/files/${id}/confirm`)).statusCode,400);
});

test('new bindings revalidate ready staged files while historical attachments remain editable and downloadable',async t=>{
  const f=await fixture(t),ids=f.staged('resource',2),unused=f.staged('resource',1);
  const created=await f.request('POST','/api/resources',{title:'Existing',attachments:ids});assert.equal(created.statusCode,200,created.body);
  await f.settings({enabled:false,allowedExtensions:['.png'],maxAttachments:1});
  const denied=await f.request('POST','/api/resources',{title:'New',attachments:unused});assert.equal(denied.statusCode,400,denied.body);
  assert.equal((await f.request('PUT',`/api/resources/${created.json().id}`,{version:1,changes:{title:'Updated'}})).statusCode,200);
  assert.equal((await f.request('POST',`/api/files/${ids[0]}/download`)).statusCode,200);
  assert.equal((await f.request('PUT',`/api/resources/${created.json().id}`,{version:2,changes:{attachments:[ids[0]]}})).statusCode,200);
});

test('raised count caps apply to resources, tasks, receipts and combined submission file fields',async t=>{
  const f=await fixture(t);assert.equal((await f.settings({maxAttachments:6})).statusCode,200);
  assert.equal((await f.request('POST','/api/resources',{title:'Six',attachments:f.staged('resource',6)})).statusCode,200);
  assert.equal((await f.request('POST','/api/resources',{title:'Seven',attachments:f.staged('resource',7)})).statusCode,400);
  assert.equal((await f.request('POST','/api/homework',{title:'Six',attachments:f.staged('task-attachment',6,null,'super_admin','homework')})).statusCode,201);
  assert.equal((await f.request('POST','/api/finance/entries',{type:'expense',amount:100,category:'other',description:'',date:'2026-01-01',receiptIds:f.staged('receipt',6,null,'super_admin','finance.entries.create'),publicReceipt:false,idempotencyKey:randomUUID()})).statusCode,200);
  const task=await f.request('POST','/api/affairs',{title:'Files',status:'published',fields:[{id:'files',label:'Files',type:'file',required:false,options:[]}]});assert.equal(task.statusCode,201,task.body);
  const id=task.json().id,attachments=f.staged('submission',7,id,'student');
  const submit=(ids:string[])=>f.request('POST',`/api/affairs/${id}/submissions`,{attachments:ids.slice(0,3),answers:{files:ids.slice(3)}},'student');
  assert.equal((await submit(attachments)).statusCode,400);
  const accepted=await submit(attachments.slice(0,6));assert.equal(accepted.statusCode,201,accepted.body);
  await f.settings({version:2,maxAttachments:2});
  assert.equal((await submit(attachments.slice(0,6))).statusCode,201);
  assert.equal((await submit([...attachments.slice(0,5),attachments[6]])).statusCode,400);
});

test('count reductions allow only retention or removal above cap, never replacement or growth',async t=>{
  const f=await fixture(t),ids=f.staged('resource',3),extra=f.staged('resource',1)[0];
  const created=(await f.request('POST','/api/resources',{title:'Many',attachments:ids})).json();
  await f.settings({maxAttachments:1});
  for(const attachments of [[...ids,extra],[ids[0],ids[1],extra]])assert.equal((await f.request('PUT',`/api/resources/${created.id}`,{version:1,changes:{attachments}})).statusCode,400);
  assert.equal((await f.request('PUT',`/api/resources/${created.id}`,{version:1,changes:{attachments:ids.slice(0,2)}})).statusCode,200);
});

test('video confirmation requires matching container signatures and videos remain download-only',async t=>{
  const f=await fixture(t);
  const signatures:[string,string,Buffer][]=[
    ['mp4','video/mp4',Buffer.from('000000186674797069736f6d0000000069736f6d6d703432','hex')],
    ['mov','video/quicktime',Buffer.from('0000001466747970717420200000000071742020','hex')],
    ['webm','video/webm',Buffer.from('1a45dfa3874282847765626d','hex')],
    ['mkv','video/x-matroska',Buffer.from('1a45dfa38b4282886d6174726f736b61','hex')],
    ['avi','video/x-msvideo',Buffer.from('5249464610000000415649204c495354040000006864726c','hex')],
  ];
  for(const [ext,mime,bytes] of signatures){
    const r=await f.upload({name:'video.'+ext,size:bytes.length});assert.equal(r.statusCode,200,r.body);
    const id=r.json().fileId;f.storage.head=async()=>({size:bytes.length,mime});f.storage.readHead=async()=>Buffer.from('this is plain text');
    assert.equal((await f.request('POST',`/api/files/${id}/confirm`)).statusCode,400,ext);
    f.storage.readHead=async()=>bytes;
    const confirmed=await f.request('POST',`/api/files/${id}/confirm`);assert.equal(confirmed.statusCode,200,confirmed.body);
    assert.equal((await f.request('POST',`/api/files/${id}/download`,{preview:true})).json().previewAvailable,false);
  }
});

test('video confirmation rejects cross-container, malformed-length and non-ASCII signature lookalikes',async t=>{
  const f=await fixture(t);
  const cases:[string,string,string][]=[
    ['mp4','video/mp4','0000001466747970617669660000000061766966'],
    ['mov','video/quicktime','000000146674797069736f6d0000000069736f6d'],
    ['mp4','video/mp4','000000286674797069736f6d0000000069736f6d'],
    ['webm','video/webm','1a45dfa38b4282886d6174726f736b61'],
    ['mkv','video/x-matroska','1a45dfa38b4282886d6174'],
    ['avi','video/x-msvideo','524946460400000057454250'],
    ['mp4','video/mp4','00000014e674797069736f6d0000000069736f6d'],
    ['avi','video/x-msvideo','d24946460400000041564920'],
  ];
  for(const [ext,mime,hex] of cases){
    const bytes=Buffer.from(hex,'hex'),uploaded=await f.upload({name:'test.'+ext,size:bytes.length});assert.equal(uploaded.statusCode,200,uploaded.body);
    f.storage.head=async()=>({size:bytes.length,mime});f.storage.readHead=async()=>bytes;
    const response=await f.request('POST',`/api/files/${uploaded.json().fileId}/confirm`);assert.equal(response.statusCode,400,hex);
  }
});

test('legacy QuickTime MOV accepts bounded movie or media atoms without ftyp and rejects malformed atom headers',async t=>{
  const f=await fixture(t);
  const cases:[string,number][]=[
    ['000000106d6f6f76000000086d766864',200], // moov containing mvhd
    ['0000000c6d64617401020304',200], // mdat followed by media bytes
    ['00000008776964650000000c6d64617401020304',200],
    ['000000016d646174000000000000001401020304',200], // extended atom size
    ['000000006d64617401020304',200], // atom extends to EOF
    ['000000046d64617401020304',400],
    ['000001006d64617401020304',400],
    ['0000000877696465',400], // padding alone is not a movie
    ['000000106d6f6f76000000206d766864',400],
    ['000000106d6f6f76706c61696e74657874',400],
  ];
  for(const [hex,status] of cases){
    const bytes=Buffer.from(hex,'hex'),r=await f.upload({name:'legacy.mov',size:bytes.length});assert.equal(r.statusCode,200,r.body);
    f.storage.head=async()=>({size:bytes.length,mime:'video/quicktime'});f.storage.readHead=async()=>bytes;
    assert.equal((await f.request('POST',`/api/files/${r.json().fileId}/confirm`)).statusCode,status,hex);
  }
});
