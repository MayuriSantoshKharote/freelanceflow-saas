# FreelanceFlow build guide
Scope every query by authenticated owner, then verify child project/task/time relation belongs to same owner. Free max2 clients enforced in transactional server logic; third client from another tenant must never be visible. Pro invoice generation must check server entitlement.

A running timer has server-stored startedAt and owner/project; localStorage is only UI recovery, not trusted elapsed billing source. Stop calculates duration from valid timestamps; one active timer/owner is proposed constraint. Validate overlaps/manual logs and billing eligibility. Rate/currency snapshot per approved log/invoice; changing client rate must not alter issued invoice history.

Starter computes billable seconds*rateMinor/3600 rounded half-up once per line (USD cents here). Server chooses line set and locks/marks unbilled logs atomically when issuing invoice; duplicate request IDs cannot bill twice. Invoice lines immutable after issuance; void/credit changes require explicit audit. No tax policy supplied: tax0 for demo only, no statutory invoice compliance claims.

Use printable HTML as design starting point with escaped fields and server-selected values; export PDF with your chosen library (not bundled). Paid receipts and invoiced totals are different metrics. Payment status cannot be marked paid solely by browser input. Implement sample-data importer scoped to demo tenant without resetting other users.
