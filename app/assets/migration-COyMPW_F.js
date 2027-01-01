var e=`<p align="center">\r
  <strong>English</strong> | <a href="../ko/migration.md">한국어</a> | <a href="../de/migration.md">Deutsch</a> | <a href="../cn/migration.md">简体中文</a> | <a href="../es/migration.md">Español</a> | <a href="../vi/migration.md">Tiếng Việt</a> | <a href="../zh-Hant/migration.md">繁體中文</a>\r
</p>\r
\r
# RisuAI Migration Guide\r
\r
In **RisuPost 2.0.0**, start with [Bring your chats](story-tools.md#bring-your-chats) under **Settings → Data & devices**. Review a source and add selected characters, conversations or presets to your existing library. Use the receipt to verify the save or undo the import.\r
\r
## Legacy PocketRisu migration options\r
\r
The four procedures below describe transfers to older PocketRisu installations. Replacing a store can overwrite existing data and does not create a RisuPost selective copy receipt. Check the version and storage format first.\r
\r
- [1. Import from RisuAI Account](#1-import-from-risuai-account) — Web RisuAI with account sync. The server downloads the account data directly.\r
- [2. Local Backup File (.bin)](#2-local-backup-file-bin) — Works in all environments. The most common method.\r
- [3. Save Folder Zip Upload](#3-save-folder-zip-upload) — Local RisuAI, small datasets.\r
- [4. Save Folder Direct Copy](#4-save-folder-direct-copy) — Local RisuAI, large datasets.\r
\r
\r
## Before You Start\r
\r
> ⚠️ **Back up your existing data** before migrating. You can export a \`.bin\` file from RisuAI's Settings > Backup.\r
\r
\r
---\r
\r
## 1. Import from RisuAI Account\r
\r
The PocketRisu server downloads the data saved in your web RisuAI (risuai.xyz) account directly from RisuAI. It moves the characters, chats, settings and images in the account.\r
\r
1. **In web RisuAI** (if you have not been using account sync): log in under Settings > Account & Files and turn on "Save Data in Account". If a choice appears, pick "Save Current Data to Account", then type \`RISUAI\` in the confirmation box. Your current data is uploaded to the account.\r
2. **In PocketRisu**: Settings > Data Migration > "Import from RisuAI account", accept RisuAI's Terms of Service and log in.\r
3. Check the number of characters, chats and images and the estimated time, then press "Start import".\r
4. Until it ends, PocketRisu shows only the import screen. When it ends, your data is replaced and the page reloads by itself.\r
\r
> ⚠️ The import **replaces all current data in PocketRisu with the account data** (nothing is merged). Back up anything you want to keep first.\r
\r
- To avoid straining RisuAI's server, one item is downloaded per second. With many images this can take several hours.\r
- If the server restarts or the RisuAI login expires, logging in again downloads only what is left.\r
- Images inserted into chats (inlays) are stored only in the browser, so they are not imported.\r
- Storage in a RisuAI account has a size limit.\r
\r
\r
---\r
\r
## 2. Local Backup File (.bin)\r
\r
Export a \`.bin\` backup file from existing RisuAI, then import it into PocketRisu. Works regardless of the source environment (web / Tauri / Capacitor / local).\r
\r
1. **In existing RisuAI**: Settings > Backup > "Save Local Backup" to export a \`.bin\` file.\r
2. **In PocketRisu**: Settings > Data Migration > "Import Original Risu Local Backup" to import the \`.bin\` file.\r
\r
> ⚠️ **Temporary issue (as of October 2026)**: In the latest web RisuAI (risuai.xyz), the database in a "Save Local Backup" file is encrypted whether or not you are logged in to an account. PocketRisu rejects such a file with an "encrypted backup" message. (Backups made in the RisuAI desktop app or a self-hosted Node server are not affected.) A fix has been requested from RisuAI ([kwaroran/Risuai#1681](https://github.com/kwaroran/Risuai/issues/1681)). Until it is resolved, move your data through web RisuAI's account sync with [1. Import from RisuAI Account](#1-import-from-risuai-account).\r
>\r
> If you already used account sync ("Save Data in Account") on web RisuAI, your backups are encrypted regardless of this issue. Use method 1 in that case too.\r
\r
\r
\r
---\r
\r
## 3. Save Folder Zip Upload\r
\r
If you were using Local RisuAI (the Node server version), you can zip your \`save\` folder and upload it.\r
\r
1. Compress the \`save\` folder of your existing RisuAI project as a zip file.\r
2. In PocketRisu, go to Settings > Data Migration > "Import save folder from NodeOnly Risu" accordion.\r
3. Upload the zip via "Import from Save Folder (Zip Upload)".\r
\r
> If the zip file is too large, the upload may fail. In that case, use [4. Save Folder Direct Copy](#4-save-folder-direct-copy).\r
\r
\r
---\r
\r
## 4. Save Folder Direct Copy\r
\r
Suitable for large datasets (several GB or more). Requires direct filesystem access to the server.\r
\r
1. Stop the PocketRisu server.\r
2. Overwrite PocketRisu's \`save\` folder with the existing RisuAI's \`save\` folder.\r
3. Restart the PocketRisu server — automatic migration begins.\r
    - Monitor progress in the terminal or PM2 logs.\r
4. After migration completes, use Settings > Data Migration > "Import save folder from NodeOnly Risu" accordion > "Clean Up Migrated Save Files" to remove the original files and reclaim disk space.\r
\r
\r
---\r
\r
## Which Method Should I Choose?\r
\r
| Situation                                            | Recommended Method                |\r
| ---------------------------------------------------- | --------------------------------- |\r
| Migrating from Web RisuAI                            | 2. \`.bin\` backup                  |\r
| Migrating from Web RisuAI, backup rejected as encrypted | 1. Import from RisuAI Account |\r
| Migrating from Local RisuAI, small data              | 3. Zip upload                     |\r
| Migrating from Local RisuAI, large data (10GB+)      | 4. Save folder direct copy        |\r
| Not sure                                             | 2. \`.bin\` backup                  |\r
\r
\r
---\r
\r
← [Back to README](../../README.md)\r
`;export{e as default};