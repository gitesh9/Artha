/**
 * Who is using the app, for route guards. `verified` is true only when the server answered.
 * The cached identity is used when the server cannot be reached at all, never when it answers
 * with "signed out" or an error. It never authorizes a server read or write, and the device
 * passphrase is still required to open local data.
 */
export async function sessionUser<T>(
  server: () => Promise<T | null>,
  cached: () => Promise<T | null>,
  online: boolean,
): Promise<{ user: T | null; verified: boolean }> {
  if (!online) return { user: await cached().catch(() => null), verified: false };
  try {
    return { user: await server(), verified: true };
  } catch (error) {
    // fetch rejects with TypeError when no response arrived (weak signal, captive network).
    if (!(error instanceof TypeError)) throw error;
    const user = await cached().catch(() => null);
    if (!user) throw error;
    return { user, verified: false };
  }
}
