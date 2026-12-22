const BASE = 'https://next-path.invalid'

/** Where signing in goes when nothing else is asked for. */
export const HOME = '/'

/**
 * Where sign-in goes next: a path on this site, never another site. "//evil.example",
 * "/\\evil.example" and "/\t/evil.example" all go home instead: no control characters, spaces or backslashes, and the
 * path must stay on this origin once parsed.
 */
export const nextPath = (raw: string | null | undefined): string => {
	if (!raw?.startsWith('/') || raw.startsWith('//')) return HOME
	if ([...raw].some(c => c.charCodeAt(0) <= 0x20 || c.charCodeAt(0) === 0x7f || c === '\\')) return HOME
	try {
		return new URL(raw, BASE).origin === BASE ? raw : HOME
	} catch {
		return HOME
	}
}

/**
 * Goes to `next` after signing in. An AI app's authorization request (/api/auth/oauth2/authorize) is not a page of
 * ours, so the browser opens it itself and the flow goes on to the consent page.
 */
export const goNext = (next: string, router: { replace: (href: string) => void; refresh: () => void }) => {
	if (next.startsWith('/api/')) {
		window.location.assign(next)
		return
	}
	router.replace(next)
	router.refresh()
}

/** The sign-in page that comes back to `path`. */
export const signInFor = (path: string) => (path === HOME ? '/sign-in' : `/sign-in?next=${encodeURIComponent(path)}`)
