export type SearchTag = { id: string; label: string };
export type SearchInput = { title?: string; includedTags?: SearchTag[] };
export type ApiRequest = (path: string, body?: unknown) => Promise<any>;
export type FilterStatement = { field: number; comparison: number; value: string };
export const unsupported = (library: any) => [2, 4].includes(Number(library.type));
export const personTag = (person: any): SearchTag => ({ id: `people-${person.id}`, label: person.name });
const array = (value: any): any[] => {
    if (!Array.isArray(value)) throw new Error('Kavita returned an unexpected list response.');
    return value;
};
export const idOf = (row: any) => String(row.seriesId || row.id);
const personFields = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 29, 30, 31];
export function filterBody(statements: FilterStatement[], combination = 1) {
    return { statements, combination, sortOptions: { sortField: 1, isAscending: true }, limitTo: 0 };
}
export async function filterSeries(request: ApiRequest, statements: FilterStatement[], combination = 1): Promise<any[]> {
    const found = new Map<string, any>();
    const size = 1000;
    for (let page = 1; ; page++) {
        const rows = array(await request(`/Series/v2?PageNumber=${page}&PageSize=${size}`, filterBody(statements, combination)));
        const before = found.size;
        for (const row of rows) found.set(idOf(row), row);
        if (!rows.length || found.size === before) break;
    }
    return [...found.values()];
}
async function findPerson(request: ApiRequest, people: any[]): Promise<any[]> {
    if (!people.length) return [];
    const statements: FilterStatement[] = [];
    for (const person of people) {
        const fields = person.role == null ? personFields : [17];
        for (const field of fields) statements.push({ field, comparison: 5, value: String(person.id) });
    }
    return filterSeries(request, statements, 0);
}
function intersect(left: any[], right: any[]): any[] {
    const ids = new Set(right.map(idOf));
    return left.filter(row => ids.has(idOf(row)));
}
export async function findSeries(request: ApiRequest, query: SearchInput, recursive: boolean, excluded: Set<string>, includeAuthors = false): Promise<any[]> {
    const title = (query.title ?? '').trim();
    const tags = query.includedTags ?? [];
    const allowed = (row: any) => !excluded.has(String(row.libraryId));
    let titleRows: any[] | undefined;
    if (title) {
        const result = await request(`/Search/search?queryString=${encodeURIComponent(title)}&includeChapterAndFiles=false`);
        const found = new Map<string, any>();
        for (const row of result?.series ?? []) found.set(idOf(row), row);
        if (includeAuthors && !recursive) {
            const ids = [...new Set<string>((result?.persons ?? []).map((person: any) => String(person.id)).filter((id: string) => /^[1-9]\d*$/.test(id)))];
            if (ids.length) {
                const rows = await filterSeries(request, ids.map(value => ({ field: 17, comparison: 5, value: String(value) })), 0);
                for (const row of rows) if (!found.has(idOf(row))) found.set(idOf(row), row);
            }
        }
        if (recursive) {
            const jobs: (() => Promise<any[]>)[] = [];
            for (const [category, field] of [['genres', 18], ['tags', 6]] as const) {
                for (const item of result?.[category] ?? []) jobs.push(() => filterSeries(request, [{ field, comparison: 5, value: String(item.id) }]));
            }
            for (const person of result?.persons ?? []) jobs.push(() => findPerson(request, [person]));
            for (let offset = 0; offset < jobs.length; offset += 8) {
                const rows = await Promise.all(jobs.slice(offset, offset + 8).map(job => job().catch(() => [])));
                for (const row of rows.flat()) if (!found.has(idOf(row))) found.set(idOf(row), row);
            }
        }
        titleRows = [...found.values()].filter(allowed);
        if (!titleRows.length) return [];
    }
    if (!tags.length) return titleRows ?? [];
    const statements: FilterStatement[] = [];
    for (const [category, field] of [['genres', 18], ['tags', 6]] as const) {
        const ids = [...new Set(tags.filter(tag => tag.id.startsWith(`${category}-`)).map(tag => tag.id.slice(category.length + 1)))];
        if (ids.length) statements.push({ field, comparison: 6, value: ids.join(',') });
    }
    const selectedPeople = [...new Set(tags.filter(tag => tag.id.startsWith('people-')).map(tag => tag.label))];
    let results = statements.length ? await filterSeries(request, statements) : undefined;
    if (selectedPeople.length) {
        const people = array(await request('/Metadata/people'));
        for (const name of selectedPeople) {
            const matches = await findPerson(request, people.filter(person => person.name === name));
            results = results === undefined ? matches : intersect(results, matches);
            if (!results.length) break;
        }
    }
    if (results === undefined) return [];
    results = results.filter(allowed);
    return titleRows === undefined ? results : intersect(titleRows, results);
}
export function parseResponse(status: number, data: any, path: string): any {
    if (status < 200 || status >= 300) {
        if (path.startsWith('/Search/search') && status !== 401 && status !== 403 && typeof data === 'string') {
            try { JSON.parse(data); } catch { return null; }
        }
        throw new Error(`Kavita returned HTTP ${status} for ${path.split('?')[0]}.`);
    }
    if (typeof data !== 'string') return data;
    try { return data.trim() ? JSON.parse(data) : null; }
    catch { if (path.startsWith('/Search/search')) return null; throw new Error(`Invalid Kavita response for ${path.split('?')[0]}.`); }
}
export function pageResults<T>(rows: T[], page: number, size: number) {
    return { items: rows.slice(page * size, (page + 1) * size), metadata: (page + 1) * size < rows.length ? { page: page + 1 } : undefined };
}

