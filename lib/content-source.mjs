import { createHash } from 'node:crypto';
import { validatePublicURL } from './public-resource.mjs';

export const contentRecordName = /^[a-f0-9]{32}\.json$/;
export function contentSource(value) {
  const url = validatePublicURL(value);
  if ([...url.searchParams.keys()].some(key => /token|secret|password|credential|session|signature|^auth$|^key$/i.test(key))) throw new Error('CONTENT_PRIVATE_URL');
  return { id: createHash('sha256').update(url.href).digest('hex').slice(0, 32), url: url.href };
}
