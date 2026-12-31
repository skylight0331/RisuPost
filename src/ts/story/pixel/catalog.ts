/** Public place IDs are the interchange format. Each location has an
 * independent composition in the renderer. No external assets are required. */
export const families = {
    skyline: '도시 전망',
    street: '거리와 교통',
    garden: '정원과 동양',
    oldtown: '역사와 판타지',
    water: '호수와 바다',
    wild: '들판과 산림',
    indoor: '집과 학교',
    culture: '상점과 문화',
    hall: '궁전과 공방',
    underground: '동굴과 지하',
    vehicle: '이동 수단',
    other: '이세계와 우주'
}
export type Family = keyof typeof families
export type Place =
    | 'city'
    | 'bridge'
    | 'harbor'
    | 'highway'
    | 'parking'
    | 'rooftop-school'
    | 'stadium'
    | 'factory'
    | 'apocalypse'
    | 'cyber'
    | 'scifi'
    | 'seoul'
    | 'observatory'
    | 'roofgarden'
    | 'industrial-canal'
    | 'solar-roof'
    | 'street'
    | 'alley'
    | 'suburb'
    | 'mall'
    | 'convenience'
    | 'market'
    | 'police'
    | 'warehouse'
    | 'bus-stop'
    | 'station'
    | 'railroad'
    | 'airport'
    | 'school'
    | 'lantern-alley'
    | 'bakery'
    | 'crosswalk'
    | 'tram-tracks'
    | 'metro'
    | 'flower-shop'
    | 'night-market'
    | 'record-shop'
    | 'laundry-lane'
    | 'park'
    | 'festival'
    | 'amusement'
    | 'eastern'
    | 'shrine'
    | 'palace-east'
    | 'sakura'
    | 'garden-palace'
    | 'graveyard'
    | 'track'
    | 'hanok'
    | 'tea-garden'
    | 'lotus'
    | 'red-maple'
    | 'windmill'
    | 'rose-maze'
    | 'pagoda'
    | 'vineyard'
    | 'medieval'
    | 'castle'
    | 'arabian'
    | 'steampunk'
    | 'western'
    | 'mansion'
    | 'arena'
    | 'tower'
    | 'clocktower'
    | 'ancient'
    | 'temple'
    | 'ruins'
    | 'battlefield'
    | 'cabin'
    | 'citadel'
    | 'aqueduct'
    | 'sky-temple'
    | 'watch-post'
    | 'desert-ruins'
    | 'clockwork'
    | 'fortress-port'
    | 'ocean'
    | 'coast'
    | 'cliff-sea'
    | 'lighthouse'
    | 'river'
    | 'waterfall'
    | 'lake-pier'
    | 'oasis'
    | 'swamp'
    | 'ship-deck'
    | 'islet'
    | 'canal-town'
    | 'tidal-flat'
    | 'glacier'
    | 'pool-deck'
    | 'fishing-port'
    | 'river-bridge'
    | 'lagoon'
    | 'salt-flat'
    | 'marina'
    | 'prehistoric'
    | 'forest'
    | 'dark-forest'
    | 'jungle'
    | 'bamboo'
    | 'plain'
    | 'flower-field'
    | 'autumn'
    | 'farm'
    | 'mountain'
    | 'canyon'
    | 'desert'
    | 'tundra'
    | 'aurora'
    | 'volcano'
    | 'camp'
    | 'lavender'
    | 'rice-paddy'
    | 'redwoods'
    | 'sunflower'
    | 'winter-pine'
    | 'mushroom'
    | 'meadow'
    | 'highlands'
    | 'wind-farm'
    | 'ravine'
    | 'star-camp'
    | 'suspension'
    | 'room'
    | 'living-room'
    | 'kitchen'
    | 'bathroom'
    | 'hotel'
    | 'balcony'
    | 'office'
    | 'hospital'
    | 'gym'
    | 'onsen'
    | 'pool'
    | 'studio'
    | 'laundromat'
    | 'elevator'
    | 'corridor'
    | 'attic'
    | 'basement'
    | 'classroom'
    | 'school-hallway'
    | 'clubroom'
    | 'infirmary'
    | 'cafeteria'
    | 'library'
    | 'dojo'
    | 'teahouse'
    | 'inn-east'
    | 'dorm'
    | 'science-lab'
    | 'music-room'
    | 'recording'
    | 'art-room'
    | 'comfy-desk'
    | 'clinic'
    | 'train-hall'
    | 'conservatory'
    | 'studio-flat'
    | 'club'
    | 'bar'
    | 'casino'
    | 'restaurant'
    | 'diner'
    | 'cafe'
    | 'theater'
    | 'cinema'
    | 'arcade'
    | 'aquarium'
    | 'museum'
    | 'bookstore'
    | 'florist-cafe'
    | 'jazz'
    | 'ramen'
    | 'gallery'
    | 'pc-room'
    | 'roastery'
    | 'bakery-inside'
    | 'planetarium'
    | 'ballroom'
    | 'throne'
    | 'hall'
    | 'tavern'
    | 'guild'
    | 'shop'
    | 'forge'
    | 'alchemy'
    | 'cathedral'
    | 'greenhouse'
    | 'courtroom'
    | 'archive'
    | 'opera'
    | 'dining'
    | 'tower-study'
    | 'sanctum'
    | 'bunker'
    | 'lab'
    | 'dungeon'
    | 'prison'
    | 'sewer'
    | 'mine'
    | 'abandoned'
    | 'crypt'
    | 'ritual'
    | 'cave'
    | 'crystal'
    | 'ice-cave'
    | 'magma-chamber'
    | 'catacomb'
    | 'server'
    | 'subway-tunnel'
    | 'car'
    | 'train'
    | 'carriage'
    | 'ship-cabin'
    | 'airship'
    | 'airplane'
    | 'submarine'
    | 'spaceship'
    | 'bus'
    | 'cable-car'
    | 'cockpit'
    | 'sleeper'
    | 'sky'
    | 'floating-island'
    | 'underwater'
    | 'space'
    | 'alien-world'
    | 'abyss'
    | 'dream'
    | 'void'
    | 'ring-planet'
    | 'nebula'
    | 'astral-gate'
    | 'moon-base'
    | 'sunken-city'
    | 'mirror-lake'
    | 'cloud-ocean'
    | 'orbital-port'
