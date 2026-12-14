// Only the local launcher supplies both URLs. A stray flag must never expose a live DB.
export const demo =
  process.env.NODE_ENV === "development" &&
  process.env.DARKZBOX_DEMO === "1" &&
  process.env.DARKZBOX_DEMO_URL === process.env.DATABASE_URL &&
  /^postgresql:\/\/postgres@127\.0\.0\.1:\d+\/postgres\?connection_limit=1&sslmode=disable&pgbouncer=true$/.test(
    process.env.DATABASE_URL ?? "",
  );
