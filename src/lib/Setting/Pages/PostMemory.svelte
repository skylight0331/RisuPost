<script lang="ts">
    import { ceilings, historyLimits, recallLabel, recallModes, type RecallMode } from 'src/ts/process/memory/recallProfiles'
    import { BookOpenIcon, CheckIcon, PlusIcon } from '@lucide/svelte'

    let { ko, onCreate }: { ko: boolean, onCreate: (mode: RecallMode) => void } = $props()
    let mode = $state<RecallMode>('balanced')
    const notes = {
        economy: ['짧은 장면과 종량제 채팅', 'Short scenes and metered chats'],
        balanced: ['일상 대화와 이어지는 장면', 'Everyday conversations'],
        deep: ['인물이 많은 긴 이야기', 'Long stories with a large cast'],
        hybrid: ['요약에 원문 근거 보충', 'Support summaries with excerpts']
    }
    const format = (n: number) => n.toLocaleString('en-US')
</script>

<section aria-label="PostMemory">
    <header>
        <BookOpenIcon size={23} />
        <h2>PostMemory</h2>
        <span>{ko ? '원문과 기억 카드' : 'Excerpts and notes'}</span>
    </header>
    <p>{ko ? '대화가 길어져도 중요한 인물과 관계, 사건, 약속을 기억 카드로 관리하고 관련 대사를 다시 찾아볼 수 있습니다.' : 'Keep track of people, relationships, events and promises with memory cards and retrieve related dialogue from long chats.'}</p>
    <aside>{ko ? '비슷한 장면이 많거나 단서가 적으면 자동 회상이 불안정할 수 있습니다. 중요한 사실은 채팅 메뉴의 PostMemory에서 원문과 연결해 고정하세요. 원문을 수정하면 연결한 기억의 회상이 멈춥니다.' : 'Automatic recall can be unstable with similar scenes or few clues. In PostMemory, link important notes to the original dialogue and pin them. Editing the source pauses those notes.'}</aside>

    <div class="choices" role="group" aria-label={ko ? '기억 방식' : 'Memory mode'}>
        {#each recallModes as option}
            <button type="button" aria-pressed={option === mode} onclick={() => mode = option}>
                <strong>{recallLabel(option, ko)}{#if option === mode}<CheckIcon size={17} />{/if}</strong>
                {notes[option][ko ? 0 : 1]}
                <small>{option === 'hybrid' ? 'HypaV3' : format(historyLimits[option])} + ≤{format(ceilings[option])}</small>
            </button>
        {/each}
    </div>
    <div class="ledger" aria-live="polite">
        <div>{ko ? '최근 대화 예산' : 'Recent dialogue'}<b>{mode === 'hybrid' ? 'HypaV3' : format(historyLimits[mode])}</b></div>
        <div>{ko ? '회상 상한' : 'Recall limit'}<b>{format(ceilings[mode])} {ko ? '토큰' : 'tokens'}</b></div>
        <p>{mode === 'hybrid'
            ? (ko ? 'HypaV3 설정에 따라 요약·임베딩 호출 비용이 발생할 수 있습니다.' : 'HypaV3 may incur summary and embedding costs.')
            : (ko ? '기억 전용 모델 호출 없음. 문맥이 허용하면 최근 메시지 6개는 예산을 넘어도 유지합니다.' : 'No extra model calls. The last six messages are kept if context permits.')}</p>
        <p>{ko ? '모델과 남은 문맥에 따라 상한이 줄어듭니다. 선택한 원문과 기억은 채팅 모델에 전송되며 입력 토큰에 포함됩니다.' : 'The cap may shrink to fit the model and context. Selected excerpts and notes are sent to the chat model and count as input tokens.'}</p>
    </div>
    <button class="create" type="button" onclick={() => onCreate(mode)}><PlusIcon size={17} />{recallLabel(mode, ko)} · {ko ? '프리셋 만들기' : 'Create preset'}</button>
    <p>{ko ? '만들어도 자동 적용되지 않습니다. 사용할 채팅의 장기기억에서 새 프리셋을 선택하세요. 언제든 이전 설정으로 돌아갈 수 있습니다.' : 'Creating a preset leaves chats unchanged. Select it in a chat’s memory menu to start, or restore the previous selection to stop.'}</p>
</section>

<style>
    section {
        --line: color-mix(in srgb, var(--risu-theme-textcolor) 16%, transparent);
        --tint: color-mix(in srgb, var(--risu-theme-primary) 14%, var(--risu-theme-bgcolor));
        --accent: color-mix(in srgb, var(--risu-theme-primary) 60%, var(--risu-theme-textcolor));
        background: var(--risu-theme-bgcolor); color: var(--risu-theme-textcolor);
        padding: clamp(2px, 2%, 16px); font-size: 14px; line-height: 1.6; word-break: keep-all; overflow-wrap: anywhere
    }
    header, strong, .ledger div, .create {display:flex; align-items:center; gap:8px}
    header {flex-wrap:wrap}
    h2 {font-size:21px; font-weight:700; letter-spacing:-.03em}
    span {font-size:12px; color:var(--accent)}
    p {margin-top:9px; color:var(--risu-theme-textcolor2)}
    aside {margin:14px 0 18px; border-left:3px solid var(--risu-theme-primary); background:var(--tint); padding:10px 13px; border-radius:3px 9px 9px 3px}
    .choices {display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,138px),1fr)); gap:9px}
    button {cursor:pointer; text-align:left; border-radius:12px; background:var(--risu-theme-darkbg); border:1px solid var(--line); padding:12px; font-size:13px}
    button:hover {border-color:var(--accent)}
    button:focus-visible {outline:2px solid var(--accent); outline-offset:2px}
    button[aria-pressed=true] {background:var(--tint); border-color:var(--risu-theme-primary)}
    strong,.ledger div {justify-content:space-between; font-size:15px}
    small {display:block; color:var(--accent); margin-top:10px; font-size:13px; font-variant-numeric:tabular-nums}
    .ledger {margin:16px 0; padding:12px 0; border-block:1px solid var(--line)}
    b {color:var(--accent)}
    .create {width:100%; justify-content:center; background:var(--risu-theme-primary); color:white; font-size:15px; font-weight:600}
</style>
