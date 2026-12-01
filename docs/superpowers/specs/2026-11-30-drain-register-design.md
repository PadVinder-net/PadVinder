# Drain register and transects in the portal (slice 3a)

Date: 30 November 2026. Status: approved by the maintainer on 1 December 2026.

## Intent

The 2027 season is the baseline measurement of "Pad uit de put" and cannot be redone (project plan, section 9). Before the season, the municipality hands over the risky drains, and every one of them has to end up on a route that volunteers can walk. Slice 3 of the plan ("Puttenregister") brings the drains into PadVinder; slice 4 adds the drain check. This design is the first half of slice 3, everything in the portal:

- **Importing drains** from a file the municipality supplies, with an overview of what would change before anything changes.
- **A page with all drains** of an organization, on a table and a map.
- **Transects**, made in the portal by drawing a line along the streets. A drain route is a transect whose purpose is checking drains. The drains along its line belong to it, in walking order.

What a volunteer sees of drains and transects in the app is slice 3b, a separate design (decided by the maintainer on 30 November 2026).

The maintainer's reason for drawing routes along the streets instead of linking drains in a chain: routes must be walkable and must make sense. Drains on one street, or one stretch of it, belong to the same route. A straight line from drain to drain can cut through a block of houses and says nothing about where to walk (27 November 2026).

## Goals

- An organization admin imports the municipality's drains from a file. The file keeps the municipality's own coordinates in its own coordinate system; PadVinder stores those untouched and converts for the map.
- The import shows what would change (new, changed, unchanged, no longer in the file) on a table and a map, waits for "Importeer", and then applies everything at once. Importing the same file again changes nothing.
- Every drain gets a street name and a nearby house number from OpenStreetMap, so people can find it.
- An admin or coordinator draws a transect by clicking points on the map. The line follows streets and paths, with a straight leg where there is none. The drains along the line join the transect in walking order.
- Admins and coordinators see all drains and transects of their organization in the portal; filters show which drains are in no transect yet.
- The data model leaves room to undo an import later.

## Non-goals

- What volunteers see in the app (slice 3b), and checking drains, rounds and check status (slice 4).
- Regular transects (such as for the toad migration) in use. The editor and the model serve both kinds, but in v1 every new transect is a drain route (see "The Puttenroute checkbox").
- Suggesting routes automatically, and offering new drains to existing routes during the import. The import only adds and changes drains (decided 30 November 2026).
- Undoing an import. Only the data model prepares for it.
- Removing or switching off a single drain. A drain missing from a newer file stays (agreed 25 November 2026); a way to retire one comes later.
- Square or round, a list of drain types, and the emptying calendar. They wait for the municipality's data (25 November 2026). The type is stored as the text the file gives.
- Photos and escape devices per drain.
- Turn-by-turn instructions ("Sla rechtsaf de Lindelaan in"). A follow-up; `street_runs` stores what it needs.
- Areas of working groups. A working group's area follows from its transects, as the plan says.

## Anti-goals

What would make this a failure even if it works:

- A drain registered twice, or one that silently changes identity, because a later file moved it or spelled something differently. A drain is identified by the municipality's ID, never by its coordinates.
- An import that changes anything before "Importeer", or that half-applies.
- Coordinates whose coordinate system was guessed.
- A drain that changes transects without someone seeing it happen.
- A route on the map that a volunteer cannot walk because it cuts through houses.
- Drain locations reaching anyone outside the organization (other organizations, applicants, the public). Only a bounding box leaves our server to fetch streets.
- A base map that cannot be replaced quickly when the free service it uses stops or changes its terms. Its address lives in one place.

## Constraints

- Everything in `AGENTS.md`, in particular: geometry stored in EPSG:4326, longitude before latitude, distances in meters computed on `geography`; imports state their coordinate system and are checked for plausibility; every query scoped by organization; permissions decided on the server; Dutch copy written inline; the repository is public, so fixtures use made-up drains.
- The v1 deadline is January 2027. The maintainer accepted one to two extra weeks for the street-based routes, with no fallback to straight lines (27 November 2026).
- As little third-party service as possible, and no lock-in.
- Alwaysdata Plus Small: 1 CPU, 1 GB RAM, 50 GB disk, in France.
- The portal is for laptops and desktops, but its pages are responsive (decided for the import on 30 November 2026).
- OpenStreetMap data is under the Open Database License: attribution "© OpenStreetMap-bijdragers" with a link to <https://www.openstreetmap.org/copyright> on every map.

## Approaches

Decided with the maintainer between 25 and 30 November 2026.

