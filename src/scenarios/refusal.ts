// A "no" from this folder's functions. The dashboard's REST answers with `status` and { error, message }, a tool with error, message and `extra`
// (in snake_case).
export interface Refusal {
  ok: false;
  status: number;
  /** a stable code in snake_case */
  error: string;
  message: string;
  extra?: Record<string, unknown>;
}

export const no = (status: number, error: string, message: string, extra?: Record<string, unknown>): Refusal => ({ ok: false, status, error, message, ...(extra ? { extra } : {}) });
