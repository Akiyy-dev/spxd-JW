import {useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode} from 'react'
import {Link} from 'react-router-dom'
import {ArrowUpRight, BookOpen, CalendarCheck, CalendarDays, ChevronLeft, ChevronRight, Clock3, CodeXml, Coffee, Inbox, MapPin} from 'lucide-react'
import {can,isClassMember} from '../../shared/permissions'
import {dateCN, dateLabel, timestamp, useQuery} from '../api'
import type {Config, DutiesData, Resource, Task, Timetable, User} from '../types'
import {Empty, Feedback, Modal} from '../ui'
import {Markdown} from '../markdown'
import {Artwork} from './artwork'
import {artFor,dueDate,periodLabel,schedule} from './schedule'

type Query<T> = ReturnType<typeof useQuery<T>>
type Effects = {ice:boolean; moves:boolean}
type Slot = ReturnType<typeof schedule>[number]

function useClock() {
  const [now,setNow]=useState(Date.now)
  useEffect(()=>{
    const update=()=>setNow(Date.now())
    const timer=setInterval(update,15000)
    window.addEventListener('focus',update)
    return ()=>{clearInterval(timer);window.removeEventListener('focus',update)}
  },[])
  return now
}
function CourseDialog({slot,day,close}:{slot:Slot;day:string;close:()=>void}){
  const {course,start,end}=slot
  return <Modal title={course.name} close={close}>
    <div className="stack">
      <p className="eyebrow"><CalendarDays size={18}/>{dateLabel(day)} · {periodLabel(course)}</p>
      <dl className="lesson-facts">
        <div><dt>上课时间</dt><dd>{start&&end?start+' – '+end:periodLabel(course)}</dd></div>
        <div><dt>地点</dt><dd>{course.room||'未填写'}</dd></div>
        <div><dt>任课老师</dt><dd>{course.teacher||'未填写'}</dd></div>
      </dl>
      {course.notes&&<Markdown text={course.notes}/>}
      <Link className="btn primary" to="/timetable">查看课程表 <ArrowUpRight size={17}/></Link>
    </div>
  </Modal>
}

function Today({query,slots,day,index,pick}:{query:Query<Timetable>; slots:Slot[]; day:string;index:number;pick:(i:number)=>void}){
  const active=useRef<HTMLButtonElement>(null)
  useEffect(()=>{
    const target=active.current
    const list=target?.parentElement
    if(!list||!target||slots.length<=3)return
    const top=target.getBoundingClientRect().top-list.getBoundingClientRect().top
    if(top<0||top+target.offsetHeight>list.clientHeight) list.scrollTop+=top-target.offsetHeight
  },[index,slots.length])
  return <section className="op-glass op-piece op-lessons" aria-label="今日课程">
    <div className="op-heading"><h2>今日课程</h2>
      <Link className="op-link" to="/timetable" aria-label={'查看课程表，'+dateLabel(day)}>{dateLabel(day).replace('星期',' · 周')}<ChevronRight size={15}/></Link>
    </div>
    <Feedback error={query.error} loading={query.loading} retry={query.reload}/>
    {query.data&&(!slots.length?<div className="board-empty"><Coffee size={28}/>当天没有课程安排。<Link to="/timetable">查看课程表 <ArrowUpRight size={16}/></Link></div>:
      <div className={'op-today'+(slots.length>3?' many':'')}>
        {slots.map(({course,start,end,status},i)=><button ref={i===index?active:undefined} type="button" key={course.id} aria-pressed={i===index} onClick={()=>pick(i)}>
          <span className="op-cluster op-time"><strong>{start||'—'}</strong><small>{end||'—'}</small></span>
          <span className="op-trace" style={{'--trace':course.color} as CSSProperties}/>
          <span className="op-cluster"><strong>{course.name}</strong><small>{[course.room,course.teacher].filter(Boolean).join(' · ')||periodLabel(course)}</small></span>
          {status&&<span className={status==='已结束'?'op-done':'op-badge'}>{status}</span>}
        </button>)}
      </div>)}
  </section>
}

