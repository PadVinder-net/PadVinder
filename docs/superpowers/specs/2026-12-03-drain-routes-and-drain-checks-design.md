# Drain routes and drain checks (slice 4)

Date: 3 December 2026. Status: draft, in conversation with the maintainer (2 and 3 December 2026).

## Intent

Slice 4 of the plan ("Puttenroutes en putcontrole") is what the 2027 season is for. Volunteers walk a drain route, look into each drain, help the animals out, and record what they found. The 2027 season is the baseline measurement of "Pad uit de put": in 2028, after the municipality places ladders, the same measurement is repeated and compared. The 2027 season cannot be redone, so the first rule of this slice is that a check is never lost or counted twice, and the second is that the data supports a fair before/after comparison: empty checks count, the time since the previous check is known, and the effort per drain is visible.

Slices 3a and 3b built the drains, the drain routes (`transects` of kind `drain`, with their drains in walking order in `transect_drains`) and the Kaart tab in the app (`GET /api/map`). This design adds, in the order a volunteer meets them:

- **The safety test** for the season, with temporary content written into the code. The plan puts it in slice 2, which was to be designed after this one; the maintainer moved a minimal version into this slice, enabled from the start (2 December 2026), so that the rule "only after the test" holds from the first check. Managing test versions and texts in the portal stays for slice 2.
- **Rounds** on a drain route: Start ronde, the drains in walking order, Stop ronde with a summary, and automatic closing.
- **Drain checks**: Dieren (animals per species, alive and dead), Leeg, or Niet gelukt with a reason; inside a round or on their own.
- **The queue on the phone** that keeps every write until the server has it.
- **Check status** per drain and per route, derived from the checks, shown on Vanavond, on the Kaart tab and in the portal.

## Goals

- A volunteer with a valid safety test picks a drain route on Vanavond, taps Start ronde, checks the drains in walking order, and taps Stop ronde. Every check reaches the server once, also when the connection drops for a while or the app is closed and opened again.
- A check records what the before/after comparison needs: drain, moment of the action and moment of arrival, who, the position with its accuracy, the outcome, and animals per species and condition. An empty drain is stored as a check of its own, never as a missing one.
- Per drain and per route, everyone in the organization sees when it was last checked and whether it is due, without anyone entering a status.
- The check screen works with one hand and wet fingers: no keyboard for counting, large targets, few steps, and the most common outcome (Leeg) in one tap.
- Someone who checks the wrong drain or mistypes a count can correct or remove their own check for 24 hours.
- Coordinators and admins see in the portal how often each drain was checked this season and which drains keep failing, so they can steer during the season.

## Non-goals

