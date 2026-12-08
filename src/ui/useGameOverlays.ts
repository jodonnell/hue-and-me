import { useCallback, useState } from 'react'
import type { TicketHud } from '@/src/session'

/** The overlay on the right of the game screen: the color book or the order list. */
export type GameOverlay = 'book' | 'orders'

/**
 * Local overlay state for a game screen: which of the color book and the order list is open
 * (they share the right side, so opening one closes the other; neither pauses the game), whether
 * the quick message list is open (bottom right, beside either), and the selected ticket, whose
 * customer the store highlights. A selection whose order is gone reads as none.
 */
export function useGameOverlays(tickets: readonly TicketHud[]) {
  const [overlay, setOverlay] = useState<GameOverlay | null>(null)
  const [picked, setPicked] = useState<number | null>(null)
  const toggleBook = useCallback(() => setOverlay((o) => (o === 'book' ? null : 'book')), [])
  const toggleOrders = useCallback(() => setOverlay((o) => (o === 'orders' ? null : 'orders')), [])
  const close = useCallback(() => setOverlay(null), [])
  const [quickOpen, setQuickOpen] = useState(false)
  const toggleQuick = useCallback(() => setQuickOpen((open) => !open), [])
  const closeQuick = useCallback(() => setQuickOpen(false), [])
  const selected = picked !== null && tickets.some((t) => t.orderNumber === picked) ? picked : null
  return {
    bookOpen: overlay === 'book',
    ordersOpen: overlay === 'orders',
    toggleBook,
    toggleOrders,
    close,
    quickOpen,
    toggleQuick,
    closeQuick,
    selected,
    select: setPicked,
  }
}
