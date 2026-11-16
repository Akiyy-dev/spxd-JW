import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { AlertCircle, Download, Eye, File, Inbox, LoaderCircle, Paperclip, Upload, X } from 'lucide-react'
import { api, errorMessage, useQuery } from './api'
import { createFilePreview, isPreviewableMime } from './file-preview'
import { PdfPreview } from './pdf-preview'
import type { AttachmentPurpose, FileInfo } from './types'
import {allowedUploadExtensions, uploadSizeLimit} from '../shared/upload-policy'
import {useUploadStatus} from './upload-status'
import {createUploadLock, uploadAttachmentCapacity, uploadSelectionError, type UploadLock} from './upload-selection'
import {handleDialogCancel} from './dialog-events'
import './file-preview.css'

export function PageTitle({label, title, detail, actions}: {label: string; title: string; detail: string; actions?: ReactNode}) {
  return <header className="page-title"><div><p className="eyebrow">{label}</p><h1>{title}</h1><p>{detail}</p></div>{actions && <div className="actions">{actions}</div>}</header>
}

export function Panel({title, detail, actions, children}: {title: ReactNode; detail?: string; actions?: ReactNode; children: ReactNode}) {
  return <section className="panel"><header className="panel-heading"><div><h2>{title}</h2>{detail && <p>{detail}</p>}</div>{actions}</header>{children}</section>
}

export function Empty({children}: {children: ReactNode}) {
  return <div className="empty"><Inbox aria-hidden="true" size={24} /><p>{children}</p></div>
}

export function Feedback({error, loading, retry}: {error?: string; loading?: boolean; retry?: () => void}) {
  if (error) return <div className="feedback error" role="alert"><AlertCircle size={18} />{error}{retry && <button type="button" className="btn quiet" onClick={retry}>重试</button>}</div>
  return loading ? <div className="feedback" role="status"><LoaderCircle className="spinner" size={18} />正在加载…</div> : null
}

export function Badge({children, tone = ''}: {children: ReactNode; tone?: 'good' | 'warn' | 'bad' | ''}) {
  return <span className={'badge ' + tone}>{children}</span>
}

export function Field({label, children, wide, hint}: {label: string; children: ReactNode; wide?: boolean; hint?: string}) {
  return <label className={'field' + (wide ? ' wide' : '')}><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>
}

export function Modal({title, close, children, wide}: {title: string; close: () => void; children: ReactNode; wide?: boolean}) {
  const ref = useRef<HTMLDialogElement>(null)
  const heading = useId()
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  return <dialog ref={ref} className={wide ? 'dialog wide-dialog' : 'dialog'} aria-labelledby={heading} onCancel={event => handleDialogCancel(event, close)}>
    <header className="dialog-heading"><h2 id={heading}>{title}</h2><button type="button" className="btn quiet icon" aria-label="关闭" onClick={close}><X size={20}/></button></header>
    <div className="dialog-body">{children}</div>
  </dialog>
}

export function AsyncForm({children, submit, button = '保存', cancel, danger}: {children: ReactNode; submit: (data: FormData) => Promise<unknown>; button?: string; cancel?: () => void; danger?: boolean}) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function handle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    if (event.currentTarget.querySelector('[data-uploading="true"]')) {
      setError('请等待附件上传和校验完成。')
      return
    }
    setError('')
    setBusy(true)
    try { await submit(new FormData(event.currentTarget)) } catch (error) { setError(errorMessage(error)) } finally { setBusy(false) }
  }
  return <form className="async-form" onSubmit={handle}>
    <fieldset disabled={busy}>{children}</fieldset>
    <Feedback error={error} />
    <div className="actions form-actions">{cancel && <button type="button" className="btn" onClick={cancel}>取消</button>}<button className={'btn ' + (danger ? 'danger' : 'primary')} disabled={busy}>{busy && <LoaderCircle size={16} className="spinner" />}{busy ? '处理中…' : button}</button></div>
  </form>
}

export const val = (data: FormData, name: string) => String(data.get(name) ?? '').trim()
export const checked = (data: FormData, name: string) => data.has(name)

