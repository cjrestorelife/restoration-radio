# Paste-in prompt for AI Studio (GoHighLevel AI builder or Google AI Studio)

Copy everything in the box below into AI Studio's prompt.

Then replace the `PASTE_…` values with your Firebase values from the setup guide, step 6, before publishing. The radio app itself is already built. AI Studio's only job is to make the page and drop in the code exactly as written. Don't let it rewrite the code.

```
Create a single website page for "Restoration Radio" at the path / (home page).

Page title (SEO): Restoration Radio
Meta description: 24/7 Kingdom radio from Atlanta. For the people, by the people.
Theme color: #0b0b0c (black background), accent red #e3262d.

Layout rules:
- No header, no footer, no navigation menu, no popups, no chat widget.
- Build it as a Funnel named "Restoration Radio" in the Restoration Records sub-account, one blank step at /.
- Delete all default sections: the page body stays empty.
- Put EXACTLY the code below in the step's Settings > Tracking Code > Footer Code (the same way the
  Staff Portal is set up). Do not edit, reformat, minify or "improve" the code. Paste it character for character.

<script>
  window.RR_CONFIG = {
    firebase: {
      apiKey: "PASTE_API_KEY",
      authDomain: "PASTE_PROJECT_ID.firebaseapp.com",
      projectId: "PASTE_PROJECT_ID",
      storageBucket: "PASTE_PROJECT_ID.firebasestorage.app",
      appId: "PASTE_APP_ID"
    },
    ghlWebhook: ""
  };
</script>
<script src="https://cdn.jsdelivr.net/gh/cjrestorelife/restoration-radio@fa0964cf6cc041fef17020fd5379e9603832a4b5/standalone/dist/rr.js"></script>

The code loads the full Restoration Radio app (player, artists, schedule, submissions,
and The Booth for station staff) and takes over the whole page, so nothing else is needed on it.
Restoration Radio is a DBA of Restoration Media Group.
```

After publishing, connect the domain `radio.restorationrecords.net` to this page. See the setup guide, step 10.

**Note:** jsDelivr only serves public GitHub repos. Before this works, either:
- make `cjrestorelife/restoration-radio` public, or
- use Firebase Hosting and replace the second `<script src>` line with `https://<project-id>.web.app/rr.js?v=1.0.0`.

Both options are explained in the setup guide.
