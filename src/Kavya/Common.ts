import {
	Request,
	RequestManager,
	Response,
	SearchRequest,
	SourceInterceptor,
	SourceStateManager,
	Tag,
	TagSection
} from '@paperback/types';

import { coverUrl } from './SearchCore';

const KAVITA_PUBLICATION_STATUS: any = {
	0: 'Ongoing',
	1: 'Hiatus',
	2: 'Completed',
	3: 'Cancelled',
	4: 'Ended',
}

export class KavitaRequestInterceptor implements SourceInterceptor {
	stateManager: SourceStateManager;
	authorization: string;

	constructor(stateManager: SourceStateManager) {
		this.stateManager = stateManager;
		this.authorization = '';
	}

	async isServerAvailable(): Promise<boolean> {
		try { return (await this.getAuthorizationString()).startsWith('Bearer '); } catch { return false; }
	}

	async getAuthorizationString(): Promise<string> {
		if (this.authorization === '') {
			this.authorization = await getAuthorization(this.stateManager);
		}

		return this.authorization;
	}

	clearAuthorizationString(): void {
		this.authorization = '';
	}

	async interceptResponse(response: Response): Promise<Response> {
		if (response.status === 401) this.clearAuthorizationString();
		return response;
	}

	async interceptRequest(request: Request): Promise<Request> {

		request.headers = {
			...request.headers,
			...(typeof request.data === 'string' ? { 'Content-Type': 'application/json' } : {}),

			'Authorization': await this.getAuthorizationString()
		}

		if (request.url.startsWith('FAKE*')) {
			request.url = request.url.split('*REAL*').pop() ?? '';
		}

		return request;
	}
}

export function getServerUnavailableMangaTiles() {

	return [
		App.createPartialSourceManga({
			title: 'Server',
			image: '',
			mangaId: 'placeholder-id',
			subtitle: 'unavailable',
		}),
	];
}

export async function getSeriesDetails(mangaId: string, requestManager: RequestManager, stateManager: SourceStateManager) {
	const kavitaAPI = await getKavitaAPI(stateManager);

	const seriesRequest = App.createRequest({
		url: `${kavitaAPI.url}/Series/${mangaId}`,
		method: 'GET',
	});
	const metadataRequest = App.createRequest({
		url: `${kavitaAPI.url}/Series/metadata`,
		param: `?seriesId=${mangaId}`,
		method: 'GET',
	});

	const promises: Promise<Response>[] = [];

	promises.push(requestManager.schedule(seriesRequest, 1));
	promises.push(requestManager.schedule(metadataRequest, 1));

	const responses: Response[] = await Promise.all(promises);

	const seriesResult = typeof responses[0]?.data === 'string' ? JSON.parse(responses[0]?.data) : responses[0]?.data;
	const metadataResult = typeof responses[1]?.data === 'string' ? JSON.parse(responses[1]?.data) : responses[1]?.data;

	const tagNames = ['genres', 'tags']
	const tagSections: TagSection[] = [];

	for (const tagName of tagNames) {
		const tags: Tag[] = [];

		for (const tag of metadataResult[tagName]) {
			tags.push(App.createTag({
				id: `${tagName}-${tag.id}`,
				label: tag.title
			}));
		}

		tagSections.push(App.createTagSection({
			id: tagName,
			label: tagName,
			tags: tags
		}));
	}

	let artists = [];
	for (const penciller of metadataResult.pencillers) {
		artists.push(penciller.name);
	}

	let authors = [];
	for (const writer of metadataResult.writers) {
		authors.push(writer.name);
	}

	return {
		image: coverUrl(kavitaAPI, mangaId),
		artist: artists.join(', '),
		author: authors.join(', '),
		desc: (metadataResult.summary ?? '').replace(/<[^>]+>/g, ''),
		status: KAVITA_PUBLICATION_STATUS[metadataResult.publicationStatus] ?? 'Unknown',
		hentai: false,
		titles: [seriesResult.name],
		rating: seriesResult.userRating,
		tags: tagSections,

	};
}

export async function getReadingListDetails(mangaId: string, requestManager: RequestManager, stateManager: SourceStateManager) {
	const kavitaAPI = await getKavitaAPI(stateManager);
	const readingListId = mangaId.replace('rl-', '');

	const readingListRequest = App.createRequest({
		url: `${kavitaAPI.url}/ReadingList?readingListId=${readingListId}`,
		method: 'GET',
	})

	const readingListMetadataRequest = App.createRequest({
		url: `${kavitaAPI.url}/ReadingList/all-people?readingListId=${readingListId}`,
		method: 'GET',
	})

	const promises: Promise<Response>[] = [];

	promises.push(requestManager.schedule(readingListRequest, 1));
	promises.push(requestManager.schedule(readingListMetadataRequest, 1));

	const responses: Response[] = await Promise.all(promises);

	const readingListResult = typeof responses[0]?.data === 'string' ? JSON.parse(responses[0]?.data) : responses[0]?.data;
	const readingListMetadataResult = typeof responses[1]?.data === 'string' ? JSON.parse(responses[1]?.data) : responses[1]?.data;

	let artists = [];
	for (const penciller of readingListMetadataResult.pencillers) {
		artists.push(penciller.name);
	}

	let authors = [];
	for (const writer of readingListMetadataResult.writers) {
		authors.push(writer.name);
	}

	return {
		image: coverUrl(kavitaAPI, mangaId),
		artist: artists.join(', '),
		author: authors.join(', '),
		desc: "",
		status: 'Unknown',
		hentai: false,
		titles: [readingListResult.title],
	};
}

