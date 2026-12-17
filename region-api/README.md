# RisuRegion Sidecar API (`region-api`)

RisuRealm 서버에 **단 한 건의 요청도 보내지 않는(Zero-RisuRealm-Call)** 초경량 커뮤니티 메타데이터 사이드카 서버입니다.  
Cloudflare Workers + D1 SQLite 무료 티어(하루 10만 요청 / 500만 읽기 / 5GB 저장)에서 0원으로 운영할 수 있습니다.

## 설계 원칙
- RisuRealm으로 프록시·스크래핑·백그라운드 요청을 절대 보내지 않습니다.
- 카드 본문·이미지·프롬프트를 저장하지 않고, 오직 **`cardId`(UUID) + 유저 생성 메타데이터**만 저장합니다.
- 댓글/리뷰 기능은 포함하지 않습니다.

## 제공 기능
| 엔드포인트 | 기능 |
| --- | --- |
| `POST /api/meta/batch` | 결과 목록에 커뮤니티 태그·신고·호환성 오버레이 일괄 조회 |
| `POST /api/tags/vote` | 커뮤니티 태그 제안 및 업/다운 보트 |
| `GET /api/tags/trending` | 커뮤니티 인기 태그 랭킹 |
| `POST /api/flags/vote` | 미표기 NSFW / 깨진 링크 커뮤니티 경고 |
| `POST /api/compat/vote` | 모델별 호환성 투표 (`claude`/`gemini`/`gpt`/`deepseek`/`local` × `great`/`ok`/`poor`) |
| `POST/GET /api/collections` | 큐레이션 플레이리스트/컬렉션 링크 공유 및 좋아요 |
| `POST /api/cooccur/sync`, `GET /api/recommend/:cardId` | 북마크 동시발생 기반 협업 필터링 추천 |
| `PUT/GET /api/sync/:syncKey` | 계정 없는 기기 간 북마크/숨김/검색식 클라우드 동기화 |

## 5분 배포 가이드 (Cloudflare 무료 티어)

```bash
cd region-api
npm install

# 1. Cloudflare 로그인
npx wrangler login

# 2. D1 데이터베이스 생성 (출력되는 database_id를 wrangler.toml에 붙여넣기)
npx wrangler d1 create risuregion-meta

# 3. 원격 DB 스키마 초기화
npm run db:init:remote

# 4. Workers 배포
npm run deploy
```

배포 후 출력되는 URL(예: `https://risuregion-api.<your-subdomain>.workers.dev`)을 RisuRegion의 **내 서재 → 사이드카 서버 주소**에 입력하면 즉시 활성화됩니다.
