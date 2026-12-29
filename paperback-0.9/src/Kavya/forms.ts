import { AdvancedSearchForm, Form, Section, InputRow, ToggleRow, SelectRow, ButtonRow, LabelRow, closureSelector, type FormSectionElement, type JSONObject } from '@paperback/types';
import { apiKey, option, type Options } from './client';
import type { SearchTag } from '../../../src/Kavya/SearchCore';
export interface Filters extends JSONObject { tags?: SearchTag[] }
export type TagGroup = { id: string; title: string; tags: SearchTag[] };
export class SettingsForm extends Form {
    private toggle(key: keyof Options, title: string, refreshDiscover = true) {
        return ToggleRow(key, { title, value: Boolean(option(key)), onValueChange: closureSelector(this, key, async value => {
            if (Boolean(option(key)) === value) return;
            Application.setState(value, key);
            if (refreshDiscover) Application.invalidateDiscoverSections();
        }) });
    }
    override getSections(): FormSectionElement<unknown>[] {
        return [Section({ id: 'server', header: 'Server Settings' }, [
            InputRow('address', { title: 'Server URL', value: option('kavitaAddress'), onValueChange: closureSelector(this, 'address', async value => { Application.setState(value.trim(), 'kavitaAddress'); }) }),
            InputRow('key', { title: 'Auth Key', value: apiKey(), isSecureEntry: true, onValueChange: closureSelector(this, 'key', async value => { Application.setSecureState(value.trim(), 'kavitaAPIKey'); }) }),
            InputRow('pageSize', { title: 'Page Size', value: String(option('pageSize')), onValueChange: closureSelector(this, 'pageSize', async value => { const n = Number(value); Application.setState(Number.isInteger(n) && n > 0 ? Math.min(n, 200) : 40, 'pageSize'); }) }),
        ]), Section({ id: 'browse', header: 'Source Options' }, [
            this.toggle('showOnDeck', 'Show On Deck'), this.toggle('showRecentlyUpdated', 'Show Recently Updated'), this.toggle('showNewlyAdded', 'Show Newly Added'), this.toggle('showReadingLists', 'Show Reading Lists'), this.toggle('showSmartFilters', 'Show Smart Filters'), this.toggle('showCollections', 'Show Collections'), this.toggle('enableManagedCollections', 'Enable Managed Collections', false), this.toggle('excludeUnsupportedLibrary', 'Exclude Book & Novel Type Libraries'),
        ]), Section({ id: 'search', header: 'Search' }, [this.toggle('enableRecursiveSearch', 'Enable Recursive Search', false)]), Section({ id: 'chapterDisplay', header: 'Chapter Display' }, [
            SelectRow('chapterProgressDisplay', {
                title: 'Kavita Chapter Progress', value: [option('chapterProgressDisplay')], layout: 'list', minItemCount: 1, maxItemCount: 1,
                items: [{ id: 'details', title: 'Details only' }, { id: 'version', title: 'Chapter version' }, { id: 'title', title: 'Chapter title' }],
                onValueChange: closureSelector(this, 'chapterProgressDisplay', async value => {
                    if (value.length === 1 && ['details', 'version', 'title'].includes(value[0]!)) { Application.setState(value[0], 'chapterProgressDisplay'); this.reloadForm(); }
                }),
            }),
        ])];
    }
}
export class SearchForm extends AdvancedSearchForm {
    private selected: SearchTag[];
    constructor(private groups: TagGroup[], metadata?: Filters) { super(); this.selected = metadata?.tags ?? []; }
    override getSections(): FormSectionElement<unknown>[] {
        return this.groups.filter(group => group.tags.length > 0).map(group => Section({ id: group.id, header: group.title }, [SelectRow(group.id, {
            title: group.title, value: this.selected.filter(tag => tag.id.startsWith(group.id + '-')).map(tag => tag.id),
            layout: 'list', items: group.tags.map(tag => ({ id: tag.id, title: tag.label })), minItemCount: 0, maxItemCount: group.tags.length,
            onValueChange: closureSelector(this, group.id, async value => { const ids = new Set(value); this.selected = this.selected.filter(tag => !tag.id.startsWith(group.id + '-')).concat(group.tags.filter(tag => ids.has(tag.id))); }),
        })]));
    }
    override getSearchQueryMetadata(): Filters { return { tags: this.selected }; }
}
export class ProgressForm extends Form {
    private rating: string;
    private review: string;
    private status = '';
    constructor(private details: any, private submit: (rating: number, review: string) => Promise<void>, private books?: { read: boolean }[]) { super(); this.rating = String(details.userRating ?? 0); this.review = details.userReview ?? ''; }
    override getSections(): FormSectionElement<unknown>[] {
        return [Section({ id: 'info', header: 'Info' }, [LabelRow('series', { title: 'Series ID', value: String(this.details.id) }), LabelRow('library', { title: 'Library ID', value: String(this.details.libraryId) }), (this.books ? LabelRow('pages', { title: 'Books Read', value: `${this.books.filter(row => row.read).length} / ${this.books.length}` }) : LabelRow('pages', { title: 'Pages Read', value: `${this.details.pagesRead} / ${this.details.pages}` }))]), Section({ id: 'review', header: 'Rating & Review', footer: this.status }, [
            InputRow('rating', { title: 'Rating (0–5)', value: this.rating, onValueChange: closureSelector(this, 'rating', async value => { this.rating = value; }) }),
            InputRow('reviewText', { title: 'Review', value: this.review, onValueChange: closureSelector(this, 'reviewText', async value => { this.review = value; }) }),
            ButtonRow('save', { title: 'Save', onSelect: closureSelector(this, 'save', async () => { try { const rating = Number(this.rating); if (!Number.isFinite(rating) || rating < 0 || rating > 5) throw new Error('Enter a rating from 0 to 5.'); await this.submit(rating, this.review); this.status = 'Saved'; } catch (e) { this.status = String(e); } this.reloadForm(); }) }),
        ])];
    }
}

export class ReadingListProgressForm extends Form {
    constructor(private rows: { read: boolean }[], private books = false) { super(); }
    override getSections(): FormSectionElement<unknown>[] {
        return [Section({ id: 'readingList', header: 'Reading List' }, [LabelRow('read', { title: this.books ? 'Books Read' : 'Chapters Read', value: `${this.rows.filter(row => row.read).length} / ${this.rows.length}` })])];
    }
}
