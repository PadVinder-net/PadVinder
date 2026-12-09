# Contact and Support Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build slice 5: three optional links (the organization's website and WhatsApp community, a WhatsApp group per working group) set by admins in the portal, a Contact screen under Meer in the app that shows a member their links, and "Meld een probleem" renamed to "Werkt de app niet goed?".

**Architecture:** One migration adds three nullable `text` columns. Two link schemas in `packages/contracts` validate requests and the portal's forms. The existing `PATCH` routes take the new fields under their existing permissions (`organization.changeContact`, `workingGroup.manage`) and add flags to their audit entries, never the link. A new `contact.view` permission (on `fieldRelationTo`) guards a new `GET /api/contact`, which answers only the actor's own organizations and own active groups. The app shows them through one component in `packages/ui`; the portal shows and edits them on the organization and working group pages.

**Tech Stack:** The existing stack. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-06-contact-and-support-design.md`. Read it, `AGENTS.md` in full, and `docs/agents/permissions.md`, `administration.md`, `frontend.md` and `testing.md` before any task.

## What was looked up

In the repository at `636e98e` (6 December 2026):

- **Permissions** (`apps/api/src/permissions/rules.ts`): `organization.changeContact` (its admins and platform admins, others of the organization 404) and `workingGroup.manage` (admins of the group's organization and platform admins; the group's coordinators and volunteers 403, anyone else 404), both `confirmed` (24 hours). `fieldRelationTo` already gives "a membership of an active working group or an admin row, never the platform admin flag". The `PATCH` routes authorize the whole body once (`organizations.ts`: `organization.rename` only when `name` is sent, then always `organization.changeContact`; `working-groups.ts`: always `workingGroup.manage`), so the new fields fall under them without a new rule.
- **Writers:** `updateOrganization` and `updateWorkingGroup` in `packages/db/src/admin.ts` compare with the stored value, collect `details`, write nothing for no change, and write `organization.updated` (`contactChanged: true`) and `working_group.updated`. `recordAudit` refuses keys containing `name`, `mail` or `phone` outside `THING_NAME_AUDIT_KEYS`; the new keys (`websiteChanged`, `whatsappCommunityChanged`, `whatsappGroupChanged`) contain none, so that list does not change.
- **Readers:** `listAdministeredOrganizations` and `getOrganization` (`packages/db/src/organizations.ts`, one `columns` object); `selectManagedWorkingGroups` (`packages/db/src/managed-working-groups.ts`); `listWorkingGroupDirectory` (`packages/db/src/working-groups.ts`, the public directory, which must not change). `dutchOrder` (`packages/db/src/sql`) sorts with `COLLATE "nl-NL-x-icu"`.
- **Actor:** `Access.memberships` (`packages/db/src/access.ts`) holds only active groups, each with its `organizationId`; `adminOfOrganizationIds` the admin rows.
- **Tests:** `createCast` and `expectStatuses` (`apps/api/src/testing/cast.ts`); `organizationAdminUnconfirmed` is also a volunteer of `cast.workingGroup`; the first coordinator of `cast.otherGroup` (`OTHER_GROUP_COORDINATOR_EMAIL`) is no cast member but `loginAs` can log in as them. Migration tests use `migratedBefore(suffix)` in `packages/db/src/migrate.test.ts`.
- **App:** `MoreMenu` (`apps/mobile/src/screens/more/more-menu.tsx`; order Profiel, Veiligheidstoets, Aanmeldingen, Leden, Systeemstatus, Meld een probleem), `SubScreen`, `Loading`, `LoadError` (`sub-screen.tsx`), the routes under `more` in `apps/mobile/src/router.tsx`. `mockFetch` throws for a path without a mock, so every existing test that renders Meer needs a `/api/contact` mock once the menu asks for it. `useAppMap` is the model for a query that refetches on every mount (`refetchOnMount: "always"`).
- **Portal:** `organization-page.tsx` (`changedFields`, `editErrors`, the line "Contactadres: …" or "Geen contactadres", `OrganizationForm` in a `Modal`) and `working-group-page.tsx` (`changedFields`, `editErrors`, `mayManageWorkingGroup` shows Wijzig, `WorkingGroupForm` with `mode="edit"`). Both forms are in `packages/ui/src/components/administration/` with `TextField`, `Hint` and `invalidEmailMessage` from `field.tsx`. Audit sentences: `sentences` in `packages/ui/src/lib/audit-log.ts` (parts in lower case, as "contactadres gewijzigd").
- **"Meld een probleem"** appears in: `problemReportTitle` (`packages/ui/src/components/problem-report/problem-report-form.tsx`), `more-menu.tsx`, `more-screen.tsx` (a comment), `report-problem-screen.tsx` (a comment), `apps/portal/src/layout/report-problem.tsx` (a comment; the button uses `problemReportTitle`), comments in `packages/contracts/src/problem-reports.ts`, `packages/api-client/src/problem-reports.ts`, `apps/api/src/routes/problem-reports.ts`, `apps/mobile/vitest.setup.ts`, the tests `problem-report-form.test.tsx`, `crash-flow.test.tsx`, `report-problem-screen.test.tsx`, `more-menu.test.tsx`, `portal-layout.test.tsx`, the e2e specs `problem-reports.spec.ts` and `portal-problem-reports.spec.ts`, `AGENTS.md` (glossary), `docs/agents/monitoring.md` ("Problem reports") and two verification rows in `infra/alwaysdata/README.md`.

WhatsApp invite links, looked up on 6 December 2026 with made-up codes only:

- **Form.** WhatsApp's FAQ describes "Uitnodigen via link" and "Link resetten" for groups ([faq.whatsapp.com/3242937609289432](https://faq.whatsapp.com/3242937609289432)) and the community's invite link ([faq.whatsapp.com/664523651672109](https://faq.whatsapp.com/664523651672109)), but gives no URL form. Real links are `https://chat.whatsapp.com/<code>` with a 22-character code; copied ones sometimes end in `?mode=…`. Fetching `chat.whatsapp.com/<fake code>`, `/invite/<fake code>` and `/<fake code>?mode=…` gave the same landing page each time, so the design's rule (host exactly `chat.whatsapp.com`, a non-empty path, a query kept) accepts every form seen. No source confirms that a community link uses the same host; it does in practice, and the schema is the same for both.
- **`wa.me`** is for a phone number only ([faq.whatsapp.com/5913398998672934](https://faq.whatsapp.com/5913398998672934)), so refusing it is right.
- **Opening from the installed app.** WhatsApp claims every path of `chat.whatsapp.com` for its apps (`/.well-known/apple-app-site-association`, `paths: ["*"]`; `/.well-known/assetlinks.json`, `handle_all_urls`). An iPhone home-screen app opens a `target="_blank"` link in an in-app browser view, and an installed Android app in a Custom Tab (Chromium issue 40745354). No source says whether those views hand the link to WhatsApp; at worst the person sees WhatsApp's landing page with its join button, and without WhatsApp a download button. The design's step 4 for the maintainer (a real iPhone and Android phone) settles it; the plan builds the design's plain link.

## Global Constraints

- `AGENTS.md` and its topic guides apply in full. `pnpm check` before every commit. Reference images only from `pnpm screenshots:update` (Docker).
- **A link never goes into the audit log, a log line, an error message, an error answer, an export or a public answer.** Audit entries carry only `websiteChanged`, `whatsappCommunityChanged`, `whatsappGroupChanged` (`true`). `GET /api/working-groups` (the public directory) does not change.
- **The API only adds fields.** Response fields are required and nullable (`string | null`); request fields optional and nullable (`null` empties).
- **A link is stored as typed, only trimmed.** Never lowercase it: an invite code is case-sensitive. "Unchanged" means the trimmed value equals the stored one.
- **Made-up links only,** in tests, fixtures, stories and seed: host `chat.whatsapp.com` with a code that is not 22 characters long (such as `VoorbeeldNoord`; real codes are 22), so it is never a real invite; websites on `.example` or `.test`.
- Commit after every task, message in English, ending with the co-author line your session's instructions give.

Dutch texts (from the design, except _plan_):

| Where                     | Text                                                                                                                                                                                                                                 |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Field errors              | `Plak de uitnodigingslink uit WhatsApp. Die begint met https://chat.whatsapp.com/.` · `Vul een webadres in dat begint met https://.`                                                                                                 |
| Portal labels             | `Website` · `WhatsApp-community` · `WhatsApp-groep`                                                                                                                                                                                  |
| Portal hints              | Group: `De uitnodigingslink uit WhatsApp. Alleen leden van deze werkgroep zien hem in de app.` Community: `De uitnodigingslink uit WhatsApp. Alleen leden van de werkgroepen van deze organisatie zien hem in de app.` Website: none |
| Portal lines              | `Website: {link}` / `Website: niet ingesteld` · `WhatsApp-community: {link}` / `WhatsApp-community: niet ingesteld` · `WhatsApp-groep: {link}` / `WhatsApp-groep: niet ingesteld`                                                    |
| Audit parts               | _plan_ (lower case inside the existing sentences): `website gewijzigd` · `link naar de WhatsApp-community gewijzigd` · `link naar de WhatsApp-groep gewijzigd`                                                                       |
| Meer item, screen heading | `Contact`                                                                                                                                                                                                                            |
| Contact paragraphs        | `Een vraag of een probleem? Stel je vraag in de WhatsApp-groep van je werkgroep.` · `Meedoen in WhatsApp is vrijwillig. In een groep zien de andere leden je telefoonnummer.`                                                        |
| Contact headings, buttons | `Werkgroep {naam}` + `Open de WhatsApp-groep` · `{organisatie}` + `Open de WhatsApp-community`, `Naar de website`                                                                                                                    |
| Contact loading, empty    | _plan_: `Contact laden…` · `Er zijn nog geen links ingesteld.`                                                                                                                                                                       |
| The renamed form          | `Werkt de app niet goed?` (thanks stays `Bedankt, je melding is verstuurd.`)                                                                                                                                                         |

## Review Focus

1. **A link with text around it or a space inside it** (`Kom erbij: https://chat.whatsapp.com/VoorbeeldNoord`, `https://chat.whatsapp.com/Voorbeeld Noord`). `new URL` accepts a space in a path, so the schema must refuse any whitespace after trimming. Pinned in Task 1.
2. **A look-alike or disguised host** (`https://chat.whatsapp.com.voorbeeld.test/x`, `https://voorbeeld.test@chat.whatsapp.com/x`, a port) is refused; `HTTPS://Chat.WhatsApp.com/VoorbeeldNoord` is accepted and stored with the code's capitals intact. Pinned in Task 1.
3. **An invalid link in a request** gets a 400 whose body does not contain the link, and an unchanged link pasted with spaces or a newline around it writes no audit entry. Pinned in Task 2.
4. **A person with mixed roles** (volunteer of a group in one organization and admin of another; an organization admin who is also a volunteer and unconfirmed) gets both organizations from `GET /api/contact`, only their own groups, and no passkey request. Pinned in Task 3.
5. **Meer while `/api/contact` fails or loads**: no Contact item and no error on Meer; the screen opened by hand shows `LoadError`, or the empty text when nothing is set. Pinned in Task 5.

---

### Task 1: The link schemas and the columns

**Files:**

- Create: `packages/contracts/src/contact.ts`, `packages/contracts/src/contact.test.ts`, the migration under `packages/db/drizzle/` (generated)
- Modify: `packages/contracts/src/index.ts`, `packages/db/src/schema/organizations.ts`
- Test: `packages/contracts/src/contact.test.ts`, `packages/db/src/migrate.test.ts`

**Interfaces:**

- Produces: `MAX_LINK_LENGTH = 300`; `whatsappInviteUrlSchema` and `websiteUrlSchema` (Zod strings that trim, then refine); `isWhatsappInviteUrl(value: string): boolean` and `isWebsiteUrl(value: string): boolean` (the forms' check, the same schemas' `safeParse`).
- WhatsApp rule: after trimming, at most 300 characters, no whitespace anywhere, parses with `new URL`, `protocol === "https:"`, `hostname === "chat.whatsapp.com"`, no username, password or port, `pathname !== "/"`. Query kept. Website rule: the same checks, with any hostname that has a dot.
- Columns: `organizations.websiteUrl` (`website_url`), `organizations.whatsappCommunityUrl` (`whatsapp_community_url`), `workingGroups.whatsappGroupUrl` (`whatsapp_group_url`), all `text`, nullable, no default. One comment on the table: invite links work as invitations, never in the audit log.

- [ ] **Step 1: Write the failing tests.**

```ts
test.each([
  "https://chat.whatsapp.com/VoorbeeldNoord",
  "https://chat.whatsapp.com/VoorbeeldNoord?mode=voorbeeld",
  "  https://chat.whatsapp.com/VoorbeeldNoord\n",
  "HTTPS://Chat.WhatsApp.com/VoorbeeldNoord",
])("accepts the WhatsApp link %j", (link) => expect(isWhatsappInviteUrl(link)).toBe(true));
test("keeps the code's capitals and trims", () =>
  expect(whatsappInviteUrlSchema.parse(" https://chat.whatsapp.com/VoorbeeldNoord ")).toBe(
    "https://chat.whatsapp.com/VoorbeeldNoord",
  ));
test.each([
  "http://chat.whatsapp.com/VoorbeeldNoord",
  "https://wa.me/31600000000",
  "https://voorbeeld.test/VoorbeeldNoord",
  "https://chat.whatsapp.com.voorbeeld.test/VoorbeeldNoord",
  "https://voorbeeld.test@chat.whatsapp.com/VoorbeeldNoord",
  "https://chat.whatsapp.com:8443/VoorbeeldNoord",
  "https://chat.whatsapp.com/",
  "https://chat.whatsapp.com",
  "Kom erbij: https://chat.whatsapp.com/VoorbeeldNoord",
  "https://chat.whatsapp.com/Voorbeeld Noord",
  `https://chat.whatsapp.com/${"a".repeat(301 - 26)}`, // 301 characters
  "",
])("refuses the WhatsApp link %j", (link) => expect(isWhatsappInviteUrl(link)).toBe(false));
test("accepts https websites and refuses others", () => {
  expect(isWebsiteUrl("https://paddentrek-voorbeeldstad.example")).toBe(true);
  expect(isWebsiteUrl("https://paddentrek-voorbeeldstad.example/over-ons?x=1")).toBe(true);
  for (const bad of [
    "http://paddentrek-voorbeeldstad.example",
    "https://localhost",
    "paddentrek.example",
    "https://paddentrek .example",
    `https://${"a".repeat(292)}.example`,
  ])
    expect(isWebsiteUrl(bad)).toBe(false);
});
```

Migration test, after the existing ones: `the contact links migration applies to a database that holds organizations and working groups`: `migratedBefore("_contact_links")`, insert two organizations and a working group with plain SQL as the organization contact test does, run the migrations, and read `websiteUrl`, `whatsappCommunityUrl` and `whatsappGroupUrl` back as `null`.

- [ ] **Step 2: Run.** `pnpm test packages/contracts/src/contact.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** the schemas, export them from `packages/contracts/src/index.ts`, add the columns, and generate the migration: `pnpm --filter @padvinder/db db:generate --name contact_links`. Read the SQL: three `ADD COLUMN … text`, nothing else.
- [ ] **Step 4: Run.** `pnpm test packages/contracts/src/contact.test.ts packages/db/src/migrate.test.ts`, then `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Add the contact link schemas and columns"`

