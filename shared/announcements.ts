export const placements = ['corner', 'popup', 'both'] as const
export const audiences = ['members', 'public'] as const
export const announcementLimits = {title: 120, body: 20000} as const
export type AnnouncementInput = {
  title: string
  body: string
  placement: typeof placements[number]
  audience: typeof audiences[number]
  status: 'draft' | 'published'
}
export type Announcement = Pick<AnnouncementInput,'title' | 'body' | 'placement'> & {
  id: string
  updatedAt: string
  version: number
}
export type AdminAnnouncement = Announcement & AnnouncementInput & {authorName: string; createdAt: string}
