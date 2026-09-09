/**
 * The last gate before the network. Server-only.
 *
 * The rules themselves live in `guard.ts`, which is pure and runs *before* any
 * network or database call as well as here. This module keeps the sender-side
 * name the outbox has always used, and records the request in the local
 * recorder so a walkthrough can be replayed and diffed later.
 */
import type { EventIngestRequest } from "@/contracts/atlas-event/v1";

import { guardEntityRequest, guardEventRequest, type GuardResult } from "./guard";
import { captureEventRequest } from "./recorder.server";

export type OutboundEvent = EventIngestRequest;
export type ValidationResult = GuardResult;

export function validateOutboundEvent(event: OutboundEvent): ValidationResult {
  captureEventRequest(event);
  return guardEventRequest(event);
}

export { guardEntityRequest, guardEventRequest };
