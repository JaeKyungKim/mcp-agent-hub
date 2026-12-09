// /help/login 영어 판(다국어 1단계 · Accept-Language 가 영어를 고를 때 · 한국어 판 = ./help-login.ts 가 정본).
// 머리(CSP · no-store) · 모양 · 명령 줄은 한국어 판과 같은 것을 받는다(help-login.ts 가 만들어 넘긴다 — 이 파일은 글만).
// 대시보드 이름은 영어 대시보드의 이름(Devices · Pending requests · [Extend] …)으로 부른다.
import type { LoginMode } from './mode';
import { RESET } from './reset-command';
import { TLS_CMD } from '../util/tls-command';

interface Commands {
  bash: string;
  powershell: string;
}

export interface HelpLoginEnInput {
  mode: LoginMode;
  apiPort: number;
  fingerprint: string | null;
  oauth: Commands;
  pair: Commands;
  off: Commands;
  check: Commands;
}

export function helpLoginHtmlEn(
  o: HelpLoginEnInput,
  /** bridge = 1 절 데스크톱 채팅 줄이 부르는 대시보드 줄 이름(알려진 다리 표 한 곳 · help-login.ts HELP_BRIDGE · 11-14 후속 ③) */
  k: { style: string; esc: (s: string) => string; setupCodeFile: string; bridge: { name: string; en: string } },
): string {
  const esc = k.esc;
  const cmd = (c: Commands) =>
    `<p class="k">macOS · Linux · Git Bash</p><pre>${esc(c.bash)}</pre><p class="k">Windows PowerShell</p><pre>${esc(c.powershell)}</pre>`;
  const modeNote =
    o.mode === 'off'
      ? '<p class="warn">This hub only accepts connections from this PC (HUB_HOST is loopback) — MCP sign-in is not used. The guide below is for a hub open on the LAN.</p>'
      : o.mode === 'https_required'
        ? `<p class="warn">This hub is not on HTTPS yet — sign-in and pairing start after you create a certificate on the hub PC (${TLS_CMD.cmd}).</p>`
        : '';
  const fp = o.fingerprint ? esc(o.fingerprint) : '(the hub does not know its certificate yet)';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>MCP sign-in guide — MCP Agent Hub</title>
${k.style}</head><body>
<h1>MCP sign-in guide</h1>
${modeNote}
<p>A machine that uses hub tools (Claude Code) connects in one of two ways — <b>MCP sign-in</b> (machines with a browser) · <b>a paired device token</b> (machines without a screen). This hub (HTTPS · with an account) <b>does not accept connections without a sign-in</b> (human login 2a-3 — 401 · its response body and "Blocked connection" on the dashboard notice board say what to do). <b>Claude Code does not need the setup script again</b> — on that machine run <code>/mcp</code> → this hub (default name <code>mcp-agent-hub</code>) → Authenticate (desktop app Code tab: [Connect] on the connection screen) → sign in to the hub in the browser · [Allow] (if it does not connect: setup script <code>--check</code>). Agents cannot sign in — a person does it on that machine.</p>

<h2>1. Which machine is this?</h2>
<table>
<tr><th>Machine</th><th>Path</th></tr>
<tr><td>The desktop app (Code tab) runs on this machine</td><td>[Connect] on the connection screen (or <code>/mcp</code> → Authenticate) → the approval page in this machine's browser → [Allow] → "Open app" (only a machine without the certificate yet runs the setup script from section 2 once first)</td></tr>
<tr><td>Terminal <code>claude</code> (CLI)</td><td><code>/mcp</code> → this hub → Authenticate → approve in the browser (only a machine without the certificate yet runs the setup script from section 2 once first)</td></tr>
<tr><td>A server without a screen · a machine used over the desktop app's SSH</td><td><b>Pairing</b> in section 3 — one command + one [Allow] on the dashboard</td></tr>
<tr><td>Desktop chat · local agent mode (mcp-remote)</td><td>When the hub answers 401, the bridge opens the sign-in by itself (no sign-in header needed) — fully quit the app from the tray and restart it → on the first hub connection, the approval page in this machine's browser → [Allow] (both share one sign-in · a "${esc(k.bridge.en)}" row in the dashboard's Devices tab · self-reported name ${esc(k.bridge.name)})</td></tr>
<tr><td>Ops scripts on the hub PC</td><td>The ops token in the key folder (<code>ops-token.txt</code>) — nothing to do</td></tr>
</table>