const lexicon: Record<Family, string> = {
    skyline: `city 도심 야경|도심,도시의,city skyline
bridge 대교|대교,한강대교
harbor 컨테이너 부두|항구,선착장,부두,harbor
highway 고속도로|고속도로,고가도로
parking 옥외 주차장|주차장
rooftop-school 학교 옥상|학교 옥상
stadium 경기장|경기장,스타디움
factory 공장 지대|공장,굴뚝
apocalypse 덩굴에 뒤덮인 폐도시|폐도시,멸망한 도시,폐허가 된 도시
cyber 네온 전광판 거리|사이버펑크,네온 간판,cyberpunk
scifi 궤도 엘리베이터|우주 엘리베이터,미래 도시
seoul 한강변|한강,한강변
observatory 전망대|전망대
roofgarden 옥상 정원|옥상 정원,루프톱
industrial-canal 공업 운하|운하
solar-roof 태양광 발전소|태양광`,
    street: `street 도로|도롯가,도심 거리,대로변
alley 뒷골목|골목,골목길,alley
suburb 주택가|주택가,교외
mall 백화점|백화점,쇼핑몰
convenience 편의점|편의점,convenience store
market 재래시장|시장통,재래시장
police 경찰서|경찰서
warehouse 물류 창고|창고
bus-stop 버스 정류장|버스 정류장,정류장,bus stop
station 기차역|기차역,승강장,플랫폼,train station
railroad 철길 건널목|철길,건널목,철도
airport 공항 활주로|공항,활주로
school 교문 앞|교문,등굣길,학교 앞
lantern-alley 포장마차 골목|포장마차
bakery 빵집 앞|빵집,베이커리
crosswalk 횡단보도|횡단보도,사거리
tram-tracks 노면전차 거리|노면전차
metro 지하철 승강장|지하철역,지하철 승강장
flower-shop 꽃집|꽃집
night-market 야시장|야시장
record-shop 레코드 가게|레코드 가게
laundry-lane 빨래 널린 언덕|달동네`,
    garden: `park 공원|공원,벤치
festival 축제 거리|축제,마쓰리
amusement 놀이공원|놀이공원,관람차
eastern 기와지붕 마을|기와지붕,기와집
shrine 신사|신사 경내,토리이
palace-east 궁궐|궁궐,고궁,황궁
sakura 벚꽃길|벚꽃길,벚나무,벚꽃
garden-palace 분수 정원|분수대,궁전 정원
graveyard 묘지|공동묘지,묘지,묘비
track 운동장|운동장,육상 트랙
hanok 한옥 마당|한옥
tea-garden 차밭|차밭,녹차밭
lotus 연꽃 연못|연못,연꽃
red-maple 단풍 정자|단풍 정자
windmill 풍차 언덕|풍차
rose-maze 장미 미로|장미정원,미로 정원
pagoda 산사|산사,산속 절
vineyard 포도밭|포도밭`,
    oldtown: `medieval 성곽 마을|성곽,중세 마을
castle 고성|성채,고성,성벽,castle
arabian 사막 왕궁|아라비아,사막 도시
steampunk 증기 도시|증기기관,스팀펑크
western 서부 마을|황야의 마을,서부 마을
mansion 저택|저택,대저택
arena 검투장|경기 투기장,검투장,투기장
tower 첨탑|마탑,첨탑,마법사의 탑
clocktower 시계탑|시계탑
ancient 고대 신전|고대 신전
temple 석조 신전|신전
ruins 유적|유적,폐허
battlefield 전장|전장,전쟁터
cabin 통나무집|오두막,통나무집
citadel 설산 요새|요새
aqueduct 고대 수도교|수도교
sky-temple 하늘 신전|하늘 신전
watch-post 국경 초소|국경,초소
desert-ruins 모래에 잠긴 도시|사막 유적
clockwork 천문 시계탑|천문 시계
fortress-port 성채 항구|항구 도시`,
    water: `ocean 수평선|수평선,바다 위,open sea
coast 해변|해변,모래사장,해안가,beach
cliff-sea 해안 절벽|절벽,해안 절벽
lighthouse 등대|등대
river 강가|강가,강변,강물,riverbank
waterfall 폭포|폭포,waterfall
lake-pier 호수 선착장|호숫가,호수,호반,lake
oasis 오아시스|오아시스
swamp 늪|늪지,늪
ship-deck 범선 갑판|갑판
islet 열대 섬|열대 섬,무인도
canal-town 수상 마을|수상 마을
tidal-flat 갯벌|갯벌
glacier 빙하 호수|빙하
pool-deck 리조트 수영장|리조트 수영장
fishing-port 어촌|어촌,고깃배
river-bridge 징검다리|징검다리,냇가
lagoon 산호초 석호|석호,산호초
salt-flat 소금 사막|소금 사막
marina 요트 선착장|요트,마리나`,
    wild: `prehistoric 원시림|원시림
forest 숲길|숲길,숲속,숲을,forest
dark-forest 깊은 숲|깊은 숲,어두운 숲
jungle 열대 우림|정글,열대 우림
bamboo 대나무 숲|대나무,죽림
plain 풀밭|풀밭,평원,들판
flower-field 꽃밭|꽃밭,꽃들이
autumn 가을 숲|가을 숲,단풍
farm 농장|농장,농촌
mountain 산맥|산맥,산봉우리,정상에,산길
canyon 협곡|협곡
desert 모래 언덕|사막,모래 언덕
tundra 설원|설원,눈밭
aurora 극야|오로라
volcano 화산|화산,용암
camp 야영지|야영,캠핑,모닥불
lavender 라벤더 들판|라벤더
rice-paddy 논두렁|논두렁,논밭
redwoods 거목의 숲|거목,삼나무
sunflower 해바라기밭|해바라기
winter-pine 눈 내린 솔숲|설산,겨울 숲
mushroom 버섯 숲|버섯 숲
meadow 민들레 언덕|민들레,초원
highlands 고산 지대|고원,고산
wind-farm 바람 언덕|풍력발전기
ravine 붉은 고원|붉은 협곡
star-camp 별빛 캠프|천체 관측
suspension 출렁다리|출렁다리,구름다리`,
    indoor: `room 침실|침실,자취방,내 방,방 안,bedroom
living-room 거실|거실,소파
kitchen 부엌|주방,부엌
bathroom 욕실|욕실,화장실
hotel 호텔|호텔,호텔방
balcony 베란다|베란다,발코니
office 사무실|사무실,회사,사무소
hospital 병실|병실,병원
gym 헬스장|헬스장,체육관
onsen 온천|온천,노천탕
pool 실내 수영장|수영장
studio 작업실|작업실,화실
laundromat 빨래방|세탁소,빨래방
elevator 엘리베이터|엘리베이터,승강기
corridor 복도|복도
attic 다락방|다락방,다락
basement 지하실|지하실
classroom 교실|교실,칠판,classroom
school-hallway 학교 복도|학교 복도
clubroom 동아리 방|동아리방,동아리실
infirmary 보건실|보건실
cafeteria 급식실|급식실,구내식당
library 도서관|도서관,서가,library
dojo 도장|도장 바닥,검도장,무도장
teahouse 다실|찻집,다실
inn-east 객잔|객잔
dorm 기숙사|기숙사
science-lab 과학실|과학실,화학실
music-room 음악실|음악실,피아노
recording 녹음실|녹음실
art-room 미술실|미술실
comfy-desk 책상 앞|책상 앞,책상에
clinic 진료실|진료실
train-hall 역 대합실|대합실
conservatory 식물 연구실|식물 연구실
studio-flat 원룸|원룸`,
    culture: `club 클럽|나이트클럽,클럽 안
bar 칵테일 바|바텐더,칵테일 바
casino 카지노|카지노
restaurant 레스토랑|레스토랑,식당
diner 심야 식당|다이너,심야 식당
cafe 카페|카페,커피숍,coffee shop,cafe
theater 공연장|극장,공연장
cinema 영화관|영화관,상영관
arcade 오락실|오락실,아케이드
aquarium 수족관|수족관,아쿠아리움
museum 박물관|박물관,전시장
bookstore 서점|서점,헌책방
florist-cafe 온실 카페|온실 카페
jazz 재즈 바|재즈 바
ramen 라멘집|라멘,우동집
gallery 미술관|미술관,갤러리
pc-room PC방|pc방,피시방
roastery 로스터리|로스터리
bakery-inside 제과점|제과점,디저트 가게
planetarium 별자리 투영관|플라네타륨,천체투영관`,
    hall: `ballroom 무도회장|무도회장,무도회
throne 알현실|옥좌,왕좌,알현실
hall 대연회장|대연회장,연회장,대홀
tavern 선술집|선술집,술집,여관,tavern
guild 길드 홀|길드
shop 잡화점|잡화점,상점
forge 대장간|대장간,용광로
alchemy 연금술 공방|연금술,포션
cathedral 대성당|성당,예배당,성소
greenhouse 유리 온실|온실
courtroom 법정|법정,재판장
archive 고문서고|기록보관소,서고
opera 오페라 극장|오페라
dining 긴 식탁|식탁,식사실
tower-study 탑 안의 서재|서재
sanctum 마법진 연구실|마법진 연구실`,
    underground: `bunker 벙커|벙커,방공호
lab 실험실|실험실,연구소
dungeon 지하 미궁|던전,미궁
prison 감옥|감옥,감방,교도소
sewer 하수도|하수구,하수도
mine 광산|광산,갱도
abandoned 버려진 병원|폐병원,버려진 병원
crypt 지하 묘소|묘소,납골당
ritual 의식의 방|의식의 방,제단,마법진
cave 동굴|동굴,석굴
crystal 수정 동굴|수정 동굴,크리스탈
ice-cave 얼음 동굴|얼음 동굴
magma-chamber 마그마 동굴|마그마
catacomb 지하 수로|지하 수로
server 서버실|서버실,데이터 센터
subway-tunnel 지하 터널|터널`,
    vehicle: `car 자동차 안|차 안,자동차,차창
train 열차 안|열차,기차 안,전철 안,지하철 안
carriage 마차|마차
ship-cabin 선실|선실
airship 비행선|비행선
airplane 비행기 안|비행기,기내
submarine 잠수함|잠수함
spaceship 우주선|우주선,함교
bus 버스 안|버스 안,버스에
cable-car 케이블카|케이블카
cockpit 조종석|조종석
sleeper 침대열차|침대 열차`,
    other: `sky 구름 위|구름 위,하늘 위
floating-island 공중섬|부유섬,공중섬
underwater 물속|물속,바닷속,수중
space 우주|우주 공간,은하수,별무리
alien-world 외계 행성|외계 행성,외계
abyss 심연|심연
dream 꿈결|꿈속,꿈결
void 공허|공허,무의 공간
ring-planet 고리 행성|토성,고리 행성
nebula 성운|성운
astral-gate 차원문|차원문,포털
moon-base 달 기지|달 기지,달 표면
sunken-city 침몰 도시|해저 도시,해저 유적
mirror-lake 거울의 세계|거울의 세계
cloud-ocean 운해|운해,구름 바다
orbital-port 우주 정거장|우주 정거장,우주정거장`
}
export type Location = { id: Place; label: string; family: Family; cues: string[] }
export const locations: Location[] = (Object.keys(lexicon) as Family[]).flatMap((family) =>
    lexicon[family].split('\n').map((raw) => {
        const [name, cues] = raw.split('|')
        const split = name.indexOf(' ')
        return { id: name.slice(0, split) as Place, label: name.slice(split + 1), family, cues: cues.split(',') }
    })
)
export const places = new Map(locations.map((loc) => [loc.id, loc]))
export const weather = {
    clear: '맑음',
    sunbeams: '햇살',
    cloudy: '흐림',
    rain: '비',
    storm: '뇌우',
    snow: '눈',
    fog: '안개',
    sand: '모래바람',
    petals: '꽃비',
    leaves: '낙엽',
    fireflies: '반딧불이',
    dust: '빛 먼지',
    bubbles: '물거품',
    starfall: '유성우',
    embers: '불티',
    ash: '잿가루',
    energy: '마력',
    drizzle: '이슬비',
    downpour: '폭우',
    blizzard: '눈보라',
    sleet: '진눈깨비',
    mist: '물안개',
    pollen: '꽃가루',
    aurora: '오로라',
    sparks: '반짝임',
    fireworks: '불꽃놀이',
    rainbow: '무지개',
    wind: '강풍',
    hail: '우박',
    comet: '혜성'
}
export const times = {
    midnight: '한밤중',
    predawn: '동트기 전',
    dawn: '새벽',
    sunrise: '일출',
    morning: '아침',
    noon: '정오',
    afternoon: '오후',
    golden: '해 질 무렵',
    sunset: '노을',
    dusk: '땅거미',
    blue: '푸른 저녁',
    night: '밤'
}
export type Weather = keyof typeof weather
export type Time = keyof typeof times
export type Scene = { place: Place; weather: Weather; time: Time }
export const defaults: Scene = { place: 'lake-pier', weather: 'clear', time: 'sunset' }
export const sceneKey = (s: Scene) => [s.place, s.weather, s.time].join('/')

