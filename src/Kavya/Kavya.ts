import {
	BadgeColor,
	Chapter,
	ChapterDetails,
	ChapterProviding,
	ContentRating,
	DUIForm,
	DUISection,
	HomePageSectionsProviding,
	HomeSection,
	MangaProgress,
	MangaProgressProviding,
	MangaProviding,
	PagedResults,
	PartialSourceManga,
	RequestManagerProviding,
	SearchRequest,
	SearchResultsProviding,
	SourceInfo,
	SourceIntents,
	SourceManga,
	Tag,
	TagSection,
	TrackerActionQueue
} from '@paperback/types';
import {
	serverSettingsMenu
} from './Settings';
import {
	KavitaRequestInterceptor,
	getKavitaAPI,
	getOptions,
	getSeriesDetails,
	getReadingListDetails,
	getServerUnavailableMangaTiles,
	reqeustToString
} from './Common';
import { searchRequest } from './Search';
import { CacheManager } from './CacheManager';
import { ApiRequest, coverUrl, idOf, parseResponse, savedSections, savedSectionPage, unsupported } from './SearchCore';

const sortHelper = (a: any, b: any) => {
	if (a.volume === b.volume) return a.chapNum === b.chapNum ? a._index - b._index : a.chapNum - b.chapNum;
	return a.volume === 0 || b.volume === 0 ? b.volume - a.volume : a.volume - b.volume;
}

export const KavyaInfo: SourceInfo = {
	version: '1.3.9',
	name: 'Kavya',
	icon: 'icon.png',
	author: 'KenWeTech',
	authorWebsite: 'https://github.com/KenWeTech',
	description: 'Forked version of the Kavita client extension for Paperback',
	contentRating: ContentRating.EVERYONE,
	websiteBaseURL: 'https://www.kavitareader.com/',
	sourceTags: [
		{
			text: 'Kavita',
			type: BadgeColor.GREEN,
		},
	],
	intents: SourceIntents.COLLECTION_MANAGEMENT | SourceIntents.HOMEPAGE_SECTIONS | SourceIntents.MANGA_CHAPTERS | SourceIntents.MANGA_TRACKING | SourceIntents.SETTINGS_UI
};

export class Kavya implements ChapterProviding, HomePageSectionsProviding, MangaProgressProviding, MangaProviding, RequestManagerProviding, SearchResultsProviding {
	stateManager = App.createSourceStateManager();

	cacheManager = new CacheManager();
	interceptor = new KavitaRequestInterceptor(this.stateManager);
	
	requestManager = App.createRequestManager({
		requestsPerSecond: 8,
		requestTimeout: 20000,
		interceptor: this.interceptor
	});

	async getSourceMenu(): Promise<DUISection> {
		return App.createDUISection({
			id: 'main',
			header: 'Source Settings',
			isHidden: false,
			rows: async () => [
				serverSettingsMenu(this.stateManager, this.interceptor)
			],
		});
	}

	async getMangaDetails(mangaId: string): Promise<SourceManga> {
		const detailsFunction = mangaId.startsWith('rl-') 
			? getReadingListDetails 
			: getSeriesDetails;
			
		return App.createSourceManga({
			id: mangaId,
			mangaInfo: App.createMangaInfo({
				...(await detailsFunction(mangaId, this.requestManager, this.stateManager))
			})
		});
	}

