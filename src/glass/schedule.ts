import type {Course, Timetable} from '../types'
import {dateCN} from '../api'

export function artFor(name:string):0|1|2 {
  if (!name || /体育|体能|篮球|足球|运动|羽毛球|健身|田径|排球|瑜伽|游泳|乒乓|体测/i.test(name))return 1
  if (/程序|计算机|软件|算法|数据|代码|数学|高数|代数|统计|网络|人工智能|开发|编程|信息|Web|Java|Python|SQL|C\+\+|C语言/i.test(name))return 2
  return 0
}
export function schedule(data:Timetable | undefined, date:string, now: number) {
  if(!data || data.date!==date)return []
  const periods=new Map(data.periods.map(p=>[p.id,p]))
  const rows=[...data.today].sort((a,b)=>a.startPeriod-b.startPeriod).map(course=>{
    const start=periods.get(course.startPeriod)?.start
    const end=periods.get(course.endPeriod)?.end
    const when=(clock:string)=>Date.parse(date+'T'+clock+':00+08:00')
    const starts=start?when(start):NaN, ends=end?when(end):NaN
    return {course,start,end,starts,ends}
  })
  const next=rows.findIndex(row=>row.starts>now)
  return rows.map(({course,start,end,starts,ends},i)=>{
    const ongoing=starts<=now&&now<ends
    const status=ongoing?'上课中':now>=ends?'已结束':i===next?'下一节':''
    const minutes=Math.ceil((starts-now)/60000)
    const note=minutes>0&&minutes<=60?minutes+' 分钟后':periodLabel(course)
    return {course,start,end,status,note}
  })
}
export function periodLabel(course:Course){
  return '第 '+course.startPeriod+(course.startPeriod===course.endPeriod?'':'–'+course.endPeriod)+' 节'
}
export function dueDate(iso:string|null,today:string) {
  if(!iso)return '无截止时间'
  const time=new Date(iso)
  const day=dateCN(time)
  if(day===today)return '今天 '+time.toLocaleTimeString('zh-CN',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
  return day.slice(5).replace('-',' 月 ')+' 日'
}
