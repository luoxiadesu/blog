// URL helpers for deep-linking into the web editor.
// Kept free of DOM/browser globals so the logic is unit-testable under Node.

/** Returns the `?post=` slug from a location-like object, or null when absent/blank. */
export function readRequestedSlug(search: string | null | undefined): string | null {
  if (!search) return null;
  const params = new URLSearchParams(search);
  const raw = params.get('post');
  if (!raw) return null;
  const slug = raw.trim();
  return slug || null;
}

/**
 * Finds the sidebar post matching a requested deep-link slug.
 * Accepts either a bare slug (`my-post`) or a slug with `.md` / `.mdx` suffix.
 */
export function findPostBySlug<T extends { slug: string }>(
  posts: readonly T[],
  requestedSlug: string,
): T | null {
  const normalized = requestedSlug.trim().replace(/\.(?:md|mdx)$/i, '');
  if (!normalized) return null;
  return (
    posts.find((item) => item.slug === normalized) ??
    posts.find((item) => item.slug.toLowerCase() === normalized.toLowerCase()) ??
    null
  );
}

/** Strips the `post` query parameter while preserving any other params and the hash. */
export function stripRequestedSlug(href: string): string {
  let url: URL;
  try {
    url = new URL(href, 'https://placeholder.invalid/');
  } catch {
    return href;
  }
  url.searchParams.delete('post');
  const relative = `${url.pathname}${url.search}${url.hash}`;
  return relative || '/';
}
