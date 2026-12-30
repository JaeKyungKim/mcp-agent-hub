// Scenarios tab — class strings that more than one of its files uses. Buttons and tags are those of the Kanban tab (kanbanStyle.ts).
import { FRAME_FOCUS } from '../../frame/frameStyle';

/** A few choices joined into one control, and one of them */
export const segments = 'flex rounded-md border border-control-line divide-x divide-control-line overflow-clip';
export const segment = (on: boolean): string =>
  `inline-flex items-center min-h-11 px-4 text-sm whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed ${on ? 'bg-frame-raised text-frame-strong font-semibold' : 'text-frame-secondary hover:text-frame-strong'} ${FRAME_FOCUS}`;
