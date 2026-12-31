<script lang="ts">
    import { clothing, type Clothes } from 'src/ts/story/standCostume'
    let { kind, name, look }: { kind: 'male' | 'female' | 'neutral'; name: string; look?: Clothes } = $props()
    const clothes = $derived(look ?? clothing(name))
    const rid = $props.id()
    const edge = $derived('edge-' + rid)
    const body = $derived('body-' + rid)
    const cloth = $derived('cloth-' + rid)
    const glint = '#e5d0a0'
    const tone = $derived(Array.from(name).reduce((n, c) => (n + c.codePointAt(0)) % 67, 0) + 191)
</script>

<svg viewBox="0 0 400 740" role="img" aria-label={name}>
    <defs>
        <linearGradient id={body} x1=".12" x2=".76" y1="0" y2="1">
            <stop stop-color={'hsl(' + tone + ' 23% 31%)'} /><stop offset=".62" stop-color="#1c2031" /><stop
                offset="1"
                stop-color="#131322"
            />
        </linearGradient>
        <linearGradient id={cloth} x1="0" x2="1" y1="0" y2=".55">
            <stop stop-color={'hsl(' + tone + ' 23% 23%)'} /><stop offset=".53" stop-color="#171b2c" />
            <stop offset=".93" stop-color={'hsl(' + tone + ' 26% 27%)'} /><stop offset="1" stop-color="#6d6b7d" />
        </linearGradient>
        <linearGradient id={edge} x1="0" x2="1" y1=".9" y2="0">
            <stop stop-color="#a8c8e8" stop-opacity=".24" /><stop offset=".5" stop-color="#dedefd" stop-opacity=".06" />
            <stop offset="1" stop-color="#ffddbe" stop-opacity=".75" />
        </linearGradient>
    </defs>
    <g fill={'url(#' + body + ')'} stroke={'url(#' + edge + ')'} stroke-width="2" stroke-linejoin="round">
        {#if kind === 'female'}
            <path
                d="M159 69Q108 110 124 197T65 336Q113 334 146 283Q133 339 88 356Q160 381 196 293L274 301Q314 347 342 329Q277 252 302 170Q326 22 213 32Z"
            />
        {/if}
        <path
            d="M163 161L156 221L135 239L113 257Q74 267 59 276Q32 294 34 344L5 567L28 740H367L394 577L374 342Q372 285 348 273L279 245L256 221L247 167Z"
        />
        <path
            d="M148 104Q126 60 182 36Q284 11 279 111L278 149L267 176L259 193L221 217Q214 222 202 215L170 192L154 176Q133 168 133 143Q139 134 149 138Z"
        />
        {#if kind === 'male'}
            <path
                d="M138 137Q122 110 129 84L115 95Q119 72 140 49L127 52Q143 36 171 30L157 17L202 22L216 8L229 22Q264 15 284 51L293 39L291 68L306 101L293 89L285 124L273 89L251 65L246 91L225 72L187 106L189 86L164 121L151 116L148 143Z"
            />
        {:else}
            <path
                d="M136 153Q94 37 203 25Q282 11 292 91Q298 149 276 199L277 133L265 99L248 78L254 113L226 81L198 121L198 100L167 127L170 106Q144 139 162 204L140 177L131 193Z"
            />
        {/if}
        {#if clothes === 'uniform'}
            <path
                d="M123 78L107 47Q108 28 144 22Q186 5 222 9L290 27Q307 35 293 53L279 77L277 119Q266 103 220 98Q155 95 139 121L136 91Z"
                fill={'url(#' + cloth + ')'}
            />
            <path d="M122 59C176 41 240 41 289 58L280 96Q195 75 132 99Z" fill="#171b2d" />
            <path d="M131 85Q209 62 283 80" fill="none" stroke={glint} stroke-width="3.6" opacity=".84" />
            <path d="M143 93Q206 69 281 86L316 99Q314 114 283 116Q210 100 172 112Z" fill="#0e101d" />
            <path d="M161 102Q236 90 298 109" stroke={glint} opacity=".7" fill="none" />
            <g stroke={glint} stroke-width="2.2" fill="#665846">
                <circle cx="221" cy="59" r="12" /><path d="M209 54L188 52L208 63M233 54L254 52L233 63" />
                <path d="M221 51L227 61H215Z" fill={glint} />
            </g>
        {/if}
        <path d="M191 210L181 245L211 259L243 222L245 201L215 219Z" fill="#090c1b" opacity=".46" stroke="none" />
        <path d="M150 143Q144 132 139 145L143 155M149 161L156 170M260 191L272 151L278 153" fill="none" opacity=".59" />
        {#if clothes === 'cloak' || clothes === 'hoodie'}
            <path
                d="M149 217Q104 195 76 222L95 267L58 299L74 326L193 367L272 353L339 293L298 265Q307 220 264 215Q278 259 209 276Q173 262 149 217"
                fill={'url(#' + cloth + ')'}
            />
            <path
                d="M109 225Q131 274 206 304Q281 273 290 252M92 263L201 333L267 289M118 284L111 407M275 284L267 401"
                fill="none"
                opacity=".6"
            />
            {#if clothes === 'cloak'}
                <path
                    d="M79 257Q13 272 1 487L-39 740H88Q195 564 195 328L98 262ZM307 258Q380 276 392 453L428 740H301Q207 531 206 326Z"
                    fill={'url(#' + cloth + ')'}
                />
                <path
                    d="M20 491L52 361L102 275M27 652Q135 436 152 312M273 301Q291 433 387 571"
                    opacity=".6"
                    fill="none"
                />
                <path
                    d="M141 286Q191 389 253 286M118 275Q192 429 281 265"
                    fill="none"
                    stroke={glint}
                    opacity=".56"
                    stroke-dasharray="6 3"
                />
                <path d="M202 284L219 307L203 334L186 307Z" stroke={glint} fill="#254958" stroke-width="4" />
            {:else}
                <path
                    d="M58 286Q94 330 83 463L57 525M338 283Q306 322 326 505L360 558M177 343L187 615M198 343L206 616M116 481L57 595M116 481H277L344 578"
                    fill="none"
                />
                {#each [154, 246] as u}
                    <path d={'M' + u + ' 312l-8 94'} stroke={glint} opacity=".69" stroke-width="4" />
                    <circle cx={u - 8} cy="408" r="6" fill={glint} />
                {/each}
            {/if}
        {:else}
            <path
                d="M153 213L128 237L149 295L196 258L251 221L269 239L244 294L196 258L177 276L188 302L183 371L206 431L223 381L209 301L222 277L196 258Z"
                opacity=".72"
            />
            <path
                d="M129 235L94 281L116 306L98 327L189 448L200 600L209 449L301 325L278 299L310 267L264 231M55 285Q103 320 83 464L77 526L37 553M338 283Q306 322 326 505L360 558M91 503L152 490M247 488L307 501"
                fill="none"
            />
            {#if clothes === 'uniform' || clothes === 'jacket'}
                {#each [0, 1] as i}
                    <g transform={i ? 'translate(400 0) scale(-1 1)' : ''}>
                        <path d="M54 278L125 238L132 257L60 291Z" fill="#0b1223" />
                        <path d="M65 282L127 248M75 288L132 257" stroke={glint} stroke-width="2" opacity=".77" />
                        <path d="M91 402L154 415V446L89 434Z" fill={'url(#' + cloth + ')'} />
                        <circle cx="117" cy="426" r="3.4" fill={glint} />
                        {#if clothes === 'jacket'}
                            <path d="M27 356L78 361L77 388L24 383Z" fill="#d6af50" opacity=".64" />
                        {/if}
                    </g>
                {/each}
                <g fill={glint} opacity=".73"
                    ><circle cx="205" cy="451" r="5" /><circle cx="202" cy="508" r="5" />
                    <path d="M252 388L304 377V391L252 402Z" /><path
                        d="M256 393L299 384"
                        stroke="#544533"
                        stroke-width="4"
                    />
                </g>
            {:else if clothes === 'medic'}
                <path
                    d="M144 220Q88 258 112 386C114 419 149 465 173 398Q181 369 155 291M230 285Q278 356 290 282L254 217"
                    fill="none"
                    stroke="#9baebd"
                    stroke-width="6"
                />
                <circle cx="291" cy="352" r="16" fill="#5c7281" /><circle cx="291" cy="352" r="11" fill="#212a37" />
                <path d="M290 278L292 337" stroke="#a6bec4" stroke-width="5" />
                <path d="M239 391L308 382V417L239 426Z" fill="#536170" stroke="#91b5c0" />
                <path d="M249 403L269 400M259 391L259 413" stroke="#f1ccac" stroke-width="5" />
                <path d="M279 404L300 401M279 411L300 408" stroke="#a8bfc8" stroke-width="3" />
            {:else if clothes === 'apron'}
                <path
                    d="M113 248L139 236L152 356H255L261 234L279 244L268 364Q260 430 316 458L341 740H79L86 459Q133 425 127 352Z"
                    fill={'url(#' + cloth + ')'}
                />
                <path
                    d="M110 472H289M153 535H262V608L199 620L153 609Z"
                    stroke={glint}
                    opacity=".61"
                    fill="none"
                    stroke-dasharray="6 4"
                />
                <circle cx="142" cy="373" r="5.4" fill={glint} /><circle cx="264" cy="373" r="5.4" fill={glint} />
            {/if}
        {/if}
        <path d="M31 427L32 462L58 500M374 408L380 486L360 535" opacity=".49" fill="none" />
    </g>
</svg>

<style>
    svg {
        display: block;
        width: 100%;
        height: 100%;
        overflow: visible;
    }
</style>
