import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { announcementLimits, audiences, placements, type AdminAnnouncement, type Announcement } from '../shared/announcements.ts'
import { conflict, HttpError, now, parse, requireAdmin, uid, versionSchema } from './common.ts'
import type { Store } from './db.ts'

const input = z.object({
  title: z.string().trim().min(1, '请填写公告标题').max(announcementLimits.title),
  body: z.string().max(announcementLimits.body).refine(text => !!text.trim(), '请填写公告正文'),
  placement: z.enum(placements),
  audience: z.enum(audiences).default('members'),
  status: z.enum(['draft', 'published']).default('draft')
}).strict()
const update = input.extend({version:versionSchema, status:z.enum(['draft','published']), audience:z.enum(audiences)})
const remove = z.object({version:versionSchema}).strict()
const adminSelect = `SELECT a.id,a.title,a.body,a.placement,a.audience,a.status,a.version,
  a.created_at AS createdAt,a.updated_at AS updatedAt,u.name AS authorName
  FROM announcements a JOIN users u ON a.author_id=u.id`

export function registerAnnouncements(app: FastifyInstance, db: Store) {
  const find = (id: string) => {
    const row = db.get<AdminAnnouncement>(adminSelect+' WHERE a.id=?', id)
    if (!row) throw new HttpError(404, '找不到这条公告')
    return row
  }
  // A single URL serves two audiences. Never cache or send admin metadata to readers.
  app.get('/api/announcements', async (request, reply) => {
    reply.header('Cache-Control','private, no-store').header('Vary','Cookie')
    const member = !!request.user && !request.user.mustChangePassword
    return db.all<Announcement>(`SELECT id,title,body,placement,updated_at AS updatedAt,version
      FROM announcements WHERE status='published' AND (audience='public' OR ?=1)
      ORDER BY updated_at DESC, rowid DESC`, Number(member))
  })
  app.get('/api/admin/announcements', async (request, reply) => {
    requireAdmin(db,request)
    reply.header('Cache-Control','private, no-store')
    return db.all<AdminAnnouncement>(adminSelect+' ORDER BY a.updated_at DESC,a.rowid DESC')
  })
  app.post('/api/admin/announcements', async (request, reply) => {
    requireAdmin(db,request)
    const value = parse(input,request.body)
    const created = db.transaction(() => {
      const actor = requireAdmin(db,request)
      const id = uid(), time = now()
      db.run(`INSERT INTO announcements(id,title,body,placement,audience,status,author_id,created_at,updated_at)
        VALUES (?,?,?,?,?,?,?,?,?)`, id,value.title,value.body,value.placement,value.audience,value.status,actor.id,time,time)
      const {status,placement,audience} = value
      db.audit(actor.id,'announcement.create',id,{status,placement,audience,version:1})
      return find(id)
    })
    return reply.code(201).send(created)
  })
  app.put<{Params:{id:string}}>('/api/admin/announcements/:id',async request => {
    requireAdmin(db,request)
    const value = parse(update,request.body)
    return db.transaction(() => {
      const actor = requireAdmin(db,request)
      const row = find(request.params.id)
      conflict(row.version,value.version)
      const {title,body,placement,audience,status} = value
      db.run(`UPDATE announcements SET title=?,body=?,placement=?,audience=?,status=?,updated_at=?,
        version=version+1 WHERE id=?`,title,body,placement,audience,status,now(),row.id)
      db.audit(actor.id,'announcement.update',row.id,{previousStatus:row.status,status,placement,audience,version:row.version+1})
      return find(row.id)
    })
  })
  app.delete<{Params:{id:string}}>('/api/admin/announcements/:id',async request => {
    requireAdmin(db,request)
    const {version} = parse(remove,request.body)
    return db.transaction(() => {
      const actor = requireAdmin(db,request)
      const row = find(request.params.id)
      conflict(row.version,version)
      if (row.status !== 'draft') throw new HttpError(409,'请先撤回公告，再删除草稿')
      db.run('DELETE FROM announcements WHERE id=?',row.id)
      db.audit(actor.id,'announcement.delete',row.id,{version})
      return {ok:true}
    })
  })
}
