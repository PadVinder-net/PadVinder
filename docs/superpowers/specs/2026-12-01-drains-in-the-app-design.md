# Drains and drain routes in the app (slice 3b)

Date: 1 December 2026. Status: draft, for the maintainer's approval.

## Intent

Slice 3 of the plan ("Puttenregister") brings the municipality's drains into PadVinder. The maintainer split it on 30 November 2026. Slice 3a (`2026-11-30-drain-register-design.md`) is the portal: importing drains, the drains page, and transects drawn along the streets. This design is 3b: what someone sees of drains and drain routes in the mobile app, before slice 4 adds the drain check.

It is one screen, the Kaart tab, and it is for looking only: where are the drains of my organization, which routes do my working groups walk, and where am I. Nobody walks a route with it, and nothing is registered.

The maintainer chose "look only" over a screen for walking a route (1 December 2026): slice 4 follows soon, and nothing ships to volunteers before it. So this slice is not worth much to a volunteer on its own. Its value is that slice 4 starts from a working map on real phones: the data for the phone, the gestures, the sheets, the location prompt and live updates are done and tried before the drain check is built on them.

## Goals

- The Kaart tab shows a map with every drain of the person's organizations and the active drain routes of their own working groups.
- A tap on a drain shows its number, street, type and the routes it is on. A tap on a route shows its name, working group, number of drains and length.
- "Mijn locatie" shows where the person stands, after they agree, only while the map is on screen. The position never leaves the phone.
- The map works with one hand: large tap targets, one-finger zoom, a button back to north.
- A route made or changed in the portal, or an import, shows in an open app without a reload.
- Slice 4 can add check status, "Controleer" and "Start ronde" to these screens without rebuilding them.

## Non-goals

- Walking a route: drains numbered in walking order, a list of a route's drains, a map that follows the walker, a screen that stays on. That is slice 4 ("Start ronde").
- Check status, the Vanavond list and the drain check (slice 4).
- Editing drains or transects in the app (portal only; decided 25 November 2026).
- The routes of other working groups. The map does not draw them (the maintainer, 1 December 2026).
- A map that turns with the phone's compass, and a direction wedge on the position dot. Considered and dropped by the maintainer on 1 December 2026: MapLibre has no support for it, an iPhone needs a second permission prompt ("Beweging en richting"), and a phone's compass is unreliable near metal.
- A dark map. The app has only a light look; a dark look for the whole app, map included, is a follow-up (the maintainer chose a light map only, 1 December 2026).
- Tilting the map.
- A list of drains or routes beside the map, and search.
- Toad transects in use. The screens show whatever active transects the server gives; in v1 those are all drain routes.
- A map for platform admins over all organizations. That is the portal's Putten page.
- Offline use, and keeping map tiles on the phone.
- Tablet or desktop layouts. The app is phone only.

## Anti-goals

What would make this a failure even if it works:

- Drain locations reaching someone outside the organization, or an applicant.
- The person's position sent to our server or to anyone else, kept after they leave the map, or written to a log or to Sentry.
- A location prompt that appears without a tap, or a "Mijn locatie" button that stops working for good after one refusal.
- A tap that hits the wrong drain, or none, because the target is the size of a dot.
- The app deciding what someone may see. The server decides; the app draws what it gets.
- A design that slice 4 has to tear down: sheets without room for buttons, or a route that can only be told apart by a color slice 4 needs for check status.

## Constraints

- Everything in `AGENTS.md`, in particular: phone only; device features each in their own hook; location in the foreground only, after explicit consent, never a walked track; permissions decided on the server; every query scoped by organization; Dutch copy inline with "je"; the repository is public, so fixtures use made-up drains.
- 3a as it is on `main` (design approved 1 December 2026; the map component, the drains tables and endpoints are built; transects are planned in `docs/superpowers/plans/2026-12-01-transects-api.md` and `2026-12-01-transects-pages.md`). 3b is built after the transects exist on the server.
- The base map is OpenFreeMap (3a, chosen by the maintainer "for now"). The app shows its attribution like the portal. A phone that opens the map asks OpenFreeMap for tiles, so OpenFreeMap sees the phone's IP address and the area viewed; 3a accepted this. The drains and the person's position never go there.
- The platform table in `AGENTS.md`: service worker and location need HTTPS; on an iPhone the installed app has its own storage.

## What browsers do with location

