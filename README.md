# Backend: bookings and shipment tracking

Customers book and track on the website. New bookings are emailed to `STAFF_EMAIL`.
There is no admin login. Shipment updates will come from external software: see `INTEGRATION.md`.
No packages to install; needs Node 22 or newer.

## Run on your computer

1. `npm run dev` here (http://localhost:8787). Settings are in `.env`.
2. In `frontend/`, the file `.env.development.local` holds `VITE_API_URL=http://localhost:8787`. Run `npm run dev` there.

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

- Until the external software is connected, bookings stay `Pending`.
- The attempt limit is counted per running copy, so it is weaker on hosts that run several.
