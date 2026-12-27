# Backend

Empty for now. The site is frontend only.

When a backend is added, the contact and tracking forms can send to it without code changes: set `VITE_ENQUIRY_ENDPOINT` in the frontend's `.env` to its URL and rebuild. The endpoint must accept a JSON POST and return a 2xx status. If it runs on a different domain from the site, it must also allow cross-origin (CORS) requests from the site.
