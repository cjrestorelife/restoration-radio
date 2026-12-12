# End-to-end test (no Firebase or GoHighLevel account needed)

`run.py` loads the built `dist/rr.js` in Chrome with an in-browser Firestore/Auth mock (`mock/`) and a fake
GoHighLevel API, then plays a Booth member, an artist and a listener in three tabs: GHL connection, uploads to
GHL media, the catalog bundle, listener reads, presence, artist upload in chunks, automatic move to GHL media,
CRM contacts/tags/notes, approval, crate and countdown.

    node standalone/build.js
    # make fixtures: ffmpeg sine tones as fx/song1.m4a (60 s), fx/song2.m4a (100 s), and fx/art.jpg
    python3 standalone/test/run.py
