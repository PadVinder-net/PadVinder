import type { Member } from "../members";

/** What a volunteer sees: names and who is coordinator. */
export const membersFixture: Member[] = [
  {
    membershipId: "0192f3c0-0000-7000-8000-0000000000e1",
    userId: "0192f3c0-0000-7000-8000-0000000000f1",
    name: "Anna de Vries",
    isCoordinator: true,
  },
  {
    membershipId: "0192f3c0-0000-7000-8000-0000000000e2",
    userId: "0192f3c0-0000-7000-8000-0000000000f2",
    name: "Bram Jansen",
    isCoordinator: false,
  },
  {
    membershipId: "0192f3c0-0000-7000-8000-0000000000e3",
    userId: "0192f3c0-0000-7000-8000-0000000000f3",
    name: "Çiğdem Yıldız",
    isCoordinator: false,
  },
  {
    membershipId: "0192f3c0-0000-7000-8000-0000000000e4",
    userId: "0192f3c0-0000-7000-8000-0000000000f4",
    name: "",
    isCoordinator: false,
  },
];

/**
 * What a coordinator sees: the same people with email address, phone, whether they logged in and
 * their safety clearance of this season.
 */
export const membersWithContactFixture: Member[] = [
  {
    ...membersFixture[0]!,
    email: "anna@example.test",
    phone: "06 12345678",
    hasLoggedIn: true,
    safetyClearance: { season: 2027, passedAt: "2026-11-14T19:12:00+01:00" },
  },
  {
    ...membersFixture[1]!,
    email: "bram@example.test",
    phone: null,
    hasLoggedIn: true,
    safetyClearance: null,
  },
  {
    ...membersFixture[2]!,
    email: "cigdem@example.test",
    phone: "06 87654321",
    hasLoggedIn: true,
    safetyClearance: { season: 2027, passedAt: "2027-01-05T09:30:00+01:00" },
  },
  {
    ...membersFixture[3]!,
    email: "nieuw@example.test",
    phone: null,
    hasLoggedIn: false,
    safetyClearance: null,
  },
];
