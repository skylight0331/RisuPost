/**
 * Settings Search Manifest
 *
 * Search entries for settings pages/sections that are NOT declaratively
 * defined (i.e. hardcoded Svelte pages that don't go through
 * SettingRenderer). Declarative pages are indexed automatically from their
 * SettingItem arrays in searchIndex.ts — do not duplicate them here except
 * as coarse page-level entries when useful.
 *
 * ⚠️ MAINTENANCE: when adding a new settings page, sub-tab, or a new
 * provider/section inside a hardcoded page (especially OtherBotSettings),
 * add a matching entry here so it stays findable in settings search.
 * See also: Settings.svelte sidebar menu, src/ts/routing.ts (SettingsRoute).
 *
 * Labels are lazy (() => string) because `language` is swapped at runtime
 * when the UI locale changes. Keywords should include both English and
 * Korean where a term is commonly searched.
 */

import { language } from 'src/lang';
import { DBState } from '../stores.svelte';
import { mobileShell } from '../native/mobileWork';
import { standaloneWeb } from '../web/standalone';
import { SettingsRoute, SystemTab, type SettingsRouteValue } from '../routing';

export interface ManualSearchEntry {
    /** Unique id, prefixed with 'manual.' */
    id: string;
    label: () => string;
    /** Optional secondary line shown under the label */
    help?: () => string;
    visible?: () => boolean;
    keywords: string[];
    route: SettingsRouteValue;
    subTab?: number;
}

