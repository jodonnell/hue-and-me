/*
 * Views kept one per id from frame to frame, each rebuilt when what it shows (its key) changes:
 * the labels over the store (can tags, mixer icons, the shelf card, money floats). Each frame
 * `use` the views wanted, then `prune` destroys the rest.
 */

export interface KeyedViews<Id, View> {
  /**
   * The view for `id` this frame: made by `create` if there's none yet, or made again (the old
   * one destroyed first) if its key changed since.
   */
  use(id: Id, key: string, create: () => View): View
  /** The view for `id`, if there is one. */
  get(id: Id): View | undefined
  /** Destroys the views not used since the last prune. */
  prune(): void
  /** Destroys every view. */
  destroy(): void
}

export function createKeyedViews<Id, View>(
  destroyView: (view: View) => void
): KeyedViews<Id, View> {
  const views = new Map<Id, { key: string; view: View }>()
  const seen = new Set<Id>()
  return {
    use(id, key, create) {
      seen.add(id)
      let entry = views.get(id)
      if (!entry || entry.key !== key) {
        if (entry) destroyView(entry.view)
        entry = { key, view: create() }
        views.set(id, entry)
      }
      return entry.view
    },
    get(id) {
      return views.get(id)?.view
    },
    prune() {
      for (const [id, entry] of views) {
        if (seen.has(id)) continue
        destroyView(entry.view)
        views.delete(id)
      }
      seen.clear()
    },
    destroy() {
      for (const entry of views.values()) destroyView(entry.view)
      views.clear()
      seen.clear()
    },
  }
}
