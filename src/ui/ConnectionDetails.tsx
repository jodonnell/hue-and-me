import { useEffect, useRef, useState } from 'react'

interface ConnectionDetailsProps {
  /** Makes the report when the button is pressed (so it holds the latest details). */
  report: () => string
}

/**
 * "Copy connection details": copies a short plain-text report of this side's connection (no
 * addresses) for the player to send when joining doesn't work. Where the clipboard can't be used,
 * shows the report as selected text to copy by hand.
 */
export function ConnectionDetails({ report }: ConnectionDetailsProps) {
  const [status, setStatus] = useState<string | null>(null)
  /** The report shown for copying by hand, when the clipboard isn't available. */
  const [manual, setManual] = useState<string | null>(null)
  const textRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (manual === null) return
    textRef.current?.focus()
    textRef.current?.select()
  }, [manual])

  const copy = async () => {
    const text = report()
    try {
      if (!navigator.clipboard) throw new Error('no clipboard')
      await navigator.clipboard.writeText(text)
      setManual(null)
      setStatus('Connection details copied. Paste them to whoever is helping.')
    } catch {
      setManual(text)
      setStatus("Couldn't copy here: select the text below and copy it.")
    }
  }

  return (
    <div className="connection-details">
      <button type="button" className="small-button" onClick={() => void copy()}>
        Copy connection details
      </button>
      {status && (
        <span className="connection-details-status" role="status">
          {status}
        </span>
      )}
      {manual !== null && (
        <textarea
          ref={textRef}
          className="connection-details-text"
          readOnly
          value={manual}
          aria-label="Connection details"
          rows={8}
          spellCheck={false}
        />
      )}
    </div>
  )
}
