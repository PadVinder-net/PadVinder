import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { DrainTypeInstruction } from "./drain-type-instruction";

const steps = ["Eerste.", "Tweede.", "Derde."];

test("shows the steps without a video", () => {
  const { container } = render(
    <DrainTypeInstruction type="kolk rond" instruction={{ steps }} onNext={vi.fn()} />,
  );
  expect(screen.getByText("Zo open je deze put")).toBeVisible();
  expect(screen.getByText("Type: kolk rond")).toBeVisible();
  expect(screen.getAllByRole("listitem")).toHaveLength(3);
  expect(container.querySelector("video")).toBeNull();
});

test("a video is lazy, the steps stay, and Verder is the only way on", async () => {
  const onNext = vi.fn();
  const { container } = render(
    <DrainTypeInstruction type="x" instruction={{ steps, video: "/v.mp4" }} onNext={onNext} />,
  );
  const video = container.querySelector("video")!;
  expect(video).toHaveAttribute("preload", "none");
  expect(video).toHaveAttribute("controls");
  expect(screen.getAllByRole("listitem")).toHaveLength(3);
  expect(screen.getAllByRole("button")).toHaveLength(1);
  await userEvent.click(screen.getByRole("button", { name: "Verder" }));
  expect(onNext).toHaveBeenCalled();
});
