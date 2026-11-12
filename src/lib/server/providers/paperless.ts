import { env } from '$env/dynamic/private';

export function hasPaperless(): boolean {
	return !!env.PAPERLESS_URL && !!env.PAPERLESS_TOKEN;
}

/**
 * A document's thumbnail (its first page), fetched with the server's token so
 * the browser needs no Paperless session to see it.
 */
export async function fetchPaperlessThumb(
	id: string
): Promise<{ status: number; body: ReadableStream<Uint8Array> | null; contentType: string }> {
	const base = (env.PAPERLESS_URL ?? '').replace(/\/+$/, '');
	const res = await fetch(`${base}/api/documents/${id}/thumb/`, {
		headers: { Authorization: `Token ${env.PAPERLESS_TOKEN ?? ''}` },
		signal: AbortSignal.timeout(20_000)
	});
	return {
		status: res.status,
		body: res.ok ? res.body : null,
		contentType: res.headers.get('content-type') ?? 'image/webp'
	};
}