function CourseHero({slots,day,index,pick,details,query,moves,ice}:Effects&{
  slots:Slot[]; day:string;index:number;pick:(n:number)=>void;details:()=>void;query:Query<Timetable>
}){
  const ref=useRef<HTMLElement>(null)
  const swipe=useRef<{id:number;x:number;y:number}|undefined>(undefined)
  const slot=slots[index]
  const title=slot?.course.name||(query.loading?'读取课表':query.error?'课表未加载':'今日无课')
  const art=artFor(slot?.course.name||'')
  const label=slot?.status==='下一节'?'下一节课':slot?.status==='上课中'?'正在上课':slot?.status==='已结束'?'已结束':'今日课程'
  const cycle=(n:number)=>pick((index+n+slots.length)%slots.length)
  useEffect(()=>{
    const node=ref.current!
    function move(e:TouchEvent){
      const start=swipe.current
      if(!start||!e.cancelable||e.touches.length!==1)return
      const dx=Math.abs(e.touches[0].clientX-start.x),dy=Math.abs(e.touches[0].clientY-start.y)
      if(dx>8&&dy<dx*.7)e.preventDefault()
    }
    node.addEventListener('touchmove',move,{passive:false})
    return ()=>node.removeEventListener('touchmove',move)
  },[])
  return <section className="op-hero op-piece" data-course={art} aria-label="课程速览" ref={ref}
    onPointerDown={e=>{
      if(e.pointerType!=='touch'||slots.length<2)return
      swipe.current=e.isPrimary&&!(e.target as Element).closest('button,a')?{id:e.pointerId,x:e.clientX,y:e.clientY}:undefined
    }}
    onPointerCancel={()=>swipe.current=undefined}
    onPointerUp={e=>{
      const start=swipe.current
      if(!start||start.id!==e.pointerId||slots.length<2)return
      swipe.current=undefined
      const dx=e.clientX-start.x,dy=e.clientY-start.y
      if(Math.abs(dx)>40&&Math.abs(dy)<Math.abs(dx)*.7)cycle(dx<0?1:-1)
    }}>
    <Artwork art={art} subject={title} ice={ice} moves={moves}/>
    <div className="op-hero-copy" aria-live="polite">
      <div className="op-copy-text" key={slot?.course.id||day}>
        <div className="op-next"><span/><b>{slot?label:'课程安排'}</b><span className="op-divider"/><span>{slot?.note||dateLabel(day).replace('星期',' 周')}</span></div>
        <h1 className={title.length>6?'long-subject':''} title={title}>{title}</h1>
        {slot?<div className="op-where">
          <span><Clock3 size={16}/>{slot.start&&slot.end?slot.start+' – '+slot.end:periodLabel(slot.course)}</span>
          {slot.course.room&&<span><MapPin size={16}/><span className="op-room">{slot.course.room}</span></span>}
        </div>:<p className="op-rest">{query.loading?'正在同步今天的安排':query.error?'请稍后重试':'查看本周的课程安排'}</p>}
      </div>
      {slot?<button type="button" className="op-cta op-glass" onClick={details}>课程详情 <ArrowUpRight size={16}/></button>
        :query.error?<button type="button" className="op-cta op-glass" onClick={query.reload}>重试</button>
        :<Link className="op-cta op-glass" to="/timetable">查看课表 <ArrowUpRight size={16}/></Link>}
    </div>
    {slots.length>1&&<div className="op-cycle" role="group" aria-label="切换课程" onKeyDown={e=>{
      if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();cycle(e.key==='ArrowLeft'?-1:1)}
    }}>
      <button type="button" aria-label="上一门课" onClick={()=>cycle(-1)}><ChevronLeft size={18}/></button>
      <button type="button" aria-label="下一门课" onClick={()=>cycle(1)}><ChevronRight size={18}/></button>
    </div>}
  </section>
}

