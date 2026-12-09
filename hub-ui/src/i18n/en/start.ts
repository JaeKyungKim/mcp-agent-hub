// English dictionary — Get started checklist (start/* · 12-01). Short: one line per step plus an optional hint line.
// Commands, tool names and menu names (Flow · Reports) stay as they are — people type them.
import type { Dict } from '..';
import { pl } from './plural';

export const start: Dict['start'] = {
  button: 'Get started',
  buttonTitle: 'Get started — the first five steps',
  title: 'Get started',
  intro: "Five steps to start using the hub. Finished steps check themselves from the hub's data.",
  progress: (done, total) => `${done} of ${total} steps done`,
  ready: 'All set',
  readyBody:
    'You finished all five steps. This window will not open by itself again — reopen it any time with "Get started" in the top bar.',
  later: 'Later',
  close: 'Close',
  closeLabel: 'Close Get started',
  state: { done: 'done', todo: 'to do', skipped: 'skipped', unknown: 'checking' },
  unknownNote: 'No data from the hub yet.',
  copy: 'Copy',
  copied: 'Copied',
  copyFail: 'Could not copy — select the text and copy it yourself',
  again: 'Show again',
  steps: {
    account: {
      title: 'First account and sign-in',
      done: (login) => `Signed in as ${login}`,
      setup: 'Create the first account. Until it exists, anyone on the LAN can use this hub.',
      setupSub: 'It opens only in a browser on the hub PC · the one-time code is in setup-code.txt in the key folder.',
      setupOpen: 'Create account',
      https: 'The hub is open to the LAN but HTTPS is off, so sign-in cannot be turned on.',
      httpsSub: 'On the hub PC, create certificates with {cmd} and restart the hub.',
      off: 'This hub only accepts this PC, so there is no sign-in.',
      offSub: 'It listens on 127.0.0.1 (the HUB_HOST default), so other PCs cannot reach it.',
    },
    thisPc: {
      title: 'Connect Claude Code on this PC',
      done: 'Claude Code is connected to the hub.',
      login: 'Open Claude Code on this PC and choose /mcp → mcp-agent-hub → Authenticate.',
      loginSub: 'Sign in with your hub account in the browser and allow the request — this step then checks itself.',
      off: 'Open Claude Code on this PC and check that /mcp shows mcp-agent-hub as connected.',
      offSub: 'This step checks itself once Claude Code connects.',
    },
    otherPc: {
      title: 'Connect another PC',
      lead: 'Paste this into PowerShell on that PC.',
      shToggle: 'macOS · Linux · Git Bash',
      shLead: 'Paste this into a terminal.',
      sub: 'Compare the CA fingerprint the script prints with the one on the hub PC, then restart Claude Code on that PC and choose /mcp → Authenticate.',
      hostPlaceholder: '<hub-address>',
      hostHint: "Open this dashboard at the hub PC's LAN address (for example https://192.0.2.10:5173) to fill in the address.",
      https: 'Turn on HTTPS in step 1 first — the command needs it.',
      done: 'Another PC is connected to the hub.',
      more: 'Connect more PCs',
      off: 'This install only accepts this PC — this step is skipped.',
      skip: 'Only this PC — skip',
      skipped: 'Skipped — using this PC only.',
      unskip: 'Undo',
    },
    agent: {
      title: 'Register your first agent',
      lead: 'Paste this into Claude Code.',
      sub: 'Change the workspace and project names if you like — agents in the same workspace message each other.',
      prompt:
        'Register yourself on MCP Agent Hub: call register_agent with workspace "my-team", project "my-app" and laptop "pc1", then tell me the agent ID you got.',
      done: (n) => `${n} ${pl(n, 'agent', 'agents')} registered.`,
    },
    first: {
      title: 'First message or report',
      lead: 'Have an agent send a message (send_message) or post a report (register_report).',
      sub: 'Conversations show up on Flow, reports on the Reports tab.',
      done: 'The hub has its first message or report.',
      open: (name) => `Open ${name}`,
    },
  },
};
