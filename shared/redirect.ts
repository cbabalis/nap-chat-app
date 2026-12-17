/**
 * Only same-origin paths may be followed after sign-in (SEC-08): one leading "/", no "//", and no
 * backslash or control character, which browsers normalise into "//".
 */
export function safeRedirect(value: string | null | undefined): string {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return "/";
  // eslint-disable-next-line no-control-regex
  if (/[\\\u0000-\u001f]/.test(value)) return "/";
  return value;
}