Looked up on 1 December 2026; the sources are named so the builder can read them again.

- **iPhone.** Safari's setting per site is "Ask" by default, so a grant is not permanent; after two approvals in a short time iOS answers for 24 hours without asking (WebKit bug 275479). How an installed PWA behaves is not documented by Apple, and reports in Apple's developer forum disagree. It must be tried on a real iPhone, in Safari and installed.
- **Android Chrome.** After three dismissals Chrome blocks the prompt for a while, a week at first (developer.chrome.com, "geolocation-html-element"). Since May 2026 its prompt lets the person choose a precise or an approximate location.
- **`navigator.permissions.query`** exists in Safari but cannot be trusted on an iPhone: it answers "prompt" until the page has asked for a position in this page load (WebKit bugs 258726 and 275479). So the app never asks it first. It asks for the position and handles the answer.
- **Approximate location** gives a position with an accuracy of kilometers; a page cannot tell that it is approximate other than by `coords.accuracy`.
- **A hidden page gets no positions.** The Geolocation specification delivers positions only to a visible page, and Chrome and Safari follow it. "Foreground only" needs no code of ours, but the app stops its watch anyway (see "Mijn locatie").
- **MapLibre's `GeolocateControl`** (read in its source, `src/ui/control/geolocate_control.ts`) asks `permissions.query` once, and after one refusal it disables its button until the control is mounted again. It has no heading support. So the app does not use it.
- **Errors** (MDN, `GeolocationPositionError`): 1 `PERMISSION_DENIED`, 2 `POSITION_UNAVAILABLE`, 3 `TIMEOUT`. The `message` is not for users.

## Approaches

**What the slice is for.** Considered, and decided by the maintainer on 1 December 2026:

1. _Look_ (chosen): the Kaart tab with drains, the person's routes and their own position. Built with slice 4, not shipped on its own.
2. _Walk a route without registering anything_: a route screen with its drains numbered in walking order, a list, the position and a screen that stays on, so routes can be tried out in January. Rejected: slice 4 follows within weeks and brings that screen with "Start ronde".

**How the app gets its data.** Considered:

1. _3a's portal endpoints as they are_ (`GET /organizations/{id}/drains/map`, `GET /organizations/{id}/transects/map`). Nothing new on the server. Rejected: the drain points carry no street, type or route names, so every tap needs a second request on a phone connection; one request pair per organization; and the app would have to work out which routes are "yours", which is a decision about what someone sees.
2. _One endpoint for the app's map_ (chosen; the maintainer agreed, 1 December 2026): `GET /api/map` answers everything the Kaart tab draws for this person. One request, the server decides what "your routes" are, the sheets need no further request, and slice 4 adds check status to the same answer.
3. _Drains and routes as vector tiles made by the server._ Scales to tens of thousands of drains. Rejected: there are tens to hundreds, and it is far more work.

**The location button.** Considered:

1. _Our own button and our own hook on the Geolocation API_ (chosen; the maintainer agreed, 1 December 2026). `AGENTS.md` asks for device features in their own hook anyway, and the hook can ask again after a refusal.
2. _MapLibre's `GeolocateControl`._ Rejected for the reasons under "What browsers do with location".

**Someone in two organizations.** Considered:

1. _One map with everything, no chooser_ (chosen by the maintainer, 1 December 2026). One tap less, and two organizations rarely overlap on the map.
2. _A chooser above the map_, as the portal has. Rejected: a control almost nobody needs takes room on a phone.

## Design

### Who sees what

| Who                                                    | Drains on the map                                                | Routes on the map                           |
| ------------------------------------------------------ | ---------------------------------------------------------------- | ------------------------------------------- |
| Volunteer or coordinator of a working group            | every drain of that organization                                 | the active routes of the groups they are in |
| Admin of an organization                               | every drain of that organization                                 | every active route of that organization     |
| Platform admin                                         | only through a membership or an admin row of their own, as above | as above                                    |
| Applicant; someone with no membership and no admin row | none                                                             | none                                        |

