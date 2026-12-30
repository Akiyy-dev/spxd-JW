import {test, type TestContext} from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes,createHash} from 'node:crypto'
import {mkdtempSync, rmSync} from 'node:fs'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {tmpdir} from 'node:os'
import {buildApp} from '../server/app.ts'
import {createStore} from '../server/db.ts'
import {PERMISSION_KEYS} from '../shared/permissions.ts'

const api = '/api/admin/announcements'
const feed = '/api/announcements'
const sample = {title:'值周安排',body:'## 本周\n\n- [ ] 清扫 **教室**',placement:'corner',status:'published',audience:'members'}
async function setup(t: TestContext) {
  const temp=mkdtempSync(join(tmpdir(),'class-notices-'))
  const path=join(temp,'workspace.sqlite')
  const db=createStore(path)
  const app=await buildApp({db})
  t.after(async()=>{await app.close();db.close();rmSync(temp,{force:true,recursive:true})})
  const cookies:Record<string,{class_session:string}>={}
  for(const role of ['super_admin','admin','committee','student']){
    db.run('INSERT INTO users(id,username,name,password_hash,role,must_change_password,permissions,created_at) VALUES(?,?,?,?,?,0,?,?)',role,role,role,'unused',role,JSON.stringify(PERMISSION_KEYS),new Date().toISOString())
    const token=randomBytes(32).toString('base64url')
    db.run('INSERT INTO sessions VALUES(?,?,?)',createHash('sha256').update(token).digest('hex'),role,new Date(Date.now()+3600000).toISOString())
    cookies[role]={class_session:token}
  }
  const call=(method:'GET'|'POST'|'PUT'|'DELETE',url:string,payload?:object,as='super_admin')=>app.inject({method,url,payload,cookies:cookies[as]})
  const read=async(as:string)=>(await call('GET',feed,undefined,as)).json()
  return {db,call,read,path}
}

test('site announcements require the Admin role for every management operation, including after revocation',async t=>{
  const {db,call}=await setup(t)
  for(const actor of ['guest','student','committee','admin']){
    for (const method of ['GET','POST','PUT','DELETE'] as const) {
      const item=method==='DELETE'||method==='PUT'
      const res=await call(method,api+(item?'/missing':''),method==='GET'?undefined:sample,actor)
      assert.equal(res.statusCode,actor==='guest'?401:403)
    }
  }
  db.run("UPDATE users SET must_change_password=1 WHERE role='super_admin'")
  assert.equal((await call('GET',api)).statusCode,403)
  db.run("UPDATE users SET must_change_password=0,role='admin' WHERE id='super_admin'")
  assert.equal((await call('POST',api,sample)).statusCode,403)
  assert.equal(db.all('SELECT * FROM announcements').length,0)
})

test('publication, changing placement, withdrawal, version conflicts and audience isolation',async t=>{
  const {db,call,read,path}=await setup(t)
  const draft=await call('POST',api,{title:sample.title,body:sample.body,placement:'popup'})
  assert.equal(draft.statusCode,201)
  const item=draft.json()
  const url=api+'/'+item.id
  assert.equal(item.audience,'members')
  assert.equal(item.status,'draft')
  assert.equal((await call('GET',api)).json()[0].version,1)
  for(const role of ['student','guest','super_admin'])assert.deepEqual(await read(role),[])
  assert.equal((await call('PUT',url,{...sample,version:1})).statusCode,200)
  assert.deepEqual(await read('guest'),[])
  const [live]=await read('student')
  assert.equal(live.body,sample.body)
  assert.equal(live.placement,'corner')
  assert.deepEqual(Object.keys(live).sort(),['body','id','placement','title','updatedAt','version'])
  db.run("UPDATE users SET must_change_password=1 WHERE id='student'")
  assert.deepEqual(await read('student'),[])
  assert.equal((await call('PUT',url,{...sample,version:1})).statusCode,409)
  assert.equal((await call('DELETE',url,{version:2})).statusCode,409)
  const publicEdit={...sample,placement:'both',audience:'public',version:2}
  assert.equal((await call('PUT',url,publicEdit)).statusCode,200)
  const published=await call('GET',feed,undefined,'guest')
  assert.match(published.headers['cache-control'] as string,/no-store/)
  assert.equal(published.json()[0].placement,'both')
  const second=createStore(path)
  try{assert.equal(second.get('SELECT version FROM announcements WHERE id=?',item.id).version,3)}finally{second.close()}
  assert.equal((await call('PUT',url,{...publicEdit,status:'draft',version:3})).statusCode,200)
  assert.deepEqual(await read('guest'),[])
  assert.deepEqual(await read('admin'),[])
  assert.equal((await call('DELETE',url,{version:3})).statusCode,409)
  assert.equal((await call('DELETE',url,{version:4})).statusCode,200)
  assert.equal((await call('PUT',url,{...sample,version:4})).statusCode,404)
  assert.equal(db.all("SELECT * FROM audit WHERE action LIKE 'announcement.%'").length,5)
})

