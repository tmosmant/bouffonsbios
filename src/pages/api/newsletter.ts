export const prerender = false;

import { env } from 'cloudflare:workers';
import type { APIRoute } from 'astro';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
/** Caractères typiquement utilisés pour du HTML/JS, refusés dans e-mail et nom. */
const TEXT_FORBIDDEN = /[\x00-\x1f<>"'`\\]/;
const NAME_MAX = 120;
/** Un nom et un e-mail tiennent largement dedans. */
const BODY_MAX = 2048;
/** Sources connues (formulaire) ; évite d’injecter du bruit arbitraire en base via ?source= */
const SOURCE_ALLOW = new Set(['site', 'accueil']);

function json(body: unknown, status = 200) {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'Content-Type': 'application/json; charset=utf-8' },
	});
}

function normalizeName(raw: string): string {
	return raw.trim().replace(/\s+/g, ' ');
}

export const POST: APIRoute = async ({ request }) => {
	const { NEWSLETTER_DB: db, NEWSLETTER_LIMITER: limiter } = env as unknown as {
		NEWSLETTER_DB?: D1Database;
		NEWSLETTER_LIMITER?: RateLimit;
	};

	/** Avant tout le reste : un envoi en rafale ne doit pas atteindre la base. */
	const ip = request.headers.get('CF-Connecting-IP') ?? 'inconnue';
	if (limiter && !(await limiter.limit({ key: ip })).success) {
		return json({ error: 'Trop de tentatives, réessayez dans une minute.' }, 429);
	}

	if (!db) {
		return json({ error: 'Service indisponible : base de données non configurée.' }, 503);
	}

	let email: string;
	let name: string;
	try {
		if (Number(request.headers.get('Content-Length') ?? Infinity) > BODY_MAX) {
			return json({ error: 'Requête trop volumineuse.' }, 413);
		}
		const body = (await request.json()) as { email?: unknown; name?: unknown } | null;
		email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
		name = typeof body?.name === 'string' ? normalizeName(body.name) : '';
	} catch {
		return json({ error: 'Corps de requête invalide.' }, 400);
	}

	if (!name || name.length > NAME_MAX) {
		return json({ error: 'Indiquez un nom (120 caractères max).' }, 400);
	}

	if (TEXT_FORBIDDEN.test(name)) {
		return json({ error: 'Nom invalide (caractères non autorisés).' }, 400);
	}

	if (!email || !EMAIL_RE.test(email)) {
		return json({ error: 'Adresse e-mail invalide.' }, 400);
	}

	if (TEXT_FORBIDDEN.test(email)) {
		return json({ error: 'Adresse e-mail invalide.' }, 400);
	}

	if (email.length > 254) {
		return json({ error: 'Adresse e-mail trop longue.' }, 400);
	}

	const rawSource = new URL(request.url).searchParams.get('source') ?? 'site';
	const source = SOURCE_ALLOW.has(rawSource) ? rawSource : 'site';

	try {
		/**
		 * Même réponse que l’adresse soit nouvelle ou déjà inscrite : sinon n’importe qui
		 * pourrait savoir qui est abonné, ou changer le nom d’un abonné existant.
		 */
		await db
			.prepare('INSERT INTO subscribers (email, name, source) VALUES (?, ?, ?) ON CONFLICT(email) DO NOTHING')
			.bind(email, name, source)
			.run();

		return json({ ok: true });
	} catch (err) {
		console.error('[newsletter] DB error:', err);
		return json({ error: 'Erreur serveur, réessayez dans quelques instants.' }, 500);
	}
};