export function reqeustToString(request: Request): string {
	return JSON.stringify({
		url: request.url,
		data: request.data,
		method: request.method
	});
}

export function searchRequestToString(searchQuery: SearchRequest): string {
	return JSON.stringify({
		title: searchQuery.title,
		tags: searchQuery.includedTags?.map(tag => tag.id)
	});
}

export const DEFAULT_VALUES: any = {
	kavitaAddress: 'https://demo.kavitareader.com',
	kavitaAPIUrl: 'https://demo.kavitareader.com/api',
	kavitaAPIKey: '',
	pageSize: 40,

	showOnDeck: true,
	showRecentlyUpdated: true,
	showNewlyAdded: true,
	showReadingLists: true,
	showSmartFilters: false,
	showCollections: false,
	excludeUnsupportedLibrary: false,
	
	enableRecursiveSearch: false
}

export async function getKavitaAPI(stateManager: SourceStateManager): Promise<{url: string, key: string}> {
	const kavitaAPIUrl = (await stateManager.retrieve('kavitaAPIUrl') as string | undefined) ?? DEFAULT_VALUES.kavitaAPIUrl;
	const kavitaAPIKey = (await stateManager.keychain.retrieve('kavitaAPIKey') as string | undefined) ?? DEFAULT_VALUES.kavitaAPIKey;

	return {url: kavitaAPIUrl, key: kavitaAPIKey};
}

export async function getAuthorization(stateManager: SourceStateManager): Promise<string> {
	const kavitaAPI = await getKavitaAPI(stateManager);
	const manager = App.createRequestManager({
		requestsPerSecond: 8,
		requestTimeout: 20000
	});
	const request = App.createRequest({
		url: `${kavitaAPI.url}/Plugin/authenticate`,
		param: `?apiKey=${encodeURIComponent(kavitaAPI.key)}&pluginName=Kavya`,
		method: 'POST'
	});
	const response = await manager.schedule(request, 1);
	if (response.status < 200 || response.status >= 300) return '';
	let token: string | undefined;
	try { token = typeof response.data === 'string' ? JSON.parse(response.data)?.token : undefined; } catch { return ''; }

	return token ? `Bearer ${token}` : '';
}

export async function getOptions(
	stateManager: SourceStateManager
): Promise<{
	pageSize: number;
	showOnDeck: boolean;
	showRecentlyUpdated: boolean;
	showNewlyAdded: boolean;
	showReadingLists: boolean;
	showSmartFilters: boolean;
	showCollections: boolean;
	excludeUnsupportedLibrary: boolean;
	enableRecursiveSearch: boolean;
}> {
	const rawSize = Number(await stateManager.retrieve('pageSize'));
	const pageSize = Number.isInteger(rawSize) && rawSize > 0 ? Math.min(rawSize, 200) : DEFAULT_VALUES.pageSize;
	const showOnDeck = (await stateManager.retrieve('showOnDeck') as boolean) ?? DEFAULT_VALUES.showOnDeck;
	const showRecentlyUpdated = (await stateManager.retrieve('showRecentlyUpdated') as boolean) ?? DEFAULT_VALUES.showRecentlyUpdated;
	const showNewlyAdded = (await stateManager.retrieve('showNewlyAdded') as boolean) ?? DEFAULT_VALUES.showNewlyAdded;
	const showReadingLists = (await stateManager.retrieve('showReadingLists') as boolean) ?? DEFAULT_VALUES.showReadingLists;
	const showSmartFilters = (await stateManager.retrieve('showSmartFilters') as boolean) ?? DEFAULT_VALUES.showSmartFilters;
	const showCollections = (await stateManager.retrieve('showCollections') as boolean) ?? DEFAULT_VALUES.showCollections;
	const excludeUnsupportedLibrary = (await stateManager.retrieve('excludeUnsupportedLibrary') as boolean) ?? DEFAULT_VALUES.excludeUnsupportedLibrary;

	const enableRecursiveSearch = (await stateManager.retrieve('enableRecursiveSearch') as boolean) ?? DEFAULT_VALUES.enableRecursiveSearch;

	return { pageSize, showOnDeck, showRecentlyUpdated, showNewlyAdded, showReadingLists, showSmartFilters, showCollections, excludeUnsupportedLibrary, enableRecursiveSearch };
}
