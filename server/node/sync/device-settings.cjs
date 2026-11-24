'use strict';
// Top-level database keys that belong to one device and are never synced:
// each device keeps its own value, also when it adopts another device's data
// on first sync. Everything else (prompts, presets, models, personas, modules,
// plugins, lorebooks, API keys, theme presets themselves) is shared content.
// Both devices must use the same list (see PROTOCOL in server-sync.cjs).
const DEVICE_SETTINGS = [
    'language',                  // interface language
    'theme',                     // UI layout theme (classic/waifu/...)
    'themePresetsId',            // which theme preset this device applied
    'colorScheme',               // colors of the interface
    'colorSchemeName',           // name of the color scheme in use
    'textTheme',                 // chat text colors
    'customTextTheme',           // chat text colors (custom)
    'font',                      // interface font
    'customFont',                // interface font (custom name)
    'lineHeight',                // chat line height
    'zoomsize',                  // text size
    'iconsize',                  // icon size
    'textAreaSize',              // input box height
    'textAreaTextSize',          // input box text size
    'sideBarSize',               // sidebar width
    'assetWidth',                // inline asset size
    'animationSpeed',            // UI animation speed
    'memoryLimitThickness',      // memory limit line thickness
    'settingsCloseButtonSize',   // settings close button size
    'waifuWidth',                // waifu layout width
    'waifuWidth2',               // waifu layout width (second pane)
    'nodeOnlyStandardChatWidth', // chat column width
    'heightMode',                // viewport height handling (differs per browser)
    'fullScreen',                // full screen mode
    'classicMaxWidth',           // classic layout width cap
    'betaMobileGUI',             // mobile layout
    'menuSideBar',               // menu as sidebar
    'useLegacyGUI',              // legacy layout
    'hamburgerButtonBottom',     // menu button position
    'hideLeftBarCollapseButton', // sidebar collapse button
    'hotkeys',                   // keyboard shortcuts
    'sendKeyPC',                 // send key on a keyboard
    'sendKeyMobile',             // send key on a phone
    'sendWithEnter',             // send key (legacy form of the two above)
    'playMessage',               // sound when a reply finishes
    'playMessageOnTranslateEnd', // sound when a translation finishes
    'messageSound',              // which reply sound
    'messageSoundVolume',        // reply sound volume
    'translateSound',            // which translation sound
    'translateSoundVolume',      // translation sound volume
    'notification',              // system notifications
    'keepSessionAlive',          // background keep-alive (picture-in-picture/sound) of this browser
];

module.exports = { DEVICE_SETTINGS };