	async getChapters(mangaId: string): Promise<Chapter[]> {
		const kavitaAPI = await getKavitaAPI(this.stateManager);

		const chapters: any[] = [], specials: any[] = [];

		if(mangaId.startsWith('rl-'))
		{
			const request = App.createRequest({
				url: `${kavitaAPI.url}/ReadingList/items`,
				param: `?readingListId=${mangaId.replace('rl-', '')}`,
				method: 'GET'
			});

			const response = await this.requestManager.schedule(request, 1);
			const result = typeof response.data === 'string' ? JSON.parse(response.data) : response.data;

			for (const rlItem of result) {
				const progress: string = rlItem.pagesRead === 0 ? '' : rlItem.pagesTotal === rlItem.pagesRead ? '· Read' : `· Reading ${rlItem.pagesRead} page`;
				
				const item: any = {
					id: `${rlItem.chapterId}`,
					mangaId: mangaId,
					chapNum: rlItem.order + 1,
					name: `${rlItem.seriesName} #${rlItem.chapterNumber}`,
					time: new Date(rlItem.releaseDate),
					group: `${(rlItem.isSpecial ? 'Specials · ' : '')}${rlItem.pagesTotal} pages ${progress}`,
					_index: rlItem.order,
				};
				
				chapters.push(item);
			}
		} else {
			const request = App.createRequest({
				url: `${kavitaAPI.url}/Series/volumes`,
				param: `?seriesId=${mangaId}`,
				method: 'GET',
			});

			const response = await this.requestManager.schedule(request, 1);
			const result = typeof response.data === 'string' ? JSON.parse(response.data) : response.data;

			let i = 0;
			let j = 1;
			
			for (const volume of result) {
				for (const chapter of volume.chapters) {
					const name = chapter.number === chapter.range ? chapter.titleName ?? '' : `${chapter.range.replace(`${chapter.number}-`, '')}${chapter.titleName ? ` - ${chapter.titleName}` : ''}`;
					const title: string = chapter.range.endsWith('.epub') ? chapter.range.slice(0, -5) : chapter.range.slice(0, -4);
					const progress: string = chapter.pagesRead === 0 ? '' : chapter.pages === chapter.pagesRead ? '· Read' : `· Reading ${chapter.pagesRead} page`;
					
					const item: any = {
						id: `${chapter.id}`,
						mangaId: mangaId,
						chapNum: chapter.number === '-100000' ? 1 : (chapter.isSpecial ? j++ : parseFloat(chapter.number)),
						name: chapter.isSpecial ? title : name,
						time: new Date(chapter.releaseDate === '0001-01-01T00:00:00' ? chapter.created : chapter.releaseDate),
						volume: chapter.isSpecial ? 0 : volume.name === '-100000' ? 0 : parseFloat(volume.name) ,
						group: `${(chapter.isSpecial ? 'Specials · ' : '')}${chapter.pages} pages ${progress}`,
						_index: i++,

					};
					
					if (chapter.isSpecial) specials.push(item);
					else chapters.push(item);
				}
			}
		}

		chapters.sort(sortHelper);
		return chapters.concat(specials).map((item, index) => {
			return App.createChapter({
				...item,
				sortingIndex: index
			});
		});
	}

	async getChapterDetails(
		mangaId: string,
		chapterId: string
	): Promise<ChapterDetails> {
		const kavitaAPI = await getKavitaAPI(this.stateManager);

		const request = App.createRequest({
			url: `${kavitaAPI.url}/Series/chapter`,
			param: `?chapterId=${chapterId}`,
			method: 'GET',
		});

		const response = await this.requestManager.schedule(request, 1);
		const result = typeof response.data === 'string' ? JSON.parse(response.data) : response.data;

		const pages: string[] = [];
		for (let i = 0;i < result.pages;i++) {
			pages.push(`FAKE*/${i}?*REAL*${kavitaAPI.url}/Reader/image?chapterId=${chapterId}&page=${i}&apiKey=${encodeURIComponent(kavitaAPI.key)}&extractPdf=true`);
		}

		return App.createChapterDetails({
			id: chapterId,
			mangaId: mangaId,
			pages: pages
		});
	}

	async getSearchResults(
		searchQuery: SearchRequest,
		metadata: any
	): Promise<PagedResults> {
		return await searchRequest(searchQuery, metadata, this.requestManager, this.interceptor, this.stateManager, this.cacheManager);
	}

	async getSearchTags(): Promise<TagSection[]> {

		if (!(await this.interceptor.isServerAvailable())) {
			return [];
		}

		const kavitaAPI = await getKavitaAPI(this.stateManager);
		const { excludeUnsupportedLibrary } = await getOptions(this.stateManager);

		const includeLibraryIds: string[] = [];

		const libraryRequest = App.createRequest({
			url: `${kavitaAPI.url}/Library/libraries`,
			method: 'GET',
		});

		const libraryResponse = await this.requestManager.schedule(libraryRequest, 1);
		const libraryResult = JSON.parse(libraryResponse.data || '[]');

		for (const library of libraryResult) {
			if (excludeUnsupportedLibrary && (library.type === 2 || library.type === 4)) continue;
			includeLibraryIds.push(String(library.id));
		}
		
		if (!includeLibraryIds.length) return [];
		const tagNames: string[] = ['genres', 'people', 'tags'];
		const tagSections: any = [];

		const promises: Promise<void>[] = [];

		for (const tagName of tagNames) {
			const request = App.createRequest({
				url: `${kavitaAPI.url}/Metadata/${tagName}`,
				param: `?libraryIds=${includeLibraryIds.join(',')}`,
				method: 'GET',
			});

			promises.push(
				this.requestManager.schedule(request, 1).then((response) => {
					const result = JSON.parse(response.data || '[]');

					const names = new Set<string>();
					const tags: Tag[] = [];

					result.forEach(async (item: any) => {
						switch (tagName) {
							case 'people':
								if (!names.has(item.name)) {
									names.add(item.name);
									tags.push(App.createTag({id: `${tagName}-${item.id}`, label: item.name}))
								}
								break;
							default:
								tags.push(App.createTag({id: `${tagName}-${item.id}`, label: item.title}))
						}
					});

					tagSections[tagName] = App.createTagSection({
						id: tagName,
						label: tagName,
						tags: tags
					});
				})
			);
		}

		await Promise.all(promises);
		return tagNames.map((tag) => tagSections[tag]);
	}

