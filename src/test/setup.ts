import "@testing-library/jest-dom/vitest";

// Server modules read process.env at call time; give the harness a stable base.
process.env["ATLAS_BASE_URL"] = process.env["ATLAS_BASE_URL"] ?? "https://atlas.test";
process.env["ATLAS_HOMEFLOW_TOKEN"] = process.env["ATLAS_HOMEFLOW_TOKEN"] ?? "test-token";
process.env["ATLAS_CLIENT_ID"] = process.env["ATLAS_CLIENT_ID"] ?? "homeflow";
process.env["HOMEFLOW_SUBJECT_HMAC_SECRET"] =
  process.env["HOMEFLOW_SUBJECT_HMAC_SECRET"] ?? "characterization-secret";