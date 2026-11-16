type DialogCancelEvent = Pick<Event, 'target' | 'currentTarget' | 'preventDefault' | 'stopPropagation'>

export function handleDialogCancel(event: DialogCancelEvent, close: () => void) {
  // File picker and nested dialog cancellation must not dismiss an ancestor dialog.
  if (event.target !== event.currentTarget) return
  event.preventDefault()
  event.stopPropagation()
  close()
}
