import {useEffect, useState, type FormEvent} from 'react'
import {Check, LoaderCircle, Save, ShieldCheck} from 'lucide-react'
import {ApiError, api, errorMessage, useQuery} from './api'
import {Badge, Feedback, Field, PageTitle, Panel} from './ui'
import {MAX_ATTACHMENTS, MAX_UPLOAD_MIB, UPLOAD_FORMATS, type UploadPolicy} from '../shared/upload-policy'
import './admin-settings.css'
import {AdminTabs} from './admin-tabs'

const groups = [{category:'image', label:'图片'}, {category:'video', label:'视频'}, {category:'document', label:'文档'}, {category:'archive', label:'压缩包'}] as const

export function AdminSettings() {
  const query = useQuery<{policy: UploadPolicy}>('/admin/upload-settings')
  const [saved, setSaved] = useState<UploadPolicy>()
  const [draft, setDraft] = useState<UploadPolicy>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [conflict, setConflict] = useState(false)
  const [latest, setLatest] = useState<UploadPolicy>()
  useEffect(() => {
    if (query.data && !draft) {setSaved(query.data.policy); setDraft(query.data.policy)}
  }, [query.data, draft])
  const dirty = !!draft && JSON.stringify(draft) !== JSON.stringify(saved)
  function change(patch: Partial<UploadPolicy>) {
    setDraft(current => current ? {...current, ...patch} : current)
    setNotice('')
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!draft || busy || conflict) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      if (draft.enabled && draft.allowedExtensions.length === 0) throw new Error('开启上传时，请至少选择一种允许的文件格式。')
      const {policy} = await api<{policy: UploadPolicy}>('/admin/upload-settings', 'PUT', draft)
      setSaved(policy)
      setDraft(policy)
      setNotice('上传设置已保存，对全站新上传立即生效。')
      window.dispatchEvent(new Event('class-upload-policy-changed'))
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        setConflict(true)
        setError('设置已被其他管理员更新。你的输入已保留，请载入最新设置后重新修改。')
        try {setLatest((await api<{policy: UploadPolicy}>('/admin/upload-settings')).policy)} catch {setLatest(undefined)}
      } else setError(errorMessage(error))
    } finally {setBusy(false)}
  }
  async function loadLatest() {
    setBusy(true)
    try {
      const policy = (await api<{policy: UploadPolicy}>('/admin/upload-settings')).policy
      setSaved(policy)
      setDraft(policy)
      setLatest(undefined)
      setConflict(false)
      setError('')
      setNotice('已载入最新设置，请检查后再修改。')
    } catch (error) {setError(errorMessage(error))} finally {setBusy(false)}
  }
  return <div className="stack admin-settings">
    <PageTitle label="网站管理" title="网站后台" detail="管理上传规则和网站公告。仅 Admin 可修改。" actions={<Badge><ShieldCheck size={15} aria-hidden="true"/> Admin</Badge>}/>
    <AdminTabs/>
    <Feedback error={query.error} loading={query.loading} retry={query.reload}/>
    {draft && <form className="stack" onSubmit={event => void save(event)}>
      <Panel title="文件上传" detail="适用于作业、事务、资料、财务凭证、成员头像和班级照片。" actions={<Badge tone={draft.enabled ? 'good' : 'warn'}>{draft.enabled ? '允许上传' : '暂停上传'}</Badge>}>
        <label className="upload-setting-toggle">
          <input type="checkbox" checked={draft.enabled} disabled={busy} onChange={event => change({enabled:event.target.checked})}/>
          <span><strong>允许新文件上传</strong><small>关闭后暂停所有成员的新文件上传，已有附件仍可保留、查看、下载和移除。</small></span>
        </label>
      </Panel>
      <Panel title="允许的文件格式" detail="仅所选格式可以上传；头像和班级照片还需符合各自的图片要求。">
        <div className="upload-format-groups">{groups.map(({category, label}) => <fieldset key={category} className="upload-format-group" disabled={busy}>
          <legend>{label}</legend>
          <div className="upload-format-options">{UPLOAD_FORMATS.filter(format => format.category === category).map(format => <label key={format.extension}>
            <input type="checkbox" checked={draft.allowedExtensions.includes(format.extension)} onChange={event => change({allowedExtensions:event.target.checked ? UPLOAD_FORMATS.map(item => item.extension).filter(value => value === format.extension || draft.allowedExtensions.includes(value)) : draft.allowedExtensions.filter(value => value !== format.extension)})}/>
            <span>{format.extension.slice(1).toUpperCase()}</span>
          </label>)}</div>
        </fieldset>)}</div>
        {draft.allowedExtensions.length === 0 && <p className="muted">尚未选择文件格式；开启上传前至少选择一种。</p>}
      </Panel>
      <Panel title="文件大小与数量" detail="大小单位为 MiB（1 GiB = 1024 MiB）。降低限制不会删除已有附件。">
        <fieldset className="upload-limit-fields form-grid" disabled={busy}>
          <Field label="普通文件大小上限（MiB）" hint={`图片、文档和压缩包；1–${MAX_UPLOAD_MIB} MiB。`}><input type="number" min="1" max={MAX_UPLOAD_MIB} step="1" required value={draft.maxFileMiB || ''} onChange={event => change({maxFileMiB:Number(event.target.value)})}/></Field>
          <Field label="视频文件大小上限（MiB）" hint={`默认 1024 MiB（1 GiB）；1–${MAX_UPLOAD_MIB} MiB。`}><input type="number" min="1" max={MAX_UPLOAD_MIB} step="1" required value={draft.maxVideoMiB || ''} onChange={event => change({maxVideoMiB:Number(event.target.value)})}/></Field>
          <Field label="每条记录附件数量上限" hint={`1–${MAX_ATTACHMENTS} 个；一次提交中的所有文件字段合并计算。`}><input type="number" min="1" max={MAX_ATTACHMENTS} step="1" required value={draft.maxAttachments || ''} onChange={event => change({maxAttachments:Number(event.target.value)})}/></Field>
        </fieldset>
        <p className="muted upload-settings-note">头像最多 1 张，且不超过 5 MiB；班级照片最多 1 张。若普通文件限制更小，则采用更小的限制。超出新数量上限的已有附件可保留或移除，新增或替换时需符合新上限。</p>
      </Panel>
      <div className="upload-settings-footer">
        <Feedback error={error}/>
        {conflict && <div className="upload-conflict"><p>{latest ? `当前服务器版本：${latest.version}。` : ''}载入最新设置会替换当前未保存的输入。</p><button type="button" className="btn" disabled={busy} onClick={() => void loadLatest()}>载入最新设置</button></div>}
        {notice && <p className="feedback" role="status"><Check size={18} aria-hidden="true"/>{notice}</p>}
        <div className="split"><p className="muted" role="status">{dirty ? '有未保存的修改' : `当前版本 ${draft.version}`}</p><div className="actions">
          <button type="button" className="btn" disabled={!dirty || busy || conflict} onClick={() => {setDraft(saved); setError(''); setNotice('')}}>撤销修改</button>
          <button className="btn primary" disabled={!dirty || busy || conflict}>{busy ? <LoaderCircle size={17} className="spinner" aria-hidden="true"/> : <Save size={17} aria-hidden="true"/>}{busy ? '正在保存…' : '保存上传设置'}</button>
        </div></div>
      </div>
    </form>}
  </div>
}
