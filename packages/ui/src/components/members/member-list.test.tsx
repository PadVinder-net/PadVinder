import {
  membersFixture,
  membersWithContactFixture,
  workingGroupsFixture,
} from "@padvinder/contracts/fixtures";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { MemberList } from "./member-list";

const noord = workingGroupsFixture[2]!;
const zuidOost = workingGroupsFixture[4]!;

test("one group shows no subheading; two groups show two", () => {
  const { unmount } = render(
    <MemberList groups={[{ workingGroup: noord, members: membersFixture }]} />,
  );
  expect(screen.getByRole("heading", { name: "Leden" })).toBeVisible();
  expect(screen.queryByRole("heading", { level: 3 })).toBeNull();
  unmount();
  render(
    <MemberList
      groups={[
        { workingGroup: noord, members: membersFixture },
        { workingGroup: zuidOost, members: [] },
      ]}
    />,
  );
  expect(screen.getAllByRole("heading", { level: 3 })).toHaveLength(2);
  expect(screen.getByText("Deze werkgroep heeft nog geen leden.")).toBeVisible();
});

test("coordinators are marked", () => {
  render(<MemberList groups={[{ workingGroup: noord, members: membersFixture }]} />);
  expect(screen.getAllByText("coördinator")).toHaveLength(1);
  expect(screen.getByText("Anna de Vries").parentElement).toHaveTextContent("coördinator");
});

test("rows open the member when onOpen is given, otherwise are plain", async () => {
  const onOpen = vi.fn();
  const { unmount } = render(
    <MemberList groups={[{ workingGroup: noord, members: membersFixture }]} onOpen={onOpen} />,
  );
  await userEvent.click(screen.getByRole("button", { name: /Bram Jansen/ }));
  expect(onOpen).toHaveBeenCalledWith(membersFixture[1]!.membershipId);
  unmount();
  render(<MemberList groups={[{ workingGroup: noord, members: membersFixture }]} />);
  expect(screen.queryByRole("button")).toBeNull();
});

test("with canOpen, only the rows of groups it allows open", async () => {
  const onOpen = vi.fn();
  const zuidOostMember = {
    ...membersFixture[1]!,
    membershipId: "0192f3c0-0000-7000-8000-0000000000e9",
    name: "Lotte Smit",
  };
  render(
    <MemberList
      groups={[
        { workingGroup: noord, members: membersFixture },
        { workingGroup: zuidOost, members: [zuidOostMember] },
      ]}
      onOpen={onOpen}
      canOpen={(workingGroupId) => workingGroupId === noord.id}
    />,
  );
  expect(screen.getByRole("button", { name: /Bram Jansen/ })).toBeVisible();
  expect(screen.queryByRole("button", { name: /Lotte Smit/ })).toBeNull();
  expect(screen.getByText("Lotte Smit")).toBeVisible();
});

test("a member without a name, and one who never logged in, get their placeholder", () => {
  render(
    <MemberList
      groups={[
        {
          workingGroup: noord,
          members: [membersFixture[3]!, { ...membersWithContactFixture[3]!, name: "" }],
        },
      ]}
    />,
  );
  expect(screen.getByText("(nog geen naam)")).toBeVisible();
  expect(screen.getByText("(nog niet ingelogd)")).toBeVisible();
});

test("a hidden group shows its name and the bar, and no member or request", async () => {
  const onReveal = vi.fn();
  render(
    <MemberList
      groups={[{ workingGroup: noord, members: membersFixture }]}
      hiddenGroups={[zuidOost]}
      onReveal={onReveal}
    />,
  );
  expect(screen.getByRole("heading", { name: zuidOost.name })).toBeVisible();
  expect(screen.queryByText("Deze werkgroep heeft nog geen leden.")).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Toon met je toegangssleutel" }));
  expect(onReveal).toHaveBeenCalledOnce();
});

test("without onReveal nothing changes", () => {
  render(
    <MemberList
      groups={[{ workingGroup: noord, members: membersFixture }]}
      hiddenGroups={[zuidOost]}
    />,
  );
  expect(screen.queryByRole("heading", { name: zuidOost.name })).toBeNull();
  expect(screen.queryByRole("button", { name: "Toon met je toegangssleutel" })).toBeNull();
});

test("rows of a revealable group open although canOpen says no", async () => {
  const onOpen = vi.fn();
  render(
    <MemberList
      groups={[{ workingGroup: noord, members: membersFixture }]}
      onOpen={onOpen}
      canOpen={() => false}
      revealable={() => true}
    />,
  );
  await userEvent.click(screen.getAllByRole("button")[0]!);
  expect(onOpen).toHaveBeenCalledOnce();
});

test("with the safety clearance, each row says whether the person passed the test", () => {
  render(<MemberList groups={[{ workingGroup: noord, members: membersWithContactFixture }]} />);
  expect(
    screen.getByText("Veiligheidstoets gedaan op 14 november 2026 (seizoen 2027)"),
  ).toBeVisible();
  expect(screen.getAllByText("Veiligheidstoets nog niet gedaan")).toHaveLength(2);
});

test("without the safety clearance, no line and no filter", () => {
  render(<MemberList groups={[{ workingGroup: noord, members: membersFixture }]} />);
  expect(screen.queryByText(/Veiligheidstoets/)).toBeNull();
  expect(screen.queryByRole("switch")).toBeNull();
});

test("the filter keeps those who did not pass, and leaves out groups without the field", async () => {
  render(
    <MemberList
      groups={[
        { workingGroup: noord, members: membersWithContactFixture },
        { workingGroup: zuidOost, members: membersFixture },
      ]}
    />,
  );
  await userEvent.click(
    screen.getByRole("switch", { name: "Alleen wie de veiligheidstoets nog niet deed" }),
  );
  expect(screen.queryByText("Anna de Vries")).toBeNull();
  expect(screen.getByText("Bram Jansen")).toBeVisible();
  expect(screen.queryByRole("heading", { name: zuidOost.name })).toBeNull();
});

test("with the filter on and everyone passed, the group says so", () => {
  render(
    <MemberList
      groups={[{ workingGroup: noord, members: membersWithContactFixture.slice(0, 1) }]}
      initialOnlyWithoutClearance
    />,
  );
  expect(
    screen.getByText("Iedereen in deze werkgroep heeft de veiligheidstoets gedaan."),
  ).toBeVisible();
});
