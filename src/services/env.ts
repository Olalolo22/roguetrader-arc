/**
 * Read a setting on the server (process.env.NAME) or in the browser
 * (import.meta.env.VITE_NAME). Written without the `process` global so the
 * same modules type-check in the Vite app build.
 *
 * Browser values are listed literally so Vite can inline them at build time.
 */
const BROWSER: Record<string, string | undefined> = (() => {
  try {
    return {
      CALL_LEDGER_ADDRESS: import.meta.env.VITE_CALL_LEDGER_ADDRESS,
      MORSE_PUBLICATION_ID: import.meta.env.VITE_MORSE_PUBLICATION_ID,
      ARC_RPC_URL: import.meta.env.VITE_ARC_RPC_URL,
      MORSE_NETWORK: import.meta.env.VITE_MORSE_NETWORK
    };
  } catch {
    return {}; // Node: import.meta.env doesn't exist
  }
})();

export function readEnv(name: string): string | undefined {
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  const v = (proc?.env?.[name] ?? BROWSER[name])?.trim();
  return v ? v : undefined;
}
