# Contact and support (slice 5)

Date: 6 December 2026. Status: approved by the maintainer on 6 December 2026.

## Intent

Slice 5 of the plan is "Contact en ondersteuning": "Link naar de website en de WhatsApp-groep; procedure voor problemen en ondersteuning". Its v1 acceptance criterion: "Er is een duidelijke procedure voor problemen en ondersteuning. De app linkt naar de website en de WhatsApp-groep voor contact."

WhatsApp stays the place where volunteers talk (plan, section 11, "WhatsApp"). Paddentrek Enschede has one WhatsApp community with a group per working group. PadVinder only points there: it never reads or sends anything in WhatsApp. Today a volunteer has no screen that says where to go with a question. The only way out of the app is "Meld een probleem", which reaches the makers of PadVinder. A question like "I can't open drain 0412" does not belong there.

This design adds:

- **Three optional links:** the organization's website and its WhatsApp community, set by its admins, and a WhatsApp group per working group, also set by the admins. All three are set in the portal.
- **A Contact screen in the app** (Meer, Contact) that shows a member their links, with a fixed explanation of where to ask.
- **A clear procedure for problems:** ask in your working group's WhatsApp group, and report problems with the app itself through the form, renamed "Werkt de app niet goed?".

## Goals

- A member finds the WhatsApp group of their working group, the organization's community and its website in two taps (Meer, Contact).
- Only approved members see the links: never a visitor, an applicant, a public page or an export.
- Admins keep the links current themselves, without a developer. A leaked or changed link is replaced in the portal in a minute.
- The form for app problems says what it is for, so questions about drains or routes go to the working group instead of the makers.

## Non-goals

