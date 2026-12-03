// The only place, with the files `.oxlintrc.json` names, that may write `sql`…``. A helper is a
// small fragment for something Drizzle's query builder cannot express (PostGIS, collations,
// `filter`, `at time zone`, JSON, row comparisons, column defaults from a database function); it
// takes columns from the schema, so callers stay type-checked. Whole statements live here only
// where no table of the schema is involved: advisory locks (`locks.ts`), `pg_notify`
// (`notify.ts`), a `select` without a table (`system.ts`), the system catalogs (`catalog.ts`) and
// test setup (`testing.ts`, through `@padvinder/db/testing` only). Add a helper in the file of its
// topic instead of `sql` in feature code.
export * from "./aggregates";
export * from "./catalog";
export * from "./collation";
export * from "./defaults";
export * from "./expressions";
export * from "./json";
export * from "./locks";
export * from "./notify";
export * from "./postgis";
export * from "./time";
export * from "./system";
export * from "./generated";
