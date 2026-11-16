export type UploadFormatCategory='image'|'video'|'document'|'archive';
export const UPLOAD_FORMATS:{extension:string;mime:string;category:UploadFormatCategory}[]=[
  {extension:'.pdf',mime:'application/pdf',category:'document'},
  {extension:'.png',mime:'image/png',category:'image'},
  {extension:'.jpg',mime:'image/jpeg',category:'image'},
  {extension:'.jpeg',mime:'image/jpeg',category:'image'},
  {extension:'.webp',mime:'image/webp',category:'image'},
  {extension:'.gif',mime:'image/gif',category:'image'},
  {extension:'.txt',mime:'text/plain',category:'document'},
  {extension:'.csv',mime:'text/csv',category:'document'},
  {extension:'.zip',mime:'application/zip',category:'archive'},
  {extension:'.doc',mime:'application/msword',category:'document'},
  {extension:'.docx',mime:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',category:'document'},
  {extension:'.xls',mime:'application/vnd.ms-excel',category:'document'},
  {extension:'.xlsx',mime:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',category:'document'},
  {extension:'.ppt',mime:'application/vnd.ms-powerpoint',category:'document'},
  {extension:'.pptx',mime:'application/vnd.openxmlformats-officedocument.presentationml.presentation',category:'document'},
  {extension:'.mp4',mime:'video/mp4',category:'video'},
  {extension:'.mov',mime:'video/quicktime',category:'video'},
  {extension:'.webm',mime:'video/webm',category:'video'},
  {extension:'.mkv',mime:'video/x-matroska',category:'video'},
  {extension:'.avi',mime:'video/x-msvideo',category:'video'},
];
// COS direct PUT ceiling; uploads above this require a separate multipart flow.
export const MAX_UPLOAD_MIB=5120;
export const MAX_ATTACHMENTS=100;
export interface UploadPolicy {
  version:number;enabled:boolean;allowedExtensions:string[];
  maxFileMiB:number;maxVideoMiB:number;maxAttachments:number;
}
export const DEFAULT_UPLOAD_POLICY:UploadPolicy={version:1,enabled:true,allowedExtensions:UPLOAD_FORMATS.map(format=>format.extension),maxFileMiB:20,maxVideoMiB:1024,maxAttachments:5};
function extension(filename:string){const index=filename.lastIndexOf('.');return index>0?filename.slice(index).toLowerCase():'';}
export function allowedUploadExtensions(policy:UploadPolicy,purpose:string):string[]{
  const imageOnly=purpose==='avatar'||purpose==='class-photo';
  return UPLOAD_FORMATS.filter(format=>policy.allowedExtensions.includes(format.extension)&&(!imageOnly||format.category==='image')).map(format=>format.extension);
}
export function uploadSizeLimit(policy:UploadPolicy,purpose:string,filename:string):number {
  const video=UPLOAD_FORMATS.some(format=>format.extension===extension(filename)&&format.category==='video');
  const limit=video?policy.maxVideoMiB:policy.maxFileMiB;
  return Math.min(limit,purpose==='avatar'?5:MAX_UPLOAD_MIB)*1024*1024;
}
export function uploadPolicyError(policy:UploadPolicy,purpose:string,name:string,size:number):string|null {
  if(!policy.enabled)return '管理员已暂停文件上传';
  if(!allowedUploadExtensions(policy,purpose).includes(extension(name)))return purpose==='avatar'||purpose==='class-photo'?'请选择当前允许的图片类型':'当前不允许上传此文件类型';
  if(!Number.isSafeInteger(size)||size<=0)return '请选择非空文件';
  const max=uploadSizeLimit(policy,purpose,name);
  if(size>max)return `此文件大小不能超过 ${max/(1024*1024)} MiB`;
  return null;
}