	private async savedRequest(): Promise<ApiRequest> {
        const api = await getKavitaAPI(this.stateManager);
        return async (path, body) => {
            const make = () => App.createRequest({ url: `${api.url}${path}`, method: body === undefined ? 'GET' : 'POST', ...(body === undefined ? {} : { data: JSON.stringify(body) }) });
            let response = await this.requestManager.schedule(make(), 1);
            if (response.status === 401) { this.interceptor.clearAuthorizationString(); response = await this.requestManager.schedule(make(), 1); }
            return parseResponse(response.status, response.data, path);
        };
    }

    private savedTiles(rows: any[], api: { url: string; key: string }): PartialSourceManga[] {
        return rows.map(row => App.createPartialSourceManga({ mangaId: idOf(row), title: row.name ?? row.seriesName, image: coverUrl(api, idOf(row)), subtitle: undefined }));
    }

	async getHomePageSections(
		sectionCallback: (section: HomeSection) => void
	): Promise<void> {

		if (!(await this.interceptor.isServerAvailable())) {
			sectionCallback(
				App.createHomeSection({ 
					id: 'placeholder-id',
					title: 'Library',
					items: getServerUnavailableMangaTiles(),
					containsMoreItems: false,
					type: 'singleRowNormal'
				})
			);
			return;
		}

		const kavitaAPI = await getKavitaAPI(this.stateManager);
		const options = await getOptions(this.stateManager);
		const { showOnDeck, showRecentlyUpdated, showNewlyAdded, showReadingLists, excludeUnsupportedLibrary } = options;
		const pageSize = Math.max(1, Math.floor(options.pageSize / 2));

		const sections = [];

		if (showOnDeck) {
			sections.push(App.createHomeSection({
				id: 'ondeck',
				title: 'On Deck',
				containsMoreItems: false,
				type: 'singleRowNormal'
			}));
		}

		if (showRecentlyUpdated) {
			sections.push(App.createHomeSection({
				id: 'recentlyupdated',
				title: 'Recently Updated Series',
				containsMoreItems: false,
				type: 'singleRowNormal'
			}));
		}

		if (showNewlyAdded) {
			sections.push(App.createHomeSection({
				id: 'newlyadded',
				title: 'Newly Added Series',
				containsMoreItems: false,
				type: 'singleRowNormal'
			}));
		}

		if(showReadingLists){
			sections.push(App.createHomeSection({
				id:'readinglists',
				title: 'Reading Lists',
				containsMoreItems: false,
				type: 'singleRowNormal'
			}));
		}

		const request = App.createRequest({
			url: `${kavitaAPI.url}/Library/libraries`,
			method: 'GET',
		});

		const response = await this.requestManager.schedule(request, 1);
		const result = JSON.parse(response.data || '[]');

		const excludeLibraryIds: number[] = [];
		
		for (const library of result) {
			if (excludeUnsupportedLibrary && (library.type === 2 || library.type === 4)) {
				excludeLibraryIds.push(library.id);
				continue;
			}

			sections.push(App.createHomeSection({
				id: `${library.id}`,
				title: library.name,
				containsMoreItems: false,
				type: 'singleRowNormal'
			}));
		}

		const promises: Promise<void>[] = [];

		for (const section of sections) {
			sectionCallback(section);
		}

		for (const section of sections) {
			let apiPath: string, body: any = {}, id: string = 'id', title: string = 'name', isReadingList: boolean = false;
			switch (section.id) {
				case 'ondeck':
					apiPath = `${kavitaAPI.url}/Series/on-deck?PageNumber=1&PageSize=${pageSize}`;
					break;
				case 'recentlyupdated':
					apiPath = `${kavitaAPI.url}/Series/recently-updated-series`;
					id = 'seriesId', title = 'seriesName';
					break;
				case 'newlyadded':
					apiPath = `${kavitaAPI.url}/Series/recently-added-v2?PageNumber=1&PageSize=${pageSize}`;
					break;
				case 'readinglists':
					apiPath = `${kavitaAPI.url}/ReadingList/lists`;
					title = 'title';
					isReadingList = true;
					break;
				default:
					apiPath = `${kavitaAPI.url}/Series/v2?PageNumber=1&PageSize=${pageSize}`;
					body = {
						statements: [{ comparison: 0, field: 19, value: section.id }],
						combination: 1,
						sortOptions: { sortField: 1, isAscending: true },
						limitTo: 0
					};
					break;
			}
			
			const request = App.createRequest({
				url: apiPath,
				data: JSON.stringify(body),
				method: 'POST',
			});

			promises.push(
				this.requestManager.schedule(request, 1).then((response) => {
					const result = JSON.parse(response.data || '[]');
					this.cacheManager.setCachedData(JSON.stringify([kavitaAPI.key, reqeustToString(request)]), result);

					const tiles: PartialSourceManga[] = [];
					
					for (const series of result) {
						if (excludeUnsupportedLibrary && excludeLibraryIds.some(id => String(id) === String(series.libraryId))) continue;

						if (isReadingList) {
							tiles.push(App.createPartialSourceManga({
								title: series[title],
								image: coverUrl(kavitaAPI, `rl-${series[id]}`),
								mangaId: `rl-${series[id]}`,
								subtitle: undefined
							}));
						} else {
							tiles.push(App.createPartialSourceManga({
								title: series[title],
								image: coverUrl(kavitaAPI, String(series[id])),
								mangaId: `${series[id]}`,
								subtitle: undefined
							}));
						}
					}
					
					section.items = isReadingList || section.id === 'recentlyupdated' ? tiles.slice(0, pageSize) : tiles;
					if (isReadingList ? result.length > pageSize : result.length >= pageSize) section.containsMoreItems = true;
					sectionCallback(section);
				})
			);
		}

        if (options.showCollections || options.showSmartFilters) {
            promises.push((async () => {
                const request = await this.savedRequest();
                const saved = await savedSections(request, options);
                const excluded = new Set(excludeLibraryIds.map(String));
                await Promise.all(saved.map(async section => {
                    const result = await savedSectionPage(request, section.id, 0, options.pageSize, excluded, options);
                    if (result.items.length) sectionCallback(App.createHomeSection({ ...section, items: this.savedTiles(result.items, kavitaAPI).slice(0, pageSize), containsMoreItems: Boolean(result.metadata) || result.items.length > pageSize, type: 'singleRowNormal' }));
                }));
            })());
        }
		await Promise.all(promises);
	}

