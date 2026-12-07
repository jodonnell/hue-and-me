import type { ReactNode } from 'react'

interface PlaceholderScreenProps {
  title: string
  children: ReactNode
  onBack: () => void
}

/** A simple titled panel with a Back button, used until each screen is built. */
export function PlaceholderScreen({ title, children, onBack }: PlaceholderScreenProps) {
  return (
    <main className="screen panel-screen">
      <section className="panel" aria-labelledby="screen-title">
        <h1 id="screen-title">{title}</h1>
        <div className="panel-body">{children}</div>
        <button type="button" className="back-button" onClick={onBack}>
          Back to menu
        </button>
      </section>
    </main>
  )
}
