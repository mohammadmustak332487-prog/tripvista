# TripVista v2

TripVista is a starter travel-booking application with separate visitor and admin dashboards.

## Included
- Visitor registration/login and separate Admin login.
- Public trip listing and trip detail view.
- Admin trip creation, publication and deletion (trips with bookings cannot be deleted).
- Visitor bookings with traveller name and age.
- UPI transaction-reference submission for manual review.
- Admin approval modes: **Approve With Payment** (requires a submitted reference) and **Approve Without Payment**.
- Admin ticket PDF/image upload, replacement and deletion.
- Customer can view/download only their own ticket using a short-lived signed URL.
- Admin user list, activate/suspend and booking detail views.

## Setup
1. Create a Supabase project.
2. Open SQL Editor and run `schema.sql`.
3. In Supabase Storage create:
   - `tripvista-private` — **PRIVATE** bucket for customer tickets.
   - `tripvista-public` — public bucket only if you want public trip image assets.
4. Put the variables from `.env.example` into Render Environment. Never expose `SUPABASE_SERVICE_ROLE_KEY` or `APP_SECRET` in frontend code or GitHub.
5. Push this folder to GitHub. On Render create a Web Service:
   - Build command: `npm install`
   - Start command: `npm start`
6. Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` in Render. On server startup the configured admin account is created/updated.
7. Open `/health`; expected response is `{ "ok": true, "app": "TripVista" }`.

## Important payment note
This starter implements **manual UPI reference submission and admin verification**. It does not include a live payment gateway. `PAYMENT_GATEWAY_ENABLED` is reserved and does not activate a gateway. For real online payments, integrate a supported provider using merchant credentials, server-side order creation, signature verification and webhooks. Do not mark payment verified based only on a visitor's claim or screenshot.

## Storage and ticket safety
Ticket files are stored in a private bucket and served through five-minute signed URLs. Admin-only API routes enforce authorization on the server. Deleting a ticket removes its Storage object and database record. Test deletion and access permissions before production use.

## Current limitations / production checklist
- Trip photo URLs are entered by Admin; an in-app photo upload UI is not included yet.
- Booking seat availability is checked when booking is created, but high-traffic production deployments should add an atomic database function/transaction to prevent simultaneous overbooking.
- Add email/SMS notifications, booking cancellation/refund workflow, audit logs and automated payment webhooks before public commercial launch.
- Review Supabase Storage policies, domain/CORS settings, privacy policy and applicable local requirements.


## Premium visual theme
The frontend uses a luxury black, gold and white palette with destination photography, editorial headings, refined trip cards and responsive dashboard panels. Replace sample/remote trip image URLs with photos you have rights to use.
