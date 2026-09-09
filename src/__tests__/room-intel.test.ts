import { describe, expect, it } from "vitest";

import {
  OBSERVATION_KINDS,
  PATHWAY_TIERS,
  ROOM_ROLES,
  observationKindOf,
  observationTrust,
  pathwayTierOf,
} from "@/lib/room-intel";

describe("room intelligence vocabulary (characterization)", () => {
  it("offers exactly three pathway tiers in order", () => {
    expect(PATHWAY_TIERS.map((t) => t.id)).toEqual(["refresh", "reconfigure", "rebuild"]);
  });

  it("falls back to the first tier and kind for unknown ids", () => {
    expect(pathwayTierOf("nonsense").id).toBe("refresh");
    expect(observationKindOf(null).id).toBe(OBSERVATION_KINDS[0].id);
  });

  it("labels observation trust from the heartbeat scale", () => {
    expect(observationTrust({ confidence: 0.35 })).toBe("Inferred");
    expect(observationTrust({ confidence: 0.85 })).toBe("Confirmed by you");
  });

  it("keeps the room roles the walk offers", () => {
    expect(ROOM_ROLES).toContain("Kitchen");
    expect(ROOM_ROLES).toContain("Whole home");
  });
});