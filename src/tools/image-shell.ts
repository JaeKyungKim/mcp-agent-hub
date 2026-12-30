// Shell lines that carry a picture between an agent's machine and the hub — the bytes never go through a tool.
import { filesConfig, restBase } from '../files/store';

/** The hub's REST address as this connection reaches it */
export const baseOf = (extra: { requestInfo?: { url?: URL } } | undefined): string => restBase(filesConfig(), extra?.requestInfo?.url);

/** `curl` with the device's token, as a shell line. The token goes in on stdin, not on the command line (other processes can read that). */
export function curlLine(flags: string, args: string, base: string): string {
  const ca = base.startsWith('https') ? '--cacert "$NODE_EXTRA_CA_CERTS" ' : '';
  return `printf 'Authorization: Bearer %s' "$(cat ~/.claude/hub-script-token)" | curl ${flags} ${ca}-H @- ${args}`;
}

/** Puts a picture in the hub and answers its image_id. No -f: when the hub refuses, its reason is in the body. */
export const uploadLine = (base: string): string => curlLine('-sS', `-H 'Content-Type: image/png' --data-binary @shot.png "${base}/images"`, base);
