var e=`# RisuPost assistant and chat tools

Open the assistant from Home, chat or settings. In the new layout, the Prompt shortcut sits between Home and Persona. Use the picture icon on a message to illustrate it. Open **AI & illustrations → Illustration gallery** in the chat menu. Save any assistant suggestions you want to keep before closing the panel.

## Offline search and performance

Use **Search app** for settings and help. Choose a settings result to go there. Look up a CBS function or alias for examples from this version. See [Writing characters](bot-writing.md). When using a model, expand **Guides shared with the model** to see the excerpts it received. **Performance** shows timings for this launch, counts for the current conversation and bot, the largest active modules by entry count and enabled plugins by source length. Size alone cannot tell you which script is slow.

Choose **Review suggested settings** to compare display limits and streaming frequency. You can select just a few changes and undo them while the panel stays open. These recommendations leave prompt length and enabled modules alone. Search and performance inspection run on this device.

## Asking the assistant

Choose the main or auxiliary model. Start with guides only, then enable sources you need. To revise a greeting, allow character data. To find a promise and suggest a chat note, allow the current conversation. Use the send button or Ctrl+Enter (⌘+Enter on Mac).

The model receives your question, relevant app information, excerpts from selected sources and up to three previous exchanges. Switching model slots or sources starts fresh on the next request. Information you type or allow the assistant to read may be sensitive. The provider you choose handles it. With follow-up lookups, each question can use up to three model calls. Turn these off for a single call.

**Review changes** shows the current and proposed values. Apply only the items you want. Edits can cover display and model preferences, character data, messages, greetings, lore, personas, bookmarks and notes. New lore-only modules start disabled. The assistant can draft a message for the composer. You decide whether to send it. The assistant has no tool for running scripts, reading API keys or deleting files.

Undo recent batches before closing the panel. If the original changed, ask again to avoid overwriting newer work. Closing during a running request discards its result. The provider may still charge for submitted work.

## Illustrations

1. Open **Settings → Illustration → Provider**. Choose a service and open **Provider details** for credentials, model and endpoint settings. The same provider serves other image generation features.
2. In **General**, choose **Illustration** or **Comic** and fill in **Art style tags**. Changes save automatically.
3. Select **Draw now** under **When you press Illustrate**. Press the picture icon on your own message or a reply, or right-click it and select **Generate illustration** or **Generate comic**. On mobile, hold the name or blank space in the message. The result appears below that message and in **Chat menu → AI & illustrations → Illustration gallery**. It leaves the message text intact.

With assistance on, a manual request asks the selected planning model for a prompt from the selected message. You can include up to four visible messages ending with that turn. Turn off **Use the auxiliary model for manual requests** to use embedded descriptions such as \`{{image_prompt::…}}\`, \`{{asset_prompt::…}}\` and \`<illustration>…</illustration>\`, falling back to the text of the selected message. Check for sensitive details before sending a message to an image service.

**Illustrate new replies** starts off for each chat and provider. With the chat open, each completed reply triggers one planning request. **Review** and **By paragraph** prepare a plan without sending a cast list. With **Draw now** and **Comic**, services such as SD WebUI also generate an image per panel or variation. Opening or importing a chat does not start a job. Submitted requests may incur charges even if you stop them.

For **NovelAI**, automation prepares descriptions for the last 12 replies. Use **Draw prepared illustration** or **Draw first panel** on the message. For multiple images, press **Draw next panel** or **Draw next variation** for each remaining image. This follows [NovelAI’s guidance for human initiation](https://image.novelai.net/docs/index.html).

## Place illustrations between paragraphs

1. Right-click a paragraph, or tap it on a phone and choose the picture icon. To use the main picture button, choose **Review** for one scene or **By paragraph** for multiple moments. Opening the planner runs locally.
2. In **Text**, search the reply and add up to six different paragraphs. **AI · Pick scenes once** replaces the plan with one to six new moments from the reply. Auto lets the planner decide how many. Very long replies are sampled. Check the omitted count and **What the planner sees → Raw input** before submitting.
3. **Direct selected once** covers the chosen paragraphs in one request. **AI · Direct this paragraph once** targets one. Review the selected text, direction, previous messages, previous staging and optional cast and outfit labels. Undo the proposal or write your own description without a model.
4. In **Cast**, drag a person or use the arrow keys to move them. Pick a form and outfit, then specify an action for this moment. **Use previous cast and blocking** carries clothing and position forward. **No cast** clears people for a scenery shot. Models without coordinates receive horizontal placement as text.
5. Check the camera, lighting, framing, seed, style, prompt and references. For each image, choose the paragraph, the end of the reply or the gallery alone. Draw one image at a time and continue to the next moment. **Save plan** keeps the scene setup without requesting an image. Each chat retains plans for up to 12 replies.

**Art planning model** can follow a role in the current chat. You can also search the plugins, presets, custom models and built-in models registered on this device. If the selected model disappears, choose a replacement. Analysis and image generation can each incur charges.

Redrawing keeps the earlier picture. Compare the two with the slider and switch variants in the chat without another request. You can lock the cast, outfits and framing during AI edits. **Inline image width** can use Auto or 30–100% without resizing the source file.

If saving a single illustration fails after the picture arrives, press **Retry saving only** or **Download image**. Reopen the gallery in the same chat if you closed the panel. The pending copy lives in memory. Save or download it before closing or reloading the app or tab.

## Reusing style tags

1. Enter a look under **Art style tags**. Open **Save & manage**, name it and press **Save tags**. Save another look under its own name, or update the first one.
2. In any chat, press a saved name to replace only the style tags. **Export all** includes names and style tags alone. **Import styles** accepts several JSON files and adds a number to conflicting names.
3. Use **Sub tags** for common lighting or backgrounds and **Additional tags** for details such as quality, or arrange the groups as you prefer. **Base prompt preview** shows all three blocks on one comma-separated line. The message description and direction follow them.
4. **Negative tags** go to a separate negative prompt on supported services. Other providers leave these tags saved for later.

Choose a cover from a file or the gallery to recognize a preset at a glance. Covers stay out of exported JSON. On compatible NovelAI models, you can opt in to using the cover as a style reference for a single image.

### Import tags or framing from a PNG

- **Read tags from PNG** and **Import character tags from PNG** read original Asset Maid and NovelAI generation records on this device. Choose up to 24 PNGs, each up to 32 MiB. Edited copies may have lost the metadata.
- Choose a base prompt, a character or either kind of negative prompt. Pick individual tags to append or replace and undo the last change if needed. **Style hints** runs locally. Optional AI selection sends the visible list of tags to the planning model. The file stays local.
- In **Cast → Import framing from PNG**, assign positions from the source to the current cast. Framing and seed have separate checkboxes. This action leaves the prompt, character tags and image references unchanged.

## Cast, looks and references

- In **Cast**, add a name or use **Find cast in lore**. RisuPost matches names and aliases against chat, character and active shared lore and the character profile. Review the selected sources. **Generate tags** sends them to the planning model. Include the current persona description by checking its box. **Extract traits and outfits** suggests separate looks that you can add to the wardrobe. Edit and apply or append the result. Labeled appearance fields can also be extracted locally.
- Choose **This chat**, **This character** or **All characters** for each card. Each scope holds 22 cards. Images use the first 22 matches for NovelAI V5 and the first six for other models. When names overlap, a chat card takes precedence over a character card, then a global card. Use **Character prompt** for roles or expressions, set a fixed appearance and individual exclusions, pick a position and save up to six forms with six outfits per form. **Pin appearance in this chat** sets a local choice for a shared card. Turn off automatic cast selection to use the default cast in every panel. NovelAI V4 and V5 support [separate character prompts](https://docs.novelai.net/en/image/multiplecharacters/). Other services use a combined prompt.
- **Draw now** supports one to four variations. Each uses a separate image request and increments a fixed seed. The gallery keeps all variants. Only the first appears in chat initially. Orientation, seed and sampling controls depend on the provider.
- Each chat can store 24 illustration presets. Import several JSON files at once and choose a name to apply one. Review chat-only cast and image tags in exported presets before sharing.
- In the gallery, **Use for next illustration** sends a reference to SD WebUI or NovelAI for the next manual job, including each image in that job. Automatic jobs skip this selection. Use **Clear reference** to cancel it.

### Import cast and wardrobes from Asset Maid

Open a conversation and go to **Settings → Illustration → Cast → Import cast from Asset Maid**. The button appears when the current character has an Asset Maid document in its lorebook. The preview runs locally, even with the plugin disabled.

1. Choose the destination. The default is **This chat**. Click a name to inspect its tags and tick the people, forms and outfits you want. For more than six people, search names and aliases and use **Select matches**. Changing the search keeps your earlier selections. Check the count outside the search results before importing. Enter any missing name. Default forms and outfits come first.
2. If a character already exists in this scope, select **Append forms to existing character** to keep the original card, aliases, active form and current outfit. To create a different character, change the name. Each scope holds up to 22 people with six forms per person and six outfits per form.
3. Choose **Import selected**. You can **Undo import** before leaving the confirmation screen. **View cast** opens the imported cards for editing.

The reader supports character lorebooks using the semantic v1 format of \`asset-maid.portable\` in Asset Maid 0.9.94.1 RisuPost r2. It copies names, aliases, visual prompts, exclusions and outfit tags. It leaves the original and any private notes, photos, connections, modules and history untouched. Reattach references manually. The preview shows supported text within the app’s length limits. When you request an image with an imported character, their selected tags go to the image provider.

Resolve conflicting source records in Asset Maid first. Legacy settings, group data and quarantined backups cannot be restored this way. If you have only the original PNG, try importing character tags from that file.

## Character references in NovelAI

1. Under **Provider → NovelAI model**, select V5 Full, V5 Curated or a V4.5 model.
2. Open **Cast → Character reference**. Add one or more images, use the current profile or select from the gallery. The first reference is enabled immediately. Enable other images individually. References follow the card’s scope and only go to panels where this character is active. Neither preset format exports these links.
3. Crop a reference to isolate one person in a group. You can restore the original. Select character, style, or both. V5 also supports outfit-only references and **Prefer same outfit**. V4.5 offers strength and fidelity.
4. [NovelAI’s reference guide](https://docs.novelai.net/en/image/precisereference/) lists an extra 5 ImageAnlas per reference for each image generated. Features from multiple people may blend. Choosing a gallery image for the next manual job overrides character references for that job.

## Comics and gallery

For a full episode across several messages, see [Webtoon & manga](story-tools.md#webtoon-and-manga). This section covers the comic action on a single message.

Under **General → Comic**, choose **Auto** to fit one to six panels to the dialogue and scene changes. Select **Set range** to narrow the limits. Setting both limits to three gives exactly three panels, for example. Existing fixed counts are preserved. Each panel uses one image request.

Set **Shot sequence** to **Auto** to let the planning model choose framing for each panel. With assistance off, manual requests use embedded image tags, paragraphs and action cues locally. Layout, reading order and panel orientation also have independent automatic settings. Automatic reading order starts on the right for Japanese and on the left for Korean and English.

The message icon generates each panel, then composes a single page. When enabled, balloons use quoted dialogue from the message. Open **Edit balloons and layout** to change the dialogue, shape, position and layout and save a copy. This reuses stored panels locally without another image request.

If interrupted, press **Resume illustration** to finish missing images, or discard the unfinished job in the gallery. Completed images retain their seeds.

Import several pictures at once, search by name, cast or seed, filter favorites, zoom or download the original. Hide an illustration and use **Show in chat** to choose a message and paragraph. If a translation or layout prevents an exact match, the picture appears after the message. Removing a gallery entry leaves shared image data available for other chats.

## Share an illustration as a PNG

Open a picture in the gallery and expand **Save a PNG for sharing**. The separate original download can contain the provider's generation notes.

- **Image only** is the default. The app creates a fresh PNG without the original text chunks or recognized NovelAI alpha-channel notes. Captions, signatures and dialogue visible in the drawing stay in the picture.
- **Style tags** includes only the text you leave in the editable style field.
- **Choose fields** lets you edit the scene and base tags, then select individual characters. Positions, negative tags and seed are separate options. Recipients can read the selected fields. Check names and dialogue before saving.

Tagged copies work with the PNG tag and framing importers in RisuPost and with the PNG reader in Asset Maid 0.9.94.1 RisuPost. Export runs locally without a model call. Copies leave out reference photos, their paths and the original generation record. Closing the sharing section or switching pictures restores **Image only**.

## Mobile app lock

Open **Settings → App → App lock → Turn on app lock** and authenticate. Opening or returning to the app requires verification. Use **Lock now** to cover the screen immediately. Turning the lock off also requires verification.

The app uses [Android device authentication](https://developer.android.com/identity/sign-in/biometric-auth) and [Apple device owner authentication](https://developer.apple.com/documentation/LocalAuthentication/LAPolicy/deviceOwnerAuthentication). Set a screen lock in the device settings first. If you subsequently remove it, register one again to open the app.

The lock applies to this device. It hides conversations in the app switcher and reply notifications. Android also restricts screenshots while the feature is enabled. A background reply can still finish. Manage server passwords and backups separately.

## Transfer by file

When the devices cannot be online together, open the same previously synced bot on each device. Use **Transfer by file** in the chat menu. Include unsent text if needed, prepare the encrypted file and save it. Keep the key separately using **Copy key** or **Show QR** before closing. The key cannot be recovered. Anyone who has the file and the key can read the chat.

On the receiving device choose **Transfer by file → Import**, select the \`.risuchat\` file you created, enter its key and check the preview. **Continue in a new chat** creates a separate conversation. The original chat and draft stay intact. The new copy may also appear on the first device after a normal sync.

The text copy includes messages, alternative responses, notes and bookmarks. Disabled messages and those hidden from the assistant are still in the file. Use device sync or backup for bots, artwork, attachments, local lore, modules, plugin state and model settings. Transfer limits are 48 MiB and 200,000 messages.

## Sharing an unsent draft

Both apps need version 1.0 or later and a direct pairing. Type in the composer, choose **Hand off with draft**, then select the receiving device by name and ID. Keep both apps open on a trusted connection. Resume on that device within ten minutes, choose **Preview draft**, and append the text or dismiss it. This keeps any existing input and leaves sending up to you.

Only typed text and translation (up to 64 KiB combined) can travel this way. Attachments stay local. Each server holds its transfer copy in memory for up to ten minutes. A new activation or a restart clears it. Accepted text becomes a normal local draft. For an indirect connection via another server, use **Transfer by file**.

## Background reply alerts

Allow notifications on your phone and enable **Background reply alerts** in the app. While the app is in the background, progress reflects the current phase and the amount received, when available. A non-streaming provider can go directly from waiting to done. Completion sounds follow system settings. Reply text previews are off by default. If the OS suspends the app, generation and notifications may pause. Reopen the app to check. Native alerts do not apply to web clients.

## Switching devices

For a single library, open **Settings → Device sync → Phone server** on the phone, choose a trusted private address and start sharing. Enter the address in the same menu on Windows or Linux. Choose **Open in app** or **Open in browser**. Verify the full SHA-256 fingerprint against the phone before entering the password in the new window.

The phone window reads and writes the latest data saved on the phone. Your local PC library stays in its original window. If another device has unsynced changes, finish syncing it first. Reopening the same server brings its window to the front. Save your changes and close that window before switching to a different server. Existing pairings stay enabled until paused. [Web and iPhone setup](web.md)

Edit on the screen marked active. On another screen, you can keep browsing in inactive mode. Its edits and drafts may not be saved or synced. Finish saving and generating on the original device, then activate the new screen before editing there.

For separate copies, select **Two-device sync** in Device sync. Back up both devices before pairing. On the host allow other devices to sync and set a password. On the other device, add the host address including its port. The address QR contains no password. For use away from home, connect via a private network such as Tailscale and add the extra address to the same pairing.

Choose **Hand off to another device** from the chat menu and open the conversation from Home on the receiving device. Wait for generation, editing, saving and sync to finish. Unsent text and attachment selections stay with the original server. Each app can keep its own drafts. A browser connected to the same phone server shares that server's data.

With 1.6.2 or later on both devices, automatic sync can send saved changes from an open chat. With 1.6.3 or later, each device can send and receive from Home, Device sync or the resting screen in any combination. Even two resting screens can sync. Check transfer details without activating the screen. The conversation behind the resting screen stays at the point you switched. Select **Activate here** to load the latest changes and edit again.

In transfer details, **Files found on this device** shows the size and number of local assets and inlays at the last comparison. **To transfer** counts only files the two devices still need to exchange. Expand **Sync steps** to see the times of the last 12 steps within ten minutes. If the device status check is slow, the transfer details can still show live progress. You can let the transfer continue while the byte count advances.

After four quick retries, the app keeps checking for the paired device at longer intervals. Open both apps and select **Sync now** to try immediately. Choose **Recheck all files** if images or attachments are missing. With both devices updated, assets and inlays over 8 MiB resume from saved chunks and are verified before use. A changed source or expired temporary copy restarts that transfer. Sync preserves existing nonempty files with the same name.

You can opt in to unattended syncing after a server restart. If the OS suspends an app or a device is offline, reconnect and retry. Opening the locally stored copy can miss the latest edits. Check for conflict copies after reconnecting.
`;export{e as default};