# Hema Nexus

A mobile and desktop demonstration of QR-based check-in, simulated test panels and PDF reporting. Use fictional names and demo data only. The heart and ECG are decorative. The device is simulated. This build does not authenticate hospitals, verify patient identity or communicate with medical hardware.

## Deploy to Netlify

For automatic updates to this project, [import the existing GitHub repository](https://app.netlify.com/start) into a Free team. Choose **Adithya9853/hema_nexus**, branch **main**. Use an available project name and deploy. The build settings in `netlify.toml` select Node 24, `npm run build`, `dist` and `netlify/functions`. Netlify provisions PostgreSQL through the @netlify/database dependency and applies SQL from `netlify/database/migrations/`. The runtime supplies NETLIFY_DB_URL and Blobs access. Keep these server-side. Keep the team on Free with no paid add-ons.

Alternatively, [deploy a separate copy](https://app.netlify.com/start/deploy?repository=https://github.com/Adithya9853/hema_nexus). That flow may create another repository.

The API needs Netlify Functions, Netlify Database and legacy Blobs access. Uploading just the static files to GitHub Pages will leave the backend unavailable. Check the resulting HTTPS address in a private window before sharing. Free-plan usage limits apply.

## Try a visit

1. On a phone, open **Show QR code**. The code is valid for 15 minutes. Generate a new code to replace it or revoke the current one.
2. On a second device, open the same site. Select the avatar, **Switch workspace**, then **Hospital** or **Diagnostic centre**. Use **Scan patient QR** and grant camera access, upload a QR image or paste the token. For a one-device walkthrough, select **Hospital** or **Centre** inside the QR window instead.
3. Check the fictional identity, confirm simulated consent and open the visit. Place an order, run the simulation, review and publish.
4. Open **Reports** on the patient device and refresh. Download or open the PDF. Collect the report within seven days, before ending either session. Registered walk-ins stay in the staff queue.
5. Try **My profile** to select a photo or use the camera. Photos stay in this browser. **End demo session** clears the active workspace and local photo. Another session may retain a report it already received.

## Database and exports

In Netlify open **hema-nexus → Data & storage → Database** and use the production branch's data editor. Keep dashboard access private. Do not share a connection string or the internal `hn_workspaces` table. It contains guest state and active QR tokens. No SQL credentials are needed in the web app.

- `hn_profiles` lists one demo identity per workspace. `hn_activity` exposes up to 200 recent events per workspace.
- `hn_visits` stores the queue, selected tests, review status and draft readings. Facility codes are 0 for self tests, 1 for hospitals and 2 for centres.
- `hn_reports` stores published panels. The source field distinguishes fixtures, self-tests, facility originals and patient copies. `hn_measurements` expands them into individual readings with units.
- `hn_collected_results` excludes samples and received copies. A report removed by the original workspace is omitted even if a patient kept their copy.
- To check stored results with a trusted PostgreSQL client, run the following read-only query.

```sql
SELECT recorded_at, report_id, facility, measurement, result, unit
FROM hn_collected_results ORDER BY recorded_at DESC LIMIT 50;
```

**Reports → Export all results (CSV)** downloads every result visible in the selected workspace for the current browser, including labelled sample rows. Search and date filters do not limit the export. Each PDF still covers one report.

Returning sessions import their existing Blobs record on first successful access. There is no bulk copy. All new writes use PostgreSQL. Old blobs remain as a read-only source. Ending a session cascades to its active SQL reports and visits and keeps a hashed marker to prevent reimport. No automatic purge is configured for expired sessions. Rollbacks to pre-Postgres code would read stale records. Fix forward with compatible migrations.

## Local development

Use Node 24. Run `npm ci`, then `npm run dev` and open the displayed localhost URL. The development API runs the same SQL migrations in PGlite under `.local-data/postgres`. An isolated local Blobs emulator supports legacy import tests. Run `npm test` for integration tests and `npm run build` to check types and compile the frontend.

## Data boundaries

An HttpOnly cookie identifies a guest session for 30 days after use. Clearing cookies loses access. Expiry does not automatically delete retained demo records. End the session to remove its active record. QR tokens contain random identifiers. A valid scan reveals the demo name and ID to the scanner, and a confirmed visit enables that visit’s report to reach the issuing browser. The workspace selector simulates staff roles. This public demo is unsuitable for real patient information or clinical decisions.

## Private Supabase lists

Netlify PostgreSQL remains the live workspace database. The optional Supabase mirror lists demo records across workspaces for the project owner. It does not enable public lookup, create patient accounts or authenticate staff. One browser session can represent multiple roles and one person can create multiple sessions. Use fictional data only.

1. Use a dedicated Supabase project with trusted administrators only. Apply `supabase/migrations/20261229000200_hema_directory.sql` once, as a single transaction. Keep `hema_nexus` outside exposed API schemas. Leave the public schema enabled for the server-only write function. Never grant the private schema to anonymous or authenticated users.
2. In Netlify, set `HN_DIRECTORY_PROJECT` to the selected project's 20-character reference. Set `SUPABASE_SECRET_KEY` to a server-side secret in the production function environment. The official Netlify Supabase integration's server-only `SUPABASE_SERVICE_ROLE_KEY` is supported as an alternative. Keep both keys out of source control, browser code and logs. Never prefix either key with VITE_. Redeploy. Without configuration no data leaves Netlify.
3. Each successful production workspace POST requests background delivery of up to 20 pending workspaces. Existing PostgreSQL workspaces are queued at migration. Old Blobs sessions join only when imported by the app. Uploads include the display name, patient ID, visits, selected tests, published results and recent activity. Session keys, QR tokens, photos, pending links and built-in samples are excluded.
4. In the Supabase SQL Editor, run the queries in `supabase/owner-lists.sql`. In Table Editor choose the private `hema_nexus` schema. View the lists with your trusted database admin account. Project administrators who can access the database can see these records.
5. Verify the latest simulated report ID under results. A failed write stays queued for the next successful workspace request. Check the Netlify queue with `SELECT count(*) FROM hn_directory_queue;`. Sign-out sends a removal with only a numeric ID and version retained. Ending a session does not erase an independent copy already received in another session. If switching projects, disable delivery, review the old project's retained records and explicitly requeue current workspaces. Never reuse a destination for multiple sites.

The lists reflect saved workspaces. A walk-in has a visit ID and no QR patient ID. A historical missing ID stays blank unless the existing records provide a link. Never match by name alone.
