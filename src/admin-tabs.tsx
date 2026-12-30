import {NavLink} from 'react-router-dom'
import {CloudUpload, Megaphone} from 'lucide-react'

export function AdminTabs() {
  return <nav className="admin-tabs" aria-label="网站后台">
    <NavLink to="/admin" end><CloudUpload size={18}/>上传设置</NavLink>
    <NavLink to="/admin/announcements"><Megaphone size={18}/>公告发布</NavLink>
  </nav>
}
