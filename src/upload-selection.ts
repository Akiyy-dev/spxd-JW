import {uploadPolicyError, type UploadPolicy} from '../shared/upload-policy'

export function createUploadLock() {
  let held = false
  return {async run(transfer: () => Promise<void>, busy: (value: boolean) => void): Promise<boolean> {
    if (held) return false
    held = true
    try {
      busy(true)
      await transfer()
      return true
    } finally {
      held = false
      busy(false)
    }
  }}
}
export type UploadLock = ReturnType<typeof createUploadLock>

export function uploadAttachmentCapacity(policy: UploadPolicy, purpose: string, ids: string[], recordIds: string[] = ids, max?: number) {
  const limit = Math.min(policy.maxAttachments, max ?? policy.maxAttachments, purpose === 'avatar' || purpose === 'class-photo' ? 1 : policy.maxAttachments)
  const used = new Set([...recordIds, ...ids]).size
  return {limit, used, remaining:Math.max(0, limit - used)}
}

export function uploadSelectionError(policy: UploadPolicy, purpose: string, files: {name: string; size: number}[], ids: string[], recordIds?: string[], max?: number): string | null {
  for (const file of files) {
    const problem = uploadPolicyError(policy, purpose, file.name, file.size)
    if (problem) return file.name + '：' + problem
  }
  const capacity = uploadAttachmentCapacity(policy, purpose, ids, recordIds, max)
  return files.length > capacity.remaining ? `当前每条记录最多 ${capacity.limit} 个附件，还可上传 ${capacity.remaining} 个。` : null
}
