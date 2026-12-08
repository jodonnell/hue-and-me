import { useId, useState, type ChangeEvent, type FormEvent } from 'react'
import {
  SAVE_CONFIG,
  SAVE_ERROR_MESSAGES,
  decodeSaveCode,
  type CampaignSave,
  type SaveStore,
} from '@/src/save'
import { SaveExport } from './SaveExport'
import { savedTime } from './savedTime'

interface ContinueScreenProps {
  saves: SaveStore
  /** Hosts a new room continuing this campaign. */
  onLoad: (save: CampaignSave) => void
  onBack: () => void
}

/**
 * "Day 3 · $212 · 3 cans": the day Continue starts on, the shared cash and how many cans the store
 * holds (anywhere).
 */
function canCount(save: CampaignSave): string {
  const { cash, storedCans, carriedCans, day } = save.campaign
  const n = storedCans.length + carriedCans.length
  const cans = n === 0 ? 'no cans' : n === 1 ? '1 can' : `${n} cans`
  return `Day ${day} · $${cash} · ${cans}`
}

/**
 * Continue: the campaigns saved in this browser (newest first), to continue as the host, export
 * as a code or `.hue` file, or delete; and importing a save code by pasting it or choosing a file.
 */
export function ContinueScreen({ saves, onLoad, onBack }: ContinueScreenProps) {
  const [list, setList] = useState(() => saves.list())
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [deleting, setDeleting] = useState<string | null>(null)
  const codeId = useId()
  const fileId = useId()

  const refresh = () => setList(saves.list())

  const importCode = async (text: string) => {
    setBusy(true)
    setError(null)
    setNote(null)
    const result = await decodeSaveCode(text)
    setBusy(false)
    if (!result.ok) {
      setError(SAVE_ERROR_MESSAGES[result.error])
      return
    }
    const { save } = result
    const existing = saves.get(save.id)
    const outcome = saves.put(save)
    if (outcome === 'newerKept') {
      setError(
        `This browser already has a later save of ${save.label} (saved ` +
          `${savedTime(existing?.savedAt ?? save.savedAt)}), so the older code wasn't imported. ` +
          'Delete that save first to go back to this one.'
      )
      return
    }
    if (outcome === 'evicted') {
      setError(
        `Your Continue list is full (${SAVE_CONFIG.maxCampaigns} campaigns), all saved more ` +
          'recently than this code. Delete one to make room, then import it again.'
      )
      return
    }
    if (outcome !== 'stored' && outcome !== 'alreadySaved') {
      setError("Couldn't keep the save in this browser (storage is full or blocked).")
      return
    }
    setCode('')
    setNote(
      !existing
        ? `Imported ${save.label}.`
        : existing.savedAt === save.savedAt
          ? `${save.label} was already in your list.`
          : `Imported ${save.label}, replacing the earlier save of it.`
    )
    refresh()
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    void importCode(code)
  }

  const chooseFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    if (file.size > SAVE_CONFIG.maxCodeChars) {
      setNote(null)
      setError(SAVE_ERROR_MESSAGES.tooLarge)
      return
    }
    let text: string
    try {
      text = await file.text()
    } catch {
      setNote(null)
      setError("Couldn't read that file.")
      return
    }
    await importCode(text)
  }

  const remove = (id: string) => {
    saves.remove(id)
    setDeleting(null)
    refresh()
  }

  return (
    <main className="screen panel-screen">
      <section className="panel" aria-labelledby="screen-title">
        <h1 id="screen-title">Continue</h1>
        <div className="panel-body">
          {list.length === 0 ? (
            <p>
              No saved campaigns in this browser yet. The host saves from the game menu (Esc), and
              both players get a copy. You can also import a save code below.
            </p>
          ) : (
            <ul className="campaign-list" aria-label="Saved campaigns">
              {list.map((save) => (
                <li key={save.id} className="campaign">
                  <span className="campaign-title">{save.label}</span>
                  <p className="campaign-meta">
                    Saved {savedTime(save.savedAt)} · {canCount(save)}
                    {save.fromPartner && ' · Copy from your partner'}
                  </p>
                  <div className="campaign-actions">
                    <button
                      type="button"
                      className="action-button"
                      aria-label={`Continue ${save.label}`}
                      onClick={() => onLoad(save)}
                    >
                      Continue
                    </button>
                    <SaveExport save={save} />
                    {deleting === save.id ? (
                      <>
                        <button
                          type="button"
                          className="small-button"
                          aria-label={`Really delete ${save.label}`}
                          onClick={() => remove(save.id)}
                        >
                          Really delete
                        </button>
                        <button
                          type="button"
                          className="small-button"
                          onClick={() => setDeleting(null)}
                        >
                          Keep
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="small-button"
                        aria-label={`Delete ${save.label}`}
                        onClick={() => setDeleting(save.id)}
                      >
                        Delete
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
          <form className="import-form" onSubmit={submit} noValidate>
            <label htmlFor={codeId}>Import a save code</label>
            <textarea
              id={codeId}
              value={code}
              rows={3}
              spellCheck={false}
              autoComplete="off"
              maxLength={SAVE_CONFIG.maxCodeChars}
              placeholder={`${SAVE_CONFIG.codePrefix}1.…`}
              onChange={(event) => {
                setCode(event.target.value)
                setError(null)
              }}
            />
            <div className="import-row">
              <button type="submit" className="action-button" disabled={busy}>
                Import
              </button>
              <input
                id={fileId}
                type="file"
                accept=".hue,text/plain"
                className="visually-hidden"
                onChange={(event) => void chooseFile(event)}
              />
              <label htmlFor={fileId} className="small-button">
                Choose a .hue file
              </label>
            </div>
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            {note && (
              <p className="form-note" role="status">
                {note}
              </p>
            )}
          </form>
        </div>
        <button type="button" className="back-button" onClick={onBack}>
          Back to menu
        </button>
      </section>
    </main>
  )
}
