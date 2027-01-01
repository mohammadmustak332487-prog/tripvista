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
3. Run `migration_fix_request_failed.sql` in Supabase SQL Editor. It creates the required `tripvista-private` **PRIVATE** bucket for customer tickets. The optional `tripvista-public` bucket is only needed if you later add public trip image uploads.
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

## New visitor and admin dashboards

This update keeps the public Home Page visible before and after login. The top navigation shows Home and the role-specific Dashboard after login. Visitor Dashboard sections include View Other Trips, My Booking, Admin Message, Send Location and Contact Us. Admin Dashboard sections include Create Trips, View Trips, Register User, Booking Approval, Location and Visitor List. Admin can open a visitor profile, review bookings, activate/suspend the account and send messages.

### Required Supabase migration for dashboard messaging and locations

Run `migration_dashboard_features.sql` once in Supabase SQL Editor. It creates `tv_chat_messages` and `tv_visitor_locations`. The server uses the Supabase service-role key; keep `SUPABASE_SERVICE_ROLE_KEY` only in Render environment variables, never in frontend files.

Visitor location is only shared after the visitor chooses “Allow and Send My Location” and grants the browser permission. Admin can view the submitted coordinates and open them in Google Maps.

### Deploy

Upload this project to the existing GitHub repository and let Render redeploy. Keep the existing Render environment variables unchanged. After deployment, run `migration_dashboard_features.sql` before testing chat and location sections.


## Booking cancellation update

Run `migration_cancellation_features.sql` once in Supabase SQL Editor before deploying this version.

- Visitors can immediately cancel their own bookings from My Bookings.
- Admins can cancel any open booking from Booking Approval and must enter a reason.
- Booking statuses become `cancelled_by_visitor` or `cancelled_by_admin`.
- Cancelled bookings cannot be approved again, and ticket download is blocked.
- Payment refunds are not automatic; an administrator must handle any refund separately.
