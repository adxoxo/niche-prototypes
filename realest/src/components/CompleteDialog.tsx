import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { addMonthsClamped, formatCalendarDate } from '../domain/dates'
import type { CalendarDate, CompletionPhoto, MaintenanceItem, Property } from '../domain/types'

export const NOTE_MAX_LENGTH = 1000
export const PHOTO_LIMIT = 3
export const PHOTO_MAX_BYTES = 10 * 1024 * 1024
/** Formats every current browser can show as a thumbnail. */
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif']
const PHOTO_HINT = 'JPG, PNG, WebP, or GIF. 10 MB each.'

let photoSequence = 0

interface CompleteDialogProps {
  item: MaintenanceItem
  property: Property
  /** The completion date shown in the dialog. The App saves the date of the confirm click. */
  date: CalendarDate
  onConfirm: (note: string, photos: CompletionPhoto[]) => void
  onCancel: () => void
}

/**
 * Modal step between Mark done and the completion. The note and photos are optional.
 * The parent mounts this component to open it and unmounts it to close it.
 */
export function CompleteDialog({ item, property, date, onConfirm, onCancel }: CompleteDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const noteField = useRef<HTMLTextAreaElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const fileButton = useRef<HTMLButtonElement>(null)
  const [note, setNote] = useState('')
  const [photos, setPhotos] = useState<CompletionPhoto[]>([])
  const [skipped, setSkipped] = useState(false)
  const atLimit = photos.length >= PHOTO_LIMIT

  useEffect(() => {
    const element = dialog.current
    if (!element) return
    if (!element.open) element.showModal()
    noteField.current?.focus()
    return () => {
      if (element.open) element.close()
    }
  }, [])

  function handleFiles(event: ChangeEvent<HTMLInputElement>) {
    const next = [...photos]
    let rejected = false
    for (const file of Array.from(event.target.files ?? [])) {
      if (!PHOTO_TYPES.includes(file.type) || file.size > PHOTO_MAX_BYTES || next.length >= PHOTO_LIMIT) {
        rejected = true
        continue
      }
      photoSequence += 1
      next.push({ id: `photo-${photoSequence}`, name: file.name, url: URL.createObjectURL(file) })
    }
    // Clear the input so the same file can be chosen again after a removal.
    event.target.value = ''
    setPhotos(next)
    setSkipped(rejected)
  }

  function handleRemove(photo: CompletionPhoto) {
    URL.revokeObjectURL(photo.url)
    setPhotos((previous) => previous.filter((candidate) => candidate.id !== photo.id))
    setSkipped(false)
    fileButton.current?.focus()
  }

  function handleCancel() {
    for (const photo of photos) URL.revokeObjectURL(photo.url)
    onCancel()
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    onConfirm(note.trim(), photos)
  }

  return (
    <dialog
      ref={dialog}
      className="complete-dialog"
      aria-labelledby="complete-title"
      // Escape cancels. The parent unmounts the dialog, so stop the native close.
      onCancel={(event) => {
        event.preventDefault()
        handleCancel()
      }}
    >
      <form onSubmit={handleSubmit}>
        <div className="dialog-head">
          <p className="eyebrow">Mark done</p>
          <h2 id="complete-title">{item.task}</h2>
          <p className="dialog-where">
            {property.property_name} · {property.city}, {property.state}
          </p>
        </div>
        <dl className="dialog-facts">
          <div>
            <dt>Completed</dt>
            <dd>{formatCalendarDate(date)}</dd>
          </div>
          <div>
            <dt>Next due</dt>
            <dd>{formatCalendarDate(addMonthsClamped(date, item.frequency_months))}</dd>
          </div>
        </dl>
        <div className="dialog-body">
          <div className="field">
            <label className="field-label" htmlFor="complete-note">
              Note <small>Optional</small>
            </label>
            <textarea
              id="complete-note"
              ref={noteField}
              className="note-input"
              rows={4}
              maxLength={NOTE_MAX_LENGTH}
              placeholder="What was done? Anything the next visit should know?"
              aria-describedby="complete-note-count"
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
            <p className="hint" id="complete-note-count">
              {note.length} / {NOTE_MAX_LENGTH}
            </p>
          </div>
          <div className="field">
            <p className="field-label" id="complete-photos-label">
              Photos <small>Optional, up to {PHOTO_LIMIT}</small>
            </p>
            <ul className="photo-picker" aria-labelledby="complete-photos-label">
              {photos.map((photo, index) => (
                <li key={photo.id} className="photo-pick">
                  <img src={photo.url} alt={`Photo ${index + 1}: ${photo.name}`} />
                  <button
                    type="button"
                    aria-label={`Remove photo ${index + 1}: ${photo.name}`}
                    onClick={() => handleRemove(photo)}
                  >
                    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                      <path d="m5 5 10 10M15 5 5 15" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                    </svg>
                  </button>
                </li>
              ))}
              <li>
                {/* At the limit the button stays focusable, like a Completed today button. */}
                <button
                  type="button"
                  ref={fileButton}
                  className="add-photo"
                  aria-describedby="complete-photos-hint"
                  aria-disabled={atLimit ? 'true' : undefined}
                  onClick={() => {
                    if (!atLimit) fileInput.current?.click()
                  }}
                >
                  <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                    <path d="M10 4v12M4 10h12" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                  </svg>
                  Add photo
                </button>
              </li>
            </ul>
            <input
              ref={fileInput}
              type="file"
              accept={PHOTO_TYPES.join(',')}
              multiple
              hidden
              aria-label="Choose photos"
              onChange={handleFiles}
            />
            <p className={skipped ? 'hint error' : 'hint'} id="complete-photos-hint" aria-live="polite">
              {skipped
                ? `Some files were skipped. Use up to ${PHOTO_LIMIT} images, 10 MB each. ${PHOTO_HINT}`
                : atLimit
                  ? `${PHOTO_LIMIT} of ${PHOTO_LIMIT} photos added.`
                  : PHOTO_HINT}
            </p>
          </div>
        </div>
        <div className="dialog-actions">
          <button type="button" className="done dialog-cancel" onClick={handleCancel}>
            Cancel
          </button>
          <button type="submit" className="done dialog-confirm">
            <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
              <path d="m4 10 4 4 8-8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            Mark done
          </button>
        </div>
      </form>
    </dialog>
  )
}
