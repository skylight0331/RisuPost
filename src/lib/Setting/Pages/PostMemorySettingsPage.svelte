<script lang="ts">
    import { v4 } from 'uuid'
    import { BookOpenIcon, CheckIcon, ExternalLinkIcon, LeafIcon, LayersIcon, Trash2Icon, WandSparklesIcon } from '@lucide/svelte'
    import SettingPage from 'src/lib/UI/GUI/SettingPage.svelte'
    import SettingTabs from 'src/lib/UI/GUI/SettingTabs.svelte'
    import ShButton from 'src/lib/UI/GUI/ShButton.svelte'
    import ShSwitch from 'src/lib/UI/GUI/ShSwitch.svelte'
    import PostMemory from './PostMemory.svelte'
    import { DBState, selectedCharID } from 'src/ts/stores.svelte'
    import { getShownChat } from 'src/ts/storage/database.svelte'
    import { requestImmediateSave } from 'src/ts/globalApi.svelte'
    import { createMemoryPreset, getResolvedMemoryPreset, syncMemoryMirror } from 'src/ts/process/memory/memoryPresets'
    import { ceilings, historyLimits, recallBlock, recallLabel, recallMode, recallModes, type RecallMode } from 'src/ts/process/memory/recallProfiles'
    import type { MemoryBook } from 'src/ts/process/memory/memoryBook'
    import { openPostPanel } from 'src/ts/postTools/panel'
    import { openSettings, SettingsRoute } from 'src/ts/routing'
    import { notifyError, notifySuccess } from 'src/ts/alert'
    import { language } from 'src/lang'

    const lang = $derived(DBState.db.language)
    const ko = $derived(lang === 'ko')
    const tx = (k: string, en: string, ja: string, zh: string) =>
        lang === 'ko' ? k : lang === 'ja' ? ja : (lang === 'cn' || lang === 'zh-Hant') ? zh : en

    let tab = $state(0)
    let confirmHybrid = $state(false)

    const char = $derived($selectedCharID >= 0 ? DBState.db.characters[$selectedCharID] : undefined)
    const chat = $derived(char ? getShownChat() : undefined)
    const presets = $derived(DBState.db.memoryPresets ?? [])
    const inherited = $derived(char ? getResolvedMemoryPreset(DBState.db, char, { memoryPresetId: 'default' }) : undefined)
    const activePreset = $derived(char && chat ? getResolvedMemoryPreset(DBState.db, char, chat) : undefined)
    const activeMode = $derived<RecallMode | undefined>(activePreset ? recallMode(activePreset) : undefined)
    const book = $derived<MemoryBook | undefined>(chat ? (chat.postMemory ?? { cards: [] }) : undefined)

    const modes = $derived([
        { id: 'economy' as const, label: tx('절약', 'Economy', '節約', '节约'), icon: LeafIcon, desc: tx('필요한 원문만 짧게. 작은 문맥에서 가볍게 써요.', 'Keep quotes short for small context windows.', '必要な原文だけを短く引用します。', '仅保留精简原文，适合较小上下文。') },
        { id: 'balanced' as const, label: tx('균형', 'Balanced', 'バランス', '均衡'), icon: LayersIcon, desc: tx('평소 채팅에 추천해요. 최근 대화와 지난 기억을 함께 봐요.', 'A mix of recent dialogue and relevant history.', '通常チャットにおすすめ。直近の会話と過去の記憶を両立します。', '日常对话推荐，兼顾近期对话与历史记忆。') },
        { id: 'deep' as const, label: tx('심층', 'Deep', 'ディープ', '深度'), icon: BookOpenIcon, desc: tx('긴 장면과 여러 단서를 넉넉히 담아요. 입력 토큰이 늘 수 있어요.', 'More dialogue and evidence, with higher input costs.', '長い場面や複数の手がかりを豊富に含めます。', '纳入更多对话与线索，输入 token 可能增加。') },
        { id: 'hybrid' as const, label: 'HypaV3 + ' + tx('원문', 'quotes', '原文', '原文'), icon: WandSparklesIcon, desc: tx('기존 요약에 원문을 더해요. 요약·임베딩 비용이 들 수 있어요.', 'Combine summaries and quotes. Summary and embedding fees may apply.', '要約に原文根拠を追加します（要約・埋め込みコストが発生する場合があります）。', '在摘要基础上补充原文依据（可能产生摘要/嵌入费用）。') },
    ])

    function save() {
        syncMemoryMirror(DBState.db)
        void requestImmediateSave()
    }

    function addRecall(mode: RecallMode, applyToChat = false) {
        const preset = createMemoryPreset('PostMemory · ' + recallLabel(mode, ko), v4())
        if (mode !== 'hybrid') delete preset.canon
        preset.blocks = [recallBlock(mode)]
        DBState.db.memoryPresets = [...presets, preset]
        if (applyToChat && chat) {
            chat.memoryPresetId = preset.id
        }
        save()
        notifySuccess(tx('PostMemory 프리셋을 만들었습니다.', 'Created PostMemory preset.', 'PostMemoryプリセットを作成しました。', '已创建 PostMemory 预设。'))
    }

    function applyModeToChat(mode: RecallMode) {
        if (!chat) return
        const existing = presets.find((p) => recallMode(p) === mode)
        if (existing) {
            chat.memoryPresetId = existing.id
            save()
        } else {
            addRecall(mode, true)
        }
    }

    function selectChatPreset(id: string) {
        if (!chat) return
        if (id.startsWith('new:')) {
            const mode = id.slice(4) as RecallMode
            addRecall(mode, true)
            return
        }
        chat.memoryPresetId = id === 'default' ? undefined : id
        save()
    }

    function updateBookField(patch: Partial<MemoryBook>) {
        if (!chat || !book) return
        chat.postMemory = { ...book, ...patch }
        save()
    }

    function removePreset(id: string) {
        if (presets.length <= 1) {
            notifyError(language.memoryPresetLastOne)
            return
        }
        DBState.db.memoryPresets = presets.filter((p) => p.id !== id)
        if (chat?.memoryPresetId === id) chat.memoryPresetId = undefined
        save()
    }
