import { describe, expect, it } from "vitest";

import { scrubForAtlas, subjectRef } from "@/lib/atlas/subject-ref.server";

const PROPERTY = "11111111-1111-1111-1111-111111111111";

describe("privacy-safe subject references", () => {
  it("is stable for the same subject and different across subjects", () => {
    expect(subjectRef("property", PROPERTY)).toBe(subjectRef("property", PROPERTY));
    expect(subjectRef("property", PROPERTY)).not.toBe(subjectRef("twin_element", PROPERTY));
  });

  it("never contains the local id", () => {
    const ref = subjectRef("property", PROPERTY);
    expect(ref).toMatch(/^hf_property_[0-9a-f]{32}$/);
    expect(ref).not.toContain(PROPERTY);
  });

  it("refuses to mint references without a secret", async () => {
    const previous = process.env["HOMEFLOW_SUBJECT_HMAC_SECRET"];
    delete process.env["HOMEFLOW_SUBJECT_HMAC_SECRET"];
    expect(() => subjectRef("property", PROPERTY)).toThrow(/HOMEFLOW_SUBJECT_HMAC_SECRET/);
    process.env["HOMEFLOW_SUBJECT_HMAC_SECRET"] = previous!;
  });

  it("drops identifying fields and masks ids, at any depth", () => {
    const scrubbed = scrubForAtlas({
      formatted_address: "12 Example Street, Suburb",
      latitude: -37.8,
      longitude: 144.9,
      owner_id: "user-1",
      guest_token: "secret",
      share_token: "secret",
      notes: "the owner's own words",
      url: "https://signed.test/photo",
      observation_kind: "light",
      source_evidence_id: PROPERTY,
      nested: { storage_path: "p/photo.jpg", pathway_id: PROPERTY, tier: "refresh" },
      list: [{ email: "a@b.c", statement: "Daylight from one side" }],
    }) as Record<string, any>;

    const serialised = JSON.stringify(scrubbed);
    for (const leak of ["Example Street", "user-1", "secret", "signed.test", "photo.jpg", "a@b.c", "-37.8", PROPERTY]) {
      expect(serialised).not.toContain(leak);
    }
    expect(scrubbed["observation_kind"]).toBe("light");
    expect(scrubbed["source_evidence_ref"]).toMatch(/^hf_property_evidence_/);
    expect(scrubbed["nested"]["pathway_ref"]).toMatch(/^hf_renovation_pathway_/);
    expect(scrubbed["nested"]["tier"]).toBe("refresh");
    expect(scrubbed["list"][0]["statement"]).toBe("Daylight from one side");
  });
});