export function isTrustedRendererNavigation(
  currentUrl: string,
  nextUrl: string,
) {
  try {
    const current = new URL(currentUrl);
    const next = new URL(nextUrl);

    if (current.protocol === "file:" || next.protocol === "file:") {
      return (
        current.protocol === "file:" &&
        next.protocol === "file:" &&
        current.pathname === next.pathname
      );
    }

    return current.origin === next.origin;
  } catch {
    return false;
  }
}
