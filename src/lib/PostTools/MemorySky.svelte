<svg class="pm-sky" viewBox="0 0 428 226" fill="none" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
    <defs>
        <linearGradient id="pm-moon" x1=".35" y1="0" x2=".6" y2="1">
            <stop stop-color="#fff1d0"/><stop offset="1" stop-color="#fa6e88"/>
        </linearGradient>
        <linearGradient id="pm-hill" x1=".5" y1=".08" x2=".5" y2="1">
            <stop stop-color="#ae406b"/><stop offset="1" stop-color="#421936"/>
        </linearGradient>
        <linearGradient id="pm-leaf" x1="0" y1=".3" x2=".97" y2=".56">
            <stop stop-color="#b45679"/><stop offset=".55" stop-color="#fde8ca"/><stop offset="1" stop-color="#f78997"/>
        </linearGradient>
        <radialGradient id="pm-glow"><stop stop-color="#f35c74" stop-opacity=".58"/><stop offset="1" stop-color="#d12258" stop-opacity="0"/></radialGradient>
        <path id="pm-star" d="M0 -7Q.5 -.6 5 0Q.4 .5 0 7Q-.5 .5 -5 0Q-.6 -.5 0 -7Z"/>
    </defs>
    <ellipse cx="280" cy="113" rx="143" ry="126" fill="url(#pm-glow)"/>
    <g stroke="#ffafb1" stroke-width=".7">
        <circle cx="274" cy="102" r="76" opacity=".46" stroke-dasharray="1 4"/>
        <circle cx="274" cy="102" r="91" opacity=".17"/>
        <path d="M63 144C198 202 442 9 345 3M194 31C117 75 218 166 415 157" opacity=".36"/>
    </g>
    <circle cx="274" cy="98" r="54" fill="url(#pm-moon)"/>
    <path d="M129 163L164 132L209 119L232 103L254 117L272 113L290 98L304 94L348 75L365 90L390 92L433 58V229H122Z" fill="url(#pm-hill)"/>
    <path d="M107 119L142 108L182 95L209 117L240 120L271 133L303 125L346 96L379 122L421 100L433 104V227H74Z" fill="#642349"/>
    <path d="M20 174Q79 131 122 131Q162 128 209 145L294 156L356 121L386 139L440 101V226H6Z" fill="#3b1831"/>
    <path d="M208 226L244 160L329 142L405 180L439 156V226Z" fill="#2a152a"/>
    <g fill="#ffe2cc">
        <use href="#pm-star" x="191" y="56"/><use href="#pm-star" x="355" y="52"/><use href="#pm-star" x="128" y="100"/>
        <use href="#pm-star" x="386" y="26" opacity=".6"/><use href="#pm-star" x="252" y="24"/>
        {#each [[130,47],[175,90],[215,26],[160,70],[150,115],[309,35],[376,72],[332,76],[256,133],[326,16],[397,65],[238,38],[347,102],[278,20],[88,124],[213,71]] as point,i}
            <circle cx={point[0]} cy={point[1]} r={i % 3 === 1 ? 1.6 : 1} opacity={i % 2 ? .9 : .48}/>
        {/each}
    </g>
    <g stroke-linejoin="round">
        <path fill="#28152c" stroke="#c92c52" stroke-width="4" d="M143 186L171 136Q246 139 273 166Q304 139 376 136L406 186Q339 181 280 200H266Q202 181 143 186Z"/>
        <path d="M150 181L175 128Q240 128 273 164Q305 128 371 128L398 181Q334 177 273 196Q219 178 150 181Z" fill="#ae4562" stroke="#ffd1b9" stroke-width="1.3"/>
        <path d="M156 174L183 118Q242 124 273 164Q306 124 363 118L390 175Q340 165 273 194Q217 167 156 174Z" fill="url(#pm-leaf)"/>
        <path d="M273 164Q309 126 364 117L389 173Q336 165 273 194Z" fill="#ffcfb3"/>
        <path d="M275 185Q292 146 343 119L362 103Q355 151 275 185Z" fill="#f67986"/>
        <path d="M273 191Q266 151 215 131L182 118Q239 118 273 164Z" fill="#ffceaf"/>
        <path d="M273 163V192M161 179Q223 173 273 195Q329 173 392 179M182 164Q229 163 266 184M189 156Q231 156 261 177M300 178Q329 160 372 161" stroke="#8b3557" stroke-width="1" opacity=".6"/>
        <path d="M316 182L333 179L340 208L329 203L324 212Z" fill="#e52e5d"/>
    </g>
</svg>

<style>
    .pm-sky { width: 55%; height: auto; min-width: 276px; position: absolute; bottom: -2px; right: 0;
        mask-image: linear-gradient(to right, transparent, black 37%); pointer-events: none }
    @media (max-width: 964px) { .pm-sky { width: 62%; right: -12px } }
    @media (max-width: 730px) { .pm-sky { width: 48%; right: 0 } }
    @media (max-width: 550px) { .pm-sky { width: 65%; right: -14px; min-width: 221px } }
    @media (max-width: 385px) { .pm-sky { min-width: 192px; right: -11px } }
</style>
