import { useEffect, useRef } from 'react'
import type { CompletionPhoto } from '../domain/types'

/**
 * Full-size view of one attached photo. The dialog stays mounted, so the browser
 * returns focus to the thumbnail when it closes.
 */
export function PhotoViewer({ photo, onClose }: { photo: CompletionPhoto | null; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const element = dialog.current
    if (!element) return
    if (photo && !element.open) element.showModal()
    if (!photo && element.open) element.close()
  }, [photo])

  return (
    <dialog ref={dialog} className="photo-viewer" aria-label="Attached photo" onClose={onClose}>
      {photo && (
        <>
          <img src={photo.url} alt={`Attached photo: ${photo.name}`} />
          <button type="button" className="done" onClick={() => dialog.current?.close()}>
            Close
          </button>
        </>
      )}
    </dialog>
  )
}
