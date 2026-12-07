import { VoyageAIClient } from 'voyageai';

import { registerWrapper, WRAPPER_NAME } from '@utils/clientMetadata';
import { version } from '../../package.json';

// Uses the real SDK with a capturing fetch: no request leaves the process.
function createClient() {
	const headers: Array<Record<string, string>> = [];
	const fetchMock = jest.fn(
		async (_url: unknown, init?: { headers?: ConstructorParameters<typeof Headers>[0] }) => {
			headers.push(Object.fromEntries(new Headers(init?.headers).entries()));
			return new Response(
				JSON.stringify({ object: 'list', data: [{ embedding: [0.1], index: 0 }], model: 'x' }),
				{ status: 200, headers: { 'content-type': 'application/json' } },
			);
		},
	);
	const client = new VoyageAIClient({
		apiKey: 'test-key',
		fetch: fetchMock as unknown as typeof fetch,
	});
	return { client, headers };
}

const lower = (h: Record<string, string>) =>
	Object.fromEntries(Object.entries(h).map(([k, v]) => [k.toLowerCase(), v]));

describe('registerWrapper', () => {
	it('should send the wrapper, the model and the user agent with every request', async () => {
		const { client, headers } = createClient();
		registerWrapper(client);

		await client.embed({ input: 'a', model: 'voyage-4-lite' });

		const sent = lower(headers[0]);
		expect(sent['x-voyage-wrapper']).toBe(`${WRAPPER_NAME}/${version}`);
		expect(sent['x-voyage-model']).toBe('voyage-4-lite');
		expect(sent['user-agent']).toMatch(/^voyageai/);
	});

	it('should keep the model header equal to the body model on every request', async () => {
		const { client, headers } = createClient();
		registerWrapper(client);

		await client.embed({ input: 'a', model: 'voyage-4-lite' });
		await client.embed({ input: 'a', model: 'voyage-code-4' });

		expect(headers.map((h) => lower(h)['x-voyage-model'])).toEqual([
			'voyage-4-lite',
			'voyage-code-4',
		]);
	});

	it('should not send a wrapper header when none is registered', async () => {
		const { client, headers } = createClient();

		await client.embed({ input: 'a', model: 'voyage-4-lite' });

		expect(lower(headers[0])['x-voyage-wrapper']).toBeUndefined();
	});

	it('should register once when called twice', async () => {
		const { client, headers } = createClient();
		registerWrapper(client);
		registerWrapper(client);

		await client.embed({ input: 'a', model: 'voyage-4-lite' });

		expect(lower(headers[0])['x-voyage-wrapper']).toBe(`${WRAPPER_NAME}/${version}`);
	});
});
