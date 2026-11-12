import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { paperlessDocId } from '$lib/photoRef';
import { fetchPaperlessThumb, hasPaperless } from '$lib/server/providers/paperless';
import { log } from '$lib/server/log';

export const GET: RequestHandler = async ({ params }) => {
	if (!hasPaperless()) throw error(503, 'Paperless not configured');
	const id = paperlessDocId(`paperless:${params.id}`);
	if (!id) throw error(400, 'invalid document id');

	let res;
	try {
		res = await fetchPaperlessThumb(id);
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
};
