import {
  applicantMeFixture,
  coordinatorMeFixture,
  meFixture,
  platformAdminMeFixture,
  twoOrganizationsMeFixture,
} from "@padvinder/contracts/fixtures";
import type { MeResponse } from "@padvinder/contracts";
import { expect, test } from "vitest";
import { managesSomething, navigationFor, readsAuditLog } from "./navigation";

/** An organization admin without any membership. */
const organizationAdminMe: MeResponse = {
  ...applicantMeFixture,
  organizationAdminOf: twoOrganizationsMeFixture.organizationAdminOf,
};

/** An admin of two organizations, without any membership. */
const twoOrganizationAdminMe: MeResponse = {
  ...applicantMeFixture,
  organizationAdminOf: [
    ...twoOrganizationsMeFixture.organizationAdminOf,
    { id: "0192f3c0-0000-7000-8000-0000000000a1", name: "Paddentrek Voorbeeldstad" },
  ],
};

test("navigationFor puts Aanmeldingen after Werkgroepen for a coordinator", () => {
  expect(navigationFor(coordinatorMeFixture)).toEqual([
    { label: "Werkgroepen", to: "/working-groups" },
    { label: "Aanmeldingen", to: "/membership-requests" },
    { label: "Putten", to: "/drains" },
    { label: "Trajecten", to: "/transects" },
  ]);
});

test("navigationFor", () => {
  // An admin of exactly one organization goes straight to it.
  expect(navigationFor(twoOrganizationsMeFixture).map((item) => [item.label, item.to])).toEqual([
    ["Werkgroepen", "/working-groups"],
    ["Aanmeldingen", "/membership-requests"],
    ["Putten", "/drains"],
    ["Trajecten", "/transects"],
    ["Organisatie", "/organizations/0192f3c0-0000-7000-8000-0000000000a2"],
    ["Logboek", "/audit-log"],
  ]);
  expect(navigationFor(organizationAdminMe)).toEqual([
    { label: "Werkgroepen", to: "/working-groups" },
    { label: "Aanmeldingen", to: "/membership-requests" },
    { label: "Putten", to: "/drains" },
    { label: "Trajecten", to: "/transects" },
    { label: "Organisatie", to: "/organizations/0192f3c0-0000-7000-8000-0000000000a2" },
    { label: "Logboek", to: "/audit-log" },
  ]);
  expect(navigationFor(twoOrganizationAdminMe).map((item) => [item.label, item.to])).toEqual([
    ["Werkgroepen", "/working-groups"],
    ["Aanmeldingen", "/membership-requests"],
    ["Putten", "/drains"],
    ["Trajecten", "/transects"],
    ["Organisaties", "/organizations"],
    ["Logboek", "/audit-log"],
  ]);
  expect(navigationFor(platformAdminMeFixture).map((item) => item.to)).toEqual([
    "/working-groups",
    "/membership-requests",
    "/drains",
    "/transects",
    "/organizations",
    "/species",
    "/audit-log",
    "/platform-admins",
    "/delete-account",
    "/system",
  ]);
  expect(navigationFor(platformAdminMeFixture).map((item) => item.label)).toEqual([
    "Werkgroepen",
    "Aanmeldingen",
    "Putten",
    "Trajecten",
    "Organisaties",
    "Soorten",
    "Logboek",
    "Hoofdbeheerders",
    "Account verwijderen",
    "Systeemstatus",
  ]);
  // A platform admin who also administers one organization sees all of them.
  expect(
    navigationFor({
      ...platformAdminMeFixture,
      organizationAdminOf: twoOrganizationsMeFixture.organizationAdminOf,
    }).map((item) => item.to),
  ).toEqual([
    "/working-groups",
    "/membership-requests",
    "/drains",
    "/transects",
    "/organizations",
    "/species",
    "/audit-log",
    "/platform-admins",
    "/delete-account",
    "/system",
  ]);
  expect(navigationFor(meFixture)).toEqual([]);
  expect(navigationFor(applicantMeFixture)).toEqual([]);
});

test("navigationFor puts Hoofdbeheerders and Account verwijderen between Logboek and Systeemstatus, for a platform admin only", () => {
  const items = navigationFor(platformAdminMeFixture);
  const logboek = items.findIndex((item) => item.label === "Logboek");
  expect(items.slice(logboek, logboek + 4)).toEqual([
    { label: "Logboek", to: "/audit-log" },
    { label: "Hoofdbeheerders", to: "/platform-admins" },
    { label: "Account verwijderen", to: "/delete-account" },
    { label: "Systeemstatus", to: "/system" },
  ]);
  for (const me of [organizationAdminMe, twoOrganizationAdminMe, coordinatorMeFixture, meFixture]) {
    const paths = navigationFor(me).map((item) => item.to);
    expect(paths).not.toContain("/platform-admins");
    expect(paths).not.toContain("/delete-account");
  }
});

test("managesSomething", () => {
  expect(managesSomething(platformAdminMeFixture)).toBe(true);
  expect(managesSomething(organizationAdminMe)).toBe(true);
  expect(managesSomething(coordinatorMeFixture)).toBe(true);
  expect(managesSomething(meFixture)).toBe(false);
  expect(managesSomething(applicantMeFixture)).toBe(false);
});

test("readsAuditLog: a platform admin or an admin of at least one organization", () => {
  expect(readsAuditLog(platformAdminMeFixture)).toBe(true);
  expect(readsAuditLog(organizationAdminMe)).toBe(true);
  expect(readsAuditLog(twoOrganizationAdminMe)).toBe(true);
  expect(readsAuditLog(coordinatorMeFixture)).toBe(false);
  expect(readsAuditLog(meFixture)).toBe(false);
  expect(readsAuditLog(applicantMeFixture)).toBe(false);
});

test("Putten comes after Aanmeldingen for everyone who manages something", () => {
  for (const me of [
    coordinatorMeFixture,
    organizationAdminMe,
    twoOrganizationAdminMe,
    platformAdminMeFixture,
  ]) {
    const labels = navigationFor(me).map((item) => item.label);
    expect(labels[labels.indexOf("Aanmeldingen") + 1]).toBe("Putten");
  }
  expect(navigationFor(meFixture).map((item) => item.label)).not.toContain("Putten");
  expect(navigationFor(applicantMeFixture).map((item) => item.label)).not.toContain("Putten");
});

test("Trajecten comes after Putten for everyone who manages something", () => {
  for (const me of [
    coordinatorMeFixture,
    organizationAdminMe,
    twoOrganizationAdminMe,
    platformAdminMeFixture,
  ]) {
    const labels = navigationFor(me).map((item) => item.label);
    expect(labels[labels.indexOf("Putten") + 1]).toBe("Trajecten");
  }
  expect(navigationFor(meFixture).map((item) => item.label)).not.toContain("Trajecten");
  expect(navigationFor(applicantMeFixture).map((item) => item.label)).not.toContain("Trajecten");
});
