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
export async function findSeries(request: ApiRequest, query: SearchInput, recursive: boolean, excluded: Set<string>): Promise<any[]> {
    const title = (query.title ?? '').trim();
    const tags = query.includedTags ?? [];
    const allowed = (row: any) => !excluded.has(String(row.libraryId));
    let titleRows: any[] | undefined;
    if (title) {
        const result = await request(`/Search/search?queryString=${encodeURIComponent(title)}&includeChapterAndFiles=false`);
        const found = new Map<string, any>();
        for (const row of result?.series ?? []) found.set(idOf(row), row);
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
