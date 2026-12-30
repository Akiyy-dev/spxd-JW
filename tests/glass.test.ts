import {test} from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {artFor, dueDate, schedule} from '../src/glass/schedule.ts'
import type {Course, Timetable} from '../src/types.ts'

registerHooks({load(url,context,next){
  return url.endsWith('.css') ? {format:'module',source:'export default ""',shortCircuit:true} : next(url,context)
}})
const {parsePreferences}=await import('../src/appearance.tsx')

test('navigation starts on the left, keeps classic and top independent and ignores invalid stored properties',()=>{
  const base={style:'glass',navigation:'left',mobile:'bottom',color:'ocean',mode:'auto',ice:false,motion:true}
  assert.deepEqual(parsePreferences(undefined),base)
  assert.deepEqual(parsePreferences({mode:'unknown',style:'disabled',navigation:'bottom',motion:0,ice:'true'}),base)
  assert.deepEqual(parsePreferences({style:'classic'}),{...base,style:'classic'})
  const changed={...base,navigation:'top',mobile:'left',color:'coral',mode:'dark',motion:false,ice:true}
  assert.deepEqual(parsePreferences(JSON.parse(JSON.stringify(changed))),changed)
})

const date='2026-12-30'
const fixture=(id:string,name:string,period:number):Course=>({id,name,teacher:'',room:'',day:3,startPeriod:period,endPeriod:period,color:'#00aa00',notes:''})
const lessons=[fixture('b','体育',2),fixture('a','英语',1)]
const table:Timetable={date,templateId:'test',templateName:'课表',effectiveDate:null,version:1,selectionVersion:1,
  periods:[{id:1,label:'第一节',start:'08:00',end:'08:45'},{id:2,label:'第二节',start:'09:00',end:'09:45'}],
  config:{holidays:[],semesterStart:'2026-09-01',semesterEnd:'2027-01-31'},today:lessons,courses:lessons,exceptions:[]}
const at=(clock:string)=>Date.parse(date+'T'+clock+':00+08:00')

test('the course card respects Shanghai time boundaries, orders without mutating and hides stale days',()=>{
  const cards=schedule(table,date,at('08:45'))
  assert.deepEqual(cards.map(x=>x.course.id),['a','b'])
  assert.equal(table.today[0].id,'b')
  assert.deepEqual(cards.map(x=>x.status),['已结束','下一节'])
  assert.equal(cards[1].note,'15 分钟后')
  assert.equal(schedule(table,date,at('08:00'))[0].status,'上课中')
  assert.equal(schedule(table,date,at('09:00'))[1].status,'上课中')
  assert.ok(schedule(table,date,at('09:45')).every(row=>row.status==='已结束'))
  assert.deepEqual(schedule(table,'2026-12-31',at('09:00')),[])
  assert.deepEqual(schedule({...table,today:[]},date,at('09:00')),[])
  assert.deepEqual(schedule(undefined,date,at('09:00')),[])
})
test('artwork and displayed deadlines depend on the class and local day',()=>{
  assert.equal(artFor('体育与健康'),1)
  assert.equal(artFor('大学英语'),0)
  assert.equal(artFor('数据结构'),2)
  assert.equal(dueDate(null,date),'无截止时间')
  assert.equal(dueDate('2026-12-29T16:01:00Z',date),'今天 00:01')
  assert.equal(dueDate('2026-12-30T16:00:00Z',date),'12 月 31 日')
})
