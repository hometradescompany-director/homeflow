import { describe, expect, it } from "vitest";

import {
  CONFIDENCE,
  ENTITY_TYPES,
  HEARTBEAT4_VERSION,
  confidenceLabel,
  envelope,
  provenance,
} from "@/lib/heartbeat4";

describe("heartbeat4 conventions (characterization)", () => {
  it("stamps every new entity as local with heartbeat provenance", () => {
    const shape = envelope({ entityType: ENTITY_TYPES.property, capturedBy: "test", reference: "ref" });
    expect(shape.entity_type).toBe("property");
    expect(shape.atlas_sync_status).toBe("local");
    expect(shape.stewardship_boundary).toBe("home_flow");
    expect(shape.confidence).toBe(CONFIDENCE.inferred);
    expect((shape.provenance as { heartbeat: string }).heartbeat).toBe(HEARTBEAT4_VERSION);
    expect((shape.provenance as { reference?: string }).reference).toBe("ref");
  });

  it("keeps the confidence vocabulary stable", () => {
    expect(confidenceLabel(0.2)).toBe("Inferred");
    expect(confidenceLabel(CONFIDENCE.observed)).toBe("Observed");
    expect(confidenceLabel(CONFIDENCE.corrected)).toBe("Confirmed by you");
    expect(confidenceLabel(CONFIDENCE.verified)).toBe("Verified");
  });

  it("timestamps provenance in ISO form", () => {
    expect(provenance("test").capturedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });
});