# Reply Guy

Reply Guy can send email without human review. Enable it only for conversations you have permission to process through Anthropic. The provider receives the subject, message body and your reply instructions. Quoted history can be part of the body. Keep secrets out of the instructions.

## Set up

1. Follow the [web setup guide](README.md) for PostgreSQL, credential encryption, Redis and background workers. Connect a mailbox with IMAP and SMTP. The demo cannot send replies.
2. In **Reply Guy**, enter your Anthropic API key, business context and instructions. Describe which requests need human review. The [Messages API](https://platform.claude.com/docs/en/cli-sdks-libraries/sdks/typescript) uses `claude-haiku-5-5` unless you set `ANTHROPIC_MODEL`. Confirm the chosen model is [available to your account](https://platform.claude.com/docs/en/models/overview).
3. Turn on **Automatic replies** and save. Workers must be enabled for messages to be processed. Saving new settings cancels pending replies created under earlier settings.

## How a reply is handled

- [IMAP sync](src/worker/imap-listener.ts) matches the sender to a previously contacted campaign lead and records the incoming message. [Eligibility checks](src/lib/reply-guy.ts) skip common automated mail, list messages, opt-out requests, suppressed contacts, stale conversations and AI replies within the five-minute cooldown. Header and text checks are heuristics. Review the inbox for requests that need a human response.
- A [BullMQ job](src/worker/reply-guy-queue.ts) stores the incoming log ID and a fingerprint. A valid schedule and an active campaign are required. Outside the sending window, the worker defers generation and checks again after a minute.
- The worker ignores incomplete, empty and refused responses. It rechecks eligibility after generation. [Delivery](src/lib/send-reply.ts) uses the original mailbox, checks its quota, reserves a unique delivery for that incoming message and records a successful send as `AI_REPLY`.

## Verify or troubleshoot

Run `npx tsx --test tests/reply-guy.test.ts` from `web/`. The test uses an isolated database, mocked Anthropic responses and loopback SMTP. It requires no live provider key. To include BullMQ, set `TEST_REDIS_PORT` to a dedicated local test Redis port. That check uses database 14 and requires an empty reply queue.

For missing replies, check your campaign window, mailbox connection, worker settings and the `[Reply Guy]` worker logs. Review a failed or pending delivery against the mailbox’s Sent folder before responding manually. An interrupted SMTP exchange may have delivered the message even when the application could not confirm it. The worker does not retry ambiguous sends.
