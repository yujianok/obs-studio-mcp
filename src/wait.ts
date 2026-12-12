// OBS accepts a removal before every list it feeds has caught up, so a removal
// only reports success once the thing is really gone from the listing.
export async function waitUntil(
  check: () => Promise<boolean>,
  timeoutMs = 2000,
  intervalMs = 50,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;

  for (;;) {
    if (await check()) {
      return true;
    }
    if (Date.now() >= deadline) {
      return false;
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}
