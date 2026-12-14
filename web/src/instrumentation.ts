export async function register() {
  if (
    process.env.NEXT_RUNTIME !== "nodejs" ||
    process.env.NEXT_PHASE === "phase-production-build" ||
    process.env.DARKZBOX_DEMO === "1"
  )
    return;
  if (process.env.TRACKING_ENABLED === "true") (await import("./lib/tracking")).trackingOrigin();
  if (process.env.WORKERS_ENABLED !== "true") return;
  (await import("./lib/secrets")).dataKey();
  if (
    !process.env.DATABASE_URL ||
    !process.env.ADMIN_USERNAME ||
    !process.env.ADMIN_PASSWORD ||
    !process.env.NEXTAUTH_URL ||
    !process.env.NEXTAUTH_SECRET
  )
    throw new Error("Incomplete worker configuration.");

  const state = globalThis as typeof globalThis & { darkzboxWorkers?: boolean };
  if (state.darkzboxWorkers) return;
  const { startCampaignWorker } = await import("./worker/campaign-queue");
  const { startReplyWorker } = await import("./worker/reply-guy-queue");
  const { startSenderWorker } = await import("./worker/sender");
  const { syncUnibox } = await import("./worker/imap-listener");
  startCampaignWorker();
  startReplyWorker();
  startSenderWorker();
  state.darkzboxWorkers = true;
  let syncing = false;
  setInterval(async () => {
    if (syncing) return;
    syncing = true;
    try {
      await syncUnibox();
    } catch {
      console.error("[Sync] Mailbox sync failed. Check connection settings.");
    } finally {
      syncing = false;
    }
  }, 60_000);
}