export const searchManifestEntries: ManualSearchEntry[] = [
    {
        id: 'manual.page.stories',
        label: () => DBState.db.language === 'ko' ? '읽기와 이야기 도구' : 'Reading & story tools',
        keywords: ['읽기','책갈피','이북','리더','비주얼노벨','픽셀','픽셀 배경','일반 채팅 배경','날씨','pixel scenery','pixel background','세계관','위키','인물관계도','사건 연표','부분 수정','문단','연필','답변 교정','복귀','브리핑','웹툰','망가','ebook','reader','visual novel','world wiki','briefing','proofread','paragraph','story','comic','webtoon','manga'],
        route: SettingsRoute.Stories,
    },
    {
        id: 'manual.page.transfer',
        label: () => DBState.db.language === 'ko' ? '원클릭 이사' : 'Bring your chats',
        keywords: ['원클릭','이사','이전','옮기기','데이터 가져오기','포크','해적리스','리스바드','RisuAI','PocketRisu','RisuBard','RisuNest','transfer','migration','move','import chats'],
        route: SettingsRoute.Transfer,
    },
    {
        id: 'manual.setupBundle',
        label: () => language.setupBundle.title,
        keywords: ['setup bundle', 'profile', 'switch', '세팅 묶음', '묶음', '프로필', '전환'],
        route: SettingsRoute.SetupBundle,
    },
    // ── ChatBot page (hardcoded sub-tabs; the Parameters tab is indexed
    //    declaratively from allBasicParameterItems)
    {
        id: 'manual.chatbot.model',
        label: () => language.model,
        keywords: ['ai model', 'api key', 'provider', 'openai', 'claude', 'gemini', 'openrouter', 'ooba', '모델', 'api 키'],
        route: SettingsRoute.ChatBot,
        subTab: 0,
    },
    {
        // Separate Parameters section — custom-rendered below the declarative
        // parameter items on the Parameters tab, so it needs a manual entry.
        id: 'manual.chatbot.separateParameters',
        label: () => language.seperateParameters,
        keywords: ['separate parameters', 'memory temperature', 'emotion', 'translate', '파라미터 분리'],
        route: SettingsRoute.ChatBot,
        subTab: 1,
    },
    {
        id: 'manual.chatbot.customModels',
        label: () => language.customModels,
        keywords: ['custom model', 'local model', 'endpoint', '커스텀 모델', '로컬 모델'],
        route: SettingsRoute.ChatBot,
        subTab: 2,
    },

    // ── Other Bots page (fully hardcoded; ~250 provider fields — indexed at
    //    sub-tab granularity. When upstream adds a new provider, append its
    //    name to the keywords of the matching sub-tab.)
    {
        id: 'manual.otherbots.longTermMemory',
        label: () => language.longTermMemory,
        keywords: ['memory', 'supamemory', 'hypamemory', 'hypa', 'embedding', '기억', '장기기억', '메모리'],
        route: SettingsRoute.OtherBots,
        subTab: 0,
    },
    {
        id: 'manual.otherbots.tts',
        label: () => 'TTS',
        keywords: ['tts', 'voice', 'speech', 'elevenlabs', 'novelai tts', '음성', '보이스', '낭독'],
        route: SettingsRoute.OtherBots,
        subTab: 1,
    },
    {
        id: 'manual.otherbots.emotionImage',
        label: () => language.emotionImage,
        keywords: ['emotion', 'expression', '감정', '표정 이미지'],
        route: SettingsRoute.OtherBots,
        subTab: 2,
    },
    {
        id: 'manual.otherbots.imageGeneration',
        label: () => language.imageGeneration,
        keywords: [
            'image generation', 'stable diffusion', 'webui', 'novelai', 'dalle', 'dall-e',
            'stability', 'fal', 'comfyui', 'imagen', 'openai compatible', 'wavespeed',
            '이미지 생성', '그림',
        ],
        route: SettingsRoute.OtherBots,
        subTab: 3,
    },

    // ── Page-name entries: make every sidebar menu findable by its own
    //    name (declarative pages index their *items*, not the page itself)
    {
        id: 'manual.page.chatBot',
        label: () => language.chatBot,
        keywords: ['chatbot', 'ai', '챗봇'],
        route: SettingsRoute.ChatBot,
    },
    {
        id: 'manual.page.display',
        label: () => language.display,
        keywords: ['display', 'theme', 'appearance', 'New UI', 'layout', 'sidebar', '디스플레이', '화면', '테마', '화면 구성', '사이드바', '기본형', '전용형'],
        route: SettingsRoute.Display,
    },
    {
        id: 'manual.page.accessibility',
        label: () => language.accessibility,
        keywords: ['accessibility', '접근성', '편의'],
        route: SettingsRoute.Accessibility,
    },
    {
        id: 'manual.page.advanced',
        label: () => language.advancedSettings,
        keywords: ['advanced', 'developer', '고급'],
        route: SettingsRoute.Advanced,
    },
    {
        id: 'manual.page.language',
        label: () => language.language,
        keywords: ['language', 'translation', 'translator', '언어', '번역'],
        route: SettingsRoute.Language,
    },
    {
        id: 'manual.page.soundAndNotification',
        label: () => language.soundAndNotification,
        keywords: ['sound', 'notification', 'volume', 'alarm', '소리', '알림', '효과음', '볼륨'],
        route: SettingsRoute.SoundAndNotification,
    },
    {
        id: 'manual.page.prompt',
        label: () => language.promptTemplate,
        keywords: ['prompt', 'main prompt', 'jailbreak', 'global note', '프롬프트'],
        route: SettingsRoute.Prompt,
    },
    {
        id: 'manual.page.promptPreset',
        label: () => language.promptPresetMenu,
        keywords: ['prompt preset', '프롬프트 프리셋'],
        route: SettingsRoute.PromptPreset,
    },
    {
        id: 'manual.page.illustration',
        label: () => DBState.db.language === 'ko' ? '삽화' : DBState.db.language === 'ja' ? '挿絵' :
            DBState.db.language === 'cn' || DBState.db.language === 'zh-Hant' ? '插画' : 'Illustration',
        help: () => DBState.db.language === 'ko' ? '답변 후 자동 삽화, 만화, 그림체 프리셋, 등장인물과 이미지 제공자' :
            'Illustrate new replies, comics, style presets, cast and image provider',
        keywords: [
            '삽화', '그림체 태그', '그림체 프리셋', '서브 태그', '보조 태그', '네거티브 태그', '만화', '말풍선', '컷 수', '컷 연출',
            '로어북 인물', '캐릭터 프롬프트', '캐릭터 참조', '캐릭터 레퍼런스', '캐릭터 래퍼런스', '자동 삽화',
            'illustration', 'art style tags', 'style preset', 'comic panels', 'shot sequence', 'character prompt',
            'character reference', 'precise reference', 'novelai v5', 'manga',
        ],
        route: SettingsRoute.Illustration,
    },
    {
        id: 'manual.app.lock',
        visible: mobileShell,
        label: () => DBState.db.language === 'ko' ? '앱 화면 잠금' : 'App lock',
        keywords: ['화면 잠금', '앱 잠금', '지문', '생체 인증', '핀번호', '잠금 해제', 'app lock', 'screen lock', 'pin', 'biometrics', 'fingerprint', 'face id', 'touch id'],
        route: SettingsRoute.AppShell,
    },
    {
        id: 'manual.page.inlayImageGallery',
        label: () => language.playground.inlayImageGallery,
        keywords: ['inlay', 'image gallery', '인레이', '이미지 갤러리'],
        route: SettingsRoute.InlayImageGallery,
    },

    // ── Standalone hardcoded pages
    {
        id: 'manual.page.migration',
        label: () => language.migration,
        keywords: ['migration', 'import', 'export', 'backup', 'restore', '이전', '백업', '가져오기', '내보내기'],
        route: SettingsRoute.Migration,
    },
    {
        id: 'manual.page.plugin',
        label: () => language.plugin,
        keywords: ['plugin', '플러그인'],
        route: SettingsRoute.Plugin,
    },
    {
        id: 'manual.page.globalLoreBook',
        label: () => language.loreBook,
        keywords: ['lorebook', 'world info', '로어북', '월드인포'],
        route: SettingsRoute.GlobalLoreBook,
    },
    {
        id: 'manual.page.globalRegex',
        label: () => language.regexScript,
        keywords: ['regex', 'regexp', '정규식', '정규표현식'],
        route: SettingsRoute.GlobalRegex,
    },
    {
        id: 'manual.page.persona',
        label: () => language.persona,
        keywords: ['persona', 'user icon', 'user name', '페르소나', '유저 이름'],
        route: SettingsRoute.Persona,
    },
    {
        id: 'manual.page.module',
        label: () => language.modules,
        keywords: ['module', '모듈'],
        route: SettingsRoute.Module,
    },
    {
        id: 'manual.page.hotkey',
        label: () => language.hotkey,
        keywords: ['hotkey', 'shortcut', 'keyboard', '단축키', '핫키'],
        route: SettingsRoute.Hotkey,
    },
    {
        id: 'manual.page.modelPreset',
        label: () => language.modelPresetMenu,
        keywords: ['model preset', 'preset', '모델 프리셋', '프리셋'],
        route: SettingsRoute.ModelPreset,
    },
    {
        // Tab-name entry. The tab's settings are indexed declaratively
        // (moduleModelBindingItems), but a tab label is only breadcrumb text
        // there — without this, searching the name shown on the tab finds nothing.
        id: 'manual.modelPreset.moduleBinding',
        label: () => language.modelPresetTabModules,
        help: () => language.help.moduleModelBindingEnable,
        keywords: ['module binding', 'per-module', 'module', 'lua', 'trigger', 'script', '모듈 분리 바인딩', '모듈분리바인딩', '모듈 바인딩', '모듈별', '분리', '바인딩'],
        route: SettingsRoute.ModelPreset,
        subTab: 3,
    },
    {
        id: 'manual.page.remoteAccess',
        label: () => language.remoteAccess,
        keywords: ['remote', 'network', 'share', 'tailscale', 'lan', '원격', '원격 접속', '공유'],
        route: SettingsRoute.RemoteAccess,
    },

    // ── System page sub-tabs
    {
        id: 'manual.system.dashboard',
        label: () => language.systemDashboard,
        keywords: ['dashboard', 'storage', 'disk', 'database size', '대시보드', '용량'],
        route: SettingsRoute.System,
        subTab: SystemTab.Dashboard,
    },
    {
        id: 'manual.system.backups',
        label: () => language.systemBackups,
        keywords: ['backup', 'snapshot', 'restore', '백업', '복원'],
        route: SettingsRoute.System,
        subTab: SystemTab.Backups,
    },
    {
        id: 'manual.system.backups.settingsOnly',
        label: () => language.backupSettingsOnly,
        help: () => language.backupSettingsOnlyDesc,
        keywords: [
            'settings only', 'settings backup', 'seed', 'new instance', 'migrate settings',
            'export settings', 'without characters',
            '설정만', '설정 백업', '설정 내보내기', '시드', '새 인스턴스', '인스턴스',
        ],
        route: SettingsRoute.System,
        subTab: SystemTab.Backups,
    },
    {
        id: 'manual.system.backups.storageFormat',
        label: () => language.storageFormat.title,
        help: () => language.storageFormat.desc,
        keywords: [
            'storage format', 'new format', 'old format', 'revert', 'downgrade', '0.8',
            '저장 형식', '새 형식', '옛 형식', '되돌리기', '다운그레이드',
        ],
        route: SettingsRoute.System,
        subTab: SystemTab.Backups,
    },
    {
        id: 'manual.system.logs',
        label: () => language.systemLogs,
        keywords: ['log', 'error log', 'debug', '로그', '오류'],
        route: SettingsRoute.System,
        subTab: SystemTab.Logs,
    },
    {
        id: 'manual.system.requestLogs',
        label: () => language.requestLogsTab,
        keywords: ['request log', 'prompt', 'response', 'api call', '리퀘스트 로그', '요청 기록', '프롬프트'],
        route: SettingsRoute.System,
        subTab: SystemTab.RequestLogs,
    },
    {
        id: 'manual.system.usage',
        label: () => language.usageTab,
        keywords: ['usage', 'token', 'statistics', 'cost', '사용량', '토큰', '통계'],
        route: SettingsRoute.System,
        subTab: SystemTab.Usage,
    },
    {
        id: 'manual.deviceSync',
        label: () => standaloneWeb
            ? (DBState.db.language === 'ko' ? '저장 · 백업 · 동기화 (PC 연결 안내)' : 'Storage · Backup · Sync (PC Connection Guide)')
            : language.deviceSync.title,
        help: () => standaloneWeb
            ? (DBState.db.language === 'ko'
                ? '단독 웹판 저장 공간, 클라우드 동기화 및 iPhone Safari ↔ PC 서버 연결 안내'
                : 'Standalone web storage, cloud sync, and how to connect iPhone Safari to your PC server')
            : language.deviceSync.desc,
        keywords: [
            'device sync', 'two-device sync', 'phone server', 'sync', 'handoff', 'qr', 'tailscale',
            'cloud sync', 'webdav', 's3', 'r2', 'backup', 'ios', 'iphone', 'safari', 'pc',
            '기기 동기화', '두 기기 동기화', '동기화', '휴대폰 서버', '기기 연결', '원클릭',
            'PC 연결', '아이폰', '웹 동기화', '클라우드 동기화', '저장', '백업', '이 기기 저장 및 백업',
        ],
        route: SettingsRoute.DeviceSync,
    },
    {
        id: 'manual.system.pluginStorage',
        label: () => language.pluginStorageTab,
        keywords: ['plugin storage', '플러그인 저장소'],
        route: SettingsRoute.System,
        subTab: SystemTab.PluginStorage,
    },
];
