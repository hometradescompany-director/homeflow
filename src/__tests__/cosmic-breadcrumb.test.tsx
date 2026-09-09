import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to }: { children: React.ReactNode; to: string }) => <a href={to}>{children}</a>,
}));

import { CosmicBreadcrumb } from "@/components/cosmic-breadcrumb";

describe("cosmic breadcrumb (characterization)", () => {
  it("always states the place, and only shows levels that exist", () => {
    render(<CosmicBreadcrumb trail={{ property: "12 Example Street" }} />);
    expect(screen.getByText("Atlas Horizon")).toBeInTheDocument();
    expect(screen.getByText("Home Flow World")).toBeInTheDocument();
    expect(screen.getByText("12 Example Street")).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
  });

  it("adds room, observation and recommendation levels in order", () => {
    render(
      <CosmicBreadcrumb
        trail={{
          property: "12 Example Street",
          room: "Room — Kitchen",
          observation: "Observation — one-sided daylight",
          recommendation: "Recommendation — Refresh",
        }}
      />,
    );
    const items = screen.getAllByRole("listitem").map((node) => node.textContent);
    expect(items).toHaveLength(5);
    expect(items[4]).toContain("Recommendation — Refresh");
  });
});