- Photos, also for "Onbekend" (v1.1, decided by the maintainer on 3 December 2026). The storage interface is not built in this slice.
- Coordinators or admins correcting someone else's check, and reviewing checks (v1.1).
- "Download controles" or any export of checks (decided on 3 December 2026: not in v1; the research export is slice 17). The data is safe in the database and the backups.
- The emptying calendar and "Laatste lediging". Nothing shows it until the municipality's data or feed exists (the maintainer, 3 December 2026).
- Managing the safety test in the portal: versions, texts, the declaration per organization (slice 2 and later).
- Content management for drain type instructions and their videos.
- Background Sync on Android (issue #72) and a reminder about checks waiting on the phone (issue #71).
- Recording the second person of a pair (the maintainer, 2 December 2026).
- Coloring drains on a map by check status (the maintainer, 3 December 2026: busy and hard to understand).
- A drain along a regular (toad) transect offered during a toad round (v1.1, slice 6).
- The Resultaten tab ("mijn eigen bijdrage").
- Offline registration. The queue covers short interruptions; it is not an offline mode.
- A setting "tijdelijk niet te controleren" for a drain that keeps failing.

## Anti-goals

What would make this a failure even if it works:

- A check that was saved on the phone never reaches the server, or reaches it twice.
- A check that the server refuses disappears without the person knowing.
- An empty drain that is indistinguishable from a drain nobody looked at.
- "Dieren per dag" computed from the moment a check arrived instead of the moment it was made.
- Someone without a valid safety test records a check or starts a round, through the app or directly through the API.
- One stuck drain keeps its whole route "aan de beurt" for the rest of the season.
- A round forgotten on someone's phone keeps a route "wordt nu gelopen" all night.
- The check screen opens the keyboard to count animals, or puts a destructive button where a wet thumb lands by accident.
- A position recorded outside a check: a walked track, a position in a log line, or a position kept after the person leaves the screen.

## Constraints

- Everything in `AGENTS.md`, in particular "Data integrity" (client-made UUIDv7 IDs, idempotent writes, buffering, effort always recorded, check status derived), "Time" (`observedAt` and `receivedAt`, Amsterdam day boundaries), "Location and geometry", "Multi-tenancy, permissions and privacy", the passkey rules, and the platform table (no Background Sync and no vibration on iPhone, the wake lock from iOS 18.4 in an installed app).
- 3a and 3b as they are on `main` (pull requests 62 to 70): `drains`, `transects`, `transect_drains`, `GET /api/map`, the Kaart tab with its sheets, `useMapSelection`, the position hook `apps/mobile/src/hooks/use-position.ts`, and the location intro sheet.
- Content the maintainer does not have yet is a constant in TypeScript for now (the maintainer, 2 December 2026): the check status thresholds, the failure reasons, the safety test, and the drain type instructions. `AGENTS.md` says content is managed in the portal; these are the agreed exceptions until the real content exists.
- The repository is public: species pictures and videos must be our own or under a free licence with attribution, and show no real drain locations that matter. Seed rounds and checks are made up.

## What browsers do

Looked up on 3 December 2026.

- **Background Sync** (sending the queue from the service worker after the app was closed): Chrome on Android supports it; Safari does not, and WebKit's position is "opposed" ([caniuse](https://caniuse.com/wf-background-sync), [web-features explorer](https://web-platform-dx.github.io/web-features-explorer/features/background-sync), [WebKit bug 201866](https://bugs.webkit.org/show_bug.cgi?id=201866)). This slice sends only from the open app (issue #72).
- **Scheduled local notifications** do not exist on the web: Chrome's Notification Triggers API finished its origin trial and was never launched ([Chrome docs](https://developer.chrome.com/docs/web-platform/notification-triggers)). See issue #71.
- **An iPhone suspends a PWA** soon after it goes to the background, and often ends it (a phone call, the camera). Memory is lost then; IndexedDB is kept. That is why the queue lives in IndexedDB and why the app reopens a running round by itself (when it has a connection; see "The round").
- **Wake lock**: the Screen Wake Lock API is in Chrome on Android and in Safari; in an installed iPhone app it works from iOS 18.4 (`AGENTS.md`, platform table). Where it is missing, the screen may dim; nothing else depends on it.
- **Location**: as in the 3b design ("What browsers do with location"). The position hook of 3b is reused.
- **`backdrop-filter`** (the blur on the species tiles) needs `-webkit-backdrop-filter` in Safari, and its combination with a mask must be tried on a real iPhone; if it looks wrong there, the tile keeps only the gradient.

## Approaches

Decided with the maintainer; the alternatives are kept so a later reader knows why.

**The safety test and this slice** (2 December 2026). Considered: (A) the rule in the permission module, answering "yes" until slice 2 exists; (B) slice 4 waits for slice 2; (C) slice 4 without the rule, slice 2 adds it. The maintainer chose A, but enabled from the start, with temporary content: the rule holds from the first check, and only the content waits.

**Does every check belong to a round?** (2 December 2026). Considered: (A) always inside a round on a drain route; (B) a check may also stand alone. The maintainer chose B. A check records its own drain, person, moments, position and outcome, so the comparison does not need the round; the round adds a start, a stop, "wordt nu gelopen", and which drains of the route went unchecked.

**What decides a route's check status** (2 December 2026). Considered: (A) its drains; (B) its latest round. Chosen: A, because single checks count and a half-walked round must not mark the whole route as checked; with the rule for failed attempts below, so one stuck drain does not hold the route back.

**Photos** (3 December 2026). Considered: (A) none in v1; (B) one optional photo per check, required with "Onbekend". The maintainer chose A; photos come in v1.1 together with the storage interface.

**How animals are counted** (3 December 2026). Considered: rows with a counter for alive and dead per species; only the animals found, picked one by one; one counter per row with an alive/dead switch; typing the number; and tiles per species. The maintainer chose tiles with pictures, where "+1 levend" and "+1 dood" become a counter after the first tap: few taps for the common case, no keyboard.

**The queue** (3 December 2026). Considered: (A) in IndexedDB; (B) in memory. Chosen: A, because an iPhone ends a PWA in the background and a check in memory would be lost.

**Background sending on Android** (3 December 2026). Not in v1 (issue #72): it helps one platform, needs its own service worker code just before the season, and the iPhone needs the in-app reminder anyway.

**Corrections** (3 December 2026). Considered: (A) only one's own check, for 24 hours; (B) also coordinators and admins in the portal. Chosen: A; B comes with the review in v1.1.

**A running round without a connection** (3 December 2026). Considered: (A) the phone keeps a copy of the round (route, drains in walking order, species) so it reopens and works in a dead spot; (B) the round screen needs a connection to open, and only the queue is kept. The maintainer chose B, to try without the copy first.

**Drain colors on the map** (3 December 2026). Considered: (A) drains in the color of their status; (B) drains keep their route's color, status in words. The maintainer chose B.

**Drain type videos** (3 December 2026). Considered: uploads in the portal; links to a video service; static files we make. The maintainer chose static files, no content management yet.

## Design

### Seasons

A season runs from 1 November to 31 October and is named after the year it ends in: season 2027 is 1 November 2026 up to and including 31 October 2027 (the maintainer, 2 December 2026). The boundary is midnight in Europe/Amsterdam. `seasonOf(moment)` in `packages/contracts` is the one function that decides it.

### The safety test

**When.** At least once per season (the maintainer). A clearance counts for the season it was passed in, for that person, in every organization. Without a valid clearance a person may do nothing with drains: no round, no check, alone or in a round (the maintainer, 2 December 2026: "Nothing. Doesn't count as a check"). Viewing Vanavond and the Kaart tab stays open. The rule holds for volunteers, coordinators, organization admins and platform admins alike.

**Content.** One test for all organizations, in `packages/contracts` (`SAFETY_TEST`), with a version number. It has three parts, each a full screen in the app, in this order:

1. **Uitleg: zo controleer je een put**
   1. Ga altijd met z'n tweeën. Draag allebei een veiligheidshesje. Zet pionnen neer als dat kan.
   2. Neem mee: een puthaak, een lang, stevig schepnet, zachte waterdichte handschoenen, een emmer en je telefoon.
   3. De één let op het verkeer, de ander opent de put.
   4. Kijk eerst naar de wand: welke dieren zie je, en hoeveel?
   5. Schep daarna de hoeken, de bodem en het midden leeg. Doe de dieren in de emmer. Duikt een kikker weg? Probeer het nog een keer.
   6. Tel de dieren in de emmer en vul de controle in de app in. Is de put leeg? Vul dan "Leeg" in.
   7. Sluit de put weer goed af.
   8. Laat de dieren vrij bij het dichtstbijzijnde water, zoals een sloot of vijver.

   Is het niet veilig, bijvoorbeeld door een auto op de put, druk verkeer of een rooster dat vastzit? Laat de put dan zitten en kies "Niet gelukt".

2. **Toets.** Six questions, one per screen, each with large answer buttons. A wrong answer shows the step it is about and lets the person answer again; the test is passed when all six are answered right. The right answers are marked with ✓.
   1. Met hoeveel mensen controleer je een put? Alleen · Altijd met z'n tweeën ✓ · Met wie er net is
   2. Wat doe jij terwijl de ander de put opent? Ik let op het verkeer ✓ · Ik tel alvast de dieren · Ik loop door naar de volgende put
   3. Er staat een auto op de put. Wat doe je? Ik wacht tot de auto weg is, hoe lang het ook duurt · Ik kies "Niet gelukt" en ga verder ✓ · Ik trek het rooster er toch uit
   4. Je vindt niets in de put. Vul je dat in? Nee, ik vul alleen dieren in · Ja, als "Leeg" ✓
   5. Waar laat je de dieren vrij? Bij het dichtstbijzijnde water ✓ · In de volgende put · Thuis in de tuin
   6. Wat doe je met de put als je klaar bent? Open laten, zodat dieren eruit kunnen · Weer goed afsluiten ✓

3. **Verklaring.** The person ticks all three statements, then taps "Ik ga akkoord".
   - Ik doe mee als vrijwilliger, op eigen risico. De werkgroep, de coördinatoren en de betrokken organisaties zijn niet aansprakelijk voor schade, letsel of ongelukken.
   - Ik ben zelf verantwoordelijk voor mijn veiligheid en houd me aan de verkeersregels.
   - Ik werk zoals hierboven staat.

   Below the statements, as text (the maintainer, 2 December 2026: the insurance of Paddentrek Enschede is in v1, written into the code; per organization later):

   > **Verzekering**
   > Je bent verzekerd. Eerst via je eigen verzekering. Keert die niet uit? Dan heeft de gemeente Enschede een vrijwilligersverzekering als vangnet.
   >
   > 1. Kijk eerst of je de schade kunt melden bij je eigen verzekering of bij die van de organisatie. Keert die niet uit? Dan moet je dat op papier laten zien.
   > 2. Vul het schadeformulier in en mail het naar info@m-pact.nl. M-Pact neemt contact met je op en geeft de schade door aan de gemeente.
   > 3. De gemeente meldt de schade bij Centraal Beheer. Die neemt contact met je op.
   >
   > Meer informatie: https://www.m-pact.nl/blog/vrijwilligersverzekering

Every screen of the test says "Voorlopige tekst" until the real protocol exists. The texts come from the page Pad uit de put of Paddentrek Enschede and the two documents it links (the disclaimer and the volunteer insurance), read on 2 December 2026. Other organizations see the Enschede insurance text too; acceptable while Enschede is the only user.

**Where it is taken.** From the bar on Vanavond ("Doe eerst de veiligheidstoets", with "Start"), from Meer ("Veiligheidstoets"; with a valid clearance it shows "Gedaan op {datum}" and the texts to read again), and from the action sheet that Start ronde and Controleer show without a valid clearance: "Doe eerst de veiligheidstoets. Je mag putten pas controleren als je de toets van dit seizoen hebt gedaan.", with "Start de toets" and "Niet nu". Start ronde and Controleer are never disabled (the maintainer). After passing from the action sheet, the app goes on to the round or the check it was asked for. The test opens full screen, over the tab bar, with "Sluit" at the top left; closing it keeps nothing.

**What is stored.** `safety_clearances`: `id` (made by the app, UUIDv7), `user_id`, `season`, `test_version`, `passed_at` (the tap on "Ik ga akkoord", from the phone), `received_at`. Passing is not queued (the maintainer, 3 December 2026): the person must know at once whether they may check drains. The app grades each question as it is answered, from the shared `SAFETY_TEST`, so the test itself needs no connection; "Ik ga akkoord" sends the clearance directly and needs one. The request carries the six answers; the server checks them again against `SAFETY_TEST` (400 when one is wrong), so a changed client cannot skip the test _(author's call)_. The request is idempotent by its ID, so a resend after a lost answer stores one clearance. Without a connection, "Ik ga akkoord" says "Je bent offline. Probeer het opnieuw als je weer verbinding hebt." and keeps the answers and ticks on screen; only a stored clearance opens the round or the check that was asked for. A clearance is valid when its season is the current season and its version is at least `SAFETY_TEST.minimumVersion`; raising that number in code makes everyone take the test again _(author's call; for when the real protocol replaces the temporary one)_. The version identifies the exact texts accepted. Passing is the person's own registration: no audit entry (see "History and the audit log"). `GET /api/me` gains `safetyClearance: { season, passedAt } | null` for the current season.

### Permissions

New members of the `Permission` union, decided in `decide` like every other:

- `round.start` (target: the transect): members of the transect's working group and admins of its organization; the transect must be of kind `drain`, else 409 `transect_not_walkable`. A start for a transect that was switched off is still accepted: the tap may have come before the switch, and refusing it would strand the round's checks _(author's call)_.
- `round.stop` (target: the round): the person who started it.
- `drainCheck.record` (target: the drain's organization): members of any active working group of the organization and its admins.
- `drainCheck.change` (target: the check): the person who made it, within 24 hours (see "Corrections").
- `safetyTest.pass`: everyone logged in.
- `drainCheck.list` (target: the drain's organization): coordinators of a working group of the organization, its admins and platform admins; volunteers get 403. For the portal's list of a drain's checks.

`round.start` and `drainCheck.record` need a valid safety clearance: `decide` answers `forbidden` with the code `safety_test_required` (403) without one, after the roles allow the action, so an outsider still gets 404. The actor gains `safetyClearanceSeason`, loaded with the actor. A platform admin's flag gives nothing here: like the map of 3b, only a membership or an admin row counts.

`requiredConfirmation` is `none` for all six _(author's call)_: these are field actions, and an organization admin walking a route needs no passkey, as viewing drains needs none (the maintainer, 1 December 2026). `drainCheck.list` needs none either, like `drain.view`.

### Data model

All tables are scoped by organization, with IDs made by the app (UUIDv7) for everything written from the field.

**`rounds`**: `id`, `organization_id`, `transect_id`, `user_id`, `started_at` (the tap on Start ronde), `ended_at` (null while running), `ended_by` (`person` or `system`), `last_activity_at` (the later of `started_at` and the newest `observed_at` of its checks, kept by the server), `received_at`. A person has at most one running round: when a new round arrives while an earlier one of the same person still runs, the server ends the earlier one at its `last_activity_at` with `ended_by` `system`. A round is never deleted.

**`drain_checks`**: `id`, `organization_id`, `drain_id`, `round_id` (null for a check on its own), `user_id`, `observed_at` (the tap on Bewaar, Leeg or the reason; from the phone), `received_at`, `outcome` (`animals`, `empty`, `failed`), `failure_reason` (`car_on_drain`, `grate_stuck`, `traffic`, `water_or_leaves`, `other`; only with `failed`), `failure_text` (the text with `other`), `note` (Opmerking, optional), `location` (point, WGS84, nullable), `location_accuracy_m` (nullable), `updated_at`, `deleted_at`, `deleted_by`. A check without animals is a row like any other.

**`drain_check_animals`**: `drain_check_id`, `kind` (`species`, `unknown`, `other`), `species_id` (with `species`), `other_name` (with `other`; trimmed, spaces collapsed, lowercased, at most 50 characters, no `@`), `condition` (`alive`, `dead`), `count` (at least 1). One row per animal and condition; a check with outcome `animals` has at least one row, the others none.

**`safety_clearances`**: see "The safety test".

**What the server writes, not the phone:** `received_at`, `last_activity_at`, `updated_at`, `ended_by`. The time of the action always comes from the phone and is what status, "dieren per dag" and reports use; `received_at` is kept to detect a wrong phone clock. An `observed_at` more than 5 minutes in the future of `received_at` is refused (400) _(author's call)_.

### Writes and the queue

Every write from the field goes through one queue on the phone: starting and stopping a round, and creating, changing and removing a check. Passing the safety test is not a field write: it is sent directly (see "The safety test").

**The server side.** `POST /api/rounds`, `POST /api/rounds/{roundId}/stop`, `POST /api/drain-checks`, `PATCH /api/drain-checks/{checkId}` and `DELETE /api/drain-checks/{checkId}`, and `POST /api/safety-clearances` (sent directly, not queued). Each follows the reference example (`POST /api/membership-requests`): a `POST` with an ID the server has answers 200 with the stored record and changes nothing; an ID of someone else's record is 409; a `PATCH` that changes nothing answers 200 and changes nothing; a `DELETE` of a removed check answers 204 again. Stopping a stopped round answers 200 and keeps its first `ended_at`. A check for a round that the system closed in the meantime is accepted into that round and does not reopen it. A check whose round the server does not know is 409 `round_unknown`, which the queue treats as "try again later" (the round's own request is ahead of it in the queue). If the round's start is refused for good (for example because the person lost their membership while it waited), the queue sends that round's checks on their own, without `round_id`, and the server decides each one by `drainCheck.record` _(author's call: a check is never lost because of its round)_.

**The phone side.** A queue in IndexedDB, per account, in `apps/mobile/src/lib` (a device feature in its own module):

- Items are sent one at a time, oldest first, while the app is open: at once, again when the connection returns (`online`), when the app comes to the front, and after a pause that grows from 2 to 30 seconds.
- A network error, a 5xx, 408, 429 and `round_unknown` leave the item in the queue for the next try.
- 401 (logged out) keeps the whole queue; it is sent after the same account logs in again. Another account never sends it.
- Any other 4xx (for example `safety_test_required` after the season turned, or `check_locked`) stops that item for good: it stays on the phone marked as refused, with the answer's code, and is never thrown away silently.
- What the screens show combines the server's answer with what is still in the queue, so a check shows in the round's list the moment Bewaar is tapped.

**The connection bar.** A sticky bar at the top of every screen of the app, the round and the check screens included (the maintainer, 3 December 2026):

- Without a connection: a broken-wifi icon and "Offline"; with something waiting, the subtitle "{n} controles nog te versturen" ("1 controle nog te versturen").
- With a connection while the queue is not empty: "Versturen…" with the same subtitle.
- With a refused item: "{n} controle(s) is niet bewaard"; a tap opens a sheet that lists each one (drain number, time, outcome) with the reason in Dutch, by code, and "Verwijder" per item after a question.
- Nothing when the connection is there and the queue is empty.

The app counts a request that failed on the network, or `navigator.onLine` false, as offline _(author's call)_.

Stop ronde with items still waiting says "Je bent offline. {n} controles moeten nog verzonden worden. Open PadVinder als je weer verbinding hebt." ("1 controle moet nog verzonden worden"; the maintainer, 3 December 2026). The round still ends on the phone; its stop goes through the queue like the rest.

### Check status

Derived on every read, never stored as input. Days are calendar days in Europe/Amsterdam between today and the date of the moment. The two numbers are constants in `packages/contracts` (the maintainer: 7 days "for now", a constant in code).

**A drain** (from its newest check with outcome `animals` or `empty`, removed checks left out):

| Status (Dutch)      | When                                              |
| ------------------- | ------------------------------------------------- |
| `net gecontroleerd` | today or yesterday (`DRAIN_RECHECK_DAYS` 2)       |
| `kan weer`          | 2 to 6 days ago                                   |
| `aan de beurt`      | 7 days ago or more (`DRAIN_DUE_DAYS` 7), or never |

A failed attempt does not change a drain's status: a drain nobody could open stays due, which is true, since no data came from it. Its newest failed attempt, when newer than its newest check, shows as "Laatste poging: niet gelukt ({reden}), {wanneer}". A drain is **"3x niet gelukt"** when its three newest attempts all failed.

**A route** (from its drains, the maintainer's choice): each drain's newest attempt counts, failed ones included; the route takes the status of the drain whose newest attempt is oldest, and "Laatste controle {n} dagen geleden" names that age. A drain never attempted makes the route `aan de beurt`. So a route walked last night where one drain was stuck is `net gecontroleerd`, and the stuck drain stays visible on its own. A route with a running round of anyone shows **`wordt nu gelopen`** instead, with "{naam}, sinds {tijd}".

**"Dieren per dag"**, for later reports: the animals of a check divided by the days since the previous check of that drain with outcome `animals` or `empty`, by `observed_at`. A failed attempt does not reset that clock. Nothing in this slice shows it; the data model must support it.

### Corrections

- Only the person who made a check may change or remove it, up to 24 hours after its `received_at` (the maintainer, 3 December 2026). Later: 409 `check_locked`.
- A change replaces the outcome, the reason, the texts and the animals as a whole (`PATCH` with those fields); the drain, the round, the moment and the position never change. A wrong drain is corrected by removing the check and checking the right drain.
- A change is made in place: the check keeps no earlier versions (the maintainer, 3 December 2026). `updated_at` shows that it was changed. This is a deliberate exception to "Corrections keep history" in `AGENTS.md`, for one's own correction within 24 hours; `AGENTS.md` says so in the same pull request.
- Removing sets `deleted_at` and `deleted_by` _(author's call: the row stays, at no cost)_; a removed check counts nowhere and shows nowhere.
- In the app, a check is changed from ✎ in the round's list and in the summary, and from the drain's sheet on the Kaart tab ("Jouw controle van {tijd}" with ✎), for as long as it may be. The check screen opens in edit mode, titled "Wijzig controle", with the current outcome chosen; "Verwijder controle" sits at the bottom of the edit screen, away from the thumb, and asks first.

### History and the audit log

`AGENTS.md` keeps two kinds of history apart. The audit log (Logboek) is for one person deciding or changing something about another person or about shared data, such as roles and memberships. A person's own registrations, such as their own checks and their own test, are not audit entries. So a volunteer correcting their own check writes no Logboek entry, and passing the test and the automatic closing of a round write none either. The audit log gains nothing in this slice. When coordinators correct someone else's check (v1.1), that design decides on history and audit entries.

### Live events

Two new events, audience `organization`, sent in the transaction of the change: `rounds-changed` (a round started, stopped or closed) and `drain-checks-changed` (a check made, changed or removed), with IDs only. The app's map data and Vanavond, and the portal's drains and transects pages, refetch on them, as they do on `drains-changed`.

### Automatic closing

A pg-boss schedule in the worker, every 5 minutes, ends every running round whose `last_activity_at` lies more than 1 hour in the past (the maintainer, 2 December 2026): `ended_at` becomes `last_activity_at`, `ended_by` `system`, and `rounds-changed` is sent.

### The app

#### Vanavond

The list of drain routes of the person's own working groups (an organization admin sees only their own groups here; the Kaart tab shows them all), active routes of kind `drain` only. Sorted: aan de beurt, wordt nu gelopen, kan weer, net gecontroleerd; then by name. Each card has three lines (the maintainer, 3 December 2026):

```
● Lindelaan                         [Aan de beurt]
2,5 km • 8 putten
Laatste controle 9 dagen geleden
```

The first line has the route's color dot and its name, the status as a chip on the right. The second line is the route's length (`formatLength`) and its number of drains ("1 put"). The third line is "Laatste controle {n} dagen geleden" ("vandaag", "gisteren"; "Nog niet gecontroleerd"), or "{naam}, sinds {tijd}" while the route is being walked. No working group. A tap on a card opens the route's sheet on the Kaart tab (`/map?transect={id}`), with Start ronde.

Above the list:

- Without a valid clearance: "Doe eerst de veiligheidstoets" with "Daarna mag je putten controleren." and the button "Start".
- With a running round of the person: "Je loopt {route}" with "sinds {tijd} · {n} van {m}" and "Ga verder", which opens the round. In practice it shows only for a moment before the round screen reopens by itself, or while the app has no connection (see "The round").
- Without routes: "Je werkgroepen hebben nog geen puttenroutes."

#### The Kaart tab

The drains keep the color of their route (decided). The sheets of 3b gain:

- **A drain:** the status as a chip beside the title, "Laatste controle: {n} dagen geleden" (or "Nog niet gecontroleerd"), the line of the last failed attempt when there is one, "Jouw controle van {tijd}" with ✎ while the person may change it, and the button **Controleer**.
- **A route:** its status, "Laatste controle …" or "{naam}, sinds {tijd}", and the button **Start ronde**.

**Location on the Kaart tab** (the maintainer, 3 December 2026): once someone has allowed location, the Kaart tab starts the position watch by itself every time it opens; until then, 3b's first tap and intro sheet stay. A refusal later falls back to the first tap again. This changes 3b's rule "coming back shows no dot until the next tap".

#### Start ronde

1. Without a valid clearance: the action sheet of "The safety test".
2. With a running round of the person: "Je loopt nog {route}. Wil je die ronde stoppen?" with "Stop die ronde" and "Annuleer".
3. If the location intro of 3b was never shown, it shows now. The tap on Start ronde is the gesture the browser needs for its prompt.
4. The app makes the round's ID, records `startedAt`, puts the start in the queue and opens the round screen. Two people may walk the same route at once.

#### The round

A full-screen modal over everything, the tab bar included: the person is engaged in walking the round (the maintainer, 2 December 2026). The connection bar stays on top.

- **Title bar:** the route's name, "Ronde sinds {tijd} · {n} van {m}" (checks in this round of drains on the route), and **Stop ronde** on the right.
- **The map** (upper part): the route's line, its drains numbered in walking order, the next drain without a check in this round highlighted, the other drains of the organization as in 3b (an extra drain can be checked from its sheet), and the person's position, which starts with the round. A "Mijn locatie" button puts the dot back in the middle. The map follows nothing by itself.
- **The list** (lower part): the route's drains in walking order, each with its number, "Put {putnummer}", the street line, and either **Controleer** or the result ("Leeg", "2 levend, 1 dood", "Niet gelukt: auto op de put") with ✎. An extra drain checked in this round is added at the end. The next drain without a check is highlighted.
- **The screen stays on** while the round screen is open (a wake lock hook in `apps/mobile/src/hooks`, taken again when the app returns to the front).
- **Back in the app:** when the app opens while the person has a running round, the round screen opens again by itself (the maintainer, 3 December 2026). It needs a connection for that: the phone keeps the queue, not a copy of the round (the maintainer, 3 December 2026: "let's try without first"). Without a connection the app shows "Je bent offline. Je ronde gaat verder als je weer verbinding hebt." and opens the round when the connection returns; the checks in the queue stay safe. Once open, the round screen keeps working when the connection drops, with what it loaded. Start ronde also needs a connection; without one it says "Je bent offline. Start de ronde als je weer verbinding hebt." Leaving it is only possible through Stop ronde: the phone's back gesture does nothing on the round screen (the app keeps a history entry for it), and a check during a round is always made from the round screen, which can check any drain of the organization. When the server answers that the round was closed automatically, the round screen closes and shows "Je ronde op {route} is automatisch gestopt." _(Author's calls.)_

**Stop ronde** opens the summary, also full screen: how many drains had Dieren, Leeg and Niet gelukt, how many of the route's drains have no check ("Nog niet gecontroleerd: 2"), and the animals per species, alive and dead. Each check is listed with ✎. "Terug naar de ronde" on the left, **Bevestig** on the right. Bevestig records `endedAt` (the tap), puts the stop in the queue, closes the round screen and shows the toast "Je ronde is gestopt." Drains without a check stay without one: no row means not checked, unlike Leeg.

#### The check screen

Opened by Controleer (in the round, or in a drain's sheet for a check on its own) and by ✎. Full screen, with a sticky title bar (the maintainer, 3 December 2026).

**Before the first drain of a type** in a round, after the tap on Controleer, an instruction screen shows how to open that type: title "Zo open je deze put", "Type: {type}", a video when there is one, and a few numbered steps; buttons "Sla over" and "Verder". Shown or skipped, it does not show again for that type in the same round; the next round shows it again (the maintainer, 3 December 2026). A type without an instruction shows nothing. The instructions are `DRAIN_TYPE_INSTRUCTIONS` in TypeScript, by the exact type text of the drains, with steps and an optional video file. The videos are short MP4 files that the maintainer makes, in the repository under the app's static files, not precached by the service worker, so they load only when played; the steps show even when the video does not load. Until the real types and videos exist, the seed's type gets steps without a video _(author's call)_.

**Step 1: choose.** Title bar: "Annuleer" on the left, "Put {putnummer}" in the middle. Under it the street line and "Laatste controle: {n} dagen geleden". Then "Wat vond je in de put?" and three large buttons, each with one line:

- **Dieren**: "Je vond levende of dode dieren." Opens step 2.
- **Leeg**: "Je keek goed en vond niets." Saves at once, without another screen.
- **Niet gelukt**: "Je kon de put niet openen of niet goed bekijken." Opens the reasons.

In edit mode the current outcome is marked; "Leeg" then saves the change at once too.

**Step 2: Dieren.** Title bar: "Terug" on the left, "Dieren" in the middle, **Bewaar** on the right (grey until at least one animal is counted). A grid of tiles, two per row, one for every active official species, by Dutch name:

- The species' picture fills the whole tile, the animal in the top half. The lower half is blurred and darkened by a gradient, and carries the name in white. All tiles have the same size; the name and the buttons are anchored to the bottom.
- Under the name, two full-width buttons: **"+1 levend"** (green) and **"+1 dood"** (grey). The first tap on one turns that button, and only that one, into a counter "− {n} +" with the label under the number. Back to 0 turns it into "+1 levend" again. The buttons' corners follow the tile's corner (the tile's radius minus its inner margin).
- After the species, a tile with a dashed outline, a plus and "Ander dier…", only as high as its content. It opens a sheet with a search field (not focused, so no keyboard opens) and a list sorted by how often each was used in the organization: "Onbekend" always first, as a special choice; then the other animals and the species without a tile. Each has "+", which closes the sheet and adds a tile with a general picture. Typing a name that is not in the list offers "'{naam}' toevoegen als ander dier".
- "Opmerking (optioneel)" under the tiles.
- "Terug" keeps the counts in memory: choosing Dieren again shows them. Annuleer, Leeg or Niet gelukt after Terug throws them away, without a question (the maintainer, 3 December 2026).

The pictures are static files in the app, by the fixed IDs of the official species; a species without one gets the general picture. They must be our own or under a free licence, with attribution in the repository. Until the maintainer supplies them, every species has the general picture _(author's call)_.

**Niet gelukt.** Title bar: "Terug", "Niet gelukt", **Bewaar** (grey until a reason is chosen). "Waarom lukte het niet?" with the reasons as large choices: "Auto op de put", "Rooster zit vast", "Te druk verkeer", "Vol water of blad", "Anders" (with a text field, required). "Opmerking (optioneel)" below.

**After saving** (Bewaar, Leeg, or Bewaar on Niet gelukt), the screen closes and a toast slides up from the bottom and back down after a few seconds: "Controle van put {putnummer} is bewaard." The app gets a toaster for this (it had none).

**The position.** The check takes the newest position of the running watch when it is at most 30 seconds old; otherwise it waits up to 5 seconds for one; without one (refused, unavailable, or no watch) the check is saved without a position. A refused location never stops a check. The position is stored only with the check, with its accuracy, and never logged.

#### Meer

"Veiligheidstoets" opens the test, or with a valid clearance shows "Gedaan op {datum}. Geldig tot en met 31 oktober {jaar}." and the texts to read again.

### The portal

A first pass (the maintainer, 3 December 2026):

- **Putten** (`/drains`): new columns for the status, the newest check, the number of checks this season, and the newest failed attempt. Two new filter badges: "Aan de beurt" and "3x niet gelukt". The map keeps its colors.
- **A drain** (`/drains/{id}`): its checks of this season, newest first: date and time, who, the outcome, the reason, and the animals per species and condition; a changed check is marked "gewijzigd" (from `updated_at`), a removed one is not listed. Names follow the rule below.
- **Trajecten** (`/transects` and `/transects/{id}`): the route's status, and a running round as "Wordt nu gelopen door {naam}, sinds {tijd}".
- The portal changes no checks in v1.

**Whose name shows** (the rule of `AGENTS.md`, "Who sees names", applied; _author's call_). A check or a running round names its person only to someone who may see that name today: a fellow member of a working group the person is in, and the admins of the organization. Anyone else sees "Een lid van {werkgroep}" (the first of the person's working groups in the organization, by name), or "Een beheerder" for an organization admin without a membership there. This holds in the portal, on Vanavond and in the sheets. `GET /api/drains/{drainId}/checks` is for coordinators and admins (`drainCheck.list`, the same roles as `streetNetwork.view`; volunteers get 403); its raw JSON is tested for names the viewer may not see.

### API

Under `/api`, all behind `requireActor`:

- The writes of "Writes and the queue".
- `GET /api/rounds/{roundId}` (the round, its route's drains in walking order, and the checks of this round), and `GET /api/me/running-round` (the person's running round or null, for reopening the round screen).
- `GET /api/map` gains, per drain, `checkStatus` (status, newest check, newest attempt with outcome and reason, `failedThreeTimes`) and the person's own changeable checks, and per transect its status, the age that decides it, and its running rounds (who and since when). New fields only, so the app of 3b keeps working.
- `GET /api/organizations/{organizationId}/animal-suggestions`: the species and other animal names used in the organization's checks, by how often, for the "Ander dier" sheet. Only names of animals, never of people.
- The drains and transects endpoints of 3a gain the portal's status fields and filters (`due`, `failedThreeTimes`), and `GET /api/drains/{drainId}/checks?season=` gives a drain's checks.
- `GET /api/me` gains `safetyClearance`.

Schemas in `packages/contracts`, hooks in `packages/api-client`, as everywhere.

### Seed

The seed adds made-up rounds and checks on Rondje Noord and Stationsroute, through the real functions: one route `net gecontroleerd`, one `aan de beurt`, a drain at "3x niet gelukt", one Leeg and one with animals including an other animal, and a valid clearance for the seeded volunteer and coordinator of Noord for the current season. Not on staging or production, like all seed data.

### Glossary additions

| Dutch (UI)                  | English (code)                 | Meaning                                                                                              |
| --------------------------- | ------------------------------ | ---------------------------------------------------------------------------------------------------- |
| seizoen                     | `season`                       | 1 November to 31 October, named after the year it ends in                                            |
| Dieren / Leeg / Niet gelukt | `animals` / `empty` / `failed` | The three outcomes of a drain check                                                                  |
| reden                       | `failureReason`                | Why a check did not succeed                                                                          |
| ander dier                  | `otherAnimal`                  | An animal not on the official species list, by name, such as "muis"                                  |
| poging                      | `attempt`                      | Any drain check, also one that did not succeed; a route's status follows its drains' newest attempts |
| instructie                  | `drainTypeInstruction`         | How to open a drain of one type, with steps and optionally a video                                   |

### Tests

As `AGENTS.md` asks, and in particular:

- Every write sent twice with the same ID gives one record; a removed check removed again, a stopped round stopped again, and a `PATCH` sent twice change nothing the second time.
- `expectStatuses` over the cast for every new endpoint, with a valid clearance and without one (`safety_test_required`), and the field rule on names in running rounds.
- `seasonOf` at the boundary in Amsterdam (31 October 23:59 and 1 November 00:00, also across a change to winter time); check status at the day boundaries; a route with one stuck drain; "3x niet gelukt"; removed checks left out.
- The automatic closing with a fake clock; a check arriving after the system closed its round.
- The queue, with a fake IndexedDB and fake server: order, retry on network errors and 5xx, a refused item kept, 401 kept for the same account, and a reload in the middle.
- Components with stories: the species tile in its states, the "Ander dier" sheet, the choose screen, the reasons, the summary, the connection bar, the Vanavond card, the instruction screen, the test screens.
- Playwright on a Pixel 7: the test from the action sheet, a round with Leeg, Dieren and Niet gelukt, a reload during the round reopening it, a check made while the network is off (`context.setOffline`) arriving after it is back, and a change within 24 hours.
- By hand on a real iPhone and Android phone: the wake lock, the blur on the tiles, the app ended in the background during a round, and the location prompt at Start ronde.

## Order of work

1. **The server:** seasons and the safety test (table, endpoint, permission rule, `GET /api/me`); rounds and checks (tables, writes, corrections, events, automatic closing); check status and the additions to `GET /api/map`; the seed.
2. **The app's foundation:** the queue, the connection bar, the toaster, the test screens and the action sheet.
3. **The app's round:** Start ronde, the round screen, the check screen with the tiles and the "Ander dier" sheet, the instruction screen, the summary, the sheets and Vanavond.
4. **The portal:** the columns, filters, the drain's checks and the transects' status.

## Left to the builder

- Names of files, components, hooks, columns and fields within the behavior above; the error codes not named here.
- The IndexedDB library, if any, and the queue's storage format, as long as #72 can be added without changing it.
- How the species pictures are cropped and sized, and the tile's aspect ratio.
- The exact zoom and padding of the round's map.
- The remaining small Dutch texts, in the style of `AGENTS.md`.

## Follow-ups

- Photos with checks, required with "Onbekend" (v1.1), and coordinators reviewing and correcting checks.
- A copy of the running round on the phone, so it reopens and keeps working without a connection, if trying without it shows the need.
- The safety test and its declaration managed in the portal, per organization (slice 2).
- The emptying calendar and "Laatste lediging".
- Content management for drain type instructions and videos.
- Background Sync on Android (#72) and the reminder about waiting checks (#71).
- "Download controles" and the research export (slice 17); "dieren per dag" in reports.
- "Tijdelijk niet te controleren" for a drain that keeps failing.
