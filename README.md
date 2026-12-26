# LendLoop

**Borrow what you need. Lend what you don't.** A neighborhood tool-lending board.

Next.js (App Router) and TypeScript for the UI, Clerk for sign-in, Convex for data and
backend rules, and self-hosted n8n for notifications and reminders.

> **AI disclosure:** this project was written with AI coding tools (Claude Code), including
> the code, tests and documentation.

## What it does

- **Public page:** available tools, name and category only.
- **Signed-in users:** list, edit and delete their own tools; request a tool for a date range;
  approve, decline and mark returned on their own tools; cancel their own pending requests.
- **Admins:** remove any listing, see all loans, mark a "Trusted Lender", see failed automations.
- **Automation:** notifications when a request is created or changes status, and a daily
  reminder for overdue loans. Each loan shows its recent activity, such as
  "Reminder sent 2 days ago".

## Local setup

You need Node.js 22.12 or newer, Docker, and a free [Clerk](https://clerk.com) account.
No Convex account is needed: Convex can run locally.

1. **Install and create the Convex deployment.** This writes `.env.local`.

   ```sh
   npm install
   npx convex init
   ```

2. **Set up Clerk.** Create an application, activate the
   [Convex integration](https://dashboard.clerk.com/apps/setup/convex), and copy the Frontend API
   URL. Under **Sessions > Claims**, add `"name": "{{user.full_name}}"` so neighbors see each
   other's names (without it everyone is called "Neighbor").

3. **Fill in the environment.**

   ```sh
   cat .env.example >> .env.local   # then edit .env.local
   npm run convex:env               # copies the backend's variables to Convex
   ```

4. **Start the backend** and leave it running.

   ```sh
   npx convex dev
   ```

5. **Start n8n** in a second terminal. The setup script imports the two HMAC credentials and
   the workflows, then publishes them.

   ```sh
   npm run n8n:up
   npm run n8n:setup
   ```

   The editor is at <http://localhost:5678>. The first visit asks you to create a local owner account.

6. **Start the app** and open <http://localhost:3000>.

   ```sh
   npm run dev                # another port: npm run dev -- -p 3100
   ```

Use `localhost`, not `127.0.0.1`, in the browser: Clerk's middleware rewrites to `localhost`.

**Make someone an admin** (needs access to the deployment, there is no way to do it in the app):

```sh
npx convex data users
npx convex run users:setRole '{"userId":"<_id>","role":"admin"}'
```

**Try the overdue reminder:** approve a loan, set its `startDate` and `endDate` to yesterday in
the Convex dashboard, then open "LendLoop 2 - Overdue reminders" in n8n and click Execute.
Sent notifications are rows in the n8n data table `lendloop_notifications`.

**Stop n8n:** `npm run n8n:down`. Add `-v` to the compose command to delete its data too.

## Environment variables

Everything goes in `.env.local`, which git ignores. [.env.example](.env.example) is the template.

| Variable | Used by | Purpose |
| --- | --- | --- |
| `CONVEX_DEPLOYMENT`, `NEXT_PUBLIC_CONVEX_URL`, `NEXT_PUBLIC_CONVEX_SITE_URL` | Convex CLI, Next.js | Written by `npx convex init` |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` | Next.js | Clerk API keys |
| `CLERK_JWT_ISSUER_DOMAIN` | Convex | Whose tokens Convex accepts |
| `CONVEX_TO_N8N_SECRET` | Convex, n8n credential | Signs notifications |
| `N8N_TO_CONVEX_SECRET` | Convex, n8n credential | Signs calls from n8n |
| `N8N_WEBHOOK_URL` | Convex | Where notifications go |
| `N8N_CONVEX_SITE_URL`, `N8N_PORT` | Docker Compose | How n8n reaches Convex; n8n's local port |
| `APP_TIMEZONE` | Convex, Next.js, n8n | What "today" means |

## Architecture

```
Browser ── Clerk session ──> Next.js (pages only)
   │                            │ public list
   │ Clerk JWT                  ▼
   └────────────────────────> Convex: queries, mutations, all rules
                               │  ▲
       signed POST per event   │  │  signed POST: fetch overdue loans,
                               ▼  │  write status back, report errors
                              n8n (Docker)
```

| Path | Contents |
| --- | --- |
| `app/`, `components/`, `lib/` | Pages and UI |
| `convex/schema.ts` | Tables and indexes |
| `convex/tools.ts`, `loans.ts`, `users.ts` | Functions the browser can call |
| `convex/lib/` | Auth checks, loan state machine, dates, HMAC |
| `convex/notifications.ts` | Outgoing events, with retries |
| `convex/http.ts`, `automation.ts` | Signed endpoints for n8n |
| `n8n/workflows/` | Exported workflows |
| `tests/` | Vitest and `convex-test` |

**Loan states**

```
pending ── approve ──> approved ── mark returned ──> returned
   ├────── decline ──> declined        (owner)
   └────── cancel ───> cancelled       (borrower)
```

**n8n workflows**

| Workflow | What it does |
| --- | --- |
| 1 - Request notification | Webhook: verify signature, reject replays, notify, respond |
| 2 - Overdue reminders | Daily at 09:00: fetch overdue loans, remind each borrower, write the status back |
| Error handler | Runs when 1 or 2 fails and reports it to Convex, where admins see it |
| Call Convex (signed) | Shared: signs and sends one request |
| Send notification (mock) | Shared: writes the message to a log table. Replace this one to send real email |

### How the edge cases are handled

| Case | Handling |
| --- | --- |
| Overlapping dates | Checked when requesting and again when approving. Both end dates are inclusive. |
| Two approvals at once | Convex mutations are serializable transactions: one commits, the other re-runs, sees the conflict and fails. |
| Tool not returned on time | It stays unavailable until marked returned, even past the end date. |
| Borrowing your own tool, past or impossible dates | Rejected in the mutation, using the server's date. |
| Deleting a tool with an active loan | Blocked for the owner. An admin can remove the listing, and the loan stays so it can still be returned. Pending requests are declined. |
| Returning twice | The state machine allows `returned` only from `approved`. |
| Duplicate webhook delivery | Each event has a stable key and n8n logs at most one row per key. |
| Reminder retried after a partial failure | One event row per loan and day. A new run gets only the reminders not yet marked sent. If only the write-back failed, the retry overwrites the same log row instead of adding a second. |

## Security

**Authorization lives in Convex.** Every function finds the caller from the verified Clerk token
and checks ownership or role before doing anything. The caller's identity is never an argument.
Hiding buttons is only cosmetic.

**No self-promotion.** New users always get the `user` role. The only function that changes roles
is an `internalMutation`, which browsers cannot call.

**Signed requests in both directions.** Each request carries a timestamp, a random nonce and
`HMAC-SHA256(secret, "timestamp.nonce.rawBody")`. The receiver:

1. rejects timestamps more than 5 minutes off,
2. compares the signature without leaking timing,
3. rejects a nonce it has seen before.

Each direction has its own secret, so a leak on one side does not allow forging the other.
In Convex, the nonce is stored in the same transaction as the work: if the work fails, a retry
is not mistaken for a replay. Retries on both sides sign again with a new nonce.

**Secrets** exist only in `.env.local`, Convex environment variables and n8n's encrypted
credentials. The exported JSON holds credential names, not values. n8n workflows can read the
container's environment, so nothing secret is put there.

### Data minimization

- The public query returns `{ name, category }`: no ids, owner or description.
- The database stores a display name and Clerk's user id. No email address or phone number.
- n8n receives only what the message needs: recipient name, tool name, dates and an event key.
- Lenders see the borrower's name and borrowers see the lender's. Only admins see both sides of all loans.
- n8n deletes execution data after 7 days.

## Tests

```sh
npm test && npm run typecheck && npm run lint && npm run build
```

The tests cover authorization, date overlap, every loan transition from every state, HMAC
verification (bad signature, stale timestamp, replay) and idempotency.

## Known limits, and what would change for production

- **Real notifications.** Swap the mock sub-workflow for an email or chat provider and pass the
  event key as its idempotency key. That needs a contact address: look it up in Clerk when
  sending rather than copying it to Convex.
- **Hosting.** Use Clerk and Convex production instances, and put n8n behind HTTPS with Postgres,
  backups and a managed encryption key. Rotate the HMAC secrets by accepting two during the change.
- **Longer outages.** Convex tries a notification four times over about six minutes, then marks it
  failed. Production needs a "resend" button or a sweep job.
- **Alerting.** If Convex itself is down, the error workflow cannot report to it and the failure
  is visible only in n8n's execution list. Add an independent alert channel.
- **Scale.** Lists stop at 200 rows. Add pagination and search. The daily reminder also handles at
  most 200 overdue loans per run.
- **Abuse.** Add rate limits on creating tools and requests, and an audit log of admin actions.
- **Local Convex** listens on all network interfaces, because its CLI has no option to change that.
  On an untrusted network use a cloud dev deployment or a firewall.
- **Account deletion** is not implemented. A Clerk `user.deleted` webhook should anonymize the user.
