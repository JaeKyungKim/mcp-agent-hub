// The folder with the sign-in keys (src/auth/key-folder.ts): limited to the hub's own user at every start — by SID, with the tools of
// Windows. These are caught on Windows only.
import type { MutationBundle } from './types';

const KF = 'src/auth/key-folder.ts';

export default {
  about: "The key folder is for the hub's user only",
  tests: ['test/key-folder.test.ts'],
  mutations: [
    {
      id: 'KF1',
      name: 'the user is named with USERDOMAIN again',
      edits: [{ file: KF, from: '`*${await ownSid()}:(OI)(CI)F`', to: '`${env.USERDOMAIN}\\\\${process.env.USERNAME}:(OI)(CI)F`' }],
      expect: [/whatever USERDOMAIN says/],
    },
    {
      id: 'KF2',
      name: 'the tools are looked up in PATH',
      edits: [{ file: KF, from: "path.join(process.env.SystemRoot || 'C:\\\\Windows', 'System32', exe)", to: 'exe' }],
      expect: [/not what PATH finds first/],
    },
    {
      id: 'KF3',
      name: 'the permissions of the folder above stay',
      edits: [{ file: KF, from: "[dir, '/inheritance:r', '/grant:r',", to: "[dir, '/grant:r'," }],
      expect: [/whatever USERDOMAIN says/, /not what PATH finds first/],
    },
  ],
} satisfies MutationBundle;
