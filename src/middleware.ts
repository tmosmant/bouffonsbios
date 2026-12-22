import { defineMiddleware } from 'astro:middleware';

/** Anciennes URLs (catégories renommées, article affiches fusionné → une page par affiche). */
const LEGACY_REDIRECTS: Record<string, string> = {
	'/articles/categorie/non-classe': '/articles/categorie/le-bio/',
	'/articles/categorie/non-classe/': '/articles/categorie/le-bio/',
	'/articles/categorie/vignerons': '/articles/categorie/nos-vignerons/',
	'/articles/categorie/vignerons/': '/articles/categorie/nos-vignerons/',
	'/articles/affiches-2003-2020': '/articles/categorie/affiches/',
	'/articles/affiches-2003-2020/': '/articles/categorie/affiches/',
};

/** Mêmes en-têtes que `public/_headers`, qui ne s’applique qu’aux fichiers statiques. */
const SECURITY_HEADERS: Record<string, string> = {
	'Strict-Transport-Security': 'max-age=31536000',
	'Content-Security-Policy': "frame-ancestors 'self'; object-src 'none'; base-uri 'self'; form-action 'self'",
	'X-Frame-Options': 'SAMEORIGIN',
	'X-Content-Type-Options': 'nosniff',
	'Referrer-Policy': 'strict-origin-when-cross-origin',
};

export const onRequest = defineMiddleware(async (context, next) => {
	const path = context.url.pathname;
	const target = LEGACY_REDIRECTS[path];
	if (target) {
		return context.redirect(target, 301);
	}
	const response = await next();
	for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
		response.headers.set(name, value);
	}
	return response;
});
