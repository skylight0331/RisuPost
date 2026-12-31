# 읽기·삽화·만화의 참고 자료와 호환 범위

[읽기와 이야기 도구](story-tools.md) · [삽화 사용법](post-tools.md)

## 사용자 제공 자료

| 자료 | 대조한 흐름 | 내장 기능의 경계 |
| --- | --- | --- |
| Asset Maid 0.9.94.1 RisuPost r2 | 인물·폼·의상, 리스에 등록한 분석 모델, 문단별 장면 선정, 참조 영역, 그림 교체와 저장 실패 처리 | 삽화 창과 보관함에서 루틴을 구성했다. 플러그인 설치나 플러그인 저장소 접근이 필요 없다. |
| S2D.VN 0.10.3 | 재생 시작과 연출, 화자와 듣는 인물, 단어별 반응, 터치와 다음 행동, 채팅·에셋·소리 전환 | 채팅 원문을 유지하고 내장 연출을 별도로 저장한다. 기기 음성과 RisuPost의 음성 연결을 사용한다. 플러그인의 전용 통신 채널이나 내부 설정을 실행하지 않는다. |
| RISU MANGA U 2.0.0-u2 | 사건을 각색한 뒤 컷 순서와 구도, 그림 지시문과 식자를 분리하는 흐름 | 대화 인용과 묘사를 구분하고, 웹툰은 세로 리듬을, 망가는 한 쪽 단위 시선 흐름을 편집한다. |
| 픽셀 아트 배경 1.1.0, 소개문과 배경 모듈 | 장소·날씨·시간 구분, 장면 전환과 기존 배경 태그 | 장소별 구조와 광원, 소품, 입자와 동작을 앱에서 그린다. 원본 모듈 이미지와 플러그인 코드는 배경 데이터에 포함하지 않는다. |

