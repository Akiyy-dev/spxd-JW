import {lazy, memo, Suspense, useId, useRef, useState, type KeyboardEvent} from 'react'
import {Bold, Code, FileCode2, FileUp, Heading2, Image, Italic, Link, List, ListChecks, ListOrdered, Quote, Strikethrough, Table2} from 'lucide-react'
import './markdown.css'

// Pages without rich content (such as the dashboard) need no Markdown parser.
const MarkdownContent = lazy(() => import('./markdown-content').catch(() => ({
  default: ({text}:{text:string}) => <div className="prose">{text}</div>
})))

export const Markdown = memo(function Markdown({text,compact=false}:{text:string;compact?:boolean}) {
  return <div className={'md-body'+(compact?' md-compact':'')}>
    <Suspense fallback={<span className="md-loading" aria-label="正在加载正文" aria-busy="true"/>}>
      <MarkdownContent text={text}/>
    </Suspense>
  </div>
})

// Preserve indentation in code blocks and Markdown hard line breaks.
export const markdownValue = (data: FormData, name: string) => String(data.get(name) ?? '').replace(/\r\n?/g,'\n')

const tools = [
  {name:'二级标题', icon:Heading2, start:'## ', sample:'标题', block:true},
  {name:'加粗', icon:Bold, start:'**', end:'**', sample:'粗体', key:'b'},
  {name:'斜体', icon:Italic, start:'*', end:'*', sample:'斜体', key:'i'},
  {name:'删除线', icon:Strikethrough, start:'~~', end:'~~', sample:'删除线'},
  {name:'链接', icon:Link, start:'[', end:'](https://)', sample:'链接文字', key:'k'},
  {name:'图片链接', icon:Image, start:'![', end:'](https://)', sample:'图片说明'},
  {name:'引用', icon:Quote, start:'> ', sample:'引用内容', block:true},
  {name:'无序列表', icon:List, start:'- ', sample:'列表项', block:true},
  {name:'有序列表', icon:ListOrdered, start:'1. ', sample:'列表项', block:true},
  {name:'任务列表', icon:ListChecks, start:'- [ ] ', sample:'待办事项', block:true},
  {name:'行内代码', icon:Code, start:'`', end:'`', sample:'code'},
  {name:'代码块', icon:FileCode2, start:'```\n', end:'\n```', sample:'代码', block:true},
  {name:'表格', icon:Table2, start:'| 项目 | 说明 |\n| --- | --- |\n| ', end:' | 内容 |', sample:'示例', block:true},
]
type Tool = typeof tools[number]
type EditorProps = {
  label: string; name?: string; rows?: number; maxLength: number; required?: boolean; wide?: boolean
  value?: string; defaultValue?: string; onChange?: (text: string) => void
}
export function MarkdownEditor({label,name,rows=5,maxLength,required,wide=true,value,defaultValue='',onChange}:EditorProps) {
  const [draft,setDraft] = useState(defaultValue)
  const [preview,setPreview] = useState(false)
  const [error,setError] = useState('')
  const input = useRef<HTMLTextAreaElement>(null)
  const file = useRef<HTMLInputElement>(null)
  const text = value ?? draft
  const id = useId()
  function change(next: string) {
    setError('')
    if(value===undefined) setDraft(next)
    onChange?.(next)
  }
  function insert(tool: Tool) {
    const el = input.current
    if(!el) return
    const a=el.selectionStart,b=el.selectionEnd
    const prefix=text.slice(0,a), suffix=text.slice(b)
    const sel=text.slice(a,b) || tool.sample
    const before=tool.block && prefix && !prefix.endsWith('\n') ? '\n\n' : ''
    const after=tool.block && suffix && !suffix.startsWith('\n') ? '\n\n' : ''
    const middle=tool.block && !tool.end ? sel.replace(/\n/g,'\n'+tool.start) : sel
    const next=prefix+before+tool.start+middle+(tool.end||'')+after+suffix
    if(next.length>maxLength){setError('已超出字数上限，请先缩短内容。');return}
    change(next)
    const cursor=a+before.length+tool.start.length
    el.focus()
    requestAnimationFrame(()=>{
      if(tool.end?.startsWith('](')) el.setSelectionRange(cursor+middle.length+2,cursor+middle.length+10)
      else el.setSelectionRange(cursor,cursor+middle.length)
    })
  }
  function shortcut(e:KeyboardEvent<HTMLTextAreaElement>) {
    if(!(e.ctrlKey||e.metaKey)||e.altKey||e.nativeEvent.isComposing)return
    const tool=tools.find(item=>item.key===e.key.toLowerCase())
    if(tool){e.preventDefault();insert(tool)}
  }
  async function importFile(selected:File) {
    if(!/\.(md|markdown)$/i.test(selected.name)||selected.size>maxLength*4+3){setError('请选择不超过当前字数上限的 .md 或 .markdown 文件。');return}
    try{
      const source=(await selected.text()).replace(/\r\n?/g,'\n')
      // Append when the editor already contains text. Never overwrite an in-flight edit.
      const current=input.current?.value ?? ''
      const next=current?current+'\n\n'+source:source
      if(next.length>maxLength){setError('导入后的内容会超过字数上限，原文已保留。');return}
      change(next)
      input.current?.focus()
    }catch{setError('无法读取文件，请检查文件后重试。')}
  }
  return <div className={'field md-field'+(wide?' wide':'')}>
    <label className="field-label" htmlFor={id} onClick={()=>setPreview(false)}>{label}</label>
    <div className="md-editor">
      <div className="md-tabs">
        <button type="button" aria-pressed={!preview} onClick={()=>setPreview(false)}>编辑</button>
        <button type="button" aria-pressed={preview} onClick={()=>setPreview(true)}>预览</button>
        <span>Markdown</span>
        <button className="md-import" type="button" aria-label="导入 Markdown 文件" title="导入 .md 文件，追加到正文" onClick={()=>file.current?.click()}><FileUp size={16}/>导入 .md</button>
        <input type="file" hidden accept=".md,.markdown" ref={file} onChange={e=>{const f=e.currentTarget.files?.[0];e.currentTarget.value='';if(f){setPreview(false);void importFile(f)}}}/>
      </div>
      <div hidden={preview}>
        <div className="md-tools" role="group" aria-label={label+'格式'}>
          {tools.map(tool=><button type="button" key={tool.name} title={tool.name} aria-label={tool.name} onClick={()=>insert(tool)}><tool.icon size={16} aria-hidden="true"/></button>)}
        </div>
        <textarea id={id} ref={input} name={name} rows={rows} required={required} maxLength={maxLength}
          aria-describedby={id+'-count'} placeholder="输入正文或粘贴 Markdown…" value={text}
          onChange={e=>change(e.target.value)} onKeyDown={shortcut} onInvalid={event=>{
            if(!preview)return
            event.preventDefault()
            setError('请填写'+label+'。')
            setPreview(false)
            requestAnimationFrame(()=>input.current?.focus())
          }}/>
      </div>
      {preview&&<div className="md-preview" aria-label={label+'预览'}>
        {text.trim()?<Markdown text={text}/>:<p className="muted">还没有可预览的内容。</p>}
      </div>}
      <small id={id+'-count'} className="md-count">{text.length} / {maxLength}</small>
    </div>
    {error&&<p role="alert" className="feedback error">{error}</p>}
  </div>
}
