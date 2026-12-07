import { useState } from 'react'
import { encodeSaveCode, saveFileName, type CampaignSave } from '@/src/save'

interface SaveExportProps {
  save: CampaignSave
  /** The save's code if already made; otherwise it is made on the first click. */
  code?: string | null
}

/** Offers a `.hue` file to the browser's downloads. Does nothing where that isn't possible. */
function download(fileName: string, text: string) {
  if (typeof URL.createObjectURL !== 'function') return
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }))
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  link.rel = 'noopener'
  document.body.append(link)
  link.click()
  link.remove()
  // Let the download start before the address goes.
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Copy code and Download buttons for one save. */
export function SaveExport({ save, code = null }: SaveExportProps) {
  const [status, setStatus] = useState<string | null>(null)
  const withCode = async (act: (code: string) => Promise<void> | void) => {
    try {
      await act(code ?? (await encodeSaveCode(save)))
    } catch {
      setStatus("Couldn't make the save code in this browser.")
    }
  }
  const copy = () =>
    withCode(async (text) => {
      if (!navigator.clipboard) {
        setStatus("Copying isn't allowed here; use Download instead.")
        return
      }
      try {
        await navigator.clipboard.writeText(text)
        setStatus('Save code copied.')
      } catch {
        setStatus("Copying isn't allowed here; use Download instead.")
      }
    })
  const fetchFile = () =>
    withCode((text) => {
      download(saveFileName(save), text)
      setStatus('Save file downloaded.')
    })
  return (
    <span className="save-export">
      <button type="button" className="small-button" onClick={() => void copy()}>
        Copy code
      </button>
      <button type="button" className="small-button" onClick={() => void fetchFile()}>
        Download .hue
      </button>
      {status && (
        <span className="save-export-status" role="status">
          {status}
        </span>
      )}
    </span>
  )
}