- Sharing to WhatsApp from PadVinder ("Deel in WhatsApp" for a coordinator's message or the evening summary; slices 12 and 15).
- Asking questions inside PadVinder, or a chatbot (plan, "Op termijn – ideeën").
- A text per organization that its admin writes for the Contact screen. The text is fixed for now (decided by the maintainer, 6 December 2026).
- Showing the organization's contact address on the Contact screen. It is on the website for whoever needs it (decided by the maintainer, 6 December 2026). The mails that mention it today keep doing so.
- Checking whether a link still works. PadVinder cannot see inside WhatsApp.
- Reaching a coordinator directly. Members see only a coordinator's name (AGENTS.md, "Multi-tenancy, permissions and privacy"), and that rule stays.

## Anti-goals

- **A link on a public page, in an export, in a log line, in an error report or in the audit log.** Anyone with a WhatsApp invite link can join the group and see its members' phone numbers.
- **PadVinder reading, sending or automating anything in WhatsApp.**
- **Copy that blames the volunteer or uses jargon.** No English, no "bug".

## Constraints

- v1 ships in January 2027; feature freeze around 1 February. This slice is small and must stay small.
- The API stays backward compatible (AGENTS.md, "API and versioning"): fields are only added.
- Permissions follow AGENTS.md, "Permissions in code": decisions only through `authorize`/`decide`, and a passkey confirmation for admin power.

## How WhatsApp invite links behave

Looked up on 6 December 2026 in WhatsApp's help pages and press reports. No official page describes community links in full, so treat these points with some care:

- **Anyone who has the link can join**, unless the group admin turned on "Nieuwe leden goedkeuren" (approve new members). Then an admin approves each request, link or not ([WhatsApp FAQ, group admin settings](https://faq.whatsapp.com/526742385997912/?cms_platform=web); [TechCrunch, March 2023](https://techcrunch.com/2023/03/21/whatsapps-new-feature-gives-admins-an-easier-way-to-control-who-can-join-a-group)).
- **Only group admins can create, share or reset a link.** Admins can stop other members from sharing it ([WhatsApp FAQ](https://faq.whatsapp.com/526742385997912/?cms_platform=web)). This is likely why the maintainer's share button is disabled.
- **Resetting a link kills the old one at once.** Nobody can join with it afterwards ([Android Police, Communities explainer](https://www.androidpolice.com/whatsapp-communities-explainer-user-guide/)).
- **Joining a community puts you in its announcement group.** From there, members can ask to join the community's other groups, if their admins allow it ([WhatsApp, building a safe community](https://www.whatsapp.com/communities/learning/buildingasafecommunity?lang=en)).
- **WhatsApp advises never to post an invite link on a public web page** ([WhatsApp FAQ, private and secure communities](https://faq.whatsapp.com/458610306367976?helpref=faq_content)).
- Group and community invite links both have the form `https://chat.whatsapp.com/<code>`.

## Approaches

**Where the links live:**

1. _Organization and working group (chosen)._ The organization has the website and the community link, and each working group has its group link. A volunteer lands directly in their own group. It matches the plan (section 11, "WhatsApp"), and it is one extra field.
2. _Organization only._ Only the community link, and volunteers find their group inside the community. Fewer links to keep and to leak, but every group's admin must make the group joinable within the community, and a new volunteer has to find the right group among several.

**Who a volunteer asks:**

1. _The working group's WhatsApp group first (chosen)._ People already talk there, and the coordinator reads along.
2. _The coordinator directly._ Rejected: it breaks the rule that members see only a coordinator's name.
3. _Only the organization's contact address._ Rejected: it puts every small question on the admins.

**The explanation on the Contact screen:**

1. _A fixed text in the app (chosen, for now)._ The procedure is the same for every organization, and an editable text means a field, a form and checks for little gain in v1.
2. _A text per organization, written by its admin in the portal._ More flexible, and closer to AGENTS.md, "Frontend" ("Content is managed in the portal, not in code"). It stays a candidate for later.

## Design

### The links

| Field                  | Dutch label in the portal | Belongs to    | Column                                 | Who sets it                                |
| ---------------------- | ------------------------- | ------------- | -------------------------------------- | ------------------------------------------ |
| `websiteUrl`           | Website                   | organization  | `organizations.website_url`            | the organization's admins, platform admins |
| `whatsappCommunityUrl` | WhatsApp-community        | organization  | `organizations.whatsapp_community_url` | the organization's admins, platform admins |
| `whatsappGroupUrl`     | WhatsApp-groep            | working group | `working_groups.whatsapp_group_url`    | the organization's admins, platform admins |

All three are nullable `text` columns, empty for every existing row. One migration adds them (adding columns only; nothing to remove later).

### Validation

One schema per kind, in `packages/contracts`, used by the request schemas and by the portal's forms. It is never written twice (AGENTS.md, "Shared code goes in `packages/`"):

- **A WhatsApp link** (`whatsappInviteUrlSchema`): trimmed. It must be `https:` with host exactly `chat.whatsapp.com` and a non-empty path, and at most 300 characters. A query string is allowed and kept: WhatsApp sometimes adds one when a link is copied. It catches a pasted chat text, a `wa.me` phone link or a link from somewhere else.
- **A website** (`websiteUrlSchema`): trimmed, `https:`, a host with a dot, at most 300 characters.
- **Empty:** `null` in a `PATCH` empties a field. The form sends `null` for an emptied field.

Dutch messages under the field:

- WhatsApp: "Plak de uitnodigingslink uit WhatsApp. Die begint met https://chat.whatsapp.com/."
- Website: "Vul een webadres in dat begint met https://."

The server answers an invalid value with 400 `invalid_request`, with `issues` pointing at the field (AGENTS.md, "API and versioning").

### Permissions

- **The organization's links** use the existing `organization.changeContact`: the organization's admins and platform admins may change them, and nobody else. They are contact fields like `contactEmail`, with the same people and the same passkey confirmation (24 hours).
- **The working group's link** uses the existing `workingGroup.manage`, like the group's name and city: the organization's admins and platform admins may change it, with the same passkey confirmation. Coordinators may not (decided by the maintainer, 6 December 2026: every change to a link needs an admin's passkey confirmation, so none goes without one). A coordinator of the group gets 403 `not_allowed`, as for the name today.
- **Seeing the links** on the Contact screen is a new permission, `contact.view`, with an organization as target. It is decided on `fieldRelationTo`: allowed for a member of one of the organization's active working groups and for its admins, hidden for anyone else. The platform admin flag alone gives nothing, like work in the field. Its `requiredConfirmation` is `none`: seeing your own organization's links is not admin power. `GET /api/contact` asks `decide` per organization the actor is connected to, and within an allowed organization lists only the actor's own active groups (see "API"). _(Author's call: AGENTS.md, "Permissions in code", allows decisions only through `authorize`/`decide`.)_

### API

- **`GET /api/organizations/{id}`** and the organization list gain `websiteUrl` and `whatsappCommunityUrl` (string or `null`). These answers already reach only the organization's admins and platform admins.
- **`PATCH /api/organizations/{id}`** takes `websiteUrl` and `whatsappCommunityUrl`, each optional and nullable, next to `name` and `contactEmail`. They are decided field by field, as today.
- **`GET /api/managed-working-groups`** gains `whatsappGroupUrl` (string or `null`) for each group. This list feeds the portal's working group page and already reaches only its coordinators and admins.
- **`PATCH /api/working-groups/{id}`** takes `whatsappGroupUrl` (optional, nullable), decided field by field:
  - `whatsappGroupUrl` falls under `workingGroup.manage` (admins), like `name`, `city` and `active`.
  - A coordinator who sends it gets 403 `not_allowed`.
- **New: `GET /api/contact`** (`preHandler: app.requireActor`). It answers the links the actor may see, and nothing else:

  ```json
  {
    "organizations": [
      {
        "id": "…",
        "name": "Paddentrek Voorbeeldstad",
        "websiteUrl": "https://voorbeeld.test",
        "whatsappCommunityUrl": null,
        "workingGroups": [
          {
            "id": "…",
            "name": "Voorbeeldstad Noord",
            "whatsappGroupUrl": "https://chat.whatsapp.com/VoorbeeldCode123"
          }
        ]
      }
    ]
  }
  ```

  - **Organizations** are those where the actor has a membership of an active working group, or is an admin.
  - **Working groups** are only the actor's own active groups, including groups without a link (`whatsappGroupUrl: null`). An admin without a membership gets the organization with an empty `workingGroups`.
  - An applicant with only a pending request gets an empty list.
  - Sorting is by organization name, then working group name, both `COLLATE "nl-NL-x-icu"` like the other lists.
  - The answer holds no person at all.

- `pnpm api:generate` regenerates the client. The app reads `/api/contact` through a query hook in `packages/api-client`.

The public directory `GET /api/working-groups` (used to choose a group when signing up) never gets the link.

### The Contact screen in the app

**Meer** gains "Contact" directly below "Leden", so above "Systeemstatus" (platform admins only) and "Werkt de app niet goed?". It is hidden when `/api/contact` has no link at all for this user (convenience only; the API decides). It opens `/more/contact`, a sub-screen like the others in Meer.

The screen, with made-up data:

```
Contact
─────────────────────────────────────
Een vraag of een probleem? Stel je
vraag in de WhatsApp-groep van je
werkgroep.

Meedoen in WhatsApp is vrijwillig. In
een groep zien de andere leden je
telefoonnummer.

Werkgroep Voorbeeldstad Noord
  [ Open de WhatsApp-groep ]

Paddentrek Voorbeeldstad
  [ Open de WhatsApp-community ]
  [ Naar de website ]
```

- **Order:** first the working groups (each heading "Werkgroep {naam}", with its button), then per organization its heading and its buttons. A member of several groups sees each group that has a link. A member of two organizations sees both, sorted as the API answers.
- **Leaving things out:**
  - A group without a link is left out, heading and all.
  - An organization with neither link is left out.
  - The first paragraph ("Een vraag of een probleem? …") is shown only when at least one working group link is shown.
  - The second paragraph ("Meedoen in WhatsApp is vrijwillig. …") is shown when at least one WhatsApp link is shown.
  - _(Author's call: without a group link, telling people to ask in the group points nowhere.)_
- **The buttons** are large links (`h-14`, like the Meer items), opened with `target="_blank"` and `rel="noopener noreferrer"`. The phone decides whether WhatsApp or the browser opens. The screen does not link to "Werkt de app niet goed?" and does not show the contact address (maintainer, 6 December 2026).
- **Loading and errors** follow the other sub-screens of Meer: a loading text, and `LoadError` with "Probeer opnieuw" when the list never loaded.

### The portal

- **Organization page.** Under the name, next to "Contactadres: …", two lines: "Website: {link}" and "WhatsApp-community: {link}". A missing one says "Website: niet ingesteld" or "WhatsApp-community: niet ingesteld". The existing "Wijzig" form (`OrganizationForm`) gains the fields "Website" and "WhatsApp-community". Emptying a field and saving removes the link.
- **Working group page.**
  - Under the city, a line "WhatsApp-groep: {link}" or "WhatsApp-groep: niet ingesteld", for everyone who sees the page.
  - The existing "Wijzig" form for admins (name and city) gains the field "WhatsApp-groep". Coordinators see the line, not the form. Emptying the field and saving removes the link.
- **Help text** under the WhatsApp fields: "De uitnodigingslink uit WhatsApp. Alleen leden van deze werkgroep zien hem in de app." for the group, and "… Alleen leden van de werkgroepen van deze organisatie zien hem in de app." for the community.
- **Link text** in the portal shows the whole link and opens it in a new tab with `rel="noopener noreferrer"`.
- **The portal has no Contact screen.** Volunteers use the app. The links appear in the portal only where they are set. _(Author's call; the plan's rights table marks the portal "Ja" for seeing the links, which the edit pages cover for those who use the portal.)_
- **Passkey confirmation:** nothing new. These pages already need an admin's confirmation to load (`organization.view`, `admin.listAdministered`), and the links come with them. An unconfirmed admin who changes a link gets the passkey modal on save, as for the other changes on these pages.

### Audit log and privacy

- **The link itself never goes into the audit log, a log line or an error message.** It works as an invitation, so it is treated like a secret.
- **A change of the organization's links** adds to the existing `organization.updated` entry: `websiteChanged: true` and `whatsappCommunityChanged: true`, like `contactChanged`.
- **A change of the group's link** writes `working_group.updated` with `whatsappGroupChanged: true`.
- **The audit log page** shows them in Dutch: "Website gewijzigd", "Link naar de WhatsApp-community gewijzigd", "Link naar de WhatsApp-groep gewijzigd".
- **A `PATCH` that sends the same link** as the one stored changes nothing and writes no entry, as for `contactEmail` today.
- **Request logs** hold path and query only, so a link in a request body never reaches them.
- **Not in any export or download** (the drain download does not touch these tables). The backups hold them, like every other column.
- **Not public:** no public page shows them.

### When a link leaks or changes

An admin of the organization (a coordinator asks one):

1. Resets the link in WhatsApp. The old link stops working at once.
2. Pastes the new link into PadVinder, on the organization page or the working group page.

Members who open Contact after that get the new link. Until step 2, the app shows the dead link: WhatsApp then says the link is no longer valid. If the link may be in strangers' hands, an admin can also turn on "Nieuwe leden goedkeuren" in WhatsApp.

### The procedure for problems and support

1. **A question or a problem in the field or about your working group** (a drain you can't find, a stuck lid, a question about a route): ask in your working group's WhatsApp group. The coordinator reads along. The Contact screen says this.
2. **Something personal or about your account:** write to the organization's contact address. It is on the organization's website and in the mails PadVinder sends. The app does not show it (maintainer, 6 December 2026). A member who cannot delete their account still sees it in the app, as today.
3. **The app itself does not work properly:** Meer, "Werkt de app niet goed?" (or the same button in the portal header). The report reaches the makers of PadVinder. Sentry mails the maintainer for every new report on production ([monitoring.md](../../agents/monitoring.md), "Problem reports").

What PadVinder staff do with a report: the maintainer reads it from the mail, and answers by mail when the person ticked to send their name and address along. A report without them gets no answer. The form already says so through its checkbox. No promised response time. _(Author's call: a support desk with hours is not in reach for a volunteer project.)_

### Renaming "Meld een probleem"

"Meld een probleem" becomes **"Werkt de app niet goed?"** (decided by the maintainer, 6 December 2026). It says the form is for problems with the app, not for questions about drains or routes.

- **What changes:** `problemReportTitle` in `packages/ui` (the form's heading, also on the crash screen), the item in the app's Meer menu, and the button and modal in the portal header.
- **What stays:** the thanks after sending, "Bedankt, je melding is verstuurd.".
- **Updated in the same pull request:** the glossary row in `AGENTS.md`, the mentions in [monitoring.md](../../agents/monitoring.md), "Problem reports", and the tests and e2e specs that look for the old name. Screenshots that show it are made again with `pnpm screenshots:update`.
- **The identifiers** (`problemReport`, `/more/report-problem`, `POST /api/problem-reports`) stay as they are: renaming them gains nothing and touches the API.

### Glossary

Added to `AGENTS.md`, "Glossary":

| Dutch (UI)              | English (code)         | Meaning                                                                                       |
| ----------------------- | ---------------------- | --------------------------------------------------------------------------------------------- |
| website                 | `websiteUrl`           | The organization's own website, shown to its members on Contact                               |
| WhatsApp-community      | `whatsappCommunityUrl` | The invite link of the organization's WhatsApp community. Only members see it                 |
| WhatsApp-groep          | `whatsappGroupUrl`     | The invite link of a working group's group in that community. Only the group's members see it |
| Contact                 | `contact`              | The screen in Meer with a member's WhatsApp links and website, and where to ask               |
| Werkt de app niet goed? | `problemReport`        | Replaces "Meld een probleem": a message about the app to the makers of PadVinder              |

### Tests

As AGENTS.md, "Tests" requires:

- **Contracts:**
  - `whatsappInviteUrlSchema` accepts a plain link and one with a query string.
  - It refuses `http:`, `wa.me`, another host, an empty path, text around the link and 301 characters.
  - `websiteUrlSchema` accepts `https://` and refuses `http:`.
- **API, against PostgreSQL:**
  - `PATCH` on an organization sets and empties both links. An organization admin from another organization gets 404, a coordinator 404, an invalid link 400 with `issues`.
  - `PATCH` on a working group: an organization admin and a platform admin set and empty the link; a coordinator of the group gets 403; a coordinator of another group 404; an admin of another organization 404; an unconfirmed admin `passkey_required`.
  - The audit entries carry the flags and never the link; an unchanged link writes no entry.
  - `GET /api/contact` returns:
    - for a volunteer, only their own active groups and their organization's links;
    - nothing of another working group or organization;
    - for an applicant, an empty list;
    - for an admin without a membership, the organization without groups;
    - for a platform admin without membership or admin row, an empty list;
    - no group that is inactive.
  - The raw JSON is tested.
- **`rules.ts`:** `contact.view`: allowed for a volunteer, a coordinator and an admin of the organization; hidden for a platform admin without a membership or admin row, and for someone of another organization; `requiredConfirmation` is `none`.
- **`GET /api/working-groups`** (the public directory) never has `whatsappGroupUrl`.
- **App:**
  - Component tests for the Contact screen: the leaving-out rules, the two paragraphs, `target` and `rel` on the buttons.
  - The Meer menu: Contact shown and hidden, in the right place.
- **Portal:**
  - Component tests for the new lines and form fields. A coordinator sees the group's link but no "Wijzig".
- **Stories:** the Contact screen's content and the forms with the new fields get Storybook stories with fixture data (their visual tests).
- **Playwright:**
  1. An organization admin sets the group link in the portal.
  2. A volunteer of that group sees it in the app under Meer, Contact.
  3. A volunteer of another group does not.
- **Migration:** run against a database with organizations and working groups in the old shape; the new columns are `null`.

## Steps for the maintainer

1. After the deploy to production, the organization admin of Paddentrek Enschede sets the website and the community link on the organization page.
2. The organization admin gets each group's invite link from a WhatsApp admin of that group (often its coordinator) and pastes it on the working group page. If a group has no link yet, a WhatsApp admin of the group makes one: group info, "Uitnodigen via link".
3. Consider turning on "Nieuwe leden goedkeuren" in each WhatsApp group, so a leaked link alone lets nobody in.
4. Before the v1 release, try the Contact buttons on a real iPhone (installed on the home screen) and an Android phone: does WhatsApp open on the group's invite?

## Known limits

- A link that was reset in WhatsApp but not yet in PadVinder shows a dead link until someone updates it.
- A member who leaves a working group in PadVinder stays in the WhatsApp group until a WhatsApp admin removes them. PadVinder cannot do that.
- Someone who once opened a link can pass it on. Only resetting it in WhatsApp stops that.

## Left to the builder

- The exact layout of the Contact screen and the portal lines, within the copy and order above.
- How the hook for `/api/contact` is refetched (on opening Meer is enough; links change rarely).
- Whether `OrganizationForm` grows two fields or a separate dialog, as long as the labels and messages above hold.