export function coverUrl(api: { url: string; key: string }, id: string, now = Date.now()): string {
    const list = id.startsWith('rl-');
    const path = list ? `readinglist-cover?readingListId=${encodeURIComponent(id.slice(3))}` : `series-cover?seriesId=${encodeURIComponent(id)}`;
    return `${api.url}/Image/${path}&apiKey=${encodeURIComponent(api.key)}&kavyaCover=${Math.floor(now / 86400000)}`;
}
export async function savedSections(request: ApiRequest, options: { showCollections: boolean; showSmartFilters: boolean }): Promise<{ id: string; title: string }[]> {
    const sections: { id: string; title: string }[] = [];
    const optional = async (path: string): Promise<any[]> => {
        try { return array(await request(path)); }
        catch (error) { if (/HTTP (404|405) for \/(?:Collection|Filter)\b/.test(String(error))) return []; throw error; }
    };
    if (options.showCollections) {
        const rows = await optional('/Collection?ownedOnly=false');
        for (const row of rows) if (/^[1-9]\d*$/.test(String(row.id)) && typeof row.title === 'string' && row.title.trim()) sections.push({ id: `collection-${row.id}`, title: row.title });
    }
    if (options.showSmartFilters) {
        const rows = await optional('/Filter');
        for (const row of rows) if (row.id != null && typeof row.name === 'string' && typeof row.filter === 'string' && (row.entityType == null || Number(row.entityType) === 0)) sections.push({ id: `smart-${row.id}`, title: row.name });
    }
    return [...new Map(sections.map(row => [row.id, row])).values()];
}
export async function savedSectionPage(request: ApiRequest, sectionId: string, page: number, size: number, excluded: Set<string>, options: { showCollections: boolean; showSmartFilters: boolean }) {
    const empty = { items: [] as any[], metadata: undefined as { page: number } | undefined };
    let body: any;
    if (sectionId.startsWith('collection-')) {
        const id = sectionId.slice(11);
        if (!options.showCollections || !/^[1-9]\d*$/.test(id)) return empty;
        body = filterBody([{ field: 7, comparison: 5, value: id }]);
    } else if (sectionId.startsWith('smart-')) {
        if (!options.showSmartFilters) return empty;
        const filters = array(await request('/Filter'));
        const filter = filters.find(row => String(row.id) === sectionId.slice(6) && typeof row.filter === 'string' && (row.entityType == null || Number(row.entityType) === 0));
        if (!filter) return empty;
        body = await request('/Filter/decode', { encodedFilter: filter.filter });
        if (!body || !Array.isArray(body.statements) || (body.entityType != null && Number(body.entityType) !== 0)) throw new Error('Kavita returned an invalid series Smart Filter.');
    } else return empty;
    const limit = Math.max(0, Number(body.limitTo) || 0);
    let current = Number.isSafeInteger(page) && page >= 0 ? page : 0;
    const seen = new Set<string>();
    for (;;) {
        if (limit && current * size >= limit) return empty;
        const rows = array(await request(`/Series/v2?PageNumber=${current + 1}&PageSize=${size}`, body));
        const count = rows.length;
        const selected = limit ? rows.slice(0, limit - current * size) : rows;
        const items: any[] = [];
        const before = seen.size;
        for (const row of selected) {
            const id = idOf(row);
            if (!/^[1-9]\d*$/.test(id) || !/^[1-9]\d*$/.test(String(row.libraryId))) throw new Error('Kavita returned an invalid series result.');
            if (seen.has(id)) continue;
            seen.add(id);
            if (!excluded.has(String(row.libraryId))) items.push(row);
        }
        if (selected.length && seen.size === before) throw new Error('Kavita repeated a results page.');
        const more = count >= size && (!limit || (current + 1) * size < limit);
        if (!more) return { items, metadata: undefined };
        current++;
        if (items.length) return { items, metadata: { page: current } };
    }
}