const placeAliases = new Map<string, Place>([
    ['bedroom', 'room'],
    ['my-room', 'room'],
    ['livingroom', 'living-room'],
    ['living', 'living-room'],
    ['home', 'living-room'],
    ['house', 'suburb'],
    ['apartment', 'studio-flat'],
    ['flat', 'studio-flat'],
    ['bath', 'bathroom'],
    ['coffee', 'cafe'],
    ['coffee-shop', 'cafe'],
    ['coffeeshop', 'cafe'],
    ['palace', 'castle'],
    ['royal-palace', 'castle'],
    ['village', 'medieval'],
    ['town', 'medieval'],
    ['old-town', 'medieval'],
    ['woods', 'forest'],
    ['deep-forest', 'dark-forest'],
    ['rainforest', 'jungle'],
    ['bamboo-forest', 'bamboo'],
    ['pine-forest', 'winter-pine'],
    ['snow-forest', 'winter-pine'],
    ['beach', 'coast'],
    ['seashore', 'coast'],
    ['sea', 'ocean'],
    ['lake', 'lake-pier'],
    ['pier', 'lake-pier'],
    ['cliff', 'cliff-sea'],
    ['port', 'harbor'],
    ['dock', 'harbor'],
    ['docks', 'harbor'],
    ['wharf', 'harbor'],
    ['riverbank', 'river'],
    ['riverside', 'river'],
    ['stream', 'river'],
    ['falls', 'waterfall'],
    ['island', 'islet'],
    ['marsh', 'swamp'],
    ['swampland', 'swamp'],
    ['school-corridor', 'school-hallway'],
    ['hallway', 'corridor'],
    ['rooftop', 'rooftop-school'],
    ['school-rooftop', 'rooftop-school'],
    ['dormitory', 'dorm'],
    ['gaekjan', 'inn-east'],
    ['tea-room', 'teahouse'],
    ['shopping-mall', 'mall'],
    ['convenience-store', 'convenience'],
    ['supermarket', 'convenience'],
    ['mart', 'convenience'],
    ['store', 'shop'],
    ['subway', 'metro'],
    ['train-station', 'station'],
    ['bus-station', 'bus-stop'],
    ['cyberpunk', 'cyber'],
    ['futuristic', 'scifi'],
    ['post-apocalypse', 'apocalypse'],
    ['ruin', 'ruins'],
    ['church', 'cathedral'],
    ['chapel', 'cathedral'],
    ['laboratory', 'lab'],
    ['hot-spring', 'onsen'],
    ['hotspring', 'onsen'],
    ['cemetery', 'graveyard'],
    ['grave', 'graveyard'],
    ['garden', 'garden-palace'],
    ['plaza', 'city'],
    ['downtown', 'city'],
    ['back-alley', 'alley'],
    ['backstreet', 'alley'],
    ['dining-room', 'dining'],
    ['banquet', 'dining'],
    ['throne-room', 'throne'],
    ['magic-tower', 'tower'],
    ['wizard-tower', 'tower-study'],
    ['alchemy-lab', 'alchemy'],
    ['blacksmith', 'forge'],
    ['inn', 'tavern'],
    ['pub', 'tavern'],
    ['ship', 'ship-deck'],
    ['boat', 'ship-deck'],
    ['deck', 'ship-deck'],
    ['plane', 'airplane'],
    ['flight', 'airplane'],
    ['starship', 'spaceship'],
    ['field', 'plain'],
    ['grassland', 'plain'],
    ['grass', 'meadow'],
    ['hill', 'highlands'],
    ['hills', 'highlands'],
    ['snowfield', 'tundra'],
    ['mountain-peak', 'mountain'],
    ['peak', 'mountain'],
    ['summit', 'mountain'],
    ['valley', 'ravine'],
    ['gorge', 'canyon'],
    ['countryside', 'farm'],
    ['farmland', 'farm'],
    ['ranch', 'farm'],
    ['campground', 'camp'],
    ['campsite', 'camp'],
    ['tent', 'camp'],
    ['amusement-park', 'amusement'],
    ['theme-park', 'amusement'],
    ['cherry-blossom', 'sakura'],
    ['blossom', 'sakura'],
    ['jail', 'prison'],
    ['cell', 'prison'],
    ['sewers', 'sewer'],
    ['tomb', 'crypt'],
    ['altar', 'ritual'],
    ['cavern', 'cave'],
    ['crystal-cave', 'crystal'],
    ['volcanic', 'volcano'],
    ['magma', 'magma-chamber'],
    ['lava', 'magma-chamber'],
    ['bazaar', 'arabian'],
    ['estate', 'mansion'],
    ['villa', 'mansion'],
    ['gymnasium', 'gym'],
    ['swimming-pool', 'pool'],
    ['concert', 'opera'],
    ['concert-hall', 'opera'],
    ['movie-theater', 'cinema'],
    ['game-center', 'arcade'],
    ['net-cafe', 'pc-room'],
    ['pcbang', 'pc-room'],
    ['ramen-shop', 'ramen'],
    ['noodle', 'ramen'],
    ['noodle-shop', 'ramen'],
    ['florist', 'flower-shop'],
    ['undersea', 'underwater'],
    ['deep-sea', 'underwater'],
    ['outer-space', 'space'],
    ['cosmos', 'space'],
    ['galaxy', 'nebula'],
    ['starfield', 'nebula'],
    ['sky-island', 'floating-island'],
    ['clouds', 'cloud-ocean'],
    ['dreamscape', 'dream'],
    ['dreamworld', 'dream'],
    ['nightmare', 'abyss']
])
const weatherAliases = new Map<string, Weather>([
    ['none', 'clear'],
    ['normal', 'clear'],
    ['calm', 'clear'],
    ['fine', 'clear'],
    ['sunny', 'sunbeams'],
    ['sun', 'sunbeams'],
    ['sunbeam', 'sunbeams'],
    ['bright', 'sunbeams'],
    ['overcast', 'cloudy'],
    ['cloud', 'cloudy'],
    ['clouds', 'cloudy'],
    ['rainy', 'rain'],
    ['raining', 'rain'],
    ['heavy-rain', 'downpour'],
    ['pouring', 'downpour'],
    ['light-rain', 'drizzle'],
    ['shower', 'drizzle'],
    ['thunder', 'storm'],
    ['thunderstorm', 'storm'],
    ['lightning', 'storm'],
    ['typhoon', 'storm'],
    ['snowy', 'snow'],
    ['snowfall', 'snow'],
    ['heavy-snow', 'blizzard'],
    ['snowstorm', 'blizzard'],
    ['foggy', 'fog'],
    ['haze', 'fog'],
    ['hazy', 'fog'],
    ['misty', 'mist'],
    ['sandstorm', 'sand'],
    ['dust-storm', 'sand'],
    ['sakura', 'petals'],
    ['blossom', 'petals'],
    ['cherry-blossom', 'petals'],
    ['flower-petals', 'petals'],
    ['autumn-leaves', 'leaves'],
    ['falling-leaves', 'leaves'],
    ['firefly', 'fireflies'],
    ['sparkle', 'sparks'],
    ['sparkles', 'sparks'],
    ['glitter', 'sparks'],
    ['magic', 'energy'],
    ['mana', 'energy'],
    ['arcane', 'energy'],
    ['meteor', 'starfall'],
    ['meteors', 'starfall'],
    ['shooting-star', 'starfall'],
    ['stars', 'starfall'],
    ['firework', 'fireworks'],
    ['ember', 'embers'],
    ['flame', 'embers'],
    ['ashes', 'ash'],
    ['soot', 'ash'],
    ['breeze', 'wind'],
    ['windy', 'wind'],
    ['gale', 'wind'],
    ['gust', 'wind'],
    ['bubble', 'bubbles'],
    ['light-dust', 'dust']
])
const timeAliases = new Map<string, Time>([
    ['daybreak', 'dawn'],
    ['early-morning', 'dawn'],
    ['before-dawn', 'predawn'],
    ['pre-dawn', 'predawn'],
    ['day', 'noon'],
    ['midday', 'noon'],
    ['lunch', 'noon'],
    ['daytime', 'afternoon'],
    ['late-afternoon', 'golden'],
    ['golden-hour', 'golden'],
    ['sundown', 'sunset'],
    ['evening', 'dusk'],
    ['twilight', 'dusk'],
    ['blue-hour', 'blue'],
    ['nighttime', 'night'],
    ['dark', 'night'],
    ['late-night', 'midnight'],
    ['deep-night', 'midnight']
])
const genericPlaceTokens = new Set([
    'room',
    'shop',
    'hall',
    'path',
    'area',
    'zone',
    'place',
    'side',
    'view',
    'inside',
    'outside',
    'interior',
    'exterior',
    'front',
    'back'
])

