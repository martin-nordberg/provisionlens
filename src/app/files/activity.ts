// The user's last input in this window [FR-STO-13, FR-STO-14]: keyboard, pointer, wheel and touch, and the window
// becoming visible. The writer hands the file over when it's been idle long enough; a read-only device takes the file
// only while its user is active. Main thread; no React.

let last = Date.now()
let installed = false

/** Starts listening (once). */
export function trackActivity(): void {
  if (installed || typeof window === 'undefined') return
  installed = true
  const note = () => {
    last = Date.now()
    for (const l of listeners) l(last)
  }
  for (const type of ['keydown', 'pointerdown', 'wheel', 'touchstart'] as const)
    window.addEventListener(type, note, { capture: true, passive: true })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') note()
  })
}

/** When the user last did something here, ms since the epoch. */
export function lastInput(): number {
  return last
}

const listeners = new Set<(at: number) => void>()

/** Calls `fn` on each input; returns the unsubscribe. */
export function onInput(fn: (at: number) => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