- A coordinator sees what a volunteer sees: the routes of the groups they are a member of. Coordinating gives nothing extra here.
- Someone who is both a member of one group and an admin of the organization sees every route of the organization.
- A membership of a working group that is switched off does not count, as everywhere (`getAccess`).
- A platform admin's power over all organizations is not used by this screen (the maintainer, 1 December 2026): the map of every organization on one phone does not scale, and the portal has the Putten page.
- Inactive transects never reach the app. Neither do the transects of a working group that is switched off, for anyone, the organization's admins included: such a group gives no rights, and its routes are not walked. They also do not appear in a drain's list of routes. _(Author's call.)_

**No passkey for viewing** (the maintainer, 1 December 2026: "passkey is unnecessary for viewing routes/drains"). An organization admin on a session without a passkey confirmation sees the map in full; the Kaart tab never shows the passkey modal or the grey bar "Toon met je toegangssleutel". See "What 3b needs from 3a" for what this changes on the server.

### What 3b needs from 3a

1. **`requiredConfirmation` answers `none` for `drain.view` and `transect.view`.** On `main`, `drain.view` needs `confirmed`, and the transects plan says the same for `transect.view`. The change holds in the portal too: an unconfirmed admin reads the drains and transects pages; importing, downloading, the street network, and making or changing a transect keep their windows. _(That those keep their window is the author's reading; the maintainer spoke only of viewing.)_ 3b's first pull request makes the change for whichever of the two is still `confirmed` by then, turns the tests that pin `passkey_required` on the read endpoints for `platformAdminUnconfirmed` and `organizationAdminUnconfirmed` into 200, and writes the two exceptions into `AGENTS.md` ("Admin power needs the confirmation"). The coordinator has this as a hand-off (`Orchestration/.context/drain-app-3b-to-3a-handoff.md`), so the transects build may already have done it.
2. **`transects-changed` for every change that alters what the app shows:** a transect made, its line, name, drains or working group changed, switched on or off. 3a's design sends it "after a transect is made or changed"; 3b relies on switching and moving being included.
3. **`GET /api/map` does not decide `admin.listAdministered` first.** `AGENTS.md` asks that of every list whose scope grows through admin roles, and this one grows for an organization admin. It is the deliberate exception that follows from "no passkey for viewing", and `AGENTS.md` names it beside the two above.
4. **`MapView` gets options for the phone** (see "The map on a phone"). The portal's pages keep today's behavior.

### The endpoint

`GET /api/map`, behind `requireActor` (401 without a login). It takes no parameters and answers 200 for everyone who is logged in:

```
{
  organizations: [
    {
      id, name,
      drains: [
        { id, municipalId, type, street, houseNumber, longitude, latitude,
          transects: [ { id, name, color, workingGroupName, shown } ] }
      ],
      transects: [
        { id, name, kind, color, workingGroup: { id, name }, drainCount, lengthM, line }
      ]
    }
  ]
}
```

- `organizations` holds every organization in which the actor has a membership of an active working group or an admin row, sorted by name (`COLLATE "nl-NL-x-icu"`); empty for anyone else. An organization without drains and without routes for this person is still listed, with empty lists.
- An organization's `drains` are all its drains. A drain's `transects` are the active transects it is on, of any working group, by name then ID (as 3a's `Drain.transects`), each with the name of its working group. `shown` says whether that transect is in this answer's `transects`, so the app never compares IDs to decide what is "yours".
- An organization's `transects` are the active ones the actor sees by the table above, with the line as a GeoJSON LineString. No waypoints, no drains per transect, no walking order: this screen does not use them.
- No `farFromStreet`, no original coordinates, no import data, and nothing about people.
- The route decides through the permission module (`drain.view` and `transect.view` per organization), never by comparing roles itself. Which routes are "the actor's own" is computed in `packages/db` from the actor's memberships and admin rows.
- No paging: an organization has tens to hundreds of drains. _If one passes a few thousand, the answer gets too large for a phone and server-made tiles become the follow-up._
- The schema lives in `packages/contracts`; the hook (`useAppMap` or similar) in `packages/api-client`.

### The screen

The Kaart tab, `/map`. The map fills the screen from the top to the tab bar; there is no page title on screen (the map region's label is "Kaart van putten en puttenroutes").

On the map, over the base map:

- **Top left: the button "Legenda".** A new component of the app's map, not `MapView`'s `legend` option (that one is the portal's always-open box in the bottom right corner). A tap opens a box with one line per route, in its color, with its length ("Esdoornlaan · 1,1 km"), then the line "Andere putten" with the white dot. A tap on a route's line in the box closes the box, fits the map to that route and opens its sheet. The box starts closed, so it never covers the map uninvited; with many routes it scrolls. With more than one organization, the routes are grouped under the organization's name. _(Author's call: 3a's always-open legend in the bottom right corner does not fit a phone with six routes.)_
- **Bottom right:** "Mijn locatie", and above it the compass button (only while the map is turned). Both are round buttons of at least 44 by 44 CSS pixels. There are no zoom buttons: people zoom with two fingers, or with one (see "The map on a phone"). (The maintainer, 1 December 2026: no plus and minus buttons, the compass above "Mijn locatie".)
- **Bottom:** the attribution, as on every map. When a sheet is open, "Mijn locatie", the compass and the attribution sit above it.

**Drains.** A drain on one of the person's routes is a filled circle in that route's color with a white edge. A drain on two of their routes takes the color of the first by name. Every other drain is white with a dark ring: the app does not tell "on another group's route" from "on no route" (the maintainer, 1 December 2026: other groups' routes are not shown, their drains are). The orange ring for "ver van een straat" is not used in the app.

**Routes.** A line in the route's color, with a white casing so it reads on any street color.

**Where the map opens.** _(Author's call, on the maintainer's "opens on the area they last looked at".)_

- The first time on a phone: fitted to the person's routes. Without routes: fitted to all drains.
- Later: the last center and zoom, kept in `localStorage` per account, when that center lies within the bounds of the person's drains widened by 5 km. Otherwise fitted as the first time. Reading or writing the storage may fail (a private window, an iPhone that cleared it); the map then opens fitted. The bearing is not kept: the map opens north up.
- This remembered view is the one thing kept on the phone. It can lie where the person stood when they tapped "Mijn locatie". It never leaves the phone, and logging out or deleting the account removes it.

**The address holds what is open:** `/map?drain=<id>` or `/map?transect=<id>`. Opening a sheet adds a history entry, so the phone's back button closes it; moving from one sheet to another replaces the entry. An ID that is not in the answer opens nothing and is removed from the address. Slice 4 can link from Vanavond to a route on the map this way.

### The sheets

A sheet slides up from the bottom, over the lower part of the map, above the tab bar. The map stays usable behind it. The tapped drain or route is marked on the map (`selected` of `MapView`). The sheet closes with its ✕ button (label "Sluit"), with a tap on empty map, or with the back button. A tap on another drain or route swaps the sheet's content. The sheet is as high as its content, at most half the screen, and keeps room at the bottom for the buttons of slice 4.

**A drain:**

```
Put 0412                                  ✕
Esdoornlaan, bij 14
Type: kolk 300x500
● Esdoornlaan · Noord
○ Berkenpad · Zuid
```

- The title is "Put {putnummer}".
- The street line as 3a writes it ("Esdoornlaan, bij 14"; only the street without a number); left out when the drain has no street.
- "Type: …" is left out when the file gave none.
- One line per route the drain is on: the route's name and its working group. A route of the person's own (`shown`) has its color dot and is a button that opens the route's sheet. A route of another group has a grey ring and is plain text: its name is no secret within the organization, and it tells a volunteer that someone else covers this drain (the maintainer, 1 December 2026). A drain on no route has no such lines.
- With more than one organization in the answer, a last line names the drain's organization.

**A route:**

```
● Berkenpad                               ✕
Puttenroute · Noord
3 putten · 0,8 km
```

- The title is the route's name with its color dot.
- "Puttenroute · {werkgroep}"; for a transect of another kind, only the working group.
- "{n} putten · {lengte}", with "1 put" for one; the length through `formatLength` of `packages/ui`.
- With more than one organization in the answer, a last line names the organization.

The sheets are components in `packages/ui` with stories.

### The map on a phone

`MapView` gets what the phone needs, as options that the portal leaves off _(names are the builder's)_:

- **Turning with two fingers** is on, and so is MapLibre's own compass (`NavigationControl` with `showCompass`), restyled as a 44-pixel button that is hidden while the map points north. A tap puts north up. Its label exists: "Draai de kaart terug naar het noorden". (The maintainer, 1 December 2026: rotation on with the north-up compass.)
- **Tilt stays off** (`touchPitch`, `maxPitch: 0`), as today.
- **One-finger zoom** is MapLibre's default (double-tap, hold the second tap and drag), the gesture Google Maps has; it stays. Double-tap zooms in, a two-finger tap zooms out. `cooperativeGestures` stays off: it would ask for two fingers to move the map.
- **A larger tap area.** A tap looks for drains and routes in a box of 44 by 44 CSS pixels around the finger (`queryRenderedFeatures` with a box). The nearest drain wins; a route is chosen only when no drain is in the box. No hover on a phone.
- **No zoom buttons** (`NavigationControl` without `showZoom`), and the compass placed above "Mijn locatie" in the bottom right corner instead of MapLibre's top right.

### Mijn locatie

A hook in `apps/mobile/src/hooks` (the module for the device feature "position", which slice 4 will use for the GPS of a drain check) and a button on the map.

1. **The first tap on a phone** opens our own small sheet before the browser's prompt: "PadVinder laat alleen zien waar je staat. Je locatie wordt niet bewaard." with the buttons "Toon mijn locatie" and "Niet nu". Someone who knows why says yes, and Android blocks the prompt after three dismissals. A flag in `localStorage` remembers that it was shown; if the storage fails, it shows again.
2. **"Toon mijn locatie"**, and every later tap on the button, asks the browser for the position (`watchPosition`, with `enableHighAccuracy`). The browser shows its own prompt when it needs to. The button shows that it is waiting.
3. **With a position:** a blue dot with a white edge, and around it a circle as wide as the accuracy the phone states. The map moves to the dot once, zoomed in to street level unless it already is closer. After that the dot follows the person, the map stays where the person puts it, and another tap on the button brings the dot back to the middle. With an approximate location the circle is kilometers wide; there is no extra text.
4. **Refused** (error 1): "PadVinder mag je locatie niet gebruiken. Zet locatie aan voor PadVinder in de instellingen van je telefoon." The button stays, and the next tap asks again.
5. **No position** (error 2 or 3, also after 15 seconds without one): "Je locatie is nu niet te vinden. Probeer het later opnieuw."
6. **It stops** when the person leaves the Kaart tab, when the app goes to the background, and when the page closes: the watch is cleared and the dot is removed. Coming back shows no dot until the next tap. _(Author's call: an iPhone may ask again whenever the app asks for a position, and a prompt must follow a tap.)_

The messages of 4 and 5 show in a bar over the bottom of the map, closed with ✕ or by the next tap on the button (the app has no toaster).

The position lives in the hook's state and nowhere else. It is in no request, no `localStorage` key, no log line and no Sentry breadcrumb, tag or span attribute; the remembered map view is the only thing near it (see "Where the map opens").

### Nothing to show

- **The organization has drains, the person has no routes:** the map shows the drains, with a bar across the top: "Je werkgroepen hebben nog geen puttenroutes." (An organization admin never sees it unless the organization has no active route at all; the text then stays the same.) _(Author's call on the admin's case.)_
- **No drains at all** (no organization in the answer, or none with drains): no map, because nothing says where to center it. The screen shows the title "Kaart" and "Er staan nog geen putten op de kaart."
- **The data does not load:** "De putten kunnen nu niet laden. Probeer het later opnieuw." with the button "Probeer opnieuw". A map that loaded keeps showing when a later refetch fails.
- **The base map does not load:** `MapView`'s own text, "De kaart kan nu niet laden. Probeer het later opnieuw."

### Live updates

The mobile gate already holds one event stream. The Kaart data is refetched on `drains-changed`, on `transects-changed`, on `access-changed` (a membership changes which routes are the person's) and when the stream (re)opens. The map keeps its view. An open sheet whose drain or route is no longer in the answer closes, and its ID leaves the address. (The maintainer: keep live reload, 1 December 2026.)

The data is also refetched every time the Kaart tab is opened. That covers two cases the events miss, which this design accepts _(author's call)_:

- An organization admin on a session without a passkey confirmation gets no organization events: the stream delivers by `effectiveActor`, which leaves the admin roles out, and that rule stays as it is. Their map is fresh when they open the tab, not while they look at it.
- Switching a working group off or on tells only its members (`access-changed`). For everyone else, that group's route names in a drain's sheet, and for an admin its lines, change at the next refetch.

### Room for slice 4

Slice 4 adds, on these screens: check status on drains and routes, "Controleer" in a drain's sheet, "Start ronde" in a route's sheet, and the Vanavond list linking to `/map?transect=<id>`. This design leaves room:

- Check status becomes fields in the answer of `GET /api/map`; the events that change it join the refetch list.
- The sheets end with free space for one or two large buttons.
- A route is never told apart by color alone: its name is in the legend, in its sheet and in the drain's sheet. If slice 4 gives the color to check status, nothing here breaks.
- The position hook already gives position and accuracy, which a drain check stores.

### Dutch texts

All in this document: "Legenda", "Andere putten", "Mijn locatie", "Draai de kaart terug naar het noorden", "Sluit", "Put {putnummer}", "Type: {type}", "Puttenroute · {werkgroep}", "{n} putten · {lengte}", the two location messages, the first-tap sheet with its two buttons, and the four texts of "Nothing to show". No new glossary terms.

### Tests

As `AGENTS.md` asks, and in particular:

- `GET /api/map`: one `expectStatuses` test over the whole cast (200 for everyone logged in, 401 without a cookie). On the raw JSON: a volunteer gets every drain of their organization and only the routes of their own group; the volunteer of the other group gets the same drains and a different route; a drain on another group's route names it with `shown: false` and the answer holds no line for it; the organization admin gets every route; both unconfirmed admins get the same as confirmed ones; someone of the other organization gets none of this organization's drains; the applicant gets an empty list; an inactive transect and a switched-off working group's membership give nothing; someone in two organizations gets both. The answer holds no name of a person.
- The confirmation change: the read endpoints of drains and transects answer 200 for both unconfirmed admins; importing, downloading and changing a transect still answer `passkey_required`.
- The position hook, with a fake `navigator.geolocation`: a position, each of the three errors, asking again after a refusal, the watch cleared on leaving and on `visibilitychange`.
- Components: the two sheets and the legend box as stories (their visual tests) with component tests for the buttons; the first-tap sheet.
- The screen: which text shows for no drains, no routes and a failed load; the address opens and closes a sheet; a sheet closes when its target leaves the answer.
- `MapView`: the tap box picks the nearest drain and prefers a drain over a route; the compass shows only while the map is turned.
- Playwright, in the project `chromium` (a Pixel 7), against the tile fixtures of 3a: open Kaart as a volunteer, tap a drain and a route, open the legend; "Mijn locatie" with a granted and a set position (`context.grantPermissions`, `setGeolocation`) and with a refused one; a route made through the API appears without a reload. The seed's drains and routes serve the screen after setup.
- By hand, on a real iPhone (Safari and installed) and a real Android phone, before v1: the location prompt, a refusal and asking again, the gestures with one hand. The outcome goes into `AGENTS.md`, "Platform constraints".

## Order of work

After the transects exist on the server (3a's plan `2026-12-01-transects-api.md`).

1. **The server:** the confirmation change with its tests and `AGENTS.md`; `GET /api/map` with contract, database function, tests and the generated client.
2. **The app:** the `MapView` options; the Kaart screen with the legend, sheets, address and empty states; the position hook and button; live updates; stories, Playwright; `AGENTS.md` ("Current state", a section on the app's map).

Merging to `main` deploys to production as always. The maintainer does not announce the app to volunteers before slice 4, so the Kaart tab reaching production earlier is fine.

## Left to the builder

- File, module, component and prop names; exact field names within the behavior above.
- How the sheet is built (a shadcn/ui Drawer or our own), as long as the map behind it stays usable.
- How the position dot and its circle are drawn (a MapLibre source and layers, or a marker).
- The zoom level "street level" for the first position, and the padding when fitting.
- Whether the attribution is MapLibre's compact form on a narrow screen; it must stay reachable.
- The key and shape of what is kept in `localStorage`.
- Remaining small Dutch texts, in the style of `AGENTS.md`.

## Follow-ups

- Slice 4: check status, the drain check, "Start ronde", Vanavond.
- A map that turns with the phone, and a direction wedge on the dot, if walking routes in slice 4 asks for it.
- A dark look for the whole app, map included, after people have used it outdoors at night.
- A list of drains and routes for people who cannot use a map (see "Open questions").
- Server-made tiles for drains, if an organization grows to thousands.
- A self-hosted base map (3a's follow-up) also ends OpenFreeMap seeing where volunteers look.

## Open questions

- Accessibility. A map cannot be read by a screen reader; this slice has no list beside it. `AGENTS.md` still lists the accessibility requirements as open; slice 4's Vanavond list will give the routes as text.
- How an installed PWA on an iPhone remembers the location permission. Not documented; tried by hand before v1 (see "Tests").
