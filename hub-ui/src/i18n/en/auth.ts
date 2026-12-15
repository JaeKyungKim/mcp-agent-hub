// English dictionary — sign-in · session clock · notice band (auth/*)
import type { Dict } from '..';
import { pl } from './plural';

export const auth: Dict['auth'] = {
  gate: {
    httpsTitle: 'HTTPS required',
    httpsBody:
      'Sign-in is on for this hub, but it is not served over HTTPS, so you cannot sign in. Create a certificate on the hub PC ({cmd}) and restart the hub.',
    loginFailed: 'Could not sign in',
    title: 'MCP Agent Hub — Sign in',
    hint: 'ID · password · 6-digit code from your authenticator app',
    signIn: 'Sign in',
    password: 'Password',
    code: '6-digit code',
    checking: 'Checking…',
    phoneHelp: 'Changed or lost your phone (authenticator app)? Reset it on the hub PC — {link}',
    phoneHelpLink: 'guide section 8',
    stepUpWrong: 'Incorrect code',
    stepUpLabel: 'Re-enter code',
    stepUpTitle: 'High-impact action',
    stepUpBody: 'Enter the 6-digit code from your authenticator app again (valid for 5 minutes).',
    cancel: 'Cancel',
    confirm: 'Confirm',
    accountTitle: 'Your sign-ins · revoke them in the Devices tab',
    account: 'Account',
    signOut: 'Sign out',
    checkingHub: 'Checking hub…',
  },
  band: {
    openDevices: 'Open Devices',
  },
  sessions: {
    loadFail: 'Could not load sign-ins',
    revokeFail: 'Could not revoke',
    title: 'Dashboard sign-ins (this account)',
    sub: 'One per browser · a revoked browser must sign in again · revoking asks for the 6-digit code again',
    unknownBrowser: '(unknown browser)',
    thisBrowser: 'This browser',
    timeLeft: 'Time left',
    kSignedIn: 'Signed in',
    kLast: 'Last used',
    kIdleEnd: 'Idle timeout',
    kCap: 'Cap',
    revoke: 'Revoke',
    none: 'None',
  },
  countdown: {
    clockAria: (left: string) => `Sign-in time left ${left}`,
    clock: (left: string) => `Sign-in ${left}`,
    dialog: 'Signing out soon',
    ended: 'Your sign-in has ended',
    soon: 'You will be signed out soon',
    endedBody: 'Checking with the hub, then going to the sign-in screen…',
    signOutNow: 'Sign out now',
    extending: 'Extending…',
    extend: 'Extend',
    close: 'Close',
  },
  setup: {
    httpsBody:
      'No sign-in account yet — this hub is not served over HTTPS, so you cannot register. Create a certificate on the hub PC ({cmd}) and restart the hub.',
    noAccount:
      'No sign-in account yet — until one is registered, anyone can use this dashboard without signing in.',
    open: 'Open registration',
    hubPcOnly: "Opens only in the hub PC's browser",
  },
  client: {
    unreachable: 'Cannot reach the hub',
    logoutFailed: 'Could not sign out — you are still signed in. Try again in a moment',
  },
  clock: {
    ended: 'Ended',
    days: (d: number, h: number) => `${d} d ${h} h`,
    hours: (h: number, mm: string) => `${h} h ${mm} min`,
    titleIdle:
      'Dashboard sign-in time left — signs out after 1 hour with no human activity (click · key · scroll) · activity extends it automatically (at most 24 hours per sign-in)',
    titleAbsolute:
      'Dashboard sign-in time left — the 24-hour sign-in limit is reached · sign in again when it ends',
    warnIdle:
      'No human activity for a while, so you will be signed out soon. Press [Extend] to keep working.',
    warnAbsolute:
      'The 24-hour sign-in limit is reached, so you will be signed out soon — extending will not change that. Sign in again when it ends.',
  },
  waiting: {
    title: 'MCP sign-in approval request',
    body: (n: number) =>
      `${n} ${pl(n, 'request', 'requests')} waiting for approval (new browser · pairing) — Dashboard → Devices tab`,
    noticesTitle: 'Hub notice',
    noticesBody: (n: number) =>
      `${n} open hub ${pl(n, 'notice', 'notices')} — Dashboard → Devices tab notice board`,
  },
};
