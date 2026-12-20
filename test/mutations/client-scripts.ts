// Client scripts the hub hands out (audit #3780 bundle 4) — setup-hub-tls.sh / .ps1 · run-on-machine.sh · wait-inbox.sh.
// Guards: ps1 exits 3 when the hub is unreachable (Windows PowerShell 5.1) · without python3 · node an existing user entry
// is never removed · HUP · QUIT stop the command and release · the CA check covers every certificate of a bundle (sh and
// ps1) · 426 ends wait-inbox at once with 1 · by-hand add-json lines carry no header values · settings.json with a BOM.
// The desktop-config mode and symlink checks are POSIX only — bundle client-scripts-posix (run it in WSL or Linux).
// Run: npm run mutate -- client-scripts (the setup-hub-tls test file is long — about two minutes a mutation)
import type { MutationBundle } from './types';

const SH = 'src/agent-scripts/setup-hub-tls.sh';
const PS = 'src/agent-scripts/setup-hub-tls.ps1';
const T_SETUP = ['test/setup-hub-tls.test.ts'];

export default {
  about: 'client scripts — ps1 unreachable = 3 · no JSON tool keeps the entry · HUP/QUIT stop + release · CA check per certificate · 426 = 1 · no header values in by-hand lines · BOM settings',
  tests: T_SETUP,
  mutations: [
    // M12
    {
      id: 'CS1',
      name: 'ps1: the CA download runs under Stop again (5.1 ends with 1, not 3, when the hub is unreachable)',
      edits: [
        {
          file: PS,
          from: "  $ErrorActionPreference = 'Continue'\n  & curl.exe -fsS -m 15 \"$HttpBase/tls/ca.pem\" -o $tmp 2>$null",
          to: '  & curl.exe -fsS -m 15 "$HttpBase/tls/ca.pem" -o $tmp 2>$null',
        },
      ],
      expect: [/^㉕ PowerShell 판 — 허브에 못 닿으면 3/],
    },
    // Windows PowerShell refuses valid JSON with keys that differ only by case (~/.claude.json with D:/x and d:/x)
    {
      id: 'CS1b',
      name: 'ps1: no second parser when ConvertFrom-Json refuses the file',
      edits: [{ file: PS, from: '  try { return (ConvertFrom-Json -InputObject $text) } catch { $why = $_ }', to: '  return (ConvertFrom-Json -InputObject $text)' }],
      expect: [/^㉗ PowerShell version — folders that differ only by case/, /^㉗-b FromJson/],
    },
    {
      id: 'CS1c',
      name: 'ps1: an entry in a file it could not read is replaced',
      edits: [{ file: PS, from: '    } elseif ($cjBad) {', to: '    } elseif ($false) {' }],
      expect: [/^㉘ PowerShell version — a ~\/\.claude\.json it cannot read is left alone/],
    },
    // M13
    {
      id: 'CS2',
      name: 'sh: without python3 · node, remove + add the entry again (its headers · oauth are lost)',
      edits: [{ file: SH, from: 'else nojson_cli; fi', to: 'else user_plain || plain_failed; fi' }],
      expect: [/^⑳ python3 · node 없이 claude CLI 만/],
    },
    {
      id: 'CS3',
      name: 'sh: without python3 · node, an entry already at this address is reported as left over (5)',
      edits: [{ file: SH, from: 'if [ "$url" = "$MCP_URL" ] && printf', to: 'if false && printf' }],
      expect: [/^⑳ python3 · node 없이 claude CLI 만/],
    },
    // M14
    {
      id: 'CS4',
      name: 'run-on-machine: no HUP trap (terminal closed — the command runs on without the lock)',
      edits: [{ file: 'src/agent-scripts/run-on-machine.sh', from: "trap 'on_signal 129' HUP\n", to: '' }],
      tests: ['test/machine-scripts.test.ts'],
      expect: [/^⭐ HUP\(터미널/],
    },
    {
      id: 'CS5',
      name: 'run-on-machine: no QUIT trap',
      edits: [{ file: 'src/agent-scripts/run-on-machine.sh', from: "trap 'on_signal 131' QUIT\n", to: '' }],
      tests: ['test/machine-scripts.test.ts'],
      expect: [/^⭐ QUIT\(터미널/],
    },
    // C2-7
    {
      id: 'CS6',
      name: 'ps1 HasCa looks at the first certificate of the bundle only',
      edits: [{ file: PS, from: '    $want = @(PemBodies $caPem)\n', to: '    $want = @(PemBodies $caPem | Select-Object -First 1)\n' }],
      expect: [/^㉔ PowerShell 판 — HasCa/],
    },
    {
      id: 'CS7',
      name: 'sh has_ca stops at the first certificate that is there',
      edits: [{ file: SH, from: 'case "$have" in *"$b"*) ;; *) return 1 ;; esac', to: 'case "$have" in *"$b"*) return 0 ;; *) return 1 ;; esac' }],
      expect: [/^㉖ bash 판 has_ca/],
    },
    // C2-10
    {
      id: 'CS8',
      name: 'wait-inbox counts 426 as a transient failure again (20 tries, then 3)',
      edits: [{ file: 'src/agent-scripts/wait-inbox.sh', from: '    426)\n', to: '    426999)\n' }],
      tests: ['test/agent-scripts.test.ts'],
      expect: [/^426\(HTTPS 허브를 http 주소로\)/],
    },
    // C2-11
    {
      id: 'CS9',
      name: 'sh prints the by-hand add-json line with the header values',
      edits: [{ file: SH, from: `      *'"headers"'* | *'"oauth"'*)\n`, to: `      *'"never-matches"'*)\n` }],
      expect: [/^㉒ 손으로 넣을 add-json 줄에 머리 값을 찍지 않는다/],
    },
    {
      id: 'CS10',
      name: 'ps1 prints the by-hand add-json line with the header values',
      edits: [{ file: PS, from: `  if ($json -match '"headers"|"oauth"') {`, to: `  if ($json -match '"never-matches"') {` }],
      expect: [/^㉔ PowerShell 판 — HasCa/],
    },
    {
      id: 'CS11',
      name: 'sh (python) merges settings.json without the BOM-aware read',
      edits: [{ file: SH, from: 'd=json.load(open(p,encoding="utf-8-sig")) if os.path.exists(p) else {}', to: 'd=json.load(open(p,encoding="utf-8")) if os.path.exists(p) else {}' }],
      expect: [/^㉑ settings\.json 에 UTF-8 BOM/],
    },
    {
      id: 'CS12',
      name: 'sh (node) merges settings.json without stripping the BOM',
      edits: [{ file: SH, from: '{d=JSON.parse(fs.readFileSync(p,"utf8").replace(/^\\uFEFF/,""));}', to: '{d=JSON.parse(fs.readFileSync(p,"utf8"));}' }],
      expect: [/^㉑ settings\.json 에 UTF-8 BOM/],
    },
  ],
} satisfies MutationBundle;
