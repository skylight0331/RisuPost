; RisuPost installer hooks (tauri.bundle.conf.json: bundle.windows.nsis.installerHooks).
;
; 0.3.x shipped a Node sidecar: bin\node.exe and, under app\, dist\ (a folder),
; server\, node_modules\, package.json and server-main.cjs. From 0.4.0 the app
; runs the Rust server and ships app\dist.zip only. Tauri's installer only adds
; files; the old ones go away only when the user lets it run the 0.3.x
; uninstaller first (the default on the "already installed" page), not for a
; passive (/P), silent (/S) or /UPDATE install, nor when the user picks "do not
; uninstall". These hooks remove that known 0.3.x layout after installing (and
; after uninstalling, for an install that was left with it).
;
; Safety rules:
;   - only the items listed below, never $INSTDIR, app\ or bin\ as a whole;
;     those are removed only when empty (RMDir, not recursive);
;   - a folder is left alone when it is a link (reparse point), or when anything
;     inside it looks like RisuPost data (a "save" folder, risuai.db,
;     data-location.json or desktop-port): the user may have put the data
;     folder there.
;
; Only a build that bundles dist.zip (the Rust server, the default) carries
; this: the Node sidecar build (RISUPOST_BUNDLE_NODE=1) installs these very
; items itself. scripts/prepare-bundle.mjs lays out bundle-root/ for exactly one
; of the two.

!if /FileExists "${__FILEDIR__}\bundle-root\app\dist.zip"

!include "LogicLib.nsh"
!include "FileFunc.nsh"

Var RisuPostDataSeen

!macro RISUPOST_CLEANUP_FUNCTIONS UN
  Function ${UN}RisuPostLocateData
    ; $R9 path, $R7 name, $R6 size ("" for a folder)
    ${If} $R6 == ""
    ${AndIf} $R7 == "save"
      StrCpy $RisuPostDataSeen $R9
    ${ElseIf} $R7 == "risuai.db"
    ${OrIf} $R7 == "data-location.json"
    ${OrIf} $R7 == "desktop-port"
      StrCpy $RisuPostDataSeen $R9
    ${EndIf}
    ${If} $RisuPostDataSeen != ""
      Push "StopLocate"
    ${Else}
      Push "$0"
    ${EndIf}
  FunctionEnd

  ; Removes the folder on the stack (recursively) unless it is a link or holds data.
  Function ${UN}RisuPostRemoveTree
    Exch $1
    Push $0
    ${If} ${FileExists} "$1\*.*"
      System::Call 'kernel32::GetFileAttributesW(w r1) i .r0'
      IntOp $0 $0 & 0x400 ; FILE_ATTRIBUTE_REPARSE_POINT
      ${If} $0 <> 0
        DetailPrint "RisuPost: kept $1 (a link)"
      ${Else}
        StrCpy $RisuPostDataSeen ""
        ${Locate} "$1" "/L=FD /M=*" ${UN}RisuPostLocateData
        ${If} $RisuPostDataSeen != ""
          DetailPrint "RisuPost: kept $1 (holds $RisuPostDataSeen)"
        ${Else}
          DetailPrint "RisuPost: removing the 0.3 file $1"
          RMDir /r "$1"
        ${EndIf}
      ${EndIf}
    ${EndIf}
    Pop $0
    Pop $1
  FunctionEnd

  Function ${UN}RisuPostRemoveNodeLayout
    Delete "$INSTDIR\bin\node.exe"
    RMDir "$INSTDIR\bin"
    Delete "$INSTDIR\app\package.json"
    Delete "$INSTDIR\app\server-main.cjs"
    Push "$INSTDIR\app\server"
    Call ${UN}RisuPostRemoveTree
    Push "$INSTDIR\app\node_modules"
    Call ${UN}RisuPostRemoveTree
    Push "$INSTDIR\app\dist"
    Call ${UN}RisuPostRemoveTree
  FunctionEnd
!macroend

!insertmacro RISUPOST_CLEANUP_FUNCTIONS ""
!insertmacro RISUPOST_CLEANUP_FUNCTIONS "un."

!macro NSIS_HOOK_POSTINSTALL
  Call RisuPostRemoveNodeLayout
!macroend

; In-app update (src/updater.rs) runs this installer with /P /UPDATE /R: it
; installs over the program files and never runs the old uninstaller
; (PageLeaveReinstall jumps to reinst_done in update mode), and the
; uninstaller's "delete app data" step also skips update mode. This only makes
; sure an uninstaller started without its confirmation page (passive or
; update mode, where the checkbox was never shown) can never delete the app
; data, whatever the variable holds.
!macro NSIS_HOOK_PREUNINSTALL
  ${If} $UpdateMode = 1
  ${OrIf} $PassiveMode = 1
    StrCpy $DeleteAppDataCheckboxState 0
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  Call un.RisuPostRemoveNodeLayout
  ; Tauri's own RMDir ran before the leftovers were gone; both only when empty.
  RMDir "$INSTDIR\app"
  RMDir "$INSTDIR"
!macroend

!endif
