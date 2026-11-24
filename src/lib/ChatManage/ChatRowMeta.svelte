<script lang="ts">
    // Small "N msg · 3d ago" line under a chat name. Opened chats count from
    // memory, unopened ones (placeholders) from the server's /api/chat-stats.
    import { language } from 'src/lang'
    import { makeAgoText } from 'src/ts/util'
    import { chatInfo, lastUsedAt, matchStat, type ChatLike, type ChatStat } from 'src/ts/chatManage/chatManage'

    interface Props {
        chat: ChatLike
        index: number
        stats: ChatStat[] | null
        /** Inherit the surrounding text style (New UI row meta). */
        bare?: boolean
    }
    let { chat, index, stats, bare = false }: Props = $props()

    const info = $derived(chatInfo(chat, matchStat(stats, chat, index)))
    const last = $derived(lastUsedAt(chat, info))
</script>

<span class="block truncate tabular-nums {bare ? '' : 'text-xs text-textcolor2'}" data-chat-meta>
    {info.messages === null ? language.chatManage.unknownCount : language.chatManage.messageCount(info.messages)}{#if last}{' · '}{makeAgoText(last)}{/if}
</span>
