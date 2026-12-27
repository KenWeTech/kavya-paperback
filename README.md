### This is a personal fork to fix an error I encountered when adding a new comic/manga for tracking. It resulted in no search results and an error message, leaving you unable to track what you bookmarked, which is required for syncing read status. This error occurred after updating Kavita past v.0.8.8.3 (I personally noticed it on version v0.9.0.2). I also included the Reading List support that has been stuck in limbo on the main repo since last year.

This fork also includes updated Kavita search support and separate extensions for Paperback 0.8 and 0.9.

##### My themes for Paperback are available here: [`https://github.com/KenWeTech/themes-paperback`](https://github.com/KenWeTech/themes-paperback)

-----

# Kavya ![PB 0.8](https://img.shields.io/badge/version-1.3.8-green.svg) ![PB 0.9](https://img.shields.io/badge/version-2.0.0_(PB_0.9)-blue.svg)
Kavya, A [Kavita](https://www.kavitareader.com/) client extension, for [Paperback](https://paperback.moe/)



## How to Install Extension in Paperback

Follow these steps to install the extension:

Step 1 -
**Prepare the App:**

Open the  **Paperback**  app so it is running in the background.

Step 2 -
**Install source:**

You can install the Kavya Paperback extension from the repository that matches your installed version of Paperback:

| Paperback Version | Kavya Version | Installation URL |
|---|---|---|
| 0.8 | 1.3.8 | [`https://KenWeTech.github.io/kavya-paperback`](https://KenWeTech.github.io/kavya-paperback) |
| 0.9 | 2.0.0 | [`https://KenWeTech.github.io/kavya-paperback/0.9`](https://KenWeTech.github.io/kavya-paperback/0.9) |

Open the appropriate link, add the repository to Paperback and install Kavya. Existing Paperback 0.8 users can continue using the original repository URL. The 0.9 extension uses a separate native repository and becomes available once its build is published.

Step 3 -
**Finding Your Kavita API Key:**

Kavita 0.8+ uses named Auth Keys:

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
- Paperback 0.8 or 0.9 (use the corresponding extension repository)
- Stable version of Kavita (Tested with [linuxserver/kavita](https://docs.linuxserver.io/images/docker-kavita))


## Features

- Browse Kavita libraries, On Deck, Recently Updated Series, Newly Added Series and Reading Lists.
- Search by title, genre, tag and person. Multiple selected tags must all match, and title searches can be combined with tags.
- Optional recursive title search.
- Chapter-level reading progress synchronization with Kavita.
- Series ratings and reviews.
- Option to exclude Book and Novel type libraries.

## Setting up Page Size
Set up page size in kavya setting page, 20 for iOS and 40 for iPadOS (Default is set to 40)

## Limitations

- Each series you want to track has to be added to a collection and tracking configured in Paperback.
- In Paperback 0.8, tracking only works when you read the comic in the viewer (does not work with Mark as Read).
- On affected Kavita 0.8.4+ versions, the server maps the Colorist filter to Inker. People credited only as colorists may not appear in person search results.
- The native Paperback 0.9 extension is new and has not yet been fully tested on-device.

## Unsupported Formats

Kavya currently delivers image-based pages in both Paperback versions. The following content types will **not** work through this extension:

- **EPUB** — EPUBs are reflowable HTML/text documents that require a dedicated renderer. Kavita serves them through its own web-based reader. Kavya does not currently implement EPUB delivery. Attempting to open an EPUB chapter will result in every page returning a 404 error.
- **Book/Novel libraries** — Libraries of type Book or Novel in Kavita are primarily EPUB-based and will have the same issue.

**What does work:**
- Manga and comics (CBZ, CBR, ZIP — image-based)
- PDFs (Kavita extracts each page as an image server-side)

To keep your home screen clean, enable **Exclude Book & Novel Type Libraries** in the Kavya source settings. This hides unsupported libraries entirely.