function Progress({task}:{task:Task}){
  const {submittedCount:done,participantCount:total}=task
  const complete=done!=null&&total!=null
  return <span className="op-meter">
    {complete&&total>0&&<svg viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15"/><circle cx="18" cy="18" r="15" pathLength="100" strokeDasharray={Math.min(100,done/total*100)+' 100'}/></svg>}
    <b>{complete?done+'/'+total:done!=null?done+' 人提交':total!=null?total+' 人参与':'查看'}</b>
  </span>
}

type WorkProps={user:User;homework:Query<Task[]>;affairs:Query<Task[]>;today:string;pending:Task[]}
function Work({user,homework,affairs,today,pending}:WorkProps){
  const [all,setAll]=useState(false)
  const [details,setDetails]=useState(false)
  const member=isClassMember(user)
  const progress=can(user,'homework.participants.read')||can(user,'affairs.participants.read')||can(user,'homework.submissions.read')||can(user,'affairs.submissions.read')
  const showProgress=!member||all&&progress
  const tasks=showProgress?[...(homework.data||[]),...(affairs.data||[])].filter(t=>t.status==='published'&&t.requiresSubmission)
    .sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)):pending
  const title=showProgress?(progress?'全班进度':'办理进度'):'我的待办'
  const empty=showProgress?'暂无需要办理的事项。':'没有待办事项。'
  return <>
    <section className="op-glass op-piece op-work" aria-label="作业与事务">
      <div className="op-heading">
        {member&&progress?<div className="op-switch" role="group" aria-label="选择任务视角">
          <button type="button" aria-pressed={!all} onClick={()=>setAll(false)}>我的待办<span className="op-number">{pending.length}</span></button>
          <button type="button" aria-pressed={all} data-act="all" onClick={()=>setAll(true)}>全班进度</button>
          <span className="op-mark"/>
        </div>:<h2>{title} <span className="op-number">{tasks.length}</span></h2>}
        <button type="button" className="op-go" aria-label="查看全部任务" onClick={()=>setDetails(true)}><ArrowUpRight size={17}/></button>
      </div>
      <Feedback error={homework.error||affairs.error} loading={homework.loading||affairs.loading} retry={()=>{homework.reload();affairs.reload()}}/>
      {homework.data&&affairs.data&&(tasks.length?<div className="op-tasks" key={title}>
        {tasks.slice(0,3).map((task,i)=>{
          const Icon=task.kind==='affairs'?CalendarCheck:artFor(task.course)===2?CodeXml:BookOpen
          const count=task.participantCount!=null&&task.submittedCount!=null?Math.max(0,task.participantCount-task.submittedCount):undefined
          return <Link className="op-workrow" key={task.id} to={'/'+task.kind+'/'+task.id} title={task.title}>
            <span className="op-taskicon" data-k={task.kind==='affairs'?1:i===0?0:2}><Icon size={20}/></span>
            <span className="op-cluster"><strong>{task.title}</strong><small>{showProgress&&count!=null?count+' 人未提交':task.course||(task.kind==='affairs'?'班级事务':'作业公告')}</small></span>
            {showProgress?<Progress task={task}/>:<span className={'op-end'+(task.deadline&&dateCN(new Date(task.deadline))<=today?' op-urgent':'')}>{dueDate(task.deadline,today)}</span>}
          </Link>
        })}
      </div>:<div className="board-empty"><Inbox size={27}/>{empty}</div>)}
    </section>
    {details&&<Modal title={title} close={()=>setDetails(false)}>
      <div className="rows">
        {tasks.map(task=><Link to={'/'+task.kind+'/'+task.id} className="list-row" key={task.id}>
          <span><strong>{task.title}</strong><small>{task.deadline?timestamp(task.deadline):'无截止时间'}</small></span>
          {showProgress&&<Progress task={task}/>}<ArrowUpRight className="row-tail" size={18}/>
        </Link>)}
        {!tasks.length&&<Empty>{empty}</Empty>}
        <div className="actions"><Link className="text-link" to="/homework">全部作业 <ArrowUpRight size={15}/></Link><Link className="text-link" to="/affairs">全部事务 <ArrowUpRight size={15}/></Link></div>
      </div>
    </Modal>}
  </>
}

function UtilityTiles({today}:{today:string}){
  const duties=useQuery<DutiesData>('/duties')
  const resources=useQuery<Resource[]>('/resources')
  const weekday=new Date(today+'T00:00:00Z').getUTCDay()||7
  const duty=duties.data?.duties.filter(d=>d.weekday===weekday)||[]
  const names=[...new Set(duty.flatMap(d=>d.names))]
  const items=resources.data?.filter(r=>r.status==='published')||[]
  const week=new Date(today+'T00:00:00+08:00').getTime()-(weekday-1)*86400000
  const added=items.filter(r=>Date.parse(r.updatedAt)>=week).length
  return <>
    <Link className="op-glass op-piece op-mini op-duty" to="/duties">
      <span className="op-mini-top"><strong>今日值日</strong><span className="op-go"><ArrowUpRight size={17}/></span></span>
      <span className="op-model op-people" aria-hidden="true"><span className="op-pair"><span className="op-person op-person-a"><span/></span><span className="op-person op-person-b"><span/></span></span></span>
      <span className="op-mini-caption"><b>{duties.error?'加载失败':duties.loading?'正在加载…':duty[0]?.area||'暂无安排'}</b><small>{duty.length?(names.length?names.length+' 人 · ':'')+duty.length+' 个区域':'查看每周安排'}</small></span>
    </Link>
    <Link className="op-glass op-piece op-mini op-files" to="/resources">
      <span className="op-mini-top"><strong>资料中心</strong><span className="op-go"><ArrowUpRight size={17}/></span></span>
      <span className="op-model op-folder" aria-hidden="true"><span className="op-cabinet"><span className="op-folder-back"/><span className="op-leaf op-leaf-a"/><span className="op-leaf op-leaf-b"/><span className="op-folder-face"/></span></span>
      <span className="op-mini-caption"><b>{resources.error?'加载失败':resources.loading?'正在加载…':items.length+' 份资料'}</b><small>{resources.data?'本周更新 '+added+' 份':'查看资料中心'}</small></span>
    </Link>
  </>
}

