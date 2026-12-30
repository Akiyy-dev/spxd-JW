import {useEffect, useState} from 'react'
import {useLocation} from 'react-router-dom'
import {ArrowUpRight, Megaphone} from 'lucide-react'
import type {Announcement} from '../shared/announcements'
import {timestamp, useQuery} from './api'
import {Empty, Feedback, Modal} from './ui'
import {Markdown} from './markdown'
import './announcements.css'

type Seen = Record<string,number>
function loadSeen(key: string): Seen {
  try {
    const value = JSON.parse(localStorage.getItem(key) || '{}')
    if(value && typeof value === 'object' && !Array.isArray(value)) return value
  } catch { /* Private browsing may restrict storage. */ }
  return {}
}

export function AnnouncementFeed({reader, open, onClose}: {reader: string; open: boolean; onClose: () => void}) {
  const {pathname} = useLocation()
  const key = 'classroom:announcements:' + reader
  const [seen,setSeen] = useState(()=>loadSeen(key))
  const [popup,setPopup] = useState(false)
  const [corner,setCorner] = useState(false)
  const {data,error,loading,reload} = useQuery<Announcement[]>('/announcements')
  const pinned = data?.filter(row=>row.placement !== 'popup') ?? []
  const unread = data?.filter(row=>row.placement !== 'corner' && seen[row.id] !== row.version) ?? []
  const display = popup ? unread : corner ? pinned : data || []
  const blocked = pathname.startsWith('/admin') || pathname === '/login' || pathname === '/account'
  useEffect(()=>{
    const refresh=()=>{ if(document.visibilityState==='visible') reload() }
    const timer=window.setInterval(refresh,60000)
    const sync=(event:StorageEvent)=>{if(event.key===key)setSeen(loadSeen(key))}
    window.addEventListener('focus',refresh)
    window.addEventListener('class-announcements-changed',reload)
    window.addEventListener('storage',sync)
    return ()=>{
      clearInterval(timer)
      window.removeEventListener('focus',refresh)
      window.removeEventListener('class-announcements-changed',reload)
      window.removeEventListener('storage',sync)
    }
  },[key,reload])
  useEffect(()=>{
    if(open||corner||blocked||!data||document.visibilityState!=='visible') return
    if(!data.some(row=>row.placement!=='corner' && seen[row.id]!==row.version)){setPopup(false);return}
    if(!document.querySelector('dialog[open], .sidebar.open, input:focus, textarea:focus, select:focus'))setPopup(true)
  },[data,seen,open,corner,blocked,pathname])
  function close() {
    if(data?.length && display.length){
      const current={...loadSeen(key),...seen}
      for(const item of display)current[item.id]=item.version
      const keep=Object.fromEntries(data.filter(item=>current[item.id]===item.version).map(item=>[item.id,item.version]))
      setSeen(keep)
      try {localStorage.setItem(key,JSON.stringify(keep))} catch { /* Keep in memory until the page closes. */ }
    }
    setPopup(false)
    setCorner(false)
    onClose()
  }
  return <>
    {pinned.length>0 && <button type="button" className="notice-corner" onClick={()=>setCorner(true)}>
      <Megaphone size={18} aria-hidden="true"/><strong>公告</strong><span>{pinned[0].title}</span>
      {pinned.length>1&&<small>共 {pinned.length} 条</small>}<ArrowUpRight size={16} aria-hidden="true"/>
    </button>}
    {(open||corner||popup&&!!unread.length)&&<Modal title={popup?'新公告':corner?'置顶公告':'公告中心'} close={close}>
      <div className="stack">
        <Feedback error={error} loading={loading} retry={reload}/>
        {data&&!display.length&&<Empty>暂无公告。</Empty>}
        {display.map(item=><article key={item.id} className="notice-message">
          <h3>{item.title}</h3><time dateTime={item.updatedAt}>{timestamp(item.updatedAt)}</time>
          <Markdown text={item.body}/>
        </article>)}
        <button className="btn primary" type="button" onClick={close}>我知道了</button>
      </div>
    </Modal>}
  </>
}
