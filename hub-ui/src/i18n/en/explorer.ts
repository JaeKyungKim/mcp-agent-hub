// English dictionary — Explorer tab (components/explorer/*)
import type { Dict } from '..';
import { fmtNum } from '../format';
import { pl } from './plural';

export const explorer: Dict['explorer'] = {
  workspaces: {
    loadFail: 'Failed to load workspaces',
    loading: 'Loading…',
    empty: 'No workspaces registered.',
    noDescription: 'No description',
  },
  agents: {
    loadFail: 'Failed to load agents',
    loading: 'Loading…',
    empty: 'No agents registered.',
    roleTitle: (role) =>
      `Role: ${role} — handoffs and status reports are sent to and received by this role`,
    unreadTitle: (n) => `${n} received but unread (pending) ${pl(n, 'message', 'messages')}`,
    unread: (n) => `✉️ Unread ${n}`,
    activeTitle: (role, n) =>
      `${n} unacknowledged (active) ${pl(n, 'handoff', 'handoffs')} to role '${role}' — needs ack`,
    active: (n) => `📥 Unacked ${n}`,
    ackedTitle: (role, n) =>
      `${n} ${pl(n, 'handoff', 'handoffs')} acknowledged (ack) by role '${role}'`,
    acked: (n) => `✓ Acked ${n}`,
    onlineTitle: 'online — active within the last hour',
    offlineTitle: 'offline — no activity for over an hour (switched automatically)',
    typeDesc: {
      notify: 'notify — notice only (no reply needed)',
      question: 'question — a question (expects an answer)',
      answer: 'answer — an answer (reply to a question)',
      context: 'context — sharing material/context',
    },
    noMessagesTitle: 'This agent has not sent or received any messages yet',
    sentTitle: 'This agent sent the last message (↗ sent)',
    recvTitle: 'This agent received the last message (↙ recv)',
    typeTitle: (desc) => `Last message type — ${desc}`,
    pendingTitle: 'Not read by the recipient yet (pending)',
    readTitle: 'Read by the recipient (read)',
    repliedTitle: 'The recipient replied (replied)',
    statusTitle: (status) => `Recipient status: ${status}`,
  },
  detail: {
    convFail: 'Failed to load the conversation',
    recent: '· Latest',
    capTitle: (limit) => `Server limit: ${limit}`,
    cut: '(truncated)',
    liveTitle: 'Updates right away on hub change events · every 60 s even if events drop',
    loading: 'Loading…',
    noMessages: 'No messages exchanged.',
    noContext: 'No shared context.',
    noRole: 'This agent has no role, so it does not receive handoffs.',
    noEntries: 'No handoffs or status reports for role {role}.',
    foldTitle: (days, minRecent) =>
      `In progress · the last ${days} ${pl(days, 'day', 'days')} · the latest ${minRecent} stay expanded above`,
    foldHead: (since, n) => `Past records · ${fmtNum(n)} finished before ${since} · by month`,
    monthCount: (n) => `${n} ${pl(n, 'entry', 'entries')}`,
    monthLoading: 'Loading…',
    monthFail: 'Could not load this month',
    rawToggleTitle: 'Toggle rendered / raw',
    bodyLoading: 'Loading the body…',
    bodyFail: 'Could not load the body — close and open it again.',
  },
  items: {
    carried: (entry) => `← carried on from #${entry}`,
    turnTitle: "Whose turn it is — written by the author of the handoff (not the user's approval)",
    turnUser: "user's turn",
    turnReceiver: "receiver's turn",
    turnOther: (who) => `${who}'s turn`,
    now: (line) => `Now — ${line}`,
    ask: (line) => `To ask — ${line}`,
    closes: (ids) => `Closes — ${ids}`,
    changes: (previous, fresh, updated, same, closed) =>
      `${previous === null ? 'First handoff' : `Since handoff #${previous}`} — new ${fresh} · updated ${updated} · same ${same} · closed ${closed}`,
    missing: (n, ids) => ` · not carried on ${n} (${ids})`,
  },
  message: {
    collapse: '▲ Collapse',
    expand: '▼ Show more',
  },
};
