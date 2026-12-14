export const CAMPAIGN_QUEUE_NAME = "campaign-email-queue";
export function redisConnection() {
  return {
    host: process.env.REDIS_HOST || "127.0.0.1",
    port: Number(process.env.REDIS_PORT || 6379),
    db: Number(process.env.REDIS_DB || 0),
    connectTimeout: 5000,
  };
}
