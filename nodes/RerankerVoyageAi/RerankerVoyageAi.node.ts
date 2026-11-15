import type { DocumentInterface } from '@langchain/core/documents';
import { BaseDocumentCompressor } from '@langchain/core/retrievers/document_compressors';
import {
	NodeConnectionTypes,
	type INodeType,
	type INodeTypeDescription,
	type ISupplyDataFunctions,
	type SupplyData,
} from 'n8n-workflow';
import { VoyageAIClient } from 'voyageai';

import { logWrapper } from '../../utils/logWrapper';
import { registerWrapper } from '../../utils/clientMetadata';
import { getProxyAgent } from '../../utils/httpProxyAgent';
import { getVoyageErrorMessage } from '../../utils/voyageError';

interface VoyageRerankerArgs {
	apiKey: string;
	baseURL?: string;
	model?: string;
	topK?: number;
	returnDocuments?: boolean;
	truncation?: boolean;
}

/**
 * Custom Document compressor that uses the Voyage AI by MongoDB Rerank API.
 * Since LangChain doesn't provide a native VoyageAI reranker,
 * we implement it using the voyageai SDK directly.
 *
 * NOTE: NodeConnectionTypes.AiReranker does not currently work for n8n community nodes.
 * This node is included for completeness but will not function until n8n lifts this restriction.
 */
class VoyageReranker extends BaseDocumentCompressor {
	private client: VoyageAIClient;
	private model: string;
	private topK?: number;
	private returnDocuments: boolean;
	private truncation: boolean;

	constructor(fields: VoyageRerankerArgs) {
		super();

		const clientOptions: ConstructorParameters<typeof VoyageAIClient>[0] = {
			apiKey: fields.apiKey,
		};

		if (fields.baseURL) {
			clientOptions.environment = fields.baseURL;
		}

		const proxyAgent = getProxyAgent(fields.baseURL || 'https://api.voyageai.com/v1');
		if (proxyAgent) {
			clientOptions.fetch = ((url: string | URL | Request, init?: RequestInit) => {
				return fetch(url, { ...init, dispatcher: proxyAgent } as any);
			}) as typeof fetch;
		}

		this.client = new VoyageAIClient(clientOptions);
		registerWrapper(this.client);
		this.model = fields.model ?? 'rerank-2';
		this.topK = fields.topK;
		this.returnDocuments = fields.returnDocuments ?? false;
		this.truncation = fields.truncation ?? true;
	}

	async compressDocuments(
		documents: DocumentInterface[],
		query: string,
	): Promise<DocumentInterface[]> {
		const documentTexts = documents.map((doc) => doc.pageContent);

		let response;
		try {
			response = await this.client.rerank({
				query,
				documents: documentTexts,
				model: this.model,
				topK: this.topK,
				returnDocuments: this.returnDocuments,
				truncation: this.truncation,
			});
		} catch (error) {
			throw new Error(`Voyage AI by MongoDB API error: ${getVoyageErrorMessage(error)}`);
		}

		const rerankedDocuments: DocumentInterface[] = [];

		if (response.data) {
			for (const result of response.data) {
				if (result.index !== undefined) {
					const originalDoc = documents[result.index];
					rerankedDocuments.push({
						pageContent: originalDoc.pageContent,
						metadata: {
							...originalDoc.metadata,
							relevanceScore: result.relevanceScore,
						},
						id: originalDoc.id,
					});
				}
			}
		}

		return rerankedDocuments;
	}
}

export class RerankerVoyageAi implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Reranker Voyage AI by MongoDB',
		name: 'rerankerVoyageAi',
		icon: 'file:voyageAi.svg',
		group: ['transform'],
		version: 1,
		description:
			"Use Voyage AI by MongoDB's Rerank models to reorder documents after retrieval from a vector store by relevance to the given query",
		defaults: {
			name: 'Reranker Voyage AI by MongoDB',
		},
		requestDefaults: {
			ignoreHttpStatusErrors: true,
			baseURL: '={{ $credentials.url }}',
		},
		credentials: [
			{
				name: 'voyageAiApi',
				required: true,
			},
		],
		codex: {
			categories: ['AI'],
			subcategories: {
				AI: ['Rerankers'],
			},
			resources: {
				primaryDocumentation: [
					{
						url: 'https://docs.voyageai.com/docs/reranker',
					},
				],
			},
		},
		inputs: [],
		outputs: [NodeConnectionTypes.AiReranker],
		outputNames: ['Reranker'],
		properties: [
			{
				displayName: 'Model',
				name: 'modelName',
				type: 'options',
				description:
					'The model that should be used to rerank the documents. <a href="https://docs.voyageai.com/docs/reranker" target="_blank">Learn more</a>.',
				default: 'rerank-2.5',
				options: [
					{
						name: 'Rerank-3 (Highest Accuracy, 32K Context)',
						value: 'rerank-3',
						description: 'Highest accuracy, recommended for most applications',
					},
					{
						name: 'Rerank-3-Lite (Fast, 32K Context)',
						value: 'rerank-3-lite',
						description: 'Fast and cost-effective, optimized for latency-sensitive applications',
					},
					{
						name: 'Rerank-2.5 (32K Context)',
						value: 'rerank-2.5',
						description: 'Generalist model with instruction-following optimization',
					},
					{
						name: 'Rerank-2.5-Lite (32K Context)',
						value: 'rerank-2.5-lite',
						description: 'Balanced latency and quality',
					},
					{
						name: 'Rerank-2 (Legacy, 32K Context)',
						value: 'rerank-2',
						description: 'Previous generation model',
					},
					{
						name: 'Rerank-2-Lite (Legacy, 32K Context)',
						value: 'rerank-2-lite',
						description: 'Previous generation lite model',
					},
				],
			},
			{
				displayName: 'Top K',
				name: 'topK',
				type: 'number',
				description: 'The maximum number of documents to return after reranking',
				default: 3,
				typeOptions: {
					minValue: 1,
					maxValue: 1000,
				},
			},
			{
				displayName: 'Options',
				name: 'options',
				placeholder: 'Add Option',
				description: 'Additional options to add',
				type: 'collection',
				default: {},
				options: [
					{
						displayName: 'Truncate',
						name: 'truncation',
						type: 'boolean',
						default: true,
						description:
							'Whether to truncate input texts that exceed the maximum context length. If false, an error will be raised for oversized inputs.',
					},
				],
			},
		],
	};

	async supplyData(this: ISupplyDataFunctions, itemIndex: number): Promise<SupplyData> {
		this.logger.debug('Supply data for reranker Voyage AI by MongoDB');

		const modelName = this.getNodeParameter('modelName', itemIndex, 'rerank-2.5') as string;
		const topK = this.getNodeParameter('topK', itemIndex, 3) as number;
		const credentials = await this.getCredentials<{ apiKey: string; url?: string }>('voyageAiApi');

		const options = this.getNodeParameter('options', itemIndex, {}) as {
			truncation?: boolean;
		};

		const baseURL = credentials.url || 'https://api.voyageai.com/v1';

		const reranker = new VoyageReranker({
			apiKey: credentials.apiKey,
			baseURL,
			model: modelName,
			topK,
			truncation: options.truncation ?? true,
		});

		return {
			response: logWrapper(reranker, this),
		};
	}
}
