// 담묵 테마 묶음 만들기: dammuk.css + dammuk.html + 색상 팔레트 → .risutheme / colorScheme.json
// 쓰는 법: node themes/dammuk/build.mjs   (RisuPost 소스 폴더의 node_modules 를 씁니다)
// .risutheme 형식은 RisuPost/PocketRisu 의 importThemePreset 과 같습니다:
//   rpack( gzip( msgpack({ presetVersion: 1, type: 'theme', preset: AES-GCM(msgpack(preset), key=SHA-256("risutheme"), iv=0) }) ) )
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { webcrypto } from 'node:crypto';

const here = import.meta.dirname;
const appRoot = path.resolve(here, '..', '..');
const require = createRequire(path.join(appRoot, 'package.json'));
const { pack } = require('msgpackr');
const fflate = require('fflate');

const css = fs.readFileSync(path.join(here, 'dammuk.css'), 'utf8');
const html = fs.readFileSync(path.join(here, 'dammuk.html'), 'utf8');

// 대비(WCAG, 실제 화면에서 잰 값): 본문 밤 12.0 / 낮 14.8, 대사 밤 5.6 / 낮 9.6, 기울임 밤 7.1 / 낮 6.5
const schemes = {
  night: {
    bgcolor: '#1c1d1f', darkbg: '#151618', borderc: '#6d7178', selected: '#303236',
    draculared: '#f0897d', textcolor: '#ddd9d2', textcolor2: '#a39f98',
    darkBorderc: '#35383c', darkbutton: '#2a2c30', primary: '#2f6f73', type: 'dark',
  },
  day: {
    bgcolor: '#f7f5f1', darkbg: '#eeebe5', borderc: '#8a857c', selected: '#e3dfd6',
    draculared: '#b3261e', textcolor: '#22211f', textcolor2: '#66625b',
    darkBorderc: '#d8d3c9', darkbutton: '#e7e3db', primary: '#2f6f73', type: 'light',
  },
};
const names = { night: '담묵 · 밤', day: '담묵 · 낮' };

// RisuPost themePresetTemplate 의 기본값 + 이 테마가 정하는 값
function preset(kind) {
  return {
    name: names[kind],
    theme: 'customHTML',
    nodeOnlyStandardChatWidth: 'standard',
    guiHTML: html,
    customCSS: css,
    waifuWidth: 100,
    waifuWidth2: 100,
    colorSchemeName: 'custom',
    colorScheme: schemes[kind],
    textTheme: 'standard',
    customTextTheme: {
      FontColorStandard: schemes[kind].textcolor, FontColorBold: schemes[kind].textcolor,
      FontColorItalic: schemes[kind].textcolor2, FontColorItalicBold: schemes[kind].textcolor2,
      FontColorQuote1: schemes[kind].textcolor, FontColorQuote2: schemes[kind].textcolor,
    },
    font: 'default',
    customFont: '',
    zoomsize: 120,      // 본문 약 16.8px
    lineHeight: 1.53,   // 줄 간격 약 1.75배
    iconsize: 70,
    textAreaSize: 0,
    textAreaTextSize: 0,
    sideBarSize: 0,
    assetWidth: -1,
    animationSpeed: 0.4,
    memoryLimitThickness: 1,
    settingsCloseButtonSize: 24,
    showMemoryLimit: false,
    showFirstMessagePages: false,
    hideRealm: false,
    hideAllImages: false,
    hideMessagePageCount: false,
    showFolderName: false,
    customBackground: '',
    roundIcons: false,
    textScreenColor: null,
    textBorder: false,
    textScreenRounded: false,
    textScreenBorder: null,
    showSavingIcon: false,
    showPromptComparison: false,
    useChatCopy: false,
    useAdditionalAssetsPreview: false,
    useLegacyGUI: false,
    hideApiKey: true,
    unformatQuotes: false,
    blockquoteStyling: false,
    customQuotes: false,
    customQuotesData: ['"', '"', '‘', '’'],
    betaMobileGUI: false,
    menuSideBar: false,
    useChatSticker: false,
  };
}

const rpackMap = fs.readFileSync(path.join(appRoot, 'src', 'ts', 'rpack', 'rpack_map.bin'));
const encodeMap = rpackMap.subarray(0, 256);

async function risutheme(p) {
  const keyBytes = await webcrypto.subtle.digest('SHA-256', new TextEncoder().encode('risutheme'));
  const key = await webcrypto.subtle.importKey('raw', keyBytes, 'AES-GCM', false, ['encrypt']);
  const enc = new Uint8Array(await webcrypto.subtle.encrypt({ name: 'AES-GCM', iv: new Uint8Array(12) }, key, pack(p)));
  const gz = fflate.compressSync(pack({ presetVersion: 1, type: 'theme', preset: enc }));
  return Buffer.from(gz.map((b) => encodeMap[b]));
}

for (const kind of ['night', 'day']) {
  const p = preset(kind);
  fs.writeFileSync(path.join(here, `dammuk-${kind}.risutheme`), await risutheme(p));
  fs.writeFileSync(path.join(here, `dammuk-${kind}.colorScheme.json`), JSON.stringify(schemes[kind], null, 2) + '\n');
}
console.log('built', fs.readdirSync(here).filter((f) => /risutheme|colorScheme/.test(f)).join(', '));
