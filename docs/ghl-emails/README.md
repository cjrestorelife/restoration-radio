# GoHighLevel emails for Restoration Radio

Sent from **radio@restorationrecords.net** by workflows in the Restoration Records sub-account. Each workflow starts
on **Contact Tag → Tag added** for one event tag. The Booth browser removes and re-adds the event tag every time, so
the same artist gets an email for every song, not just the first. Turn on **Allow re-entry** in each workflow's settings.

| Template (Marketing → Emails → Templates) | File | Workflow trigger tag | Subject |
|---|---|---|---|
| Radio · Song received | submitted.html | `radio-submitted` | We got "{{contact.radio_song_title}}" |
| Radio · License copy | license-copy.html | `radio-license-signed` | Your Restoration Radio license for "{{contact.radio_song_title}}" |
| Radio · Guardian copy | guardian-copy.html | `radio-guardian-copy` | Copy of the Restoration Radio license you signed with {{contact.radio_artist_name}} |
| Radio · Approved | approved.html | `radio-approved` | "{{contact.radio_song_title}}" is on Restoration Radio |
| Radio · Changes requested | changes.html | `radio-changes-requested` | A quick note about "{{contact.radio_song_title}}" |
| Radio · Not selected | not-selected.html | `radio-not-selected` | About your Restoration Radio submission |
| Radio · Take-down | take-down.html | `radio-license-revoked` | "{{contact.radio_song_title}}" is coming off Restoration Radio |

**Merge fields** are contact custom fields the app fills in just before it adds the tag:
`{{contact.radio_song_title}}`, `{{contact.radio_artist_name}}`, `{{contact.radio_decision}}`,
`{{contact.radio_station_note}}`, `{{contact.radio_license_id}}`, `{{contact.radio_license_summary}}`.
Create them once under Settings → Custom Fields (see docs/GHL-SETUP.md, Part 4).

**Booth notifications** (internal email to radio@restorationrecords.net) on:
- `radio-submitted`: "New song to review: {{contact.radio_song_title}} by {{contact.radio_artist_name}}. Open The Booth: https://radio.restorationrecords.net/#control"
- `radio-license-revoked`: "Take-down: {{contact.radio_artist_name}} ended the license for {{contact.radio_song_title}}. The Booth removes it automatically while a Booth tab is open."

Sticky tags (no workflow): `radio`, `radio-listener`, `radio-artist`, `radio-guardian`, `radio-minor-guardian`,
`radio-label-interest` (wants to talk about a deal: follow up personally), `radio-needs-pro`.