---

### Task 2: Setting the links through the API

**Files:**

- Modify: `packages/contracts/src/organizations.ts`, `packages/contracts/src/managed-working-groups.ts`, `packages/contracts/src/fixtures/organizations.ts`, `packages/contracts/src/fixtures/managed-working-groups.ts`, `packages/db/src/organizations.ts`, `packages/db/src/managed-working-groups.ts`, `packages/db/src/admin.ts`, `packages/db/src/seed.ts`, the route summaries in `apps/api/src/routes/organizations.ts` and `working-groups.ts`, `packages/api-client` (generated)
- Test: `packages/db/src/admin.test.ts`, `packages/db/src/seed.test.ts`, `apps/api/src/routes/organizations.test.ts`, `apps/api/src/routes/working-groups.test.ts`

**Interfaces:**

- Consumes: Task 1's schemas and columns.
- Produces:
  - `organizationSchema` (so the list, the detail and every answer built on it) gains `websiteUrl: z.string().nullable()` and `whatsappCommunityUrl: z.string().nullable()`; `managedWorkingGroupSchema` gains `whatsappGroupUrl: z.string().nullable()`. `workingGroupSummarySchema` (the public directory) does not change.
  - `updateOrganizationRequestSchema` gains `websiteUrl: websiteUrlSchema.nullable().optional()` and `whatsappCommunityUrl: whatsappInviteUrlSchema.nullable().optional()`; `updateWorkingGroupRequestSchema` gains `whatsappGroupUrl: whatsappInviteUrlSchema.nullable().optional()`. `createOrganizationRequestSchema` and `createWorkingGroupRequestSchema` do not change.
  - `updateOrganization`'s `patch` gains `websiteUrl?: string | null` and `whatsappCommunityUrl?: string | null`; details gain `websiteChanged: true` and `whatsappCommunityChanged: true` when the stored value changes. `updateWorkingGroup`'s `patch` gains `whatsappGroupUrl?: string | null`; `working_group.updated` gains `whatsappGroupChanged: true`. Both trim again (the administration tool may call them) and compare with the stored value; a value that is the same writes nothing.
  - Seed: Paddentrek Voorbeeldstad gets `websiteUrl` `https://paddentrek-voorbeeldstad.example` and `whatsappCommunityUrl` `https://chat.whatsapp.com/VoorbeeldCommunity`; Noord gets `https://chat.whatsapp.com/VoorbeeldNoord`; Zuid and Fictiefdorp get none (so the app shows a group left out). Set through `updateOrganization` and `updateWorkingGroup` with the system actor, idempotent like the rest of the seed.

