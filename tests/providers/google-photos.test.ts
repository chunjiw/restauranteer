import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// In-memory stand-in for the SQLite-backed provider cache.
vi.mock('../../src/lib/server/providers/cache', () => {
	const store = new Map<string, unknown>();
	const key = (provider: string, k: string) => `${provider}|${k}`;
	return {
		CACHE_FOREVER: 0,
		getCached: (provider: string, k: string) => store.get(key(provider, k)) ?? null,
		fetchCached: async (
			provider: string,
			k: string,
			_ttl: number,
			loader: () => Promise<unknown>,
			options: { forceRefresh?: boolean } = {}
		) => {
			if (!options.forceRefresh && store.has(key(provider, k))) return store.get(key(provider, k));
			const fresh = await loader();
			store.set(key(provider, k), fresh);
			return fresh;
		}
	};
});

const { fetchPhoto, placeDetails } = await import('../../src/lib/server/providers/google');

/**
 * Fake Places API: each place hands out photo names of the current generation;
 * bumping the generation expires every name handed out before.
 */
const generation = new Map<string, number>();
let detailsCalls = 0;
let mediaStatus: number | null = null;

function names(placeId: string): string[] {
	const g = generation.get(placeId) ?? 1;
	return [0, 1, 2].map((i) => `places/${placeId}/photos/g${g}p${i}`);
}

function fakeFetch(input: string | URL): Promise<Response> {
	const url = new URL(String(input));
	const media = url.pathname.match(/^\/v1\/(places\/([^/]+)\/photos\/[^/]+)\/media$/);
	if (media) {
		if (mediaStatus) return Promise.resolve(new Response('', { status: mediaStatus }));
		const [, name, placeId] = media;
		const ok = names(placeId).includes(name);
		return Promise.resolve(
			ok
				? new Response(name, { headers: { 'content-type': 'image/jpeg' } })
				: new Response('{"error":{"status":"INVALID_ARGUMENT"}}', { status: 400 })
		);
	}
	const details = url.pathname.match(/^\/v1\/places\/([^/]+)$/);
	if (details) {
		detailsCalls++;
		const placeId = details[1];
		const photos = names(placeId).map((name) => ({ name, widthPx: 800, heightPx: 600 }));
		return Promise.resolve(Response.json({ id: placeId, displayName: { text: placeId }, photos }));
	}
	throw new Error(`unexpected fetch ${url}`);
}

async function served(name: string): Promise<string> {
	const { body } = await fetchPhoto(name, 800);
	return new Response(body).text();
}

beforeEach(() => {
	process.env.GOOGLE_PLACES_API_KEY = 'test-key';
	process.env.LOG_LEVEL = 'error';
	detailsCalls = 0;
	mediaStatus = null;
	vi.stubGlobal('fetch', vi.fn(fakeFetch));
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

describe('fetchPhoto with expired photo names', () => {
	it('serves a live name without touching place details', async () => {
		const [first] = (await placeDetails('live')).photos;
		detailsCalls = 0;
		expect(await served(first.name)).toBe('places/live/photos/g1p0');
		expect(detailsCalls).toBe(0);
	});

	it('serves the photo now in the same position once a name expires', async () => {
		const cached = (await placeDetails('expired')).photos;
		generation.set('expired', 2);
		detailsCalls = 0;

		expect(await served(cached[1].name)).toBe('places/expired/photos/g2p1');
		expect(detailsCalls).toBe(1);
		// The refreshed details now hand out the new names.
		expect((await placeDetails('expired')).photos[1].name).toBe('places/expired/photos/g2p1');
	});

	it('re-fetches the place once when all its photos fail together', async () => {
		const cached = (await placeDetails('burst')).photos;
		generation.set('burst', 2);
		detailsCalls = 0;

		const bodies = await Promise.all(cached.map((p) => served(p.name)));
		expect(bodies).toEqual(names('burst'));
		expect(detailsCalls).toBe(1);
	});

	it('follows a name through more than one renewal', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		const original = (await placeDetails('twice')).photos[0].name;

		generation.set('twice', 2);
		expect(await served(original)).toBe('places/twice/photos/g2p0');

		vi.setSystemTime(Date.now() + 60 * 60 * 1000);
		generation.set('twice', 3);
		expect(await served(original)).toBe('places/twice/photos/g3p0');
	});

	it('leaves other failures alone', async () => {
		const [first] = (await placeDetails('down')).photos;
		mediaStatus = 503;
		detailsCalls = 0;

		await expect(fetchPhoto(first.name, 800)).rejects.toThrow('Photo fetch failed: 503');
		expect(detailsCalls).toBe(0);
	});
});
