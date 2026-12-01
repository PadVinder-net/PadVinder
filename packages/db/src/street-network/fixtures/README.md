# Recorded Overpass response

`overpass-houten.json` is one recorded response of the Overpass API for the box
`[5.171, 52.03, 5.179, 52.035]` (west, south, east, north; the centre of Houten), fetched on
1 December 2026. Tests and the seed use it, so they never call Overpass. It holds the walkable ways
with their nodes and the addresses in that box, with only the tags the importer reads.

Data © OpenStreetMap contributors, available under the Open Database License:
<https://www.openstreetmap.org/copyright>.

To remake it, run `node scripts/record-overpass-fixture.ts` from the repository root. It calls
Overpass once, so do it rarely and by hand, then run the street network tests.
