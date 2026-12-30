import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import {PERMISSION_KEYS} from '../shared/permissions.ts';
import {z} from 'zod';
import {dateSchema} from './common.ts';
import {DUTY_LIMITS, type Duty, type Weekday} from '../shared/duties.ts';

function legacyWeeklyDuties(value:string):Duty[] {
  // Keep every legacy row and its display content. Repair IDs for independent
  // editing while retaining the original settings value as an exact backup.
  const legacySchema=z.array(z.object({id:z.string(),date:dateSchema,area:z.string().min(1).max(100),names:z.array(z.string().min(1).max(100)).max(100)})).max(1000);
  try {
    const rows=legacySchema.parse(JSON.parse(value));
    const usableId=(id:string)=>id.length>0&&id.length<=DUTY_LIMITS.id;
    // Reserve all valid IDs before generating replacements, including IDs in
    // later rows, so a generated UUID cannot replace an existing valid ID.
    const reserved=new Set(rows.map(row=>row.id.trim()).filter(usableId)), used=new Set<string>();
    return rows.map(({date,...duty})=>{
      let id=duty.id.trim();
      if(!usableId(id)||used.has(id)){
        do {id=randomUUID();} while(reserved.has(id)||used.has(id));
      }
      used.add(id);
      return {...duty,id,weekday:(new Date(date+'T00:00:00.000Z').getUTCDay()||7) as Weekday};
    });
  } catch {
    throw new Error('旧值日安排迁移失败：数据格式或日期无效，原始 duties 设置已保留，请修复后重启');
  }
}