	async getViewMoreItems(
		homepageSectionId: string,
		metadata: any
	): Promise<PagedResults> {
		const kavitaAPI = await getKavitaAPI(this.stateManager);
		const options = await getOptions(this.stateManager);
        const { pageSize, excludeUnsupportedLibrary } = options;
        if (homepageSectionId.startsWith('collection-') || homepageSectionId.startsWith('smart-')) {
            const request = await this.savedRequest();
            const libraries = excludeUnsupportedLibrary ? await request('/Library/libraries') : [];
            const excluded = new Set<string>(libraries.filter(unsupported).map((row: any) => String(row.id)));
            const result = await savedSectionPage(request, homepageSectionId, metadata?.page ?? 0, pageSize, excluded, options);
            return App.createPagedResults({ results: this.savedTiles(result.items, kavitaAPI), metadata: result.metadata });
        }
		const excludeLibraryIds: number[] = [];
		const page: number = (metadata?.page ?? 0) + 1;

		let apiPath: string, body: any = {}, id: string = 'id', title: string = 'name', checkLibraryId = false, useBuiltInCache: boolean = false;
		switch (homepageSectionId) {
			case 'ondeck':
				apiPath = `${kavitaAPI.url}/Series/on-deck?PageNumber=${page}&PageSize=${pageSize}`;
				checkLibraryId = true;
				break;
			case 'readinglists':
				apiPath = `${kavitaAPI.url}/ReadingList/lists`;
				title = 'title';
				useBuiltInCache = true;
				break;
			case 'recentlyupdated':
				apiPath = `${kavitaAPI.url}/Series/recently-updated-series`;
				id = 'seriesId', title = 'seriesName';
				checkLibraryId = true;
				useBuiltInCache = true;
				break;
			case 'newlyadded':
				apiPath = `${kavitaAPI.url}/Series/recently-added-v2?PageNumber=${page}&PageSize=${pageSize}`;
				checkLibraryId = true;
				break;
			default:
				apiPath = `${kavitaAPI.url}/Series/v2?PageNumber=${page}&PageSize=${pageSize}`;
				body = {
					statements: [{ comparison: 0, field: 19, value: homepageSectionId }],
					combination: 1,
					sortOptions: { sortField: 1, isAscending: true },
					limitTo: 0
				};
				break;
		}

		const request = App.createRequest({
			url: apiPath,
			data: JSON.stringify(body),
			method: 'POST'
		});

		let result: any;
		if (useBuiltInCache) {
			result = this.cacheManager.getCachedData(JSON.stringify([kavitaAPI.key, reqeustToString(request)]));
		}

		if (result === undefined) {
			const response = await this.requestManager.schedule(request, 1);
			result = JSON.parse(response.data || '[]');
		}

		if (useBuiltInCache) {
			this.cacheManager.setCachedData(JSON.stringify([kavitaAPI.key, reqeustToString(request)]), result);
			result = result.slice((page - 1) * pageSize, page * pageSize);
		}

		if (checkLibraryId) {
			const libraryRequest = App.createRequest({
				url: `${kavitaAPI.url}/Library/libraries`,
				method: 'GET',
			});

			const libraryResponse = await this.requestManager.schedule(libraryRequest, 1);
			const libraryResult = JSON.parse(libraryResponse.data || '[]');

			for (const library of libraryResult) {
				if ((library.type === 2 || library.type === 4)) excludeLibraryIds.push(library.id);
			}
		}

		const tiles: PartialSourceManga[] = [];
		for (const series of result) {
			if (checkLibraryId && excludeUnsupportedLibrary && excludeLibraryIds.some(id => String(id) === String(series.libraryId))) continue;
			tiles.push(App.createPartialSourceManga({
				title: series[title],
				image: coverUrl(kavitaAPI, homepageSectionId === 'readinglists' ? `rl-${series[id]}` : String(series[id])),
				mangaId: homepageSectionId === 'readinglists' ? `rl-${series[id]}` : `${series[id]}`,
				subtitle: undefined
			}));
		}

		metadata = result.length < pageSize ? undefined : { page: page };
		return App.createPagedResults({
			results: tiles,
			metadata: metadata
		});
	}

