import { beforeEach, describe, expect, it } from "vitest";

import { clearPendingWalk, readPendingWalk, rememberPendingWalk } from "@/lib/pending-walk";

describe("guest-to-owner handover (characterization)", () => {
  beforeEach(() => window.sessionStorage.clear());

  it("round-trips the guest token in session storage", () => {
    rememberPendingWalk({ guestToken: "token", propertyId: "property" });
    expect(readPendingWalk()).toEqual({ guestToken: "token", propertyId: "property" });
  });

  it("returns null for missing or malformed state", () => {
    expect(readPendingWalk()).toBeNull();
    window.sessionStorage.setItem("homeflow.pending_walk", "{oops");
    expect(readPendingWalk()).toBeNull();
    window.sessionStorage.setItem("homeflow.pending_walk", JSON.stringify({ guestToken: 1 }));
    expect(readPendingWalk()).toBeNull();
  });

  it("clears after the claim", () => {
    rememberPendingWalk({ guestToken: "token", propertyId: "property" });
    clearPendingWalk();
    expect(readPendingWalk()).toBeNull();
  });
});