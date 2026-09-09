/**
 * One gateway for every model call Home Flow makes.
 *
 * There used to be two image pipelines with two prompt builders and two SSE
 * readers. This module is the single place that talks to the Lovable AI
 * gateway: images in, structured JSON out. Callers own the prompt and what
 * they do with the result; nothing here touches storage or the database.
 */

const GATEWAY = "https://ai.gateway.lovable.dev/v1";

export const IMAGE_MODEL = "google/gemini-3-pro-image";
export const TEXT_MODEL = "google/gemini-2.5-flash";

function apiKey() {
  const key = process.env["LOVABLE_API_KEY"];
  if (!key) throw new Error("Missing LOVABLE_API_KEY");
  return key;
}

function gatewayError(status: number, body: string): Error {
  if (status === 429) return new Error("The AI queue is busy right now. Try again in a moment.");
  if (status === 402) return new Error("AI credits are exhausted. Top up credits to keep going.");
  return new Error(`AI gateway failed [${status}]: ${body.slice(0, 300)}`);
}

/** The gateway may stream SSE lines or answer in one JSON body. Handle both. */
function jsonCandidates(raw: string): string[] {
  const trimmed = raw.trim();
  if (trimmed.startsWith("{")) return [trimmed];
  const out: string[] = [];
  for (const line of raw.split("\n")) {
    const value = line.trim();
    if (!value.startsWith("data:")) continue;
    const payload = value.slice(5).trim();
    if (payload && payload !== "[DONE]") out.push(payload);
  }
  return out;
}

export function extractImageUrl(raw: string): string | null {
  for (const candidate of jsonCandidates(raw)) {
    try {
      const parsed = JSON.parse(candidate) as {
        data?: Array<{ b64_json?: string; url?: string }>;
        choices?: Array<{
          message?: { images?: Array<{ image_url?: { url?: string } }> };
          delta?: { images?: Array<{ image_url?: { url?: string } }> };
        }>;
      };
      const b64 = parsed.data?.[0]?.b64_json;
      if (b64) return `data:image/png;base64,${b64}`;
      const fromData = parsed.data?.[0]?.url;
      if (fromData?.startsWith("data:image")) return fromData;
      const fromMessage =
        parsed.choices?.[0]?.message?.images?.[0]?.image_url?.url ??
        parsed.choices?.[0]?.delta?.images?.[0]?.image_url?.url;
      if (fromMessage) return fromMessage;
    } catch {
      /* keep scanning */
    }
  }
  return null;
}

export type GeneratedImage = { bytes: Uint8Array; contentType: string };

/** One image, optionally anchored to a reference frame supplied as a data URL. */
export async function generateImage(prompt: string, referenceDataUrl?: string | null): Promise<GeneratedImage> {
  const content: Array<{ type: string; text?: string; image_url?: { url: string } }> = [
    { type: "text", text: prompt },
  ];
  if (referenceDataUrl) content.push({ type: "image_url", image_url: { url: referenceDataUrl } });

  const res = await fetch(`${GATEWAY}/images/generations`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey()}` },
    body: JSON.stringify({
      model: IMAGE_MODEL,
      stream: true,
      messages: [{ role: "user", content }],
      modalities: ["image", "text"],
    }),
  });
  if (!res.ok) throw gatewayError(res.status, await res.text());

  const url = extractImageUrl(await res.text());
  if (!url) throw new Error("The render came back empty. Try again.");
  const match = url.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) throw new Error("The render came back in an unexpected format.");
  return {
    bytes: Uint8Array.from(atob(match[2]!), (c) => c.charCodeAt(0)),
    contentType: match[1]!,
  };
}

/**
 * One structured text pass. The caller supplies the schema shape in the
 * prompt and validates the parsed value itself — this only guarantees valid
 * JSON came back.
 */
export async function generateJson(args: {
  system: string;
  prompt: string;
  referenceDataUrl?: string | null;
}): Promise<unknown> {
  const content: Array<{ type: string; text?: string; image_url?: { url: string } }> = [
    { type: "text", text: args.prompt },
  ];
  if (args.referenceDataUrl) content.push({ type: "image_url", image_url: { url: args.referenceDataUrl } });

  const res = await fetch(`${GATEWAY}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey()}` },
    body: JSON.stringify({
      model: TEXT_MODEL,
      messages: [
        { role: "system", content: args.system },
        { role: "user", content },
      ],
      response_format: { type: "json_object" },
    }),
  });
  if (!res.ok) throw gatewayError(res.status, await res.text());

  const body = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
  const text = body.choices?.[0]?.message?.content;
  if (!text) throw new Error("The reading came back empty. Try again.");
  const cleaned = text.trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(cleaned.slice(start, end + 1));
    throw new Error("The reading came back in an unexpected format.");
  }
}

/** Download a stored frame and hand it back as a data URL the models accept. */
export function toDataUrl(bytes: Uint8Array, contentType: string) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return `data:${contentType};base64,${btoa(binary)}`;
}