<h2>2. Moving to MCP sign-in (machines with a browser)</h2>
<p>Put the certificate in place and make the browser trust the hub certificate (it also adds the header <code>X-Hub-Auth: oauth</code> — after 2a-3 a 401 opens the sign-in without it · having it is the same):</p>
${cmd(o.oauth)}
<p>On the approval page: ① sign in with the same account as the dashboard (ID · password · 6-digit code from the authenticator app) ② in a <b>browser the hub has not seen before</b>, a two-digit number appears — on an already approved device (another browser · phone), open the dashboard → Devices → Pending requests, enter that number and [Allow] (6-digit code again) · if there is no approved browser at all, enter the first-device code written in <b>the hub PC key folder's <code>device-code.txt</code></b> ③ [Allow].</p>
<p>To remove only the sign-in header (<code>--oauth-off</code> — this hub still needs a sign-in · Claude Code asks to sign in by itself when it gets 401):</p>
${cmd(o.off)}

<h2>3. Pairing (machines without a screen)</h2>
${cmd(o.pair)}
<p>A large two-digit number appears in the terminal → on an approved device, open the dashboard → Devices → Pending requests, enter that number in "Pairing · name" and [Allow] (6-digit code again) → that machine receives a device token once (30 days · bound to that machine's address · the token is not in the settings file but in <code>~/.claude/mcphub-device-token</code> · read by the header helper). From 7 days before it ends, the dashboard warns you and you can extend it by 30 days (the token stays the same).</p>
<p><code>claude</code> does not have to be on that machine's PATH (e.g. a desktop app SSH remote) — the script looks for it (<code>~/.local/bin</code> · the newest <code>~/.claude/remote/ccd-cli</code> version, etc.) and, if there is none, writes only that entry of <code>~/.claude.json</code> itself. If it cannot write that file, it stops <b>before</b> asking the hub (exit 5 · so no token is wasted). On a desktop app SSH remote, open a new session afterwards — the remote Claude Code process stays even when the app is reopened.</p>
<p><b>When an agent does it</b> (a person asks it to connect this machine to the hub · that machine's Claude Code) — a shell tool sees the output only after the command ends, so it is split in two: ① <code>bash setup-hub-tls.sh --pair-start</code> (Windows <code>-PairStart</code>) — prints the number and ends at once → the "👉 Tell the user:" line goes to the person as is ② when the person says it is allowed, <code>bash setup-hub-tls.sh --pair-finish</code> (<code>-PairFinish</code>) — receives the token and writes the settings → the final "👉 Tell the user:" line (how to restart) goes to the person as is. Allowing (dashboard of an approved device · number · 6-digit code) and restarting are done by the person · if it is cut off, running <code>--pair-finish</code> again within 10 minutes continues. (A script downloaded with the commands on this page prints in English · <code>HUB_SCRIPT_LANG=ko</code> switches it to Korean.)</p>

<h2>4. How long it lasts</h2>
<ul>
<li>MCP sign-in = <b>continues while in use</b> — ends after <b>24 hours</b> without a tool call (it survives the night) · at most until <b>04:00 on day 14 of the sign-in</b> (the cap) · renewals within that happen automatically. When it ends, sign in again on that machine with <code>/mcp</code> (the 6-digit code is required again even if the dashboard sign-in is still alive).</li>
<li>Dashboard Devices → each MCP sign-in row shows the time left · <b>[Extend]</b> (6-digit code again) = resets the idle clock to now (cannot pass the cap) · <b>[Disconnect]</b> = closes that machine's session immediately. You are notified from 1 hour before the end.</li>
<li>The dashboard itself = ends after 1 hour without user activity · at most 24 hours — the header shows the time left, and 5 minutes before the end a window to extend or sign out appears.</li>
<li>Paired device token = 30 days · extendable · refused from a different address (pair again if the network changes).</li>
<li>Revoking it in the dashboard's Devices tab disconnects that machine's session immediately.</li>
</ul>

<h2>5. If the browser warns about the hub certificate</h2>
<p><code>--trust-browser</code> (<code>-TrustBrowser</code>) from section 2 adds the hub CA to the operating system's trust store (Windows · macOS shows a confirmation dialog · Linux when NSS <code>certutil</code> is available · Firefox uses its own store — Settings → Certificates → Import). ⚠️ This CA does not restrict IP addresses — its name constraints cover only the hub name (DNS), so whoever holds the hub CA key (<code>mcphub-tls/ca.key</code> on the hub PC) can issue a certificate for any IP address.</p>
<p>If you must click past the warning, compare the <b>SHA-256 fingerprint of the issuer (CA)</b> in the browser's certificate viewer with the value you checked on the hub PC. Value announced by the hub (this page came over the same connection): <code>${fp}</code></p>

<h2>6. Troubleshooting</h2>
<ul>
<li><b>"The hub does not know this machine's MCP registration"</b> (invalid_client) — the hub was reinstalled or its DB was rolled back. On that machine, add the hub MCP server again under a new name (<code>claude mcp remove</code> → setup script), or delete this hub's entry in <code>~/.claude/.credentials.json</code>, then <code>/mcp</code> → sign in.</li>
<li><b>Hub tools disappeared as "needs authentication" · failed</b> — <code>/mcp</code> → this hub → Authenticate. On machines without a screen, pair again.</li>
<li><b>Connection error at <code>localhost:&lt;port&gt;</code> after [Allow]</b> — the Claude Code that started the sign-in stopped waiting in the meantime (when the number approval took long · the hub accepts for up to 10 minutes but Claude Code waits less). On that machine, run <code>/mcp</code> → Authenticate again — the browser approval remains, so it goes through without a number. If the error happens because the browser is on another machine, use the paste alternative below.</li>
<li><b>Pairing exits with 7</b> = refused (wrong number · refused on the dashboard · a different address from the request) · <b>exit 8</b> = 10-minute timeout · the hub restarted → start over.</li>
<li>Check how things are set up (changes nothing):</li>
</ul>
${cmd(o.check)}
<p><b>Paste alternative</b> (when you cannot use pairing): in that machine's terminal, <code>claude</code> → <code>/mcp</code> → Authenticate → open the approval address printed a few seconds later <b>in a browser on another machine</b> and approve → paste the <b>full address</b> of the error page (the callback goes to localhost on the browser's machine) into the terminal's <code>URL &gt;</code> prompt. Make the terminal wide and the font small (the address of about 330 characters must fit on one line — it gets cut if it wraps).</p>

<h2>7. Scripts (calling the hub from a shell)</h2>
<ul>
<li>When the agent in a signed-in Claude Code session calls the tool <code>issue_script_token</code>, it gets a <b>one-time pickup command</b> (10 minutes · only on the machine that received the ticket) → running that command puts the token in <code>~/.claude/hub-script-token</code> (readable only by this user). The token itself never appears in tool responses or the conversation.</li>
<li><b>Devices attached to several hubs</b> (hubs added with the setup script): the token of a hub added later goes to its own place <code>~/.claude/mcphub-ca.d/&lt;label&gt;.script-token</code> (label = first 8 characters of that hub's CA fingerprint · paired-device token = <code>&lt;label&gt;.device-token</code>) — the real place is the <code>saved</code> line the pickup command prints · the hub's recommended <code>wait-inbox.sh</code> · <code>run-on-machine.sh</code> pick it by themselves, and scripts you write yourself read that place. The first hub (and a device with only one hub) keeps the place above.</li>
<li>Scripts call <code>/mcp</code> · the machine lock REST API · image upload with the header <code>Authorization: Bearer $(cat ~/.claude/hub-script-token)</code>. The hub's recommended <code>run-on-machine.sh</code> reads that file by itself. <b>Without a token: 401</b> (2a-3 — the body says what to do) · waiting for messages <code>GET /agents/&lt;ID&gt;/inbox</code> · machine status reads need the same header too (stage 3 · the hub's recommended <code>wait-inbox.sh</code> sends that file by itself once downloaded again).</li>
<li>The token <b>ends together with</b> that machine's MCP sign-in (section 4 — 24 hours idle · at most until early morning of day 14 · tool calls from scripts also keep the sign-in alive) — if a script gets 401 after you sign in again, the agent calls the tool once more. Getting a new token ends the old one.</li>
<li>Revoke = dashboard Devices → under the MCP sign-in row, the script token's revoke button (6-digit code again) — sessions opened with that token close immediately (that machine's sign-in stays).</li>
</ul>

