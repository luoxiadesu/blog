import { defineCollection } from 'astro:content';
import { z } from 'astro/zod';
import { glob } from 'astro/loaders';

const posts = defineCollection({
  loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/posts' }),
  schema: ({ image }) =>
    z
      .object({
        title: z.string().min(1),
        description: z.string().min(1),
        pubDate: z.coerce.date(),
        updatedDate: z.coerce.date().optional(),
        heroImage: z.union([image(), z.string().min(1)]).optional(),
        category: z.string().min(1),
        tags: z.array(z.string().min(1)).default([]),
        draft: z.boolean().default(false),
        featured: z.boolean().default(false),
      })
      .refine((data) => !data.updatedDate || data.updatedDate >= data.pubDate, {
        message: 'updatedDate 不能早于 pubDate',
        path: ['updatedDate'],
      }),
});

export const collections = { posts };
