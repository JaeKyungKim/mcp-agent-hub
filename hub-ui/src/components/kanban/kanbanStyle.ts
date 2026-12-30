// Kanban tab — class strings shared by the board list, the board and the card panel. Colours are the frame tokens (index.css):
// amber = what a person has to do, accent = the current place and the keyboard focus. The one filled amber button is the decision.
import { FRAME_FOCUS } from '../../frame/frameStyle';

export const API = '/api';
const btn = `inline-flex items-center justify-center gap-2 rounded min-h-11 text-sm whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed ${FRAME_FOCUS}`;
export const btnLine = `${btn} px-4 font-semibold border border-control-line bg-frame-raised text-frame-primary hover:border-frame-muted hover:text-frame-strong`;
export const btnQuiet = `${btn} px-3 font-medium text-frame-secondary hover:bg-frame-raised hover:text-frame-strong`;
export const btnMain = `${btn} px-4 font-semibold bg-blue-600 text-white hover:bg-blue-500`;
export const btnDecide = `${btn} px-4 font-bold bg-amber-500 text-black hover:bg-amber-400`;

const input = `rounded-md border border-control-line bg-frame-base text-frame-primary placeholder:text-frame-muted ${FRAME_FOCUS}`;
export const field = `${input} w-full px-3 py-2 text-[15px] leading-6`;
export const searchField = `${input} w-full h-11 pl-10 pr-3 text-[15px]`;
export const selectField = `${input} h-11 px-3 text-[15px]`;

/** A row of choices that stays on top while the list scrolls · -mt-px = no hairline between it and the block above on a scaled screen */
export const stickyRow = 'sticky top-0 z-10 -mt-px flex gap-1.5 px-4 md:px-6 pt-[3px] pb-3.5 overflow-x-auto bg-frame-surface border-b border-frame-line';
/** The head of a workspace in a list of every workspace: a button as wide as its group. It stays below stickyRow while the group scrolls. */
export const groupHead = `group w-full min-h-11 flex items-center gap-2 text-left text-[15px] font-semibold text-frame-strong ${FRAME_FOCUS}`;
export const underStickyRow = 'sticky top-[61px]';
/** One choice of the row · hot = something in it waits for a person */
export function choice(on: boolean, hot: boolean): string {
  const line = on ? 'border-accent font-semibold' : hot ? 'border-notice-line' : 'border-frame-line hover:border-frame-muted';
  const fill = hot ? 'bg-notice-bg text-notice-text' : on ? 'bg-frame-raised text-frame-strong' : 'text-frame-secondary hover:text-frame-strong';
  return `flex-none inline-flex items-center gap-2 min-h-11 px-4 rounded border text-[15px] whitespace-nowrap ${line} ${fill} ${FRAME_FOCUS}`;
}

export const tag = 'px-2 rounded text-[13px] leading-[22px] font-normal whitespace-nowrap bg-frame-raised text-frame-secondary group-hover:bg-frame-line';
export const personTag = 'px-2 rounded text-[13px] leading-[22px] font-normal whitespace-nowrap bg-notice-bg text-notice-text';
/** What a card in review asks for (AskTag.tsx) — "approve" as a plain chip, "drop" as an amber outline: the words and the look differ */
const ask = 'px-2 rounded text-[13px] leading-[22px] font-semibold whitespace-nowrap border';
export const approveTag = `${ask} border-control-line bg-frame-raised text-frame-primary`;
export const dropTag = `${ask} border-notice-text text-notice-text`;

/** Colours of the progress bar's lanes (kanbanView.ts METER_LANES) */
export const LANE_BAR: Record<string, string> = {
  done: 'bg-success',
  review: 'bg-amber-500',
  doing: 'bg-frame-primary',
  todo: 'bg-frame-line',
};