export async function openFile(id: string) {
  const {url} = await api<{url: string}>(`/files/${id}/download`, 'POST')
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.target = '_blank'
  anchor.rel = 'noopener noreferrer'
  anchor.click()
}

function FilePreview({id, name, close}: {id: string; name: string; close: () => void}) {
  const [preview, setPreview] = useState<Awaited<ReturnType<typeof createFilePreview>>>()
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [downloading, setDownloading] = useState(false)
  const [downloadError, setDownloadError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    let current: Awaited<ReturnType<typeof createFilePreview>> | undefined
    setPreview(undefined)
    setError('')
    createFilePreview(id, controller.signal).then(result => {
      if (controller.signal.aborted) { result.dispose(); return }
      current = result
      setPreview(result)
    }).catch(error => { if (!controller.signal.aborted) setError(errorMessage(error)) })
    return () => { controller.abort(); current?.dispose() }
  }, [id, attempt])
  async function download() {
    setDownloading(true)
    setDownloadError('')
    try { await openFile(id) } catch (error) { setDownloadError(errorMessage(error)) } finally { setDownloading(false) }
  }
  return <Modal title={'预览 · ' + name} close={close} wide>
    <div className="stack">
      <Feedback error={error} loading={!preview && !error} retry={() => setAttempt(value => value + 1)}/>
      {preview && (preview.mime === 'application/pdf'
        ? <PdfPreview blob={preview.blob} name={name} onError={setError}/>
        : <img className="file-preview-content" src={preview.url} alt={name} onError={() => setError('图片无法显示，请重试或下载后打开。')}/>)}
      <Feedback error={downloadError}/>
      <div className="actions"><button type="button" className="btn" disabled={downloading} onClick={() => void download()}><Download size={16}/>{downloading ? '处理中…' : '下载附件'}</button></div>
    </div>
  </Modal>
}

function FileLink({id, remove}: {id: string; remove?: () => void}) {
  const info = useQuery<FileInfo>('/files/' + id)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [previewing, setPreviewing] = useState(false)
  const name = info.data?.name || (info.error ? '附件' : '正在读取附件…')
  const canPreview = !!info.data && isPreviewableMime(info.data.mime)
  async function download() {
    setBusy(true)
    setError('')
    try { await openFile(id) } catch (error) { setError(errorMessage(error)) } finally { setBusy(false) }
  }
  return <div><div className="file-row"><File size={17} /><span>{name}</span>
    {canPreview && <button className="btn quiet icon" type="button" title="预览" aria-label={`预览 ${name}`} disabled={busy} onClick={() => setPreviewing(true)}><Eye size={18} /></button>}
    {info.data && !canPreview && <small className="file-download-hint">下载后查看</small>}
    <button className="btn quiet icon" type="button" title="下载" aria-label={`下载 ${name}`} disabled={busy} onClick={() => void download()}><Download size={18} /></button>
    {remove && <button className="btn quiet icon" type="button" title="移除" aria-label={`移除 ${name}`} onClick={remove}><X size={18} /></button>}
  </div><Feedback error={error}/>{previewing && <FilePreview id={id} name={name} close={() => setPreviewing(false)}/>}</div>
}

export function FileList({ids}: {ids?: string[]}) {
  return ids?.length ? <div className="files">{ids.map(id => <FileLink key={id} id={id}/>)}</div> : null
}

