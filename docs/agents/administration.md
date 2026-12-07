# Administration

Read this before touching organizations, working groups, adding people, membership requests in the portal, species or the administration tool (pnpm admin).

Design: `docs/superpowers/specs/2026-11-22-portal-administration-design.md` ("Organizations and working groups", "People", "The mail queue", "Membership requests in the portal", "Species"). See also [permissions.md](permissions.md) (roles, audit log, deleted accounts, last-admin locks), [frontend.md](frontend.md) (portal) and [mail.md](mail.md).

## Organizations and working groups

Functions: `packages/db/src/admin.ts`, `organizations.ts`, `managed-working-groups.ts`. Routes: `apps/api/src/routes/organizations.ts`, `working-groups.ts`, `memberships.ts`. Pages: `apps/portal/src/pages/`.

- **Endpoints.** `GET /api/organizations` (administered ones; all for a platform admin); `GET`, `PATCH /api/organizations/{id}` (name, `contactEmail`); `POST /api/organizations` (`adminEmail`, optional `contactEmail`); `POST /api/organizations/{id}/admins`; `DELETE /api/organizations/{id}/admins/{userId}`; `POST /api/organizations/{id}/working-groups` (`coordinatorEmail`); `GET /api/managed-working-groups` (all for a platform admin, every group of administered organizations, active coordinated groups; with member and pending request counts); `PATCH /api/working-groups/{id}` (name, city, `active`); `PATCH /api/memberships/{id}` (`isCoordinator`); `POST /api/working-groups/{id}/members` (see "Adding people"). The server makes every ID (administration, not a field write).
- **Names.** Names and cities go through `normalizeName` (trimmed, spaces collapsed). Organization names are unique ignoring capitals (`organizations_name_key` on `lower(name)`), working group names per organization (`working_groups_name_key` on `(organization_id, lower(name))`). A taken name, also by a concurrent create, is 409 `name_taken` with `issues[0].path` `name`. No `@` in a name or city (400), because the audit entry holds it.
- **Nothing is deleted.** A working group is switched off with `active: false`: its memberships give no rights (`getAccess`) and it leaves its members' `/api/me` (the app shows the picker if it was their only group); switching on gives it back. Both send `access-changed` to every member; a rename sends no event.
- **The contact address** (`organizations.contact_email`, optional) is where the app tells members to write, for example when they cannot delete their account. Admins and platform admins change it; the audit entry says only `contactChanged`.
- **The portal never decides itself.** `useManagedWorkingGroups`, `useOrganizations`, `useOrganization` and the mutations in `packages/api-client/src/administration.ts` refetch the administration queries and me after every change; `useAccessLiveUpdates` refetches them (`refetchAdministration`) on `access-changed`, `membership-requests-changed` and every stream (re)open. `mayManageWorkingGroup` and `administersOrganization` only decide which buttons show. A loaded list stays on a failed refetch.

### Errors

`packages/db/src/admin.ts` throws `AdminError` with a code; routes map it with `adminErrorToApiError(error, { email })` (or `mapAdminErrors`) in `apps/api/src/admin-errors.ts`, where `email` names the request field holding the address, so `issues` points at it. 409 codes: `last_organization_admin`, `last_coordinator`, `no_coordinator`, `person_outside_organization` (`issues` on the address field) and `name_taken` (as for species). Dutch texts: `packages/ui/src/lib/messages.ts`. A name or city empty after `normalizeName` is `invalid_name` (`field`: `name` or `city`), 400 `invalid_request` with `issues` on that field; the request schemas refuse it first, so only the administration tool meets it.

## Adding people

`addMemberByEmail` (`packages/db/src/add-members.ts`), route `POST /api/working-groups/{id}/members` (`apps/api/src/routes/working-groups.ts`), `AddMembersForm` and `AddMembersResults` (`packages/ui`), button and modal in `apps/portal/src/pages/add-members.tsx`.

