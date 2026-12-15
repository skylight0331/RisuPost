<script lang="ts">
    import { GaugeIcon, SlidersHorizontalIcon } from '@lucide/svelte'
    import { bootReport, type summarizeLoad } from 'src/ts/postTools/performance'

    let { report, ko, canTune, onTune, disabled }: {
        report: ReturnType<typeof summarizeLoad>, ko: boolean, canTune: boolean, onTune: () => void, disabled: boolean
    } = $props()
    const t = (a: string, b: string) => ko ? a : b
    const fmt = (n: number) => n.toLocaleString(ko ? 'ko-KR' : 'en-US')
    const timings = bootReport()
    const labels = $derived({
        'start-to-first-frame': t('첫 화면까지', 'First frame'), 'db-fetch': t('데이터 읽기', 'Fetch database'),
        decode: t('압축 해제·해석', 'Decode database'), 'load-plugins': t('플러그인 준비', 'Load plugins'),
        'set-database': t('설정 불러오기', 'Apply settings'), 'convert-stubs': t('채팅 목록 준비', 'Prepare chat list')
    } as Record<string,string>)
    const metrics = $derived([
        ...(report.currentChat ? [
            { name: t('대화 메시지', 'Messages'), value: report.currentChat.turns },
            { name: t('기억 카드', 'Memory cards'), value: report.currentChat.cards }
        ] : []),
        { name: t('사용 중인 모듈', 'Active modules'), value: report.activeModules },
        { name: t('켜진 플러그인', 'Enabled plugins'), value: report.enabledPlugins },
    ])
</script>

<section class="rp-stack">
    <div class="rp-row rp-spread">
        <h3>{t('이 기기의 사용량', 'On this device')}</h3>
        <span class="rp-muted">{t('외부 전송 없음', 'Offline')}</span>
    </div>
    <div class="metrics">
        {#each metrics as m}
            <div><span class="rp-muted">{m.name}</span><strong>{fmt(m.value)}</strong></div>
        {/each}
    </div>
    <div class="tune rp-stack">
        <h4 class="rp-row"><GaugeIcon size={17}/>{t('긴 대화 가볍게 보기', 'Smoother long chats')}</h4>
        <p>{t('화면에 한 번에 그리는 메시지 수와 답변이 보이는 빈도만 조절해요. 모델에 보내는 대화 길이나 모듈은 그대로입니다.', 'Adjusts the number of messages drawn at a time and how often replies appear during streaming. Your context length and active modules stay the same.')}</p>
        {#if canTune}
            <button class="rp-primary" disabled={disabled} onclick={onTune}><SlidersHorizontalIcon size={15}/>{t('추천 설정 보기', 'Review suggested settings')}</button>
        {:else}
            <span class="rp-muted">{t('이미 가볍게 표시하도록 설정되어 있어요.', 'Your display is already tuned for long chats.')}</span>
        {/if}
    </div>
    {#if timings.length}
        <details open>
            <summary>{t('이번 실행 시간', 'This launch')}</summary>
            {#each timings as row}
                <div class="pair" class:total={row.key === 'start-to-first-frame'}>
                    <span>{labels[row.key]}</span>
                    <div class="bar"><div style:width={Math.min(100,row.ms / Math.max(1,timings[0].ms)*100) + '%'}></div></div>
                    <span>{fmt(row.ms)} ms</span>
                </div>
            {/each}
        </details>
    {/if}
    {#if report.currentBot}
        {@const bot = report.currentBot}
        <div class="rp-rule">
            <h4>{t('현재 봇', 'Current bot')}</h4>
            <p class="rp-muted">{t('에셋', 'Assets')} {fmt(bot.assets)} · {t('로어', 'Lore')} {fmt(bot.lore)} ·
                {t('정규식·트리거', 'Regex & triggers')} {fmt(bot.scripts + bot.triggers)}</p>
        </div>
    {/if}
    {#if report.activeModules}
        <details open>
            <summary>{t('항목이 많은 모듈', 'Modules by entry count')}</summary>
            {#each report.largestByEntries as m}
                <div class="rp-rule"><strong>{m.name}</strong>
                    <p class="rp-muted">{t('에셋', 'Assets')} {fmt(m.assets)} · {t('로어', 'Lore')} {fmt(m.lore)} · {t('정규식·트리거', 'Regex & triggers')} {fmt(m.regex + m.triggers)}</p>
                </div>
            {/each}
        </details>
    {/if}
    {#if report.pluginSizes?.length}
        <details open>
            <summary>{t('코드가 긴 플러그인', 'Plugins by source length')}</summary>
            {#each report.pluginSizes as p}
                <div class="rp-row rp-spread rp-rule"><strong>{p.name}</strong><span class="rp-muted">{fmt(p.characters)} {t('자', 'characters')}</span></div>
            {/each}
        </details>
    {/if}
    <p class="rp-muted">{t('실행 시간은 현재 창에서 측정한 일부 구간입니다. 항목 수와 코드 길이는 규모를 파악하는 참고값이며 실제 처리 시간과 다를 수 있어요.', 'Timings cover selected phases in this window. Counts and code length describe size. They may differ from actual processing cost.')}</p>
</section>

<style>
    section { gap: 12px }
    .metrics { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(22%, 125px), 1fr)); gap: 7px }
    @media(max-width: 600px) { .metrics { grid-template-columns: repeat(2, minmax(0, 1fr)) } }
    .metrics > div { background: var(--base); padding: 10px 12px; border-radius: 10px; display: grid; gap: 2px }
    .metrics strong { font-size: 21px; font-weight: 600; font-variant-numeric: tabular-nums }
    .tune { background: var(--tint); padding: 14px; border-radius: 12px; gap: 8px; align-items: flex-start }
    .tune h4 { color: var(--accent-ink) }
    p { font-size: 13px; line-height: 1.6 }
    .rp-rule strong { font-size: 14px; overflow-wrap: anywhere }
    .pair { display: grid; grid-template-columns: minmax(112px, 1fr) 1.6fr minmax(68px, auto); align-items: center; padding: 5px 0; gap: 6px; font-size: 13px; font-variant-numeric: tabular-nums }
    .pair span:last-child { text-align: right }
    .total { font-weight: 600; color: var(--accent-ink) }
    .bar { background: var(--base); border-radius: 5px; height: 6px }
    .bar > div { background: var(--accent-ink); border-radius: inherit; height: 100% }
</style>
