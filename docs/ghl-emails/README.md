# GoHighLevel email templates for Restoration Radio

Used by the "Radio -> CRM" workflow, on the `song_decision` branch.

| File | Send when `decision` is | Subject |
|---|---|---|
| approved.html | Approved | "{{inboundWebhookRequest.song_title}}" is on Restoration Radio |
| changes.html | Changes requested | A quick note about "{{inboundWebhookRequest.song_title}}" |
| not-selected.html | Not selected | About your Restoration Radio submission |

**How to add them in GHL**
1. Go to Marketing -> Emails -> Templates -> New -> Code editor (HTML).
2. Paste the file and save it with the name shown above.
3. In the workflow, use If/Else on `decision`, then a Send Email action that uses the matching template.

**Merge fields**
- `{{inboundWebhookRequest.song_title}}` and `{{inboundWebhookRequest.note}}` come from the webhook sample.
- Check the exact spelling in your account's merge-field picker under "Inbound Webhook" and adjust if it differs.
- If the station leaves no note, the "From the station" line shows empty. Add an If/Else on `note` if you want to hide it.

**Internal notifications (Booth team)**
- New artist: "New artist on Restoration Radio: {{inboundWebhookRequest.artist_name}} ({{contact.email}})"
- New song: "New song to review: {{inboundWebhookRequest.song_title}} by {{inboundWebhookRequest.artist_name}}. Open The Booth: https://radio.restorationrecords.net/#control"

CJ approves these templates before the workflow is published.
