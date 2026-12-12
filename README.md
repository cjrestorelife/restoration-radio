# Restoration Radio

24/7 radio from Atlanta for independent artists. For the people, by the people.
Restoration Radio is a DBA of Restoration Media Group (RMG LLC).

**Live home (planned):** https://radio.restorationrecords.net, a GoHighLevel page.

## What's here

| Path | What it is |
|---|---|
| `app.js`, `app.css`, `index.html` | The app: listen, live room, artists, schedule, submissions, requests and dedications, and **The Booth** (approvals, program log, mic breaks, station wire, off air). One codebase serves both builds. |
| `standalone/rr-platform.js` | The platform layer for the GoHighLevel build: free Firebase (Firestore, Auth), GoHighLevel Media Storage and CRM through the GHL API. |
| `standalone/build.js` | `node standalone/build.js` writes `standalone/dist/`: `rr.js`, `rr.css`, `ghl-snippet.html` and a standalone `index.html`. |
| `standalone/firebase/` | Firestore security rules and indexes. |
| `standalone/test/` | End-to-end test with an in-browser Firestore mock and a fake GoHighLevel API. |
| `docs/GHL-SETUP.md` | **Start here:** step-by-step setup for Firebase, the GoHighLevel page, the domain and the CRM workflow. |

## Local test

```bash
cd standalone/firebase && npx firebase-tools emulators:start --project demo-rr
```

Then serve `standalone/dist/index.html` with an `emulator` block in `RR_CONFIG`. See `rr-platform.js`.
