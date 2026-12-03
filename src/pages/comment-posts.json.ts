import { getPosts } from '../lib/content';

export async function GET() {
  const posts = await getPosts();
  return Response.json(posts.filter((post) => !post.data.draft).map((post) => post.id));
}