- [ ] **Step 1: Write the failing tests.**

```ts
// organizations.test.ts
test("who may set the organization's links", () => expectStatuses(cast, { platformAdmin: 200,
  platformAdminUnconfirmed: "passkey_required", organizationAdmin: 200, organizationAdminUnconfirmed: "passkey_required",
  coordinator: 404, volunteer: 404, volunteerOtherGroup: 404, coordinatorOtherOrganization: 404,
  organizationAdminOtherOrganization: 404, applicant: 404, anonymous: 401 },
  (headers) => patch(`/api/organizations/${cast.organization.id}`, headers,
    { websiteUrl: "https://paddentrek-voorbeeldstad.example", whatsappCommunityUrl: "https://chat.whatsapp.com/VoorbeeldCommunity" })));
test("sets and empties both links; the answer and the list carry them", ...);
test("an invalid link is 400 with issues on the field, and the answer does not hold the link", async () => {
  // body { whatsappCommunityUrl: "https://wa.me/31600000000" } → 400 invalid_request, issues[0].path "whatsappCommunityUrl";
  // res.body does not contain "wa.me"
});
test("the audit entry says websiteChanged and whatsappCommunityChanged, never the link", ...); // JSON.stringify(details) has no "chat.whatsapp.com" and no ".example"
test("the same link again, with spaces around it, writes no entry", ...);

// working-groups.test.ts
test("who may set the group's WhatsApp link", () => expectStatuses(cast, { platformAdmin: 200,
  platformAdminUnconfirmed: "passkey_required", organizationAdmin: 200, organizationAdminUnconfirmed: "passkey_required",
  coordinator: 403, volunteer: 403, volunteerOtherGroup: 404, coordinatorOtherOrganization: 404,
  organizationAdminOtherOrganization: 404, applicant: 404, anonymous: 401 },
  (headers) => patch(`/api/working-groups/${cast.workingGroup.workingGroupId}`, headers,
    { whatsappGroupUrl: "https://chat.whatsapp.com/VoorbeeldCast" })));
test("a coordinator of another group of the organization gets 404", ...); // loginAs(OTHER_GROUP_COORDINATOR_EMAIL)
test("sets and empties the link; managed-working-groups carries it", ...);
test("working_group.updated says whatsappGroupChanged, never the link; the same link writes no entry", ...);
test("the public directory never holds the link", async () => {
  // with a link set on cast.workingGroup: GET /api/working-groups as cast.applicant; res.body has no "whatsapp" (any case)
});
```

