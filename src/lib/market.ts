import { getCollection, getEntry } from 'astro:content';

export interface Poster {
	id: string;
	title: string;
	year: number;
	src: string;
}

/** Affiches de la catégorie « Affiches » : première image de chaque article, de la plus récente à la plus ancienne. */
export async function getPosters(): Promise<Poster[]> {
	const posts = await getCollection('articles', ({ data }) => data.category === 'Affiches');
	return posts
		.sort((a, b) => b.data.date.valueOf() - a.data.date.valueOf())
		.flatMap((post) => {
			const src = post.body?.match(/!\[[^\]]*\]\(\s*<?([^)\s>]+)/)?.[1];
			if (!src) return [];
			const year = Number(post.data.title.match(/\b20\d{2}\b/)?.[0] ?? post.data.date.getFullYear());
			return [{ id: post.id, title: post.data.title, year, src }];
		});
}

/** Noms des domaines lus dans l’article lié (`/articles/<id>/`) : ce qui précède le premier tiret de chaque puce. */
export async function getParticipantNames(href: string): Promise<string[]> {
	const id = href.match(/\/articles\/([^/?#]+)/)?.[1];
	const entry = id ? await getEntry('articles', id) : undefined;
	return (entry?.body ?? '')
		.split('\n')
		.map((line) => line.match(/^\s*[*+-]\s+(.+)$/)?.[1])
		.filter((line): line is string => Boolean(line))
		.map((line) => line.split(/\s+[–—-]\s+|,\s/)[0].replace(/[*_]/g, '').trim())
		.filter(Boolean);
}
