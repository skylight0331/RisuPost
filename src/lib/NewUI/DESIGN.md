# New RisuPost UI — design contract

New RisuPost UI is a second shell beside Classic UI. It is chosen per device
(`localStorage` key `risupost-ui-mode`; default `new` since 0.8.2, only a stored `classic` keeps Classic) and shares every
store, the database, generation, import and sync with Classic. Only the frame
around the chat is new; the message renderer and composer logic are Classic's.

## Applied principles

From the user's UI philosophy (summarized, adapted to a chat app):

1. The work is the hero: the chat column is always the widest pane; chrome stays quiet.
2. One primary action per screen (Home: "Continue chat"; chat: send, which lives in the composer).
3. Frequency drives placement: continue > pick a character > switch/new chat > reroll/edit > prompt/model > manage > settings.
4. No dead ends: empty states are one sentence plus one action; screens New UI has not rebuilt embed the Classic screen in place (settings pages, chat management, and the character editor, which lives in a chat panel tab and can be expanded to cover the chat).
5. Borrow familiar conventions (list + detail, Ctrl+K palette, back closes the top layer); invent nothing.
6. Dense but calm: 32px rows (44px on touch), hierarchy from weight, spacing and color before size.
7. One system: colors, type, spacing, radius, motion are tokens in `newui.css`; components never use raw values.
8. Accessible: visible focus ring, icon buttons have names and tooltips, state is never color alone (selected rows also get an indicator bar or weight), `prefers-reduced-motion` honored.
9. Pane rules: at most three panes (navigator / chat / chat panel); each scrolls on its own; when space runs out the chat panel folds first, then the navigator, never the chat.
10. Layout state is device-local and never part of bot data.
11. Plain, short words: nouns for status, verbs for buttons, no marketing copy.

From the reference material (impeccable.style slop catalog, Anthropic frontend-design skill, Refactoring UI):

- No decorative gradients, glass, glows, neon shadows, gradient text, pulsing dots.
- No cards around everything, no nested cards, no identical icon-card grids, no hero block, no eyebrow labels above headings.
- Lists look like lists: rows with an avatar, a title and right-aligned metadata in tabular numbers.
- Related items close, groups farther apart (4px grid, uneven gaps on purpose).
- Borders or shadow, not both: panes separate by background step + 1px line; shadow only on floating layers (drawer, palette).
- Motion only on state changes (drawer, sheet, palette), 80–160ms, transform/opacity only.

## Tokens (see `newui.css`)

| Role | Token | Source |
| --- | --- | --- |
| Background 0/1/2/3 | `--nu-bg-0..3` | darkbg, bgcolor, bgcolor mixed toward text |
| Text 1/2/3 | `--nu-text-1..3` | textcolor; textcolor2 mixed 35% / 15% toward textcolor (all >= 4.5:1 in default and light) |
| Lines | `--nu-line`, `--nu-line-strong` | text at 9% / 18% |
| Accent | `--nu-accent`, `--nu-accent-text`, `--nu-accent-soft`, `--nu-on-accent` | primary |
| Status | `--nu-danger`, `--nu-success`, `--nu-warning`, `--nu-info` | theme status colors |
| Type | 12/16, 13/18, 14/20, 16/22, 20/26; weights 400/500/600 | system UI font |
| Spacing | 4, 8, 12, 16, 24, 32, 48 | |
| Radius | 6 controls, 8 panes, 12 composer and dialogs, pill for status only | |
| Sizes | control 32 (44 touch), row 32/44, top bar 48, navigator 272, chat panel 328 | |
| Motion | hover 80ms, overlay 140ms, pane 160ms, ease-out-expo | 0 with reduced motion |

## Layout

