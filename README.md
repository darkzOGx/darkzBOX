<p align="center">
  <img src="web/src/app/icon.svg" alt="" width="64" height="64">
</p>
<h1 align="center">darkzBOX</h1>
<p align="center">A self-hosted workspace for planning email campaigns, organizing leads and handling replies.</p>
<p align="center">
  <a href="#try-the-demo">Try the demo</a> ·
  <a href="#workspace-tour">Workspace tour</a> ·
  <a href="#understand-the-numbers">Metrics</a> ·
  <a href="web/README.md">Self-hosting</a> ·
  <a href="scraper/README.md">Python tools</a>
</p>

![The darkzBOX dashboard with period comparisons, email activity and campaign results](docs/images/dashboard.png)

## Try the demo

Use Node.js 22 or 24 and npm. From the repository root, run the following commands.

```sh
cd web
npm ci
npm run demo
```

Open **[127.0.0.1:3000](http://127.0.0.1:3000)**. No Docker, Google account, API key or mail server is needed. If the port is busy, set `PORT` before starting the demo.

The demo runs the Next.js app against an in-memory PostgreSQL database populated with 60 days of fictional data. You can edit drafts, change campaign status, import samples, simulate replies and export reports. The launcher disables outbound mail, background workers, provider searches and account connections. **Use sample data only.** Stopping the process discards database changes. Reply drafts can remain in the current browser tab.

### A five-minute walkthrough

1. Choose **Last 7 days** and open the **Reply rate** card. Compare unique respondents with the previous week.
2. Press <kbd>Ctrl</kbd> + <kbd>K</kbd> or <kbd>⌘</kbd> + <kbd>K</kbd>, search for **SaaS founders** and open the campaign. Explore both versions of the first email.
3. Create a draft with [example-leads.csv](docs/example-leads.csv). Write a subject using `{{companyName}}`, then switch recipients in **Review** to see the substitutions.
4. Open **Unibox**, draft a reply and switch threads. Return to the first conversation and choose **Simulate reply**.
5. In **Analytics**, filter by campaign and download the daily data as a CSV.

For a persistent workspace, follow the [web setup guide](web/README.md). Existing installations should follow the [upgrade procedure](web/README.md#upgrade-an-existing-installation) before starting workers. It covers database migrations, credential encryption and paused legacy sends.

## Workspace tour

### Campaigns

The editor takes you through **Basics → Sequence → Schedule → Review**. Add a follow-up, set the delay in days, or split a step across two to four weighted variants. Each split must total 100%. The review uses the first spintax option for a repeatable preview.

| Write | Preview with the sample CSV |
| --- | --- |
| `Hi {{firstName}},` | Hi Avery, |
| `A quick question about {companyName}` | A quick question about Studio Oak |
| `{Hello\|Hi} {{lastName}}` | Hello Miller |

![The sequence editor showing variant weights, message fields and a follow-up step](docs/images/sequence.png)

**Saving a draft does not queue mail.** Open the saved campaign to check the messages, sending window, connected mailbox and remaining recipients. Starting or resuming requires a separate confirmation. The schedule uses the selected time zone and weekdays. After launch you can edit copy and the sending window. Step order and delays stay fixed so saved progress remains valid.

<details>
<summary>See the campaign overview and pre-launch checklist</summary>

![Campaign overview showing the two subject variants, schedule and readiness checklist](docs/images/campaign.png)

</details>

### Leads and blocklist

Add an individual contact or import a CSV into a draft. The importer accepts an email column anywhere in a header row, or email first in a headerless file. Optional fields are `firstName`, `lastName` and `companyName`. It also recognizes `company`. Quoted fields and embedded commas are supported.

```csv
email,firstName,lastName,companyName
avery@example.com,Avery,Miller,Studio Oak
jordan@example.org,Jordan,Chen,"Maple, Inc."
```

Review invalid and duplicate rows before import. The Leads screen skips blocked, bounced and unsubscribed addresses. Search and filter by campaign or status, then **Export CSV** to download all matching pages. Moving an eligible lead resets progress and can queue mail in an active campaign. Leads with replies or uncertain deliveries stay in their original campaign.

The blocklist matches whole email addresses. It applies to campaign sends, replies and one-time Sender attempts. A message already in progress can still go out.

### Unibox

Filter conversations by unread or resolved status. The notification bell opens unread threads directly. Insert a personalized template, save a reusable reply or return to a draft in the same tab. Resolving a conversation changes its lead status to `COMPLETED`. A new incoming reply can reopen it. Sync reads the mailbox without changing read flags. Clear unsubscribe commands suppress the address across the workspace.

![Unibox with an incoming question, reply editor and a draft saved in the current tab](docs/images/inbox.png)

### Other tools

| Area | What you can do | Important boundary |
| --- | --- | --- |
| **Discovery** | Review Instagram or TikTok profiles, correct addresses and import approved rows into a draft campaign. | Live searches use the web app’s browser or Firecrawl integration. The demo uses fixtures. |
| **Sender** | Preview a template, import a recipient group and prepare a one-time send. | A built-in worker uses separate SMTP settings, a UTC daily limit and per-recipient logs. It rechecks exclusions before sending. |
| **Reply Guy** | Configure business context and writing instructions for automatic Claude replies. | Enabling it can send incoming content to Anthropic and email a response without human review. |
| **Settings** | Add a campaign mailbox or configure Sender SMTP. | The connection check verifies SMTP and IMAP access. Confirm delivery separately. |

<details>
<summary>See profile review and selection</summary>

![Discovery with fictional profiles and editable contact addresses](docs/images/discovery.png)

</details>

### On a phone

Use the menu to change sections. Campaign rows become cards and the inbox opens one conversation at a time.

| Dashboard | Campaigns | Inbox |
| :---: | :---: | :---: |
| ![Dashboard on a narrow screen](docs/images/mobile-dashboard.png) | ![Campaign cards on a narrow screen](docs/images/mobile-campaigns.png) | ![Inbox list on a narrow screen](docs/images/mobile-inbox.png) |

## Understand the numbers

The dashboard and Analytics use the same [report query](web/src/lib/report.ts). Select 7, 14, 30 or 90 days, including today in UTC. Each comparison uses the preceding period of equal length. **All time** groups by month. Recent activity always shows the latest events.

| Metric | Meaning |
| --- | --- |
| Emails sent | Count of `SENT` log entries, including manual replies. It does not establish delivery. |
| Reached | Distinct lead IDs with a send during the period. A person in two campaigns can have two lead records. |
| Open / reply rate | Share of reached leads who also have a recorded open or reply in the period. Multiple events from a lead count once. |
| Bounces | Recorded `BOUNCED` events. An explicit SMTP `5.1.1` rejection counts as a hard bounce. Review other delivery notices separately. |
| Comparison | Counts use relative change. Rates use percentage points (pp). An unavailable baseline is left blank. |

Click a chart label to toggle its series. The chart and CSV show stored events. New open tracking is optional and counts once per signed message. Daily unique counts cannot be summed to recover a period’s unique contacts. Campaign detail shows lifetime results. Automatic `AI_REPLY` entries and standalone `SenderLog` records are outside the report. Tracking and mailbox coverage have [known limits](web/README.md#operational-limits).

## How the pieces fit

| Component | Role |
| --- | --- |
| [Next.js app](web/src/app) | App Router, React, TypeScript, Tailwind, Tiptap and Recharts. Local Inter fonts and Lucide icons. |
| [Server actions](web/src/actions.ts) and [data model](web/prisma/schema.prisma) | Prisma and PostgreSQL store a single workspace, campaigns, leads, messages and settings. |
| [Workers](web/src/worker) | PostgreSQL records due steps. BullMQ and Redis handle campaign jobs and delayed AI replies. Mailbox sync and Sender run in the worker-enabled web process. |
| [Python discovery CLI](scraper/README.md) | Independent database and Celery tasks. Review an exported CSV before importing it into Leads. |

The browser app can run independently of the Python discovery tools. Both local Compose files default to Redis port 6379. Use separate ports or start only the services you need.

## Development

Run these commands from `web/` after installing dependencies.

```sh
npx prisma generate
npm test
npm run typecheck
npm run build
```

Tests cover migrations, mailbox sync, sending limits, suppression, AI replies, discovery imports and reporting. The [end-to-end check](web/README.md#verify-a-release) runs production Next.js, PostgreSQL, Redis and Chrome against local mail servers, including a server restart. To refresh the gallery, start a fresh demo and run `npm run screenshots` in another terminal with the same `PORT`. The [capture script](web/scripts/screenshots.mjs) uses installed Chrome or `PUPPETEER_EXECUTABLE_PATH` and checks for the demo indicator before writing any pictures.

## Licensing

The web app has an [MIT license](web/LICENSE). The Python scraper is private and carries a separate [redistribution notice](scraper/README.md#license).
