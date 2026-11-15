import type { RequestHandler } from './$types';
import { relayPaperless } from '$lib/server/providers/paperless';

export const GET: RequestHandler = ({ params }) => relayPaperless(params.id, 'preview');