<h2 id="phone">8. If you change or lose your phone (authenticator app)</h2>
<p>The 6-digit code comes from the authenticator app on your phone. There is no web page for changing only the authenticator app, and there are no recovery codes — these are the three ways:</p>
<ul>
<li><b>You still have the old phone</b> — move the account to the new phone with the authenticator app's transfer feature (export · backup). The hub's secret stays the same, so there is nothing to do on the hub. Delete it from the old phone afterwards.</li>
<li><b>Lost, or cannot transfer</b> — reset <b>at the hub PC</b>: in ${RESET.folderEn}, run the <code>&lt;ID&gt;</code> line below (<code>--list</code> if you do not know the ID) → in the hub PC's browser, open <code>https://localhost:${o.apiPort}/setup</code> → the one-time code in the key folder's <code>${k.setupCodeFile}</code> · a new password · scan the new QR code with the new phone. Meanwhile the dashboard and new MCP sign-ins are blocked; existing MCP sign-ins and paired devices keep working.</li>
<li><b>You suspect both the password and the phone leaked</b> — add <code>--all</code>: it also ends MCP sign-ins · script tokens · paired device tokens · approved browsers (sign in and pair again on each machine · the next MCP sign-in starts with the first-device code).</li>
</ul>
<pre>${RESET.cmd} --list
${RESET.cmd} &lt;ID&gt;
${RESET.cmd} &lt;ID&gt; --all</pre>
<p class="k">A lost phone alone cannot sign in (the password is also needed). If you cannot get to the hub PC, wait until you are back — existing MCP sign-ins keep working until they end (section 4 — while in use · at most until early morning of day 14).</p>
</body></html>`;
}
