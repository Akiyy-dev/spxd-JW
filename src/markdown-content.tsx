import {useId} from 'react'
import ReactMarkdown, {defaultUrlTransform, type Components} from 'react-markdown'
import rehypeSlug from 'rehype-slug'
import remarkGfm from 'remark-gfm'
import remarkBreaks from 'remark-breaks'

// Raw HTML is left as text. Do not opt in to rehype-raw for member content.
const plugins = [remarkGfm, remarkBreaks]
const components: Components = {
  h1: ({children,id}) => <h2 id={id} className="md-title">{children}</h2>,
  img: ({src,alt,title}) => src
    ? <img src={src} alt={alt || ''} title={title} loading="lazy" decoding="async" referrerPolicy="no-referrer" />
    : <>{alt}</>,
  table: ({children}) => <div className="md-table" role="region" aria-label="Markdown 表格" tabIndex={0}><table>{children}</table></div>,
}
function safeUrl(url: string, key: string) {
  if (/[\u0000-\u001f\\]/.test(url) || url.startsWith('//')) return ''
  if (key === 'src' && !/^(https?:\/\/|\/api\/public\/photo\/)/i.test(url)) return ''
  return defaultUrlTransform(url)
}

export default function MarkdownContent({text}: {text:string}) {
  // Headings and footnotes in separate notices or submissions can have identical names.
  const prefix = 'md-' + useId().replace(/[^a-zA-Z0-9_-]/g,'') + '-'
  const heading = prefix+'section-'
  const note = prefix+'note-'
  const scoped: Components = {
    ...components,
    h2: ({node, id, ...props}) => <h2 {...props} id={id==='footnote-label'?note+'label':id}/>,
    a: ({node,href,children,...props}) => {
      if(!href)return <>{children}</>
      const footnote=node?.properties.dataFootnoteRef!=null || node?.properties.dataFootnoteBackref!=null
      const link=href.startsWith('#')&&!footnote ? '#'+heading+href.slice(1) : href
      if(node?.properties.dataFootnoteRef)props['aria-describedby']=note+'label'
      return <a {...props} href={link} {...(/^https?:/i.test(link) ? {target:'_blank',rel:'noopener noreferrer nofollow ugc'} : {})}>{children}</a>
    }
  }
  return <ReactMarkdown remarkPlugins={plugins} rehypePlugins={[[rehypeSlug,{prefix:heading}]]}
    remarkRehypeOptions={{clobberPrefix:note,footnoteLabel:'脚注',footnoteBackLabel:'返回正文'}}
    components={scoped} urlTransform={safeUrl}>{text}</ReactMarkdown>
}
