import { handle } from '@astrojs/cloudflare/handler';
import legacyRedirects from './data/legacy-redirects.json';

const legacyPaths = new Map(Object.entries(legacyRedirects));

export default {
	fetch(request, env, context) {
		const url = new URL(request.url);
		const legacyPath = legacyPaths.get(url.pathname.replace(/\/$/, ''));
		if (legacyPath || url.hostname === 'www.bouffonsbios.org') {
			url.protocol = 'https:';
			url.hostname = 'bouffonsbios.org';
			url.port = '';
			url.pathname = legacyPath ?? url.pathname;
			return Response.redirect(url, request.method === 'GET' || request.method === 'HEAD' ? 301 : 308);
		}
		return handle(request, env, context);
	},
} satisfies ExportedHandler;
