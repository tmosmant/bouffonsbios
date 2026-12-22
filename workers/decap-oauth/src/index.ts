/**
 * Proxy OAuth GitHub pour Decap CMS (backend github sans Netlify).
 * Secrets : npx wrangler secret put GITHUB_OAUTH_SECRET -c workers/decap-oauth/wrangler.jsonc
 * Client ID (public) : npx wrangler vars put GITHUB_OAUTH_ID -c workers/decap-oauth/wrangler.jsonc
 */

import { createHash } from 'node:crypto';

interface Env {
	GITHUB_OAUTH_ID: string;
	GITHUB_OAUTH_SECRET: string;
}

interface GitHubEmailRow {
	email: string;
	primary?: boolean;
	verified?: boolean;
}

/** Seules pages qui peuvent recevoir le jeton GitHub (là où /admin/ est servi). */
const ADMIN_ORIGINS = ['https://bouffonsbios.org', 'https://www.bouffonsbios.org'];

/** Lie le retour de GitHub au navigateur qui a commencé la connexion. */
const STATE_COOKIE = '__Host-oauth_state';

const GH_API_HEADERS = {
	Accept: 'application/vnd.github+json',
	'User-Agent': 'bouffonsbio-decap-oauth',
} as const;

function md5HexLowerEmail(email: string): string {
	const normalized = email.trim().toLowerCase();
	return createHash('md5').update(normalized, 'utf8').digest('hex');
}

/** E-mail vérifié (primaire de préférence) pour Gravatar ; `avatar_url` pour le paramètre `d=` si pas d’image Gravatar. */
async function githubIdentityForAvatar(token: string): Promise<{ email: string; avatar_url: string }> {
	const auth = { Authorization: `Bearer ${token}`, ...GH_API_HEADERS };
	const uRes = await fetch('https://api.github.com/user', { headers: auth });
	const user = (await uRes.json()) as { email?: string | null; avatar_url?: string | null };
	const avatar_url = typeof user.avatar_url === 'string' ? user.avatar_url : '';

	const eRes = await fetch('https://api.github.com/user/emails', { headers: auth });
	const emails = (await eRes.json()) as GitHubEmailRow[] | { message?: string };
	let email = '';
	if (Array.isArray(emails)) {
		const primary = emails.find((r) => r.primary && r.verified);
		const anyVerified = emails.find((r) => r.verified);
		email = primary?.email || anyVerified?.email || '';
	}
	if (!email && user.email) email = user.email;

	return { email, avatar_url };
}

function randomState(): string {
	const buf = new Uint8Array(16);
	crypto.getRandomValues(buf);
	return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
}

function readCookie(request: Request, name: string): string {
	for (const part of (request.headers.get('Cookie') ?? '').split(';')) {
		const [key, ...value] = part.trim().split('=');
		if (key === name) return value.join('=');
	}
	return '';
}

/** JSON intégrable dans un <script> : `</script>` ne peut pas en sortir. */
function scriptJson(value: unknown): string {
	return JSON.stringify(value).replace(/</g, '\\u003c');
}

function authRedirect(url: URL, env: Env): Response {
	if (!env.GITHUB_OAUTH_ID || !env.GITHUB_OAUTH_SECRET) {
		return new Response(
			'Configure GITHUB_OAUTH_ID (var) et GITHUB_OAUTH_SECRET (secret). Voir README.',
			{ status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } },
		);
	}
	const provider = url.searchParams.get('provider');
	if (provider !== 'github') {
		return new Response('Invalid provider', { status: 400 });
	}
	const redirectUri = `https://${url.hostname}/callback?provider=github`;
	const scope = 'public_repo,user:email';
	const state = randomState();
	const authorize = new URL('https://github.com/login/oauth/authorize');
	authorize.searchParams.set('client_id', env.GITHUB_OAUTH_ID);
	authorize.searchParams.set('redirect_uri', redirectUri);
	authorize.searchParams.set('scope', scope);
	authorize.searchParams.set('state', state);
	authorize.searchParams.set('allow_signup', 'false');
	return new Response(null, {
		status: 302,
		headers: {
			Location: authorize.toString(),
			'Set-Cookie': `${STATE_COOKIE}=${state}; Path=/; Max-Age=600; HttpOnly; Secure; SameSite=Lax`,
			'Cache-Control': 'no-store',
		},
	});
}