In the db tests: `updateOrganization` and `updateWorkingGroup` with only a link write the flags; with the stored link plus spaces write nothing. Seed test: the seeded organizations and groups carry the links above.

- [ ] **Step 2: Run.** `pnpm test apps/api/src/routes/organizations.test.ts apps/api/src/routes/working-groups.test.ts packages/db`. Expected: FAIL.
- [ ] **Step 3: Implement**, then `pnpm api:generate`. Fixtures: `organizationsFixture` Voorbeeldstad with both links, Fictiefdorp with none; `managedWorkingGroupsFixture` one group with `https://chat.whatsapp.com/VoorbeeldNoord`, the others `null`. Update the two route summaries to name the links.
- [ ] **Step 4: Run.** `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Let admins set the website and WhatsApp links"`

---

### Task 3: `contact.view` and `GET /api/contact`

**Files:**

- Create: `packages/db/src/contact.ts`, `packages/db/src/contact.test.ts`, `apps/api/src/routes/contact.ts`, `apps/api/src/routes/contact.test.ts`, `packages/api-client/src/contact.ts`, `packages/api-client/src/contact.test.tsx`, `packages/contracts/src/fixtures/contact.ts`
- Modify: `packages/contracts/src/contact.ts`, `packages/contracts/src/fixtures/index.ts`, `packages/db/src/index.ts`, `apps/api/src/permissions/rules.ts`, `apps/api/src/app.ts`, `packages/api-client/src/index.ts`, `packages/api-client` (generated)
- Test: `apps/api/src/permissions/rules.test.ts`, the new test files

