# darkzBOX web app

[Product tour](../README.md) · [Isolated demo](../README.md#try-the-demo) · [Automatic replies](REPLY_GUY_IMPLEMENTATION.md) · [Python discovery](../scraper/README.md)

The persistent app runs a single workspace with one administrator. Run these commands from `web/`. Use Node.js 22 or 24, npm, PostgreSQL and Redis. The included development Compose file runs the databases on loopback. For a walkthrough with fictional data, use `npm run demo`.

## Start a fresh workspace

1. Run `npm ci`. Copy [.env.example](.env.example) to `.env` if you do not already have one.
2. Set `ADMIN_USERNAME` and a unique `ADMIN_PASSWORD`. Generate two independent values with the following command, once for `NEXTAUTH_SECRET` and again for `DATA_ENCRYPTION_KEY`.

   ```sh
   node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
   ```

3. Start the development databases and apply the migrations. Skip the first command if you configured existing services.

   ```sh
   docker compose up -d --wait
   npm run db:setup
   npm run dev
   ```

4. Sign in at [localhost:3000](http://localhost:3000). Open **Settings → Add mailbox** to verify SMTP and IMAP. Keep workers off until you have reviewed the recipients, consent, suppression list and schedule.

The setup command creates one empty workspace if needed. It verifies encrypted fields and upgrades older credentials in one transaction. **Back up the encryption key separately from the database.** Losing that key makes the stored passwords and tokens unreadable. The session secret signs tracking links. Changing it also invalidates existing sessions and signed links.

## Upgrade an existing installation

Stop the old web app, workers and Python Sender. Back up PostgreSQL and Redis and test the restore offline. Retain the existing database, volume names and session secret. Set the admin credentials and encryption key, and start with `WORKERS_ENABLED=false`.

- **Prisma migration history present.** Check `npx prisma migrate status`. If the three January migrations are recorded and only the new delivery migration is pending, run `npm run db:setup`.
- **Older installation created with `prisma db push`.** Check `npx prisma migrate diff --from-schema-datasource prisma/schema.prisma --to-schema-datamodel prisma/schema.prisma --script` on a restored copy. Compare the column and index changes with the [delivery migration](prisma/migrations/20261213000100_delivery/migration.sql). If the database already matches all three January migrations and has no migration history, record that [baseline](https://www.prisma.io/docs/orm/prisma-migrate/workflows/baselining) once.

  ```sh
  npx prisma migrate resolve --applied 20260113022917_add_ab_testing_variants
  npx prisma migrate resolve --applied 20260113023754_add_blocklist
  npx prisma migrate resolve --applied 20260113024754_add_sender_feature
  npm run db:setup
  ```

- **Other differences, duplicate mailbox addresses or multiple workspaces.** Reconcile those records on the restored copy first. Avoid resets and forced schema pushes. For a failed delivery migration, confirm the transaction rolled back before marking that migration rolled back with Prisma and retrying.

The upgrade normalizes mailbox addresses, pauses active sequences and disables Reply Guy. It stops unfinished legacy Sender runs that lack a reliable recipient snapshot. Check provider history before creating replacements. Review old schedules, held messages and queued work before explicitly restarting. To roll back, restore the pre-upgrade backup and matching app version together with workers off. Check what was accepted by the mail provider since the backup before resuming.

## Deployment

For a Node server, set the production environment, run `npm run db:setup`, then `npm run build` and `npm start`. Use one worker-enabled process. Run behind a trusted HTTPS reverse proxy with restricted administrative access. Keep only the exact authentication callbacks and signed tracking paths public where required.

For [production Compose](docker-compose.prod.yml), configure `DOMAIN_NAME` as a hostname, route DNS and ports 80/443 to the host, and supply a URL-safe `POSTGRES_PASSWORD`. Existing volumes require the existing password. Use the same Compose project name to reuse the right volumes. Review the checkout and back up data before running the following commands on the deployment host.

```sh
docker compose -f docker-compose.prod.yml config --quiet
sh deploy.sh
```

The script builds the selected checkout, stops the project’s app and waits for service health. The setup container runs migrations and verifies the workspace before the app starts. Caddy handles public HTTPS. The web image runs as a non-root user and includes the standalone server, Prisma runtime, static files and search presets. The script leaves Git, other projects and named volumes alone.

Verify `GET /api/health` returns `200 ok`, then sign in. A `503` means configuration, workspace, database schema or required Redis access failed a readiness check. The endpoint does not test third-party credentials. Review `docker compose -f docker-compose.prod.yml logs setup app` if startup fails. Monitor queue backlog, paused campaigns and mailbox sync failures. Never post raw logs or environment files publicly.

### Configuration

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection URL. Compose supplies its own internal URL. |
| `REDIS_HOST`, `REDIS_PORT`, `REDIS_DB` | Private Redis service for BullMQ. Defaults to `127.0.0.1:6379`, database 0. Keep persistence on and use a no-eviction policy. |
| `NEXTAUTH_URL` | Exact browser origin. Production Compose derives it from `DOMAIN_NAME`. Use HTTPS outside loopback. |
| `NEXTAUTH_SECRET`, `DATA_ENCRYPTION_KEY` | Independent session/signature secret and 32-byte base64 data key. |
| `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `ADMIN_EMAIL` | Required sign-in pair and optional profile email. |
| `WORKERS_ENABLED` | Only `true` enables campaign mail, one-time Sender, automatic mailbox polling and queued AI replies. Manual replies, sync, mailbox verification and search can still use providers when workers are off. |
| `TRACKING_ENABLED` | Only `true` adds signed click and open URLs to new campaign mail and inbox replies. Obtain appropriate permission before enabling. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Optional [Google web OAuth](https://developers.google.com/identity/protocols/oauth2/web-server). Register `<NEXTAUTH_URL>/api/auth/callback/google` and configure consent for [Gmail mail access](https://developers.google.com/workspace/gmail/imap/xoauth2-protocol). Connect as the signed-in administrator. |
| `ANTHROPIC_MODEL` | Optional account-specific model override. Set the API key separately in Reply Guy. |
| `FIRECRAWL_API_KEY`, `PUPPETEER_EXECUTABLE_PATH` | Optional [Firecrawl search](https://docs.firecrawl.dev/api-reference/endpoint/search) key or path to sandboxed Chrome for browser discovery. Local search needs a working browser sandbox. A challenge or provider refusal stops the search. |

## Operational limits

- **Campaigns.** Saving a draft never launches it. Launch records due work in PostgreSQL. A five-second poll puts up to 200 due leads per pass into BullMQ. Pausing stops new claims. An in-flight delivery can finish. Scheduled follow-ups stay with the same mailbox, have a minimum one-minute gap and respect the campaign time zone. Once launched, step order and delays are fixed to preserve progress.
- **Sending.** Campaigns, inbox replies and automation reserve a shared UTC daily allowance per mailbox before SMTP. Attempts count even when acceptance is uncertain. The app holds uncertain sends for provider review instead of risking automatic duplicates. Review the affected campaign before resuming. Disconnecting a mailbox clears credentials and keeps its history. Add the same address to reconnect.
- **Inbox.** IMAP reads Inbox and the detected Sent folder without changing read flags. New folders start with seven days, then use UID checkpoints. The app matches contacts previously mailed through the same campaign mailbox. Ambiguous replies may require manual review in the provider inbox. Check for offline messages older than seven days after reconnecting.
- **Suppression.** Explicit opt-outs in the subject or first nonblank line of a human reply and explicit SMTP bad-mailbox rejections ([5.1.1](https://www.rfc-editor.org/rfc/rfc3463)) stop future sends across the workspace. Review other opt-outs, delivery notices and delayed bounces manually. Block addresses in **Blocklist**. Sender-only contacts need an independently monitored reply mailbox.
- **Tracking.** Off by default. Each signed pixel and distinct signed link counts once per message. Mail clients can block images or prefetch links. A recorded event does not prove a human read the email. Unsigned legacy redirects are rejected. Disabling tracking stops collection while previously signed destinations still redirect with the original signing secret.
- **Sender.** Uses a separate SMTP account and daily allowance. Starting a run snapshots copy and addresses. Each attempt rechecks group membership and suppressions. An interrupted attempt is held for review. Sender logs are separate from campaign analytics. The legacy Python poller is retired.
- **Personal data.** The app encrypts saved mailbox passwords, OAuth tokens, Sender passwords and Anthropic keys. Contact data, message text and provider metadata remain readable to database operators. Protect backups, Redis and administrative access. Reply Guy can share messages with Anthropic and send automatic replies. Read the [automation guide](REPLY_GUY_IMPLEMENTATION.md) before enabling it.

## Verify a release

Run `npm run build`, `npm run typecheck` and `npm test`. The default suite uses disposable PostgreSQL-compatible databases and loopback protocol fixtures. To include the real queue and browser checks, provide **dedicated disposable** services on `127.0.0.1` and installed Chrome. Use these environment variables in the same terminal.

```dotenv
TEST_POSTGRES_URL=postgresql://postgres:integration@127.0.0.1:5432/postgres
TEST_REDIS_PORT=6379
```

Run `npm test` again, then `npm run test:e2e`. The [browser test](scripts/e2e.ts) creates and drops its own PostgreSQL schema, uses Redis database 15 and starts a production server on a random local port. The optional reply worker test uses Redis database 14. No provider account is needed. The [CI workflow](../.github/workflows/integrations.yml) also exercises the Python worker transport and production containers.

Before enabling real delivery, verify DNS and HTTPS, sign in, connect a dedicated mailbox, and test a single authorized recipient. Confirm receipt, reply threading, opt-out handling and any optional provider accounts. Check the provider’s sent folder as well as the application logs. Keep automatic replies disabled until you have reviewed the prompt and tested the connected account.
