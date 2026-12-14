import { DelayedError, Queue, Worker } from "bullmq";
import { redisConnection } from "../lib/queues";
import { replyWorkersEnabled, runReplyJob, type ReplyJob } from "../lib/reply-guy";

const name = "reply-guy-queue";
let queue: Queue<ReplyJob> | undefined;
let worker: Worker<ReplyJob> | undefined;

export async function enqueueReply(data: ReplyJob) {
  if (!replyWorkersEnabled()) return;
  if (!queue) {
    queue = new Queue<ReplyJob>(name, { connection: { ...redisConnection(), maxRetriesPerRequest: 1 } });
    queue.on("error", () => console.error("[Reply Guy] Could not connect to the queue."));
  }
  await queue.add("reply", data, {
    jobId: "reply-" + data.incomingLogId,
    attempts: 1,
    removeOnComplete: { age: 86400 },
    removeOnFail: { age: 604800 },
  });
}

export function startReplyWorker() {
  if (!replyWorkersEnabled() || worker) return worker;
  worker = new Worker<ReplyJob>(
    name,
    async (job, token) => {
      let result;
      try {
        result = await runReplyJob(job.data);
      } catch {
        // Provider exceptions may contain message content or account details.
        throw new Error("Automatic reply failed. Review the thread before sending manually.");
      }
      if (result === "delay") {
        await job.moveToDelayed(Date.now() + 60_000, token);
        throw new DelayedError();
      }
    },
    { connection: redisConnection(), maxStalledCount: 0 },
  );
  worker.on("error", () => console.error("[Reply Guy] Worker connection failed."));
  worker.on("failed", (job) => console.error("[Reply Guy] Job failed.", job?.id));
  return worker;
}

export async function closeReplyWorker() {
  await worker?.close();
  await queue?.close();
  worker = undefined;
  queue = undefined;
}
