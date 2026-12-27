# Hema Nexus

A mobile and desktop demonstration of QR-based check-in, simulated test panels and PDF reporting. Use fictional names and demo data only. The heart and ECG are decorative. The device is simulated. This build does not authenticate hospitals, verify patient identity or communicate with medical hardware.

## Deploy to Netlify

For automatic updates to this project, [import the existing GitHub repository](https://app.netlify.com/start) into a Free team. Choose **Adithya9853/hema_nexus**, branch **main**. Use an available project name and deploy. The build settings in `netlify.toml` select Node 24, `npm run build`, `dist` and `netlify/functions`. Netlify supplies its own Blobs credentials. Keep the team on Free with no paid add-ons.

Alternatively, [deploy a separate copy](https://app.netlify.com/start/deploy?repository=https://github.com/Adithya9853/hema_nexus). That flow may create another repository.

The API needs Netlify Functions and Netlify Blobs. Uploading just the static files to GitHub Pages will leave the backend unavailable. Check the resulting HTTPS address in a private window before sharing. Free-plan usage limits apply.

## Try a visit

1. On a phone, open **Show QR code**. The code is valid for 15 minutes. Generate a new code to replace it or revoke the current one.
2. On a second device, open the same site. Select the avatar, **Switch workspace**, then **Hospital** or **Diagnostic centre**. Use **Scan patient QR** and grant camera access, upload a QR image or paste the token. For a one-device walkthrough, select **Hospital** or **Centre** inside the QR window instead.
3. Check the fictional identity, confirm simulated consent and open the visit. Place an order, run the simulation, review and publish.
4. Open **Reports** on the patient device and refresh. Download or open the PDF. Collect the report within seven days, before ending either session. Registered walk-ins stay in the staff queue.
5. Try **My profile** to select a photo or use the camera. Photos stay in this browser. **End demo session** clears the active workspace and local photo. Another session may retain a report it already received.

## Local development

Use Node 24. Run `npm ci`, then `npm run dev` and open the displayed localhost URL. The development API uses a local Netlify Blobs emulator in `.local-data`. Run `npm test` for integration tests and `npm run build` to check types and compile the frontend.

## Data boundaries

An HttpOnly cookie identifies a guest session for 30 days after use. Clearing cookies loses access. Expiry does not automatically delete retained demo records. End the session to remove its active record. QR tokens contain random identifiers. A valid scan reveals the demo name and ID to the scanner, and a confirmed visit enables that visit’s report to reach the issuing browser. The workspace selector simulates staff roles. This public demo is unsuitable for real patient information or clinical decisions.
