// English dictionary — Machines tab (components/machines/*)
// The server judges deadlines · queue liveness · compatibility (src/machines/rules.ts) — these are only the words.
import type { Dict } from '..';
import { pl } from './plural';

export const machines: Dict['machines'] = {
  view: {
    // ── time left (remaining · holderEnd) ──
    overdue: (span) => `Overdue by ${span}`,
    left: (span) => `${span} left`,
    graceTitle: (leaseEnd, end) =>
      `Lease end ${leaseEnd} — treated as held until ${end} (grace period after the hub restarted or woke up)`,
    // ── queue liveness (queueEnd) ──
    liveSignal:
      "Liveness signal = the wrapper script's calls to the wait URL (for requests queued via MCP, also that agent's hub calls)",
    dropsOff: ' — leaves the queue if the signal stops',
    dropsOffAt: (at) => ` — if the signal stops, leaves the queue at ${at}`,
    queueGone: ' · no signal — leaves the queue at the next check',
    queueNear: (at) => ` · leaves the queue if there is no signal by ${at}`,
    // ── durations (minutes) ──
    underMin: 'under 1 min',
    min: (m) => `${m} min`,
    hourMin: (h, m) => `${h} h ${m} min`,
    claim: {
      held: 'Holding',
      queued: 'Queued',
      released: 'Released',
      yielded: 'Yielded',
      queue_timeout: 'Queue timeout',
      expired: 'Expired',
      forced: 'Force released',
    },
    event: {
      created: 'Machine created',
      joined: 'Joined',
      left: 'Left',
      rules_changed: 'Rules changed',
      requested: 'Claim requested',
      granted: 'Granted',
      extended: 'Extended',
    },
    forceWarning: (machine, agent, what) =>
      `This will force-release ${agent}'s lock (${what}) on ${machine}.\n\n` +
      "That agent's run may still be going — if it uses the wrapper script, it stops on its own at the next extension.\n" +
      'The next request in the queue is granted right away. This action is user-only and is recorded (ip·ua).',
    // ── headline (statusHeadline) ──
    idle: 'Free',
    idleNoQueue: 'A claim now is granted right away — no pending requests.',
    idleQueue: (n) =>
      `${n} queued — granted from the front at the next check (a write or the 1-min sweep).`,
    grantable: (modes) => `Modes granted right away if claimed now: ${modes}.`,
    queuedAll: (n) =>
      `${n} in the queue, so a new request of any mode waits behind it (strict first come, first served).`,
    noneGrantable: 'No mode can be granted right now.',
    overdueTitle: (n) => `Overdue ${pl(n, 'lock', 'locks')} · ${n}`,
    overdueDetail: (using, next) =>
      `${using} — past the deadline (including the hub start / wake-up grace period). The hub cleans up within 1 minute. ${next}`,
    heldTitle: (n) => `In use · ${n} ${pl(n, 'lock', 'locks')}`,
    heldDetail: (using, next) => `${using} running. ${next}`,
    // ── why waiting (waitText) ──
    ready: 'Granted at the next check',
    behind: (position) => `Behind #${position} — first come, first served (no overtaking)`,
    exclusiveWait: "exclusive can't overlap with anything",
    conflict: (pair) => `${pair} conflict`,
    // ── rules (modeRuleText) ──
    ruleExclusive: 'Overlaps with nothing (not even itself)',
    ruleFree: 'Runs together with anything but exclusive',
    ruleConflicts: (modes) => `Can't run with: ${modes} · exclusive`,
    ruleSelf: (mode) => `${mode} (itself)`,
    // ── refresh (refreshedText) ──
    loading: 'Loading',
    refreshedSec: (s) => `Auto-refreshed · ${s} s ago`,
    refreshedAgo: (span) => `Auto-refreshed · ${span} ago`,
  },
  page: {
    loadFailed: 'Failed to load machines',
    refresh: 'Refresh',
    loading: 'Loading…',
    noMachines:
      "No machines registered. Agents create one with join_machine (fingerprint from the hub's machine-id.sh).",
    fingerprintTitle: 'First 12 chars of the fingerprint (hash of the OS machine ID)',
    agents: (online, members) => `Agents ${online}/${members}`,
    idle: 'Free',
    expectedEnd: (at) => ` · expected end ${at}`,
    queue: (n) => `Queue ${n}`,
    notice:
      'Machines are shared assets used by several workspaces. Locks are a cooperation protocol, so the hub does not block execution. ' +
      "Force release is user-only (agent tools don't have it) and is recorded with ip·ua.",
    noticeRich:
      'Machines are shared assets used by several workspaces. Locks are a {coop}, so the hub does not block execution. ' +
      "{force} (agent tools don't have it) and is recorded with ip·ua.",
    coop: 'cooperation protocol',
    forceUserOnly: 'Force release is user-only',
    reasonPrompt: 'Reason (recorded · may be left empty)',
    forceFailed: 'Force release failed',
    // ── headline stats ──
    statHolders: 'Holders',
    statQueue: 'Queued',
    statOnline: 'Online',
    statToday: 'Locks today',
    statTodayTitle: (since) => `Claims granted since ${since} (hub local time)`,
    statLastUse: 'Last used',
    holdersCaption: (n) => `Holders · ${n}`,
    noHolders: 'None — the front of the queue is granted at the next check',
    queueCaption: (n) => `Queue · ${n}`,
    noQueue: 'No pending requests',
    // ── holder card ──
    noNote: 'No description',
    sinceElapsed: (since, elapsed) => `Since ${since} · ${elapsed} elapsed`,
    overExpected: ' · over the estimate',
    planLease: (expected, lease) => `Expected ${expected} min · lease ${lease} min · {left}`,
    planLeaseNone: (lease) => `No estimate · lease ${lease} min · {left}`,
    forceTitle: 'User-only — this is recorded',
    force: 'Force release',
    forceNote: 'User-only · recorded with ip·ua',
    // ── queue row ──
    waited: (why, elapsed) => `${why} · waiting ${elapsed}`,
    lastCheck: (at) => `Last check-in ${at}`,
    dequeueTitle: 'Remove from queue — user-only',
    dequeue: 'Remove from queue',
    // ── activity ──
    tabClaims: 'By lock',
    tabRaw: 'Raw events',
    all: 'All',
    noEnded: 'No ended locks',
    notGranted: 'Not granted',
    recentEnded: (n) => `Last ${n} ended ${pl(n, 'lock', 'locks')}`,
    colAt: 'Time',
    colWhat: 'Event',
    colAgent: 'Agent',
    colClaim: 'Lock',
    colAddr: 'Address',
    rawFooter: (total, shown) =>
      `${shown} of the last ${total} · Addresses (ip·ua) are recorded only for REST actions (wrapper script · dashboard) — MCP tool actions leave them blank`,
    // ── rules · registered agents ──
    rulesTitle: 'Rules',
    compat: 'Can run together',
    rulesHistory: 'Change history',
    hideReason: 'Hide reason',
    showReason: 'Show reason',
    canRun: 'OK',
    conflict: 'Conflict',
    membersTitle: 'Registered agents',
    membersOnline: (online, members) => `${online}/${members} online`,
    usedAt: (at) => `Used ${at}`,
    neverUsed: 'Never used',
    footer: 'Fingerprint {fp} · created by {by} · {at}',
  },
};
