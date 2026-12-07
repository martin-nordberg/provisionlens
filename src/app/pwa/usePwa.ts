// Service worker registration, the update prompt [NFR-ARCH-7] and the host's expired sign-in [FR-PRD-1].

import { registerSW } from 'virtual:pwa-register'
import { useEffect } from 'react'
import { toast } from 'sonner'
import { useDocument } from '@/state/documentStore.ts'

let registered = false

/** The query that sends a navigation past the service worker, so Cloudflare Access can sign the user in again. */
export const SIGN_IN_QUERY = 'signin'

/**
 * Whether the host's sign-in (Cloudflare Access, docs/cloudflare-setup.md) has expired. The installed app runs from
 * its cache, so it never sees the sign-in page; but its update checks quietly fail, because Access answers them with
 * a redirect. Asking for the service worker's script (never cached) without following redirects tells them apart.
 * Offline, or with no host sign-in at all, it's false.
 */
export async function signInExpired(swUrl: string): Promise<boolean> {
  try {
    const res = await fetch(swUrl, { redirect: 'manual', cache: 'no-store', credentials: 'same-origin' })
    return res.type === 'opaqueredirect' || res.status === 401 || res.status === 403
  } catch {
    return false
  }
}

function offerSignIn() {
  toast.warning('Your sign-in to the app’s site has expired, so the app can’t get updates.', {
    id: 'pwa-signin',
    duration: Number.POSITIVE_INFINITY,
    action: {
      label: 'Sign in',
      onClick: (e) => {
        if (useDocument.getState().dirty) {
          e.preventDefault()
          toast.warning('Save your changes first, then sign in.')
          return
        }
        window.location.assign(`${import.meta.env.BASE_URL}?${SIGN_IN_QUERY}`)
      },
    },
  })
}

/** After signing in again, drop "?signin" from the address so a reload doesn't repeat it. */
function clearSignInQuery() {
  const url = new URL(window.location.href)
  if (!url.searchParams.has(SIGN_IN_QUERY)) return
  url.searchParams.delete(SIGN_IN_QUERY)
  window.history.replaceState(window.history.state, '', url)
}

/**
 * Registers the service worker once. A new build waits until the user chooses Reload, so the app never swaps code
 * (and rule tables) under an open household. With unsaved changes the reload is refused until the user saves.
 */
export function usePwa() {
  useEffect(() => {
    if (registered || !('serviceWorker' in navigator)) return
    registered = true
    clearSignInQuery()
    const updateSW = registerSW({
      onNeedRefresh() {
        toast.info('A new version of the app is available.', {
          id: 'pwa-update',
          duration: Number.POSITIVE_INFINITY,
          action: {
            label: 'Reload',
            onClick: (e) => {
              if (useDocument.getState().dirty) {
                e.preventDefault()
                toast.warning('Save your changes first, then reload.')
                return
              }
              void updateSW(true)
            },
          },
        })
      },
      onRegisterError(error) {
        console.warn('Service worker registration failed', error)
      },
    })
    // Checked whether or not registration worked: with the sign-in expired, re-registering fails too.
    if (navigator.onLine) void signInExpired(`${import.meta.env.BASE_URL}sw.js`).then((x) => x && offerSignIn())
  }, [])
}