function Board({children,moves,guest=false}:{children:ReactNode;moves:boolean;guest?:boolean}){
  const last=useRef<HTMLElement|null>(null)
  function shine(event?:PointerEvent<HTMLDivElement>){
    const node=event&&moves&&event.pointerType!=='touch'?(event.target as HTMLElement).closest<HTMLElement>('.op-piece'):null
    if(last.current&&last.current!==node){
      last.current.style.removeProperty('--px')
      last.current.style.removeProperty('--py')
    }
    last.current=node
    if(node&&event){
      const rect=node.getBoundingClientRect()
      node.style.setProperty('--px',event.clientX-rect.left+'px')
      node.style.setProperty('--py',event.clientY-rect.top+'px')
    }
  }
  return <div className={'course-board'+(guest?' welcome-board':'')} onPointerMove={shine} onPointerLeave={()=>shine()}><div className="op-home">{children}</div></div>
}

export function GlassDashboard({lessons,moves,ice,...work}:WorkProps&Effects&{lessons:Query<Timetable>}){
  const now=useClock()
  const rows=schedule(lessons.data,work.today,now)
  const [selected,setSelected]=useState<{day:string;id:string}>()
  const [details,setDetails]=useState(false)
  const explicit=rows.findIndex(row=>selected?.day===work.today&&selected.id===row.course.id)
  const upcoming=rows.findIndex(row=>row.status==='上课中'||row.status==='下一节')
  const index=explicit>=0?explicit:upcoming>=0?upcoming:Math.max(0,rows.length-1)
  const pick=(n:number)=>{
    if(n===index)setDetails(true)
    else if(rows[n])setSelected({id:rows[n].course.id,day:work.today})
  }
  return <>
    <Board moves={moves}>
      <CourseHero slots={rows} day={work.today} index={index} pick={pick} details={()=>setDetails(true)} query={lessons} moves={moves} ice={ice}/>
      <Today query={lessons} day={work.today} slots={rows} index={index} pick={pick}/>
      <Work {...work}/>
      <UtilityTiles today={work.today}/>
    </Board>
    {details&&rows[index]&&<CourseDialog slot={rows[index]} day={work.today} close={()=>setDetails(false)}/>}
  </>
}

export function PublicWelcome({config,moves,ice}:Effects&{config?:Config}){
  const now=useClock(), day=dateCN(new Date(now))
  const query=useQuery<Timetable>('/public/timetable?date='+day)
  const rows=schedule(query.data,day,now)
  const [selected,setSelected]=useState<Slot>()
  return <>
    <Board guest moves={moves}>
      <section className="op-hero op-piece" data-course={1}>
        <Artwork subject="" art={1} moves={moves} ice={ice}/>
        <div className="op-hero-copy">
          <div className="op-next"><span/><b>班级简介</b></div>
          <h1 className={(config?.name?.length||0)>6?'long-subject':''}>{config?.name||'班级空间'}</h1>
          <p className="op-rest">{config?.subtitle||'课程 · 学习 · 班级生活'}</p>
          <Link to="/login" className="op-cta op-glass">成员登录 <ArrowUpRight size={16}/></Link>
        </div>
      </section>
      <Today query={query} day={day} slots={rows} index={rows.findIndex(row=>row.status==='上课中'||row.status==='下一节')} pick={i=>setSelected(rows[i])}/>
    </Board>
    {selected&&<CourseDialog slot={selected} day={day} close={()=>setSelected(undefined)}/>}
  </>
}
