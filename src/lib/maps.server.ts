/**
 * Property imagery capture — Google Maps Platform via the Lovable connector
 * gateway. Server-only: never import from browser code.
 *
 * Everything captured here becomes *evidence* with a source and a capture
 * date, not a loose file.
 */
const GATEWAY = "https://connector-gateway.lovable.dev/google_maps";

function keys() {
  const lovable = process.env["LOVABLE_API_KEY"];
  const maps = process.env["GOOGLE_MAPS_API_KEY"];
  if (!lovable || !maps) throw new Error("Missing Google Maps connector credentials");
  return { lovable, maps };
}

function headers() {
  const { lovable, maps } = keys();
  return {
    Authorization: `Bearer ${lovable}`,
    "X-Connection-Api-Key": maps,
  };
}

async function guard(res: Response, what: string) {
  if (res.ok) return;
  const body = await res.text();
  if (res.status === 403) {
    let reason: string | undefined;
    try {
      const parsed = JSON.parse(body) as { error?: { details?: Array<{ reason?: string }> } };
      reason = parsed.error?.details?.find((d) => d.reason)?.reason;
    } catch {
      /* body was not JSON */
    }
    if (reason === "API_KEY_HTTP_REFERRER_BLOCKED") {
      throw new Error(
        'Maps server key is referrer-restricted. Set the server key\'s application restrictions to "None" or "IP addresses".',
      );
    }
    if (reason === "API_KEY_SERVICE_BLOCKED") {
      throw new Error("Maps server key does not allow this API. Add it to the key's allowed-APIs list.");
    }
  }
  throw new Error(`${what} failed [${res.status}]: ${body.slice(0, 300)}`);
}

export type GeocodeResult = {
  formattedAddress: string;
  placeId: string | null;
  lat: number;
  lng: number;
};

export async function geocodeAddress(address: string): Promise<GeocodeResult> {
  const res = await fetch(`${GATEWAY}/maps/api/geocode/json?address=${encodeURIComponent(address)}`, {
    headers: headers(),
  });
  await guard(res, "Geocoding");
  const data = (await res.json()) as {
    status: string;
    results?: Array<{
      formatted_address: string;
      place_id?: string;
      geometry: { location: { lat: number; lng: number } };
    }>;
  };
  const first = data.results?.[0];
  if (!first) throw new Error(`We couldn't find that address (${data.status}). Try including the suburb and state.`);
  return {
    formattedAddress: first.formatted_address,
    placeId: first.place_id ?? null,
    lat: first.geometry.location.lat,
    lng: first.geometry.location.lng,
  };
}

export type CapturedImage = {
  bytes: Uint8Array;
  contentType: string;
  heading?: number;
  capturedAt: string | null;
};

/** Most recent available Street View frame for the facade. */
export async function captureStreetView(lat: number, lng: number): Promise<CapturedImage | null> {
  const meta = await fetch(
    `${GATEWAY}/maps/api/streetview/metadata?location=${lat},${lng}&source=outdoor&radius=60`,
    { headers: headers() },
  );
  await guard(meta, "Street View metadata");
  const info = (await meta.json()) as { status: string; date?: string; location?: { lat: number; lng: number } };
  if (info.status !== "OK") return null;

  const img = await fetch(
    `${GATEWAY}/maps/api/streetview?size=640x400&location=${lat},${lng}&fov=80&pitch=6&source=outdoor&radius=60`,
    { headers: headers() },
  );
  await guard(img, "Street View image");
  return {
    bytes: new Uint8Array(await img.arrayBuffer()),
    contentType: img.headers.get("content-type") ?? "image/jpeg",
    capturedAt: info.date ? `${info.date}-01T00:00:00.000Z` : null,
  };
}

/** Satellite/aerial context: roof form, footprint, site boundaries. */
export async function captureAerial(lat: number, lng: number): Promise<CapturedImage> {
  const res = await fetch(
    `${GATEWAY}/maps/api/staticmap?center=${lat},${lng}&zoom=20&size=640x640&maptype=satellite&scale=2`,
    { headers: headers() },
  );
  await guard(res, "Aerial imagery");
  return {
    bytes: new Uint8Array(await res.arrayBuffer()),
    contentType: res.headers.get("content-type") ?? "image/png",
    capturedAt: null,
  };
}