**Interfaces:**

- Consumes: Task 2's columns in the readers.
- Produces:
  - `contactResponseSchema` [`ContactResponse`, meta id `ContactResponse`]: `{ organizations: { id, name, websiteUrl: string | null, whatsappCommunityUrl: string | null, workingGroups: { id, name, whatsappGroupUrl: string | null }[] }[] }`. No person.
  - `Permission` gains `{ action: "contact.view"; target: OrganizationTarget }`: `decideByRoles` answers `fieldRelationTo(actor, target) === "outsider" ? "hidden" : "allowed"`; `requiredConfirmation` answers `none` (listed beside the field actions, with a one-line reason: seeing your own organization's links is not admin power).
  - `listContactLinks(db: Db, input: { organizationIds: string[]; workingGroupIds: string[] }): Promise<ContactResponse["organizations"]>`: the organizations in `organizationIds`, each with its groups from `workingGroupIds` that belong to it and are active, sorted by `dutchOrder` on organization name then group name (IDs as tie-breakers). Groups and organizations without links are included. Empty input gives `[]` without a query.
  - `GET /api/contact` (`operationId: "getContact"`, `preHandler: app.requireActor`, `errorResponses(401)`): candidates are the distinct organization IDs of `actor.memberships` and `actor.adminOfOrganizationIds`; keep those where `decide(actor, { action: "contact.view", target })` is `allowed`; groups are the `workingGroupId`s of `actor.memberships` in a kept organization. Not `effectiveActor`: no admin power is involved.
  - `useContact()` in `packages/api-client/src/contact.ts`: `useQuery({ ...getContactOptions(), refetchOnMount: "always" })` (links change rarely; every opening of Meer reads them again). No live event.
  - `contactFixture: ContactResponse`: Voorbeeldstad with both links, groups Noord (link) and Zuid (`null`).

- [ ] **Step 1: Write the failing tests.**

```ts
// rules.test.ts
test("contact.view", () => {
  // allowed: a volunteer, a coordinator and an admin of the organization, an unconfirmed admin (no confirm)
  // hidden: a platform admin without membership or admin row; a member of another organization; an applicant
  expect(requiredConfirmation({ action: "contact.view", target })).toBe("none");
});
// contact.test.ts (route), with links set on cast.organization, cast.workingGroup and cast.otherGroup
test("everyone logged in may ask", () => expectStatuses(cast, { /* every member 200 */ anonymous: 401 }, get("/api/contact")));
test("a volunteer gets their organization and only their own group, raw JSON", async () => {
  // cast.volunteer: exactly one organization (cast.organization, both links), workingGroups [cast.workingGroup only];
  // the raw body does not contain otherGroup's link or id, nor "Cast Andere", "@", "email" or "phone"
});
test("an applicant and a platform admin without a role get an empty list", ...);
test("an admin without a membership gets the organization without groups", ...); // cast.organizationAdmin
test("an unconfirmed admin who is a volunteer gets the organization and their group, no passkey_required", ...);
test("a volunteer of one organization who administers another gets both, sorted by name", ...);
test("a switched-off group is left out", ...); // updateWorkingGroup active false (its coordinator stays)
test("a group without a link is listed with whatsappGroupUrl null", ...);
```

`packages/db/src/contact.test.ts`: sorting by organization name, then group name, in Dutch order, an inactive group left out, empty input `[]`. `packages/api-client/src/contact.test.tsx`: `useContact` reads `/api/contact` and reads it again on a second mount.

- [ ] **Step 2: Run.** `pnpm test apps/api/src/permissions/rules.test.ts apps/api/src/routes/contact.test.ts packages/db/src/contact.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement**, register the route in `apps/api/src/app.ts` beside `organizationRoutes`, then `pnpm api:generate`.
- [ ] **Step 4: Run.** `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Answer a member's contact links on GET /api/contact"`

---

### Task 4: "Werkt de app niet goed?"

**Files:**

- Modify: `problemReportTitle` in `packages/ui/src/components/problem-report/problem-report-form.tsx`; the Meer item in `apps/mobile/src/screens/more/more-menu.tsx`; the comments that quote the old name (listed under "What was looked up"); `AGENTS.md` (glossary row), `docs/agents/monitoring.md` ("Problem reports"), the two verification rows in `infra/alwaysdata/README.md`; the reference images that show the form
- Test: `problem-report-form.test.tsx`, `crash-flow.test.tsx`, `report-problem-screen.test.tsx`, `more-menu.test.tsx`, `apps/portal/src/layout/portal-layout.test.tsx`, `e2e/problem-reports.spec.ts`, `e2e/portal-problem-reports.spec.ts`

**Interfaces:**

- `problemReportTitle = "Werkt de app niet goed?"`; the Meer item uses it instead of its own text. Identifiers, `/more/report-problem` and `POST /api/problem-reports` stay. The glossary row becomes `| Werkt de app niet goed? | problemReport | A message about the app that a logged-in user sends to the makers of PadVinder, optionally with their name and address. Was "Meld een probleem" |`.

- [ ] **Step 1: Change the tests and specs** to look for `Werkt de app niet goed?` (headings, the Meer link, the portal button and dialog, the menu orders).
- [ ] **Step 2: Run.** `pnpm test packages/ui/src/components/problem-report apps/mobile/src/screens/more apps/portal/src/layout`. Expected: FAIL.
- [ ] **Step 3: Implement**; `grep -rn "Meld een probleem" --exclude-dir=node_modules --exclude-dir=.git . | grep -v docs/superpowers` finds nothing afterwards.
- [ ] **Step 4: Run.** `pnpm screenshots:update`, `pnpm check`, and with `pnpm dev` running `pnpm test:e2e e2e/problem-reports.spec.ts e2e/portal-problem-reports.spec.ts`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Rename Meld een probleem to Werkt de app niet goed?"`

---

### Task 5: The Contact screen in the app

**Files:**

- Create: `packages/ui/src/lib/contact.ts`, `packages/ui/src/lib/contact.test.ts`, `packages/ui/src/components/contact/contact-links.tsx`, `contact-links.stories.tsx`, `contact-links.test.tsx`, `apps/mobile/src/screens/more/contact-screen.tsx`, `contact-screen.test.tsx`
- Modify: `packages/ui/src/index.ts`, `apps/mobile/src/screens/more/more-menu.tsx`, `apps/mobile/src/router.tsx`, the existing tests that render Meer (add `"/api/contact": contactFixture` or `{ organizations: [] }`), the reference images
- Test: the new tests, `more-menu.test.tsx`

**Interfaces:**

- Consumes: `useContact`, `ContactResponse`, `contactFixture` (Task 3).
- Produces:
  - `contactSections(contact: ContactResponse): { workingGroups: { id: string; name: string; whatsappGroupUrl: string }[]; organizations: { id: string; name: string; whatsappCommunityUrl: string | null; websiteUrl: string | null }[] }`: groups with a link, in answer order across organizations; organizations with at least one link. The one rule for "what shows", used by the menu and the screen.
  - `ContactLinks({ contact }: { contact: ContactResponse })`: the two paragraphs (the first only when a group shows, the second when any WhatsApp link shows), then each group (`Werkgroep {naam}` and its button), then each organization (its name, then `Open de WhatsApp-community` and `Naar de website`, each only when set). Buttons are `<a>` with `target="_blank"` and `rel="noopener noreferrer"`, `h-14`, full width (shadcn `Button asChild`). With nothing to show: `Er zijn nog geen links ingesteld.`
  - `ContactScreen`: `SubScreen back="/more"`, heading `Contact`, `Loading` `Contact laden…`, `LoadError` when the answer never loaded, else `ContactLinks`. Route `{ path: "contact", element: <ContactScreen /> }` under `more`.
  - `MoreMenu`: `Contact` (`/more/contact`) right after Leden, shown only when `useContact().data` has a section; while loading or after an error it is absent, and Meer shows no error for it.

- [ ] **Step 1: Write the failing tests.**

```ts
// contact.test.ts (lib)
test("a group without a link and an organization without links are left out", ...);
// contact-links.test.tsx
test("both paragraphs, groups first, then the organization with its two buttons", ...);
test("without a group link: no first paragraph, the second stays for the community", ...);
test("only a website: no paragraphs", ...);
test("every button opens in a new tab with noopener noreferrer", ...); // each link: target _blank, rel "noopener noreferrer", href as given
test("nothing set: the empty text", ...);
// more-menu.test.tsx
test("Contact sits right after Leden when there is a link", ...); // ["Profiel","Veiligheidstoets","Leden","Contact","Werkt de app niet goed?"]
test("no Contact without a link, while loading, or when /api/contact fails", ...); // a function route that throws TypeError; no role="alert" on Meer
// contact-screen.test.tsx
test("shows the links from /api/contact", ...);
test("a failed load offers Probeer opnieuw", ...);
```

Stories (phone width, `max-w-[390px]` decorator as `member-detail.stories.tsx`): `Full`, `TwoWorkingGroups`, `NoGroupLink`, `WebsiteOnly`, `TwoOrganizations`, `Empty`.

- [ ] **Step 2: Run.** `pnpm test packages/ui/src/lib/contact.test.ts packages/ui/src/components/contact apps/mobile/src/screens/more`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** `pnpm screenshots:update`, then `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Add Contact to Meer in the app"`

---

### Task 6: The links in the portal

**Files:**

- Create: `packages/ui/src/components/administration/link-line.tsx`, `link-line.stories.tsx`
- Modify: `packages/ui/src/components/administration/field.tsx` (the two messages), `organization-form.tsx`, `working-group-form.tsx`, their stories and tests, `packages/ui/src/lib/audit-log.ts`, `packages/ui/src/index.ts`, `apps/portal/src/pages/organization-page.tsx`, `working-group-page.tsx`, the reference images
- Test: `organization-form.test.tsx`, `working-group-form.test.tsx`, `packages/ui/src/lib/audit-log.test.ts`, `apps/portal/src/pages/organization-page.test.tsx`, `working-group-page.test.tsx`

**Interfaces:**

- Consumes: `isWhatsappInviteUrl`, `isWebsiteUrl` (Task 1); the response fields (Task 2).
- Produces:
  - `invalidWhatsappLinkMessage` and `invalidWebsiteMessage` in `field.tsx`, with the texts of the table above.
  - `LinkLine({ label, url }: { label: string; url: string | null })`: `{label}: ` then the whole link as `<a target="_blank" rel="noopener noreferrer">`, or `{label}: niet ingesteld`.
  - `OrganizationForm` in `mode="edit"` only: fields `Website` (`type="url"`, no hint) and `WhatsApp-community` (`type="url"`, the community hint) after Contactadres; `initial` and `OrganizationFormValues` gain `websiteUrl` and `whatsappCommunityUrl` (`string | null`, empty is `null`); checked with `isWebsiteUrl` and `isWhatsappInviteUrl`. Create mode is unchanged.
  - `WorkingGroupForm` in `mode="edit"` only: field `WhatsApp-groep` with the group hint after Plaats; `initial` and `WorkingGroupFormValues` gain `whatsappGroupUrl`.
  - Pages: the organization page shows two `LinkLine`s under the contact line; the working group page one under the city line, for everyone who sees the page (coordinators see it, without Wijzig). `changedFields` adds a link when its trimmed value differs from the stored one (`null` for emptied); `editErrors` maps `invalid_request` with `issues[0].path` `websiteUrl`, `whatsappCommunityUrl` or `whatsappGroupUrl` to that field's message.
  - Audit sentences: `organization.updated` adds the parts `website gewijzigd` (`websiteChanged`) and `link naar de WhatsApp-community gewijzigd` (`whatsappCommunityChanged`); `working_group.updated` adds `link naar de WhatsApp-groep gewijzigd` (`whatsappGroupChanged`).

- [ ] **Step 1: Write the failing tests:** each form shows the new fields in edit mode and not in create mode; refuses `https://wa.me/31600000000` with the WhatsApp message and `http://…` with the website message; an emptied field submits `null`. The organization page shows `Website: niet ingesteld` and the community link with `target` and `rel`, and saving a changed link sends only that field. The working group page: an admin sees the line and the field; a coordinator (`coordinatorMeFixture`) sees the line and no Wijzig; a 400 with `issues[0].path` `whatsappGroupUrl` shows the message under the field. The audit sentences for each flag.
- [ ] **Step 2: Run.** `pnpm test packages/ui/src/components/administration packages/ui/src/lib/audit-log.test.ts apps/portal/src/pages`. Expected: FAIL.
- [ ] **Step 3: Implement** with stories: `OrganizationForm` edit with links and with an invalid link message; `WorkingGroupForm` edit with a link; `LinkLine` set and not set (`visualViewport` 1280×800 as the portal's stories).
- [ ] **Step 4: Run.** `pnpm screenshots:update`, then `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Show and edit the contact links in the portal"`

---

### Task 7: End-to-end test, guides, pull request

**Files:**

- Create: `e2e/contact.spec.ts`
- Modify: `AGENTS.md` (glossary rows; the topic guide row of `administration.md` names "contact links and the Contact screen"), `docs/agents/administration.md` (a section "Contact links"), `docs/agents/permissions.md` ("Who may", "Admin power needs the confirmation", "Administration actions"), `docs/agents/testing.md` ("Seed data")

**Interfaces:**

- `e2e/contact.spec.ts`: `createWorkingGroup()` and `addWorkingGroup(organizationId)`; a volunteer in each group (`makeVolunteer`). The organization's admin (`createSession`, `confirmSession`) opens the working group page in the portal, Wijzig, pastes `https://chat.whatsapp.com/E2e` plus random letters (never 22 characters), saves, and sees the `WhatsApp-groep:` line. The first volunteer on a phone (`devices["Pixel 7"]`, the app's origin) opens Meer, Contact and sees `Werkgroep {naam}` and `Open de WhatsApp-groep` with that `href`, `target="_blank"`. The second volunteer sees no Contact in Meer, and `/app/more/contact` shows `Er zijn nog geen links ingesteld.`
- Guides, each rule in one place:
  - `administration.md`, "Contact links": the three columns and fields, who sets them (`organization.changeContact`, `workingGroup.manage`), the schemas in `packages/contracts/src/contact.ts`, the audit flags, `GET /api/contact` with `contact.view` and what it answers, `contactSections` and the Contact screen, that the public directory and exports never carry them, and what an admin does when a link leaks (design, "When a link leaks or changes").
  - `permissions.md`: `contact.view` under "Who may" (on `fieldRelationTo`, like field work) and in the `none` list; the three flags under "Administration actions".
  - `AGENTS.md` glossary: the design's five rows (`website`, `WhatsApp-community`, `WhatsApp-groep`, `Contact`, and the replaced problem report row from Task 4).
  - `testing.md`, "Seed data": the seeded links.

- [ ] **Step 1: Write the e2e test.** Run with `pnpm dev` running: `pnpm test:e2e e2e/contact.spec.ts`. Expected: PASS (the feature is built; this pins the flow).
- [ ] **Step 2: Update the guides.**
- [ ] **Step 3: Run.** `pnpm format && pnpm check && pnpm build`, then `pnpm test:e2e`. Expected: PASS.
- [ ] **Step 4: Commit, push, open the pull request** "Contact and support: WhatsApp links, Contact in the app, Werkt de app niet goed? (slice 5)". Its body ends with a section **For the maintainer** that carries the design's "Steps for the maintainer" 1–4, and the line your session's instructions give.

## Deploy

The migration adds three nullable columns; the deploy runs it before the services restart. No environment variable, no dependency, nothing to remove later. An open app and portal from before the deploy keep working: they ignore the new fields and never call `/api/contact`. After the deploy to production, the maintainer's steps in the pull request apply.

## Decisions made while planning

The design leaves these open; each changes what gets built.

1. **Validation details.** Besides the design's rules: no whitespace anywhere (a space in a path parses as `%20`), no username, password or port. The link is stored as typed (trimmed), never lowercased, because the invite code is case-sensitive. The website rule is the same shape with any host that has a dot.
2. **Only the edit forms get the fields.** Creating an organization or a working group does not take links; the request schemas for creating stay as they are.
3. **`GET /api/contact` lists groups and organizations without links,** as the design's example shows; the app leaves them out through one function, `contactSections`, which the Meer menu also uses to hide Contact.
4. **Refetching:** `useContact` reads again on every mount (opening Meer, opening Contact), like `useAppMap`; no live event, since a changed link sends none.
5. **Contact opened with no links** (a typed address) shows `Er zijn nog geen links ingesteld.`, and the loading text is `Contact laden…`.
6. **Audit sentences** use lower case inside the existing sentence ("Organisatie gewijzigd: Paddentrek Voorbeeldstad, website gewijzigd"), as `contactadres gewijzigd` does; the design's capitalized texts become these parts (the maintainer agreed, 9 December 2026).
7. **Portal lines** use a shared `LinkLine` in `packages/ui`, with a story. The organization page keeps its contact line ("Geen contactadres" when empty; the maintainer agreed, 9 December 2026).
8. **Seed data** gets made-up links (Voorbeeldstad and Noord), so a developer sees the Contact screen and its leaving-out rule (Zuid) without setting anything.
9. **The rename also updates `infra/alwaysdata/README.md`'s two verification rows,** which name the old button, so the staging checks match the screen.
10. **The design's "a coordinator of another group gets 404"** is tested by logging in the first coordinator of `cast.otherGroup` (no cast member has that role; the maintainer agreed, 9 December 2026).

## Deviations

Recorded while building. One line each: what, and why.

- 9 December 2026: the website rule does not require a path other than `/`. Task 1's own test accepts `https://paddentrek-voorbeeldstad.example`, whose path is `/`; the non-empty path stays a WhatsApp rule only.
- 9 December 2026: in `OrganizationFormValues` and `WorkingGroupFormValues` the link fields are optional and present only in edit mode, so create mode submits exactly what it did before; `changedFields` skips a link that is absent.
- 9 December 2026: `packages/ui/src/lib/contact.ts` also exports `hasContactSections`, the Meer menu's yes/no form of `contactSections`, so the menu and the screen still share one rule.
