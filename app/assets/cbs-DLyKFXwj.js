import{n as e}from"./standalone-B_DMqy_o.js";import{st as t}from"./effects-KACuRwFt.js";import"./index-client-CBVpqso_.js";import{s as n}from"./stores.svelte-B54GEjcN.js";import{T as r}from"./generationPin-CD6hJoyD.js";import{c as i,s as a}from"./types-UOP-ANk7.js";import{n as o}from"./assetManifestCache-lh3C9hLp.js";function s(e){let{registerFunction:r,getDatabase:i,getUserName:a,risuChatParser:o,getSelectedCharID:s,getSelectedChatIndex:c=e=>e?.chatPage??0}=e;r({name:`char`,callback:(e,t,n,r)=>{if(t.consistantChar)return`botname`;let a=i(),o=s(),c=a.characters[o];return c?c.nickname||c.name:t.chara?typeof t.chara==`string`?t.chara:t.chara.name:c.nickname||c.name},alias:[`bot`],description:`Returns the name or nickname of the current character/bot. In consistent character mode, returns "botname". For group chats, returns the group name.

Usage:: {{char}}`}),r({name:`user`,callback:(e,t,n,r)=>t.consistantChar?`username`:a(),alias:[],description:`Returns the current user's name as set in user settings. In consistent character mode, returns "username".

Usage:: {{user}}`}),r({name:`trigger_id`,callback:(e,r,i,a)=>t(n)??`null`,alias:[`triggerid`],description:`Returns the ID value from the risu-id attribute of the clicked element that triggered the manual trigger. Returns "null" if no ID was provided.

Usage:: {{trigger_id}}`}),r({name:`previouscharchat`,callback:(e,t,n,r)=>{let a=i().characters[s()],o=a.chats[c(a)],l=t.chatID===-1?o.message.length-1:t.chatID-1;for(;l>=0;){if(o.message[l].role===`char`)return o.message[l].data;l--}return o.fmIndex===-1?a.firstMessage:a.alternateGreetings[o.fmIndex]},alias:[`previouscharchat`,`lastcharmessage`],description:`Returns the last message sent by the character in the current chat. Searches backwards from the current message position to find the most recent character message. If no character messages exist, returns the first message or selected alternate greeting.

Usage:: {{previouscharchat}}`}),r({name:`previoususerchat`,callback:(e,t,n,r)=>{let a=t.chatID;if(a!==-1){let e=i().characters[s()],t=e.chats[c(e)],n=a-1;for(;n>=0;){if(t.message[n].role===`user`)return t.message[n].data;n--}return t.fmIndex===-1?e.firstMessage:e.alternateGreetings[t.fmIndex]}return``},alias:[`previoususerchat`,`lastusermessage`],description:`Returns the last message sent by the user in the current chat. Searches backwards from the current message position to find the most recent user message. Only works when chatID is available (not -1). Returns empty string if no user messages found.

Usage:: {{previoususerchat}}`}),r({name:`personality`,callback:(e,t,n,r)=>{let a=i(),c=t.chara,l=c&&typeof c!=`string`?c:a.characters[s()];return o(l.personality,t)},alias:[`charpersona`],description:`Returns the personality field of the current character. The text is processed through the chat parser for variable substitution. Returns empty string for group chats.

Usage:: {{personality}}`}),r({name:`description`,callback:(e,t,n,r)=>{let a=i(),c=t.chara,l=c&&typeof c!=`string`?c:a.characters[s()];return o(l.desc,t)},alias:[`chardesc`],description:`Returns the description field of the current character. The text is processed through the chat parser for variable substitution. Returns empty string for group chats.

Usage:: {{description}}`}),r({name:`scenario`,callback:(e,t,n,r)=>{let a=i(),c=t.chara,l=c&&typeof c!=`string`?c:a.characters[s()];return o(l.scenario,t)},alias:[],description:`Returns the scenario field of the current character. The text is processed through the chat parser for variable substitution. Returns empty string for group chats.

Usage:: {{scenario}}`}),r({name:`exampledialogue`,callback:(e,t,n,r)=>{let a=i(),c=t.chara,l=c&&typeof c!=`string`?c:a.characters[s()];return o(l.exampleMessage,t)},alias:[`examplemessage`,`example_dialogue`],description:`Returns the example dialogue/message field of the current character. The text is processed through the chat parser for variable substitution. Returns empty string for group chats.

Usage:: {{exampledialogue}}`})}function c(e){let{registerFunction:t,getDatabase:n,getPersonaPrompt:r,risuChatParser:i,makeArray:a,safeStructuredClone:o,getModuleLorebooks:s,getSelectedCharID:c,getSelectedChatIndex:l=e=>e?.chatPage??0}=e;t({name:`persona`,callback:(e,t,n,a)=>i(r(),t),alias:[`userpersona`],description:`Returns the user persona prompt text. The text is processed through the chat parser for variable substitution. This contains the user's character description/personality.

Usage:: {{persona}}`}),t({name:`mainprompt`,callback:(e,t,r,a)=>{let o=n();return i(o.mainPrompt,t)},alias:[`systemprompt`,`main_prompt`],description:`Returns the main system prompt that provides instructions to the AI model. The text is processed through the chat parser for variable substitution.

Usage:: {{mainprompt}}`}),t({name:`lorebook`,callback:(e,t,r,i)=>{let o=n(),u=t.chara,d=u&&typeof u!=`string`?u:o.characters[c()],f=o.characters[c()],p=f.chats[l(f)],m=d.globalLore??[],h=p.localLore??[],g=m.concat(h.concat(s()));return a(g.map(e=>JSON.stringify(e)))},alias:[`worldinfo`],description:`Returns all active lorebook entries as a JSON array. Combines character lorebook, chat-specific lorebook, and module lorebooks. Each entry is JSON.stringify'd.

Usage:: {{lorebook}}`}),t({name:`userhistory`,callback:(e,t,r,s)=>{let u=n().characters[c()],d=u.chats[l(u)];return a(d.message.filter(e=>e.role===`user`).map(e=>(e=o(e),e.data=i(e.data,t),JSON.stringify(e))))},alias:[`usermessages`,`user_history`],description:`Returns all user messages in the current chat as a JSON array. Each message object contains role, data, and other metadata. Data is processed through chat parser.

Usage:: {{userhistory}}`}),t({name:`charhistory`,callback:(e,t,r,s)=>{let u=n().characters[c()],d=u.chats[l(u)];return a(d.message.filter(e=>e.role===`char`).map(e=>(e=o(e),e.data=i(e.data,t),JSON.stringify(e))))},alias:[`charmessages`,`char_history`],description:`Returns all character messages in the current chat as a JSON array. Each message object contains role, data, and other metadata. Data is processed through chat parser.

Usage:: {{charhistory}}`}),t({name:`jb`,callback:(e,t,r,a)=>{let o=n();return i(o.jailbreak,t)},alias:[`jailbreak`],description:`Returns the jailbreak prompt text used to modify AI behavior. The text is processed through the chat parser for variable substitution.

Usage:: {{jb}}`}),t({name:`globalnote`,callback:(e,t,r,a)=>{let o=n();return i(o.globalNote,t)},alias:[`globalnote`,`systemnote`,`ujb`],description:`Returns the global note (also called system note) that is appended to prompts. The text is processed through the chat parser for variable substitution.

Usage:: {{globalnote}}`}),t({name:`authornote`,callback:(e,t,r,a)=>{let o=n(),s=o.characters?.[c()],u=s?.chats?.[l(s)];if(u?.note)return i(u.note,t);let d=o.promptTemplate;if(d){for(let e of d)if(e.type===`authornote`&&e.defaultText)return i(e.defaultText,t)}return``},alias:[`author_note`],description:`Returns the author's note for the current chat. Falls back to the default author's note text from the prompt template if the chat doesn't have a custom one. The text is processed through the chat parser for variable substitution.

Usage:: {{authornote}}`}),t({name:`chatindex`,callback:(e,t,n,r)=>t.chatID.toString(),alias:[`chat_index`],description:`Returns the current message index in the chat as a string. -1 indicates no specific message context.

Usage:: {{chatindex}}`}),t({name:`firstmsgindex`,callback:(e,t,r,i)=>{let a=n().characters[c()];return a.chats[l(a)].fmIndex.toString()},alias:[`firstmessageindex`,`first_msg_index`],description:`Returns the index of the selected first message/alternate greeting as a string. -1 indicates the default first message is used.

Usage:: {{firstmsgindex}}`}),t({name:`blank`,callback:(e,t,n,r)=>``,alias:[`none`],description:`Returns an empty string. Useful for clearing variables or creating conditional empty outputs.

Usage:: {{blank}}`})}function l(e){let{registerFunction:t,getDatabase:n,makeArray:r,getSelectedCharID:i,getSelectedChatIndex:a=e=>e?.chatPage??0}=e;t({name:`messagetime`,callback:(e,t,r,o)=>{if(t.tokenizeAccurate)return`00:00:00`;if(t.chatID===-1)return`[Cannot get time]`;let s=n().characters[i()],c=s.chats[a(s)].message[t.chatID];return c.time?new Date(c.time).toLocaleTimeString():`[Cannot get time, message was sent in older version]`},alias:[`message_time`],description:`Returns the time when the current message was sent in local time format (HH:MM:SS). Returns "00:00:00" in tokenization mode or error messages for old/invalid messages.

Usage:: {{messagetime}}`}),t({name:`messagedate`,callback:(e,t,r,o)=>{if(t.tokenizeAccurate)return`00:00:00`;if(t.chatID===-1)return`[Cannot get time]`;let s=n().characters[i()],c=s.chats[a(s)].message[t.chatID];return c.time?new Date(c.time).toLocaleDateString():`[Cannot get time, message was sent in older version]`},alias:[`message_date`],description:`Returns the date when the current message was sent in local date format. Returns "00:00:00" in tokenization mode or error messages for old/invalid messages.

Usage:: {{messagedate}}`}),t({name:`messageunixtimearray`,callback:(e,t,o,s)=>{let c=n().characters[i()],l=c.chats[a(c)];return r(l.message.map(e=>`${e.time??0}`))},alias:[`message_unixtime_array`],description:`Returns all message timestamps as a JSON array of unix timestamps (in milliseconds). Messages without timestamps show as 0.

Usage:: {{messageunixtimearray}}`}),t({name:`unixtime`,callback:(e,t,n,r)=>(new Date().getTime()/1e3).toFixed(0),alias:[],description:`Returns the current unix timestamp in seconds as a string. Useful for time-based calculations and logging.

Usage:: {{unixtime}}`}),t({name:`time`,callback:(e,t,n,r)=>{let i=new Date;return`${i.getHours()}:${i.getMinutes()}:${i.getSeconds()}`},alias:[],description:`Returns the current local time in HH:MM:SS format. Updates in real-time when the function is called.

Usage:: {{time}}`}),t({name:`isotime`,callback:(e,t,n,r)=>{let i=new Date;return`${i.getUTCHours()}:${i.getUTCMinutes()}:${i.getUTCSeconds()}`},alias:[],description:`Returns the current UTC time in HH:MM:SS format. Useful for timezone-independent time references.

Usage:: {{isotime}}`}),t({name:`isodate`,callback:(e,t,n,r)=>{let i=new Date;return`${i.getUTCFullYear()}-${i.getUTCMonth()+1}-${i.getUTCDate()}`},alias:[],description:`Returns the current UTC date in YYYY-MM-DD format (month not zero-padded). Useful for timezone-independent date references.

Usage:: {{isodate}}`}),t({name:`messageidleduration`,callback:(e,t,r,o)=>{if(t.tokenizeAccurate)return`00:00:00`;if(t.chatID===-1)return`[Cannot get time]`;let s=n().characters[i()],c=s.chats[a(s)],l=t.chatID,u=`findLast`,d,f;for(;l>=0;){if(c.message[l].role===`user`){if(u===`findLast`)d=c.message[l],u=`findSecondLast`;else{f=c.message[l];break}}l--}if(!d)return`[No user message found]`;if(!f)return`[No previous user message found]`;if(!d.time)return`[Cannot get time, message was sent in older version]`;if(!f.time)return`[Cannot get time, previous message was sent in older version]`;let p=d.time-f.time,m=Math.floor(p/1e3),h=Math.floor(m/60),g=Math.floor(h/60);return m%=60,h%=60,g.toString()+`:`+h.toString().padStart(2,`0`)+`:`+m.toString().padStart(2,`0`)},alias:[`message_idle_duration`],description:`Returns time duration between the current and previous user messages in HH:MM:SS format. Requires valid message times. Returns error messages if no messages found or timestamps missing.

Usage:: {{messageidleduration}}`}),t({name:`idleduration`,callback:(e,t,r,o)=>{if(t.tokenizeAccurate)return`00:00:00`;let s=n().characters[i()],c=s.chats[a(s)].message;if(c.length===0)return`00:00:00`;let l=c[c.length-1];if(!l.time)return`[Cannot get time, message was sent in older version]`;let u=new Date().getTime()-l.time,d=Math.floor(u/1e3),f=Math.floor(d/60),p=Math.floor(f/60);return d%=60,f%=60,p.toString()+`:`+f.toString().padStart(2,`0`)+`:`+d.toString().padStart(2,`0`)},alias:[`idle_duration`],description:`Returns time duration since the last message in the chat in HH:MM:SS format. Calculates from current time to last message timestamp. Returns "00:00:00" in tokenization mode or error for missing timestamps.

Usage:: {{idleduration}}`})}function u(e){let{registerFunction:t,getDatabase:n,getSelectedCharID:i,getSelectedChatIndex:a=e=>e?.chatPage??0}=e;t({name:`br`,callback:(e,t,n,r)=>`
`,alias:[`newline`],description:`Returns a literal newline character (\\n). Useful for formatting text with line breaks in templates.

Usage:: {{br}}`}),t({name:`model`,callback:(e,t,i,a)=>{let o=n();return r()??o.aiModel},alias:[],description:`Returns the ID/name of the currently selected AI model (e.g., "gpt-4", "claude-3-opus").

Usage:: {{model}}`}),t({name:`axmodel`,callback:(e,t,r,i)=>n().subModel,alias:[],description:`Returns the currently selected sub/auxiliary model ID. Used for specialized tasks like embedding or secondary processing.

Usage:: {{axmodel}}`}),t({name:`role`,callback:(e,t,r,o)=>{if(t.cbsConditions.chatRole)return t.cbsConditions.chatRole;if(t.cbsConditions.firstmsg)return`char`;if(t.chatID!==-1){let e=n().characters[i()];return e.chats[a(e)].message[t.chatID].role}return t.role??`null`},alias:[],description:`Returns the role of the current message ("user", "char", "system"). Uses chatRole from conditions if available, "char" for first messages, or actual message role.

Usage:: {{role}}`}),t({name:`isfirstmsg`,callback:(e,t,n,r)=>t.cbsConditions.firstmsg?`1`:`0`,alias:[`isfirstmsg`,`isfirstmessage`],description:`Returns "1" if the current context is the first message/greeting, "0" otherwise. Checks the firstmsg condition flag.

Usage:: {{isfirstmsg}}`}),t({name:`jbtoggled`,callback:(e,t,r,i)=>n().jailbreakToggle?`1`:`0`,alias:[],description:`Returns "1" if the jailbreak prompt is currently enabled/toggled on, "0" if disabled. Reflects the global jailbreak toggle state.

Usage:: {{jbtoggled}}`}),t({name:`maxcontext`,callback:(e,t,r,i)=>n().maxContext.toString(),alias:[],description:`Returns the maximum context length setting as a string (e.g., "4096", "8192"). This is the token limit for the current model configuration.

Usage:: {{maxcontext}}`}),t({name:`lastmessage`,callback:(e,t,r,o)=>{let s=n().characters[i()];if(!s)return``;let c=s.chats[a(s)];return c.message[c.message.length-1].data},alias:[],description:`Returns the content/data of the last message in the current chat, regardless of role (user/char). Returns empty string if no character selected.

Usage:: {{lastmessage}}`}),t({name:`lastmessageid`,callback:(e,t,r,o)=>{let s=n().characters[i()];return s?(s.chats[a(s)].message.length-1).toString():``},alias:[`lastmessageindex`],description:`Returns the index of the last message in the chat as a string (0-based indexing). Returns empty string if no character selected.

Usage:: {{lastmessageid}}`})}function d(t){let{registerFunction:n,getChatVar:r,setChatVar:i,getGlobalChatVar:a,calcString:o}=t;n({name:`tempvar`,callback:(e,t,n,r)=>({text:r[n[0]]??``,var:r}),alias:[`gettempvar`],description:`Gets the value of a temporary variable by name. Temporary variables only exist during the current script execution. Returns empty string if variable doesn't exist.

Usage:: {{tempvar::variableName}}`}),n({name:`settempvar`,callback:(e,t,n,r)=>(r[n[0]]=n[1],{text:``,var:r}),alias:[],description:`Sets a temporary variable to the specified value. Temporary variables only exist during current script execution. Always returns empty string.

Usage:: {{settempvar::variableName::value}}`}),n({name:`return`,callback:(e,t,n,r)=>(r.__return__=n[0],r.__force_return__=`1`,{text:``,var:r}),alias:[],description:`Sets the return value and immediately exits script execution. Used to return values from script functions. Sets internal __return__ and __force_return__ variables.

Usage:: {{return::value}}`}),n({name:`getvar`,callback:(e,t,n,i)=>r(n[0]),alias:[],description:`Gets the value of a persistent chat variable by name. Chat variables are saved with the chat and persist between sessions. Returns empty string if variable doesn't exist.

Usage:: {{getvar::variableName}}`}),n({name:`calc`,callback:(e,t,n,r)=>o(n[0]).toString(),alias:[],description:`Evaluates a mathematical expression and returns the result as a string. Supports basic arithmetic operations (+, -, *, /, parentheses).

Usage:: {{calc::2+2*3}}`}),n({name:`addvar`,callback:(e,t,n,a)=>t.rmVar?``:t.runVar?(i(n[0],(Number(r(n[0]))+Number(n[1])).toString()),``):null,alias:[],description:`Adds a numeric value to an existing chat variable. Treats the variable as a number, adds the specified amount, and saves the result. Only executes when runVar is true.

Usage:: {{addvar::counter::5}}`}),n({name:`setvar`,callback:(e,t,n,r)=>t.rmVar?``:t.runVar?(i(n[0],n[1]),``):null,alias:[],description:`Sets a persistent chat variable to the specified value. Chat variables are saved with the chat and persist between sessions. Only executes when runVar is true.

Usage:: {{setvar::variableName::value}}`}),n({name:`setdefaultvar`,callback:(e,t,n,a)=>{if(t.rmVar)return``;if(t.runVar){let e=r(n[0]);return(!e||e===`null`)&&i(n[0],n[1]),``}return null},alias:[],description:`Sets a chat variable to the specified value only if the variable doesn't already exist or is empty. Used for setting default values. Only executes when runVar is true.

Usage:: {{setdefaultvar::variableName::defaultValue}}`}),n({name:`getglobalvar`,callback:(e,t,n,r)=>a(n[0]),alias:[],description:`Gets the value of a global chat variable by name. Global variables are shared across all chats and characters. Returns empty string if variable doesn't exist.

Usage:: {{getglobalvar::variableName}}`}),n({name:`button`,callback:(e,t,n,r)=>`<button class="button-default" risu-trigger="${n[1]}">${n[0]}</button>`,alias:[],description:`Creates an HTML button element with specified text and trigger action. When clicked, executes the trigger command. Returns HTML button markup.

Usage:: {{button::Click Me::trigger_command}}`}),n({name:`risu`,callback:(t,n,r,i)=>{let a=r[0]||`45`;return`<img src="${e(`legacy-logo.png`)}" style="height:${a}px;width:${a}px" />`},alias:[],description:`Displays the Risuai logo image with specified size in pixels. Default size is 45px if no argument provided. Returns HTML img element.

Usage:: {{risu}} or {{risu::60}}`})}function f(e){let{registerFunction:t}=e;t({name:`equal`,callback:(e,t,n,r)=>n[0]===n[1]?`1`:`0`,alias:[],description:`Compares two values for exact equality. Returns "1" if values are identical (string comparison), "0" otherwise. Case-sensitive.

Usage:: {{equal::value1::value2}}`}),t({name:`notequal`,callback:(e,t,n,r)=>n[0]===n[1]?`0`:`1`,alias:[`not_equal`],description:`Compares two values for inequality. Returns "1" if values are different (string comparison), "0" if identical. Case-sensitive.

Usage:: {{notequal::value1::value2}}`}),t({name:`greater`,callback:(e,t,n,r)=>Number(n[0])>Number(n[1])?`1`:`0`,alias:[],description:`Compares two numeric values. Returns "1" if first number is greater than second, "0" otherwise. Converts arguments to numbers before comparison.

Usage:: {{greater::10::5}}`}),t({name:`less`,callback:(e,t,n,r)=>Number(n[0])<Number(n[1])?`1`:`0`,alias:[],description:`Compares two numeric values. Returns "1" if first number is less than second, "0" otherwise. Converts arguments to numbers before comparison.

Usage:: {{less::5::10}}`}),t({name:`greaterequal`,callback:(e,t,n,r)=>Number(n[0])>=Number(n[1])?`1`:`0`,alias:[`greater_equal`],description:`Compares two numeric values. Returns "1" if first number is greater than or equal to second, "0" otherwise. Converts arguments to numbers before comparison.

Usage:: {{greaterequal::10::10}}`}),t({name:`lessequal`,callback:(e,t,n,r)=>Number(n[0])<=Number(n[1])?`1`:`0`,alias:[`less_equal`],description:`Compares two numeric values. Returns "1" if first number is less than or equal to second, "0" otherwise. Converts arguments to numbers before comparison.

Usage:: {{lessequal::5::5}}`}),t({name:`and`,callback:(e,t,n,r)=>n[0]===`1`&&n[1]===`1`?`1`:`0`,alias:[],description:`Performs logical AND on two boolean values. Returns "1" only if both arguments are "1", otherwise returns "0". Treats any value other than "1" as false.

Usage:: {{and::1::1}}`}),t({name:`or`,callback:(e,t,n,r)=>n[0]===`1`||n[1]===`1`?`1`:`0`,alias:[],description:`Performs logical OR on two boolean values. Returns "1" if either argument is "1", otherwise returns "0". Treats any value other than "1" as false.

Usage:: {{or::1::0}}`}),t({name:`not`,callback:(e,t,n,r)=>n[0]===`1`?`0`:`1`,alias:[],description:`Performs logical NOT on a boolean value. Returns "0" if argument is "1", returns "1" for any other value. Inverts the boolean state.

Usage:: {{not::1}}`}),t({name:`file`,callback:(e,t,n,r)=>t.displaying?`<br><div class="risu-file">${n[0]}</div><br>`:Buffer.from(n[1],`base64`).toString(`utf-8`),alias:[],description:`Handles file display or decoding. In display mode, shows filename in a formatted div. Otherwise, decodes base64 content to UTF-8 text.

Usage:: {{file::filename::base64content}}`})}function p(e){let{registerFunction:t,makeArray:n,parseArray:r}=e;t({name:`startswith`,callback:(e,t,n,r)=>n[0].startsWith(n[1])?`1`:`0`,alias:[],description:`Checks if a string starts with a specific substring. Returns "1" if the string begins with the substring, "0" otherwise. Case-sensitive.

Usage:: {{startswith::Hello World::Hello}}`}),t({name:`endswith`,callback:(e,t,n,r)=>n[0].endsWith(n[1])?`1`:`0`,alias:[],description:`Checks if a string ends with a specific substring. Returns "1" if the string ends with the substring, "0" otherwise. Case-sensitive.

Usage:: {{endswith::Hello World::World}}`}),t({name:`contains`,callback:(e,t,n,r)=>n[0].includes(n[1])?`1`:`0`,alias:[],description:`Checks if a string contains a specific substring anywhere within it. Returns "1" if found, "0" otherwise. Case-sensitive.

Usage:: {{contains::Hello World::lo Wo}}`}),t({name:`replace`,callback:(e,t,n,r)=>n[0].replaceAll(n[1],n[2]),alias:[],description:`Replaces all occurrences of a substring with a new string. Global replacement - changes every instance found. Case-sensitive.

Usage:: {{replace::Hello World::o::0}} → Hell0 W0rld`}),t({name:`split`,callback:(e,t,r,i)=>n(r[0].split(r[1])),alias:[],description:`Splits a string into an array using the specified delimiter. Returns a JSON array of string parts.

Usage:: {{split::apple,banana,cherry::,}} → ["apple","banana","cherry"]`}),t({name:`join`,callback:(e,t,n,i)=>r(n[0]).join(n[1]),alias:[],description:`Joins array elements into a single string using the specified separator. Takes a JSON array and delimiter.

Usage:: {{join::["apple","banana"]::, }} → apple, banana`}),t({name:`spread`,callback:(e,t,n,i)=>r(n[0]).join(`::`),alias:[],description:`Joins array elements into a single string using "::" as separator. Specialized version of join for CBS array spreading.

Usage:: {{spread::["a","b","c"]}} → a::b::c`}),t({name:`trim`,callback:(e,t,n,r)=>n[0].trim(),alias:[],description:`Removes leading and trailing whitespace from a string. Does not affect whitespace in the middle of the string.

Usage:: {{trim::  hello world  }} → hello world`}),t({name:`length`,callback:(e,t,n,r)=>n[0].length.toString(),alias:[],description:`Returns the character length of a string as a number. Counts all characters including spaces and special characters.

Usage:: {{length::Hello}} → 5`}),t({name:`arraylength`,callback:(e,t,n,i)=>r(n[0]).length.toString(),alias:[`arraylength`],description:`Returns the number of elements in a JSON array as a string. Parses the array and counts elements.

Usage:: {{arraylength::["a","b","c"]}} → 3`}),t({name:`lower`,callback:(e,t,n,r)=>n[0].toLocaleLowerCase(),alias:[],description:`Converts all characters in a string to lowercase using locale-aware conversion. Handles international characters properly.

Usage:: {{lower::Hello WORLD}} → hello world`}),t({name:`upper`,callback:(e,t,n,r)=>n[0].toLocaleUpperCase(),alias:[],description:`Converts all characters in a string to uppercase using locale-aware conversion. Handles international characters properly.

Usage:: {{upper::Hello world}} → HELLO WORLD`}),t({name:`capitalize`,callback:(e,t,n,r)=>n[0].charAt(0).toUpperCase()+n[0].slice(1),alias:[],description:`Capitalizes only the first character of a string, leaving the rest unchanged. Useful for sentence-case formatting.

Usage:: {{capitalize::hello world}} → Hello world`})}function m(e){let{registerFunction:t,getDatabase:n,getSelectedCharID:r,getSelectedChatIndex:i=e=>e?.chatPage??0}=e;t({name:`round`,callback:(e,t,n,r)=>Math.round(Number(n[0])).toString(),alias:[],description:`Rounds a decimal number to the nearest integer using standard rounding rules (0.5 rounds up). Returns result as string.

Usage:: {{round::3.7}} → 4`}),t({name:`floor`,callback:(e,t,n,r)=>Math.floor(Number(n[0])).toString(),alias:[],description:`Rounds a decimal number down to the nearest integer (floor function). Always rounds towards negative infinity.

Usage:: {{floor::3.9}} → 3`}),t({name:`ceil`,callback:(e,t,n,r)=>Math.ceil(Number(n[0])).toString(),alias:[],description:`Rounds a decimal number up to the nearest integer (ceiling function). Always rounds towards positive infinity.

Usage:: {{ceil::3.1}} → 4`}),t({name:`abs`,callback:(e,t,n,r)=>Math.abs(Number(n[0])).toString(),alias:[],description:`Returns the absolute value of a number (removes negative sign). Converts to positive value regardless of input sign.

Usage:: {{abs::-5}} → 5`}),t({name:`remaind`,callback:(e,t,n,r)=>(Number(n[0])%Number(n[1])).toString(),alias:[],description:`Returns the remainder after dividing first number by second (modulo operation). Useful for cycles and ranges.

Usage:: {{remaind::10::3}} → 1`}),t({name:`previouschatlog`,callback:(e,t,a,o)=>{let s=n().characters[r()];return(s?.chats?.[i(s)])?.message[Number(a[0])]?.data??`Out of range`},alias:[`previous_chat_log`],description:`Retrieves the message content at the specified index in the chat history. Returns "Out of range" if index is invalid.

Usage:: {{previouschatlog::5}}`}),t({name:`tonumber`,callback:(e,t,n,r)=>[...n[0]].filter(e=>!isNaN(Number(e))||e===`.`).join(``),alias:[],description:`Extracts only numeric characters (0-9) and decimal points from a string, removing all other characters.

Usage:: {{tonumber::abc123.45def}} → 123.45`}),t({name:`pow`,callback:(e,t,n,r)=>(Number(n[0])**+Number(n[1])).toString(),alias:[],description:`Calculates the power of a number (base raised to exponent). Performs mathematical exponentiation.

Usage:: {{pow::2::3}} → 8 (2³)`})}function h(e){let{registerFunction:t,makeArray:n,parseArray:r,parseDict:i}=e;t({name:`arrayelement`,callback:(e,t,n,i)=>{let a=r(n[0]).at(Number(n[1]))??`null`;return typeof a==`object`?JSON.stringify(a):String(a)},alias:[`arrayelement`],description:`Retrieves the element at the specified index from a JSON array. Uses 0-based indexing. Returns "null" if index is out of bounds.

Usage:: {{arrayelement::["a","b","c"]::1}} → b`}),t({name:`dictelement`,callback:(e,t,n,r)=>{let a=i(n[0])[n[1]]??`null`;return typeof a==`object`?JSON.stringify(a):String(a)},alias:[`dictelement`,`objectelement`],description:`Retrieves the value associated with a key from a JSON object/dictionary. Returns "null" if key doesn't exist.

Usage:: {{dictelement::{"name":"John"}::name}} → John`}),t({name:`objectassert`,callback:(e,t,n,r)=>{let a=i(n[0]);return a[n[1]]||(a[n[1]]=n[2]),JSON.stringify(a)},alias:[`dictassert`,`object_assert`],description:`Sets a property in a JSON object only if the property doesn't already exist. Returns the modified object as JSON. Used for default values.

Usage:: {{objectassert::{"a":1}::b::2}} → {"a":1,"b":2}`}),t({name:`element`,callback:(e,t,n,r)=>{try{let e=n.slice(1),t=n[0];for(let n of e){let e=JSON.parse(t);if(e===null||typeof e!=`object`&&!Array.isArray(e)||(t=e[n],!t))return`null`}return typeof t==`object`?JSON.stringify(t):String(t)}catch{return`null`}},alias:[`ele`],description:`Retrieves a deeply nested element from a JSON structure using multiple keys/indices. Traverses the object path step by step. Returns "null" if any step fails.

Usage:: {{element::{"user":{"name":"John"}}::user::name}} → John`}),t({name:`arrayshift`,callback:(e,t,i,a)=>{let o=r(i[0]);return o.shift(),n(o)},alias:[`arrayshift`],description:`Removes and discards the first element from a JSON array. Returns the modified array without the first element.

Usage:: {{arrayshift::["a","b","c"]}} → ["b","c"]`}),t({name:`arraypop`,callback:(e,t,i,a)=>{let o=r(i[0]);return o.pop(),n(o)},alias:[`arraypop`],description:`Removes and discards the last element from a JSON array. Returns the modified array without the last element.

Usage:: {{arraypop::["a","b","c"]}} → ["a","b"]`}),t({name:`arraypush`,callback:(e,t,i,a)=>{let o=r(i[0]);return o.push(i[1]),n(o)},alias:[`arraypush`],description:`Adds a new element to the end of a JSON array. Returns the modified array with the new element appended.

Usage:: {{arraypush::["a","b"]::c}} → ["a","b","c"]`}),t({name:`arraysplice`,callback:(e,t,i,a)=>{let o=r(i[0]);return o.splice(Number(i[1]),Number(i[2]),i[3]),n(o)},alias:[`arraysplice`],description:`Modifies an array by removing elements and optionally inserting new ones at a specific index. Parameters: array, startIndex, deleteCount, newElement.

Usage:: {{arraysplice::["a","b","c"]::1::1::x}} → ["a","x","c"]`}),t({name:`arrayassert`,callback:(e,t,i,a)=>{let o=r(i[0]),s=Number(i[1]);return s>=o.length&&(o[s]=i[2]),n(o)},alias:[`arrayassert`],description:`Sets an array element at the specified index only if the index is currently out of bounds (extends array). Fills gaps with undefined.

Usage:: {{arrayassert::["a"]::5::b}} → array with element "b" at index 5`}),t({name:`makearray`,callback:(e,t,r,i)=>n(r),alias:[`array`,`a`,`makearray`],description:`Creates a JSON array from the provided arguments. Each argument becomes an array element. Variable number of arguments supported.

Usage:: {{makearray::a::b::c}} → ["a","b","c"]`}),t({name:`makedict`,callback:(e,t,n,r)=>{let i={};for(let e=0;e<n.length;e++){let t=n[e],r=t.indexOf(`=`);if(r===-1)continue;let a=t.substring(0,r);i[a]=t.substring(r+1)??`null`}return JSON.stringify(i)},alias:[`dict`,`d`,`makedict`,`makeobject`,`object`,`o`],description:`Creates a JSON object from key=value pair arguments. Each argument should be in "key=value" format. Invalid pairs are ignored.

Usage:: {{makedict::name=John::age=25}} → {"name":"John","age":"25"}`})}function g(e){let{registerFunction:t,getDatabase:n,makeArray:s,getSelectedCharID:c,getModelInfo:l}=e;t({name:`emotionlist`,callback:(e,t,r,i)=>{let a=n().characters[c()];return a?s(a.emotionImages?.map(e=>e[0]))??``:``},alias:[],description:`Returns a JSON array of emotion image names available for the current character. Only includes the names, not the actual image data. Returns empty string if no character or no emotions.

Usage:: {{emotionlist}}`}),t({name:`assetlist`,callback:(e,t,r,i)=>{let a=n().characters[c()];if(!a)return``;let l=a.additionalAssets??o(a.additionalAssetManifest?.id);return s(l?.map(e=>e[0]))},alias:[],description:`Returns a JSON array of additional asset names for the current character. These are extra images/files beyond the main avatar. Returns empty string for groups or characters without assets.

Usage:: {{assetlist}}`}),t({name:`prefillsupported`,callback:(e,t,o,s)=>{let c=n(),u=r()??c.aiModel,d=l(u);return d.format===i.Anthropic||d.format===i.AnthropicLegacy?d.flags.includes(a.hasPrefill)?`1`:`0`:u.startsWith(`claude`)?`1`:`0`},alias:[`prefill_supported`,`prefill`],description:`Returns "1" if the current AI model supports prefill functionality (like Claude models), "0" otherwise. Prefill allows pre-filling the assistant's response start.

Usage:: {{prefillsupported}}`}),t({name:`screenwidth`,callback:(e,t,n,r)=>window.innerWidth.toString(),alias:[`screen_width`],description:`Returns the current screen/viewport width in pixels as a string. Updates dynamically with window resizing. Useful for responsive layouts.

Usage:: {{screenwidth}}`}),t({name:`screenheight`,callback:(e,t,n,r)=>window.innerHeight.toString(),alias:[`screen_height`],description:`Returns the current screen/viewport height in pixels as a string. Updates dynamically with window resizing. Useful for responsive layouts.

Usage:: {{screenheight}}`})}function _(e){let{registerFunction:t,getDatabase:n,makeArray:r,getSelectedCharID:i}=e;t({name:`cbr`,callback:(e,t,n,r)=>n.length>0?e.repeat(Number(n[0])<1?1:Number(n[0])):`\\n`,alias:[`cnl`,`cnewline`],description:`Returns an escaped newline character (\\\\n). With optional numeric argument, repeats the character that many times (minimum 1).

Usage:: {{cbr}} or {{cbr::3}}`}),t({name:`decbo`,callback:(e,t,n,r)=>``,alias:[`displayescapedcurlybracketopen`],description:`Returns a special Unicode character that displays as an opening curly bracket { but won't be parsed as CBS syntax. Used to display literal braces in output.

Usage:: {{decbo}}`}),t({name:`decbc`,callback:(e,t,n,r)=>``,alias:[`displayescapedcurlybracketclose`],description:`Returns a special Unicode character that displays as a closing curly bracket } but won't be parsed as CBS syntax. Used to display literal braces in output.

Usage:: {{decbc}}`}),t({name:`bo`,callback:(e,t,n,r)=>``,alias:[`ddecbo`,`doubledisplayescapedcurlybracketopen`],description:`Returns two special Unicode characters that display as opening double curly brackets {{ but won't be parsed as CBS syntax. Used to display literal CBS syntax.

Usage:: {{bo}}`}),t({name:`bc`,callback:(e,t,n,r)=>``,alias:[`ddecbc`,`doubledisplayescapedcurlybracketclose`],description:`Returns two special Unicode characters that display as closing double curly brackets }} but won't be parsed as CBS syntax. Used to display literal CBS syntax.

Usage:: {{bc}}`}),t({name:`displayescapedbracketopen`,callback:(e,t,n,r)=>``,alias:[`debo`,`(`],description:`Returns a special Unicode character that displays as an opening parenthesis ( but won't interfere with parsing. Used for literal parentheses in output.

Usage:: {{displayescapedbracketopen}}`}),t({name:`displayescapedbracketclose`,callback:(e,t,n,r)=>``,alias:[`debc`,`)`],description:`Returns a special Unicode character that displays as a closing parenthesis ) but won't interfere with parsing. Used for literal parentheses in output.

Usage:: {{displayescapedbracketclose}}`}),t({name:`displayescapedanglebracketopen`,callback:(e,t,n,r)=>``,alias:[`deabo`,`<`],description:`Returns a special Unicode character that displays as an opening angle bracket < but won't interfere with HTML parsing. Used for literal angle brackets.

Usage:: {{displayescapedanglebracketopen}}`}),t({name:`displayescapedanglebracketclose`,callback:(e,t,n,r)=>``,alias:[`deabc`,`>`],description:`Returns a special Unicode character that displays as a closing angle bracket > but won't interfere with HTML parsing. Used for literal angle brackets.

Usage:: {{displayescapedanglebracketclose}}`}),t({name:`displayescapedcolon`,callback:(e,t,n,r)=>``,alias:[`dec`,`:`],description:`Returns a special Unicode character that displays as a colon : but won't be parsed as CBS argument separator. Used for literal colons in output.

Usage:: {{displayescapedcolon}}`}),t({name:`displayescapedsemicolon`,callback:(e,t,n,r)=>``,alias:[`;`],description:`Returns a special Unicode character that displays as a semicolon ; but won't interfere with parsing. Used for literal semicolons in output.

Usage:: {{displayescapedsemicolon}}`}),t({name:`chardisplayasset`,callback:(e,t,a,s)=>{let c=n().characters[i()];if(!c.prebuiltAssetCommand)return r([]);let l=c.prebuiltAssetExclude??[],u=(c?.additionalAssets??o(c?.additionalAssetManifest?.id)??[]).filter(e=>!l.includes(e[1]));return r(u.map(e=>e[0]))},alias:[],description:`Returns a JSON array of character display asset names, filtered by prebuilt asset exclusion settings. Only includes assets not in the exclude list.

Usage:: {{chardisplayasset}}`})}function v(e){let{registerFunction:t,getDatabase:n,risuChatParser:r,makeArray:i,safeStructuredClone:a,parseArray:o,dateTimeFormat:s,getSelectedCharID:c,getSelectedChatIndex:l=e=>e?.chatPage??0}=e;t({name:`history`,callback:(e,t,o,s)=>{if(o.length===0){let e=n().characters[c()],o=e.chats[l(e)];return i([{role:`char`,data:o.fmIndex===-1?e.firstMessage:e.alternateGreetings[o.fmIndex]}].concat(o.message).map(e=>(e=a(e),e.data=r(e.data,t),JSON.stringify(e))))}let u=n().characters[c()],d=u.chats[l(u)];return i(d.message.map(e=>{let t=``;return o.includes(`role`)&&(t+=e.role+`: `),t+=e.data,t}))},alias:[`messages`],description:`Returns chat history as a JSON array. With no arguments, returns full message objects. With "role" argument, prefixes each message with "role: ". Includes first message/greeting.

Usage:: {{history}} or {{history::role}}`}),t({name:`range`,callback:(e,t,n,r)=>{let a=o(n[0]),s=a.length>1?Number(a[0]):0,c=a.length>1?Number(a[1]):Number(a[0]),l=a.length>2?Number(a[2]):1,u=[];for(let e=s;e<c;e+=l)u.push(e.toString());return i(u)},alias:[],description:`Creates a JSON array of sequential numbers. Single argument: 0 to N-1. Two arguments: start to end-1. Three arguments: start to end-1 with step.

Usage:: {{range::[5]}} → [0,1,2,3,4] or {{range::[2,8,2]}} → [2,4,6]`}),t({name:`date`,callback:(e,t,n,r)=>{if(n.length===0){let e=new Date;return`${e.getFullYear()}-${e.getMonth()+1}-${e.getDate()}`}let i=n[1],a=0;return i&&(a=Number(i)/1e3,isNaN(a)&&(a=0)),s(n[0],a)},alias:[`datetimeformat`],description:`Formats date/time using custom format string. No arguments returns YYYY-M-D. First argument is format string, optional second argument is unix timestamp.

Usage:: {{date::YYYY-MM-DD}} or {{date::HH:mm:ss::1640995200000}}`}),t({name:`time`,callback:(e,t,n,r)=>{if(n.length===0){let e=new Date;return`${e.getHours()}:${e.getMinutes()}:${e.getSeconds()}`}let i=n[1],a=0;return i&&(a=Number(i)/1e3,isNaN(a)&&(a=0)),s(n[0],a)},alias:[],description:`Formats date/time using custom format string. No arguments returns h:m:s. First argument is format string, optional second argument is unix timestamp.

Usage:: {{date::YYYY-MM-DD}} or {{date::HH:mm:ss::1640995200000}}`})}function y(e){let{registerFunction:t,makeArray:n,getModules:r}=e;t({name:`moduleenabled`,callback:(e,t,n,i)=>{let a=r();for(let e of a)if(e.namespace===n[0])return`1`;return`0`},alias:[`module_enabled`],description:`Checks if a module with the specified namespace is currently enabled/loaded. Returns "1" if found, "0" otherwise.

Usage:: {{moduleenabled::mymodule}}`}),t({name:`moduleassetlist`,callback:(e,t,i,a)=>{let s=r()?.find(e=>e.namespace===i[0]);if(!s)return``;let c=s.assets??o(s.assetManifest?.id);return n(c?.map(e=>e[0]))},alias:[`module_assetlist`],description:`Returns a JSON array of asset names for the specified module namespace. Returns empty string if module not found.

Usage:: {{moduleassetlist::mymodule}}`})}function b(e){let{registerFunction:t,makeArray:n,parseArray:r}=e;t({name:`filter`,callback:(e,t,i,a)=>{let o=r(i[0]),s=[`all`,`nonempty`,`unique`].indexOf(i[1]);return s===-1&&(s=0),n(o.filter((e,t)=>{switch(s){case 0:return e!==``&&t===o.indexOf(e);case 1:return e!==``;case 2:return t===o.indexOf(e)}}))},alias:[],description:`Filters a JSON array based on the specified filter type. "all": removes empty and duplicates, "nonempty": removes empty only, "unique": removes duplicates only.

Usage:: {{filter::["a","","a"]::unique}} → ["a",""]`}),t({name:`all`,callback:(e,t,n,i)=>(n.length>1?n:r(n[0])).every(e=>e===`1`)?`1`:`0`,alias:[],description:`Returns "1" only if all provided values are "1", otherwise returns "0". Can take array as first argument or multiple arguments. Logical AND of all values.

Usage:: {{all::1::1::1}} → 1`}),t({name:`any`,callback:(e,t,n,i)=>(n.length>1?n:r(n[0])).some(e=>e===`1`)?`1`:`0`,alias:[],description:`Returns "1" if any provided value is "1", otherwise returns "0". Can take array as first argument or multiple arguments. Logical OR of all values.

Usage:: {{any::0::1::0}} → 1`}),t({name:`min`,callback:(e,t,n,i)=>{let a=n.length>1?n:r(n[0]);return Math.min(...a.map(e=>{let t=Number(e);return isNaN(t)?0:t})).toString()},alias:[],description:`Returns the smallest numeric value from the provided values. Can take array as first argument or multiple arguments. Non-numeric values treated as 0.

Usage:: {{min::5::2::8}} → 2`}),t({name:`max`,callback:(e,t,n,i)=>{let a=n.length>1?n:r(n[0]);return Math.max(...a.map(e=>{let t=Number(e);return isNaN(t)?0:t})).toString()},alias:[],description:`Returns the largest numeric value from the provided values. Can take array as first argument or multiple arguments. Non-numeric values treated as 0.

Usage:: {{max::5::2::8}} → 8`}),t({name:`sum`,callback:(e,t,n,i)=>(n.length>1?n:r(n[0])).map(e=>{let t=Number(e);return isNaN(t)?0:t}).reduce((e,t)=>e+t,0).toString(),alias:[],description:`Returns the sum of all numeric values provided. Can take array as first argument or multiple arguments. Non-numeric values treated as 0.

Usage:: {{sum::1::2::3}} → 6`}),t({name:`average`,callback:(e,t,n,i)=>{let a=n.length>1?n:r(n[0]);return(a.map(e=>{let t=Number(e);return isNaN(t)?0:t}).reduce((e,t)=>e+t,0)/a.length).toString()},alias:[],description:`Returns the arithmetic mean of all numeric values provided. Can take array as first argument or multiple arguments. Non-numeric values treated as 0.

Usage:: {{average::2::4::6}} → 4`})}function x(e){let{registerFunction:t,pickHashRand:n}=e;t({name:`fixnum`,callback:(e,t,n,r)=>Number(n[0]).toFixed(Number(n[1])),alias:[`fixnum`,`fixnumber`],description:`Rounds a number to the specified number of decimal places. Uses toFixed() method for consistent formatting.

Usage:: {{fixnum::3.14159::2}} → 3.14`}),t({name:`unicodeencode`,callback:(e,t,n,r)=>n[0].charCodeAt(n[1]?Number(n[1]):0).toString(),alias:[`unicode_encode`],description:`Returns the Unicode code point of a character at the specified index (default 0) in the string. Returns numeric code as string.

Usage:: {{unicodeencode::A}} → 65`}),t({name:`unicodedecode`,callback:(e,t,n,r)=>String.fromCharCode(Number(n[0])),alias:[`unicode_decode`],description:`Converts a Unicode code point number back to its corresponding character. Inverse of unicodeencode.

Usage:: {{unicodedecode::65}} → A`}),t({name:`u`,callback:(e,t,n,r)=>String.fromCharCode(parseInt(n[0],16)),alias:[`unicodedecodefromhex`],description:`Converts a hexadecimal Unicode code to its corresponding character. Useful for special characters and symbols.

Usage:: {{u::41}} → A`}),t({name:`ue`,callback:(e,t,n,r)=>String.fromCharCode(parseInt(n[0],16)),alias:[`unicodeencodefromhex`],description:`Converts a hexadecimal Unicode code to its corresponding character. Alias for {{u}}.

Usage:: {{ue::41}} → A`}),t({name:`hash`,callback:(e,t,r,i)=>(n(0,r[0])*1e7+1).toFixed(0).padStart(7,`0`),alias:[],description:`Generates a deterministic 7-digit number based on the input string hash. Same input always produces the same output. Useful for consistent randomization.

Usage:: {{hash::hello}} → 1234567`}),t({name:`randint`,callback:(e,t,n,r)=>{let i=Number(n[0]),a=Number(n[1]);return isNaN(i)||isNaN(a)?`NaN`:(Math.floor(Math.random()*(a-i+1))+i).toString()},alias:[],description:`Generates a random integer between min and max values (inclusive). Returns "NaN" if arguments are not valid numbers.

Usage:: {{randint::1::10}} → random number 1-10`}),t({name:`dice`,callback:(e,t,n,r)=>{let i=n[0].split(`d`),a=Number(i[0]),o=Number(i[1]);if(isNaN(a)||isNaN(o))return`NaN`;let s=0;for(let e=0;e<a;e++)s+=Math.floor(Math.random()*o)+1;return s.toString()},alias:[],description:`Simulates dice rolling using standard RPG notation (XdY = X dice with Y sides each). Returns sum of all dice rolls.

Usage:: {{dice::2d6}} → random number 2-12`}),t({name:`fromhex`,callback:(e,t,n,r)=>Number.parseInt(n[0],16).toString(),alias:[],description:`Converts a hexadecimal string to its decimal number equivalent. Parses base-16 input to base-10 output.

Usage:: {{fromhex::FF}} → 255`}),t({name:`tohex`,callback:(e,t,n,r)=>Number.parseInt(n[0]).toString(16),alias:[],description:`Converts a decimal number to its hexadecimal string representation. Parses base-10 input to base-16 output.

Usage:: {{tohex::255}} → ff`})}function S(e){let{registerFunction:t,getDatabase:n,isNodeServer:i,isMobile:a,appVer:o,getModelInfo:s}=e;t({name:`metadata`,callback:(e,t,c,l)=>{let u=n();switch(c[0].toLocaleLowerCase()){case`mobile`:return a?`1`:`0`;case`local`:return`0`;case`node`:return i?`1`:`0`;case`version`:return o;case`majorversion`:case`majorver`:case`major`:return o.split(`.`)[0];case`language`:case`locale`:case`lang`:return u.language;case`browserlanguage`:case`browserlocale`:case`browserlang`:return navigator.language;case`modelshortname`:{let e=s(r()??u.aiModel);return e.shortName??e.name??e.id}case`modelname`:{let e=s(r()??u.aiModel);return e.name??e.id}case`modelinternalid`:{let e=s(r()??u.aiModel);return e.internalID??e.id}case`modelformat`:return s(r()??u.aiModel).format.toString();case`modelprovider`:return s(r()??u.aiModel).provider.toString();case`modeltokenizer`:return s(r()??u.aiModel).tokenizer.toString();case`imateapot`:return`🫖`;case`risutype`:return`node`;case`maxcontext`:return u.maxContext.toString();default:return`Error: ${c[0]} is not a valid metadata key.`}},alias:[],description:`Returns various system and application metadata. Supported keys: mobile, local, node, version, language, modelname, etc. Returns error message for invalid keys.

Usage:: {{metadata::version}}`}),t({name:`iserror`,callback:(e,t,n,r)=>n[0].toLocaleLowerCase().startsWith(`error:`)?`1`:`0`,alias:[],description:`Checks if a string starts with "error:" (case-insensitive). Returns "1" if it's an error message, "0" otherwise. Useful for error handling.

Usage:: {{iserror::Error: failed}} → 1`})}function C(e){let{registerFunction:t,getDatabase:n,parseArray:r,pickHashRand:i,getSelectedCharID:a,getSelectedChatIndex:o=e=>e?.chatPage??0}=e;t({name:`xor`,callback:(e,t,n,r)=>{let i=new TextEncoder().encode(n[0]);for(let e=0;e<i.length;e++)i[e]^=255;return Buffer.from(i).toString(`base64`)},alias:[`xorencrypt`,`xorencode`,`xore`],description:`Encrypts a string using XOR cipher with 0xFF key and encodes result as base64. Simple obfuscation method. Reversible with xordecrypt.

Usage:: {{xor::hello}}`}),t({name:`xordecrypt`,callback:(e,t,n,r)=>{let i=Buffer.from(n[0],`base64`);for(let e=0;e<i.length;e++)i[e]^=255;return new TextDecoder().decode(i)},alias:[`xordecode`,`xord`],description:`Decrypts a base64-encoded XOR-encrypted string back to original text. Reverses the xor function using same 0xFF key.

Usage:: {{xordecrypt::base64string}}`}),t({name:`crypt`,callback:(e,t,n,r)=>{let i=n[1]?Number(n[1]):32768;isNaN(i)&&(i=32768);let a=``;for(let e=0;e<n[0].length;e++){let t=n[0].charCodeAt(e);if(t>65535){a+=n[0][e];continue}let r=t+i;r>65535&&(r-=65536),a+=String.fromCharCode(r)}return a},alias:[`crypto`,`caesar`,`encrypt`,`decrypt`],description:`Applies Caesar cipher encryption/decryption with custom shift value (default 32768). Shifts Unicode character codes within 16-bit range. By using default shift, it can be used for both encryption and decryption.

Usage:: {{crypt::hello}} or {{crypt::hello::1000}}`});let s=(e,t,n,i)=>{if(n.length===0)return i.toString();let a;a=n.length===1?n[0].startsWith(`[`)&&n[0].endsWith(`]`)?r(n[0]):n[0].replace(/\\,/g,`§X`).split(/\:|\,/g):n;let o=t.tokenizeAccurate?0:Math.floor(i*a.length),s=a[o];return typeof s==`string`?s.replace(/§X/g,`,`):JSON.stringify(s)??``};t({name:`random`,callback:(e,t,n,r)=>s(e,t,n,Math.random()),alias:[],description:`Returns a random number between 0 and 1 if no arguments. With one argument, returns a random element from the provided array or string split by commas/colons. With multiple arguments, returns a random argument.

Usage:: {{random}} or {{random::a,b,c}} → "b"`}),t({name:`pick`,callback:(e,t,r,c)=>{let l=n().characters[a()],u=l.chats[o(l)],d=u.message.length,f=i(d,l.chaId+(u.id??``));return s(e,t,r,f)},alias:[],description:`Returns a random number between 0 and 1 if no arguments. With one argument, returns a random element from the provided array or string split by commas/colons. With multiple arguments, returns a random argument. unlike {{random}}, uses a hash-based randomization based on chat ID and character ID for consistent results across messages.

Usage:: {{pick}} or {{pick::a,b,c}} → "b"`}),t({name:`roll`,callback:(e,t,n,r)=>{if(n.length===0)return`1`;let i=n[0].split(`d`),a=1,o=6;if(i.length===2?(a=Number(i[0]||1),o=Number(i[1]||6)):i.length===1&&(o=Number(i[0])),isNaN(a)||isNaN(o)||a<1||o<1)return`NaN`;let s=0;for(let e=0;e<a;e++)s+=Math.floor(Math.random()*o)+1;return s.toString()},alias:[],description:`Simulates rolling dice using standard RPG notation (XdY = X dice with Y sides each). Returns sum of all dice rolls. If no arguments, defaults to 1d6.

Usage:: {{roll::2d6}} → random number 2-12, {{roll::20}} → random number 1-20`}),t({name:`rollp`,callback:(e,t,r,s)=>{if(r.length===0)return`1`;let c=r[0].split(`d`),l=1,u=6;if(c.length===2?(l=Number(c[0]||1),u=Number(c[1]||6)):c.length===1&&(u=Number(c[0])),isNaN(l)||isNaN(u)||l<1||u<1)return`NaN`;let d=0;for(let e=0;e<l;e++){let t=n().characters[a()],r=t.chats[o(t)],s=r.message.length+e*15,c=i(s,t.chaId+(r.id??``));d+=Math.floor(c*u)+1}return d.toString()},alias:[`rollpick`],description:`Simulates rolling dice using standard RPG notation (XdY = X dice with Y sides each). Returns sum of all dice rolls. If no arguments, defaults to 1d6. Unlike {{roll}}, uses a hash-based randomization based on chat ID and character ID for consistent results across messages.

Usage:: {{rollp::2d6}} → random number 2-12, {{rollp::20}} → random number 1-20`})}function w(e){let{registerFunction:t,callInternalFunction:n}=e;t({name:`hiddenkey`,callback:(e,t,n,r)=>``,alias:[],description:`Works as a key for activation of lores, while not being included in the model request.

Usage:: {{hidden_key::some_value}}`}),t({name:`reverse`,callback:(e,t,n,r)=>[...n[0]??``].reverse().join(``),alias:[],description:`Reverses the input string.

Usage:: {{reverse::some_value}}`}),t({name:`comment`,callback:(e,t,n,r)=>t.displaying?`<div class="risu-comment">${n[0]}</div>`:``,alias:[],description:`A comment CBS for commenting out code. unlike {{//}}, this one is displayed in the chat.

Usage:: {{comment::this is a comment}}`}),t({name:`tex`,callback:(e,t,n,r)=>`$$${n[0]}$$`,alias:[`latex`,`katex`],description:`Renders LaTeX math expressions. Wraps the input in double dollar signs for display.

Usage:: {{tex::E=mc^2}}`}),t({name:`ruby`,callback:(e,t,n,r)=>`<ruby>${n[0]}<rp> (</rp><rt>${n[1]}</rt><rp>) </rp></ruby>`,alias:[`furigana`],description:`Renders ruby text (furigana) for East Asian typography. Wraps base text and ruby text in appropriate HTML tags.

Usage:: {{ruby::漢字::かんじ}}`}),t({name:`codeblock`,callback:(e,t,n,r)=>{let i=n[n.length-1].replace(/\"/g,`&quot;`).replace(/\'/g,`&#39;`).replace(/</g,`&lt;`).replace(/>/g,`&gt;`);return n.length>1?`<pre-hljs-placeholder lang="${n[0]}">`+i+`</pre-hljs-placeholder>`:`<pre><code>${i}</code></pre>`},alias:[],description:`Formats text as a code block using HTML pre and code tags.

Usage:: {{codeblock::some code here}}, or {{codeblock::language::some code here}} for syntax highlighting.`}),t({name:`bkspc`,callback:(e,t,n,r)=>{let i=t?.getNested?.()?.[0];if(!i)return``;i=i.trimEnd();let a=i.length-1;for(;a>=0;a--){let e=i[a];if(a===0||e===` `||e===`
`||e===`	`)break}return a===-1&&(a=0),t?.setNestedRoot(i.substring(0,a).trimEnd()),``},alias:[],description:`Performs a backspace operation, removing the last word from the current output. Useful for correcting or modifying generated text dynamically.

Usage:: hello world {{bkspc}} user → hello user`}),t({name:`erase`,callback:(e,t,n,r)=>{let i=t?.getNested?.()?.[0];if(!i)return``;i=i.trimEnd();let a=i.length-1,o=!1;for(;a>=0;a--){let e=i[a];if(e===`.`||e===`!`||e===`?`||e===`
`){o=!0;break}if(a===0)break}return a===-1?a=0:o&&(a+=1),t?.setNestedRoot(i.substring(0,a).trimEnd()),``},alias:[],description:`performs a backspace operation, removing the last sentence from the current output. Useful for correcting or modifying generated text dynamically.

Usage:: hello world. what's in {{erase}} what's up → hello world. what's up`}),t({name:`declare`,callback:(e,t,n,r)=>(t.var[`__declared_${n[0]}__`]=`1`,``),alias:[],description:`Declares a data which can be used to change parser's behavior. Usage:: {{declare::declaration_name}}`}),t({name:`//`,callback:`doc_only`,alias:[],description:`A comment CBS for commenting out code.

Usage:: {{// this is a comment}}`}),t({name:`?`,callback:`doc_only`,alias:[],description:`Runs math operations on numbers. Supports +, -, *, /, %, ^ (exponentiation), % (modulo), < (less than), > (greater than), <= (less than or equal), >= (greater than or equal), == (equal), != (not equal), and brackets for grouping.

Usage:: {{? 1+2}} → 3, {{? (2*3)+4}} → 10`}),t({name:`__`,callback:(e,t,r,i)=>n(r),alias:[],description:`**INTERNAL FUNCTION - DO NOT USE**`,internalOnly:!0})}function T(e){let{registerFunction:t}=e;t({name:`asset`,callback:`doc_only`,alias:[],description:`Displays additional asset A as appropriate element type.

Usage:: {{asset::assetName}}`}),t({name:`emotion`,callback:`doc_only`,alias:[],description:`Displays emotion image A as image element.

Usage:: {{emotion::emotionName}}`}),t({name:`audio`,callback:`doc_only`,alias:[],description:`Displays audio asset A as audio element.

Usage:: {{audio::audioName}}`}),t({name:`bg`,callback:`doc_only`,alias:[],description:`Displays background image A as background image element.

Usage:: {{bg::backgroundName}}`}),t({name:`bgm`,callback:`doc_only`,alias:[],description:`Inserts background music control element.

Usage:: {{bgm::musicName}}`}),t({name:`video`,callback:`doc_only`,alias:[],description:`Displays video asset A as video element.

Usage:: {{video::videoName}}`}),t({name:`video-img`,callback:`doc_only`,alias:[],description:`Displays video asset A as image-like element.

Usage:: {{video-img::videoName}}`}),t({name:`image`,callback:`doc_only`,alias:[],description:`Displays image asset A as image element.

Usage:: {{image::imageName}}`}),t({name:`img`,callback:`doc_only`,alias:[],description:`Displays A as unstyled image element.

Usage:: {{img::imageName}}`}),t({name:`path`,callback:`doc_only`,alias:[`raw`],description:`Returns additional asset A's path data.

Usage:: {{path::assetName}}`}),t({name:`inlay`,callback:`doc_only`,alias:[],description:`Displays unstyled inlay asset A, which doesn't inserts at model request.

Usage:: {{inlay::inlayName}}`}),t({name:`inlayed`,callback:`doc_only`,alias:[],description:`Displays styled inlay asset A, which doesn't inserts at model request.

Usage:: {{inlayed::inlayName}}`}),t({name:`inlayeddata`,callback:`doc_only`,alias:[],description:`Displays styled inlay asset A, which inserts at model request.

Usage:: {{inlayeddata::inlayName}}`}),t({name:`source`,callback:`doc_only`,alias:[],description:`Returns the source URL of user or character's profile. argument must be "user" or "char".

Usage:: {{source::user}} or {{source::char}}`}),t({name:`#if`,callback:`doc_only`,alias:[],description:`Conditional statement for CBS. 1 and "true" are truty, and otherwise false.

Usage:: {{#if condition}}...{{/if}}.`,deprecated:{message:`Due to limitations of adding operators, #if is deprecated and replaced with #when. Use #when instead.`,replacement:`#when`}}),t({name:`#if_pure`,callback:`doc_only`,alias:[],description:`Conditional statement for CBS, which has keep whitespace handling. 1 and "true" are truty, and otherwise false.

Usage:: {{#if_pure condition}}...{{/if_pure}}`,deprecated:{message:`Due to limitations of adding operators, #if_pure is deprecated and replaced with #when with keep operator. Use #when::keep::condition instead.`,replacement:`#when`}}),t({name:`#when`,callback:`doc_only`,alias:[],description:`Conditional statement for CBS. 1 and "true" are truty, and otherwise false.

It can add operators to condition:

Basic operators:
{{#when::A::and::B}}...{{/when}} - checks if both conditions are true.
{{#when::A::or::B}}...{{/when}} - checks if at least one condition is true.
{{#when::A::is::B}}...{{/when}} - checks if A is equal to B.
{{#when::A::isnot::B}}...{{/when}} - checks if A is not equal to B.
{{#when::A::>::B}}...{{/when}} - checks if A is greater than B.
{{#when::A::<::B}}...{{/when}} - checks if A is less than B.
{{#when::A::>=::B}}...{{/when}} - checks if A is greater than or equal to B.
{{#when::A::<=::B}}...{{/when}} - checks if A is less than or equal to B.
{{#when::not::A}}...{{/when}} - negates condition, so it will be true if A is false.

Advanced operators:
{{#when::keep::A}}...{{/when}} - keeps whitespace inside the block without trimming.
{{#when::legacy::A}}...{{/when}} - legacy whitespace handling, so it will handle like deprecated #if.
{{#when::var::A}}...{{/when}} - checks if variable A is truthy.
{{#when::A::vis::B}}...{{/when}} - checks if variable A is equal to literal B.
{{#when::A::visnot::B}}...{{/when}} - checks if variable A is not equal to literal B.
{{#when::toggle::togglename}}...{{/when}} - checks if toggle is enabled.
{{#when::A::tis::B}}...{{/when}} - checks if toggle A is equal to literal B.
{{#when::A::tisnot::B}}...{{/when}} - checks if toggle A is not equal to literal B.

operators can be combined like:
{{#when::keep::not::condition}}...{{/when}}
{{#when::keep::condition1::and::condition2}}...{{/when}}

You can use whitespace instead of "::" if there is no operators, like:
{{#when condition}}...{{/when}}

Usage:: {{#when condition}}...{{/when}} or {{#when::not::condition}}...{{/when}}
`}),t({name:`:else`,callback:`doc_only`,alias:[],description:`Else statement for CBS. Must be used inside {{#when}}. if {{#when}} is multiline, :else must be on line without additional string. if {{#when}} is used with operator 'legacy', it will not work.

Usage:: {{#when condition}}...{{:else}}...{{/when}} or {{#when::not::condition}}...{{:else}}...{{/when}}`}),t({name:`#pure`,callback:`doc_only`,alias:[],description:`displays content without any CBS processing. Useful for displaying raw HTML or other content without parsing.

Usage:: {{#puredisplay}}...{{/puredisplay}}`,deprecated:{message:`Due to reparsing issue, #pure is deprecated and replaced with #puredisplay. Use #puredisplay instead.`,replacement:`#puredisplay`}}),t({name:`#puredisplay`,callback:`doc_only`,alias:[],description:`displays content without any CBS processing. Useful for displaying raw HTML or other content without parsing.

Usage:: {{#puredisplay}}...{{/puredisplay}}`}),t({name:`#escape`,callback:`doc_only`,alias:[],description:`Escapes curly braces and parentheses, treating content as literal text. Useful for displaying CBS syntax without evaluation.

Operators:
{{#escape::keep}} - keeps whitespace inside the block without trimming.

Usage:: {{#escape}}...{{/escape}}`}),t({name:`#each`,callback:`doc_only`,alias:[`:each`],description:`Iterates over an array.

Operators:
{{#each::keep A as V}} - keeps whitespace inside the block without trimming.

Usage:: {{#each A as V}} ... {{slot::V}} ... {{/each}}`}),t({name:`slot`,callback:`doc_only`,alias:[],description:`Used in various CBS functions to access specific slots or properties.

Usage:: {{slot::propertyName}} or {{slot}}, depending on context.`}),t({name:`position`,callback:`doc_only`,alias:[],description:`Defines the position which can be used in various features such as @@position <positionName> decorator.

Usage:: {{position::positionName}}`})}var E={registerFunction:()=>{throw Error(`registerFunction not implemented`)},getDatabase:()=>{throw Error(`getDatabase not implemented`)},getUserName:()=>`placeholder_user`,getPersonaPrompt:()=>`placeholder_persona`,risuChatParser:e=>e,makeArray:e=>JSON.stringify(e),safeStructuredClone:e=>JSON.parse(JSON.stringify(e)),parseArray:e=>{try{return JSON.parse(e)}catch{return[]}},parseDict:e=>{try{return JSON.parse(e)}catch{return{}}},getChatVar:()=>``,setChatVar:()=>{},getGlobalChatVar:()=>``,calcString:()=>0,dateTimeFormat:(e,t)=>(t?new Date(t*1e3):new Date).toISOString(),getModules:()=>[],getModuleLorebooks:()=>[],pickHashRand:()=>Math.random(),getSelectedCharID:()=>0,getSelectedChatIndex:e=>e?.chatPage??0,callInternalFunction:e=>``,isNodeServer:!1,isMobile:!1,appVer:`0.0.0`,getModelInfo:()=>({id:`placeholder`,name:`Placeholder Model`,shortName:`Placeholder`,internalID:`placeholder`,format:0,provider:0,tokenizer:0})};`a`.split(`::`);function D(e){s(e),c(e),l(e),u(e),d(e),f(e),p(e),m(e),h(e),g(e),_(e),v(e),y(e),b(e),x(e),S(e),C(e),w(e),T(e)}export{D as n,E as t};