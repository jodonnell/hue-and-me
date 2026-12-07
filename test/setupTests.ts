import '@testing-library/jest-dom/vitest'

// Settings (and the remembered name) live in localStorage: start every test without them, so one
// test's choices don't leak into the next.
afterEach(() => {
  if (typeof localStorage !== 'undefined') localStorage.clear()
})