</script>

<SettingPage title="PostMemory">
    <SettingTabs
        tabs={[
            { label: tx('상세 설정', 'Detailed Settings', '詳細設定', '详细设置'), value: 0 },
            { label: tx('프리셋 만들기', 'Create Preset', 'プリセット作成', '创建预设'), value: 1 },
        ]}
        bind:selected={tab}
    />

    {#if tab === 0}
        <div class="flex flex-col gap-4 mt-4">
            {#if char && chat && book}
                <div class="rounded-xl border border-darkborderc bg-darkbg/60 p-4 flex flex-col gap-4">
                    <div class="flex flex-wrap items-center justify-between gap-2">
                        <div>
                            <h3 class="text-sm font-bold text-textcolor">
                                {tx('현재 채팅 PostMemory 설정', 'Current Chat PostMemory', '現在のチャットのPostMemory設定', '当前聊天 PostMemory 设置')}
                            </h3>
                            <p class="text-xs text-textcolor2 mt-0.5">{char.name} · {chat.name || tx('이름 없는 채팅', 'Untitled chat', '無題のチャット', '未命名聊天')}</p>
                        </div>
                        <div class="flex items-center gap-2">
                            <ShButton size="sm" variant="outline" onclick={() => { selectChatPreset('off'); confirmHybrid = false }} disabled={chat.memoryPresetId === 'off'}>
                                {tx('장기기억 끄기', 'Turn off', 'オフにする', '关闭长期记忆')}
                            </ShButton>
                            <ShButton size="sm" variant="primary" onclick={() => openPostPanel('memory')}>
                                <ExternalLinkIcon size={14} />
                                {tx('기억 노트 열기', 'Open Memory Notebook', '記憶ノートを開く', '打开记忆笔记')}
                            </ShButton>
                        </div>
                    </div>

                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {#each modes as item}
                            {@const chosen = activeMode === item.id}
                            <button
                                type="button"
                                class="text-left rounded-xl border p-3 transition-colors flex flex-col gap-1.5 {chosen ? 'border-primary bg-primary/10' : 'border-darkborderc bg-bgcolor hover:border-borderc'}"
                                aria-pressed={chosen}
                                onclick={() => {
                                    confirmHybrid = item.id === 'hybrid' && activeMode !== 'hybrid'
                                    if (!confirmHybrid && activeMode !== item.id) applyModeToChat(item.id)
                                }}
                            >
                                <div class="flex items-center justify-between gap-2">
                                    <span class="flex items-center gap-1.5 text-sm font-semibold text-textcolor">
                                        <item.icon size={16} />
                                        {item.label}
                                    </span>
                                    {#if chosen}<CheckIcon size={15} class="text-primary" />{/if}
                                </div>
                                <span class="text-xs text-textcolor2 leading-relaxed">{item.desc}</span>
                                <span class="text-[11px] text-textcolor2 font-mono mt-0.5">
                                    {tx('회상 최대', 'Up to', '回想最大', '回想上限')} {ceilings[item.id]} {tx('토큰', 'tokens', 'トークン', 'tokens')}{item.id !== 'hybrid' ? ` · ${tx('대화', 'History', '会話', '历史')} ${historyLimits[item.id].toLocaleString()}` : ''}
                                </span>
                            </button>
                        {/each}
                    </div>

                    {#if confirmHybrid}
                        <div class="rounded-lg border border-primary/40 bg-primary/10 p-3 flex flex-col gap-2 text-xs text-textcolor">
                            <p>{tx('다음 전송부터 HypaV3가 보조 모델이나 임베딩 서비스에 대화를 보낼 수 있어요. 설정과 요금을 먼저 확인하세요.', 'HypaV3 may send dialogue to a summary model or embedding service. Check settings and charges first.', '次の送信からHypaV3が補助モデルや埋め込みサービスへ会話を送信する場合があります。', '下次发送起 HypaV3 可能会将对话发送到辅助模型或嵌入服务，请先确认配置与费用。')}</p>
                            <div class="flex gap-2">
                                <ShButton size="sm" variant="primary" onclick={() => { applyModeToChat('hybrid'); confirmHybrid = false }}>
                                    {tx('HypaV3 함께 쓰기', 'Enable HypaV3', 'HypaV3を併用', '启用 HypaV3')}
                                </ShButton>
                                <ShButton size="sm" variant="outline" onclick={() => confirmHybrid = false}>
                                    {language.cancel}
                                </ShButton>
                            </div>
                        </div>
                    {/if}

                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-darkborderc/60">
                        <label class="flex flex-col gap-1 text-xs text-textcolor2">
                            <span>{tx('적용된 기억 프리셋', 'Memory preset', '適用プリセット', '记忆预设')}</span>
                            <select
                                class="rounded-md border border-darkborderc bg-bgcolor px-2.5 py-1.5 text-sm text-textcolor"
                                value={chat.memoryPresetId ?? 'default'}
                                onchange={(e) => { confirmHybrid = false; selectChatPreset(e.currentTarget.value) }}
                            >
                                <option value="default">{tx('기본값 따르기', 'Inherit', 'デフォルトに従う', '跟随默认')} · {inherited?.name ?? tx('꺼짐', 'Off', 'オフ', '关闭')}</option>
                                <option value="off">{tx('장기기억 끄기', 'Memory off', '長期記憶オフ', '关闭长期记忆')}</option>
                                {#each presets as p}
                                    <option value={p.id}>{p.name}</option>
                                {/each}
                                <optgroup label={tx('새 프리셋 만들고 적용', 'Create and apply', '新規作成して適用', '新建并应用')}>
                                    {#each recallModes as key}
                                        <option value={'new:' + key}>＋ {recallLabel(key, ko)}</option>
                                    {/each}
                                </optgroup>
                            </select>
                        </label>

                        {#if activeMode}
                            <label class="flex flex-col gap-1 text-xs text-textcolor2">
                                <span>{tx('회상 토큰 상한', 'Recall token cap', '回想トークン上限', '回想 Token 上限')}</span>
                                <select
                                    class="rounded-md border border-darkborderc bg-bgcolor px-2.5 py-1.5 text-sm text-textcolor"
                                    value={book.budget ?? 0}
                                    onchange={(e) => updateBookField({ budget: Number(e.currentTarget.value) || undefined })}
                                >
                                    <option value={0}>{tx('모델에 맞춤 (자동)', 'Auto (fit model)', 'モデルに合わせる（自動）', '自动适配模型')}</option>
                                    {#each [...new Set([128, 256, 384, 512, 768, 1024, book.budget].filter((n): n is number => !!n && (n < ceilings[activeMode] || n === book.budget)))].sort((a, b) => a - b) as n}
                                        <option value={n}>{n} {tx('토큰', 'tokens', 'トークン', 'tokens')}</option>
                                    {/each}
                                </select>
                            </label>
                        {/if}
                    </div>

                    <div class="flex flex-col gap-3 pt-2 border-t border-darkborderc/60">
                        <div class="flex items-center justify-between gap-4">
                            <div class="flex flex-col">
                                <span class="text-sm font-medium text-textcolor">{tx('이야기 흐름 자동 회상', 'Automatic story recall', 'ストーリー流れの自動回想', '自动回想剧情脉络')}</span>
                                <span class="text-xs text-textcolor2">{tx('줄거리나 관계 변화를 물으면 여러 시점의 원문을 별도 모델 호출 없이 찾아옵니다.', 'Find turning points across scenes without extra API calls.', 'あらすじや関係変化を尋ねると、追加API呼び出しなしで過去場面を検索します。', '询问剧情或关系变化时，无需额外模型调用即可检索多个时间点原文。')}</span>
                            </div>
                            <ShSwitch
                                checked={!!activeMode && book.sceneRecall !== false}
                                disabled={!activeMode}
                                onCheckedChange={(v) => updateBookField({ sceneRecall: v ? undefined : false })}
                            />
                        </div>

                        <div class="flex items-center justify-between gap-4 pt-2 border-t border-darkborderc/40">
                            <div class="flex flex-col">
                                <span class="text-sm font-medium text-textcolor">{tx('새 답변에서 기억 후보 자동 수집', 'Collect suggestions from new replies', '新しい返答から記憶候補を自動収集', '从新回复自动收集记忆候选')}</span>
                                <span class="text-xs text-textcolor2">{tx('중요한 문장을 최대 2개씩 검토함에 모아두며, 직접 승인한 뒤 기억 카드로 사용합니다.', 'Queue up to two passages per reply for review before saving as memory cards.', '重要な文を最大2件ずつレビュー箱に集め、承認後に記憶カードとして使用します。', '每次最多收集两条关键句到待审箱，确认后加入记忆卡片。')}</span>
                            </div>
                            <ShSwitch
                                checked={!!activeMode && !!book.collectLocal}
                                disabled={!activeMode}
                                onCheckedChange={(v) => updateBookField({ collectLocal: v || undefined })}
                            />
                        </div>
                    </div>
                </div>
            {:else}
                <div class="rounded-xl border border-darkborderc bg-darkbg/50 p-4 text-sm text-textcolor2 flex flex-col gap-2">
                    <p>{tx('채팅을 열면 현재 채팅의 PostMemory 회상 방식, 토큰 상한, 자동 회상·수집 옵션을 바로 조절할 수 있습니다.', 'Open a chat to configure per-chat PostMemory recall mode, token cap, and on-device automation here.', 'チャットを開くと、チャット別のPostMemory回想方式・上限・自動収集をここで詳細設定できます。', '打开任意聊天后，即可在此配置当前聊天的 PostMemory 回想模式、上限和本地自动收集。')}</p>
                </div>
            {/if}

            <div class="rounded-xl border border-darkborderc bg-darkbg/40 p-4 flex flex-col gap-3">
                <div class="flex items-center justify-between gap-2">
                    <h3 class="text-sm font-bold text-textcolor">{tx('저장된 장기기억 프리셋', 'Saved Memory Presets', '保存済み長期記憶プリセット', '已保存的长期记忆预设')}</h3>
                    <ShButton size="sm" variant="outline" onclick={() => openSettings(SettingsRoute.LongTermMemory)}>
                        {tx('Hypa 설정 열기', 'Open Hypa Settings', 'Hypa設定を開く', '打开 Hypa 设置')}
                    </ShButton>
                </div>
                <div class="flex flex-col gap-1.5">
                    {#each presets as p (p.id)}
                        {@const pm = recallMode(p)}
                        <div class="flex items-center justify-between gap-2 rounded-lg border border-darkborderc/70 bg-bgcolor px-3 py-2 text-sm">
                            <div class="flex items-center gap-2 min-w-0">
                                <span class="font-medium text-textcolor truncate">{p.name}</span>
                                {#if pm}
                                    <span class="text-[11px] px-2 py-0.5 rounded-full bg-primary/15 text-primary font-semibold shrink-0">PostMemory · {recallLabel(pm, ko)}</span>
                                {:else}
                                    <span class="text-[11px] px-2 py-0.5 rounded-full bg-darkbg text-textcolor2 shrink-0">Hypa</span>
                                {/if}
                            </div>
                            <button
                                type="button"
                                class="text-textcolor2 hover:text-draculared p-1"
                                title={language.remove}
                                aria-label={language.remove}
                                onclick={() => removePreset(p.id)}
                            >
                                <Trash2Icon size={15} />
                            </button>
                        </div>
                    {/each}
                </div>
            </div>
        </div>
    {:else}
        <div class="mt-3">
            <PostMemory {ko} onCreate={(mode) => addRecall(mode, false)} />
        </div>
    {/if}
</SettingPage>
