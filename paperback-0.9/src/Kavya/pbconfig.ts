import { ContentRating, SourceIntents, type ExtensionInfo } from '@paperback/types';
export default {
    name: 'Kavya',
    version: '2.0.10',
    description: 'Kavita client extension for Paperback',
    icon: 'icon.png',
    language: 'en',
    contentRating: ContentRating.EVERYONE,
    capabilities: [SourceIntents.CHAPTER_PROVIDING, SourceIntents.PROGRESS_PROVIDING, SourceIntents.SEARCH_RESULT_PROVIDING, SourceIntents.DISCOVER_SECTION_PROVIDING, SourceIntents.SETTINGS_FORM_PROVIDING, SourceIntents.MANAGED_COLLECTION_PROVIDING],
    badges: [],
    developers: [{ name: 'KenWeTech', website: 'https://github.com/KenWeTech', github: 'https://github.com/KenWeTech' }],
} satisfies ExtensionInfo;