function normalizeToken(raw: string) {
    return raw
        .trim()
        .toLowerCase()
        .replace(/[_\s]+/g, '-')
        .replace(/^-+|-+$/g, '')
}
function resolvePlace(raw: string): Place | undefined {
    const token = normalizeToken(raw)
    if (!token) return
    if (places.has(token as Place)) return token as Place
    const direct = placeAliases.get(token)
    if (direct) return direct
    const flat = token.replaceAll('-', '')
    if (places.has(flat as Place)) return flat as Place
    const flatAlias = placeAliases.get(flat)
    if (flatAlias) return flatAlias
    if (token.includes('-')) {
        const parts = token.split('-').filter(Boolean)
        // Prefer semantic tokens over generic suffixes (e.g., "tea-room" -> teahouse, not room),
        // matching pixel-bg trigger.lua's compound resolution without accepting nonsense strings.
        for (let i = parts.length - 1; i >= 0; i--) {
            const p = parts[i]
            if (genericPlaceTokens.has(p)) continue
            if (places.has(p as Place)) return p as Place
            const hit = placeAliases.get(p)
            if (hit) return hit
        }
        for (let i = parts.length - 1; i >= 0; i--) {
            const p = parts[i]
            if (places.has(p as Place)) return p as Place
            const hit = placeAliases.get(p)
            if (hit) return hit
        }
    }
    return undefined
}
function resolveWeather(raw: string): Weather | undefined {
    const token = normalizeToken(raw)
    if (!token) return
    if (Object.hasOwn(weather, token)) return token as Weather
    return weatherAliases.get(token)
}
function resolveTime(raw: string): Time | undefined {
    const token = normalizeToken(raw)
    if (!token) return
    if (Object.hasOwn(times, token)) return token as Time
    return timeAliases.get(token)
}

export function sceneFrom(input: string): Scene | undefined {
    if (typeof input !== 'string') return
    const parts = input.trim().split('/')
    if (parts.length !== 3) return
    const place = resolvePlace(parts[0])
    const fx = resolveWeather(parts[1])
    const time = resolveTime(parts[2])
    if (!place || !fx || !time) return
    return { place, weather: fx, time }
}
export const localName = (key: string, label: string, ko: boolean) =>
    ko ? label : key.replaceAll('-', ' ').replace(/^./, (c) => c.toUpperCase())
export const titleOf = (s: Scene, ko: boolean) =>
    [
        localName(s.place, places.get(s.place)?.label ?? s.place, ko),
        localName(s.weather, weather[s.weather], ko),
        localName(s.time, times[s.time], ko)
    ].join(' · ')
