# Nova FX — Demo MVP

Nova FX is a demo-only trading and investor-readiness application. It is not a licensed brokerage platform.

## Included features
- Email/password registration and login
- Virtual demo balance (USD 10,000)
- Simulated quotes for EURUSD, GBPUSD, USDJPY, XAUUSD and USDKES
- Demo orders, positions and close-position workflow
- Investor/partner enquiry form
- Admin API for overview, enquiries and audit activity
- Installable progressive web app (PWA) shell and responsive frontend
- SQLite persistence when deployed with a mounted Render disk

## Important restrictions
Live trading, real-money deposits and withdrawals, payment processing, and MT5 execution are not implemented. Do not use this application to accept client funds or execute real trades. Enable those capabilities only after obtaining all required Kenyan regulatory approvals and completing legal, security, operational, and payment-provider reviews. All quotes and orders are simulated.

## Run locally
1. Install Node.js 20 or newer.
2. Run `npm install`.
3. Copy `.env.example` to `.env`.
4. Set `JWT_SECRET` to a random value of at least 32 characters.
5. Set `ADMIN_EMAIL` and a strong `ADMIN_PASSWORD` (at least 14 characters).
6. Run `npm start`.
7. Open `http://localhost:3000`.

The administrator account is created automatically on first startup if the configured email does not already exist. Sign in with those admin credentials. The admin overview endpoint is `GET /api/admin/overview`; lead status can be updated with `PATCH /api/admin/leads/:id`.

## Render deployment
The included `render.yaml` defines a Node web service with a persistent disk for SQLite. Render requires billing/payment details for the Starter service and persistent disk. Configure `ADMIN_EMAIL` and `ADMIN_PASSWORD` as secret environment variables in Render before the first successful startup. Render generates `JWT_SECRET` automatically. Never commit `.env` or database files.

## Production hardening
This is a demo MVP, not a production brokerage. Before public investor or customer use, conduct an independent security review, configure backups and monitoring, review privacy/data-retention requirements, strengthen admin controls, and verify applicable Kenyan legal and regulatory requirements. The SQLite disk is single-instance storage; plan a managed database migration before scaling horizontally.

## Payment sandbox (test requests only)

The payment-readiness API records deposit and withdrawal requests for workflow testing. It does **not** connect to Safaricom Daraja, a bank, a card processor, or any payout provider. It does not initiate STK Push, collect money, reserve funds, credit wallets, or send payouts. The payment mode endpoint always reports `SANDBOX_ONLY`.

Authenticated endpoints:
- `GET /api/payments/mode` — confirms sandbox-only status.
- `POST /api/payments/deposits` — JSON body: `{"amount":500,"method":"MPESA"}` or `{"amount":500,"method":"BANK"}`.
- `POST /api/payments/withdrawals` — same body shape; records a request only.
- `GET /api/payments` — lists the signed-in user's requests.
- Admin: `PATCH /api/admin/payments/:id` with `{"status":"APPROVED_FOR_SANDBOX"}` or `{"status":"REJECTED"}`. Approval is a workflow test status only and never moves funds.

Amounts are KES 100–1,000,000. Do not submit real customer payment details or send money based on these test requests. A production payment integration requires provider onboarding, verified callback signatures, idempotent reconciliation, secure secrets, independent security review, client-money controls, and all applicable regulatory approvals. Live money movement remains disabled.
