import { parseResponse } from '../../../src/Kavya/SearchCore';
export const defaults = { kavitaAddress: 'https://demo.kavitareader.com', pageSize: 40, showOnDeck: true, showRecentlyUpdated: true, showNewlyAdded: true, showReadingLists: true, showSmartFilters: false, excludeUnsupportedLibrary: false, enableRecursiveSearch: false };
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
    private async fetch(path: string, body?: unknown) {
        const url = server(), key = apiKey();
        for (let attempt = 0; attempt < 2; attempt++) {
            const token = await this.token(url, key);
            const [response, buffer] = await Application.scheduleRequest({ url: `${url}${path}`, method: body === undefined ? 'GET' : 'POST', headers: { Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
            if (response.status === 401 && attempt === 0) { if (this.session?.token === token) this.session = undefined; continue; }
            return { response, buffer };
        }
        throw new Error('Kavita authorization failed.');
    }
    request = async (path: string, body?: unknown): Promise<any> => {
        const { response, buffer } = await this.fetch(path, body);
        return parseResponse(response.status, Application.arrayBufferToUTF8String(buffer), path);
    };
    private async bookPage(path: string): Promise<string> {
        const { response, buffer } = await this.fetch(path);
        const text = Application.arrayBufferToUTF8String(buffer);
        if (response.status < 200 || response.status >= 300) throw new Error(`Kavita returned HTTP ${response.status} for an EPUB page.`);
        let html: unknown = text;
        if (text.trimStart().startsWith('"')) { try { html = JSON.parse(text); } catch {} }
        if (typeof html !== 'string' || !html.trim()) throw new Error('Kavita returned an empty or invalid EPUB page.');
        return html;
    }
    async epubHtml(id: string): Promise<string> {
        const root = `/Book/${encodeURIComponent(id)}`;
        const info = await this.request(root + '/book-info');
        const count = Number(info?.pages);
        if (!Number.isInteger(count) || count <= 0) throw new Error('Kavita reports no readable EPUB pages.');
        const pages: string[] = [];
        const resources = new Map<string, string>();
        for (let offset = 0; offset < count; offset += 4) {
            const batch = await Promise.all(Array.from({ length: Math.min(4, count - offset) }, (_, i) => this.bookPage(`${root}/book-page?page=${offset + i}`)));
            for (let html of batch) {
                html = html.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, '').replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe\s*>/gi, '').replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
                const matches = [...html.matchAll(/\b(?:src|href|xlink:href)\s*=\s*(["'])([^"']+)\1/gi)];
                for (const match of matches) {
                    const value = match[2]!, decoded = value.replace(/&amp;/gi, '&');
                    const resource = decoded.match(/\/api\/book\/(\d+)\/book-resources\?([^#]+)/i);
                    if (!resource || resource[1] !== id) continue;
                    const file = resource[2]!.split('&').find(part => part.startsWith('file='));
                    if (!file) continue;
                    const path = `${root}/book-resources?${file}`;
                    let uri = resources.get(path);
                    if (!uri) {
                        const { response, buffer } = await this.fetch(path);
                        if (response.status < 200 || response.status >= 300) throw new Error(`Kavita returned HTTP ${response.status} for an EPUB resource.`);
                        const header = Object.entries(response.headers ?? {}).find(([key]) => key.toLowerCase() === 'content-type')?.[1];
                        const mime = String(header ?? response.mimeType ?? '').split(';')[0].trim().toLowerCase();
                        if (!/^image\/(?:jpeg|png|gif|webp|avif|bmp|svg\+xml)$/.test(mime)) continue;
                        const encoded = Application.base64Encode(buffer);
                        if (typeof encoded !== 'string') throw new Error('Could not encode EPUB image.');
                        uri = `data:${mime};base64,${encoded}`;
                        resources.set(path, uri);
                    }
                    html = html.split(value).join(uri);
                }
                pages.push(html);
            }
        }
        return pages.join('\n');
    }
    cover(id: string) { const list = id.startsWith('rl-'); return `${server()}/Image/${list ? 'readinglist-cover?readingListId=' + id.slice(3) : 'series-cover?seriesId=' + id}&apiKey=${encodeURIComponent(apiKey())}`; }
    image(id: string, page: number) { return `${server()}/Reader/image?chapterId=${encodeURIComponent(id)}&page=${page}&apiKey=${encodeURIComponent(apiKey())}&extractPdf=true`; }
}
