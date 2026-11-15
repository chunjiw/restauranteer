import { error } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import { paperlessDocId } from '$lib/photoRef';
import { log } from '$lib/server/log';

export function hasPaperless(): boolean {
	return !!env.PAPERLESS_URL && !!env.PAPERLESS_TOKEN;
}

/**
 * A document's thumbnail (its first page) or its PDF, fetched with the
 * server's token so the browser needs no Paperless session to see it.
 */
export async function fetchPaperless(
	id: string,
	what: 'thumb' | 'preview'
): Promise<{ status: number; body: ReadableStream<Uint8Array> | null; contentType: string }> {
	const base = (env.PAPERLESS_URL ?? '').replace(/\/+$/, '');
	const res = await fetch(`${base}/api/documents/${id}/${what}/`, {
		headers: { Authorization: `Token ${env.PAPERLESS_TOKEN ?? ''}` },
		signal: AbortSignal.timeout(20_000)
	});
	return {
		status: res.status,
		body: res.ok ? res.body : null,
		contentType: res.headers.get('content-type') ?? (what === 'thumb' ? 'image/webp' : 'application/pdf')
	};
}

/** A document's `thumb` or `preview` as the response of an `/api/paperless` route. */
export async function relayPaperless(idParam: string, what: 'thumb' | 'preview'): Promise<Response> {
	if (!hasPaperless()) throw error(503, 'Paperless not configured');
	const id = paperlessDocId(`paperless:${idParam}`);
	if (!id) throw error(400, 'invalid document id');

	let res;
	try {
		res = await fetchPaperless(id, what);
	} catch (e) {
		log.error('Paperless fetch failed', { id, error: String(e) });
		throw error(502, 'Paperless unreachable');
	}
	if (!res.body) {
		throw error(res.status === 404 ? 404 : 502, `Paperless answered ${res.status}`);
	}
	return new Response(res.body, {
		headers: {
			'Content-Type': res.contentType,
			'Cache-Control': 'private, max-age=86400'
		}
	});
}
