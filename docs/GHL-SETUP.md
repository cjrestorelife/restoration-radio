# Restoration Radio on GoHighLevel: setup guide

**Goal:** Restoration Radio live at **https://radio.restorationrecords.net**, hosted on GoHighLevel, with every artist, listener sign-up and song decision landing in the GoHighLevel CRM.

Restoration Radio is a DBA of Restoration Media Group (RMG LLC).

## How the pieces fit

| Piece | What it does | Cost |
|---|---|---|
| **GoHighLevel** | The website page, the domain, the CRM (contacts, tags, workflows, emails to artists) | Your current GHL plan. The Inbound Webhook trigger is a premium workflow action, a fraction of a cent per run. |
| **Google Firebase** | The station's live engine: one shared clock for every listener, sign-in with Google, song and artwork storage, live chat and reactions | Free tier covers a small station. Storage requires the pay-as-you-go **Blaze** plan (card on file). Set a budget alert (step 3). |
| **GitHub + jsDelivr** | Hosts the app code (`rr.js`, `rr.css`), which the GHL page loads | Free |

The GHL page holds one small block of code (the "snippet"). That block loads the full radio app. GoHighLevel stays the home and the CRM. Firebase runs live sync and file storage, which GHL pages can't do on their own.

**You don't need GHL's AI tools for this build.** The radio is plain code in one Custom Code element. Later, GHL Conversation AI can answer Instagram and SMS questions about the station, as a separate add-on.

---

## Part 1: Firebase (about 20 minutes, one time)

**CONFIRM first:** which Google account owns the station's Firebase project. RMG's Google Workspace is the natural home, since Restoration Radio is an RMG DBA.

1. **Create the project.**
   1. Go to console.firebase.google.com and click **Create a project**.
   2. Name it `restoration-radio`. You can turn Google Analytics off.
2. **Turn on sign-in.**
   1. Go to **Build → Authentication → Get started → Sign-in method**.
   2. Enable **Google** and set the support email to info@restorationstudiosatl.com.
   3. Enable **Anonymous**. This lets listeners tune in and be counted without an account.
   4. Open **Authentication → Settings → Authorized domains → Add domain** and add `radio.restorationrecords.net`. Also add the temporary GHL preview domain if you want to test there first.
3. **Upgrade to Blaze and set a budget alert.**
   1. Go to **Project settings → Usage and billing**, choose **Blaze**, and add the card.
   2. Under Google Cloud Billing, open **Budgets & alerts** and create a budget of $10/month with email alerts at 50%, 90% and 100%.
4. **Create the database.**
   1. Go to **Build → Firestore Database → Create database**, choose **Production mode** and location `us-east1`.
   2. Open the **Rules** tab, replace everything with the contents of `standalone/firebase/firestore.rules` from this repo, and click **Publish**.
   3. Open the **Indexes** tab and add a composite index on collection `chat`, with fields `room` Ascending and `ts` Descending.
5. **Create file storage.**
   1. Go to **Build → Storage → Get started** and use the same location.
   2. Open the **Rules** tab, paste in `standalone/firebase/storage.rules`, and click **Publish**.
6. **Register the web app.**
   1. Go to **Project settings → General → Your apps → Web (</>)** and name it "Radio site".
   2. Firebase shows a `firebaseConfig` block. Copy `apiKey`, `authDomain`, `projectId`, `storageBucket` and `appId`.
   3. These values are meant to be public. The security rules are what protect the data.
7. **Add the Booth team (admins).**
   1. Go to **Firestore → Start collection**, collection ID `admins`.
   2. Add one document per Booth member. The **Document ID** is their Google sign-in email in lowercase, for example `admin@restorationstudiosatl.com`. Add any field, such as `role` = `booth`.
   3. Only people listed here see **The Booth** and can approve songs or run the stream. To remove someone, delete their document.

## Hosting the app code: choose one

The GHL snippet loads `rr.js`, which is about 200 KB, from one of these two places.

- **A. GitHub + jsDelivr (simplest, no computer setup).**
  - The `restoration-radio` repo must be **public**, because jsDelivr only serves public repos. The code has no passwords or keys in it.
  - Use `standalone/dist/ghl-snippet.html`.
- **B. Firebase Hosting (keeps the GitHub repo private).**
  - On any computer with Node.js, sign in to Firebase:
    ```bash
    npx firebase-tools login
    ```
  - From `standalone/firebase`, deploy the app files and the rules in one go:
    ```bash
    npx firebase-tools deploy --project PASTE_PROJECT_ID --only hosting,firestore,storage
    ```
    This also publishes the rules from steps 4 and 5, so you can skip pasting them.
  - Use `standalone/dist/ghl-snippet-firebase-hosting.html`.

## Part 2: GoHighLevel page and domain

