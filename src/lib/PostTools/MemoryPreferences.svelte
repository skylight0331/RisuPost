<script lang="ts">
    import { CheckIcon, ChevronRightIcon, LeafIcon, LayersIcon, BookOpenIcon, WandSparklesIcon } from '@lucide/svelte'
    import { DBState } from 'src/ts/stores.svelte'
    import type { Chat, character } from 'src/ts/storage/databaseTypes'
    import type { MemoryBook } from 'src/ts/process/memory/memoryBook'
    import { ceilings, historyLimits, recallLabel, recallModes, type RecallMode } from 'src/ts/process/memory/recallProfiles'
    import { getResolvedMemoryPreset } from 'src/ts/process/memory/memoryPresets'
    import type { MemoryPage } from './MemoryShell.svelte'
    import MemoryTransfer from './MemoryTransfer.svelte'

    let { chat, char, ko, book, mode, apply, selectMode, changed, go }: {
        chat: Chat, char: character, ko: boolean, book: MemoryBook, mode?: RecallMode,
        apply: (key: RecallMode) => void, selectMode: (id: string) => void,
        changed: () => void, go: (key: MemoryPage) => void
    } = $props()
    const t = (a:string,b:string) => ko ? a : b
    const inherited = $derived(getResolvedMemoryPreset(DBState.db, char, { memoryPresetId: 'default' }))
    const modes = $derived([
        { id: 'economy' as const, label: t('절약', 'Economy'), icon: LeafIcon, desc: t('필요한 원문만 짧게. 작은 문맥에서 가볍게 써요.', 'Keep quotes short for small context windows.') },
        { id: 'balanced' as const, label: t('균형', 'Balanced'), icon: LayersIcon, desc: t('평소 채팅에 추천해요. 최근 대화와 지난 기억을 함께 봐요.', 'A mix of recent dialogue and relevant history.') },
        { id: 'deep' as const, label: t('심층', 'Deep'), icon: BookOpenIcon, desc: t('긴 장면과 여러 단서를 넉넉히 담아요. 입력 토큰이 늘 수 있어요.', 'More dialogue and evidence, with higher input costs.') },
        { id: 'hybrid' as const, label: 'HypaV3 + ' + t('원문','quotes'), icon: WandSparklesIcon, desc: t('기존 요약에 원문을 더해요. 요약·임베딩 비용이 들 수 있어요.', 'Combine summaries and quotes. Summary and embedding fees may apply.') },
    ])
    let confirmHybrid = $state(false)
    function toggle(field: 'sceneRecall' | 'collectLocal', checked: boolean) {
        chat.postMemory = { ...book, [field]: field === 'sceneRecall' ? checked ? undefined : false : checked || undefined }
        changed()
    }
</script>

