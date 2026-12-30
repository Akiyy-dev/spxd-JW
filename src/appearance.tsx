import { useEffect, useState } from 'react'
import { Check, Columns2, Layers, LayoutPanelLeft, Monitor, Moon, PanelBottom, PanelTop, Sun, type LucideIcon } from 'lucide-react'
import { Modal } from './ui'

export const themeKey = 'classroom:appearance:v1'
export type Preferences = {
  style: 'glass' | 'classic'
  navigation: 'left' | 'top'
  mobile: 'left' | 'top' | 'bottom'
  color: 'ocean' | 'mint' | 'coral'
  mode: 'auto' | 'light' | 'dark'
  motion: boolean
  ice: boolean
}
export function parsePreferences(input: unknown):Preferences {
  const p = input && typeof input==='object' ? input as Partial<Preferences> : {}
  return {
    style:p.style==='classic'?'classic':'glass',
    navigation:p.navigation==='top'?'top':'left',
    mobile:p.mobile==='left'||p.mobile==='top'?p.mobile:'bottom',
    color:p.color==='coral'||p.color==='mint'?p.color:'ocean',
    mode:p.mode==='light'||p.mode==='dark'?p.mode:'auto',
    motion:p.motion!==false,
    ice:p.ice===true
  }
}
function readPreferences(){
  try{return parsePreferences(JSON.parse(localStorage.getItem(themeKey)||'{}'))}
  catch{return parsePreferences(null)}
}
function useMedia(query:string){
  const [matches,setMatches]=useState(()=>typeof matchMedia!=='undefined' && matchMedia(query).matches)
  useEffect(()=>{
    const media=matchMedia(query)
    const update=()=>setMatches(media.matches)
    media.addEventListener('change',update)
    update()
    return ()=>media.removeEventListener('change',update)
  },[query])
  return matches
}
export function useAppearance(){
  const [settings,setSettings]=useState(readPreferences)
  const [storageError,setStorageError]=useState(false)
  const systemDark=useMedia('(prefers-color-scheme: dark)')
  const reduce=useMedia('(prefers-reduced-motion: reduce)')
  const glass=settings.style==='glass'
  const dark=glass&&(settings.mode==='dark'||settings.mode==='auto'&&systemDark)
  const moves=settings.motion&&!reduce
  useEffect(()=>{
    const tint = dark ? '#111a38' : {ocean:'#dfedff',mint:'#d9faf3',coral:'#ffe5ef'}[settings.color]
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', glass?tint:'#0f766e')
  },[glass,dark,settings.color])
  function change(patch:Partial<Preferences>){
    const next={...settings,...patch}
    setSettings(next)
    try {localStorage.setItem(themeKey,JSON.stringify(next));setStorageError(false)}
    catch {setStorageError(true)}
  }
  useEffect(()=>{
    const sync=(event:StorageEvent)=>{if(event.key===themeKey||event.key===null)setSettings(readPreferences())}
    window.addEventListener('storage',sync)
    return ()=>window.removeEventListener('storage',sync)
  },[])
  return {settings,change,glass,dark,reduce,moves,storageError}
}
type Appearance=ReturnType<typeof useAppearance>
type Choice<T extends string>=[T,string,LucideIcon]
function Choices<T extends string>({label,options,selected,select}:{
  label:string; options:Choice<T>[]; selected:T; select:(value:T)=>void
}){
  return <div><h3>{label}</h3><div className="choice-set" role="group" aria-label={label}>
    {options.map(([value,text,Icon])=><button type="button" key={value} aria-pressed={value===selected} onClick={()=>select(value)}><Icon size={17} aria-hidden="true"/>{text}</button>)}
  </div></div>
}
const swatches={ocean:'晴空',mint:'青屿',coral:'晚霞'}
export function AppearanceSettings({appearance,signedIn,close}:{appearance:Appearance;signedIn:boolean;close:()=>void}){
  const {settings:s,change,glass,storageError,reduce}=appearance
  const phone=useMedia('(max-width: 900px)')
  return <Modal title="主题设置" close={close}>
    <div className="appearance-settings stack">
      <Choices label="界面风格" selected={s.style} options={[['glass','玻璃新版',Layers],['classic','经典旧版',Columns2]]} select={style=>change({style})}/>
      {phone&&glass&&signedIn
        ? <Choices label="手机导航位置" selected={s.mobile} options={[['left','左侧',LayoutPanelLeft],['top','顶部',PanelTop],['bottom','底部',PanelBottom]]} select={mobile=>change({mobile})}/>
        : <Choices label={phone?'电脑导航位置':'导航位置'} selected={s.navigation} options={[['left','左侧',LayoutPanelLeft],['top','顶部',PanelTop]]} select={navigation=>change({navigation})}/>}
      {phone&&(!glass||!signedIn)&&<small className="mobile-nav-hint">当前界面从手机左上角打开导航。</small>}
      {glass&&<>
        <Choices label="外观" selected={s.mode} options={[['auto','跟随系统',Monitor],['light','浅色',Sun],['dark','深色',Moon]]} select={mode=>change({mode})}/>
        <div><h3>背景</h3><div className="theme-swatches" role="group" aria-label="选择背景">
          {(Object.keys(swatches) as Preferences['color'][]).map(color=><button type="button" key={color} aria-pressed={s.color===color} onClick={()=>change({color})}>
            <span className={'theme-swatch '+color}>{s.color===color&&<Check size={24}/>}</span>{swatches[color]}
          </button>)}
        </div></div>
        <label className="theme-toggle">冰蓝篮球<input type="checkbox" role="switch" checked={s.ice} onChange={e=>change({ice:e.target.checked})}/></label>
        <label className="theme-toggle">{reduce?'系统已减少动态效果':'界面动效'}<input type="checkbox" role="switch" checked={s.motion&&!reduce} disabled={reduce} onChange={e=>change({motion:e.target.checked})}/></label>
      </>}
      <div className="split"><small className="muted" role="status">{storageError?'浏览器限制了存储，设置仅本次有效。':'更改会自动保存在此浏览器。'}</small><button type="button" className="btn primary" onClick={close}>完成</button></div>
    </div>
  </Modal>
}
