// Length matters more than tricks, so the rules are few and plain.
const COMMON = ['password', 'passw0rd', '123456789', 'qwertyuiop', 'abcdefghij', 'changethis', 'letmein', 'welcome1', 'iloveyou', 'university'];

/** Returns a plain-language problem with the password, or null when it is acceptable. */
export function passwordProblem(next: string, email?: string, current?: string): string | null {
  if (next.length < 10) return 'Use at least 10 characters.';
  if (next.length > 72) return 'Use at most 72 characters.';
  if (current !== undefined && next === current) return 'Choose a password different from your current one.';
  if (/^(.)\1+$/.test(next)) return 'A password made of one repeated character is too easy to guess.';
  const lower = next.toLowerCase();
  if (COMMON.some((c) => lower.includes(c))) return 'That password is too common. Choose something less predictable.';
  // Any word of four or more letters from the email name (ngozi.okafor -> ngozi, okafor).
  const words = (email ?? '').split('@')[0].toLowerCase().split(/[^a-z]+/).filter((w) => w.length >= 4);
  if (words.some((w) => lower.includes(w))) return 'Do not use your name or email in your password.';
  return null;
}
