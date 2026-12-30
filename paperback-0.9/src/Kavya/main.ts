import { DiscoverSectionType, type ExtensionImpl, type Chapter, type ChapterDetails, type SourceManga, type MangaInfo, type SearchQuery, type SearchResultItem, type DiscoverSection, type DiscoverSectionItem, type PagedResults, type MangaProgress, type TrackedMangaChapterReadAction, type ChapterReadActionQueueProcessingResult, type Form, type TagSection, type ManagedCollection, type ManagedCollectionItems, type ManagedCollectionChange, type ManagedCollectionChangeFailure } from '@paperback/types';
import pbconfig from './pbconfig';
import { Client, option, pageSize, server, apiKey, type ChapterProgressDisplay } from './client';
import { SettingsForm, SearchForm, ProgressForm, ReadingListProgressForm, type Filters, type TagGroup } from './forms';
import { findSeries, idOf, filterBody, pageResults, personTag, unsupported } from '../../../src/Kavya/SearchCore';

type Page = { page: number };
type Row = { libraryType?: number; bookTitle?: string; bookNumber?: number; format?: ReaderFormat; lastReadTime?: Date; id: string; number: number; volume: number; title: string; time: Date; group: string; special: boolean; read: boolean; seriesId: number; volumeId: number; pages: number; pagesRead: unknown; order: number };
const progressDate = (value: unknown): Date | undefined => {
    if (typeof value !== 'string' || !value || value.startsWith('0001-')) return undefined;
    const date = new Date(value);
    return Number.isFinite(date.getTime()) ? date : undefined;
};
type ReaderFormat = 'epub' | 'pdf' | 'images';
const readerFormat = (format: unknown, filename?: unknown): ReaderFormat | undefined => {
    const name = typeof filename === 'string' ? filename.toLowerCase() : '';
    if (name === 'epub' || name.endsWith('.epub')) return 'epub';
    if (name === 'pdf' || name.endsWith('.pdf')) return 'pdf';
    const value = String(format ?? '').toLowerCase();
    if (value === '3' || value === 'epub') return 'epub';
    if (value === '4' || value === 'pdf') return 'pdf';
    if (['0', '1', 'image', 'archive'].includes(value)) return 'images';
    if (/(?:^|\.)(cbz|cbr|cb7|cbt|zip|rar|7z|jpg|jpeg|png|webp|gif|avif|bmp|tiff?)$/.test(name)) return 'images';
    return undefined;
};
const chapterFormat = (row: any): ReaderFormat | undefined => {
    const files: any[] = Array.isArray(row?.files) ? row.files : [];
    const formats = files.map(file => readerFormat(undefined, file.extension) ?? readerFormat(undefined, file.filePath) ?? readerFormat(file.format));
    return formats.find(value => value === 'epub' || value === 'pdf') ?? readerFormat(row?.format) ?? formats.find(value => value === 'images');
};
const completed = (read: unknown, total: unknown): boolean => Number(total) > 0 && Number(read) === Number(total);
const chapterProgressLabel = (read: unknown, total: unknown, book = false): string => {
    const count = (value: unknown) => typeof value === 'number' || (typeof value === 'string' && value.trim()) ? Number(value) : NaN;
    const pages = count(total), progress = count(read);
    if (!Number.isSafeInteger(pages) || pages <= 0 || !Number.isSafeInteger(progress) || progress < 0 || progress > pages) return 'Kavita: Unknown';
    if (progress === 0) return 'Kavita: Unread';
    if (progress === pages) return 'Kavita: Read';
    return book ? `Kavita: Reading ${Math.max(1, Math.min(99, Math.floor(progress / pages * 100)))}%` : `Kavita: Reading ${progress}/${pages}`;
};
const bookName = (...values: unknown[]): string | undefined => {
    for (const value of values) {
        if (typeof value !== 'string') continue;
        const title = value.trim().replace(/\.epub$/i, '');
        if (title && !/^-?\d+(?:\.\d+)?$/.test(title) && !/^(?:chapter|volume|book)\s+-?\d+(?:\.\d+)?$/i.test(title)) return title;
    }
    return undefined;
};
const isBook = (row: Row, source: SourceManga) => row.format === 'epub' || (!row.format && source.mangaInfo.contentType === 'novel');
const libraryType = (value: unknown): number | undefined => {
    if (value == null || value === '') return undefined;
    const type = Number(value);
    return Number.isInteger(type) && type >= 0 && type <= 5 ? type : undefined;
};
const bookKind = (type?: number): string | undefined => type === 2 ? 'Book' : type === 4 ? 'Light Novel' : undefined;
const rowBookKind = (row: Row, source: SourceManga) => row.libraryType !== undefined ? bookKind(row.libraryType) : source.mangaInfo.additionalInfo?.['Library Type'];
const bookNumbers = (rows: Row[], source: SourceManga): Map<string, number> => {
    if (!rows.length || !rows.every(row => isBook(row, source))) return new Map();
    const list = source.mangaId.startsWith('rl-');
    const candidates = rows.map(row => list ? row.number : row.special ? row.number : row.bookNumber ?? (row.volume > 0 ? row.volume : row.number > 0 ? row.number : 1));
    if (candidates.some(n => !Number.isFinite(n) || n < 0) || new Set(candidates).size !== rows.length || new Set(rows.map(row => row.id)).size !== rows.length) return new Map();
    return new Map(rows.map((row, i) => [row.id, candidates[i]!]));
};
const positiveId = (value: unknown): number | undefined => {
    if (!/^\d+$/.test(String(value ?? ''))) return undefined;
    const id = Number(value);
    return Number.isSafeInteger(id) && id > 0 && id <= 2147483647 ? id : undefined;
};
const collectionId = (id: string): number | undefined => id.startsWith('collection-') ? positiveId(id.slice(11)) : undefined;
const titleKey = (value: unknown) => String(value ?? '').normalize('NFKC').trim().toLowerCase();
const collectionRows = (value: unknown): any[] => {
    if (!Array.isArray(value)) throw new Error('Kavita returned an invalid collections response.');
    return value;
};
const statuses = ['Ongoing', 'Hiatus', 'Completed', 'Cancelled', 'Ended'];
export class KavyaExtension implements ExtensionImpl<typeof pbconfig> {
    private client = new Client();
    private searchCache?: { key: string; rows: any[]; time: number };
    async initialise(): Promise<void> {}
    async getSettingsForm(): Promise<Form> { return new SettingsForm(); }
    private async excluded(): Promise<Set<string>> { return new Set(option('excludeUnsupportedLibrary') ? (await this.client.request('/Library/libraries')).filter(unsupported).map((row: any) => String(row.id)) : []); }
    private tile(row: any, list = false): Pick<SearchResultItem, 'mangaId' | 'title' | 'imageUrl' | 'contentRating'> {
        const id = list ? `rl-${row.id}` : idOf(row);
        return { mangaId: id, title: list ? row.title : row.name ?? row.seriesName, imageUrl: this.client.cover(id), contentRating: pbconfig.contentRating };
    }
    private async tagGroups(): Promise<TagGroup[]> {
        const libraries = (await this.client.request('/Library/libraries')).filter((row: any) => !option('excludeUnsupportedLibrary') || !unsupported(row));
        const ids = libraries.map((row: any) => row.id).join(',');
        const groups: TagGroup[] = await Promise.all(['genres', 'people', 'tags'].map(async id => {
            const rows = ids ? await this.client.request(`/Metadata/${id}?libraryIds=${ids}`) : [];
            const tags = new Map<string, { id: string; label: string }>();
            for (const row of rows) { const tag = id === 'people' ? personTag(row) : { id: `${id}-${row.id}`, label: row.title }; tags.set(id === 'people' ? tag.label : tag.id, tag); }
            return { id, title: id[0]!.toUpperCase() + id.slice(1), tags: [...tags.values()] };
        }));
        return groups;
    }
    async getSearchTags(): Promise<TagSection[]> {
        return (await this.tagGroups()).map(group => ({ id: group.id, title: group.title, tags: group.tags.map(tag => ({ id: tag.id, title: tag.label })) }));
    }
    async getAdvancedSearchForm(query: SearchQuery<Filters>): Promise<SearchForm> {
        return new SearchForm(await this.tagGroups(), query.metadata);
    }
    async getSearchResults(query: SearchQuery<Filters>, metadata?: Page): Promise<PagedResults<SearchResultItem>> {
        const page = Number.isSafeInteger(metadata?.page) && metadata!.page >= 0 ? metadata!.page : 0;
        const title = (query.title ?? '').trim();
        const tags = query.metadata?.tags ?? [];
        const size = pageSize();
        if (!title && !tags.length) {
            const libraries = (await this.client.request('/Library/libraries')).filter((row: any) => !option('excludeUnsupportedLibrary') || !unsupported(row));
            if (!libraries.length) return { items: [] };
            const ids = new Set<string>(libraries.map((row: any) => String(row.id)));
            const rows = await this.client.request(`/Series/v2?PageNumber=${page + 1}&PageSize=${size}`, filterBody([...ids].map(value => ({ field: 19, comparison: 0, value })), 0));
            const items = rows.filter((row: any) => ids.has(String(row.libraryId))).map((row: any) => this.tile(row));
            return rows.length >= size ? { items, metadata: { page: page + 1 } } : { items };
        }
        const key = JSON.stringify([server(), apiKey(), option('excludeUnsupportedLibrary'), option('enableRecursiveSearch'), size, title, tags]);
        if (!page || this.searchCache?.key !== key || Date.now() - this.searchCache.time > 180000) this.searchCache = { key, rows: await findSeries(this.client.request, { title, includedTags: tags }, option('enableRecursiveSearch'), await this.excluded(), true), time: Date.now() };
        const result = pageResults(this.searchCache.rows, page, size);
        const items = result.items.map(row => this.tile(row));
        return result.metadata ? { items, metadata: result.metadata } : { items };
    }
    private async collections(ownedOnly = false): Promise<any[]> {
        const rows = collectionRows(await this.client.request(`/Collection?ownedOnly=${ownedOnly}`));
        if (rows.some(row => !positiveId(row?.id) || typeof row.title !== 'string' || !row.title.trim())) throw new Error('Kavita returned an invalid collection.');
        return [...new Map(rows.map(row => [Number(row.id), row])).values()];
    }
    async getManagedCollections(): Promise<ManagedCollection[]> {
        if (!option('enableManagedCollections')) return [];
        const rows = await this.collections();
        return rows.map(row => ({ id: `collection-${row.id}`, title: row.title }));
    }
    private async collectionSeries(id: number): Promise<any[]> {
        const seen = new Map<number, any>();
        const size = pageSize();
        for (let page = 1; ; page++) {
            const rows = collectionRows(await this.client.request(`/Series/v2?PageNumber=${page}&PageSize=${size}`, filterBody([{ field: 7, comparison: 5, value: String(id) }])));
            if (!rows.length) break;
            const before = seen.size;
            for (const row of rows) {
                const seriesId = positiveId(row?.seriesId ?? row?.id);
                if (!seriesId || !positiveId(row?.libraryId)) throw new Error('Kavita returned an invalid collection member.');
                seen.set(seriesId, row);
            }
            if (seen.size === before) throw new Error('Kavita repeated a collection results page.');
        }
        return [...seen.values()];
    }
    async getManagedCollectionItems(collections: ManagedCollection[]): Promise<ManagedCollectionItems[]> {
        if (!option('enableManagedCollections') || !collections.length) return [];
        const [available, excluded] = await Promise.all([this.collections(), this.excluded()]);
        const ids = new Set(available.map(row => Number(row.id)));
        const manga = new Map<string, SourceManga>();
        const results: ManagedCollectionItems[] = [];
        for (const collection of collections) {
            const id = collectionId(collection.id);
            if (!id || !ids.has(id)) throw new Error(`Collection ${collection.title} is no longer available. Refresh collections in Paperback.`);
            const rows = (await this.collectionSeries(id)).filter(row => !excluded.has(String(row.libraryId)));
            const items: SourceManga[] = [];
            for (const row of rows) {
                const mangaId = idOf(row);
                let item = manga.get(mangaId);
                if (!item) {
                    const format = readerFormat(row.format ?? row.seriesFormat);
                    const contentType = format ? format === 'epub' ? 'novel' : 'comic' : await this.contentType(mangaId, row);
                    const primaryTitle = row.name ?? row.seriesName;
                    if (typeof primaryTitle !== 'string' || !primaryTitle.trim()) throw new Error('Kavita returned a collection member without a title.');
                    item = { mangaId, mangaInfo: { contentType, primaryTitle, secondaryTitles: [], thumbnailUrl: this.client.cover(mangaId), synopsis: String(row.summary ?? '').replace(/<[^>]+>/g, ''), contentRating: pbconfig.contentRating } };
                    manga.set(mangaId, item);
                }
                items.push(item);
            }
            results.push({ collectionId: collection.id, items });
        }
        return results;
    }
    private async writableCollection(collection: ManagedCollection, owned: Map<number, any>): Promise<any> {
        const id = collectionId(collection.id);
        if (!id || !owned.has(id)) throw new Error('This collection is not owned by your Kavita account.');
        const tag = await this.client.request(`/Collection/single?collectionId=${id}`);
        if (positiveId(tag?.id) !== id || titleKey(tag.title) !== titleKey(collection.title)) throw new Error('The collection has changed. Refresh collections and try again.');
        if ((tag.source != null && Number(tag.source) !== 0) || tag.sourceUrl || tag.isSmart || tag.isReadOnly || tag.readOnly) throw new Error('This collection is managed externally or is read-only.');
        return tag;
    }
    async applyManagedCollectionChanges(changes: ManagedCollectionChange[]): Promise<ManagedCollectionChangeFailure[]> {
        const failures: ManagedCollectionChangeFailure[] = [];
        for (const change of changes) {
            let added = false;
            try {
                if (!option('enableManagedCollections')) throw new Error('Managed Collections are disabled in Kavya settings.');
                if (!['add', 'remove', 'move'].includes(change.type)) throw new Error('Unsupported collection change.');
                const seriesId = positiveId(change.sourceManga.mangaId);
                if (!seriesId) throw new Error('Only Kavita series can be added to Kavita collections.');
                const [ownedRows, series, memberships, excluded] = await Promise.all([
                    this.collections(true), this.client.request(`/Series/${seriesId}`), this.client.request(`/Collection/all-series?seriesId=${seriesId}&ownedOnly=false`), this.excluded(),
                ]);
                const titles = [series?.name, series?.originalName, series?.localizedName, series?.sortName].filter(value => typeof value === 'string' && value.trim()).map(titleKey);
                if (positiveId(series?.id ?? series?.seriesId) !== seriesId || !titles.includes(titleKey(change.sourceManga.mangaInfo.primaryTitle))) throw new Error('The title does not match this Kavita series.');
                if (excluded.has(String(series.libraryId))) throw new Error('The series is in an excluded library.');
                const owned = new Map<number, any>(ownedRows.map(row => [Number(row.id), row]));
                const memberOf = new Set(collectionRows(memberships).map(row => Number(row.id)));
                const from = change.type !== 'add' ? await this.writableCollection(change.from, owned) : undefined;
                const to = change.type !== 'remove' ? await this.writableCollection(change.to, owned) : undefined;
                if (from && to && Number(from.id) === Number(to.id)) continue;
                const remove = from && memberOf.has(Number(from.id));
                const add = to && !memberOf.has(Number(to.id));
                if (remove && (!Number.isSafeInteger(Number(from.itemCount)) || Number(from.itemCount) <= 1)) throw new Error('Removing the last member could delete the Kavita collection. Manage that removal in Kavita.');
                if (add) {
                    const result = await this.client.request('/Collection/update-for-series', { collectionTagId: Number(to.id), collectionTagTitle: to.title, seriesIds: [seriesId] });
                    if (result === false) throw new Error('Kavita rejected the collection addition.');
                    added = true;
                    const current = collectionRows(await this.client.request(`/Collection/all-series?seriesId=${seriesId}&ownedOnly=false`));
                    if (!current.some(row => Number(row.id) === Number(to.id))) {
                        added = false;
                        throw new Error('Kavita did not confirm the destination membership.');
                    }
                }
                if (remove) {
                    const result = await this.client.request('/Collection/update-series', { tag: from, seriesIdsToRemove: [seriesId] });
                    if (result === false) throw new Error('Kavita rejected the collection removal.');
                    const current = collectionRows(await this.client.request(`/Collection/all-series?seriesId=${seriesId}&ownedOnly=false`));
                    if (current.some(row => Number(row.id) === Number(from.id))) throw new Error('Kavita did not confirm the collection removal.');
                }
            } catch (error) {
                failures.push({ changeId: change.id, reason: `${added ? 'Added to the destination, but removal failed. ' : ''}${error instanceof Error ? error.message : String(error)}` });
            }
        }
        return failures;
    }
    private async smartFilters(): Promise<any[]> {
        const rows = await this.client.request('/Filter');
        if (!Array.isArray(rows)) throw new Error('Kavita returned an invalid Smart Filters response.');
        return rows.filter(row => row.id != null && typeof row.name === 'string' && typeof row.filter === 'string' && (row.entityType == null || Number(row.entityType) === 0));
    }
    async getDiscoverSections(): Promise<DiscoverSection[]> {
        const sections: DiscoverSection[] = [];
        const add = (id: string, title: string) => sections.push({ id, title, type: DiscoverSectionType.simpleCarousel });
        if (option('showOnDeck')) add('ondeck', 'On Deck');
        if (option('showRecentlyUpdated')) add('recentlyupdated', 'Recently Updated Series');
        if (option('showNewlyAdded')) add('newlyadded', 'Newly Added Series');
        if (option('showReadingLists')) add('readinglists', 'Reading Lists');
        for (const row of await this.client.request('/Library/libraries')) if (!option('excludeUnsupportedLibrary') || !unsupported(row)) add(String(row.id), row.name);
        if (option('showCollections')) {
            const collections = await this.collections().catch(error => {
                if (/HTTP (404|405) for \/Collection\b/.test(String(error))) return [];
                throw error;
            });
            for (const collection of collections) add(`collection-${collection.id}`, collection.title);
        }
        if (option('showSmartFilters')) {
            const filters = await this.smartFilters().catch(error => {
                if (/HTTP (404|405) for \/Filter\b/.test(String(error))) return [];
                throw error;
            });
            for (const filter of filters) add(`smart-${filter.id}`, filter.name);
        }
        return sections;
    }
    async getDiscoverSectionItems(section: DiscoverSection, metadata?: Page): Promise<PagedResults<DiscoverSectionItem>> {
        const page = metadata?.page ?? 0, size = pageSize(), suffix = `?PageNumber=${page + 1}&PageSize=${size}`;
        const list = section.id === 'readinglists', local = list || section.id === 'recentlyupdated';
        let rows: any[];
        if (section.id.startsWith('collection-')) {
            const id = collectionId(section.id);
            if (!option('showCollections') || !id) return { items: [] };
            const excluded = await this.excluded();
            const body = filterBody([{ field: 7, comparison: 5, value: String(id) }]);
            let current = Number.isSafeInteger(page) && page >= 0 ? page : 0;
            const seen = new Set<string>();
            while (true) {
                rows = collectionRows(await this.client.request(`/Series/v2?PageNumber=${current + 1}&PageSize=${size}`, body));
                const items: DiscoverSectionItem[] = [];
                const before = seen.size;
                for (const row of rows) {
                    const seriesId = positiveId(row?.seriesId ?? row?.id);
                    if (!seriesId || !positiveId(row?.libraryId)) throw new Error('Kavita returned an invalid collection member.');
                    const key = String(seriesId);
                    if (seen.has(key)) continue;
                    seen.add(key);
                    if (!excluded.has(String(row.libraryId))) items.push({ ...this.tile(row), type: 'simpleCarouselItem' });
                }
                if (rows.length && seen.size === before) throw new Error('Kavita repeated a collection results page.');
                if (rows.length < size) return { items };
                current++;
                if (items.length) return { items, metadata: { page: current } };
            }
        }
        if (section.id.startsWith('smart-')) {
            if (!option('showSmartFilters')) return { items: [] };
            const filter = (await this.smartFilters()).find(row => String(row.id) === section.id.slice(6));
            if (!filter) return { items: [] };
            const body = await this.client.request('/Filter/decode', { encodedFilter: filter.filter });
            if (!body || !Array.isArray(body.statements) || (body.entityType != null && Number(body.entityType) !== 0)) throw new Error('Kavita returned an invalid series Smart Filter.');
            const excluded = await this.excluded();
            const limit = Number(body.limitTo) || 0;
            let current = page, consumed = 0;
            const items: DiscoverSectionItem[] = [];
            // Skip entirely excluded pages without dropping valid later results.
            while (true) {
                if (limit > 0 && current * size >= limit) return { items };
                rows = await this.client.request(`/Series/v2?PageNumber=${current + 1}&PageSize=${size}`, body);
                if (!Array.isArray(rows)) throw new Error('Kavita returned invalid Smart Filter results.');
                const count = rows.length;
                if (limit > 0) rows = rows.slice(0, Math.max(0, limit - current * size));
                for (const row of rows) if (!excluded.has(String(row.libraryId))) items.push({ ...this.tile(row), type: 'simpleCarouselItem' });
                const more = count >= size && (limit <= 0 || (current + 1) * size < limit);
                if (!more) return { items };
                current++;
                if (items.length || ++consumed >= 10) return { items, metadata: { page: current } };
            }
        }
        switch (section.id) {
            case 'readinglists': rows = await this.client.request('/ReadingList/lists', {}); break;
            case 'recentlyupdated': rows = await this.client.request('/Series/recently-updated-series', {}); break;
            case 'ondeck': rows = await this.client.request('/Series/on-deck' + suffix, {}); break;
            case 'newlyadded': rows = await this.client.request('/Series/recently-added-v2' + suffix, {}); break;
            default: rows = await this.client.request('/Series/v2' + suffix, filterBody([{ field: 19, comparison: 0, value: section.id }]));
        }
        const excluded = list ? new Set<string>() : await this.excluded();
        const rawCount = rows.length;
        rows = rows.filter(row => !excluded.has(String(row.libraryId)));
        const result = local ? pageResults(rows, page, size) : { items: rows, metadata: rawCount >= size ? { page: page + 1 } : undefined };
        const items = result.items.map(row => ({ ...this.tile(row, list), type: 'simpleCarouselItem' as const }));
        return result.metadata ? { items, metadata: result.metadata } : { items };
    }
    async getMangaDetails(mangaId: string): Promise<SourceManga> {
        const list = mangaId.startsWith('rl-'), id = encodeURIComponent(list ? mangaId.slice(3) : mangaId);
        const [series, meta] = await Promise.all(list ? [this.client.request(`/ReadingList?readingListId=${id}`), this.client.request(`/ReadingList/all-people?readingListId=${id}`)] : [this.client.request(`/Series/${id}`), this.client.request(`/Series/metadata?seriesId=${id}`)]);
        const group = (category: string) => ({ id: category, title: category, tags: (meta?.[category] ?? []).map((tag: any) => ({ id: `${category}-${tag.id}`, title: tag.title })) });
        const contentType = await this.contentType(mangaId, series);
        const mangaInfo: MangaInfo = { contentType, primaryTitle: list ? series.title : series.name, secondaryTitles: [], thumbnailUrl: this.client.cover(mangaId), synopsis: (meta?.summary ?? '').replace(/<[^>]+>/g, ''), author: (meta?.writers ?? []).map((p: any) => p.name).join(', '), artist: (meta?.pencillers ?? []).map((p: any) => p.name).join(', '), status: statuses[meta?.publicationStatus] ?? 'Unknown', rating: series.userRating, contentRating: pbconfig.contentRating, tagGroups: list ? [] : [group('genres'), group('tags')] };
        if (!list && contentType === 'novel') {
            const kind = bookKind(await this.seriesLibraryType(series).catch(() => undefined));
            if (kind) mangaInfo.additionalInfo = { ...mangaInfo.additionalInfo, 'Library Type': kind };
        }
        return { mangaId, mangaInfo }; 
    }
    private async contentType(id: string, series?: any, rows?: Row[]): Promise<NonNullable<MangaInfo['contentType']>> {
        if (id.startsWith('rl-')) {
            const items = rows ?? await this.chapters(id);
            return items.length && items.every(row => row.format === 'epub') ? 'novel' : 'comic';
        }
        const rowFormats = rows?.map(row => row.format).filter(Boolean) ?? [];
        if (rowFormats.length && rowFormats.every(value => value === 'epub')) return 'novel';
        const details = series ?? await this.client.request(`/Series/${encodeURIComponent(id)}`);
        const format = readerFormat(details?.format ?? details?.seriesFormat);
        if (format === 'epub') return 'novel';
        if (format) return 'comic';
        const items = rows ?? await this.chapters(id);
        const known = items.map(row => row.format).filter(Boolean);
        if (known.length) return known.every(value => value === 'epub') ? 'novel' : 'comic';
        if (items.length) {
            const chapter = await this.client.request(`/Series/chapter?chapterId=${encodeURIComponent(items[0]!.id)}`);
            const detected = chapterFormat(chapter);
            if (detected) return detected === 'epub' ? 'novel' : 'comic';
        }
        const library = details?.libraryType == null ? (await this.client.request('/Library/libraries')).find((row: any) => String(row.id) === String(details?.libraryId)) : { type: details.libraryType };
        return library && unsupported(library) ? 'novel' : 'comic';
    }
    private async seriesLibraryType(series: any): Promise<number | undefined> {
        const direct = libraryType(series?.libraryType);
        if (direct !== undefined) return direct;
        if (!positiveId(series?.libraryId)) return undefined;
        const libraries = await this.client.request('/Library/libraries');
        return libraryType(libraries.find((row: any) => String(row.id) === String(series.libraryId))?.type);
    }
    private async refreshedSource(sourceManga: SourceManga, rows: Row[]): Promise<SourceManga> {
        const contentType = await this.contentType(sourceManga.mangaId, undefined, rows).catch(() => sourceManga.mangaInfo.contentType ?? 'comic');
        const additionalInfo = { ...sourceManga.mangaInfo.additionalInfo };
        if (contentType === 'novel' && !sourceManga.mangaId.startsWith('rl-')) {
            try {
                const type = await this.seriesLibraryType(await this.client.request(`/Series/${encodeURIComponent(sourceManga.mangaId)}`));
                const kind = bookKind(type);
                if (kind) additionalInfo['Library Type'] = kind;
                else if (type !== undefined) delete additionalInfo['Library Type'];
            } catch {}
        }
        return { ...sourceManga, mangaInfo: { ...sourceManga.mangaInfo, contentType, contentRating: pbconfig.contentRating, thumbnailUrl: this.client.cover(sourceManga.mangaId), ...(Object.keys(additionalInfo).length || sourceManga.mangaInfo.additionalInfo ? { additionalInfo } : {}) } };
    }
    private async chapters(id: string): Promise<Row[]> {
        if (id.startsWith('rl-')) {
            const items = await this.client.request(`/ReadingList/items?readingListId=${encodeURIComponent(id.slice(3))}`);
            return items.map((r: any) => {
                const format = chapterFormat(r.chapter) ?? readerFormat(r.seriesFormat);
                const pages = r.chapter?.pages ?? r.pagesTotal, pagesRead = r.pagesRead ?? r.chapter?.pagesRead;
                const volume = Number(r.volume?.minNumber ?? r.volume?.name ?? r.volumeNumber);
                const number = Number(r.chapter?.minNumber ?? r.chapterNumber);
                return { id: String(r.chapterId), libraryType: libraryType(r.libraryType), format, bookTitle: bookName(r.chapter?.titleName, r.chapterTitleName, r.title, r.seriesName), bookNumber: volume > 0 ? volume : number > 0 ? number : undefined, lastReadTime: progressDate(r.lastReadingProgressUtc ?? r.chapter?.lastReadingProgressUtc ?? r.lastReadingProgress), number: r.order + 1, volume: 0, title: `${r.seriesName} #${r.chapterNumber ?? r.chapter?.range ?? ''}`, time: new Date(r.releaseDate ?? r.chapter?.releaseDate), group: `${(r.chapter?.isSpecial ?? r.isSpecial) ? 'Specials · ' : ''}${pages} pages${pagesRead === 0 ? '' : completed(pagesRead, pages) ? ' · Read' : ` · Reading ${pagesRead} page`}`, special: false, read: completed(pagesRead, pages), seriesId: r.seriesId, volumeId: r.volumeId, pages, pagesRead, order: r.order };
            }).sort((a: Row, b: Row) => a.order - b.order);
        }
        const volumes = await this.client.request(`/Series/volumes?seriesId=${encodeURIComponent(id)}`);
        const rows: Row[] = []; let special = 0;
        for (const v of volumes) for (const c of v.chapters ?? []) {
            const isSpecial = Boolean(c.isSpecial), number = String(c.number ?? c.minNumber) === '-100000' ? 1 : isSpecial ? ++special : Number(c.number ?? c.minNumber), volume = isSpecial || v.name === '-100000' ? 0 : Number(v.name ?? v.number);
            const range = String(c.range ?? ''), chapterNumber = String(c.number ?? c.minNumber ?? '');
            const title = isSpecial ? range.replace(/\.(epub|cbz|cbr|zip|pdf)$/i, '') : chapterNumber === range ? c.titleName ?? '' : `${range.replace(`${chapterNumber}-`, '')}${c.titleName ? ` - ${c.titleName}` : ''}`;
            rows.push({ id: String(c.id), format: chapterFormat(c), bookTitle: bookName(c.titleName, isSpecial ? range : undefined, c.title), bookNumber: !isSpecial && Number(v.minNumber ?? volume) > 0 ? Number(v.minNumber ?? volume) : !isSpecial && number > 0 ? number : undefined, lastReadTime: progressDate(c.lastReadingProgressUtc ?? c.lastReadingProgress), number: Number.isFinite(number) ? number : 0, volume: Number.isFinite(volume) ? volume : 0, title, time: new Date(c.releaseDate?.startsWith('0001-') ? c.created : c.releaseDate), group: `${isSpecial ? 'Specials · ' : ''}${c.pages} pages${c.pagesRead === 0 ? '' : completed(c.pagesRead, c.pages) ? ' · Read' : ` · Reading ${c.pagesRead} page`}`, special: isSpecial, read: completed(c.pagesRead, c.pages), seriesId: Number(id), volumeId: v.id, pages: c.pages, pagesRead: c.pagesRead, order: rows.length });
        }
        return rows.sort((a, b) => Number(a.special) - Number(b.special) || (a.volume === b.volume ? a.number - b.number : a.volume === 0 || b.volume === 0 ? b.volume - a.volume : a.volume - b.volume) || a.order - b.order);
    }
    private toChapter(row: Row, sourceManga: SourceManga, index: number, display: ChapterProgressDisplay = 'details', numbers = new Map<string, number>(), count = 0): Chapter {
        const book = isBook(row, sourceManga), bookNumber = numbers.get(row.id);
        const label = chapterProgressLabel(row.pagesRead, row.pages, book);
        let title = row.title;
        let volume = row.volume;
        if (book) {
            const name = row.bookTitle || (!sourceManga.mangaId.startsWith('rl-') && count === 1 ? sourceManga.mangaInfo.primaryTitle : undefined);
            const n = row.bookNumber ?? (row.special ? undefined : bookNumber);
            const kind = rowBookKind(row, sourceManga);
            const list = sourceManga.mangaId.startsWith('rl-');
            if (kind === 'Light Novel') {
                const prefix = row.special ? 'Special volume' : n !== undefined ? `Volume ${n}` : 'Light Novel';
                title = name ? `${prefix} — ${name}` : prefix;
                if (!list && !row.special && n !== undefined && volume === 0) volume = n;
            } else if (kind === 'Book') {
                volume = 0;
                const standalone = count === 1 && !list;
                const prefix = row.special ? 'Special book' : n !== undefined ? `Book ${n}` : 'Book';
                title = standalone ? name || sourceManga.mangaInfo.primaryTitle : name ? `${prefix} — ${name}` : prefix;
            } else {
                const prefix = count === 1 && !list ? 'Book' : row.special ? 'Special book' : n !== undefined ? `Book ${n}` : 'Book';
                title = name ? `${prefix} — ${name}` : prefix;
            }
        }
        const chapter: Chapter = { chapterId: row.id, sourceManga, langCode: 'en', chapNum: bookNumber ?? row.number, volume, title, sortingIndex: index, ...(Number.isFinite(row.time.getTime()) ? { publishDate: row.time } : {}), additionalInfo: { 'Kavita Progress': book ? label : row.group } };
        if (display === 'version') chapter.version = label;
        else if (display === 'title') chapter.title = `${title || `${row.special ? 'Special' : 'Chapter'} ${row.number}`} · ${label}`;
        return chapter;
    }
    async getChapters(sourceManga: SourceManga): Promise<Chapter[]> {
        const rows = await this.chapters(sourceManga.mangaId);
        if (!rows.length) return [];
        const fresh = await this.refreshedSource(sourceManga, rows);
        const display = option('chapterProgressDisplay');
        const numbers = bookNumbers(rows, fresh);
        return rows.map((row, i) => this.toChapter(row, fresh, i, display, numbers, rows.length));
    }
    async getChapterDetails(chapter: Chapter): Promise<ChapterDetails> {
        const id = chapter.chapterId, mangaId = chapter.sourceManga.mangaId;
        const row = await this.client.request(`/Series/chapter?chapterId=${encodeURIComponent(id)}`);
        if (!row) throw new Error('Kavita did not return chapter details.');
        const files: any[] = Array.isArray(row.files) ? row.files : [];
        let format = chapterFormat(row);
        let info: any;
        if (!format) {
            info = await this.client.request(`/Reader/chapter-info?chapterId=${encodeURIComponent(id)}`);
            format = readerFormat(info?.seriesFormat, info?.fileName);
        }
        if (format === 'epub' || format === 'pdf') {
            if (files.length > 1) throw new Error('This Kavita chapter contains multiple book files. A single book file per chapter is required.');
            if (format === 'epub') return { id, mangaId, type: 'html', html: await this.client.epubHtml(id) };
            info = await this.client.request(`/Reader/chapter-info?chapterId=${encodeURIComponent(id)}&extractPdf=true`);
        }
        if (!format) throw new Error('Kavita returned an unrecognized chapter format.');
        const pages = Number(info?.pages ?? row.pages);
        if (!Number.isInteger(pages) || pages <= 0) throw new Error('Kavita reports no pages for this chapter.');
        return { id, mangaId, type: 'images', pages: Array.from({ length: pages }, (_, i) => this.client.image(id, i)) };
    }
    async getMangaProgress(sourceManga: SourceManga): Promise<MangaProgress | undefined> {
        const rows = await this.chapters(sourceManga.mangaId);
        const completedRows = rows.map((row, index) => ({ row, index })).filter(({ row }) => row.read);
        const last = completedRows.filter(({ row }) => !row.special).at(-1) ?? completedRows.at(-1);
        if (!last) return undefined;
        const fresh = await this.refreshedSource(sourceManga, rows);
        return { sourceManga: fresh, lastReadChapter: this.toChapter(last.row, fresh, last.index, 'details', bookNumbers(rows, fresh), rows.length), ...(last.row.lastReadTime ? { lastReadTime: last.row.lastReadTime } : {}) };
    }
    async processChapterReadActionQueue(actions: TrackedMangaChapterReadAction[]): Promise<ChapterReadActionQueueProcessingResult> {
        const successfulItems: string[] = [], failedItems: string[] = [], cache = new Map<string, Row[]>();
        for (const action of actions) {
            try {
                const id = action.sourceManga.mangaId;
                if (!cache.has(id)) cache.set(id, await this.chapters(id));
                const rows = cache.get(id) ?? [];
                const sourceId = String(action.chapterSourceId ?? '').trim().replace(/\/+$/, '');
                if (!sourceId) throw new Error('Missing reading source ID.');
                const ownSource = sourceId.split(/[/:#|]/).at(-1) === 'Kavya';
                const sameSeries = action.chapterMangaId === id;
                const exact = rows.find(r => r.id === action.chapterId);
                const matches = rows.filter(r => !isBook(r, action.sourceManga) && !r.special && r.number === action.chapterNum && (action.chapterVolume == null || r.volume === action.chapterVolume));
                const row = ownSource && sameSeries ? exact : !ownSource && !id.startsWith('rl-') && matches.length === 1 ? matches[0] : undefined;
                if (!row) throw new Error('No unambiguous matching Kavita chapter.');
                if (row.read) { successfulItems.push(action.id); continue; }
                const book = isBook(row, action.sourceManga);
                const details = await this.client.request(book ? `/Book/${encodeURIComponent(row.id)}/book-info` : `/Reader/chapter-info?chapterId=${encodeURIComponent(row.id)}`);
                if (Number(details.seriesId) !== row.seriesId || Number(details.volumeId) !== row.volumeId || !Number.isInteger(Number(details.libraryId)) || !Number.isInteger(Number(details.pages)) || Number(details.pages) <= 0) throw new Error('Kavita returned invalid progress details.');
                await this.client.request('/Reader/progress', { volumeId: details.volumeId, chapterId: Number(row.id), pageNum: details.pages, seriesId: details.seriesId, libraryId: details.libraryId });
                row.read = true;
                successfulItems.push(action.id);
            } catch { failedItems.push(action.id); }
        }
        return { successfulItems, failedItems };
    }
    async getMangaProgressManagementForm(sourceManga: SourceManga): Promise<Form> {
        if (sourceManga.mangaId.startsWith('rl-')) return new ReadingListProgressForm(await this.chapters(sourceManga.mangaId), sourceManga.mangaInfo.contentType === 'novel');
        const id = Number(sourceManga.mangaId);
        const data = await this.client.request(`/Series/${id}`);
        const book = readerFormat(data.format ?? data.seriesFormat) === 'epub' || sourceManga.mangaInfo.contentType === 'novel';
        return new ProgressForm(data, async (rating, review) => { await this.client.request('/Series/update-rating', { seriesId: id, userRating: rating, userReview: review }); }, book ? await this.chapters(sourceManga.mangaId) : undefined);
    }
}
export const Kavya = new KavyaExtension();