<div class="pm-box">
    <div class="rp-row rp-spread">
        <h4>{t('이 채팅의 회상 방식','Recall for this chat')}</h4>
        <button class="rp-link" onclick={() => { selectMode('off'); confirmHybrid = false }} disabled={chat.memoryPresetId === 'off'}>{t('장기기억 끄기','Turn off')}</button>
    </div>
    <div class="mode-grid">
        {#each modes as item}
            <button class:chosen={mode === item.id} aria-pressed={mode === item.id} onclick={() => {
                confirmHybrid = item.id === 'hybrid' && mode !== 'hybrid'
                if (!confirmHybrid && mode !== item.id) apply(item.id)
            }}>
                <span class="rp-row"><item.icon size={17}/><strong>{item.label}</strong>
                    {#if mode === item.id}<CheckIcon size={16}/>{/if}
                </span>
                <span class="rp-muted">{item.desc}</span>
                <small>{t('회상 최대','Up to')} {ceilings[item.id]} {t('토큰', 'tokens')}{item.id !== 'hybrid' ? ' · ' + t('대화','History') + ' ' + historyLimits[item.id].toLocaleString() : ''}</small>
            </button>
        {/each}
    </div>
    {#if confirmHybrid}
        <div class="rp-hint rp-stack">
            <p>{t('다음 전송부터 HypaV3가 보조 모델이나 임베딩 서비스에 대화를 보낼 수 있어요. 설정과 요금을 먼저 확인하세요.', 'HypaV3 may send dialogue to a model or embedding service. Check settings and charges before enabling.')}</p>
            <div class="rp-row">
                <button class="rp-primary" onclick={() => { apply('hybrid'); confirmHybrid = false }}>{t('HypaV3 함께 쓰기','Enable HypaV3')}</button>
                <button onclick={() => confirmHybrid = false}>{t('취소','Cancel')}</button>
            </div>
        </div>
    {/if}
    <p class="rp-muted">{t('전송하는 기억은 채팅 입력 토큰에 포함돼요. 실제 상한은 모델과 문맥에 따라 더 작을 수 있어요.', 'Recalled text counts toward input tokens. Model and context limits may lower these caps.')}</p>
    <div class="pm-field-grid">
        <label>{t('기억 프리셋','Memory preset')}
            <select value={chat.memoryPresetId ?? 'default'} onchange={e => { confirmHybrid = false; selectMode(e.currentTarget.value) }}>
                <option value="default">{t('기본값 따르기','Inherit')} · {inherited?.name ?? t('꺼짐','Off')}</option>
                <option value="off">{t('장기기억 끄기','Memory off')}</option>
                {#each DBState.db.memoryPresets ?? [] as p}<option value={p.id}>{p.name}</option>{/each}
                <optgroup label={t('새 프리셋 만들고 적용','Create and apply')}>
                    {#each recallModes as key}<option value={'new:' + key}>＋ {recallLabel(key,ko)}</option>{/each}
                </optgroup>
            </select>
        </label>
        {#if mode}
            <label>{t('회상 상한','Recall cap')}
                <select value={book.budget ?? 0} onchange={e => {
                    chat.postMemory = { ...book, budget: Number(e.currentTarget.value) || undefined }
                    changed()
                }}>
                    <option value={0}>{t('모델에 맞춤', 'Auto')}</option>
                    {#each [...new Set([128,256,384,512,768,1024,book.budget].filter(n => n && (n < ceilings[mode] || n === book.budget)))].sort((a,b) => a-b) as n}
                        <option value={n}>{n} {t('토큰','tokens')}</option>
                    {/each}
                </select>
            </label>
        {/if}
    </div>
</div>
<section class="pm-box">
    <h4>{t('기기에서 자동으로', 'On-device automation')}</h4>
    {#if !mode}
        <p class="rp-hint">{t('PostMemory가 꺼져 있어 회상과 자동 수집을 쉬고 있어요. 저장한 기억과 검토함은 그대로 남아요.', 'PostMemory recall and collection are paused. Saved notes and pending suggestions are kept.')}</p>
    {/if}
    <label class="setting">
        <span>{t('이야기 흐름 자동 회상','Automatic story recall')}
            <small>{t('줄거리나 관계 변화를 물으면 여러 시점의 원문도 찾아요. 별도 호출 없이 작동해요.', 'Find turning points across scenes for recap and relationship questions. No extra requests.')}</small>
        </span>
        <input type="checkbox" role="switch" disabled={!mode} checked={!!mode && book.sceneRecall !== false} onchange={e => toggle('sceneRecall', e.currentTarget.checked)}/>
    </label>
    <label class="setting">
        <span>{t('새 답변에서 기억 후보 자동 수집','Collect suggestions from new replies')}
            <small>{t('중요한 문장을 최대 두 개씩 검토함에 모아요. 직접 저장한 뒤에 기억 카드로 사용해요.', 'Queue up to two passages at a time. Confirm before use as a note.')}</small>
        </span>
        <input type="checkbox" role="switch" disabled={!mode} checked={!!mode && !!book.collectLocal} onchange={e => toggle('collectLocal', e.currentTarget.checked)}/>
    </label>
    <button class="rp-link" onclick={() => go('preview')}>{t('기기 내 의미 검색 설정','On-device meaning search')}<ChevronRightIcon size={15}/></button>
</section>
<MemoryTransfer {book} {chat} {char} {ko} {changed} />

<style>
    .mode-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:10px }
    .mode-grid button { display:grid; text-align:left; justify-items:start; justify-content:stretch; align-content:start; gap:7px; padding:16px; background:var(--inset); line-height:1.5; border-radius:13px }
    .mode-grid button.chosen { background:var(--tint); border-color:var(--accent-ink) }
    .mode-grid button strong { flex:1; font-size:15px; font-weight:650 }
    .mode-grid button .rp-row { width:100%; color:var(--accent-ink) }
    .mode-grid small { font-size:12px; color:var(--soft); font-variant-numeric:tabular-nums }
    .pm-box .setting { display:flex; align-items:center; justify-content:space-between; color:var(--ink); font-size:14px; gap:18px; cursor:pointer }
    .setting + .setting { border-top:1px solid var(--edge); padding-top:14px }
    .setting small { display:block; margin-top:4px; font-size:13px; line-height:1.6; color:var(--soft) }
    .setting input[role=switch] { appearance:none; flex:none; border:0; padding:0; margin:0; width:43px; height:25px; border-radius:20px; background:var(--line); cursor:pointer }
    .setting input[role=switch]::before { display:block; content:""; margin:3px; width:19px; height:19px; border-radius:50%; background:#fff; box-shadow:0 1px 4px #10031235 }
    .setting input[role=switch]:checked { background:var(--accent) }
    .setting input[role=switch]:checked::before { transform:translateX(18px) }
    @media (max-width:590px) { .mode-grid {grid-template-columns:minmax(0,1fr)} .mode-grid button {padding:13px; gap:5px} }
</style>
