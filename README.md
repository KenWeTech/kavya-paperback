### About this fork

I originally started this personal fork to fix a tracking issue I encountered after updating Kavita past v0.8.8.3 (I first noticed it on v0.9.0.2). Searching for a newly bookmarked comic or manga when setting up tracking returned no results, preventing reading progress from syncing with Kavita. I also integrated Reading List support that had been pending in the original repository.

With development of the original extension (for 0.8) having stalled, this fork has grown into an ongoing continuation of Kavya. It now includes fixes for newer Kavita releases, improved search and tracking, continued support for Paperback 0.8, Smart Filters and Kavita Collections in Home/Discover for both versions, and a native Paperback 0.9 extension with EPUB reading and Managed Collections support in the Paperback Library.

Kavya was originally developed by [ACK72 (aitopu34)](https://github.com/ACK72). This fork is maintained by [KenWeTech](https://github.com/KenWeTech) to continue development of the [original Kavya project](https://github.com/ACK72/kavya-paperback).

##### My themes for Paperback are available here: [`https://github.com/KenWeTech/themes-paperback`](https://github.com/KenWeTech/themes-paperback)

##### Paperback Collection Extractor: [`https://github.com/KenWeTech/Paperback-Collection-Extractor/`](https://github.com/KenWeTech/Paperback-Collection-Extractor/)

-----

# Kavya ![PB 0.8](https://img.shields.io/badge/version-1.3.9-green.svg) ![PB 0.9](https://img.shields.io/badge/version-2.0.10_(PB_0.9)-blue.svg)

Kavya, a [Kavita](https://www.kavitareader.com/) client extension for [Paperback](https://paperback.moe/).

## How to Install Extension in Paperback

Follow these steps to install the extension:

Step 1 -
**Prepare the App:**

Open the **Paperback** app so it is running in the background.

Step 2 -
**Install source:**

You can install the Kavya Paperback extension from the repository that matches your installed version of Paperback:

| Paperback Version | Kavya Version | Installation URL |
|---|---|---|
| 0.8 | 1.3.9 | [`https://KenWeTech.github.io/kavya-paperback`](https://KenWeTech.github.io/kavya-paperback) |
| 0.9 | 2.0.10 | [`https://KenWeTech.github.io/kavya-paperback/0.9`](https://KenWeTech.github.io/kavya-paperback/0.9) |

Open the appropriate link, add the repository to Paperback and install Kavya. Existing Paperback 0.8 users can continue using the original repository URL. Paperback 0.9 uses a separate repository built for its native extension SDK.

Step 3 -
**Finding Your Kavita API Key:**

Recent Kavita versions use named Auth Keys:

1. In Kavita, go to the **Admin Panel** (gear icon, top right)
2. Navigate to **Auth Keys / OPDS**
3. Use an existing key or create a new one with **+ New**
4. Copy the key value to paste it into Paperback's Kavya settings

Use a general-purpose Auth Key, not an image-only key. On older Kavita versions that use API keys instead, use your API key.

Step 4 -
**Configure Kavya Settings:**

In Paperback → Extensions → Kavya → Settings (the exact menu location may differ in Paperback 0.9):

| Setting | Value |
|---|---|
| Server URL | Your Kavita server URL (e.g. `https://kavita.example.com`) |
| API Key / Auth Key | Your Kavita Auth Key from Step 3 |
| Page Size | 20 for iPhone, 40 for iPad |

## Requirements

- Paperback 0.8 or 0.9 (use the corresponding extension repository).
- Stable version of Kavita (tested with [linuxserver/kavita](https://docs.linuxserver.io/images/docker-kavita)).

## Features

### Paperback 0.8 and 0.9

- Browse Kavita libraries, On Deck, Recently Updated Series, Newly Added Series and Reading Lists.
- Search by title, genre, tag and person. Multiple selected tags must all match, and title searches can be combined with tags.
- Optional recursive title search.
- Chapter-level reading progress synchronization with Kavita.
- Series ratings and reviews.
- Option to exclude Book and Novel type libraries.
- Kavita Smart Filters and Collections as Home/Discover sections.
- Versioned cover URLs to encourage fresh image downloads when title metadata is requested.

### Additional features in Paperback 0.9

- EPUB books and light novels through Paperback's text reader, including support for covers and embedded illustrations.
- Updated chapter-level tracking to retrieve reading progress from Kavita and send completed chapters back to Kavita.
- Individual Kavita chapter reading status, with configurable display in chapter details, version metadata or chapter titles, independent of Paperback's local read indicators.
- Advanced search and improved content metadata handling.
- Native Managed Collections support for synchronizing Kavita Collections with Paperback's Library, including supported membership changes.

## Smart Filters and Collections

These features can be enabled individually under Kavya's **Source Options**:

| Setting | Description |
|---|---|
| Show Smart Filters | Displays saved Kavita series-based Smart Filters as Home/Discover sections using their existing names, filter rules, sorting and limits. |
| Show Collections | Displays accessible Kavita Collections as individual Home/Discover sections. Browsing these sections does not change collection membership on Kavita. |
| Enable Managed Collections (Paperback 0.9 only) | Makes Kavita Collections available through Paperback's native Managed Collections functionality in the Library, with support for collection membership synchronization. |
| Exclude Book & Novel Type Libraries | Hides Book and Novel libraries from browsing and search, and excludes their series from Smart Filter results and collection responses. |

Show Smart Filters and Show Collections are available in both versions and are disabled by default. Enable Managed Collections is a separate, optional Paperback 0.9 feature, also disabled by default.

- **Home/Discover:** Enable **Show Collections** to browse Kavita Collections and refresh Home/Discover if needed.
- **Library (Paperback 0.9 only):** Enable **Enable Managed Collections**, then use Paperback's Managed Collections interface to link and synchronize collections provided by Kavya. Use **Sync Managed Collection** on an already-linked collection to refresh it. Enabling the setting alone does not automatically import collections or convert existing local collections into managed collections.

You can use either feature independently or enable both.

Kavita remains the source of the Smart Filter definitions and collection memberships. Managed Collections supports adding, removing and moving series between writable collections. Collections owned by other users and externally managed or read-only collections are protected from modification. Removing the final member of a collection is blocked to prevent Kavita from deleting the collection.

## Kavita Chapter Progress (Paperback 0.9)

Under Kavya's settings, open **Chapter Display → Kavita Chapter Progress** to choose how individual chapter reading status from Kavita is displayed:

| Option | Description |
|---|---|
| Details only (default) | Shows Kavita progress in the chapter's additional information without changing the chapter title or version. |
| Chapter version | Displays Kavita progress using the chapter version field. |
| Chapter title | Appends Kavita progress to the chapter title. |

Both Chapter version and Chapter title display the actual per-chapter status from Kavita (Read, Unread or partial reading progress). This is separate from Paperback's own read status and is useful when chapters have been skipped. Refresh the series' chapter list after changing the display setting.

Changing the display option does not modify reading progress, chapter IDs or automatic tracking. Paperback 0.8 retains its existing chapter progress display.

## Setting up Page Size

Set up Page Size in the Kavya settings page: 20 for iPhone and 40 for iPad (default is 40).

## Supported Formats

| Content | Paperback 0.8 | Paperback 0.9 |
|---|---|---|
| Manga and comics (CBZ, CBR, ZIP) | Image reader | Image reader |
| PDFs | Image reader | Image reader |
| EPUB books and light novels | Not supported | Text reader |
| Book / Novel libraries | Limited to supported image-based formats | Supported for compatible formats |

PDF pages are rendered as images by Kavita. Paperback 0.9 reads EPUB content through Kavita's book reader API rather than converting text into images.

Enable **Exclude Book & Novel Type Libraries** in the Kavya source settings if you prefer to hide these libraries entirely. In Paperback 0.9, this is a browsing preference rather than a requirement for reading manga and comics.

## Limitations

- In Paperback 0.8 only, bookmark the series and configure tracking individually to synchronize reading progress with Kavita. Paperback 0.9 uses integrated tracking and does not require bookmarking or manually linking each series to a tracker.
- In Paperback 0.8, tracking only works when you read the comic in the viewer (does not work with Mark as Read).
- Paperback 0.9 tracking exchanges completed-chapter progress, not exact reading pages or positions within an EPUB. Its tracker reports a single last-read chapter rather than the read/unread status of every individual chapter. The separate Kavita Chapter Progress display shows individual server-side chapter statuses without changing this tracking behavior.
- Mixed comic and EPUB Reading Lists may be limited by Paperback assigning one content type per title. EPUB and PDF chapters containing multiple book files are not supported.
- Smart Filter support is currently limited to series-based filters.
- On affected Kavita 0.8.4+ versions, the server maps the Colorist filter to Inker. People credited only as colorists may not appear in person search results.
- Existing Paperback bookmarks may retain outdated cover images or content ratings until their title metadata is refreshed. This can affect older bookmarks even when newly bookmarked titles display correctly. Kavya returns cover URLs with a daily cache revision to encourage fresh downloads when Paperback requests title metadata; it cannot force a bulk library refresh or invalidate Paperback's local library cache.
