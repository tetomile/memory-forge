"use client";

import {
  clientProductEventRequestSchema,
  type ClientProductEventRequest,
} from "@/features/product-events/schema";

export async function trackClientProductEvent(input: ClientProductEventRequest): Promise<void> {
  const parsed = clientProductEventRequestSchema.safeParse(input);
  if (!parsed.success) return;
  const response = await fetch("/api/product-events", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(parsed.data),
  });
  if (!response.ok) throw new Error("イベントを保存できませんでした");
}

export function trackClientProductEventBestEffort(input: ClientProductEventRequest): void {
  void trackClientProductEvent(input).catch(() => {
    // Product analytics must never interrupt a learner's current action.
  });
}
