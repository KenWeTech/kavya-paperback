import type { Request } from '@paperback/types';
import { parseResponse } from '../../../src/Kavya/SearchCore';
export const defaults = { kavitaAddress: 'https://demo.kavitareader.com', pageSize: 40, showOnDeck: true, showRecentlyUpdated: true, showNewlyAdded: true, showReadingLists: true, excludeUnsupportedLibrary: false, enableRecursiveSearch: false };
export type Options = typeof defaults;
export const option = <K extends keyof Options>(key: K): Options[K] => (Application.getState(key) as Options[K] | undefined) ?? defaults[key];
export const apiKey = () => String(Application.getSecureState('kavitaAPIKey') ?? '').trim();
export const server = () => String(option('kavitaAddress')).trim().replace(/\/+$/, '').replace(/\/api$/i, '') + '/api';
export const pageSize = () => { const n = Number(option('pageSize')); return Number.isInteger(n) && n > 0 ? Math.min(n, 200) : 40; };
export class Client {
    private session?: { url: string; key: string; token: string };
    private pending?: { url: string; key: string; promise: Promise<string> };
    private async authenticate(url: string, key: string) {
        if (!key) throw new Error('Enter your Kavita Auth Key in source settings.');
        const [response, buffer] = await Application.scheduleRequest({ url: `${url}/Plugin/authenticate?apiKey=${encodeURIComponent(key)}&pluginName=Kavya`, method: 'POST' });
        const result = parseResponse(response.status, Application.arrayBufferToUTF8String(buffer), '/Plugin/authenticate');
        if (!result?.token) throw new Error('Kavita did not return an authorization token.');
        this.session = { url, key, token: result.token };
        return String(result.token);
    }
    private async token(url: string, key: string) {
        if (this.session?.url === url && this.session.key === key) return this.session.token;
        if (this.pending?.url === url && this.pending.key === key) return this.pending.promise;
        const promise = this.authenticate(url, key);
        this.pending = { url, key, promise };
        try { return await promise; } finally { if (this.pending?.promise === promise) this.pending = undefined; }
    }
    request = async (path: string, body?: unknown): Promise<any> => {
        const url = server(), key = apiKey();
        for (let attempt = 0; attempt < 2; attempt++) {
            const token = await this.token(url, key);
            const [response, buffer] = await Application.scheduleRequest({ url: `${url}${path}`, method: body === undefined ? 'GET' : 'POST', headers: { Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
            if (response.status === 401 && attempt === 0) { if (this.session?.token === token) this.session = undefined; continue; }
            return parseResponse(response.status, Application.arrayBufferToUTF8String(buffer), path);
        }
        throw new Error('Kavita authorization failed.');
    };
    async book(id: string, format: 'epub' | 'pdf'): Promise<Request> {
        const url = server(), key = apiKey(), chapterId = encodeURIComponent(id);
        const path = format === 'pdf' ? `/Reader/pdf?chapterId=${chapterId}&extractPdf=false&apiKey=${encodeURIComponent(key)}` : `/Download/chapter?chapterId=${chapterId}`;
        return { url: url + path, method: 'GET', headers: { Authorization: `Bearer ${await this.token(url, key)}` } };
    }
    cover(id: string) { const list = id.startsWith('rl-'); return `${server()}/Image/${list ? 'readinglist-cover?readingListId=' + id.slice(3) : 'series-cover?seriesId=' + id}&apiKey=${encodeURIComponent(apiKey())}`; }
    image(id: string, page: number) { return `${server()}/Reader/image?chapterId=${encodeURIComponent(id)}&page=${page}&apiKey=${encodeURIComponent(apiKey())}&extractPdf=true`; }
}
