import { handle } from '@astrojs/cloudflare/handler';
import legacyRedirects from './data/legacy-redirects.json';

const legacyPaths = new Map(Object.entries(legacyRedirects));

/** Ajoutés à toutes les réponses, pages statiques comprises (`run_worker_first`). */
const SECURITY_HEADERS = {
	'Strict-Transport-Security': 'max-age=31536000',
	'Content-Security-Policy': "frame-ancestors 'self'; object-src 'none'; base-uri 'self'; form-action 'self'",
	'X-Frame-Options': 'SAMEORIGIN',
	'X-Content-Type-Options': 'nosniff',
	'Referrer-Policy': 'strict-origin-when-cross-origin',
	'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

export default {
	async fetch(request, env, context) {
		const url = new URL(request.url);
		const legacyPath = legacyPaths.get(url.pathname.replace(/\/$/, ''));
		if (legacyPath || url.hostname === 'www.bouffonsbios.org') {
			url.protocol = 'https:';
			url.hostname = 'bouffonsbios.org';
			url.port = '';
			url.pathname = legacyPath ?? url.pathname;
			return Response.redirect(url, request.method === 'GET' || request.method === 'HEAD' ? 301 : 308);
		}
		const upstream = await handle(request, env, context);
		const response = new Response(upstream.body, upstream);
		for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
			response.headers.set(name, value);
		}
		return response;
	},
} satisfies ExportedHandler;
