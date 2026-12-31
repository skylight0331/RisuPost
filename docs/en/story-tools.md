# RisuPost reading and story tools

[한국어](../ko/story-tools.md) · [Assistant and illustration settings](post-tools.md) · [Home](../../README.en.md)

| Goal | Start here |
| --- | --- |
| Locate text in a chat or lorebook | [Ctrl/⌘ + F](#find-in-chat-and-lorebooks) |
| Add scenery to the chat | [Book icon → Pixel scenery](#pixel-scenery) |
| Fix a typo in the middle of a long reply | [The pencil beside the paragraph](#edit-a-paragraph) |
| Read a chat as a book or a game | [The book icon in chat](#pick-up-where-you-left-off) |
| Remember who made a promise, and when | [Catch up and World wiki](#catch-up-and-world-wiki) |
| Check whether the AI made a decision for you | [Review replies](#review-replies) |
| Turn a conversation into an episode | [Webtoon & manga](#webtoon-and-manga) |
| Copy just one conversation from another library | [Settings → Data & devices → Bring your chats](#bring-your-chats) |

Use Settings search or browse **AI & conversation**, **Story & creation**, **Appearance & controls**, **Data & devices** and **Advanced & support**. Pin frequently used pages. Recently viewed pages appear on the overview as well.

For the familiar settings menu, select **Return to the previous layout** at the top of the list. On a phone, go back one level from a settings page to see the list. **Switch to the new settings layout** is in the same place. Both layouts use the same settings. The choice stays on this device and leaves the chat interface and theme unchanged.

![The button to return to the previous layout at the top of the settings menu](../../assets/readme/story-settings-ko.png)

## Find in chat and lorebooks

Press `Ctrl + F` or `⌘ + F` in a chat. On a portrait phone, open **⋯ → Find in chat or lorebooks**. The composer also offers **☰ → Manage chat → Find in chat or lorebooks**.

- **Chat** searches the current greeting and message sources. The first occurrence is highlighted as you type. Each occurrence counts separately, even within one paragraph. Search for `silver compass` to find `silver **compass**` across a change in emphasis. Use the arrows, Enter or F3 to navigate. Hold Shift with either key to go back. The results list shows excerpts and source line numbers.
- Use **Filter** for bookmarks, branches, artwork or truncated turns. Choose the same filter again to clear it. The pencil beside an editable AI result opens the matching paragraph with the exact text selected. If translation or markup prevents a reliable match, check the source excerpt.
- Switch to **Lorebook** to search the current character, this chat, global lorebooks and enabled modules. Choose a source to narrow the results. Edits in this panel save directly to the source. Global and module changes can affect other chats using the same data.
- In a lorebook editor, `Ctrl/⌘ + F` searches that book. It includes entry and folder names, primary and secondary activation keys, and body text. Matching folders open temporarily and the editor scrolls to the word. Select the pencil to edit. After replacing a match, press F3 or choose **Continue from this edit** to reach the next one. Inside module settings, save the module as usual.
- Esc closes the list first, then the search. Your manually expanded folders stay open. Reordering is disabled during a search. Search and highlighting run on your device.

## Chat menus

Open **☰** in the composer. **AI & illustrations** contains the assistant and illustration gallery. **Manage chat** contains modules, chat lists and turn navigation. **Input & attachments** contains translation and uploads.

Right-click or long-press a message. **Read & use** groups reading, review and translation actions. **Manage message** contains branching and disabling. On phones, use the back button at the top of a submenu to return to the previous list.

## Edit a paragraph

1. Once the reply finishes, hover over a paragraph or tap it. Select the **Edit paragraph** pencil to open an editor in place.
2. Edit the original text and select **Save** or press `Ctrl/⌘ + Enter`. A blank line starts a new paragraph. If you cancel, you can keep a draft or discard it.
3. Use the save notification to undo. If the original changed while you were editing, compare the earlier text, the latest version and your edit before deciding what to keep. You can copy your edit out.

If you reload this tab while editing, reopen the paragraph to check for a draft. Only the part you are editing is held in the tab until saving finishes. Save before closing the tab or switching devices.

Right-click or long-press a message to use **Edit this paragraph** or **Choose a paragraph**. In selection mode, use ↑/↓ and Enter. When translation, repeated text or formatting makes the match ambiguous, select the passage in the original. Use the full editor to inspect protected ranges.

In **Settings → Story & creation → Reading & story tools → Paragraph editing**, choose whether the pencil follows hover and taps, stays by the text, or appears only in the menu.

The same sample conversation in the paragraph editor, ebook reader and relationship graph. Screenshots use the Korean interface.

<p align="center">
  <img src="../../assets/readme/story-paragraph-ko.png" alt="Editing paragraph 90 of a long reply on a phone" width="31%" />
  <img src="../../assets/readme/story-reader-ko.png" alt="Reading the same conversation on a paper background" width="31%" />
  <img src="../../assets/readme/story-wiki-ko.png" alt="Following the source of a relationship in the wiki" width="31%" />
</p>

## Pick up where you left off

Select the book in chat for **Reading & story tools**. To start partway through a conversation, choose **Read & use → Read here · Story tools** in the message menu. The existing immersive view is also available here.

Set a **read marker** to tell the wiki and recap how far they may look. Only mark the very last message if you have actually read it. If you edit the source or switch answer variants, the app keeps the portion that still matches and lets you reset the marker.

Story tools separate prose from control text such as `<dm-memo>` blocks, `*fx*` cues, status fields and image commands. Unfamiliar plugin markup is classified by structure. Commands written like ordinary dialogue may slip through. Dialogue in other languages is preserved. Check the request preview when working with sensitive passages.

### Pixel scenery

Open **Pixel scenery** from the book icon or story settings. Chat and visual novel switches are independent on this device. Chat scenery starts off. Turning off visual novel scenery preserves saved scene choices.

**Story** follows explicit tags and infers place, weather and time from untagged replies. **Tags** follows valid cues such as `<bg>station/snow/blue</bg>`. When one reply has multiple scenes, the backdrop follows the passage in view. **Fixed** keeps your chosen scene. Switching scenery runs locally and leaves the original messages intact.

**Background dimming** covers the entire chat area and defaults to 64%. The visual novel starts at 36%, reduced to 27% in darker scenes with night adaptation enabled.

### Ebook reader

- Tap the sides of the page or swipe to turn pages. By default, the center opens the controls. Keyboard shortcuts include the arrow keys, Page Up/Down and Space. Use **Contents and bookmarks** to revisit an earlier passage and return to your place.
- Open **Aa** and start with Paper, Night train, Desktop or Dialogue. Customize the font, size, line height, paragraph and letter spacing, margins, column width, indentation, text and paper colors, speaker labels and illustrations. Try vertical writing or a two-page spread. Imported fonts stay on this device.
- Choose a left- or right-handed layout or assign tap zones yourself. Test each zone without turning the page. Save your own styles by name and apply one to this device or just this conversation.

### Visual novel

<p align="center">
  <img src="../../assets/readme/story-vn-film-ko.png" alt="Projection room with subtitles" width="31%" />
  <img src="../../assets/readme/story-vn-radio-ko.png" alt="Midnight broadcast with separate speech panel" width="31%" />
  <img src="../../assets/readme/story-vn-flower-ko.png" alt="Floral bookmark with bordered text box" width="31%" />
</p>

Choose from Afterglow, Cinema, Hardcover, Face to face, Night radio, Pressed flower, Cut-in, Quiet reading, Together and Inbox. Tap to advance or use **Auto**. **Skip read** only skips passages you have read. **Log** revisits an earlier line.

Narration has a blank nameplate. Use **Scene** to correct a speaker or select **No name**. Apply the correction to earlier lines when appropriate. Your edits take priority over AI suggestions and leave the chat intact.

#### Directing replies

- At launch, check the model and input and choose **Play with AI** or read without sending a request. In **AI direction → Settings**, choose off, on request or automatic direction on open. Use the current chat’s main, submodel, other auxiliary, emotion or translation connection.
- Each section contains up to 16 lines of the reply. Requests can include two preceding lines, character and asset names, direction notes and, if enabled, matching lore. The director receives text only. The automatic limit starts at 30 calls per chat per day. Automatic repair can add one request per section.
- Completed sections are reused. You can start reading immediately and direct missing sections later. To change one reaction, enter notes for that line and use **Retake this line**. **Undo retake** restores the earlier staging.
- Time cues by picking a word and actor. The listener can change expression or display a reaction when the speaker reaches that word. Set separate responses for the first and second taps on the head, face, shoulder and hands, or ask the model for suggestions.

#### Cast, backgrounds and sound

- Set names, aliases, expression art, mirroring, position and scale. Adjust color tolerance and edges for simple backgrounds, then brush away or restore remaining areas. Choose a fallback silhouette and outfit for extras.
- **Pixel backgrounds** support 241 places, 12 times of day and 30 weather options. Follow existing `<bg>place/weather/time</bg>` cues or pick a starting view and individual scenes. On a phone, use the recommended crop or pan horizontally. Choose higher resolution for detail, up to 4K on supported devices. Reduce the frame rate or weather effects if the device gets hot.
- Configure typing sounds, per-character speech and effects. Replacement audio can be up to 4 MB per file. Connected speech services may charge for playback. Check auto-advance, art waiting and shortcuts in playback settings.
- The scene album shows art encountered so far and links back to the scene. Pin status fields on screen. To draw a still, open the illustration action for the current line, write or request a description, review references and tags, then request one image. Image requests can incur additional charges.

Reply from the final scene. If the original chat has a draft or attachment, finish it in the regular input box. Switching variants changes the active reply in chat. Regenerating makes another model request.

## Catch up and World wiki

**Catch up** uses the original passages and wiki up to your read marker to show the last scene, people, promises and open questions. Choose short, regular or full. Follow an evidence link to return to the original text. Under **Length and reminders**, change or disable the reminder for this conversation. The default is seven days. The initial view runs locally.

1. Set a message and paragraph with **Mark through here**. When rereading, the recap stops at the current location. Choose **Include previously read text** to extend it through your previous read marker.
2. Select **Recap with review**, then a recent range or all read text. Check the inputs and call count, and press **Request summary**. The model drafts, audits the draft against the text and revises it. Long passages require additional grouped reviews and synthesis.
3. In the same view, keep the same source and model to **Resume recap** from the last completed stage. Follow evidence links to check the source and use **Delete cached summary** to remove the result.

In **World wiki** you can build a reference for this chat.

1. Add a record yourself. Enter a person or event, the key fact and an exact quote. Use the subject, action and recipient to draw a directional relationship. Record who saw or heard it to filter the wiki by character perspective.
2. To ask your submodel for help, choose the latest 30 entries, everything read, or a custom range. Check the text and number of requests first. Review candidates before keeping them. Automatic indexing preserves your own edits.
3. Switch between discovery order and event order on the timeline. Set event order manually for flashbacks. Move the cutoff back to see what was known earlier. Review contradictions and guesses against the source.

## Review replies

Choose an AI reply or one paragraph. In the rules, enable only the checks you want. These include names, repetition, the AI speaking for you, continuity, tone, choice numbering and language. For example, enter “Leave my decision open until I answer” and attach an earlier passage or a quotation from the wiki.

Run a one-time check and compare each suggestion with the original. Apply only selected phrases, edit manually or leave them alone. Resolve overlapping suggestions individually. If the original or evidence changed, run a new check. Up to 32 checks are kept on this device. Deleting the history also removes its restoration data for automatic fixes.

### Automatic requests and cost

Automatic indexing and review start **off**. In each tool, confirm the model, what it will receive and the daily limit. Consent applies only to this conversation on this device.

| Option | When it runs |
| --- | --- |
| Wiki indexing | Once per eight newly confirmed, fully read messages after activation. Set a daily limit of 1–3 requests. |
| Review new replies | At most once per new AI reply requested on this device, possibly before you read it. Set a daily limit of 1–10. |
| Combined limit | Set 1–10 automatic requests per chat per day across both tools. The first applicable limit stops requests. |

Suggestion mode leaves the text untouched. Automatic correction waits up to eight seconds before display. It only applies validated, explicitly allowed fixes for fixed spellings, consecutive repeated narration and choice numbers. Review agency, tone and continuity yourself. You can restore the original automatically corrected reply.

Usage records travel with the chat. Manual requests, ordinary chat and image requests are separate from this limit. Providers and request logs may keep the information sent. Stopping a request after dispatch may still incur charges.

Activity cards at the top of the screen also cover built-in tools and plugin requests made through Risu APIs. Independent plugin traffic can fall outside this display. Stopping a request may still incur charges for work already submitted.

## Webtoon and manga

![The three-panel manga storyboard and lettering before adding artwork](../../assets/readme/story-webtoon-ko.png)

1. Start a new episode and select passages. A vertical webtoon reads down the screen. Japanese manga begins at the top right. Let the app group panels automatically or specify a range from one to six. **Create AI storyboard** requests adaptation, staging and image direction in sequence for each group. Hesitation might become a silent close-up of a hand stopped at the doorknob. Use **Preview requests** to check the input and call count. **Build storyboard locally** works without model calls.
2. Split, combine or reorder panels. Refine a panel or page with direction notes, or insert a silent transition between two scenes. Set episode-wide location descriptions and character outfits. Accept only useful suggestions. Editing dialogue in the work leaves the chat unchanged.
3. Pick art from the gallery, import an image or confirm a text-only panel. For **V5**, first connect NovelAI V5 in [illustration settings](post-tools.md). Describe the picture in English or Japanese. Keep dialogue separate for lettering. Check characters, references and the actual image prompt. Each request produces one panel or a whole manga page. You can crop a single page illustration into panels and adjust the crop for each.
4. Position speech balloons, captions, thoughts and tails. Mark faces or other areas to protect from lettering. Adjust webtoon gaps and aspect ratios or manga panel divisions, reading direction and halftone. To try the other format, make a copy from the episode list.
5. Compare against the source for missing and duplicate dialogue. Check for empty panels, clipped text and collisions before finishing. Export the current image as PNG or all images as ZIP. Webtoon images are 1080px wide with a maximum height of 4096px per section. Manga pages are 1440×2048px.

**Resume storyboard** continues after the last completed step. To fill missing artwork, choose individual panels or whole pages. Panels with art and text-only panels are skipped. A whole-page request requires all panels on that page to be empty. Review the number of images and references before starting. Completed images remain in the gallery if you stop. Compare and restore prior artwork without calling a model. Layout sketches stay out of the final export.

Episode layouts and lettering live on this device. Original artwork is managed through the chat gallery. A version may be hidden if the selected source text or active reply changes. Export finished pages before moving devices or clearing browser data.

## Bring your chats

Close the source app or server normally first. Select **Bring your chats** at first launch or in **Settings → Data & devices**.

1. On desktop, scan the current user's known storage locations. Conversations are read after you choose a source. If you use a relocated store or run a separate server, select its data or `save` folder directly.
2. Choose characters, individual chats, personas, lorebooks, modules, prompts or themes. A selected chat can bring its original character or be attached to an existing one. Attaching keeps the existing character's description and settings.
3. Compare additions, previous imports, unavailable items and missing media or links. Check whether your destination is the current browser, PC or connected server. **Add selected items** leaves the source and existing entries intact.
4. Open the imported chat. If saving is unconfirmed, retry verification from the import history on this device before importing again. **Undo this import** previews the items that can be removed. It keeps edited chats and required characters and leaves shared media files alone.

| Source | Availability |
| --- | --- |
| RisuAI, Haejeok, RisuNest on desktop | Scan standard locations or select a folder. Discovery depends on the installation and store. |
| RisuSave, PocketRisu SQLite KV, PocketRisu-Kei, RisuNest, Haejeok, RisuBard/RisuVault, Fastify | The reader checks the storage layout. Select the enclosing folder for SQLite so companion files can be checked. The dedicated RisuTanium format is detected only. |
| RisuAI account | Sign in on a server that offers this option. The entire save document is temporarily read through the server for listing. Selected attachments are requested at one file per second. Images stored only in another browser are unavailable. |
| Browser, phone or existing backup | Other sites’ and apps’ private stores are inaccessible. Choose an accessible folder, an existing RisuAI `.bin` or `.risudat` backup, or JSON. Restore encrypted web backups through web storage management. |

If personas or modules are missing, check the source data directory. The importer checks separate system records and older formats in Haejeok, split members in the active RisuNest generation, and individual RisuBard or RisuVault files missing from the sidebar. Select only the rooms you need. The importer processes chats and media in batches.

API keys, sign-ins, executable scripts, custom CSS and permissions are excluded. Imported modules start disabled. Text you typed into chats and notes remains. If media is missing, you can still copy the text. Branches without their parents become independent chats. Missing modules and presets may affect display and replies.

## Moving between devices

Reading progress and bookmarks, styles, wiki, review history, episode edits and import receipts default to local storage. Enable **Share progress and bookmarks for this chat** to carry progress in the chat. To share wiki entries and quotes up to the current cutoff, save a copy under wiki management and open it on the other device. Private notes and automatic permissions are excluded. Shared progress and wiki copies travel when the chat itself is synced or backed up.
