# Live Design Lab

Routes: /prototype, /prototype/a, /prototype/b, /prototype/c. Each concept contains an alternate landing, IPL, Kas RT and recent marketplace view; the main application is unchanged. Switch design in the header without leaving the current screen (Kas filters are preserved).

All reads are dynamic server-rendered and use existing session validation and existing landing, Kas RT and IPL data functions. No new API, data tables, migration or service credentials. The preview shows the signed-in resident's house only, real receipt totals distinct from adjustments, current Jakarta business year, explicit missing-house and failed lookup messages, and existing Kas RT permissions. It makes no new transaction mutation; existing production forms, full marketplace, reporting, contacts and other modules are linked rather than duplicated. Standard session refresh behavior is unchanged. Approved users can access the preview by direct link; it is unlisted and noindex. The login destination allowlist recognizes only those prototype routes.

Verification: npm run build with synthetic environment; node --test tests/*.test.mjs (43 tests). Browser snapshots of actual view components used only synthetic records; responsive checks at nominal 360/390/430 widths and desktop. Local production build tested with synthetic PostgREST and auth fixture (13 unauthenticated redirects, revoked/pending denial, 13 authenticated route responses, filters, invalid variant). Production authenticated data depends on the existing Vercel configuration and account; no real writes or private records used during testing.

Rollback: revert the additive route, CSS, public illustration, login allowlist, tests and this note; no database rollback needed.