async function exchangeCode(code: string, redirectUri: string, env: Env): Promise<string> {
	const res = await fetch('https://github.com/login/oauth/access_token', {
		method: 'POST',
		headers: {
			Accept: 'application/json',
			'Content-Type': 'application/json',
		},
		body: JSON.stringify({
			client_id: env.GITHUB_OAUTH_ID,
			client_secret: env.GITHUB_OAUTH_SECRET,
			code,
			redirect_uri: redirectUri,
		}),
	});
	const data = (await res.json()) as {
		access_token?: string;
		error?: string;
		error_description?: string;
	};
	if (!data.access_token) {
		throw new Error(data.error_description || data.error || 'Token exchange failed');
	}
	return data.access_token;
}

/**
 * Page de retour : répond à la fenêtre /admin/ qui a ouvert la connexion, et à elle seule.
 * Un autre site peut ouvrir cette page, mais il ne reçoit jamais `messages`.
 */
function callbackPage(title: string, text: string, messages: unknown[]): Response {
	const nonce = randomState();
	const html = `<!DOCTYPE html>
<html lang="fr">
<head><meta charset="utf-8"><title>${title}</title></head>
<body>
<p>${text}</p>
<script nonce="${nonce}">
(function () {
  var opener = window.opener;
  if (!opener) return;
  var origins = ${scriptJson(ADMIN_ORIGINS)};
  var messages = ${scriptJson(messages)};
  function onMessage(e) {
    if (e.source !== opener || origins.indexOf(e.origin) === -1) return;
    window.removeEventListener('message', onMessage);
    messages.forEach(function (m) { opener.postMessage(m, e.origin); });
  }
  window.addEventListener('message', onMessage);
  opener.postMessage('authorizing:github', '*');
})();
</script>
</body>
</html>`;
	return new Response(html, {
		headers: {
			'Content-Type': 'text/html; charset=utf-8',
			'Cache-Control': 'no-store',
			'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; base-uri 'none'; frame-ancestors 'none'`,
			'Referrer-Policy': 'no-referrer',
			'X-Content-Type-Options': 'nosniff',
			'Set-Cookie': `${STATE_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`,
		},
	});
}

function callbackSuccess(accessToken: string, gravatarHash: string, avatarFallback: string): Response {
	const payload = JSON.stringify({ token: accessToken, provider: 'github' });
	return callbackPage('Connexion GitHub', 'Connexion… vous pouvez fermer cet onglet.', [
		`authorization:github:success:${payload}`,
		{ source: 'bouffonsbio-oauth', type: 'bb-avatar', hash: gravatarHash, fallback: avatarFallback },
	]);
}

function callbackError(message: string): Response {
	return callbackPage('Erreur', 'Échec de la connexion.', [
		`authorization:github:error:${JSON.stringify({ error: message })}`,
	]);
}

export default {
	async fetch(request: Request, env: Env): Promise<Response> {
		const url = new URL(request.url);
		if (url.pathname === '/auth') {
			return authRedirect(url, env);
		}
		if (url.pathname === '/callback') {
			const provider = url.searchParams.get('provider');
			if (provider !== 'github') {
				return new Response('Invalid provider', { status: 400 });
			}
			const code = url.searchParams.get('code');
			if (!code) {
				return callbackError('Missing code');
			}
			const state = url.searchParams.get('state');
			if (!state || state !== readCookie(request, STATE_COOKIE)) {
				return callbackError('Connexion expirée, réessayez.');
			}
			try {
				const redirectUri = `https://${url.hostname}/callback?provider=github`;
				const token = await exchangeCode(code, redirectUri, env);
				const { email, avatar_url } = await githubIdentityForAvatar(token);
				const gravatarHash = email ? md5HexLowerEmail(email) : '';
				return callbackSuccess(token, gravatarHash, avatar_url);
			} catch (e) {
				const msg = e instanceof Error ? e.message : 'Unknown error';
				return callbackError(msg);
			}
		}
		return new Response('Decap OAuth proxy — utiliser /auth', {
			headers: { 'Content-Type': 'text/plain; charset=utf-8' },
		});
	},
};
