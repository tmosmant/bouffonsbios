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

/**
 * Safari ne lit une vidéo que si le serveur répond aux demandes partielles (Range),
 * ce que les fichiers statiques de Workers ne font pas.
 */
async function serveRange(request: Request, response: Response): Promise<Response> {
	const headers = new Headers(response.headers);
	headers.set('Accept-Ranges', 'bytes');
	const match = request.headers.get('Range')?.match(/^bytes=(\d*)-(\d*)$/);
	if (request.method !== 'GET' || response.status !== 200 || !match || (!match[1] && !match[2])) {
		return new Response(response.body, { status: response.status, headers });
	}

	const body = await response.arrayBuffer();
	const size = body.byteLength;
	const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
	const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
	if (start > end) {
		return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
	}
	headers.set('Content-Range', `bytes ${start}-${end}/${size}`);
	headers.set('Content-Length', String(end - start + 1));
	return new Response(body.slice(start, end + 1), { status: 206, headers });
}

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
		const page = await handle(request, env, context);
		const upstream = url.pathname.startsWith('/videos/') ? await serveRange(request, page) : page;
		const response = new Response(upstream.body, upstream);
		for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
			response.headers.set(name, value);
		}
		return response;
	},
} satisfies ExportedHandler;