- **Who.** `workingGroup.addMembers`: the group's coordinators, its organization's admins and platform admins; its volunteers get 403, anyone else 404. A switched-off group may be added to.
- **One outcome per address,** each in its own transaction, in list order after `normalizeEmailList` (trimmed, lowercased, empty lines dropped, doubles once):
  - `invalid`: not an address by `emailAddressSchema`; nothing written.
  - `added`: no account, or one that never logged in. A volunteer membership, `membership.added`, `access-changed` and the queued mail `added-to-working-group`; a new account has no name.
  - `already_member`.
  - `approved`: logged in with a pending request for this group; approved as by a coordinator, and the API sends the approval mail directly.
  - `invited`: logged in, without such a request.
- **Why someone who has logged in is only invited.** Adding would show the adder their name and phone number, and pull a person of another organization in without asking. They get one mail (`invited-to-working-group`, entry `membership.invited`) asking them to request the group themselves, in the app under Meer, Profiel, "Meld je aan bij nog een werkgroep". The answer holds only the typed address and outcome, never a name or phone number, whether or not the person is in this organization.
- **Limits,** both checked before the first address, so a refused list changes nothing: at most 200 addresses per request (`MAX_ADDRESSES_PER_REQUEST` in `packages/contracts`; 429 `too_many_addresses`, and the form refuses it first); at most 500 people added or invited per account in 24 hours, counted from its `membership.added` and `membership.invited` entries (429 `too_many_additions`). No second invitation mail for the same person and group within 24 hours (the answer is still `invited`). The same list twice, or one address from two people at once, gives one membership, one account and one mail.
- **Removing someone who never logged in deletes the account,** so a mistyped address does not stay behind: after the removal commits, `removeMembership` (`packages/db/src/members.ts`) calls `deleteAccount` with `onlyIfUnused` and the remover as `deletedBy`, in a second transaction. If that fails the removal stands: `DELETE /api/memberships/{id}` logs the result's `cleanupError` (error class and SQLSTATE only) and answers 204.
- **Asking for another group.** "Meld je aan bij nog een werkgroep" on Profiel opens `/more/profile/join` (`apps/mobile/src/screens/more/join-another-screen.tsx`), the picker over `otherWorkingGroups(me, directory)`; the hook `apps/mobile/src/lib/use-join-working-group.ts` is shared with the applicant's picker. While a request waits, Profiel shows "Je aanmelding bij {werkgroep} wacht op goedkeuring." with "Trek aanmelding in" instead of the button.

## Requests in the portal

`listReviewablePendingRequests` (`packages/db/src/membership-requests.ts`), route `GET /api/membership-requests` (`apps/api/src/routes/membership-requests.ts`), hook `useReviewableMembershipRequests` (`packages/api-client/src/membership.ts`), table `MembershipRequestTable` (`packages/ui`), page `apps/portal/src/pages/membership-requests-page.tsx`.

- **The list** holds the pending requests, with applicants' contact details, of every group the actor reviews: all for a platform admin, every group of administered organizations (inactive too), active coordinated groups; empty for anyone else. Sorted by organization and working group (both `COLLATE "nl-NL-x-icu"`), then oldest first. One table per group, with the organization's name after the group's when the list spans organizations. `refetchMembershipRequests` always refetches it, so `membership-requests-changed` reaches it.
- **The modal.** `?request=<id>` opens a `Modal` with `MembershipRequestDetail` (`confirmReject={false}`: "Wijs af" decides at once). Opening decides nothing; Escape, the cross or a click beside it closes it and removes `request` from the address (replacing the history entry). A decision toasts "{naam} is toegelaten tot {werkgroep}." or "De aanmelding van {naam} is afgewezen." and closes; another error stays in the modal. A request missing from the list is fetched once with `GET /api/membership-requests/{id}`: decided gives "Deze aanmelding is al behandeld.", not visible (404, 403) "Deze aanmelding bestaat niet meer.", both closing the modal; pending waits for a fresh list. One decided by someone else while open also gives "Deze aanmelding is al behandeld.". A late answer, after the user moved on or left, changes nothing.
- **Navigation.** "Aanmeldingen" follows Werkgroepen for everyone who manages something (`navigationFor`), badged with the sum of `pendingRequestCount` over `useManagedWorkingGroups` (`aria-label` "Aanmeldingen, {n} open").

