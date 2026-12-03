const productionManifest = 'https://blog.luoxiadesu.com/comment-posts.json';
let cached;

export async function isPublished(post, localOrigin) {
  const url = localOrigin ? localOrigin + '/comment-posts.json' : productionManifest;
  if (!cached || cached.url !== url || cached.expires <= Date.now()) {
    const response = await fetch(url);
    if (!response.ok) throw Error('Article list unavailable');
    const ids = await response.json();
    if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string'))
      throw Error('Invalid article list');
    cached = { url, posts: new Set(ids), expires: Date.now() + (localOrigin ? 1000 : 60000) };
  }
  return cached.posts.has(post);
}
