# RisuPost assistant and chat tools

Open the assistant from Home or the chat menu. In a chat, switch tabs to work with memories or illustrations. A message menu can also start a task at a particular turn. Save anything you want to keep before closing the panel.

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

For assisted review, select recent messages or work forward from a saved position. Inspect the input first. Each run sends up to five batches of at most 8,000 characters each to your auxiliary model. Review the suggested cards and mark your place when done. Exported memory files contain plain-text notes and source references. Review additions before importing a file of up to 32 MB. Keep a full backup for the chat itself.

## Illustrations

Connect an image provider in image settings. Enter a scene, or preview an excerpt and ask the auxiliary model to describe it. Set consistent appearance, clothing and style. Orientation, seeds and negative prompts depend on the provider. Check what will be sent before generating.

Save up to six scenes in a storyboard. Review each description before starting. Generation runs in order and may incur a separate charge for each image. If stopped, completed images stay in the gallery. Check unfinished scenes before resuming. Search the gallery, save an original or reuse the settings. Showing an image below a message leaves the message text untouched.

## Transfer by file

When the devices cannot be online together, open the same previously synced bot on each device. Use **Transfer by file** in the chat menu. Include unsent text if needed, prepare the encrypted file and save it. Keep the key separately using **Copy key** or **Show QR** before closing. The key cannot be recovered. Anyone who has the file and the key can read the chat.

On the receiving device choose **Transfer by file → Import**, select the `.risuchat` file you created, enter its key and check the preview. **Continue in a new chat** creates a separate conversation. The original chat and draft stay intact. The new copy may also appear on the first device after a normal sync.

The text copy includes messages, alternative responses, notes, bookmarks and PostMemory cards. Disabled messages and those excluded from recall are still in the file. Use device sync or backup for bots, artwork, attachments, local lore, modules, plugin state and model settings. Transfer limits are 48 MiB and 200,000 messages.

## Sharing an unsent draft

Both apps need version 1.0 or later and a direct pairing. Type in the composer, choose **Hand off with draft**, then select the receiving device by name and ID. Keep both apps open on a trusted connection. Resume on that device within ten minutes, choose **Preview draft**, and append the text or dismiss it. This keeps any existing input and leaves sending up to you.

Only typed text and translation (up to 64 KiB combined) can travel this way. Attachments stay local. Each server holds its transfer copy in memory for up to ten minutes. A new activation or a restart clears it. Accepted text becomes a normal local draft. For an indirect connection via another server, use **Transfer by file**.

## Switching devices

Back up both devices before pairing. On the host allow other devices to sync and set a password. On the other device, add the host address including its port. The address QR contains no password. For use away from home, connect via a private network such as Tailscale and add the extra address to the same pairing.

Choose **Hand off to another device** from the chat menu and open the conversation from Home on the receiving device. Wait for generation, editing, saving and sync to finish. Unsent text and attachment selections stay with the original server. Each app can keep its own drafts. A browser connected to the same phone server shares that server's data.

Automatic sync needs Home, the sync page or an acknowledged background save. You can opt in to unattended syncing after a server restart. If the OS suspends an app or a device is offline, reconnect and retry. Opening the locally stored copy can miss the latest edits. Check for conflict copies after reconnecting.
