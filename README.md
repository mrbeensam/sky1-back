# Backend: bookings and shipment tracking

Customers book and track on the website. Staff confirm bookings and add tracking updates at `/admin/login`.
No packages to install; needs Node 22 or newer.

## Run on your computer

1. `npm run dev` here (http://localhost:8787). Settings are in `.env`, including `STAFF_PASSWORD`.
2. In `frontend/`, the file `.env.development.local` holds `VITE_API_URL=http://localhost:8787`. Run `npm run dev` there.
3. Staff dashboard: http://localhost:8787/admin/login
4. Create staff accounts: `node create-admin.js <username> <email> admin` (or `staff`; only admins can edit booking details).
   Until the first account exists, sign in as `admin` with `STAFF_PASSWORD`.

Online, set `ADMIN_URL` to the backend address (used in password reset links) and run the `staff_users` part of `schema.sql`.

Bookings are saved in `data/bookings.json`. Emails are only printed in the terminal until Resend is set up.
`npm test` runs the checks.

## Put it online

Not yet tried against real Supabase, Resend or Vercel accounts: test a booking end to end after each step.

1. Supabase: create a project and run `schema.sql` in its SQL editor.
2. Resend: create an API key and verify your sending domain.
3. Vercel: create a second project from this repository and add the variables in `.env.example`.
   `ALLOWED_ORIGINS` is the website's address, without a trailing slash. Never put the Supabase service key in the frontend.
4. In the website's Vercel project set `VITE_API_URL` to the backend's address, then redeploy.

## Limits

- Only booking detail edits record which staff member made them.
- The attempt limit is counted per running copy, so it is weaker on hosts that run several.
- The staff list shows the newest 1000 bookings.
- The website's contact form does not use this backend; it still works as before.
