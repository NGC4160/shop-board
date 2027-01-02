/** Finds the one-time code in an invite link someone pasted. Empty when there is none. */
export function inviteFromPaste(text: string): string {
  const match = /\/tech\/invite\/?\?(?:[^\s#]*&)?token=([A-Za-z0-9_-]+)/.exec(text);
  return match?.[1] ?? "";
}

/** Where to go after signing in. Only paths on this site are followed. */
export function afterSignIn(next: string | null | undefined): string {
  return next && /^\/(?![/\\])/.test(next) ? next : "/tech";
}