	async getMangaProgress(mangaId: string): Promise<MangaProgress | undefined> {
		const kavitaAPI = await getKavitaAPI(this.stateManager);
		if (mangaId.startsWith('rl-')) {
			const response = await this.requestManager.schedule(App.createRequest({ url: `${kavitaAPI.url}/ReadingList/items`, param: `?readingListId=${mangaId.slice(3)}`, method: 'GET' }), 1);
			if (response.status < 200 || response.status >= 300) return undefined;
			const rows = JSON.parse(response.data || '[]').sort((a: any, b: any) => a.order - b.order);
			let lastReadChapterNumber = 0;
			let lastReadTime = new Date(0);
			for (const row of rows) {
				if (row.pagesTotal <= 0 || row.pagesRead !== row.pagesTotal) break;
				lastReadChapterNumber = row.order + 1;
				const time = new Date(row.lastReadingProgressUtc ?? 0);
				if (!isNaN(time.getTime())) lastReadTime = time;
			}
			return App.createMangaProgress({ mangaId, lastReadChapterNumber, lastReadVolumeNumber: 0, trackedListName: 'Kavita', lastReadTime });
		}
		const request = App.createRequest({
			url: `${kavitaAPI.url}/Series/volumes`,
			param: `?seriesId=${mangaId}`,
			method: 'GET',
		});

		const response = await this.requestManager.schedule(request, 1);
		const result = typeof response.data === 'string' ? JSON.parse(response.data) : response.data;

		const chapters: any[] = [];

		let i = 0;
		for (const volume of result) {
			for (const chapter of volume.chapters) {
				const item: any = {
					chapNum: parseFloat(chapter.number),
					volume: volume.number,
					time: new Date(chapter.lastReadingProgressUtc),
					read: chapter.pages > 0 && chapter.pagesRead === chapter.pages,
					_index: i++,
				};
				
				if (!chapter.isSpecial) chapters.push(item);
			}
		}

		chapters.sort(sortHelper);

		let lastReadChapterNumber = 0;
		let lastReadVolumeNumber = 0;
		let lastReadTime = new Date(0);

		for (const chapter of chapters) {
			if (chapter.read) {
				lastReadChapterNumber = chapter.chapNum;
				lastReadVolumeNumber = chapter.volume;
				lastReadTime = chapter.time;
			} else {
				break;
			}
		}
		
		return App.createMangaProgress({
			mangaId: mangaId,
			lastReadChapterNumber: lastReadChapterNumber,
			lastReadVolumeNumber: lastReadVolumeNumber,
			trackedListName: 'Kavita',
			lastReadTime: lastReadTime
		});
	}

