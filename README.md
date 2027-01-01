# TripVista

A starter travel booking platform: public trip catalogue, customer registration/login, bookings, UPI payment-reference submission, admin verification, ticket PDF upload, user management and contact messages.

## 1. Supabase setup
1. Create a Supabase project.
2. Open SQL Editor and run `schema.sql`.
3. In Storage, create a bucket named `tripvista-files`. For the current server implementation, set it to **Public** for trip cover images. Ticket files are served through short-lived signed URLs; for stronger isolation, use a private bucket and change trip images to signed URLs.
4. Copy Project URL and service-role key from Project Settings → API. Never put the service-role key in frontend code or GitHub.

## 2. Environment variables
Copy `.env.example` values into Render → Environment. Set a unique `APP_SECRET` of 32+ characters and a strong admin password. Never commit `.env`.

Optional `UPI_QR_URL` is the public URL of the payment QR image. Only use a payment account that is legally authorized and controlled by the responsible adult/business.

## 3. Run locally
```bash
npm install
cp .env.example .env
npm start
```
Open `http://localhost:10000`.

## 4. Deploy
Push this folder to GitHub. Create a Render Web Service connected to the repo. Build command: `npm install`. Start command: `npm start`. Add environment variables in Render.

## 5. Important payment note
UPI reference submission is a manual proof workflow; it does **not** independently verify a transfer. Admin must check the actual merchant/bank statement before marking it verified. The online gateway option is intentionally disabled until an authorized merchant account, server-side order creation, signature verification and webhook verification are implemented by the account owner/provider.

## 6. Current scope / next production tasks
- Add robust rate limiting, email verification, password reset and audit logs.
- Add atomic seat reservation to prevent concurrent overbooking.
- Configure private storage policies and admin-only upload controls.
- Implement a supported gateway integration with server-side signature and webhook validation.
- Add booking cancellation/refund policies and transactional email notifications.
- Review privacy policy, terms, tax and travel-operator obligations before public launch.