**How a route is made.** Considered:

1. _A route is a chain of drains_: the admin clicks drains in walking order, and the map draws straight lines between them. Cheapest. Rejected by the maintainer: nothing keeps the drains of one street together, and the line can cut through a block.
2. _A route is a line along the street network, and its drains follow from the line_ (chosen, 27 November 2026). The streets and paths around the drains are loaded from OpenStreetMap; the editor routes between the points someone clicks; the drains within 15 m of the line belong to the route, ordered along it. The same model serves regular transects (the toad migration) later, and drains along them (plan, section 9) come for free.
3. _Routes suggested automatically_ from connected streets with drains, cut to a workable size: the plan's original idea in section 9. A follow-up on top of 2.

**Where the street network comes from.** Considered:

1. _Fetched lazily, per area, from the public Overpass service, and kept in a platform-wide table_ (chosen; "lazy" and "shared between organizations" are the maintainer's, 27 November 2026). Only the areas around imported drains are fetched, once. Overpass's own rules discourage an app "relying on the public instances as backend"; our use is a few requests per import, by the server, never per user, with the results kept. A second public Overpass instance is the fallback.
2. _A whole country or province loaded in advance_ from a Geofabrik extract. Rejected by the maintainer: no full networks.
3. _The Dutch national road file (NWB)._ Open data, but it lacks most footpaths. Rejected.

**Who a drain belongs to.** Considered:

1. _A drain has a working group_, assigned by an admin after the import; a route holds only its group's drains. Rejected: an extra step after every import, and drains on a border have to pick one group.
2. _A drain belongs only to its organization; its working groups follow from the transects it is on_ (chosen, 30 November 2026). Only transects have a working group. Coordinators draw routes for their own groups anywhere in the organization. A drain may be on several transects (decided by the maintainer on 30 November 2026). That is harmless: check status is per drain, so a drain just checked on one route shows as checked on the other.

**The route editor.** Considered:

1. _Terra Draw with `terra-draw-route-snap-mode`_ (chosen). Terra Draw is already planned "to try in slice 3" in `AGENTS.md`; the snap mode, by the same author, routes between clicked points over our own GeoJSON network in the browser, and draws straight legs where there is no path. The maintainer tried the demos and accepted the risk of a young library (version 0.4.1, few users), with a short proof first.
2. _`route_snapper`_ (Apache-2.0, more mature). Needs the network pre-built into a binary file, which fits lazy fetching badly. The fallback if the proof fails.

**The base map.** Considered:

1. _OpenFreeMap_ (chosen by the maintainer "for now", 30 November 2026): a free public service of OpenStreetMap vector tiles, without keys, registration or limits, run by one company in Hungary on donations, "as-is" and without SLA. Its access logs keep no IP addresses. The whole step is one style URL. Accepted costs: a third party sees which areas people look at, and it could stop.
2. _A self-hosted vector tile file_: a Protomaps extract of the Netherlands as one PMTiles file on our own disk, served by our API. No third party, nothing to break during the season, but a command to make the extract, a directory outside the releases, bundled style, fonts and sprites, and a fixture extract for development and CI. A follow-up.
3. _OpenStreetMap's own raster tiles_ (`tile.openstreetmap.org`): best effort, may be blocked without notice, raster only. Rejected.

## Design

### Words

- **Traject** (`transect`): a fixed line that volunteers walk. It has a working group, a name, a line, and the drains along it in walking order.
- **Puttenroute** (`transect` of kind `drain`): a transect whose purpose is checking drains. Walking it needs the safety test (the maintainer, 30 November 2026).
- **Traject** of kind `regular`: every other transect, such as one for the toad migration. Drains along it may be offered during a round, but checking them is optional. Not made in v1. The glossary's row for traject gets the two kinds.
- **Straten en paden** (the street network, `streetSegments` in code): the walkable ways of OpenStreetMap, cut at every crossing.
- **Langs een traject**: within 15 m of its line, measured on `geography`.
- **Ver van een straat** (`farFromStreet`): a drain more than 15 m from every street and path. _Not "ver van een pad": in this app "pad" reads as a toad._

### Who may do what

| What                                        | Platform admin | Admin of the organization | Coordinator in the organization           | Volunteer in the organization        | Applicant, other organization |
| ------------------------------------------- | -------------- | ------------------------- | ----------------------------------------- | ------------------------------------ | ----------------------------- |
| See the organization's drains and transects | yes            | yes                       | yes                                       | yes (through the API; screens in 3b) | 404                           |
| Import drains, download drains              | yes            | yes                       | 403                                       | 403                                  | 404                           |
| Make a transect                             | any group      | any group                 | for their own groups                      | 403                                  | 404                           |
| Change a transect, switch it on or off      | yes            | yes                       | of their own groups; 403 for other groups | 403                                  | 404                           |
| Move a transect to another working group    | yes            | yes                       | between their own groups only             | 403                                  | 404                           |

Members of any working group of the organization see its drains and transects (the maintainer, 27 and 30 November 2026). The portal pages stay for coordinators and admins (`RequireManagesSomething`); what volunteers see in the app is slice 3b. The read endpoints already answer volunteers with 200 (`drain.view` and `transect.view`: every member of a working group of the organization, its admins and platform admins), so 3b only adds screens. Applicants and members of other organizations get 404.

New members of `Permission` in `apps/api/src/permissions/rules.ts`: `drain.view`, `drain.import`, `drain.download`, `transect.view`, `transect.create` (with the working group), `transect.update` (with the transect's working group, and the target group when it moves), `streetNetwork.view` (anyone who may make a transect in the organization). "Of the organization" and "own group" are literal, as for the existing rules.

**Passkeys** (`docs/superpowers/specs/2026-11-26-passkeys-for-admins-design.md`): every action of an admin above falls under its 24-hour rule by itself. "Importeer" cannot be undone, so applying an import needs a passkey used in the last 10 minutes. _(Author's call; that design left it to this one.)_ A coordinator making a transect needs no passkey.

### Data model

All tables in `packages/db`. IDs are made by the server: this is administration, not a write from the field. Every moment is `timestamptz`.

**`drains`**, scoped by organization:

- `id`, `organization_id`.
- `municipal_id`: the municipality's own ID, as text. Unique per organization (`drains_municipal_id_key` on `(organization_id, municipal_id)`). This identifies a drain across imports.
- `location`: `geometry(Point, 4326)`, converted from the original.
- `original_x`, `original_y`, `original_srid`: the coordinates and the EPSG code exactly as the file gave them, untouched (25 November 2026).
- `type`: text as the file gives it, or null.
- `street`, `house_number`: from OpenStreetMap at import (see "Street names"); either may be null.
- `distance_to_street_m`: meters to the nearest street or path; `far_from_street` follows from it (more than 15).
- `created_by_import_id`: the import that made it.
- `created_at`, `updated_at`.

**`drain_imports`**, one row per import, scoped by organization: who started it, when, the file name and the file itself, compressed with gzip (kept for traceability; at most 10 MB before compression), the coordinate system and whether it came from the file or the form, the status (`preparing`, `ready`, `failed`, `applied`, `discarded`, `expired`), `applied_at`, `applied_by`, and the counts of the overview.

**`drain_import_rows`**: the parsed rows of an import, with what the overview says about each (`new`, `changed` with which fields, `unchanged`, `missing`; see "What counts as a change") and the warnings (`far_from_street`, `no_longer_along` with the transects). Deleted when an import is discarded or expires; kept when it is applied.

**`drain_revisions`**: one row for every change an import makes to an existing drain: drain, import, the fields with their values before and after, when. Together with `created_by_import_id` this is what a later undo needs: put back the "before" values of one import, and remove the drains it made. _The rule for drains checked after the import is for the undo design._ The table also serves the rule "corrections keep history".

**`transects`**, scoped by organization:

- `id`, `organization_id`, `working_group_id`.
- `kind`: `drain` or `regular`. Fixed after creation.
- `name`: normalized like other names (`normalizeName`); unique per working group regardless of capitals (`transects_name_key` on `(working_group_id, lower(name))`), 409 `name_taken` on `name`. No `@`, because the audit entry holds it.
- `line`: `geometry(LineString, 4326)`, through the custom Drizzle column type over GeoJSON that `AGENTS.md` proposes for slice 3.
- `waypoints`: the points someone clicked, in order (GeoJSON MultiPoint), so the line can be edited again.
- `length_m`: computed on `geography` when saved.
- `street_runs`: the streets the line follows, in order, as `jsonb`: per run the street's name (null for a nameless path or a straight leg), the OpenStreetMap road type, and where it starts and ends along the line in meters. Computed by the server on save, by matching the line to `street_segments` (the line is built on their coordinates). Stored now so turn-by-turn instructions can come later without matching old lines to street data that may have been refreshed since (the maintainer's question, 1 December 2026). _(Author's call on the shape.)_
- `color`: chosen automatically from a fixed palette when made, the next one not used in the organization. _(Author's call.)_
- `active`: transects are switched off, never deleted. _Archiving (a soft delete) is a follow-up._
- `created_at`, `updated_at`.

**`transect_drains`**: `(transect_id, drain_id, position)`, unique per pair; `position` is the walking order. Stored, not computed when shown, so a drain never changes transects unseen (agreed 27 November 2026). Written only when a transect is saved.

**Platform-wide tables** (not scoped by organization: they hold OpenStreetMap data, the same for everyone, like the species list; `AGENTS.md` gets them as the second exception):

- `street_segments`: one walkable way between two crossings: `geometry(LineString, 4326)`, the OpenStreetMap way ID, its road type (OpenStreetMap's `highway` tag, such as `residential` or `footway`), its name (or null), and the cell it was fetched for. The coordinates at a crossing are identical in both segments, which the router needs.
- `street_addresses`: house numbers with their street and point.
- `street_network_cells`: which cells of a fixed grid are loaded, with when and from which source. _(Author's call: cells of 0.01° by 0.01°, roughly 1 km, make "is this area loaded" a lookup.)_

### Importing drains

Only the organization's admins and platform admins import. The pages are `/drains/import` and `/drains/imports/{id}`.

**The file.** One fixed format, made by us from whatever the municipality sends, with QGIS or similar (agreed 25 November 2026): GeoJSON, a FeatureCollection of Points, each with the property `id` (required, the municipality's ID) and optionally `type`. The coordinate system comes from the file's `crs` member when QGIS wrote one; otherwise the person chooses it. _The exact property names may change once the real file is known; the importer reads them in one place._

**Step 1, choose a file.** Title "Putten importeren", no subtitle.

- "Bestand": a drop zone, then "putten-voorbeeldstad.geojson · 24 putten gevonden".
- "Coördinatenstelsel": read-only with "uit het bestand" when the file names it. Otherwise a required choice ("Kies het coördinatenstelsel"): RD New (EPSG:28992), WGS84 (EPSG:4326), ETRS89 (EPSG:4258); more can be added when a file needs one. Without a choice, "Volgende" shows "Kies het coördinatenstelsel van het bestand." The page never says how it decided.
- A platform admin chooses the organization first.
- "Volgende" uploads. The API parses the file at once and refuses it as a whole, with every bad row listed, when a row has no ID, an ID appears twice, a row has no point, or a converted point lies outside the Netherlands (longitude 3.2 to 7.3, latitude 50.7 to 53.6). Nothing is stored for a refused file. _(Agreed 27 November 2026: we make the file ourselves, so fixing it beats a half-imported baseline.)_
- Conversion is done by PostGIS (`ST_Transform`), never in the browser.

**Step 2, waiting.** Title "Putten importeren", subtitle "putten-voorbeeldstad.geojson · 24 putten".

- Three steps with their state: "Bestand gelezen", "Straten en paden in de buurt ophalen", "Overzicht maken".
- "Dit duurt meestal minder dan een minuut. Je krijgt een mail als het klaar is, dus je kunt deze pagina sluiten." The page shows the overview by itself when it is ready.
- The worker does the work (see "Fetching streets and paths"); the overview is built only once the streets are there, so it already holds street names (the maintainer preferred waiting to a "street unknown" state, 27 November 2026).
- **The mail is always sent** when the overview is ready, and when it failed (the maintainer, 1 December 2026: no button, no timers, no presence detection).
- When the fetch fails after its retries, the import becomes `failed`, the page says "Het ophalen van de straten is niet gelukt.", and a mail says so. "Probeer opnieuw" starts the work again from the stored file.

The mails go through the mail queue of the worker (part 2 of slice 1), with the usual greeting:

```
Onderwerp: Het overzicht van je import staat klaar

Het overzicht van je import van {bestand} staat klaar. Bekijk wat er verandert en bevestig de import:
{link}

Er is nog niets geïmporteerd. Dat gebeurt pas als je op Importeer drukt.
```

```
Onderwerp: Je import van putten is niet gelukt

Het ophalen van de straten bij je import van {bestand} is niet gelukt. Probeer het later opnieuw:
{link}
```

**Step 3, what will change.** Title "Putten importeren", subtitle "putten-voorbeeldstad.geojson · 24 putten · controleer wat er verandert".

- One line of badges that filter the table and the map together: "Alles (24)", "18 nieuw", "3 gewijzigd", "3 ongewijzigd", "2 niet meer in het bestand, blijven staan", "1 ver van een straat". The filtering runs on the server.
- The table: "Putnummer", "Straat" ("Esdoornlaan, bij 14"), "Verandering":
  - "Nieuw"; "Nieuw · ver van een straat".
  - "Type gewijzigd van kolk 300x500 naar kolk rond".
  - "4 m verplaatst". A moved drain that is no longer within 15 m of a transect it is on adds "ligt niet meer langs traject Esdoornlaan" (the only place this warning appears, 30 November 2026). It stays on the transect; the transect's editor shows it as not along the line.
  - "Niet meer in het bestand · blijft staan".
- The map: new drains green, changed orange, unchanged grey, a moved drain with its old place dashed, drains no longer in the file as a dashed circle. The legend is a small box in the bottom right corner of the map, as on every map.
- On a wide screen the table is on the left and the map on the right; on a narrow screen the map comes first.
- "Annuleer import" discards it; "Importeer" opens the confirmation.

**What counts as a change.** _(Author's call.)_ A drain in the file is compared with the stored one by its `municipal_id`:

- **Type:** any difference in the text. Shown as "Type gewijzigd van … naar …".
- **Location:** the distance between the stored `location` and the newly converted point, on `geography`. From 0.5 m it is a move, shown as "{n} m verplaatst", and the original coordinates and coordinate system are replaced. Below 0.5 m it is not a change and nothing is updated, so a re-export with other decimals, or the same drains in another coordinate system, gives "ongewijzigd".

Every change writes a `drain_revisions` row with the old and new values of the fields that changed.

**Step 4, confirm.** A `ConfirmDialog`: "Putten importeren?", "Er komen 18 nieuwe putten bij en 3 putten veranderen.", "Dit kun je niet ongedaan maken.", buttons "Terug" and "Importeer". Applying needs a passkey from the last 10 minutes (see "Who may do what").

**Applying.** One transaction, under a lock on the organization's drains:

1. If any drain of the organization changed since the overview was made (another import was applied), the API answers 409 `import_outdated`, the import goes back to `preparing`, and the page shows the new overview when it is ready. _(Agreed 27 November 2026.)_
2. Insert the new drains; update the changed ones and write their `drain_revisions`; leave missing ones alone.
3. Write one audit entry `drain_import.applied` with the counts and the import ID.
4. Send `drains-changed` (audience `organization`).

Applying an applied import again answers 200 with the same result and changes nothing. After applying, the page says "De putten zijn geïmporteerd." with a link "Bekijk de putten" to the drains page.

An overview that is not applied within 7 days expires; a daily worker job marks it `expired` and deletes its rows. _(Agreed 27 November 2026.)_

### Fetching streets and paths

A pg-boss job in the worker, queued when an import is uploaded:

1. Find the cells that cover every drain of the file plus a margin of 500 m and are not in `street_network_cells` yet.
2. Fetch them from Overpass in as few requests as reasonable: only ways where walking is allowed by law (the maintainer, 1 December 2026), and the addresses. Taken: OpenStreetMap road types `footway`, `path`, `pedestrian`, `living_street`, `residential`, `service`, `unclassified`, `tertiary`, `secondary`, `primary`, `cycleway`, `steps` and `track`. Left out: motorways and expressways (`motorway`, `trunk` and their links, and every way tagged `motorroad=yes`), ways tagged `foot=no`, and ways tagged `access=no` or `access=private` unless they also say `foot=yes`. Addresses are the points and buildings with `addr:housenumber`. Only bounding boxes leave our server. The requests carry a User-Agent naming PadVinder and its repository, never a person's details. One request at a time; on 429 or 504 wait 30 seconds and retry; at most 5 attempts, then the second instance (`overpass.private.coffee` or whichever is listed as public then), then `failed`. _(Numbers are the author's call.)_
3. Cut the ways at every shared node into `street_segments`, store the addresses, mark the cells.
4. Then build the overview: per drain the nearest segment (its name is the street), the nearest address on that street within 100 m (its number becomes "bij {nummer}"; none, just the street), the distance to the nearest segment, and the comparison with the drains already there.

Cells once loaded are not refreshed in v1; streets in residential areas rarely change, and a saved transect keeps its own line regardless. _Refreshing old cells is a follow-up._

OpenStreetMap's licence allows keeping the copy. Street names on our drains fall under the Geocoding guideline: names and addresses are "not a substantial extract", so our drains do not come under the licence. If serving the stored ways to logged-in browsers counts as public use, the ways and the transect lines must be offerable under the same licence; acceptable, since transects become public later anyway. (Checked 27 November 2026; not legal advice.)

### Street names

A drain's street is the name of the nearest street segment. Its house number is a landmark, shown as "Esdoornlaan, bij 14", not a postal address. When the nearest segment has no name (a footpath), the street is the nearest named segment within 50 m, else empty, and the table shows "–". The import recomputes both for new and moved drains.

### The drains page

`/drains`. Title "Putten", subtitle "24 putten". Buttons "Download putten" and "Importeer putten" for admins only.

- On a wide screen the table is on the left and the map on the right, on a narrow screen the map first. The same layout serves every page in this design.
- Above the table a search field "Zoek op putnummer of straat" and badges: "Alles", "Niet in een traject" (on no active transect), "Ver van een straat". Search and filters run on the server; the table comes in pages of 50, and the map gets every drain matching the same filter in one response (points with ID, number and whether it is on a transect; hundreds of points are small). _(Author's call on the split.)_
- The table: "Putnummer", "Straat", "Trajecten" (names, or "geen").
- Hovering a drain on the map accents it there and its row in the table, and hovering a row accents the drain on the map (the maintainer, 1 December 2026).
- A click on a drain, on the map or in the table, changes the address to `/drains/{id}`: the same page with that drain selected, the map centered on it with a small popup (number, street, type, transects) and its row marked. The address can be shared and the back button returns to the list. The popup does not show the original coordinates or the import (30 November 2026). _(Author's call: the same page, not a page of its own.)_
- The map shows the drains, coloured by transect (white with a dark ring when on none; an orange ring when far from a street), and the active transects as lines in their colour. The legend in the bottom right lists every transect with its length ("Esdoornlaan · 1,1 km"), then "niet in een traject" and "ver van een straat".
- A platform admin, or anyone who manages something in more than one organization, chooses the organization at the top of the page; the choice is in the address (`?organization=<id>`). _(Author's call.)_
- "Download putten" gives a CSV with Dutch headers: Putnummer, Type, Straat, Huisnummer, Lengtegraad, Breedtegraad, Originele X, Originele Y, Origineel stelsel, Trajecten. No names of people. _(Author's call on the format.)_

### Transects

**The list**, `/transects`. Title "Trajecten", button "Nieuw traject" for admins and coordinators. Search "Zoek op naam" and a working group filter, on the server. Columns: "Naam" (with its colour), "Puttenroute" (✓ or empty), "Werkgroep", "Putten", "Lengte", "Actief". Inactive transects stay in the list, in grey. The map shows the transects as lines and all drains in grey. A click on a row opens the transect.

**A transect**, `/transects/{id}`. Like the working group page:

- Title: the name. Subtitle: "Puttenroute · Noord · 8 putten · 1,1 km · Actief ✓" (or ✗). "Puttenroute" is left out for a transect of kind `regular`.
- Button "Wijzig" for whoever may change it.
- Left: "Putten op dit traject (8), in loopvolgorde", a numbered list with number and street. Right: the map with the line, the drains numbered, drains along the line but not on it dashed, other drains and transects grey.

**Changing a transect**, `/transects/{id}/edit`, and **a new one**, `/transects/new`. A mode of the same page:

- Title and subtitle stay as on the detail page (for a new transect, the title "Nieuw traject"); in the subtitle, "Actief" becomes a switch. "Annuleer" and "Bewaar" take the place of "Wijzig". No "Nieuw traject" button. (All the maintainer's, 30 November 2026.)
- The form, left: "Naam", "Werkgroep" (an admin chooses any group of the organization, a coordinator only their own), the checkbox "Puttenroute" (see below), then "Putten op dit traject (8), in loopvolgorde" with ✕ per drain, and "Langs dit traject, niet erop (2)" with "Voeg toe" per drain, and at the bottom "8 putten · 1,1 km".
- The map, right, with a box in its top left corner: "Klik op de kaart om punten te zetten. De lijn volgt straten en paden. Waar geen weg is, trekt hij een rechte lijn." and the text buttons "Ongedaan maken" (removes the last point) and "Opnieuw" (removes all points).
- Clicking a point extends the line along the network to it (Terra Draw with the route snap mode). Where the network has no way, the leg is straight.
- Drains that come within 15 m of the line as it changes are added to the transect; a drain taken out with ✕ stays out (it moves to "Langs dit traject, niet erop") unless someone adds it again. So: a drain is added automatically only when the line comes near it, never just because it was near before. The walking order is the order along the line (`ST_LineLocatePoint` on the server, the same computation in the browser to show it); there is no dragging.
- A drain on the transect that is no longer within 15 m of the line (moved by an import) is marked "ligt niet meer langs het traject"; "Bewaar" refuses until it is taken out or the line passes it again.
- "Bewaar" sends name, working group, active, and the route as one field (waypoints, line, drain IDs). The server checks: every drain belongs to the organization and lies within 15 m of the line, the line is valid, and the transect did not change since it was opened (`updatedAt`; else 409 `transect_changed`). It recomputes `position` and `length_m`.
- The editor loads the street network for the organization's drains plus the 500 m margin (`GET /api/street-network?organizationId={id}`, GeoJSON; `organizationId` is required for now, and a later page for platform admins can add other filters to the same route, the maintainer, 1 December 2026). The server returns only segments within the envelope of that organization's drains plus 500 m, never a box the client chooses: the loaded cells are shared, and which cells exist would otherwise show roughly where other organizations have drains. _(Author's call.)_. Clicking outside the loaded cells gives a straight leg. _Fetching streets for an area without drains (a regular transect far from any drain) is a follow-up._
- Switching a transect off keeps it, its line and its drains; it disappears from "Niet in een traject" counts and, in slice 3b, from the app.

**The Puttenroute checkbox.** "Puttenroute", with an ⓘ that opens: "Een puttenroute is een traject om putten te controleren. Wie hem loopt, moet eerst de veiligheidstoets doen. Op een ander traject kunnen ook putten liggen, maar controleren is daar optioneel." Checked means kind `drain`, unchecked `regular`. In v1 the checkbox is checked and disabled: every new transect is a drain route, until counting toads exists (v1.1). The kind cannot change after creation, because rounds will depend on it. (The maintainer, 30 November 2026.)

### The map

One map component in `packages/ui` (`MapView` or similar), MapLibre GL JS through `react-map-gl`, used by every page here and by the app in slice 3b:

- Layers for drains (circles), transect lines, the dashed and numbered variants of the editor, and the import's change colours, each fed with GeoJSON.
- The legend as an overlay in the bottom right corner, a vertical list. The editor's instructions in the top left. Attribution "© OpenStreetMap-bijdragers" with the link, through MapLibre's attribution control.
- Stories with fixture data (made-up drains); how the visual tests render a WebGL map deterministically is the builder's.

### The base map

- **OpenFreeMap** (chosen by the maintainer on 30 November 2026, "for now"): the style `https://tiles.openfreemap.org/styles/liberty` or one of its other styles, chosen by the builder for legibility of streets and paths. No key.
- **One place.** The style URL is a single constant in `packages/ui`, so a move to a self-hosted extract (a follow-up) changes only that constant and adds the serving.
- **Attribution:** MapLibre's attribution control shows OpenFreeMap's text ("OpenFreeMap © OpenMapTiles Data from OpenStreetMap") with the link to <https://www.openstreetmap.org/copyright>; that covers the "© OpenStreetMap-bijdragers" rule above.
- **Tests:** stories, visual tests and end-to-end tests show real map tiles from fixtures in the repository, so CI never calls OpenFreeMap and screenshots stay the same (the maintainer's question, 1 December 2026). The fixture is a small extract of a few streets (a PMTiles file of a few hundred kilobytes, or a handful of tiles), with the style, the glyphs for the fonts it uses and the sprites; Storybook (`staticDirs`) and the dev servers serve them as static files, and the map component takes the style URL as a prop. Not MSW: MapLibre fetches tiles inside its web worker, where intercepting them is less certain than serving files. It is OpenStreetMap data, with the attribution in a README next to it. _(Author's call.)_
- **Privacy note:** the browser asks OpenFreeMap for tiles, so OpenFreeMap sees the person's IP address and which area they view; it sets no cookies and keeps no IP addresses in its access logs (its privacy page, checked 30 November 2026). The drains themselves never go there.

### API

All under `/api`, Zod schemas in `packages/contracts`, errors with `apiErrorSchema`, `PATCH` partial as usual.

- Drains, imports and transects belong to an organization, so their lists and creates have it in the path; the street network is platform-wide, so it takes the organization as a filter instead (the maintainer, 1 December 2026).
- `GET /organizations/{id}/drains` (search, filters, page), `GET /organizations/{id}/drains/map` (same filters, all points), `GET /drains/{id}`, `GET /organizations/{id}/drains/download` (CSV).
- `POST /organizations/{id}/drain-imports` (multipart: the file, optionally `srid`): 201 with the import, or 400 `invalid_drain_file` with `issues` per row (`path` like `features.12.properties.id`), or 400 `coordinate_system_required`.
- `GET /drain-imports/{id}`: status and counts. `GET /drain-imports/{id}/rows` (filter, page) and `GET /drain-imports/{id}/map`.
- `POST /drain-imports/{id}/retry`, `POST /drain-imports/{id}/discard`, `POST /drain-imports/{id}/apply` (409 `import_outdated`, 409 `import_not_ready`).
- `GET /organizations/{id}/transects` (search, working group, page), `POST /organizations/{id}/transects`, `GET /transects/{id}` (with its drains in order and the drains along it but not on it), `PATCH /transects/{id}` (`name`, `workingGroupId`, `active`, `route`).
- `GET /street-network?organizationId=`: segments as GeoJSON within the organization's drains plus 500 m.

New error codes: `invalid_drain_file`, `coordinate_system_required`, `import_outdated`, `import_not_ready`, `transect_changed`, `drain_not_along_line`, with Dutch texts in `packages/ui/src/lib/messages.ts`.

New live events, both audience `organization`: `drains-changed` (after an import is applied) and `transects-changed` (after a transect is made or changed). The portal refetches its drain and transect queries on them and when the stream reopens.

### Audit log

`drain_import.applied` (counts, no names), `transect.created`, `transect.updated` (`transectNameFrom`/`To`, `workingGroupFrom`/`To` as IDs, `routeChanged: true`, only what changed), `transect.deactivated`, `transect.activated`. `transectName`, `transectNameFrom` and `transectNameTo` go into `THING_NAME_AUDIT_KEYS`. A save that changes nothing writes no entry. Drain values are not in the audit entry; they are in `drain_revisions`.

### Seed

Made-up drains for "Paddentrek Voorbeeldstad" around one area, with one or two drain routes, and the matching street cells, so the pages show something after setup without Overpass. The location is not one of the municipality's drains; the repository is public. _Which area is the builder's call._

### Tests

As `AGENTS.md` asks, and in particular:

- Every endpoint behind a permission: one `expectStatuses` test over the whole cast. The cast gets drains and transects in both organizations.
- The importer: each file error; a file in RD New and one in WGS84 giving the same `location`; the original coordinates kept exactly; the same file twice changes nothing; a changed type and a moved drain give `drain_revisions`; a drain missing from the file stays; two imports applied in turn give 409 `import_outdated` to the second.
- The street fetch against a recorded Overpass response (Vitest never calls Overpass): cutting ways at crossings, nearest street and number, far from a street, the retry and the fallback, a cell fetched once.
- The mails: one when the overview is ready, one when it failed, none for a refused file.
- Transects: names unique per group; a coordinator of another group gets 403, another organization 404; the walking order along the line; a drain not along the line refused; `transect_changed`.
- The CSV holds no names of people.
- The migration runs against a database with data in the shape of today.
- Playwright: import a file through all four steps; draw a transect in the editor and save it.

## Order of work

1. **Proof of the route editor** (throwaway, not merged): Terra Draw with the route snap mode on a network fetched from Overpass for a small test area, in a plain page. It must show: routing between clicked points, straight legs, removing the last point, starting over, editing a saved line from its waypoints, and the size of network it handles smoothly. If it fails, the same proof with `route_snapper`. The result decides the editor's library; the builder reports it to the maintainer before step 4.
2. **The map:** the map component with OpenFreeMap, its stories, the tile fixtures, attribution.
3. **Drains:** the tables, the importer and the worker job, the street network, the four import steps, the drains page, download, mails, audit, events.
4. **Transects:** the tables, the list, the detail page, the editor, audit, events; the glossary and `AGENTS.md`.

## Left to the builder

- File, module and component names; exact field names within the behavior above.
- The Overpass query, and how cells are grouped into requests.
- How the browser computes "within 15 m" and the walking order to match the server.
- The palette of transect colours.
- Page size, and whether the map points come with the page or separately.
- Remaining small Dutch texts, in the style of `AGENTS.md`.

## Follow-ups

- **Slice 3b:** what volunteers see of drains and transects in the app (its own design).
- Routes suggested automatically from the street network.
- Turn-by-turn instructions from `street_runs`.
- Undoing an import.
- Retiring a drain.
- Archiving a transect (a soft delete).
- Fetching streets for an area without drains, and refreshing old cells.
- Square or round, drain types, and the emptying calendar, once the municipality's data is known.
- A self-hosted Overpass or a Geofabrik extract, if the public instances turn out unreliable.
- A self-hosted base map (a Protomaps extract as a PMTiles file served by our API), replacing OpenFreeMap.

## Open questions

None that block planning.
