import {useState, type FormEvent} from 'react'
import {Check, Eye, LayoutPanelTop, Megaphone, PanelsTopLeft, Pencil, Plus, Save, Send, Trash2, Undo2} from 'lucide-react'
import {announcementLimits, placements, type AnnouncementInput, type AdminAnnouncement} from '../shared/announcements'
import {api, errorMessage, timestamp, useQuery} from './api'
import {Badge, Empty, Feedback, Field, Modal, PageTitle, Panel} from './ui'
import {Markdown, MarkdownEditor} from './markdown'
import {AdminTabs} from './admin-tabs'

const base = '/admin/announcements'
const positionNames = {corner:'左上角',popup:'弹窗',both:'左上角和弹窗'}
const icons = {corner:Megaphone,popup:LayoutPanelTop,both:PanelsTopLeft}
type Draft = Omit<AnnouncementInput,'status'>
const initial:Draft = {title:'',body:'',placement:'corner',audience:'members'}

export function AdminAnnouncements() {
  const query = useQuery<AdminAnnouncement[]>(base)
  const [item,setItem] = useState<AdminAnnouncement>()
  const [editorId,setEditorId] = useState(0)
  const [draft,setDraft] = useState<Draft>(initial)
  const [confirm,setConfirm] = useState<AdminAnnouncement>()
  const [preview,setPreview] = useState(false)
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  const [success,setSuccess] = useState('')
  function edit(row?:AdminAnnouncement) {
    setError('')
    setSuccess('')
    setEditorId(id=>id+1)
    setItem(row)
    setDraft(row?{title:row.title,body:row.body,placement:row.placement,audience:row.audience}:initial)
  }
  function pick(row?:AdminAnnouncement) {
    if(isDirty()&&!window.confirm('放弃当前未保存的公告修改？'))return
    edit(row)
    document.getElementById('notice-title')?.focus()
  }
  function isDirty() {
    const original = item || initial
    return draft.title!==original.title || draft.body!==original.body || draft.audience!==original.audience || draft.placement!==original.placement
  }
  function finish(message:string){
    setConfirm(undefined)
    setError('')
    setSuccess(message)
    query.reload()
    window.dispatchEvent(new Event('class-announcements-changed'))
  }
  async function save(event: FormEvent<HTMLFormElement>){
    event.preventDefault()
    if(busy)return
    const intent = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value')
    const status = intent==='publish'?'published':'draft'
    if(!draft.title.trim()||!draft.body.trim()){setError('请填写标题和正文。');return}
    if(item?.status==='published'&&status==='draft')return
    setError('')
    setSuccess('')
    setBusy(true)
    try{
      const data={...draft,status}
      if(item) await api(base+'/'+item.id,'PUT',{...data,version:item.version})
      else await api(base,'POST',data)
      edit()
      finish(status==='published'?'公告已发布。':'公告已保存到草稿。')
    }catch(err){setError(errorMessage(err));query.reload()}finally{setBusy(false)}
  }
  async function remove(row:AdminAnnouncement){
    if(busy)return
    setError('')
    setSuccess('')
    setBusy(true)
    try{
      const {id,title,body,placement,audience,version}=row
      const withdraw=row.status==='published'
      if(withdraw) await api(base+'/'+id,'PUT',{version,title,body,placement,audience,status:'draft'})
      else await api(base+'/'+id,'DELETE',{version})
      if(item?.id===id)edit()
      finish(withdraw?'公告已撤回并保留为草稿。':'草稿已删除。')
    }catch(err){setError(errorMessage(err));query.reload()}finally{setBusy(false)}
  }
  const published=item?.status==='published'
  return <div className="stack">
    <PageTitle label="网站后台" title="公告发布" detail="发布班级通知，选择展示位置和可见范围。"/>
    <AdminTabs/>
    <form onSubmit={save} className="notice-form">
      <Panel title={item?'编辑公告':'新建公告'} actions={item&&<button type="button" className="btn" disabled={busy} onClick={()=>pick()}><Plus size={17}/>新建公告</button>}>
        <fieldset className="stack fields" disabled={busy}>
          <Field label="公告标题"><input id="notice-title" name="title" placeholder="填写公告标题" maxLength={announcementLimits.title} required value={draft.title} onChange={e=>{setSuccess('');setDraft({...draft,title:e.target.value})}}/></Field>
          <div className="notice-settings">
            <fieldset className="notice-positions">
              <legend>显示位置</legend>
              <div>{placements.map(position=>{
                const Icon=icons[position]
                return <label key={position}>
                  <input type="radio" name="placement" value={position} checked={draft.placement===position} onChange={()=>setDraft({...draft,placement:position})}/>
                  <Icon size={18} aria-hidden="true"/>{positionNames[position]}
                </label>
              })}</div>
            </fieldset>
            <Field label="可见范围">
              <select name="audience" value={draft.audience} onChange={e=>setDraft({...draft,audience:e.target.value as Draft['audience']})}>
                <option value="members">仅登录成员</option><option value="public">所有人（含访客）</option>
              </select>
            </Field>
          </div>
          {draft.audience==='public'&&<p className="notice-caution">访客无需登录即可阅读，请确认正文没有个人信息。</p>}
          <MarkdownEditor key={editorId} wide={false} name="body" label="公告正文" required rows={8} maxLength={announcementLimits.body} value={draft.body} onChange={body=>{setSuccess('');setDraft(current=>({...current,body}))}}/>
          <div className="split"><p className="muted">{draft.placement==='corner'?'点击页面左上角的标题可看全文。':'每次发布或更新后，同一浏览器中的每位读者只会自动弹出一次。'}</p>
            <div className="actions">
              <button type="button" className="btn" onClick={()=>setPreview(true)}><Eye size={17}/>展示预览</button>
              {item&&<button type="button" className="btn" onClick={()=>pick()}>取消编辑</button>}
              {!published&&<button type="submit" value="draft" className="btn"><Save size={17}/>保存草稿</button>}
              <button type="submit" value="publish" className="btn primary"><Send size={17}/>{busy?'正在保存…':published?'发布更新':'发布公告'}</button>
            </div>
          </div>
        </fieldset>
        {!confirm&&<Feedback error={error}/>}
        {success&&<p className="feedback" role="status"><Check size={18}/>{success}</p>}
      </Panel>
    </form>
    <Panel title="公告管理" detail="撤回后读者将无法看到公告，正文会保留在草稿中。">
      <Feedback error={query.error} loading={query.loading} retry={query.reload}/>
      {query.data?.length===0&&<Empty>还没有发布或保存过公告。</Empty>}
      <div className="rows">{query.data?.map(row=><article key={row.id} className="notice-row">
        <div><div className="badge-group"><Badge tone={row.status==='published'?'good':''}>{row.status==='published'?'已发布':'草稿'}</Badge><Badge>{positionNames[row.placement]}</Badge><Badge>{row.audience==='public'?'含访客':'登录成员'}</Badge></div>
          <h3>{row.title}</h3><small>{row.authorName} · {timestamp(row.updatedAt)} · 第 {row.version} 版</small>
        </div>
        <div className="actions">
          <button type="button" className="btn" disabled={busy} onClick={()=>pick(row)}><Pencil size={16}/>{row.status==='published'?'编辑':'编辑并发布'}</button>
          <button type="button" className="btn" disabled={busy} onClick={()=>{setConfirm(row);setError('')}}>{row.status==='published'?<><Undo2 size={16}/>撤回</>:<><Trash2 size={16}/>删除草稿</>}</button>
        </div>
      </article>)}</div>
    </Panel>
    {preview&&<Modal title={draft.placement==='corner'?'左上角公告预览':draft.placement==='popup'?'弹窗预览':'左上角和弹窗预览'} close={()=>setPreview(false)}>
      {draft.placement!=='popup'&&<div className="notice-corner"><Megaphone size={18}/><strong>公告</strong><span>{draft.title||'公告标题'}</span></div>}
      <article className="notice-message"><h3>{draft.title||'公告标题'}</h3><Markdown text={draft.body||'暂无正文。'}/></article>
    </Modal>}
    {confirm&&<Modal title={confirm.status==='published'?'撤回公告':'删除草稿'} close={()=>{if(!busy){setError('');setConfirm(undefined)}}}>
      <div className="stack"><p>{confirm.status==='published'
        ? <>撤回《{confirm.title}》后，仅 Admin 能在草稿中查看。</>
        : <>确定删除《{confirm.title}》吗？删除后无法恢复。</>}</p>
        {item?.id===confirm.id&&isDirty()&&<p>当前未保存的编辑也会丢失。</p>}
        <Feedback error={error}/><div className="actions"><button className="btn" disabled={busy} onClick={()=>{setError('');setConfirm(undefined)}}>取消</button>
        <button className="btn danger" disabled={busy} onClick={()=>void remove(confirm)}>{confirm.status==='published'?'确认撤回':'确认删除'}</button></div>
      </div>
    </Modal>}
  </div>
}
