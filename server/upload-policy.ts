import type {FastifyInstance,FastifyRequest} from 'fastify';
import {createHash} from 'node:crypto';
import {z} from 'zod';
import {DEFAULT_UPLOAD_POLICY,MAX_ATTACHMENTS,MAX_UPLOAD_MIB,UPLOAD_FORMATS,type UploadPolicy,uploadPolicyError} from '../shared/upload-policy.ts';
import type {Store} from './db.ts';
import {conflict,HttpError,now,parse,requireUser,versionSchema} from './common.ts';

const supported=new Set(UPLOAD_FORMATS.map(format=>format.extension));
const policySchema=z.object({
  version:versionSchema,enabled:z.boolean(),
  allowedExtensions:z.array(z.string().refine(value=>supported.has(value),'不支持的文件类型')).max(UPLOAD_FORMATS.length).refine(values=>new Set(values).size===values.length,'文件类型不能重复'),
  maxFileMiB:z.number().int().min(1).max(MAX_UPLOAD_MIB),
  maxVideoMiB:z.number().int().min(1).max(MAX_UPLOAD_MIB),
  maxAttachments:z.number().int().min(1).max(MAX_ATTACHMENTS),
}).strict().refine(policy=>!policy.enabled||policy.allowedExtensions.length>0,{path:['allowedExtensions'],message:'启用上传时至少选择一种文件类型'});
export function getUploadPolicy(db:Store):UploadPolicy {return db.setting<UploadPolicy>('upload_policy',structuredClone(DEFAULT_UPLOAD_POLICY));}
export function enforceUploadPolicy(db:Store,purpose:string,name:string,size:number){
  const error=uploadPolicyError(getUploadPolicy(db),purpose,name,size);
  if(error)throw new HttpError(400,error);
}
function requireAdmin(db:Store,request:FastifyRequest){
  const user=requireUser(request),row=db.get('SELECT role,active,must_change_password FROM users WHERE id=?',user.id);
  if(!row?.active)throw new HttpError(401,'账号已停用');
  const token=request.cookies?.class_session;
  if(token&&!db.get('SELECT user_id FROM sessions WHERE token_hash=? AND user_id=? AND expires_at>?',createHash('sha256').update(token).digest('hex'),user.id,now()))throw new HttpError(401,'登录状态已失效，请重新登录');
  if(row.must_change_password)throw new HttpError(403,'请先修改初始密码');
  if(row.role!=='super_admin')throw new HttpError(403,'需要 Admin 权限');
  return user;
}
export function registerUploadPolicy(app:FastifyInstance,db:Store){
  app.get('/api/admin/upload-settings',async request=>{requireAdmin(db,request);return {policy:getUploadPolicy(db)}});
  app.put('/api/admin/upload-settings',async request=>{
    requireAdmin(db,request);const input=parse(policySchema,request.body);
    return db.transaction(()=>{
      const user=requireAdmin(db,request);
      const previous=getUploadPolicy(db);conflict(previous.version,input.version);
      const policy={...input,version:previous.version+1};
      db.setSetting('upload_policy',policy);db.audit(user.id,'upload-policy.update','upload_policy',{before:previous,after:policy});
      return {policy};
    });
  });
}
