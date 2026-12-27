import { DiscoverSectionType, type ExtensionImpl, type Chapter, type ChapterDetails, type SourceManga, type MangaInfo, type SearchQuery, type SearchResultItem, type DiscoverSection, type DiscoverSectionItem, type PagedResults, type MangaProgress, type TrackedMangaChapterReadAction, type ChapterReadActionQueueProcessingResult, type Form, type TagSection } from '@paperback/types';
import pbconfig from './pbconfig';
import { Client, option, pageSize, server, apiKey } from './client';
import { SettingsForm, SearchForm, ProgressForm, ReadingListProgressForm, type Filters, type TagGroup } from './forms';
import { findSeries, idOf, filterBody, pageResults, personTag, unsupported } from '../../../src/Kavya/SearchCore';

type Page = { page: number };
type Row = { lastReadTime?: Date; id: string; number: number; volume: number; title: string; time: Date; group: string; special: boolean; read: boolean; seriesId: number; volumeId: number; pages: number; order: number };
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
const statuses = ['Ongoing', 'Hiatus', 'Completed', 'Cancelled', 'Ended'];
class KavyaExtension implements ExtensionImpl<typeof pbconfig> {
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
        const page = metadata?.page ?? 0;
        const key = JSON.stringify([server(), apiKey(), option('excludeUnsupportedLibrary'), option('enableRecursiveSearch'), pageSize(), query.title, query.metadata]);
        if (!page || this.searchCache?.key !== key || Date.now() - this.searchCache.time > 180000) this.searchCache = { key, rows: await findSeries(this.client.request, { title: query.title, includedTags: query.metadata?.tags }, option('enableRecursiveSearch'), await this.excluded()), time: Date.now() };
        const result = pageResults(this.searchCache.rows, page, pageSize());
        return { items: result.items.map(row => this.tile(row)), metadata: result.metadata };
    }
    async getDiscoverSections(): Promise<DiscoverSection[]> {
        const sections: DiscoverSection[] = [];
        const add = (id: string, title: string) => sections.push({ id, title, type: DiscoverSectionType.simpleCarousel });
        if (option('showOnDeck')) add('ondeck', 'On Deck');
        if (option('showRecentlyUpdated')) add('recentlyupdated', 'Recently Updated Series');
        if (option('showNewlyAdded')) add('newlyadded', 'Newly Added Series');
        if (option('showReadingLists')) add('readinglists', 'Reading Lists');
        for (const row of await this.client.request('/Library/libraries')) if (!option('excludeUnsupportedLibrary') || !unsupported(row)) add(String(row.id), row.name);
        return sections;
    }
    async getDiscoverSectionItems(section: DiscoverSection, metadata?: Page): Promise<PagedResults<DiscoverSectionItem>> {
        const page = metadata?.page ?? 0, size = pageSize(), suffix = `?PageNumber=${page + 1}&PageSize=${size}`;
        const list = section.id === 'readinglists', local = list || section.id === 'recentlyupdated';
        let rows: any[];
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
        return { items: result.items.map(row => ({ ...this.tile(row, list), type: 'simpleCarouselItem' as const })), metadata: result.metadata };
    }
    async getMangaDetails(mangaId: string): Promise<SourceManga> {
        const list = mangaId.startsWith('rl-'), id = encodeURIComponent(list ? mangaId.slice(3) : mangaId);
        const [series, meta] = await Promise.all(list ? [this.client.request(`/ReadingList?readingListId=${id}`), this.client.request(`/ReadingList/all-people?readingListId=${id}`)] : [this.client.request(`/Series/${id}`), this.client.request(`/Series/metadata?seriesId=${id}`)]);
        const group = (category: string) => ({ id: category, title: category, tags: (meta?.[category] ?? []).map((tag: any) => ({ id: `${category}-${tag.id}`, title: tag.title })) });
        const format = list ? undefined : readerFormat(series.format);
        let contentType: MangaInfo['contentType'] = format === 'epub' ? 'novel' : 'comic';
        if (format === 'pdf') {
            const library = series.libraryType == null ? (await this.client.request('/Library/libraries').catch(() => [])).find((row: any) => String(row.id) === String(series.libraryId)) : { type: series.libraryType };
            if (library && unsupported(library)) contentType = 'novel';
        }
        const mangaInfo: MangaInfo = { contentType, primaryTitle: list ? series.title : series.name, secondaryTitles: [], thumbnailUrl: this.client.cover(mangaId), synopsis: (meta?.summary ?? '').replace(/<[^>]+>/g, ''), author: (meta?.writers ?? []).map((p: any) => p.name).join(', '), artist: (meta?.pencillers ?? []).map((p: any) => p.name).join(', '), status: statuses[meta?.publicationStatus] ?? 'Unknown', rating: series.userRating, contentRating: pbconfig.contentRating, tagGroups: list ? [] : [group('genres'), group('tags')] };
        return { mangaId, mangaInfo }; 
    }
    private async chapters(id: string): Promise<Row[]> {
        if (id.startsWith('rl-')) {
            const items = await this.client.request(`/ReadingList/items?readingListId=${encodeURIComponent(id.slice(3))}`);
            return items.map((r: any) => ({ id: String(r.chapterId), lastReadTime: progressDate(r.lastReadingProgressUtc), number: r.order + 1, volume: 0, title: `${r.seriesName} #${r.chapterNumber}`, time: new Date(r.releaseDate), group: `${r.isSpecial ? 'Specials · ' : ''}${r.pagesTotal} pages${r.pagesRead === 0 ? '' : r.pagesRead === r.pagesTotal ? ' · Read' : ` · Reading ${r.pagesRead} page`}`, special: false, read: r.pagesTotal > 0 && r.pagesRead === r.pagesTotal, seriesId: r.seriesId, volumeId: r.volumeId, pages: r.pagesTotal, order: r.order })).sort((a: Row, b: Row) => a.order - b.order);
        }
        const volumes = await this.client.request(`/Series/volumes?seriesId=${encodeURIComponent(id)}`);
        const rows: Row[] = []; let special = 0;
        for (const v of volumes) for (const c of v.chapters ?? []) {
            const isSpecial = Boolean(c.isSpecial), number = c.number === '-100000' ? 1 : isSpecial ? ++special : Number(c.number), volume = isSpecial || v.name === '-100000' ? 0 : Number(v.name ?? v.number);
            const range = String(c.range ?? '');
            const title = isSpecial ? range.replace(/\.(epub|cbz|cbr|zip|pdf)$/i, '') : c.number === range ? c.titleName ?? '' : `${range.replace(`${c.number}-`, '')}${c.titleName ? ` - ${c.titleName}` : ''}`;
            rows.push({ id: String(c.id), lastReadTime: progressDate(c.lastReadingProgressUtc), number: Number.isFinite(number) ? number : 0, volume: Number.isFinite(volume) ? volume : 0, title, time: new Date(c.releaseDate?.startsWith('0001-') ? c.created : c.releaseDate), group: `${isSpecial ? 'Specials · ' : ''}${c.pages} pages${c.pagesRead === 0 ? '' : c.pagesRead === c.pages ? ' · Read' : ` · Reading ${c.pagesRead} page`}`, special: isSpecial, read: c.pages > 0 && c.pagesRead === c.pages, seriesId: Number(id), volumeId: v.id, pages: c.pages, order: rows.length });
        }
        return rows.sort((a, b) => Number(a.special) - Number(b.special) || (a.volume === b.volume ? a.number - b.number : a.volume === 0 || b.volume === 0 ? b.volume - a.volume : a.volume - b.volume) || a.order - b.order);
    }
    private toChapter(row: Row, sourceManga: SourceManga, index: number): Chapter {
        const chapter = { chapterId: row.id, sourceManga, langCode: 'en', chapNum: row.number, volume: row.volume, title: row.title, sortingIndex: index, ...(Number.isFinite(row.time.getTime()) ? { publishDate: row.time } : {}), group: row.group };
        return chapter;
    }
    async getChapters(sourceManga: SourceManga): Promise<Chapter[]> { return (await this.chapters(sourceManga.mangaId)).map((row, i) => this.toChapter(row, sourceManga, i)); }
    async getChapterDetails(chapter: Chapter): Promise<ChapterDetails> {
        const id = chapter.chapterId, mangaId = chapter.sourceManga.mangaId;
        const row = await this.client.request(`/Series/chapter?chapterId=${encodeURIComponent(id)}`);
        if (!row) throw new Error('Kavita did not return chapter details.');
        const files: any[] = Array.isArray(row.files) ? row.files : [];
        const formats = files.map(file => readerFormat(undefined, file.extension) ?? readerFormat(undefined, file.filePath) ?? readerFormat(file.format));
        let format = formats.find(value => value === 'epub' || value === 'pdf') ?? formats.find(value => value === 'images') ?? readerFormat(row.format);
        if (!format) {
            const info = await this.client.request(`/Reader/chapter-info?chapterId=${encodeURIComponent(id)}`);
            format = readerFormat(info?.seriesFormat, info?.fileName);
        }
        if (format === 'epub' || format === 'pdf') {
            if (files.length > 1) throw new Error('This Kavita chapter contains multiple files. Paperback requires a single EPUB or PDF per chapter.');
            return { id, mangaId, type: 'file', format, request: await this.client.book(id, format) };
        }
        if (!Number.isInteger(row.pages) || row.pages <= 0) throw new Error('Kavita reports no pages for this chapter.');
        return { id, mangaId, pages: Array.from({ length: row.pages }, (_, i) => this.client.image(id, i)) };
    }
    async getMangaProgress(sourceManga: SourceManga): Promise<MangaProgress | undefined> {
        const rows = await this.chapters(sourceManga.mangaId);
        const hasRegularChapters = rows.some(row => !row.special);
        let last: MangaProgress | undefined;
        for (const [i, row] of rows.entries()) {
            if (hasRegularChapters && row.special) continue;
            if (!row.read) break;
            last = { sourceManga, lastReadChapter: this.toChapter(row, sourceManga, i), ...(row.lastReadTime ? { lastReadTime: row.lastReadTime } : {}) };
        }
        return last;
    }
    async processChapterReadActionQueue(actions: TrackedMangaChapterReadAction[]): Promise<ChapterReadActionQueueProcessingResult> {
        const successfulItems: string[] = [], failedItems: string[] = [], cache = new Map<string, Row[]>();
        for (const action of actions) {
            try {
                const id = action.sourceManga.mangaId;
                if (!cache.has(id)) cache.set(id, await this.chapters(id));
                const row = cache.get(id)?.find(r => r.id === action.chapterId);
                if (!row) throw new Error('No matching Kavita chapter.');
                const details = await this.client.request(`/Reader/chapter-info?chapterId=${encodeURIComponent(row.id)}`);
                await this.client.request('/Reader/progress', { volumeId: details.volumeId, chapterId: Number(row.id), pageNum: details.pages, seriesId: details.seriesId, libraryId: details.libraryId });
                successfulItems.push(action.id);
            } catch { failedItems.push(action.id); }
        }
        return { successfulItems, failedItems };
    }
    async getMangaProgressManagementForm(sourceManga: SourceManga): Promise<Form> {
        if (sourceManga.mangaId.startsWith('rl-')) return new ReadingListProgressForm(await this.chapters(sourceManga.mangaId));
        const id = Number(sourceManga.mangaId);
        const data = await this.client.request(`/Series/${id}`);
        return new ProgressForm(data, async (rating, review) => { await this.client.request('/Series/update-rating', { seriesId: id, userRating: rating, userReview: review }); });
    }
}
export const Kavya = new KavyaExtension();