## Species

`species` (`packages/db/src/schema/species.ts`), functions `packages/db/src/species.ts`, routes `apps/api/src/routes/species.ts`.

- **One official list for all organizations:** the one domain table not scoped by organization. Do not copy that to tenant data. Every logged-in user may read it (`GET /api/species`; not secret); only platform admins add or change one (`platform.manageSpecies`, 403 otherwise).
- **The first five come from the migration `official_species`** with fixed IDs (`officialSpeciesIds`), in every environment. Never edit it; later changes go through the portal and so the audit log. The seed adds no species.
- **Switched off, never deleted:** no delete function, no `DELETE` route; `PATCH /api/species/{speciesId}` with `active: false`. Counting screens (later) offer only active species; earlier counts keep a switched-off one.
- **Names** are stored as in a sentence ("gewone pad"), trimmed and collapsed (`normalizeSpeciesName`); the apps capitalize the first letter (`capitalizeFirst`). Both names are unique ignoring capitals: 409 `name_taken` with `issues[0].path` `dutchName` or `scientificName`. No `@`, because the audit entry holds it. Sorted by Dutch name `COLLATE "nl-NL-x-icu"`. The server makes the ID: administration, not a field write.
- **A change and its audit entry share one transaction;** a save that changes nothing answers 200 and writes no entry.

## Administration tool

`pnpm admin <command>` (source `apps/api/src/cli/`, release `api/dist/admin.js`) makes an environment's first platform admin and serves the maintainer in server emergencies; it can still do what the portal does. It needs only `DATABASE_URL`.

- **Commands:** `list`; `create-organization --name --admin-email [--contact-email]`; `create-working-group --organization <id> --name --city --coordinator-email`; `grant-platform-admin` and `revoke-platform-admin --email`; `grant-organization-admin` and `revoke-organization-admin --email --organization <id>`; `grant-coordinator` and `revoke-coordinator --email --working-group <id>`; `drain-import-error-log --id <id>` (the gunzipped error log of a failed drain import, or `no error log`; exit code 1 for an unknown ID); `--help`.
- **People are named by address.** Granting a role to an address without an account creates it (so the first platform admin exists before anyone logs in); `grant-coordinator` creates the membership. A typo thus makes a new account: the tool validates the address and prints `changed (new account for <address>)`, and the maintainer checks the address carefully. The create commands print the new ID first, then `new account for <address>` when they made the admin's or coordinator's account.
- `revoke-coordinator` keeps the person as a volunteer. The tool refuses to remove the last admin of an organization or last coordinator of an active group (`revoke-organization-admin`, `revoke-coordinator`); `grant-coordinator` refuses an inactive group.
- **After a restore from a backup** ([emergency-procedures.md](../emergency-procedures.md), "Restore the database from a backup"): `mark-restored --backup-taken-at <ISO 8601 with an offset>` records the restore (refuses a time in the future) and prints the new ID; `deleted-accounts-since --since <ISO 8601 with an offset>` prints the IDs of accounts deleted after that time, read from the audit log; `delete-account --user-id <id>` deletes one account as the system and prints `changed` or `unchanged` (already gone). When the person is the last coordinator, organization admin or platform admin, it deletes nothing, exits 1 and prints the blocker; no override.
- `list` marks ` [no admin]`, ` [no coordinator]` (an active group, data from before the rule) and ` [inactive]`.
- ID options must be UUIDs. Role commands print `changed` or `unchanged`; every change is audited as the system. No mail is sent.
- On the server: over SSH from the release directory (`infra/alwaysdata/README.md`, "Administration tool").
- Playwright tests make their own platform admin with `runAdmin("grant-platform-admin", "--email", address)` (`e2e/helpers/admin.ts`), not a seeded address, because all workspaces share one Mailpit inbox ([testing.md](testing.md)).
