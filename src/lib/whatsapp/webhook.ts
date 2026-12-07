const EVENT_SOURCES = [
  { field: "messages", kind: "message", typeField: "type" },
  { field: "statuses", kind: "status", typeField: "status" },
] as const;

type WhatsAppEvent = {
  waba_id: string;
  phone_number_id: string;
  message_id: string;
  kind: (typeof EVENT_SOURCES)[number]["kind"];
  event_type: string;
  event_timestamp: number;
  error_codes: number[];
};

function record(value: unknown): Record<string, unknown> | undefined {
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
}

export function parseWhatsAppEvents(payload: unknown, wabaId: string): WhatsAppEvent[] | null {
  const envelope = record(payload);
  if (envelope?.object !== "whatsapp_business_account" || !Array.isArray(envelope.entry)) {
    return null;
  }

  const events: WhatsAppEvent[] = [];
  for (const rawEntry of envelope.entry) {
    const entry = record(rawEntry);
    if (entry?.id !== wabaId) continue;
    if (!Array.isArray(entry.changes)) return null;

    for (const rawChange of entry.changes) {
      const change = record(rawChange);
      if (change?.field !== "messages") continue;
      const value = record(change.value);
      if (!value) return null;
      const phoneNumberId = record(value.metadata)?.phone_number_id;

      for (const { field, kind, typeField } of EVENT_SOURCES) {
        const items = value[field];
        if (items === undefined) continue;
        if (!Array.isArray(items)) return null;

        for (const rawItem of items) {
          const item = record(rawItem);
          const eventType = item?.[typeField];
          if (typeof phoneNumberId !== "string" || !phoneNumberId ||
              typeof item?.id !== "string" || !item.id ||
              typeof eventType !== "string" || !eventType ||
              typeof item.timestamp !== "string" || !/^\d+$/.test(item.timestamp)) {
            return null;
          }
          const timestamp = Number(item.timestamp);
          if (!Number.isSafeInteger(timestamp)) return null;

          const errorCodes: number[] = [];
          if (Array.isArray(item.errors)) {
            for (const error of item.errors) {
              const code = record(error)?.code;
              if (typeof code === "number" && Number.isInteger(code) && code > 0 && code <= 2_147_483_647) {
                errorCodes.push(code);
              }
            }
          }
          events.push({
            waba_id: wabaId,
            phone_number_id: phoneNumberId,
            message_id: item.id,
            kind,
            event_type: eventType,
            event_timestamp: timestamp,
            error_codes: errorCodes,
          });
        }
      }
    }
  }
  return events;
}
