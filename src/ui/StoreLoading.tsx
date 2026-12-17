/** A spinner over the whole screen until the store is ready to show. */
export function StoreLoading() {
  return (
    <p className="loading" role="status">
      <span className="loading-ring" aria-hidden="true" />
      Loading the store…
    </p>
  )
}
