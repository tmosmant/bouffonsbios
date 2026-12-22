/**
 * Génère src/data/plan-marche.json (tracés SVG du plan d'accès) depuis OpenStreetMap.
 * À relancer seulement si le quartier change : node scripts/plan-marche.mjs [export-overpass.json]
 */
import { readFileSync, writeFileSync } from 'node:fs';

const W = 1120;
const H = 790;
const CENTER = { lat: 48.85805, lon: 2.4347 };
const SCALE = 2.27; // unités SVG par mètre
const BBOX = '48.8545,2.4290,48.8620,2.4425';
const MARKET_ID = 24233732;

async function load(file) {
	if (file) return JSON.parse(readFileSync(file, 'utf8'));
	const query = `[out:json][timeout:40];(way["highway"](${BBOX});way["building"](${BBOX});way["leisure"~"park|playground|pitch"](${BBOX});way["amenity"="marketplace"](${BBOX}););out geom tags;`;
	const res = await fetch('https://overpass-api.de/api/interpreter', {
		method: 'POST',
		body: new URLSearchParams({ data: query }),
	});
	if (!res.ok) throw new Error(`Overpass a répondu ${res.status}`);
	return res.json();
}

const project = ({ lat, lon }) => [
	Math.round((lon - CENTER.lon) * 73230 * SCALE + W / 2),
	Math.round((CENTER.lat - lat) * 111200 * SCALE + H / 2),
];

/** Garde ce dont l'emprise touche le cadre. */
const visible = (pts) => {
	const xs = pts.map((p) => p[0]);
	const ys = pts.map((p) => p[1]);
	return Math.max(...xs) > 0 && Math.min(...xs) < W && Math.max(...ys) > 0 && Math.min(...ys) < H;
};

/** Écarte les bouts de rue piétonne trop courts pour se lire. */
const span = (pts) => Math.hypot(pts.at(-1)[0] - pts[0][0], pts.at(-1)[1] - pts[0][1]);

/** Tracé en coordonnées relatives, plus court que l'absolu. */
const toPath = (pts, closed) => {
	const out = [`M${pts[0]}`];
	for (let i = 1; i < pts.length; i++) {
		const dx = pts[i][0] - pts[i - 1][0];
		const dy = pts[i][1] - pts[i - 1][1];
		if (dx || dy) out.push(`l${dx},${dy}`);
	}
	return out.join('') + (closed ? 'z' : '');
};

const layers = { buildings: [], parks: [], lanes: [], streets: [], avenues: [], market: [] };

const { elements } = await load(process.argv[2]);
for (const { type, id, tags = {}, geometry } of elements) {
	if (type !== 'way' || !geometry) continue;
	const pts = geometry.map(project);
	if (!visible(pts)) continue;
	const closed = String(pts[0]) === String(pts.at(-1));
	const road = tags.highway;

	if (id === MARKET_ID) layers.market.push(toPath(pts, true));
	else if (tags.building) layers.buildings.push(toPath(pts, true));
	else if (tags.leisure && /park|playground|pitch/.test(tags.leisure)) layers.parks.push(toPath(pts, true));
	else if (/^(primary|secondary)$/.test(road)) layers.avenues.push(toPath(pts));
	else if (/^(residential|tertiary|unclassified)$/.test(road)) layers.streets.push(toPath(pts));
	else if (/^(pedestrian|living_street)$/.test(road) && !closed && span(pts) > 80) layers.lanes.push(toPath(pts));
}

const data = { width: W, height: H, ...Object.fromEntries(Object.entries(layers).map(([k, v]) => [k, v.join('')])) };
writeFileSync(new URL('../src/data/plan-marche.json', import.meta.url), `${JSON.stringify(data, null, '\t')}\n`);
for (const [k, v] of Object.entries(layers)) console.log(k, v.length, `${v.join('').length} octets`);
