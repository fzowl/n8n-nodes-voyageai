import type { VoyageAIClient } from 'voyageai';

import { version } from '../package.json';

/** Name this package registers as a wrapper in the `X-Voyage-Wrapper` request header. */
export const WRAPPER_NAME = 'n8n-nodes-voyageai';

/**
 * Registers this package as a wrapper on the client. The SDK then sends
 * `X-Voyage-Wrapper: n8n-nodes-voyageai/<version>` with every request; it sets
 * `User-Agent` and `X-Voyage-Model` itself.
 */
export function registerWrapper(client: VoyageAIClient): void {
	client.appendClientMetadata({ name: WRAPPER_NAME, version });
}
