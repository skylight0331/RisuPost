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
        <span>{ko ? '포스메모 · 베타 v0.1' : 'Beta v0.1'}</span>
    </header>
    <p>{ko ? '최근 대화와 관련된 예전 대사를 찾아 답변에 참고시킵니다. 일치하는 장면이 없으면 원문을 추가하지 않습니다.' : 'Find earlier lines related to the current conversation. No excerpts are added when nothing matches.'}</p>
    <aside>{ko ? '아직 불안정한 베타입니다. 장면을 놓치거나 다른 장면을 불러올 수 있으니 중요한 대화는 먼저 백업하세요.' : 'This beta may be unstable and miss or misidentify scenes. Back up important chats first.'}</aside>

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
        <div>{ko ? '원문 회상 상한' : 'Excerpt limit'}<b>{format(ceilings[mode])} {ko ? '토큰' : 'tokens'}</b></div>
        <p>{mode === 'hybrid'
            ? (ko ? 'HypaV3 설정에 따라 요약·임베딩 호출 비용이 발생할 수 있습니다.' : 'HypaV3 may incur summary and embedding costs.')
            : (ko ? '기억 전용 모델 호출 없음. 문맥이 허용하면 최근 메시지 6개는 예산을 넘어도 유지합니다.' : 'No extra model calls. The last six messages are kept if context permits.')}</p>
        <p>{ko ? '모델과 남은 문맥에 따라 상한이 줄어듭니다. 선택한 원문은 채팅 모델에 전송되며 입력 토큰에 포함됩니다.' : 'The cap may shrink to fit the model and context. Excerpts are sent to the chat model and count as input tokens.'}</p>
    </div>
    <button class="create" type="button" onclick={() => onCreate(mode)}><PlusIcon size={17} />{recallLabel(mode, ko)} · {ko ? '프리셋 만들기' : 'Create preset'}</button>
    <p>{ko ? '만들어도 자동 적용되지 않습니다. 사용할 채팅의 장기기억에서 새 프리셋을 선택하세요. 언제든 이전 설정으로 돌아갈 수 있습니다.' : 'Creating a preset leaves chats unchanged. Select it in a chat’s memory menu to start, or restore the previous selection to stop.'}</p>
</section>

<style>
    section {background:linear-gradient(145deg,#282b42,#181822 46%);color:#ecebf7;border:1px solid #43435a;border-radius:18px;padding:clamp(12px,3%,24px);font-size:14px;line-height:1.6;word-break:keep-all;overflow-wrap:anywhere}
    header,strong,.ledger div,.create {display:flex;align-items:center;gap:8px}
    header {flex-wrap:wrap;color:#b2c9ff}
    h2 {font-size:21px;font-weight:700;letter-spacing:-.03em}
    span {font-size:12px;border:1px solid #68658b;border-radius:20px;padding:2px 10px;color:#e0d8ff}
    p {margin-top:9px;color:#cccbdc}
    aside {margin:14px 0 18px;border-left:3px solid #ffa06d;background:#382929;color:#ffd3b6;padding:10px 13px;border-radius:3px 9px 9px 3px}
    .choices {display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,140px),1fr));gap:9px}
    button {cursor:pointer;text-align:left;border-radius:12px;background:#242432;border:1px solid #444456;color:#c9c9db;padding:12px;font-size:13px}
    button:hover {border-color:#b7c8ff}
    button:focus-visible {outline:2px solid #ffc294;outline-offset:2px}
    button[aria-pressed=true] {background:#303958;border-color:#98bcff}
    strong,.ledger div {justify-content:space-between;color:#faf8ff;font-size:15px}
    small {display:block;color:#b6ceff;margin-top:10px;font-size:13px;font-variant-numeric:tabular-nums}
    .ledger {margin:16px 0;padding:12px 0;border-block:1px solid #393948}
    b {color:#91e2ca}
    .create {width:100%;justify-content:center;background:#b6cbff;color:#171e36;font-size:15px;font-weight:700}
</style>
