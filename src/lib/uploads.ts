import type { ImageMetadata } from 'astro';

const files = import.meta.glob<{ default: ImageMetadata }>('/public/uploads/*.{jpg,jpeg,png,webp}');

/** Image envoyée depuis le CMS (`/uploads/…`), sous une forme que `<Image>` sait alléger au build. */
export async function getUpload(src: string): Promise<ImageMetadata | undefined> {
	const load = files[`/public${decodeURI(src)}`];
	return load && (await load()).default;
}
