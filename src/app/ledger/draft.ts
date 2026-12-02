import { useEffect, useRef, useState } from 'react'

// Detail forms that save when you leave them [FR-LED-1, FR-LED-3]: Setup › Accounts and categories, and Vendors.
// A form keeps a draft of the stored item; leaving the item (another selection, another page, closing the file, the
// app being hidden) saves the draft, and Reset puts the stored values back. No Save button to forget.

/** JSON with object keys sorted, so stored values compare equal whatever their key order. */
const stable = (v: unknown): string =>
  JSON.stringify(v, (_k, x) =>
    x && typeof x === 'object' && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)))
      : x,
  )

/** Whether two field values are the same. */
export const sameValue = (a: unknown, b: unknown) => stable(a) === stable(b)
const same = sameValue

/** Unsaved drafts, saved before the file is saved or closed. */
const pending = new Set<() => Promise<void>>()

/** Saves every form's unsaved draft (Ctrl+S, closing the file, the app being hidden). */
export async function savePendingDrafts(): Promise<void> {
  await Promise.all([...pending].map((save) => save()))
}

/**
 * A draft of a stored item's editable fields. A field the user hasn't changed follows the stored value (after an undo,
 * say); a changed one keeps the user's text.
 */
export function useDraft<T extends Record<string, unknown>>(saved: T) {
  const [draft, setDraft] = useState<T>(saved)
  // The latest draft, ahead of React's render: a field that commits on Enter, then the form saving on the same
  // Enter, sees the committed value.
  const current = useRef(saved)
  const update = (next: T) => {
    current.current = next
    setDraft(next)
  }
  const prev = useRef(saved)
  const savedKey = stable(saved)
  // biome-ignore lint/correctness/useExhaustiveDependencies: savedKey stands for saved's contents
  useEffect(() => {
    const before = prev.current
    prev.current = saved
    const next = { ...current.current }
    for (const k of Object.keys(saved) as (keyof T)[]) if (same(next[k], before[k])) next[k] = saved[k]
    update(next)
  }, [savedKey])
  return {
    draft,
    /** The latest draft, including a change made in this same event. */
    latest: () => current.current,
    set: <K extends keyof T>(key: K, value: T[K]) => update({ ...current.current, [key]: value }),
    reset: () => update(saved),
    changed: (Object.keys(saved) as (keyof T)[]).some((k) => !same(draft[k], saved[k])),
  }
}

/**
 * Saves a form's draft when the form goes away (another item selected, another page, the file closing) and whenever
 * the file is saved. `draftKey` identifies the unsaved draft (null when there's nothing to save), so one draft is
 * saved once; `save` sees the latest draft.
 */
export function useSaveOnLeave(draftKey: string | null, save: () => Promise<void>): void {
  const latest = useRef({ draftKey, save })
  latest.current = { draftKey, save }
  const savedKey = useRef<string | null>(null)
  useEffect(() => {
    const saveIfChanged = async () => {
      const { draftKey, save } = latest.current
      if (draftKey === null || draftKey === savedKey.current) return
      savedKey.current = draftKey
      await save()
    }
    pending.add(saveIfChanged)
    return () => {
      pending.delete(saveIfChanged)
      void saveIfChanged()
    }
  }, [])
}
