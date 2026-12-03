# Mail

Read this before adding or changing a mail, the mail queue or the SMTP mailer.

Design: `docs/superpowers/specs/2026-11-22-portal-administration-design.md` ("Mails", "The mail queue").

## Code and texts

- **`packages/mail`** holds the texts, `buildMailForJob` and the SMTP mailer `createSmtpMailer` (env shape `smtpSettingsShape`, for API and worker). The mailer prefixes every subject with `MAIL_SUBJECT_PREFIX`; texts never do. The queue is `packages/queues` (`mail-queue.ts`).
- Every mail starts with `greeting(name)`: "Hallo {naam}," or, without a usable name, "Hallo,", on one line.
- The login code mail passes `withoutDigits`, so the code is its only digit. The API looks the name up first and sends without one if that fails.
- Names go through `singleLine`, and into HTML through `escapeHtml`.

## Two ways out

- **Directly:** the login code, request and decision mails leave the API with `sendInBackground` after the commit (see [AGENTS.md](../../AGENTS.md), "Reference examples for accounts and access").
- **Queued:** `added-to-working-group`, `invited-to-working-group`, `organization-admin`, `first-coordinator`; the drain import mails `drain-import-ready` and `drain-import-failed` (see below); and the passkey mails:
  - `passkey-added` (`userId`, `passkeyId`) is dropped when the passkey is gone by sending time, because the removal sends its own.
  - `passkeys-removed` (`userId`, `byUserId`, equal to `userId` for one's own removal) picks its text at sending time from who removed them and how many are left.
- **Drain import mails** carry `drainImportId` only. The worker's drain import job queues them with `queueMail` in its own transaction; `loadMailJobData` drops one when the import moved on first. Texts: `packages/mail/src/drain-import-mails.ts`; link: `{origin}/drains/imports/{id}` in the portal. See [drains.md](drains.md).
- **Only two places queue:** the API's endpoints (the portal's; for passkeys also the app's and the registration route) and the worker's drain import job. They pass the option `queueMail` to the `packages/db` functions (`AppointmentOptions`; for passkeys the same option in `packages/db/src/passkeys.ts`). The administration tool, the seed and test helpers pass none and send nothing.
- Someone who appoints themself (an admin who stays first coordinator of their new group) gets no mail.

## The queue

- A queued mail is a `MailJob` (`mailJobSchema` in `packages/db/src/mail-jobs.ts`): kind and IDs only, strict.
- Queue it with `queueMail(tx, job)` in the transaction that makes the change, like `notify`, so it exists exactly when the change commits.
- At sending time `loadMailJobData` loads the address and names. It returns null, dropping the mail, when the receiver or the subject is gone (a removed membership, a deleted account).
- `buildMailForJob` (`packages/mail/src/job-mail.ts`) builds the text with links from `PUBLIC_ORIGIN`: app `{origin}/app/`, portal `{origin}/`.

## The worker sends

`registerMailJob` (`apps/worker/src/jobs/mail.ts`) works the pg-boss queue `mail` (`MAIL_QUEUE`, `MAIL_QUEUE_OPTIONS` in `packages/queues/src/mail-queue.ts`): one mail at a time, at least 2 seconds apart (`MAIL_PAUSE_MS`). A failed send is retried 5 more times, pauses growing from about a minute to at most an hour; finished jobs are gone within a day. pg-boss stores what the handler throws, so the worker throws only a `MailJobError` with the kind and `describeMailError`, never an address. A dropped mail is logged with its kind only.

## The API's pg-boss instance

`startJobQueue` (`apps/api/src/queues/job-queue.ts`) only queues: mails, and drain import jobs through `queueDrainImport` on the queue `drain-import` (`packages/queues/src/drain-import-queue.ts`). The worker's `registerDrainImportJobs` works that queue, with its dead-letter queue `drain-import-dead` (created first by `ensureDrainImportQueue`) and a daily expiry of old overviews; `OVERPASS_ENDPOINTS` sets the instances it fetches streets from.

- No workers, schedules or maintenance (`supervise`, `schedule` and `registerInstance` off). Own pool of 2 connections (connect timeout 2 s, query timeout 31 s).
- Starts on the first queued job, not at boot; a failed start fails that change and the next job retries.
- It migrates (pg-boss's default), so the API can create the pg-boss schema on a fresh database before the worker ever ran. This also runs pg-boss's background-migration poller and queue-cache refresh in the API process.
- API tests use a memory queue: `createTestApp()` passes `createMemoryMailQueue()` as `ctx.mailQueue` (`ctx.mailQueue.jobs`), and `ctx.drainImportQueue.jobs` for drain imports (see [testing.md](testing.md)).

## Adding a kind of mail

1. A member of `mailJobSchema`, IDs only.
2. Its `MailJobData` variant and a case in `loadMailJobData` that answers null when something is gone.
3. Its text in `packages/mail`, starting with `greeting`.
4. A case in `buildMailForJob`.
5. Queue it with `queueMail` where the change is made.

The switches are exhaustive, so a missing case does not compile.
