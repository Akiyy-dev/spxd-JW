import {test} from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {createElement} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import MarkdownContent from '../src/markdown-content.tsx'

registerHooks({load(url,context,next){
  return url.endsWith('.css') ? {format:'module',source:'export default ""',shortCircuit:true} : next(url,context)
}})
const {MarkdownEditor,markdownValue}=await import('../src/markdown.tsx')
const render=(text:string)=>renderToStaticMarkup(createElement(MarkdownContent,{text}))

test('README bodies render headings, GFM tables, lists, strikethrough, quotes, code and ordinary newlines',()=>{
  const body=render([
    '# 课程表', '', '第一行','第二行 **重点** ~~取消~~','',
    '| 项目 | 内容 |','| --- | --- |','| 教室 | 305 |','',
    '- [x] 已交','- [ ] 待交','', '> 注意','',
    '~~~ts','const a = 1 < 2','~~~','', '    indented()'
  ].join('\n'))
  for(const fragment of ['class="md-title">课程表</h2>','第一行<br','<strong>重点</strong>','<del>取消</del>',
    '<table>','<td>305</td>','class="task-list-item"','<blockquote>', 'class="language-ts"','1 &lt; 2','<pre><code>indented()']){
    assert.ok(body.includes(fragment), fragment)
  }
  assert.equal(body.match(/type="checkbox"/g)?.length,2)
  assert.equal(body.match(/checked=""/g)?.length,1)
  assert.doesNotMatch(body,/<h1>/)
})

test('README table of contents and footnotes stay inside each article, even for repeated headings',()=>{
  const text='[目录](#实验课)\n\n## 实验课\n\n## 实验课\n\n步骤[^1]\n\n[^1]: 说明'
  const body=renderToStaticMarkup(createElement('main',null,
    createElement(MarkdownContent,{text}),createElement(MarkdownContent,{text})))
  const ids=[...body.matchAll(/\sid="([^"]+)"/g)].map(match=>match[1])
  const links=[...body.matchAll(/href="#([^"]+)"/g)].map(match=>decodeURIComponent(match[1]))
  assert.equal(ids.length,new Set(ids).size)
  assert.equal(links.length,6)
  assert.ok(ids.some(id=>id.endsWith('实验课-1')))
  for(const link of links)assert.ok(ids.includes(link),link)
  for(const reference of body.matchAll(/aria-describedby="([^"]+)"/g)) assert.ok(ids.includes(reference[1]))
})

test('Markdown displays raw HTML as text and filters unsafe link and image destinations',()=>{
  const body=render([
    '<script>alert(1)</script>', '', '<img src="x" onerror="bad()">','',
    '[x](javascript:bad) [y](data:text/html,evil) [off](//example.invalid)',
    '![fake](data:image/svg+xml,foo) ![internal](/api/admin/announcements)',
    '![anon](//example.invalid/i.png)','',
    '[说明](https://example.org/doc) ![课程图](https://example.org/pic.png)'
  ].join('\n'))
  assert.doesNotMatch(body,/<script|<img src="x"|href="(?:javascript|data|\/\/)|src="(?:data|\/\/|\/api\/admin)/i)
  assert.match(body,/&lt;script&gt;/)
  assert.match(body,/href="https:\/\/example.org\/doc"/)
  assert.match(body,/noopener noreferrer/)
  assert.match(body,/src="https:\/\/example.org\/pic.png"/)
  assert.match(body,/referrerPolicy="no-referrer"/i)
  assert.equal(body.match(/<img\b/g)?.length,1)
})

test('Markdown fields keep their form name, initial value, length and whitespace when submitted',()=>{
  const body=renderToStaticMarkup(createElement(MarkdownEditor,{name:'instructions',label:'要求',required:true,maxLength:500,defaultValue:'    print(42)  '}))
  assert.match(body,/name="instructions"/)
  assert.match(body,/maxLength="500"/i)
  assert.match(body,/required=""/)
  assert.match(body,/    print\(42\)  <\/textarea>/)
  assert.match(body,/导入 Markdown 文件/)
  assert.match(body,/>预览</)
  const form=new FormData()
  form.set('instructions','    print(42)  \r\n下一行\r')
  assert.equal(markdownValue(form,'instructions'),'    print(42)  \n下一行\n')
  assert.equal(markdownValue(form,'empty'),'')
})
