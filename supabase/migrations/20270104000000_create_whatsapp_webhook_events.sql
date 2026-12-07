CREATE TABLE public.whatsapp_webhook_events (
  waba_id TEXT NOT NULL,
  phone_number_id TEXT NOT NULL,
  message_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('message', 'status')),
  event_type TEXT NOT NULL,
  event_timestamp BIGINT NOT NULL CHECK (event_timestamp >= 0),
  error_codes INTEGER[] NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (waba_id, phone_number_id, message_id, kind, event_type, event_timestamp)
);

ALTER TABLE public.whatsapp_webhook_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.whatsapp_webhook_events FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT ON public.whatsapp_webhook_events TO service_role;

COMMENT ON TABLE public.whatsapp_webhook_events IS
  'Minimal inbound and delivery receipts from Meta. event_timestamp is Unix seconds. No message bodies or contact fields.';