export function UploadFiles({ids, setIds, purpose, entityId, context, label = '附件', max, required = false, recordIds, uploadGroup}: {ids: string[]; setIds: (ids: string[]) => void; purpose: AttachmentPurpose; entityId?: string; context?: string; label?: string; max?: number; required?: boolean; recordIds?: string[]; uploadGroup?: {lock: UploadLock; busy: boolean; setBusy: (value: boolean) => void}}) {
  const status = useUploadStatus()
  const [busy, setBusy] = useState(false)
  const localLock = useRef(createUploadLock())
  const groupBusy = !!uploadGroup?.busy
  const [error, setError] = useState('')
  const policy = status.data?.uploadPolicy
  const imageOnly = purpose === 'avatar' || purpose === 'class-photo'
  const {limit, remaining} = policy ? uploadAttachmentCapacity(policy, purpose, ids, recordIds, max) : {limit:0, remaining:0}
  const formats = policy ? allowedUploadExtensions(policy, purpose) : []
  const available = !!status.data?.cosConfigured && !!policy?.enabled && formats.length > 0
  async function upload(files: FileList | null) {
    if (!files?.length) return
    const selected = Array.from(files)
    try {
      const acquired = await (uploadGroup?.lock || localLock.current).run(async () => {
        setError('')
        const next = [...ids]
        const latest = await status.refresh()
        if (!latest.cosConfigured) throw new Error('COS 附件服务尚未配置。')
        const problem = uploadSelectionError(latest.uploadPolicy, purpose, selected, ids, recordIds, max)
        if (problem) throw new Error(problem)
        for (const file of selected) {
          const {fileId, url, headers} = await api<{fileId: string; url: string; headers: Record<string, string>}>('/files/upload', 'POST', {name: file.name, size: file.size, mime: file.type || 'application/octet-stream', purpose, entityId, context})
          const put = await fetch(url, {method: 'PUT', headers, body: file})
          if (!put.ok) throw new Error('附件上传失败，请重试。')
          await api(`/files/${fileId}/confirm`, 'POST')
          next.push(fileId)
          setIds([...next])
        }
      }, value => {setBusy(value); uploadGroup?.setBusy(value)})
      if (!acquired) setError('请等待其他附件上传和校验完成，再选择文件。')
    } catch (error) { setError(errorMessage(error)) }
  }
  return <div className="upload wide" data-uploading={busy}>
    <p className="field-label"><Paperclip size={16}/>{label}{required && '（必填）'}</p>
    {policy && <p className="muted">{imageOnly ? `最多 1 张图片，每张不超过 ${uploadSizeLimit(policy, purpose, 'image.jpg') / 1024 / 1024} MiB。` : `每条记录最多 ${limit} 个附件；普通文件不超过 ${policy.maxFileMiB} MiB，视频不超过 ${policy.maxVideoMiB} MiB。`}{formats.length > 0 && `支持 ${formats.map(value => value.slice(1).toUpperCase()).join('、')}。`}</p>}
    {ids.map(id => <FileLink key={id} id={id} remove={busy ? undefined : () => setIds(ids.filter(value => value !== id))}/>)}
    {recordIds && policy && remaining > 0 && <p className="muted">本次提交的所有文件字段共可再上传 {remaining} 个附件。</p>}
    {(!policy || remaining > 0) && <label className={'upload-zone' + (!available || busy || groupBusy ? ' disabled' : '')}>
      <Upload size={18}/>{busy ? '上传并校验中…' : groupBusy ? '请等待其他附件上传完成…' : status.loading ? '正在检查附件服务…' : available ? '选择文件上传' : !status.data?.cosConfigured ? 'COS 附件服务尚未配置' : !policy?.enabled ? '网站已暂停新文件上传' : '当前未开放可用的图片格式'}
      <input type="file" multiple={limit > 1} disabled={busy || groupBusy || !available} accept={formats.join(',')} onChange={event => {void upload(event.target.files); event.currentTarget.value = ''}} />
    </label>}
    {policy && remaining === 0 && <p className="muted">已达到当前附件数量上限。已有附件仍可保留、下载或移除。</p>}
    {policy && !policy.enabled && <p className="muted">上传已暂停，已有附件仍可保留、下载或移除。</p>}
    <Feedback error={error || status.error} retry={status.error ? status.reload : undefined} />
  </div>
}

export function ExportButton({path, label = '导出 Excel', body}: {path: string; label?: string; body?: unknown}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function download() {
    setBusy(true)
    setError('')
    try {
      const {fileId} = await api<{fileId: string}>(path, 'POST', body)
      await openFile(fileId)
    } catch (error) { setError(errorMessage(error)) } finally { setBusy(false) }
  }
  return <div><button type="button" className="btn" onClick={() => void download()} disabled={busy}><Download size={16}/>{busy ? '生成中…' : label}</button><Feedback error={error} /></div>
}