export class Store {
  sqlite: DatabaseSync;
  private depth = 0;
  constructor(path = ':memory:') {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.sqlite = new DatabaseSync(path);
    this.sqlite.exec(`PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS migrations(version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,username TEXT NOT NULL UNIQUE,name TEXT NOT NULL,password_hash TEXT NOT NULL,role TEXT NOT NULL CHECK(role IN ('admin','committee','student')),finance_manage INTEGER NOT NULL DEFAULT 0,must_change_password INTEGER NOT NULL DEFAULT 1,active INTEGER NOT NULL DEFAULT 1,version INTEGER NOT NULL DEFAULT 1,profile TEXT NOT NULL DEFAULT '{}',created_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS sessions(token_hash TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),expires_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS tasks(id TEXT PRIMARY KEY,kind TEXT NOT NULL CHECK(kind IN ('homework','affairs')),title TEXT NOT NULL,course TEXT NOT NULL DEFAULT '',description TEXT NOT NULL DEFAULT '',deadline TEXT,allow_late INTEGER NOT NULL DEFAULT 0,requires_submission INTEGER NOT NULL DEFAULT 1,attachment_required INTEGER NOT NULL DEFAULT 0,status TEXT NOT NULL DEFAULT 'draft',fields TEXT NOT NULL DEFAULT '[]',attachments TEXT NOT NULL DEFAULT '[]',author_id TEXT NOT NULL REFERENCES users(id),version INTEGER NOT NULL DEFAULT 1,snapshot_created INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS participants(task_id TEXT NOT NULL REFERENCES tasks(id),user_id TEXT NOT NULL REFERENCES users(id),status TEXT NOT NULL DEFAULT 'required',PRIMARY KEY(task_id,user_id));
      CREATE TABLE IF NOT EXISTS submissions(id TEXT PRIMARY KEY,task_id TEXT NOT NULL REFERENCES tasks(id),user_id TEXT NOT NULL REFERENCES users(id),text TEXT NOT NULL DEFAULT '',answers TEXT NOT NULL DEFAULT '{}',attachments TEXT NOT NULL DEFAULT '[]',schema_snapshot TEXT NOT NULL DEFAULT '[]',task_title TEXT NOT NULL,late INTEGER NOT NULL DEFAULT 0,version INTEGER NOT NULL,created_at TEXT NOT NULL,UNIQUE(task_id,user_id,version));
      CREATE TABLE IF NOT EXISTS resources(id TEXT PRIMARY KEY,title TEXT NOT NULL,description TEXT NOT NULL DEFAULT '',category TEXT NOT NULL DEFAULT '学习资料',url TEXT NOT NULL DEFAULT '',attachments TEXT NOT NULL DEFAULT '[]',pinned INTEGER NOT NULL DEFAULT 0,status TEXT NOT NULL DEFAULT 'published',version INTEGER NOT NULL DEFAULT 1,author_id TEXT NOT NULL REFERENCES users(id),created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS resource_versions(id TEXT PRIMARY KEY,resource_id TEXT NOT NULL REFERENCES resources(id),data TEXT NOT NULL,version INTEGER NOT NULL,created_at TEXT NOT NULL,UNIQUE(resource_id,version));
      CREATE TABLE IF NOT EXISTS timetable_templates(id TEXT PRIMARY KEY,effective_date TEXT NOT NULL UNIQUE,data TEXT NOT NULL,version INTEGER NOT NULL DEFAULT 1,updated_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS timetable_exceptions(id TEXT PRIMARY KEY,date TEXT NOT NULL,course_id TEXT NOT NULL,action TEXT NOT NULL,course TEXT,created_at TEXT NOT NULL,UNIQUE(date,course_id));
      CREATE TABLE IF NOT EXISTS fees(id TEXT PRIMARY KEY,title TEXT NOT NULL,amount INTEGER NOT NULL CHECK(amount>0),deadline TEXT,user_ids TEXT NOT NULL,version INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS payments(id TEXT PRIMARY KEY,fee_id TEXT NOT NULL REFERENCES fees(id),user_id TEXT NOT NULL REFERENCES users(id),amount INTEGER NOT NULL CHECK(amount>0),date TEXT NOT NULL,description TEXT NOT NULL DEFAULT '',receipt_ids TEXT NOT NULL DEFAULT '[]',version INTEGER NOT NULL DEFAULT 1,voided INTEGER NOT NULL DEFAULT 0,idempotency_key TEXT NOT NULL UNIQUE,author_id TEXT NOT NULL REFERENCES users(id),created_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS finance_entries(id TEXT PRIMARY KEY,type TEXT NOT NULL CHECK(type IN ('opening','income','expense')),amount INTEGER NOT NULL CHECK(amount>=0),category TEXT NOT NULL DEFAULT '',description TEXT NOT NULL DEFAULT '',date TEXT NOT NULL,receipt_ids TEXT NOT NULL DEFAULT '[]',public_receipt INTEGER NOT NULL DEFAULT 0,payment_id TEXT UNIQUE REFERENCES payments(id),voided INTEGER NOT NULL DEFAULT 0,version INTEGER NOT NULL DEFAULT 1,idempotency_key TEXT UNIQUE,author_id TEXT NOT NULL REFERENCES users(id),created_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS finance_versions(id TEXT PRIMARY KEY,entity_type TEXT NOT NULL,entity_id TEXT NOT NULL,data TEXT NOT NULL,version INTEGER NOT NULL,reason TEXT NOT NULL,actor_id TEXT NOT NULL REFERENCES users(id),created_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS files(id TEXT PRIMARY KEY,name TEXT NOT NULL,size INTEGER NOT NULL,mime TEXT NOT NULL,object_key TEXT NOT NULL UNIQUE,purpose TEXT NOT NULL,entity_id TEXT,owner_id TEXT NOT NULL REFERENCES users(id),status TEXT NOT NULL DEFAULT 'pending',scope TEXT,created_at TEXT NOT NULL,expires_at TEXT);
      CREATE TABLE IF NOT EXISTS audit(id TEXT PRIMARY KEY,actor_id TEXT REFERENCES users(id),action TEXT NOT NULL,entity_id TEXT NOT NULL,details TEXT NOT NULL,created_at TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS submissions_task ON submissions(task_id,user_id,version);
      CREATE INDEX IF NOT EXISTS files_entity ON files(entity_id,purpose);
      INSERT OR IGNORE INTO migrations VALUES(1,datetime('now'));
    `);
    this.transaction(() => {
      if (this.get('SELECT version FROM migrations WHERE version=2')) return;
      // Retain legacy dates for identification, but new templates are selected explicitly.
      this.sqlite.exec(`
        CREATE TABLE timetable_templates_v2(id TEXT PRIMARY KEY,effective_date TEXT UNIQUE,data TEXT NOT NULL,version INTEGER NOT NULL DEFAULT 1,updated_at TEXT NOT NULL);
        INSERT INTO timetable_templates_v2 SELECT * FROM timetable_templates;
        DROP TABLE timetable_templates;
        ALTER TABLE timetable_templates_v2 RENAME TO timetable_templates;
        CREATE TABLE timetable_exceptions_v2(id TEXT PRIMARY KEY,date TEXT NOT NULL,course_id TEXT NOT NULL,action TEXT NOT NULL,course TEXT,created_at TEXT NOT NULL,template_id TEXT REFERENCES timetable_templates(id),UNIQUE(template_id,date,course_id));
        INSERT INTO timetable_exceptions_v2
          SELECT e.*, (SELECT t.id FROM timetable_templates t WHERE t.effective_date<=e.date ORDER BY t.effective_date DESC LIMIT 1)
          FROM timetable_exceptions e;
        DROP TABLE timetable_exceptions;
        ALTER TABLE timetable_exceptions_v2 RENAME TO timetable_exceptions;
        INSERT INTO migrations VALUES(2,datetime('now'));
      `);
    });
    this.transaction(() => {
      if (this.get('SELECT version FROM migrations WHERE version=3')) return;
      this.sqlite.exec(`
        ALTER TABLE users ADD COLUMN in_class INTEGER NOT NULL DEFAULT 0 CHECK(in_class IN (0,1));
        INSERT INTO migrations VALUES(3,datetime('now'));
      `);
    });
    // SQLite requires foreign_keys to be disabled outside the transaction while
    // rebuilding a referenced table. Keep the old name until the final rename so
    // every child table continues to reference users, then verify before commit.
    if (!this.get('SELECT version FROM migrations WHERE version=4')) {
      this.sqlite.exec('PRAGMA foreign_keys=OFF');
      try {
        this.transaction(() => {
          if (this.get('SELECT version FROM migrations WHERE version=4')) return;
          this.sqlite.exec(`CREATE TABLE users_v4(id TEXT PRIMARY KEY,username TEXT NOT NULL UNIQUE,name TEXT NOT NULL,password_hash TEXT NOT NULL,role TEXT NOT NULL CHECK(role IN ('super_admin','admin','committee','student')),finance_manage INTEGER NOT NULL DEFAULT 0,must_change_password INTEGER NOT NULL DEFAULT 1,active INTEGER NOT NULL DEFAULT 1,version INTEGER NOT NULL DEFAULT 1,profile TEXT NOT NULL DEFAULT '{}',created_at TEXT NOT NULL,in_class INTEGER NOT NULL DEFAULT 0 CHECK(in_class IN (0,1)),permissions TEXT NOT NULL DEFAULT '[]');
            INSERT INTO users_v4(id,username,name,password_hash,role,finance_manage,must_change_password,active,version,profile,created_at,in_class)
              SELECT id,username,name,password_hash,role,finance_manage,must_change_password,active,version,profile,created_at,in_class FROM users;`);
          this.run("UPDATE users_v4 SET permissions=? WHERE role='admin'",JSON.stringify(PERMISSION_KEYS));
          this.sqlite.exec(`DROP TABLE users; ALTER TABLE users_v4 RENAME TO users;`);
          if (this.all('PRAGMA foreign_key_check').length) throw new Error('用户权限迁移外键校验失败');
          this.run("INSERT INTO migrations VALUES(4,datetime('now'))");
        });
      } finally { this.sqlite.exec('PRAGMA foreign_keys=ON'); }
    }
    try {
      this.transaction(() => {
        if (this.get('SELECT version FROM migrations WHERE version=5')) return;
        if (!this.get('SELECT key FROM settings WHERE key=?','weekly_duties')) {
          const legacy=this.get<{value:string}>('SELECT value FROM settings WHERE key=?','duties');
          this.setSetting('weekly_duties',{duties:legacy?legacyWeeklyDuties(legacy.value):[],version:1});
        }
        this.run("INSERT INTO migrations VALUES(5,datetime('now'))");
      });
      this.transaction(() => {
        if (this.get('SELECT version FROM migrations WHERE version=6')) return;
        this.sqlite.exec(`
          CREATE TABLE announcements(
            id TEXT PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL,
            placement TEXT NOT NULL CHECK(placement IN ('corner','popup','both')),
            audience TEXT NOT NULL DEFAULT 'members' CHECK(audience IN ('members','public')),
            status TEXT NOT NULL CHECK(status IN ('draft','published')),
            author_id TEXT NOT NULL REFERENCES users(id), version INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL, updated_at TEXT NOT NULL
          );
          CREATE INDEX announcement_feed ON announcements(status,updated_at DESC);
          INSERT INTO migrations VALUES(6,datetime('now'));
        `);
      });
    } catch (error) {
      this.sqlite.close();
      throw error;
    }
  }
  get<T = any>(sql: string, ...params: any[]): T | undefined { return this.sqlite.prepare(sql).get(...params) as T | undefined; }
  all<T = any>(sql: string, ...params: any[]): T[] { return this.sqlite.prepare(sql).all(...params) as T[]; }
  run(sql: string, ...params: any[]) { return this.sqlite.prepare(sql).run(...params); }
  transaction<T>(fn: () => T): T {
    if (this.depth) return fn();
    this.sqlite.exec('BEGIN IMMEDIATE'); this.depth++;
    try { const result = fn(); this.sqlite.exec('COMMIT'); return result; }
    catch (error) { this.sqlite.exec('ROLLBACK'); throw error; }
    finally { this.depth--; }
  }
  setting<T>(key: string, fallback: T): T { const row = this.get<{value:string}>('SELECT value FROM settings WHERE key=?', key); return row ? JSON.parse(row.value) as T : fallback; }
  setSetting(key: string, value: unknown) { this.run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', key, JSON.stringify(value)); }
  audit(actorId: string | null, action: string, entityId: string, details: unknown) { this.run('INSERT INTO audit VALUES(?,?,?,?,?,?)', randomUUID(), actorId, action, entityId, JSON.stringify(details), new Date().toISOString()); }
  close() { this.sqlite.close(); }
}
export const createStore = (path = ':memory:') => new Store(path);
