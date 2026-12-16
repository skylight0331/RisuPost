var e=`<p align="center">\r
  <strong>English</strong> | <a href="../ko/plugin-storage.md">한국어</a>\r
</p>\r
\r
# Plugin Storage and Sharing Data Between Plugins\r
\r
This guide explains where plugin data (\`pluginCustomStorage\`) lives since PocketRisu v1.11.0 and how a plugin reads another plugin's data. It is written for plugin authors and for users deciding whether to enable the "Provide all plugin data" option.\r
\r
- [1. What changed](#1-what-changed) : plugin data moved to the server store\r
- [2. For users](#2-for-users) : when a plugin cannot read other plugins' data\r
- [3. For plugin authors](#3-for-plugin-authors) : recommended API and compatibility\r
- [4. Cost and caveats](#4-cost-and-caveats) : why the full-access option is heavy\r
- [5. Backups and compatibility](#5-backups-and-compatibility)\r
\r
\r
## 1. What changed\r
\r
In upstream RisuAI every plugin's data sits in one \`pluginCustomStorage\` object inside \`database.bin\`. Once long-term-memory plugins accumulate hundreds of MB, that single object freezes the browser or makes saves fail.\r
\r
Since PocketRisu v1.11.0 plugin values are stored **per key in the server database**, and the browser reads only the keys it needs. Consequences:\r
\r
- Plugin data no longer sits in \`database.bin\` or in the app's main in-memory database, so the app keeps working with very large plugin data. (V2 preloads and the full-access option below do bring values into memory; see section 4.)\r
- V2 / V2.1 plugins use a synchronous API, so every key is preloaded right before the first enabled V2 plugin runs. Same behaviour as before, fetched once per plugin load.\r
- The \`pluginCustomStorage\` field of the snapshot a V3 plugin gets from \`getDatabase()\` is **empty by default**, because copying every value into the plugin is expensive.\r
\r
That last point is where PocketRisu differs from upstream. A V3 plugin that reads another plugin's data through \`getDatabase().pluginCustomStorage[...]\` receives an empty object on PocketRisu.\r
\r
\r
## 2. For users\r
\r
If a plugin needs another plugin's data to work (for example, a plugin that combines the contents of several memory plugins) and that part does not work on PocketRisu:\r
\r
1. Check whether the plugin offers a PocketRisu-compatible version. If the author adopted one of the methods in section 3, no setting is needed.\r
2. Otherwise open **Settings > Plugins**, click the plugin to open its details, and enable **"Provide all plugin data (RisuAI compatible)"**. That plugin then receives the same data shape as on upstream RisuAI.\r
\r
Enable this **only for plugins that really need it**. Every time such a plugin reads the database, the entire plugin storage is copied (see section 4). The option's description shows the current storage size.\r
\r
If you are unsure whether a plugin needs it, check the browser developer console (F12). A plugin that received empty data logs \`[RisuAI Plugin: name] getDatabase() returns an empty pluginCustomStorage on PocketRisu\`.\r
\r
\r
## 3. For plugin authors\r
\r
A V3 plugin has two ways to read a stored value of another plugin (or its own).\r
\r
### Option A. \`pluginStorage.getItem(key)\` (recommended)\r
\r
\`\`\`js\r
const value = await risuai.pluginStorage.getItem('other-plugin-key')\r
\`\`\`\r
\r
Reads just that one key from the server. Cheapest by far, and the cost stays flat no matter how large the store grows. The key space is shared across plugins, so pass the key name the other plugin used.\r
\r
### Option B. The user option\r
\r
If the code cannot be changed, the user can enable the option from section 2 and \`getDatabase()\` returns the full values. Since this requires instructing users, option A is preferred.\r
\r
\`getDatabase(['pluginCustomStorage'])\` does **not** fill the field on its own. Naming the key in \`includeOnly\` is common in plugins that never use the values (Plugin Manager, for one), so it cannot be treated as a request for the whole store; only the user option turns it on.\r
\r
### Writing\r
\r
\`setDatabase({ pluginCustomStorage: {...} })\` **merges** the keys you pass. Missing keys are not deleted, so reading a subset and writing it back never wipes other plugins' data. Use \`pluginStorage.removeItem(key)\` to delete.\r
\r
\r
## 4. Cost and caveats\r
\r
Plugin storage is not partitioned per plugin. "Provide all plugin data" therefore does not hand over one plugin's slice; it fetches **every installed plugin's stored values** from the server and copies them into the plugin's execution environment.\r
\r
- With long-term-memory plugins the store can reach hundreds of MB.\r
- V3 plugins run in an isolated environment, so the result of \`getDatabase()\` is copied on every call. Enabling the option for a plugin that calls \`getDatabase()\` per message copies hundreds of MB per message.\r
- The option shows a warning when the store exceeds 100 MB.\r
\r
If the app becomes slow or unresponsive, disable the option for that plugin and ask its author for an option A implementation.\r
\r
\r
## 5. Backups and compatibility\r
\r
- Full \`.bin\` backups reassemble plugin data on export, so they open in upstream RisuAI and older PocketRisu versions. Settings-only exports leave the field empty.\r
- The "Provide all plugin data" setting is stored on the plugin entry and ignored by upstream RisuAI.\r
- PocketRisu v1.10.x and older cannot read plugin data from the server store. Before downgrading, restore the pre-update snapshot from Settings > DB backup list.\r
\r
\r
← [Back to README](../../README.md)\r
`;export{e as default};