	async getMangaProgressManagementForm(mangaId: string): Promise<DUIForm> {
		if (mangaId.startsWith('rl-')) return App.createDUIForm({ sections: async () => [], onSubmit: async () => {} });
		return App.createDUIForm({
			sections: async () => {
				const kavitaAPI = await getKavitaAPI(this.stateManager);

				const request = App.createRequest({
					url: `${kavitaAPI.url}/Series/${mangaId}`,
					method: 'GET',
				});
				const response = await this.requestManager.schedule(request, 1);
				const result = JSON.parse(response?.data || '{}');

				return [
					App.createDUISection({
						id: 'seriesInfo',
						header: 'Info',
						isHidden: false,
						rows: async () => [
							App.createDUILabel({
								id: 'seriesId',
								label: 'SeriesID',
								value: mangaId
							}),
							App.createDUILabel({
								id: 'libraryId',
								label: 'LibraryID',
								value: `${result.libraryId}`
							}),
							App.createDUILabel({
								id: 'pagesRead',
								label: 'Pages Read',
								value: `${result.pagesRead} / ${result.pages}`
							})
						]
					}),
					App.createDUISection({
						id: 'userReview',
						header: 'Rating & Review',
						isHidden: false,
						rows: async () => [
							App.createDUIStepper({
								id: 'rating',
								label: 'Rating',
								value: result.userRating ?? 0,
								min: 0,
								max: 5,
								step: 1
							}),
							App.createDUIInputField({
								id: 'review',
								label: '',
								value: result.userReview ?? '',
							})
						]
					})
				]
			},
			onSubmit: async (values) => {
				const kavitaAPI = await getKavitaAPI(this.stateManager);

				await this.requestManager.schedule(App.createRequest({
                    url: `${kavitaAPI.url}/Series/update-rating`,
					data: JSON.stringify({seriesId: mangaId, userRating: values.rating, userReview: values.review}),
                    method: 'POST'
                }), 1);
			}
		});
	}

	async processChapterReadActionQueue(actionQueue: TrackerActionQueue): Promise<void> {
		const chapterReadActions = await actionQueue.queuedChapterReadActions();
		const kavitaAPI = await getKavitaAPI(this.stateManager);

		for (const readAction of chapterReadActions) {
			if (!(await this.interceptor.isServerAvailable())) {
				await actionQueue.retryChapterReadAction(readAction);
				continue;
			}

			try {
				const chapterRequest = App.createRequest({
					url: `${kavitaAPI.url}/Reader/chapter-info`,
					param: `?chapterId=${readAction.sourceChapterId}`,
					method: 'GET',
				});

				const chapterResponse = await this.requestManager.schedule(chapterRequest, 1);
				if (chapterResponse.status < 200 || chapterResponse.status >= 300) throw new Error('Could not retrieve chapter.');
				const chapterResult = JSON.parse(chapterResponse?.data || '{}');

				const progressRequest = App.createRequest({
					url: `${kavitaAPI.url}/Reader/progress`,
					data: JSON.stringify({
						volumeId: chapterResult.volumeId,
						chapterId: parseInt(readAction.sourceChapterId),
						pageNum: chapterResult.pages,
						seriesId: chapterResult.seriesId,
						libraryId: chapterResult.libraryId
					}),
					method: 'POST',
				});

				const progressResponse = await this.requestManager.schedule(progressRequest, 1);

				if(progressResponse.status >= 200 && progressResponse.status < 300) {
					await actionQueue.discardChapterReadAction(readAction);
				} else {
					await actionQueue.retryChapterReadAction(readAction);
				}
			} catch(error) {
				await actionQueue.retryChapterReadAction(readAction);
			}
		}
	}
}
