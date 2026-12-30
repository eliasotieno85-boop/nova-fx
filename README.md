# Nova FX — Demo MVP

Nova FX is a demo-only trading and investor-readiness application. It is not a licensed brokerage platform.

## Current scope
- User registration and login
- Demo account with virtual funds
- Simulated quotes and demo orders
- Demo positions and close-position workflow
- Investor/partner enquiry form
- Admin overview and lead status management
- Audit log and installable PWA frontend

## Important restrictions
Live trading, real-money deposits and withdrawals, payment processing, and MT5 execution are disabled. Do not use this application to accept client funds or execute real trades. Enable those capabilities only after obtaining all required Kenyan regulatory approvals and completing the necessary security, operational, and payment-provider reviews.

## Run locally
1. Install Node.js 20 or newer.
2. Run `npm install`.
3. Copy `.env.example` to `.env`.
4. Set a strong `JWT_SECRET` and admin credentials in `.env`.
5. Run `npm start`.
6. Open `http://localhost:3000`.

## Render
The included `render.yaml` defines a Node web service with a persistent disk for SQLite. Configure the required admin environment variables in Render before approving a deployment. Never commit `.env` or database files.

## Production hardening
Before public production use, conduct a security review, configure backups and monitoring, enforce HTTPS, review authentication and admin access, and verify applicable legal and regulatory requirements.
