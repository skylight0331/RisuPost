var e=`# RisuPost assistant and chat tools

Open the assistant from Home, chat or settings. In the new layout, the Prompt shortcut sits between Home and Persona. In the chat menu, open **PostMemory** or the illustration studio directly. Each tool has its own window. A message menu can also start a task at a particular turn. Save anything you want to keep before closing the panel.

## Offline search and performance

Use **Search app** for settings and help. Choose a settings result to go there. Look up a CBS function or alias for examples from this version. See [Writing characters](bot-writing.md). When using a model, expand **Guides shared with the model** to see the excerpts it received. **Performance** shows timings for this launch, counts for the current conversation and bot, the largest active modules by entry count and enabled plugins by source length. Size alone cannot tell you which script is slow.

Choose **Review suggested settings** to compare display limits and streaming frequency. You can select just a few changes and undo them while the panel stays open. These recommendations leave prompt length and enabled modules alone. Search and performance inspection run on this device.

## Asking the assistant

Choose the main or auxiliary model. Start with guides only, then enable sources you need. To revise a greeting, allow character data. To find a promise and suggest a memory, allow the current conversation. Use the send button or Ctrl+Enter (⌘+Enter on Mac).

The model receives your question, relevant app information, excerpts from selected sources and up to three previous exchanges. Switching model slots or sources starts fresh on the next request. Information you type or allow the assistant to read may be sensitive. The provider you choose handles it. With follow-up lookups, each question can use up to three model calls. Turn these off for a single call.

**Review changes** shows the current and proposed values. Apply only the items you want. Edits can cover display and model preferences, character data, messages, greetings, lore, personas, bookmarks, notes and memories. New lore-only modules start disabled. The assistant can draft a message for the composer. You decide whether to send it. The assistant has no tool for running scripts, reading API keys or deleting files.

Undo recent batches before closing the panel. If the original changed, ask again to avoid overwriting newer work. Closing during a running request discards its result. The provider may still charge for submitted work.

## PostMemory

In the chat menu choose **PostMemory → Use Balanced** to start local recall. A card can be a fact, person, relationship, scene, event or promise. Link the supporting messages, add aliases to a person or give a note keywords. Pin important cards for priority within the token budget. Shelve inactive ones.

Use a new revision for a changed fact. The history keeps earlier versions. Shelving the latest brings back the previous active version. If supporting messages were edited, replaced or excluded, review the source before relinking. Excluding a turn from PostMemory does not remove it from recent conversation, earlier summaries or third-party plugins.

Try a recall locally and check the last selection after a real request. Tokenization, prompt formatting and plugins can affect the final request. Local recall needs no extra model call. Included material still uses input tokens. Combining it with HypaV3 can also use summarization and embedding services.

Open **Overview** to see the latest scene. Choose a passage and save it as a past event or mark that it still applies. **Chapters** organizes this branch on your device. Select the passages for an extractive draft or review what you would send before requesting one paid AI recap. Saving a chapter recap keeps the current state intact.

On a phone, **Notes** includes Review and Sources, **Chapters** includes People and Timeline, and **Recall** includes the last selection. In **People**, shared appearances, relationships, feelings and explicit knowledge are separate. In **Timeline**, filter notes by person or review open threads and changes. Enter **Only known to** on a card to restrict recall to an exact matching viewpoint. A blank viewpoint uses shared notes. The same source is skipped by the assistant, the scene picker and memory suggestions. Ordinary dialogue, HypaV3 summaries and plugin prompts can still include these facts.

**Review → Whole chat** finds up to 6, 12 or 24 highlights across the current branch on your device. If suggestions are waiting, choose **Find more** first. Select past events to add to the queue. Scanning never calls the model. Choose **Backfill events** to review up to five unlinked replies as separate past events. The queue holds up to 64 suggestions. They become notes only after approval.

**Edit status and text** lets you mark a single-source historical note as still applicable. For a promise, choose **Past event**, **Open promise** or **Closed promise**. When PostMemory can verify the passage, other sentences in that reply remain searchable. If the citation has no usable position or scripts changed the text, the whole reply may be withheld for that question.

Use **Approve eligible quotes** for complete sentences that match a single source. Check paraphrases, extra details, conflicting titles, differing numbers or negations, and restricted or uncertain facts individually. Compare who did what to whom in the expanded source. You can undo the last batch while it remains unchanged.

In **Settings** you can collect up to two suggestions per new reply without extra API calls. **Turn off** stops recall and collection for this chat and preserves saved notes and pending suggestions. Enable collection separately when you want it back. An inherited pause keeps your previous preference.

**Try recall → On-device meaning search** offers an optional 135.4 MB multilingual E5 model from Hugging Face. It starts in preview mode. Test paraphrases before enabling strong or broad retrieval in chat. Broad retrieval often includes unrelated material. A worker processes passages locally. Selected results in live chat still go to the chat provider. The model and indexes stay on this device. Clear one index or remove the model and all indexes under **Storage and removal**.

Use **Link questions to this note** to prioritize it for up to eight specific questions. The list stays with the card and is left out of chat prompts. In **Settings** you can turn off story recall, enable optional on-device collection or transfer notes.

For assisted review, select recent messages or work forward from a saved position. Inspect the input first. Each run sends up to five batches of at most 8,000 characters each to your auxiliary model. Review the suggested cards and mark your place when done. Exported memory files contain plain-text notes and source references. Review additions before importing a file of up to 32 MB. Keep a full backup for the chat itself.

## Illustrations

Connect an image provider in image settings. Enter a scene, or preview an excerpt and ask the auxiliary model to describe it. Set consistent appearance, clothing and style. Orientation, seeds and negative prompts depend on the provider. Check what will be sent before generating.

Save up to six scenes in a storyboard. Review each description before starting. Generation runs in order and may incur a separate charge for each image. If stopped, completed images stay in the gallery. Check unfinished scenes before resuming. Search the gallery, save an original or reuse the settings. Showing an image below a message leaves the message text untouched.

## Cast, looks and references

Select up to six characters for the current scene. Set their appearance, framing, lighting and panel layout. Multiple panels request a layout in one picture. The model decides how closely to follow it. Save up to 24 looks per chat or export the current look as a file. Check it for names and descriptions before sharing. Review the final prompt after tag replacements.

Import a picture in the gallery or choose a saved illustration and select **Use as reference**. Supported SD WebUI and NovelAI requests send it to the provider, including storyboard requests. Check the strength and remove the reference when done. Closing the window clears the override.

Choose one to four variants. Each costs one image request and increments the seed if set. All results go to the gallery, and only the first can be shown automatically under the message. Search by title, scene, style or seed and mark favorites.

**Read embedded scene tags → Collect prompts** checks the last 12 messages up to the chosen turn for \`{{image_prompt::…}}\`, \`{{asset_prompt::…}}\` or \`<illustration>…</illustration>\`. Review and reorder these scenes before generating.

## Transfer by file

When the devices cannot be online together, open the same previously synced bot on each device. Use **Transfer by file** in the chat menu. Include unsent text if needed, prepare the encrypted file and save it. Keep the key separately using **Copy key** or **Show QR** before closing. The key cannot be recovered. Anyone who has the file and the key can read the chat.

On the receiving device choose **Transfer by file → Import**, select the \`.risuchat\` file you created, enter its key and check the preview. **Continue in a new chat** creates a separate conversation. The original chat and draft stay intact. The new copy may also appear on the first device after a normal sync.

The text copy includes messages, alternative responses, notes, bookmarks and PostMemory cards. Disabled messages and those excluded from recall are still in the file. Use device sync or backup for bots, artwork, attachments, local lore, modules, plugin state and model settings. Transfer limits are 48 MiB and 200,000 messages.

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

Automatic sync needs Home, the sync page or an acknowledged background save. You can opt in to unattended syncing after a server restart. If the OS suspends an app or a device is offline, reconnect and retry. Opening the locally stored copy can miss the latest edits. Check for conflict copies after reconnecting.
`;export{e as default};