- Wide (>= 1024px): navigator (characters, folders, search) | chat | chat panel (docked from 1280px, toggled; overlay below).
- Narrow (720–1023px): chat only; navigator opens as a drawer from the top bar; chat panel as an overlay.
- Phone (< 720px): one pane. Home and Characters tabs with a bottom tab bar; a chat takes the full screen with the composer at the bottom and a back button; the chat panel is a full-screen sheet. Every layer owns a history entry, so the Android back button closes the top layer.
- Chat panel tabs (icons only, 0.8.2), left to right: This chat (sliders), Chats (speech bubbles), Edit character (pencil), Modules (package), Plugins (code). Each tab has a tooltip and an accessible name; the open one has the accent tint and underline. A fresh install opens on Chats; the choice is remembered per device (`risupost-newui-inspectorTab`).
- Chat top bar, right side (0.8.3): notifications (narrow/phone), Switch proxy (only while Yumi Provider runs: opens the screen the plugin registered, it offers no direct switch), Change model (popup with Settings > Chat Bot's main / sub model fields, a bottom sheet on phones; Esc, a press outside and back close it), chat panel. New chat and Edit character live in the panel and the command palette only. Yumi's status window can be dragged (mouse or touch, kept inside the window, remembered per device as `risupost-newui-yumiFloatPos`).

## Compatibility rules

- The chat host renders Classic `ChatScreen` unchanged. Class names and DOM inside the message area stay as they are, because character CSS and plugins target them.
- The composer is restyled from outside (`.nu-chat-host .plugin-compat-items-stretch`) without changing its DOM.
- Everything here is scoped under `.nu-root`; Classic UI never loads a visible rule from this folder.

## Folding the navigator (0.7.5)

- Wide windows only (>= 1024px, the same breakpoint as the layout): the navigator folds to a 56px icon rail (`SidebarRail.svelte`). The narrow drawer and the phone layout have no fold button and ignore the shortcut.
- Toggle: the panel button at the right of the navigator header (`[data-nu-nav-toggle]`, `aria-expanded`), the same button at the top of the rail, Ctrl+B / ⌘B (never while focus is in a text field or during IME composition), and "Collapse / Expand sidebar" in the command palette. Remembered per device (`risupost-newui-navCollapsed`).
- Rail, top to bottom: expand, Home, Persona / Modules / Plugins, plugin buttons (menu), "+" (the same picker), the characters in the user's order (folders fold in place and share their folded state with the list), notifications, settings. Every item has a tooltip and an accessible name; the open character and the open page carry the accent bar. Right-click menus are the character list's. No drag to reorder on the rail.
- Only the navigator's width changes (no width animation, one layout pass); the chat column beside it is never re-created. The rail content fades in (overlay timing, 0 with reduced motion).

## Popup menu (0.7.5)

- One menu for right-click menus and small pickers (the character list "+"), in `src/lib/UI/ContextMenu`; drawn outside both UIs from the color scheme, so Classic uses it too. Rows 32px (40 on touch), radius 8 panel / 6 items, shadow only on the panel, red only for deleting.
- Items only reach things a button or menu already does (`src/ts/contextMenus`); deleting keeps its own confirmation.
- Text fields, selected text and links keep the browser menu (pictures too inside messages). In the Windows app the WebView menu never shows on empty space; a plain browser and Android are left alone.
- Touch (0.9.2): a long press (one finger, still within 10px for 500ms) opens the same menu while the finger is down, found from touch events (`touchHold.ts`; iOS sends no `contextmenu`). It opens above the finger (below when there is no room), rows 40px; lifting does not click; moving 10px away closes it so a list's press-and-drag takes over. The same things keep the browser's long press as keep its right-click menu, and in a message body text keeps text selection (the name, avatar, buttons and blank space open the menu). Lists with a selection mode put "Select" first in a long-press menu; while selecting, a long press still toggles.
- Character list "My order": drag with mouse or pen to reorder (line between rows, a folder lights up to take it, edge auto-scroll, Esc cancels, under 6px is a click). Never in "Recent" or while searching.

## Main model rotation (0.9.4)

- In the shared bot settings (`BotSettings.svelte`), shown only when the New UI is on: the model popup and the settings page get the same section (`ModelRotationSection.svelte`, `[data-model-rotation]`) right under the main model picker. Classic has no list editor: while rotation is on it shows one line under the main model picker (`[data-model-rotation-classic]`, the notice and an off switch), and the saved list still works there.
- Section: on/off switch, a numbered list of model pickers (the existing `ModelList`, compact) with up / down / remove icon buttons, a blank `ModelList` row to add, a small "Next" pill on the model whose turn is next plus a "Next: X" line, then the "retry on 429" switch with a one-line hint. Fewer than two models: a hint that two are needed. Chats bound to a model preset show a warning that rotation does not apply there.
- While it is on, a small outlined badge (refresh icon + "Rotating") sits beside the main model label (`[data-model-rotation-badge]`). No new colors: the badge and pill use the border/muted tokens; the warning uses the existing warning style.
- Rows keep to the sheet width on phones (no horizontal scroll at 375px).
- The 429 hint says the prompt built for the first model is sent as is after a switch, so the list should hold models of the same format.

## Theme and plugin contract

Stable hooks for themes, custom CSS and plugins (0.5.0). Find elements by these, not by position or Tailwind classes. Existing classes and attributes are never removed.

| Where | Hook |
| --- | --- |
| Chat message (both UIs) | `.risu-chat[data-chat-index]` with `data-chat-id` (message id), `data-role="user"` or `"char"` (the first message has index -1). Plain `.risu-chat` also matches the Classic chat list, so select on the attribute |
| Classic sidebar rail | character cell `data-rail-cha-id` (and `data-drag-folder` inside folders); folder cell `data-rail-folder-id` |
| New UI character list | character row `data-cha-id`; folder row `data-folder-id` (a character may appear in two folders) |
| New UI chat list (chat panel) | row `data-chat-id` (chat id; may repeat after a copy), `data-chat-index` |
| New UI plugin buttons | container `[data-nu-plugin-buttons]`, each button `data-plugin-button-id` |
| Popup menu (both UIs, 0.7.5) | panel `[data-rp-menu]` (submenu `[data-rp-menu="sub"]`), items `[data-menu-item="<id>"]`; the element whose menu is open gets `data-context-open="true"` |
| New UI navigator | fold button `[data-nu-nav-toggle]`; the rail `[data-nu-rail]` (`.nu-nav-rail` on the nav) |
| New UI character list | "+" button `[data-nu-add-menu]`; while reordering is possible rows carry `data-dnd` (`char` / `folder`) and `data-dnd-index` |

Colors:

- The color scheme, text theme (`--FontColor*`) and `--risu-font-family` are one `:root{…}` rule in `<style id="risu-colorscheme">` near the top of `<head>`; `styles.css` keeps zero-specificity fallbacks (`:where(:root)`). Any later plain `:root { --risu-theme-bgcolor: … }` (custom CSS, plugin style, theme preset) wins without `!important`. Code reads the values with `getComputedStyle`, never `<html style>`.
- Every `--nu-*` color is computed from `--risu-theme-*` (table above), so overriding `--risu-theme-*` recolors the navigator, panels, palette and notification panel too. Only `--nu-on-accent` (white) and the scrim/shadow (black mixes) are fixed.

Plugin buttons:

- `registerButton({ location: 'hamburger' })`: Classic sidebar rail; New UI navigator section "Plugin" (folds, scrolls after ~5 rows), the puzzle menu in the phone top bar, the chat panel's Plugins tab, and the command palette.
- `location: 'chat'`: the composer menu inside the chat (same in both UIs, Classic component), the chat panel's Plugins tab, and the command palette while a chat is open.
- `registerSetting`: Settings menu (both UIs) and the chat panel's Plugins tab.
- `location: 'action'`: floating buttons in the chat screen (Classic component in both UIs). Classic pins them to the window's top-right; New UI moves them to the chat column's top-right so they don't cover the top bar or the chat panel.
