# Restoration Radio on GoHighLevel: setup guide (free edition)

Goal: Restoration Radio live at https://radio.restorationrecords.net, hosted on GoHighLevel, at no cost beyond
what Restoration already pays for (GoHighLevel, Google Workspace). Restoration Radio is a DBA of Restoration Media Group.

## How the pieces fit

| Piece | What it does | Cost |
|---|---|---|
| GoHighLevel (Restoration Records sub-account) | The website page and domain, **Media Storage for songs and artwork**, the CRM (contacts, tags, notes) | Already paid |
| Firebase, **free Spark plan** (owned by admin@restorationrecords.net) | Google sign-in, anonymous listeners, the Firestore database: the 24/7 program clock, schedule, chat, reactions, the Booth | Free, no card |
| GitHub + jsDelivr | Hosts the app code (rr.js, rr.css) that the GHL page loads | Free |

No Firebase Cloud Storage (it needs the paid Blaze plan) and no GHL Inbound Webhook (a premium action):
- **Songs and art** go to GHL Media Storage. Booth uploads go straight there through the GHL API. Artist
  uploads wait in Firestore (`media_pending`, 1 MB chunks, 25 MB max) and the first Booth browser that is open
  moves them into GHL automatically and points everything at the new URL.
- **CRM**: sign-ups, artist profiles, submissions, licenses, take-downs and Booth decisions are queued in Firestore
  (`outbox`). A Booth browser upserts the contact in GHL, fills the `radio_*` custom fields, adds tags through the
  add-tags endpoint (so other tags are never replaced) and writes a note. Event tags (`radio-submitted`,
  `radio-license-signed`, `radio-guardian-copy`, `radio-approved`, `radio-changes-requested`, `radio-not-selected`,
  `radio-license-revoked`) are removed and re-added each time so workflows fire for every song.
- **Free quotas**: listeners read one bundled catalog (`pub/meta` + `pub/c0…`) that Booth browsers rebuild a few
  seconds after any change, so a visit costs about 6 reads. Tuned-in listeners write a heartbeat every 4 minutes
  and the listener count is one count query every 3 minutes. Firebase's free daily quota is 50,000 reads and
  20,000 writes.

The GoHighLevel sync and media moves run in the browser of any Booth member who has the site open. Keep a Booth
tab open on the studio computer during the day and everything stays current.

## Part 1: Firebase (free, one time)

Sign in to https://console.firebase.google.com as **admin@restorationrecords.net**. The account has to accept the
Google Cloud terms once (console.cloud.google.com) before it can create projects. Do **not** start the paid trial.

1. **Create the project** `restoration-radio` (Google Analytics off, Google Developer Program off). It stays on the
   free Spark plan. Never upgrade it.
2. **Sign-in**: Build → Authentication → Get started → Sign-in method. Enable **Google** (support email
   admin@restorationrecords.net) and **Anonymous**. Settings → Authorized domains: add
   `radio.restorationrecords.net` and `sites.leadconnectorhq.com` (the GHL preview).
3. **Database**: Build → Firestore Database → Create database, Standard edition, location `nam5 (United States)`,
   production mode. Rules tab: paste `standalone/firebase/firestore.rules` and Publish. Indexes tab → Composite →
   collection `chat`, fields `room` Ascending, `ts` Descending.
4. **Booth team**: Firestore → Start collection `admins`; one document per Booth member, Document ID = their Google
   sign-in email in lowercase (start with `admin@restorationrecords.net`), field `role` = `booth`.
5. **Web app**: Project settings → General → Your apps → Web, name `Radio site`. Copy apiKey, authDomain,
   projectId and appId (public by design; the rules protect the data).

## Part 2: GoHighLevel page and domain (done)

- Website **Restoration Radio** in the Restoration Records sub-account, page **Home**, one Custom Code element
  holding the snippet from `standalone/dist/ghl-snippet.html` with the Firebase values from step 5. SEO title
  "Restoration Radio", description "24/7 Kingdom radio from Atlanta. For the people, by the people."
- DNS at DreamHost: `radio CNAME sites.ludicrous.cloud`. Domain connected in GHL (Settings → Domains) to the
  Restoration Radio website, Home page.
- After pasting the real Firebase values, click **Publish** in the page builder.

## Part 3: Connect GoHighLevel inside the Booth

1. GHL → Restoration Records → Settings → **Private Integrations**: the integration "Restoration Radio" (scopes
   medias.readonly, medias.write, contacts.readonly, contacts.write). If you lost its token, open it and rotate.
2. Open https://radio.restorationrecords.net, **Sign in with Google** as a Booth member → **The Booth** →
   **Settings** → **GoHighLevel connection**: Location ID `WdmG8lzxq01EN5BqysRn` and the token → Connect.
   The token is stored in Firestore `secret/ghl`, readable only by the Booth team.
3. The Booth → Shows → **Add the starter schedule**, then add in-house songs in Library or approve submissions.

## Part 4: Artist licenses, emails and workflows (Restoration Records sub-account)

Every submission comes with an e-signed **Artist Direct License** (see `docs/LICENSING.md`). Emails go out from
**radio@restorationrecords.net** through GoHighLevel workflows that start on a tag the Booth adds.

1. **Firestore rules**: paste the current `standalone/firebase/firestore.rules` into Firebase → Firestore → Rules and
   Publish. It adds the `licenses` collection (create-only for the signer, private to the signer and the Booth).
2. **Custom fields** (Settings → Custom Fields → Contact, folder "Restoration Radio"). The keys must be exactly:

   | Field name | Type | Key |
   |---|---|---|
   | Radio Song Title | Single line | `radio_song_title` |
   | Radio Artist Name | Single line | `radio_artist_name` |
   | Radio Decision | Single line | `radio_decision` |
   | Radio Station Note | Multi line | `radio_station_note` |
   | Radio License ID | Single line | `radio_license_id` |
   | Radio License Summary | Multi line | `radio_license_summary` |

3. **Email templates**: paste each file in `docs/ghl-emails/` into Marketing → Emails → Templates (code editor).
4. **Workflows**: one per event tag (table in `docs/ghl-emails/README.md`). Trigger: Contact Tag → Tag added → the
   tag. Action: Send Email, From name "Restoration Radio", from radio@restorationrecords.net, with the template.
   Settings: **Allow re-entry** on. "Radio · Song received" and "Radio · Take-down" also send an internal notification
   to radio@restorationrecords.net.
5. **Booth → Settings**: station contact email `radio@restorationrecords.net`, and check only the licenses the station
   really holds.

## Updating the app later

1. Change `app.js`, `app.css` or `standalone/rr-platform.js`; run `node standalone/build.js`.
2. Test: `python3 standalone/test/run.py` (see `standalone/test/README.md`).
3. Commit and push, then put the new commit in the `<script src>` line of the GHL Custom Code element and Publish.
   Pinning to a commit means a half-finished change never reaches listeners.
