# Restoration Radio: music licensing (December 2026)

Restoration Radio is an internet-only station run by Restoration Media Group LLC (a for-profit company), so it is a
**commercial webcaster** under U.S. copyright law. Every song has two copyrights, and the station needs permission for both:

| Copyright | Who owns it | How a station gets permission |
|---|---|---|
| The **recording** (master) | The artist or their label | A **direct license** from the owner, or SoundExchange's statutory webcasting license |
| The **song** (composition: music and lyrics) | The writers and their publishers | A **direct license** from the writers, or blanket licenses from ASCAP, BMI, SESAC and GMR |

This is general information, not legal advice. Have a Georgia entertainment attorney read the license once before launch.

## How the station is set up: direct licenses first

Every artist who submits music signs the **Restoration Radio Artist Direct License** (version 2026-12-15, full text at
radio.restorationrecords.net/#license, source in `app.js` → `licenseText`). It is:

- **Non-exclusive and royalty-free.** The artist keeps ownership and can license the song anywhere else.
- **Chosen by the artist.** Radio play is always included. Promotion (name, photo, clips up to 60 seconds), facility
  listening (prisons, juvenile facilities, schools, Bible & Beats) and recorded shows/podcasts are separate checkboxes.
- **Time-limited if they want.** Until they take it down, 12 months, or a date they pick. They can end it any time.
- **E-signed properly.** Typed legal name matching the name field, consent to sign electronically, the agreement
  version, a SHA-256 fingerprint of the exact text, and a time-stamped record the artist can't change. They get a copy
  by email and can read it on their Submit music page.
- **Guardian-signed for ages 13 to 17.** The parent or guardian adds their name and email, checks their own box and gets
  their own copy. Under 13 can't sign up online (COPPA and Google's own age rule); a parent emails radio@restorationrecords.net.

A direct license matters for three features the free statutory license **doesn't** cover (17 U.S.C. 114(d)(2), 114(j)(7)):
on-demand plays, the request line, and showing a song's title under "Coming up" before it airs. Songs without a direct
license still play live, but the app automatically blocks those three things for them.

## What the form refuses

- **Someone else owns the recording.** Only the owner, or someone they authorize, can license it.
- **Uncleared samples or beats.** Every sample must be cleared, and a leased beat must allow radio use.
- **Signature doesn't match the legal name**, or the license and e-sign boxes aren't checked.

## What the Booth sees and enforces

- Every submission shows its license: who signed, what's allowed, the term, and flags ("Under 18 · guardian signed",
  "Needs PRO coverage", "Wants to talk about a deal").
- **Needs PRO coverage** appears when not every co-writer agreed, it's a cover, or a writer is with SESAC, GMR or a
  non-U.S. society. Approving it takes an extra checkbox confirming the station's own PRO licenses cover the rest.
- Every song in the library carries a rights basis: *Artist license*, *Ours* (Restoration owns or controls both
  copyrights), *Agreement* (signed paper/PDF on file) or *Station licenses* (relies on SoundExchange + PROs).
- **Rights check** at the top of the Library lists songs with no rights, rights ending within 30 days, and songs that
  rely on licenses the station hasn't marked as held (Booth → Settings → Licenses the station holds).
- When an artist takes a song down, any open Booth tab pulls it off the station, marks the submission "Off the
  station" and records that it was handled. Songs also drop out automatically the moment their license ends.
- Facility tablets only play songs whose rights allow facility listening.

## Decisions and follow-ups for the team

1. **Keep the catalog direct-licensed and the station costs nothing in royalties.** If the station ever plays songs
   it doesn't have a direct license for (covers, outside hits, catalog from labels), it first needs:
   - **SoundExchange**: commercial webcaster. 2026 has a $1,000 interim minimum per channel, due in early February,
     and the final 2026-2030 rates were published in March 2026. Monthly reports of use are also required.
   - **ASCAP, BMI, SESAC and GMR** internet licenses, each with its own annual fee.
   Then check those boxes in Booth → Settings so the Rights check stops flagging those songs.
2. **In-house recordings.** Mark a song *Ours* only when Restoration Records really holds the master and the
   publishing, or the artist signed an agreement. Youth recorded at Bible & Beats or Studio Grind need a signed
   release, signed by a parent or guardian if they're under 18. When in doubt, have them submit through the app so
   they sign the license themselves.
3. **BMI and ASCAP writers.** The license tells them to notify their society (BMI asks for written notice within 10 days).
4. **DMCA safe harbor.** Artists upload files, so register a DMCA designated agent with the U.S. Copyright Office
   (a small one-time fee, renewed every 3 years) and list radio@restorationrecords.net as the contact.
5. **A real record deal is separate.** The "talk about a deal" checkbox only tags the contact (`radio-label-interest`)
   for a personal follow-up. It transfers no rights.
6. **Changing the license.** Edit `licenseText` in `app.js` and set `LIC_V` to the new date. Songs signed under the
   old version keep the old terms; new submissions sign the new one.

## Sources

- 17 U.S.C. § 114 (statutory webcasting license limits: no interactive service, no advance program schedules).
- SoundExchange 2026 Commercial Webcaster memo; Copyright Royalty Board Web VI final rules, 91 FR (March 10, 2026).
- BMI royalty rules and affiliation agreements (writers keep the right to issue non-exclusive direct licenses).
- ASCAP and BMI consent-decree filings with the U.S. Department of Justice (non-exclusive licensing).
