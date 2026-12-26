// The database module's public face. The code lives in:
//   databaseTypes.ts            Database, character, Chat, botPreset ... (types only)
//   databaseDefaults.ts         default values, preset template, normalizeChat ...
//   databaseMigrate.ts          setDatabase (defaults + migrations), purgeUnsupportedGroupChats
//   databaseAccess.svelte.ts    getDatabase, current / shown character and chat
//   toggleState.ts              prompt option (toggle) state
//   presets.ts                  bot and theme presets
// Callers keep importing from here.
//
// Module evaluation order: these modules sit in the app's import cycle, and a
// changed order shows up only at run time (TDZ, 0.8.5). The side-effect imports
// below are the value imports of the file before the split, in its order, so the
// modules it pulled in are still evaluated in the same order before this one.
import '../util';
import '../../lang';
import '../chatLoadPages';
import '../globalApi.svelte';
import './defaultPrompts';
import '../alert';
import '../process/templates/templates';
import '../gui/colorscheme';
import '../process/memory/hypav3Preset'
import '../process/memory/memoryPresets'
import '../translator/presets'
import '../polyfill';
import '../preset/dbDefaults';
import '../preset/types';
import './chatStub';
import '../process/generationPin';
import '../rpack/rpack_js';
import '../stores.svelte';
import '../model/modellist';
import '../defaulthotkeys';
import { saveAsset as saveImageGlobal } from '../globalApi.svelte';

export * from './databaseTypes';
export * from './databaseDefaults';
export * from './databaseAccess.svelte';
export * from './toggleState';
export * from './presets';
export { prepareDatabase, setDatabase, purgeUnsupportedGroupChats } from './databaseMigrate';
export { isChatStub } from './chatStub';

//APP_VERSION_POINT is to locate the app version in the database file for version bumping
export let appVer = "2026.12.242" //<APP_VERSION_POINT>
export let webAppSubVer = ''
export { nodeOnlyVer, risupostVer } from '../appVersion'

export const saveImage = saveImageGlobal
