/**
 * Who may open Planning and suggestions. ADVICE_ACCESS lists user IDs, or emails
 * the sign-in provider has verified. Empty means nobody: access is never assumed.
 */
export function adviceAllowed(
  list: string | undefined,
  user: { id: string; email: string; emailVerified: boolean },
): boolean {
  const entries = (list ?? "").split(/[\s,]+/).filter(Boolean);
  // Sign-up does not prove an email address, so an unverified one grants nothing.
  return entries.some(
    (entry) =>
      entry === user.id || (user.emailVerified && entry.toLowerCase() === user.email.toLowerCase()),
  );
}
