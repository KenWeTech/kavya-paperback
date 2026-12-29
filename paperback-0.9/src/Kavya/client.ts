import { coverUrl, parseResponse } from '../../../src/Kavya/SearchCore';
export type ChapterProgressDisplay = 'details' | 'version' | 'title';
export const defaults = { kavitaAddress: 'https://demo.kavitareader.com', pageSize: 40, showOnDeck: true, showRecentlyUpdated: true, showNewlyAdded: true, showReadingLists: true, showSmartFilters: false, showCollections: false, enableManagedCollections: false, excludeUnsupportedLibrary: false, enableRecursiveSearch: false, chapterProgressDisplay: 'details' as ChapterProgressDisplay };
export type Options = typeof defaults;
export const option = <K extends keyof Options>(key: K): Options[K] => (Application.getState(key) as Options[K] | undefined) ?? defaults[key];
export const apiKey = () => String(Application.getSecureState('kavitaAPIKey') ?? '').trim();
export const server = () => String(option('kavitaAddress')).trim().replace(/\/+$/, '').replace(/\/api$/i, '') + '/api';
export const pageSize = () => { const n = Number(option('pageSize')); return Number.isInteger(n) && n > 0 ? Math.min(n, 200) : 40; };
type TocEntry = { title?: unknown; part?: unknown; page?: unknown; children?: unknown };
const htmlEscape = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const decodeEntities = (value: string) => value.replace(/&(?:amp|#38|#x26);/gi, '&').replace(/&(?:quot|#34);/gi, '"').replace(/&(?:apos|#39);/gi, "'").replace(/&#(?:x([\da-f]+)|(\d+));/gi, (original, hex, dec) => {
    const n = hex ? parseInt(hex, 16) : Number(dec);
    return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : original;
});
const decodePart = (value: string) => { try { return decodeURIComponent(value); } catch { return value; } };
const attr = (tag: string, name: string): string | undefined => {
    const match = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
    return match ? decodeEntities(match[1] ?? match[2] ?? match[3] ?? '') : undefined;
};
const htmlTags = /<!--[\s\S]*?-->|<(?:style|script)\b[^>]*>[\s\S]*?<\/(?:style|script)\s*>|<svg\b[^>]*>[\s\S]*?<\/svg\s*>|<[a-zA-Z][\w:-]*(?:"[^"]*"|'[^']*'|[^'">])*>/gi;
const anchorKey = (tag: string) => /^<(?:style|script|svg)\b/i.test(tag) || tag.startsWith('<!--') ? undefined : attr(tag, 'id') || (/^<a\b/i.test(tag) ? attr(tag, 'name') : undefined);
export function linkBookPages(pages: string[], toc: unknown, bookId: string): string {
    const prefix = `kavya-book-${bookId}-`;
    const pageAnchor = (page: number) => `${prefix}p${page}`;
    const anchors = pages.map(() => new Map<string, string>());
    const counts = new Map<string, number>();
    const occupied = new Set<string>();
    for (const html of pages) for (const match of html.matchAll(htmlTags)) {
        const key = anchorKey(match[0]);
        if (key) { counts.set(key, (counts.get(key) ?? 0) + 1); occupied.add(key); }
    }
    const validPage = (value: unknown): number | undefined => {
        if (typeof value !== 'number' && (typeof value !== 'string' || !/^\d+$/.test(value))) return undefined;
        const n = Number(value);
        return Number.isSafeInteger(n) && n >= 0 && n < pages.length ? n : undefined;
    };
    const contents = pages.map((html, page) => {
        let index = 0;
        return html.replace(htmlTags, tag => {
            const key = anchorKey(tag);
            if (!key || anchors[page]!.has(key)) return tag;
            if (counts.get(key) === 1) { anchors[page]!.set(key, key); return tag; }
            if (!/^<(?:h[1-6]|p|div|span|a|section|article|li|blockquote|td|th)\b/i.test(tag) || /\/\s*>$/.test(tag)) return tag;
            let target: string;
            do { target = `${pageAnchor(page)}-a${index++}`; } while (occupied.has(target));
            occupied.add(target);
            anchors[page]!.set(key, target);
            return `${tag}<span id="${target}"></span>`;
        });
    });
    const targetFor = (page: number, part?: string) => {
        const key = part?.replace(/^#/, '');
        return (key && (anchors[page]?.get(key) ?? anchors[page]?.get(decodePart(key)))) || pageAnchor(page);
    };
    const uniqueTarget = (part: string) => {
        const key = decodePart(part);
        const matches = anchors.flatMap(map => map.has(key) ? [map.get(key)!] : []);
        return matches.length === 1 ? matches[0] : undefined;
    };
    const fragmentHref = (target: string) => `#${htmlEscape(encodeURIComponent(target))}`;
    let embeddedToc = false;
    const rewritten = contents.map((html, page) => {
        let linked = 0;
        const updated = html.replace(htmlTags, tag => {
            if (!/^<a\b/i.test(tag)) return tag;
            const href = attr(tag, 'href');
            const pageAttr = attr(tag, 'kavita-page');
            const partAttr = attr(tag, 'kavita-part');
            let target: string | undefined;
            const dest = validPage(pageAttr);
            const fragment = href?.startsWith('#') ? href.slice(1) : undefined;
            if (dest !== undefined) target = targetFor(dest, partAttr || fragment);
            else if (pageAttr === undefined && partAttr && (!href || href.startsWith('#') || href === 'javascript:void(0)')) target = targetFor(page, partAttr);
            else if (fragment) target = anchors[page]?.get(fragment) ?? anchors[page]?.get(decodePart(fragment)) ?? uniqueTarget(fragment);
            if (!target) return tag;
            linked++;
            const clean = tag.replace(/\s(?:href|target|kavita-page|kavita-part)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
            return clean.replace(/>$/, ` href="${fragmentHref(target)}">`);
        });
        if (linked && (/<nav\b[^>]*(?:epub:type\s*=\s*["']toc["']|role\s*=\s*["']doc-toc["'])/i.test(html) || /<(?:h[1-6]|title)\b[^>]*>\s*(?:table\s+of\s+)?contents\s*<\//i.test(html))) embeddedToc = true;
        return updated;
    });
    const renderToc = (entries: unknown, depth = 0): string => {
        if (!Array.isArray(entries) || depth > 20) return '';
        const items = entries.map((entry: TocEntry) => {
            if (!entry || typeof entry !== 'object') return '';
            const page = validPage(entry.page), title = typeof entry.title === 'string' ? entry.title.trim() : '';
            const children = renderToc(entry.children, depth + 1);
            if (page === undefined || !title) return children;
            const part = typeof entry.part === 'string' ? entry.part : undefined;
            return `<li><a href="${fragmentHref(targetFor(page, part))}">${htmlEscape(title)}</a>${children}</li>`;
        }).filter(Boolean).join('');
        return items ? `<ul>${items}</ul>` : '';
    };
    const links = embeddedToc ? '' : renderToc(toc);
    return (links ? `<nav aria-label="Table of contents"><h2>Table of Contents</h2>${links}</nav>\n` : '') + rewritten.map((html, page) => `<section id="${pageAnchor(page)}">${html}</section>`).join('\n');
}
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
        for (let offset = 0; offset < count; offset += 4) {
            const batch = await Promise.all(Array.from({ length: Math.min(4, count - offset) }, (_, i) => this.bookPage(`${root}/book-page?page=${offset + i}`)));
            for (let html of batch) {
                html = html.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, '').replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe\s*>/gi, '').replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
                const resourceUrl = (value: string): string | undefined => {
                    const decoded = value.replace(/&(?:amp|#38|#x26);/gi, '&');
                    const resource = decoded.match(/\/api\/book\/(\d+)\/book-resources\?([^#]+)/i);
                    if (!resource || resource[1] !== id) return undefined;
                    const file = resource[2]!.split('&').find(part => part.startsWith('file='))?.slice(5);
                    if (!file) return undefined;
                    let name: string;
                    try { name = decodeURIComponent(file.replace(/\+/g, ' ')); } catch { name = file; }
                    return `${server()}${root}/book-resources?file=${encodeURIComponent(name)}&apiKey=${encodeURIComponent(apiKey())}`;
                };
                html = html.replace(/(\s(?:src|href|xlink:href)\s*=\s*)(["'])([^"']+)\2/gi, (original: string, prefix: string, quote: string, value: string) => {
                    const url = resourceUrl(value);
                    return url ? `${prefix}${quote}${url.replace(/&/g, '&amp;')}${quote}` : original;
                });
                pages.push(html);
            }
        }
        let toc: unknown;
        try { toc = await this.request(root + '/chapters'); } catch {}
        return linkBookPages(pages, toc, id);
    }
    cover(id: string) { return coverUrl({ url: server(), key: apiKey() }, id); }
    image(id: string, page: number) { return `${server()}/Reader/image?chapterId=${encodeURIComponent(id)}&page=${page}&apiKey=${encodeURIComponent(apiKey())}&extractPdf=true`; }
}