버전은 검토한 첨부본 기준이다. 내장 도구가 다른 플러그인의 저장소나 공급자 연결을 통째로 이관하지는 않는다. Asset Maid는 RisuPost 개조판의 PNG `AssetMaid` 텍스트 중 `asset-maid.generation` 버전 1을 읽는다. 인물별 위치와 시드·비율, 프롬프트 후보만 추리고, 사용자 확인 없이 참조·공급자·작업을 추가하지 않는다. 원본 PNG에 별도 기록이 없으면 [NovelAI 공개 메타데이터 형식](https://github.com/NovelAI/novelai-image-metadata)도 확인한다. 서명 검증이나 원본 인증 기능은 제공하지 않는다.

Asset Maid가 현재 캐릭터의 로어북에 보관하는 `asset-maid.portable` semantic v1도 지원한다. 사용자가 가져오기를 열면 이름·별칭, 폼별 태그와 기본 의상, 분리 저장된 인물 프롬프트와 의상 부위만 읽는다. 모듈이나 사진 경로를 따라가지 않는다. 저장 행과 격리 백업은 도우미의 로어 검색과 삽화·비주얼노벨·만화의 일반 로어 후보에서 제외한다. 테스트 자료는 제공된 개조판의 형식 검사 함수로 확인했다.

공유용 PNG는 그림만 저장하거나 사용자가 고른 태그와 구도를 일반 PNG `Comment` 항목에 담는다. 선택한 정보는 개조판의 일반 PNG 판독기로 읽을 수 있다. 원래 플러그인에서 저장한 워크플로, 참조 사진이나 계정 설정은 포함하지 않는다.

## 연출과 컷 분할

- [후루다테 하루이치 인터뷰](https://www.jump-mangasho.com/interview/furudate-sensei-vol5/)와 [오이마 요시토키 인터뷰](https://www.clipstudio.net/oekaki/archives/152311)를 참고해 움직임을 보여 주는 순서, 직전 컷과 달라지는 크기, 반응 컷, 시선이 다음 칸에 닿는 방향을 분리했다. 작품 예시는 [단다단](https://shonenjumpplus.com/episode/3269632237310729754)과 [룩백](https://shonenjumpplus.com/volume/4856001361007462167/trial)의 공식 공개 페이지를 찾았다. 동적 뷰어로만 제공되는 원고는 직접 확인한 근거에서 제외했다.
- [세로 만화 제작 안내](https://www.clipstudio.net/como-desenhar/archives/174661)와 [전지적 독자 시점 제작진 인터뷰](https://www.comicsbeat.com/interview-sleepy-c-team-on-webtoon-production-process-and-omniscient-readers-viewpoint/)를 참고해 스크롤 간격과 한 화면의 정보량, 장면 사이의 무대사 컷을 구분했다. 작품 링크는 [공식 연재처](https://www.webtoons.com/en/action/omniscient-reader/episode-1/viewer?title_no=2154&episode_no=2)다.
- 장면을 다시 구성할 때 소설 문장의 내용과 실제 인물의 대사를 구분한다. 생성 그림에 들어갈 시각 지시와 원문 기반의 말풍선을 따로 편집한다. 결과에 지문이 전부 남거나 대사가 중복되는지 원문 대조에서 확인할 수 있다.

## 배경의 구조와 움직임

아래에는 설계 판단을 다시 살펴볼 수 있는 자료를 주제별로 골랐다. 외부 이미지는 앱의 배경으로 불러오지 않는다.

| 살펴본 점 | 참고한 자료 |
| --- | --- |
| 정면 벽의 코너와 창틀, 동일한 높이에서 시작하는 깊이선, 실내 소실점 | [배경 작화](https://ichi-up.net/2019/40), [실내 투시](https://medibangpaint.com/use/2022/08/mangatutorialforbeginners12/), [뉘하운 부두](https://commons.wikimedia.org/wiki/File%3ANyhavn_houses_and_boats.jpg), [한옥의 구성](https://hanok.seoul.go.kr/front/kor/info/infoHanok.do?tab=2) |
| 같은 색의 큰 면을 나누는 재질, 문지방과 틈 사이의 그림자 | [Pixelblog의 질감](https://www.slynyrd.com/blog/2018/2/15/pixelblog-2-texture), [벽돌](https://pixelart.school/learn/pixel-art-bricks), [나무](https://pixelart.school/learn/pixel-art-wood) |
| 간판의 밝기, 실내 조명과 바깥 반사, 레이어별 거리감 | [Emiko의 Lawson](https://lospec.com/gallery/emiko/lawson), [Living Japanese Street](https://neo-rt.itch.io/living-japanese-street), [Neon Alley](https://www.behance.net/gallery/103416911/Neon-Alley), [Mountain Dusk](https://ansimuz.itch.io/mountain-dusk-parallax-background) |
| 열차 손잡이, 객석, 악기와 음향 장비, 점포별 소품 | [E233계 열차 실내](https://commons.wikimedia.org/wiki/File:JRE-Series-E233-7000_Inside.jpg), [베로나 필하모닉 극장](https://www.arena.it/en/philharmonic-theatre-verona/), [Village Vanguard](https://villagevanguard.com/), [녹음실](https://www.batterylanemusic.com/studio), [로스터리](https://www.copper.org/applications/architecture/awards/2020/starbucks-reserve-roasterie/), [무대 조명](https://lucidcreates.co.uk/work/ministryofsound-thebox) |
| 얕은 반사, 물결, 수증기, 멀리 있는 암벽과 골조 | [우유니 소금사막](https://commons.wikimedia.org/wiki/File%3AHexagons%2C_Salar_de_Uyuni%2C_Bolivia_%282086104060%29.jpg), [노천탕](https://nanadaru.jp/onsen/?lang=en), [수영장](https://www.joc.or.jp/english/ntc/tc_swimming.html), [페트라](https://raingod.com/photos/asia/jordan/petra/ad-deir/), [도쿄만 크레인](https://commons.wikimedia.org/wiki/File:Container_cranes_in_Tokyo_Bay.jpg) |
| 고리와 계기판, 관측 장비, 모듈이 겹치는 우주 시설 | [그리니치 천구의](https://www.rmg.co.uk/collections/objects/rmgc-object-10779), [NASA 달 기지](https://www.nasa.gov/gallery/moon-base-renderings/), [우주선 조종 패널](https://www.nasa.gov/image-article/crew-dragon-instrument-panel/), [ESA 도킹](https://www.esa.int/ESA_Multimedia/Images/2013/06/ATV-4_docking) |
