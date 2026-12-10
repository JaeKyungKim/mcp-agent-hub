// Language of what a command on the hub PC prints (audit #3780 M3 · Q2) — scripts/auth-reset.ts here; init.sh and the Linux
// install navigator (scripts/package/install-hub.sh) follow the same order in bash:
//   --lang › HUB_SCRIPT_LANG › HUB_LANG (the hub's language — .env via scripts/use-hub-env.ts, or the install package's .env)
//   › locale (the first of LC_ALL · LC_MESSAGES · LANG that is set: starting with "ko" = Korean, anything else = English).
// The hub's own text (logs, tool descriptions) does not use this — that is HUB_LANG alone (src/i18n/lang.ts).
import type { HubLang } from './lang';

const known = (v: string | undefined): HubLang | undefined => {
  const l = (v ?? '').trim().toLowerCase();
  return l === 'ko' || l === 'en' ? l : undefined;
};

/** The language for this run · null = `--lang` was given but is neither ko nor en (usage error) */
export function pickScriptLang(arg: string | undefined, env: NodeJS.ProcessEnv = process.env): HubLang | null {
  if (arg !== undefined) return known(arg) ?? null;
  const locale = env.LC_ALL || env.LC_MESSAGES || env.LANG || '';
  return known(env.HUB_SCRIPT_LANG) ?? known(env.HUB_LANG) ?? (locale.startsWith('ko') ? 'ko' : 'en');
}

/** `--lang ko|en` or `--lang=ko|en` taken out of the arguments — the rest keeps its order · lang = undefined when absent */
export function takeLangArg(argv: readonly string[]): { lang: string | undefined; rest: string[] } {
  let lang: string | undefined;
  const rest: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--lang') lang = argv[++i] ?? '';
    else if (a.startsWith('--lang=')) lang = a.slice('--lang='.length);
    else rest.push(a);
  }
  return { lang, rest };
}
