import { useEffect, useState } from 'react'

/** How long a refused spawn's reason stays up, in milliseconds. */
const NOTICE_MS = 3000

/**
 * Brings a customer in at once (debug; shown in `vite dev` or with
 * `CONFIG.debug.spawnCustomer`). If there's no room, says why for a few seconds next to the
 * button.
 */
export function SpawnCustomerButton({ onSpawn }: { onSpawn: () => string | null }) {
  const [notice, setNotice] = useState<string | null>(null)
  useEffect(() => {
    if (notice === null) return
    const timer = setTimeout(() => setNotice(null), NOTICE_MS)
    return () => clearTimeout(timer)
  }, [notice])
  return (
    <>
      <button type="button" className="small-button" onClick={() => setNotice(onSpawn())}>
        Spawn customer (debug)
      </button>
      {notice && (
        <span className="spawn-notice" role="status">
          {notice}
        </span>
      )}
    </>
  )
}
