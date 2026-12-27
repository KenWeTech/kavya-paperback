import { RequestManager, SearchRequest, SourceStateManager } from '@paperback/types';
import { CacheManager } from './CacheManager';
import { KavitaRequestInterceptor, getKavitaAPI, getOptions, getServerUnavailableMangaTiles } from './Common';
import { ApiRequest, idOf, findSeries, pageResults, parseResponse, unsupported } from './SearchCore';

export async function searchRequest(query: SearchRequest, metadata: any, manager: RequestManager, interceptor: KavitaRequestInterceptor, state: SourceStateManager, cache: CacheManager) {
    if (!(await interceptor.isServerAvailable())) return App.createPagedResults({ results: getServerUnavailableMangaTiles() });
    const api = await getKavitaAPI(state);
    const options = await getOptions(state);
    const request: ApiRequest = async (path, body) => {
        const makeRequest = () => App.createRequest({ url: `${api.url}${path}`, method: body === undefined ? 'GET' : 'POST', ...(body === undefined ? {} : { data: JSON.stringify(body) }) });
        let response = await manager.schedule(makeRequest(), 1);
        if (response.status === 401) { interceptor.clearAuthorizationString(); response = await manager.schedule(makeRequest(), 1); }
        return parseResponse(response.status, response.data, path);
    };
    const key = JSON.stringify([api.url, api.key, options, query.title, query.includedTags?.map(tag => [tag.id, tag.label])]);
    const page = metadata?.page ?? 0;
    let rows = page > 0 ? cache.getCachedData(key) : undefined;
    if (rows === undefined) {
        const excluded = new Set<string>(options.excludeUnsupportedLibrary ? (await request('/Library/libraries')).filter(unsupported).map((library: any) => String(library.id)) : []);
        rows = await findSeries(request, query, options.enableRecursiveSearch, excluded);
        cache.setCachedData(key, rows);
    }
    const result = pageResults<any>(rows, page, options.pageSize);
    return App.createPagedResults({ results: result.items.map(row => {
        const id = idOf(row);
        return App.createPartialSourceManga({ mangaId: String(id), title: row.name ?? row.seriesName, subtitle: undefined, image: `${api.url}/image/series-cover?seriesId=${id}&apiKey=${encodeURIComponent(api.key)}` });
    }), metadata: result.metadata });
}
