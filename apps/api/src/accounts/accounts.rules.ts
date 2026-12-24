/** Rules of user accounts, kept apart from the database so they can be tested. */
export type AccountInput = { name?: string; email?: string; roles?: string[]; active?: boolean };

/** Returns what is wrong with the account, or null. */
export function accountProblem(input: AccountInput, knownRoles: string[]): string | null {
  if (!input.name?.trim()) return 'Enter the name';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email || '')) return 'Enter a valid email address';
  if (!input.roles?.length) return 'Choose at least one department';
  const unknown = input.roles.filter((r) => !knownRoles.includes(r));
  return unknown.length ? `Unknown department: ${unknown.join(', ')}` : null;
}

/** An administrator must not lock themself or the whole company out. */
export function lockoutProblem(p: { self: boolean; wasAdmin: boolean; staysAdmin: boolean; otherAdmins: number }): string | null {
  if (!p.wasAdmin || p.staysAdmin) return null;
  if (p.self) return 'You cannot remove your own administrator access';
  return p.otherAdmins < 1 ? 'This is the last active administrator' : null;
}

export function passwordProblem(password: string): string | null {
  if (password.length < 8) return 'The password needs at least 8 characters';
  if (Buffer.byteLength(password) > 72) return 'The password is too long';
  return /^(.)\1+$/.test(password) || /^(password|changeme|12345678)/i.test(password) ? 'This password is too easy to guess' : null;
}