8. **Make the page.**
   1. In the RMG / Restoration Records sub-account, go to **Sites → Websites** and create a website named **Restoration Radio** with one blank page.
   2. Set the page path to `/` (home).
   3. Remove any default header, footer or sections.
   4. Add one full-width section with one row and one column.
   5. Drag in the **Custom JS/HTML** (Code) element.
9. **Paste the snippet.**
   1. Open `standalone/dist/ghl-snippet.html` from this repo.
   2. Replace the `PASTE_…` values with the Firebase values from step 6.
   3. Paste the whole block into the Code element and click **Save**.
   4. In the page's **Settings → SEO meta**, set the title to "Restoration Radio" and the description to "24/7 Kingdom radio from Atlanta. For the people, by the people."
   5. Use `thumb.png` as the social image.
10. **Connect the domain.**
    1. In GHL go to **Settings → Domains → Add domain** and enter `radio.restorationrecords.net`.
    2. GHL shows a **CNAME** record. Add exactly that record at the DNS host for restorationrecords.net: Host `radio`, Value as shown by GHL.
    3. Back in GHL, click **Verify**.
    4. Link the domain to the Restoration Radio website and its home page. SSL is issued automatically, usually within an hour.
11. **First run.**
    1. Open https://radio.restorationrecords.net and click **Sign in with Google** using an email from step 7. **The Booth** appears in the menu.
    2. In The Booth, open **Shows → Add the starter schedule**. This adds Bible & Beats (Thursdays at 6), Fresh From the Booth, Testimony Tuesday and Spoken Word Sunday.
    3. Upload in-house songs from **Library**, or approve artist submissions.

## Part 3: The CRM link (GHL workflow)

Every event below arrives in GHL as a form-style POST with these fields: `event`, `email`, `full_name`, `source` = Restoration Radio, `page`, plus the extras listed.

| `event` | When | Extra fields |
|---|---|---|
| `listener_signup` | First Google sign-in | — |
| `artist_profile` / `artist_updated` | An artist saves their profile | `artist_name`, `city`, `genre`, `booking_email`, `instagram`, `website`, `support_link` |
| `song_submitted` | An artist submits a song | `song_title`, `genre`, `artist_name` |
| `song_decision` | The Booth approves, asks for changes or passes | `song_title`, `decision` (Approved / Changes requested / Not selected), `note`, `artist_name`; `email` is the artist's |

12. **Create the workflow.**
    1. Go to **Automation → Workflows → Create workflow → Start from scratch** and name it "Radio → CRM".
    2. Add the trigger **Inbound Webhook**. Copy the webhook URL it shows.
13. **Paste the URL into the snippet** as `ghlWebhook: "https://services.leadconnectorhq.com/hooks/…"` and save the page.
14. **Teach GHL the fields.**
    1. Sign in on the radio once, or save an artist profile, so GHL receives a sample.
    2. In the trigger, click **Fetch sample requests** and pick it.
15. **Add actions.**
    1. **Create/Update Contact**: Email = `email`, Full name = `full_name`. Use `artist_name` as the Company name if you like.
    2. **Add Tag** `radio`.
    3. **If/Else on `event`**:
       - `listener_signup` → tag `radio-listener`
       - `artist_profile` → tag `radio-artist`, then an Internal Notification to the Booth: "New artist on Restoration Radio: {artist_name}"
       - `song_submitted` → tag `radio-submitted`, then an Internal Notification: "New song to review: {song_title} by {artist_name}"
       - `song_decision` → **Send Email** to the contact, using a template that includes {song_title}, {decision} and {note}. Tag `radio-approved` when the decision is Approved.
    4. Optional: add artists to a "Radio Artists" pipeline with stages Submitted → Approved → On air.
    5. Ready-made email templates for the three decisions, plus the Booth notification text, are in `docs/ghl-emails/`. Paste each into Marketing → Emails → Templates → Code editor.
16. **Publish** the workflow.
17. **Before launch, get CJ's sign-off on:**
    - the email templates
    - the privacy wording (the app's About → Privacy section already explains the CRM link once `ghlWebhook` is set)
    - the go-live date

The app only sends these events when `ghlWebhook` is filled in. Leave it as `""` to run without the CRM link.

## Updating the app later

1. Change `app.js` / `app.css` / `standalone/rr-platform.js`.
2. Run `node standalone/build.js`. Use `RR_VERSION=1.0.1 node standalone/build.js` for a new version.
3. Commit, then tag the release, for example `v1.0.1`.
4. In the GHL snippet, change `@v1.0.0` to the new tag. Pinned versions mean a half-finished change never reaches listeners.

## What's different from the Claude version

- Sign-in is **Sign in with Google**. Listeners can tune in, see the program and be counted without signing in.
- Mic breaks use the listener's browser voice. The Claude version's AI-written DJ intros aren't included.
- Songs and art live in Firebase Storage (40 MB per file; MP3/M4A/WAV and images).