test('published announcements validate placement, visibility and source length without modifying original text',async t=>{
  const {call,read}=await setup(t)
  for(const invalid of [{placement:'other'},{audience:'all'},{title:' '},{body:'\n '},{body:'a'.repeat(20001)},{status:'other'},{author:'x'}]){
    assert.equal((await call('POST',api,{...sample,...invalid})).statusCode,400)
  }
  const body='    code\n\n# 课表\n- 书本  \n'
  assert.equal((await call('POST',api,{...sample,body,placement:'popup'})).statusCode,201)
  assert.equal((await read('student'))[0].body,body)
  assert.equal((await read('student'))[0].placement,'popup')
})

test('upgrading a populated v5 database and restarting preserves the class and its content', t=>{
  const temp=mkdtempSync(join(tmpdir(),'class-upgrade-'))
  const path=join(temp,'upgrade.sqlite')
  t.after(()=>rmSync(temp,{force:true,recursive:true}))
  const seed=createStore(path)
  const duties={duties:[{weekday:2,area:'讲台',names:['林同学']}],version:7}
  const config={name:'原来的班级',introduction:'原来的简介',version:5}
  try {
    seed.setSetting('weekly_duties',duties)
    seed.setSetting('class',config)
    seed.run("INSERT INTO users(id,username,name,password_hash,role,created_at) VALUES('member','member','林同学','unused','student',?)",new Date().toISOString())
    seed.run("INSERT INTO tasks(id,kind,title,description,author_id,created_at,updated_at) VALUES('old','homework','作业公告','已有内容','member','2026-01-01','2026-01-01')")
  }finally{seed.close()}
  // Recreate exactly the preceding schema on this disposable database.
  const before=new DatabaseSync(path)
  try{before.exec('DROP TABLE announcements; DELETE FROM migrations WHERE version=6')}finally{before.close()}
  for(let run=0;run<2;run++){
    const db=createStore(path)
    try{
      assert.deepEqual(db.setting('weekly_duties',{}),duties)
      assert.deepEqual(db.setting('class',{}),config)
      assert.equal(db.get('SELECT description FROM tasks WHERE id=?','old').description,'已有内容')
      assert.equal(db.all('SELECT * FROM announcements').length,0)
      assert.equal(db.all('SELECT version FROM migrations WHERE version=6').length,1)
      assert.deepEqual(db.all('PRAGMA foreign_key_check'),[])
    }finally{db.close()}
  }
})

test('an audit failure rolls back the announcement, and concurrent changes only accept one version',async t=>{
  const {db,call,read}=await setup(t)
  db.run("CREATE TRIGGER fail_notice_audit BEFORE INSERT ON audit WHEN NEW.action='announcement.create' BEGIN SELECT RAISE(ABORT,'test audit failure'); END")
  assert.equal((await call('POST',api,sample)).statusCode,500)
  assert.deepEqual(await read('student'),[])
  db.run('DROP TRIGGER fail_notice_audit')
  const row=(await call('POST',api,sample)).json()
  const writes=await Promise.all(['A','B'].map(title=>call('PUT',api+'/'+row.id,{...sample,title,version:row.version})))
  assert.deepEqual(writes.map(result=>result.statusCode).sort(),[200,409])
  const [after]=await read('student')
  assert.equal(after.version,2)
  assert.equal(after.title,writes.find(result=>result.statusCode===200)!.json().title)
})
