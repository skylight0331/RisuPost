# Writing characters and expressions

## Character description and greeting

Use the description for lasting details and the greeting to show a speaking style. For example, a greenhouse keeper who records every promise on paper could greet the visitor by folding an envelope and asking, “Have you come for the key?” Put conditional background in the lorebook and track recent promises in PostMemory.

## CBS syntax and variables

`{{char}}` expands to the character name and `{{user}}` to the user name. A sentence can contain both, as in “{{char}} handed the key to {{user}}.” Separate arguments with double colons. For example, `{{getvar::door}}` reads a chat variable named door. In the Assistant, search locally for a function name, alias or expression to see the built-in description and usage for this version. Examples are plain text. Actual values depend on where the expression runs and on the current chat.

## Regex display replacements

For a change that affects only the displayed text, use `editdisplay`. Try `key number ([0-9]+)` in IN and `key #$1` in OUT. “key number 27” appears as “key #27”. Omit the surrounding slashes. Use FLAG `g` for all matches and `i` to ignore case. Patterns that match empty strings or contain nested repetition can make long messages expensive to display.

## Input, output and request changes

`editinput` runs on user input, `editoutput` on model output and `editprocess` when processing text to send to the model. Check whether a display change would suffice. Test scripts that affect the original messages on a copy of a short conversation.

## Heavy modules and lorebooks

Check active modules and their asset, lore, regex and trigger counts in the Assistant's performance report. On a copy, toggle one module at a time and reopen the same message. Lore that is always active takes up context on every request. Give places and events activation keywords if they matter only in specific scenes.
