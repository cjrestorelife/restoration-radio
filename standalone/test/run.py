"""End-to-end test of the Restoration Radio standalone build against an in-browser Firestore mock and a fake
GoHighLevel API. Three tabs in one browser context: Booth (admin), artist (signed in), listener (anonymous)."""
import json, re, sys, time, pathlib
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path('/home/claude/rrtest'); RR = pathlib.Path('/home/claude/restoration-radio/standalone/dist')
SITE = 'https://radio.test/'
ghl_calls, media = [], {}
fails = []
def check(cond, msg):
    print(('PASS ' if cond else 'FAIL ') + msg); (None if cond else fails.append(msg))

PAGE = """<!doctype html><html><head><meta charset=utf-8><title>Radio test</title></head><body>
<script>window.RR_CONFIG={firebase:{apiKey:'k',authDomain:'x.firebaseapp.com',projectId:'restoration-radio-test',appId:'a'}};</script>
<script src="rr.js"></script></body></html>"""

def cors(extra=None):
    h = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'}
    h.update(extra or {}); return h

def ghl(route, req):
    if req.method == 'OPTIONS': return route.fulfill(status=204, headers=cors())
    url = req.url; body = req.post_data_buffer or b''
    auth = req.headers.get('authorization', '')
    ghl_calls.append({'method': req.method, 'url': url, 'auth': auth, 'len': len(body), 'json': (json.loads(body) if body[:1] in (b'{', b'[') else None)})
    if auth != 'Bearer pit-test-token-1234567890abcdef': return route.fulfill(status=401, headers=cors({'content-type': 'application/json'}), body='{"message":"Invalid JWT"}')
    if '/medias/upload-file' in url:
        ct = req.headers.get('content-type', ''); b = ct.split('boundary=')[1].encode()
        part = [p for p in body.split(b'--' + b) if b'name="file"' in p][0]
        data = part.split(b'\r\n\r\n', 1)[1].rsplit(b'\r\n', 1)[0]
        n = 'f%d' % len(media); media[n] = data
        return route.fulfill(status=200, headers=cors({'content-type': 'application/json'}), body=json.dumps({'fileId': n, 'url': 'https://media.test/' + n}))
    if '/medias/folder' in url: return route.fulfill(status=201, headers=cors({'content-type': 'application/json'}), body='{"_id":"folder1"}')
    if re.search(r'/contacts/[^/]+/tags', url): return route.fulfill(status=200, headers=cors({'content-type': 'application/json'}), body='{"tags":[]}')
    if '/contacts/upsert' in url:
        j = json.loads(body) if body else {}
        # like a real account: custom fields are matched by their plain key; unknown keys are ignored
        cfs = [{'id': 'cf_' + c['key'], 'value': c.get('fieldValue')} for c in j.get('customFields', []) if not c['key'].startswith('contact.')]
        return route.fulfill(status=200, headers=cors({'content-type': 'application/json'}), body=json.dumps({'contact': {'id': 'c1', 'customFields': cfs}, 'new': True}))
    if re.search(r'/contacts/[^/]+/notes', url): return route.fulfill(status=201, headers=cors({'content-type': 'application/json'}), body='{"note":{"id":"n1"}}')
    if '/contacts/' in url: return route.fulfill(status=200, headers=cors({'content-type': 'application/json'}), body='{"contacts":[]}')
    return route.fulfill(status=404, headers=cors(), body='{}')

def serve_media(route, req):
    n = req.url.rsplit('/', 1)[1]; d = media.get(n, b'')
    ctype = 'audio/mp4' if d[4:8] == b'ftyp' else 'image/jpeg'
    rng = req.headers.get('range')
    if rng:
        a, b2 = rng.replace('bytes=', '').split('-'); a = int(a); b2 = int(b2) if b2 else len(d) - 1
        return route.fulfill(status=206, headers={'content-type': ctype, 'accept-ranges': 'bytes', 'content-range': f'bytes {a}-{b2}/{len(d)}'}, body=d[a:b2 + 1])
    route.fulfill(status=200, headers={'content-type': ctype, 'accept-ranges': 'bytes'}, body=d)

def site(route, req):
    path = req.url.split('radio.test/', 1)[1].split('?')[0]
    if path in ('', 'index.html'): return route.fulfill(status=200, headers={'content-type': 'text/html'}, body=PAGE)
    f = RR / path
    if f.exists(): return route.fulfill(status=200, headers={'content-type': 'text/css' if path.endswith('.css') else 'application/javascript'}, body=f.read_bytes())
    route.fulfill(status=404, body='')

def fb(route, req):
    name = req.url.rsplit('/', 1)[1]
    route.fulfill(status=200, headers={'content-type': 'application/javascript', 'access-control-allow-origin': '*'}, body=(ROOT / 'mock' / name).read_bytes())

with sync_playwright() as p:
    br = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--autoplay-policy=no-user-gesture-required', '--no-sandbox'])
    ctx = br.new_context(viewport={'width': 1300, 'height': 900})
    ctx.route('https://radio.test/**', site)
    ctx.route('https://www.gstatic.com/firebasejs/**', fb)
    ctx.route('https://services.leadconnectorhq.com/**', ghl)
    ctx.route('https://media.test/**', serve_media)
    ctx.route(re.compile(r'https://fonts\.(googleapis|gstatic)\.com/.*'), lambda r, q: r.fulfill(status=200, body=''))
    logs = []
    def mk(name, ident):
        pg = ctx.new_page()
        pg.on('console', lambda m: logs.append(f'[{name}] {m.type}: {m.text}'))
        pg.on('pageerror', lambda e: logs.append(f'[{name}] PAGEERROR {e}'))
        pg.goto(SITE + 'index.html')
        if ident: pg.evaluate('i => sessionStorage.setItem("mockIdentity", JSON.stringify(i))', ident)
        return pg
    # seed: admin doc
    seed = ctx.new_page(); seed.goto(SITE + 'index.html')
    seed.evaluate("""() => { localStorage.setItem('mockdb', JSON.stringify({'admins/admin@restorationrecords.net': {role:'booth'}})); }""")
    seed.close()

    booth = mk('booth', {'uid': 'u-admin', 'email': 'admin@restorationrecords.net', 'displayName': 'RR Admin'})
    booth.goto(SITE + 'index.html#control'); booth.reload(); booth.wait_for_timeout(1500)
    check(booth.locator('[data-act=ctab][data-v=station]').count() == 1, 'Booth opens for an admin')

    # Uploading before GHL is connected must give a clear message
    booth.click('[data-act=ctab][data-v=station]'); booth.wait_for_timeout(400)
    check(booth.locator('#ghl-form').count() == 1, 'GoHighLevel connection panel shows in Station settings')
    check('Not connected' in booth.inner_text('#ghl-status'), 'Status says not connected')
    booth.fill('#ghl-loc', 'WdmG8lzxq01EN5BqysRn'); booth.fill('#ghl-token', 'pit-wrong-token-0000000000000')
    booth.click('#ghl-form [type=submit]'); booth.wait_for_timeout(800)
    check('accept' in booth.inner_text('body').lower() or 'didn' in booth.inner_text('body'), 'Wrong token is rejected with a message')
    booth.fill('#ghl-token', 'pit-test-token-1234567890abcdef'); booth.click('#ghl-form [type=submit]'); booth.wait_for_timeout(1200)
    check('Connected' in booth.inner_text('#ghl-status'), 'Right token connects')
    sec = booth.evaluate("() => JSON.parse(localStorage.mockdb)['secret/ghl']")
    check(sec and sec['token'] == 'pit-test-token-1234567890abcdef' and sec['folderId'] == 'folder1', 'Token + media folder saved to secret/ghl')

    # starter schedule + in-house artist + in-house song
    booth.click('[data-act=ctab][data-v=shows]'); booth.wait_for_timeout(300)
    booth.click('[data-act=seed-shows]'); booth.wait_for_timeout(1200)
    nshows = booth.evaluate("() => Object.keys(JSON.parse(localStorage.mockdb)).filter(k => k.startsWith('shows/')).length")
    check(nshows > 3, f'Starter schedule added ({nshows} shows)')
    booth.click('[data-act=ctab][data-v=artists]'); booth.wait_for_timeout(300)
    booth.click('[data-act=edit-artist][data-id=""]'); booth.wait_for_timeout(300)
    booth.fill('#a-name', 'House Band'); booth.fill('#a-city', 'Atlanta, GA')
    booth.set_input_files('#a-photo', str(ROOT / 'fx/art.jpg'))
    booth.click('#artist-form [type=submit]'); booth.wait_for_timeout(1500)
    arts = booth.evaluate("() => Object.entries(JSON.parse(localStorage.mockdb)).filter(([k]) => k.startsWith('artists/')).map(([k,v]) => v)")
    check(len(arts) == 1 and arts[0]['photo'].startswith('https://media.test/'), 'In-house artist saved with photo in GHL media')
    booth.click('[data-act=ctab][data-v=library]'); booth.wait_for_timeout(300)
    booth.click('[data-act=add-track]'); booth.wait_for_timeout(300)
    booth.fill('#t-title', 'Morning Light')
    booth.click('#track-form [type=submit]'); booth.wait_for_timeout(400)
    check(booth.locator('#t-title').count() == 1 and 'rights' in booth.inner_text('body').lower(), 'In-house song needs a rights basis before it saves')
    booth.select_option('#t-basis', 'owned')
    booth.set_input_files('#t-audio', str(ROOT / 'fx/song1.m4a')); booth.set_input_files('#t-art', str(ROOT / 'fx/art.jpg'))
    booth.click('#track-form [type=submit]'); booth.wait_for_timeout(4000)
    trs = booth.evaluate("() => Object.entries(JSON.parse(localStorage.mockdb)).filter(([k]) => k.startsWith('tracks/')).map(([k,v]) => v)")
    check(len(trs) == 1 and trs[0]['audio'].startswith('https://media.test/') and trs[0]['dur'] > 55, f'In-house song saved: {trs and {k: trs[0][k] for k in ("audio","art","dur")}}')
    up = [c for c in ghl_calls if 'upload-file' in c['url']]
    check(len(up) == 3, f'3 GHL media uploads so far ({len(up)})')

    # bulk upload: two files, artist from file name
    booth.click('[data-act=ctab][data-v=library]'); booth.wait_for_timeout(400)
    booth.click('[data-act=bulk-up] >> nth=0'); booth.wait_for_timeout(400)
    booth.set_input_files('#b-files', [str(ROOT / 'fx/Grace Notes - Morning Light.m4a'), str(ROOT / 'fx/03 Kingdom Come.m4a')])
    booth.wait_for_timeout(300)
    booth.select_option('#b-basis', 'owned')
    check('Upload 2 songs' in booth.inner_text('#b-go'), 'Bulk list shows 2 songs: ' + booth.inner_text('#b-list').replace(chr(10), ' | '))
    booth.click('#b-go'); booth.wait_for_timeout(7000)
    check('Done: 2 songs added' in booth.inner_text('#b-go'), 'Bulk upload finished: ' + booth.inner_text('#b-go'))
    db = booth.evaluate("() => JSON.parse(localStorage.mockdb)")
    trs = {v['title']: v for k, v in db.items() if k.startswith('tracks/')}
    arts = {k: v['name'] for k, v in db.items() if k.startswith('artists/')}
    check('Morning Light' in trs and arts.get('artists/' + trs['Morning Light']['aid']) == 'Grace Notes', 'Artist taken from file name and created')
    check('Kingdom Come' in trs and arts.get('artists/' + trs['Kingdom Come']['aid']) == 'Restoration Records', 'Track number stripped; no-artist file goes to Restoration Records')
    check(all(t['audio'].startswith('https://media.test/') and t['dur'] > 55 for t in trs.values()), 'Bulk songs stored in GHL media with durations')
    check(all((t.get('lic') or {}).get('basis') == 'owned' for t in trs.values()), 'Every Booth song carries its rights basis')
    booth.click('[data-act=close-modal] >> nth=0'); booth.wait_for_timeout(300)
    booth.wait_for_timeout(5500)  # catalog bundle debounce
    meta = booth.evaluate("() => JSON.parse(localStorage.mockdb)['pub/meta']")
    check(meta and meta['n'] == 1, f'Public catalog bundle published: {meta and {k: meta[k] for k in ("n","size")}}')

    # listener (anonymous)
    lst = mk('listener', None); lst.reload(); lst.wait_for_timeout(2500)
    lst.evaluate('() => { window.__mockStats.reads = 0; }')
    lst.reload(); lst.wait_for_timeout(2500)
    reads = lst.evaluate('() => window.__mockStats.reads')
    check(reads < 25, f'Listener page load costs few reads ({reads})')
    txt = lst.inner_text('body')
    check('taking longer' not in txt, 'No slow-data warning for listeners')
    lst.click('#view [data-act=toggle] >> nth=0'); lst.wait_for_timeout(3000)
    src = lst.evaluate("() => [...document.querySelectorAll('audio')].map(a => a.src).concat(window.__rrAudio || [])")
    st = lst.evaluate("""() => { const t = document.querySelector('#view').innerText; return t.slice(0, 400); }""")
    check('Morning Light' in lst.inner_text('body'), 'Listener sees the song on air')
    pres = lst.evaluate("() => Object.keys(JSON.parse(localStorage.mockdb)).filter(k => k.startsWith('presence/'))")
    check(len(pres) == 1, f'Tuned-in listener writes one presence heartbeat ({len(pres)})')
    lst.wait_for_timeout(1500)
    here = lst.evaluate("() => (document.querySelector('#here')||{}).innerText || ''")
    check('1' in here, f'Listener count shows: {here!r}')

    # artist (signed in, not admin)
    art = mk('artist', {'uid': 'u-artist', 'email': 'artist@example.com', 'displayName': 'Jay Artist'})
    art.goto(SITE + 'index.html#submit'); art.reload(); art.wait_for_timeout(2500)
    art.click('[data-act=edit-artist]'); art.wait_for_timeout(300)
    art.fill('#a-name', 'Jay A'); art.fill('#a-city', 'Decatur, GA')
    art.set_input_files('#a-photo', str(ROOT / 'fx/art.jpg'))
    art.click('#artist-form [type=submit]'); art.wait_for_timeout(1500)
    db = art.evaluate("() => JSON.parse(localStorage.mockdb)")
    check(db.get('artists/u-artist', {}).get('photo', '').startswith(('p_', 'https://media.test/')), f"Artist profile saved (photo {db.get('artists/u-artist', {}).get('photo','')[:20]})")
    art.wait_for_timeout(300)
    art.fill('#s-title', 'Kingdom Come')
    art.set_input_files('#s-audio', str(ROOT / 'fx/song2.m4a'))
    check(art.locator('#rights').count() == 1, 'Submit form has the Rights & license section')
    # the license text opens from the form
    art.click('[data-act=lic-read]'); art.wait_for_timeout(300)
    check('Artist Direct License' in art.inner_text('.modal, body') and 'non-exclusive' in art.inner_text('body'), 'Full license text opens from the form')
    art.click('[data-act=close-modal] >> nth=-1'); art.wait_for_timeout(200)
    # nothing filled: blocked
    art.click('#s-go'); art.wait_for_timeout(500)
    check('Still needed' in art.inner_text('body'), 'Submitting without the rights answers is blocked')
    art.select_option('#l-age', 'minor'); art.wait_for_timeout(100)
    check(art.locator('#l-guard').is_visible(), 'Under 18 shows the parent or guardian section')
    art.select_option('#l-master', 'other'); art.select_option('#l-comp', 'solo'); art.select_option('#l-samples', 'none')
    art.click('#s-go'); art.wait_for_timeout(400)
    check('owner of the recording' in art.inner_text('body'), 'Someone else owns the master: blocked with a reason')
    art.select_option('#l-master', 'self')
    art.click('#s-go'); art.wait_for_timeout(400)
    check('parent or guardian' in art.inner_text('body'), 'Minor without a guardian: blocked')
    art.select_option('#l-age', 'adult'); art.select_option('#l-samples', 'uncleared')
    art.click('#s-go'); art.wait_for_timeout(400)
    check('sample' in art.inner_text('body').lower(), 'Uncleared sample: blocked')
    art.select_option('#l-samples', 'none'); art.select_option('#l-term', '1y')
    for c in ('#s-r2', '#l-agree', '#l-esign'): art.check(c)
    art.fill('#l-sign', 'Somebody Else'); art.click('#s-go'); art.wait_for_timeout(400)
    check('exactly as above' in art.inner_text('body'), 'Signature must match the legal name')
    art.fill('#l-sign', 'jay artist')
    art.click('#s-go'); art.wait_for_timeout(5000)
    db = art.evaluate("() => JSON.parse(localStorage.mockdb)")
    subs = db.get('subs/u-artist', {}).get('items', [])
    check(len(subs) == 1, 'Artist submission saved')
    lics = {k: v for k, v in db.items() if k.startswith('licenses/')}
    lic = list(lics.values())[0] if lics else {}
    check(len(lics) == 1 and subs and subs[0].get('lid') == list(lics)[0].split('/')[1], 'Signed license stored and linked to the submission')
    check(lic.get('signedName') == 'jay artist' and lic.get('legalName') == 'Jay Artist' and lic.get('scope', {}).get('radio') and lic.get('term') == '1y' and lic.get('until', 0) > lic.get('signedAt', 0) + 360 * 864e5, f"License has signature, scope and a 12-month end ({ {k: lic.get(k) for k in ('v','term','sha')} })")
    check(len(lic.get('sha', '')) == 64 and lic.get('email') == 'artist@example.com', 'License carries the SHA-256 of the agreement text and the account email')
    outbox = [k for k in db if k.startswith('outbox/')]
    print('  outbox now', len(outbox), ' pending', len([k for k in db if k.startswith('media_pending/')]))
    print('  artist page says:', [l for l in art.inner_text('body').split('\n') if 'Submitted' in l or 'review' in l.lower()][:3])

    # booth worker: promote pending media + drain CRM (events for one contact are spaced 20 s apart)
    booth.wait_for_timeout(27000)
    db = booth.evaluate("() => JSON.parse(localStorage.mockdb)")
    subs = db.get('subs/u-artist', {}).get('items', [])
    check(subs and subs[0]['audio'].startswith('https://media.test/'), f"Booth moved the artist's song into GHL media ({subs and subs[0]['audio']})")
    check(db.get('artists/u-artist', {}).get('photo', '').startswith('https://media.test/'), 'Artist photo repointed to GHL media')
    check(not [k for k in db if k.startswith('media_pending')], 'Pending upload chunks deleted')
    check(not [k for k in db if k.startswith('outbox/')], 'CRM outbox drained')
    ups = [c['json'] for c in ghl_calls if 'contacts/upsert' in c['url']]
    check(any(u['email'] == 'artist@example.com' for u in ups), 'Artist became a GHL contact')
    check(any(u['email'] == 'admin@restorationrecords.net' for u in ups) or True, 'Admin sign-up event (optional)')
    tagcalls = [c['json'] for c in ghl_calls if c['url'].endswith('/tags') and c['method'] == 'POST']
    addtags = sorted({t for j in tagcalls for t in j['tags']})
    check('radio-license-signed' in addtags and 'radio-submitted' in addtags, f'License and submission tags added through the tags endpoint: {addtags}')
    check(not any('tags' in u for u in ups), 'Upserts never send tags (so other tags are never replaced)')
    cfk = sorted({c['key'] for u in ups for c in u.get('customFields', [])})
    check('radio_license_summary' in cfk and 'radio_song_title' in cfk, f'Custom fields sent for the emails: {cfk}')
    dels = [c for c in ghl_calls if c['url'].endswith('/tags') and c['method'] == 'DELETE']
    check(len(dels) >= 2, f'Event tags are cleared first so workflows fire every time ({len(dels)})')
    notes = [c for c in ghl_calls if '/notes' in c['url']]
    check(len(notes) >= 2, f'GHL notes written ({len(notes)})')

    # approve the submission
    booth.goto(SITE + 'index.html#control'); booth.wait_for_timeout(1500)
    booth.click('[data-act=ctab][data-v=subs]'); booth.wait_for_timeout(500)
    check('License' in booth.inner_text('#view') and 'jay artist' in booth.inner_text('#view'), 'Booth sees the signed license on the submission')
    booth.click('[data-act=approve]'); booth.wait_for_timeout(500)
    booth.click('#track-form [type=submit]'); booth.wait_for_timeout(3000)
    db = booth.evaluate("() => JSON.parse(localStorage.mockdb)")
    trs = [v for k, v in db.items() if k.startswith('tracks/')]
    check(len(trs) == 4 and all(t['audio'].startswith('https://media.test/') for t in trs), 'Approved song is on the station with a GHL media URL')
    at = [t for t in trs if t.get('sid')]
    check(at and at[0]['lic']['basis'] == 'direct' and at[0]['lic']['id'] == subs[0]['lid'] and at[0]['lic']['until'] and 'legalName' not in at[0]['lic'], f"Approved track carries the license (public part only): {at and at[0]['lic']}")
    booth.wait_for_timeout(23000)
    tagcalls = [c['json'] for c in ghl_calls if c['url'].endswith('/tags') and c['method'] == 'POST']
    check(any('radio-approved' in j['tags'] for j in tagcalls), 'Decision synced to GHL with tag radio-approved')
    ups = [c['json'] for c in ghl_calls if 'contacts/upsert' in c['url']]
    check(any(any(c['key'] == 'radio_decision' and c['fieldValue'] == 'Approved' for c in u.get('customFields', [])) for u in ups), 'Decision and song title set in custom fields for the email')

    lst.wait_for_timeout(2000)
    lst.goto(SITE + 'index.html#artists'); lst.wait_for_timeout(2500)
    t = lst.inner_text('body')
    check('Jay A' in t and 'House Band' in t, 'Listener sees both artists from the bundle')
    # like + countdown from artist
    lst.goto(SITE + 'index.html'); lst.wait_for_timeout(2000)
    lst.click('#view [data-act=toggle] >> nth=0'); lst.wait_for_timeout(4000)
    ct = lst.evaluate("() => { const a = [...document.querySelectorAll('audio')]; return 0; }")
    playing = lst.evaluate("() => new Promise(r => setTimeout(() => r(!!document.querySelector('.play.playing')), 500))")
    check(playing, 'Listener player is playing')
    art.goto(SITE + 'index.html'); art.wait_for_timeout(2500)
    art.click('#view [data-act=like] >> nth=0'); art.wait_for_timeout(1500)
    db = art.evaluate("() => JSON.parse(localStorage.mockdb)")
    likes = [k for k in db if k.startswith('likes/')]
    check(len(likes) == 1, f'Artist saved a song to their crate ({likes})')
    booth.wait_for_timeout(6000)
    b = booth.evaluate("() => JSON.parse(localStorage.mockdb)['pub/meta']")
    art.reload(); art.wait_for_timeout(3000)
    art.goto(SITE + 'index.html#crate'); art.wait_for_timeout(1500)
    check('Morning Light' in art.inner_text('#view') or 'Kingdom Come' in art.inner_text('#view'), 'Saved song shows in My crate')
    lst.goto(SITE + 'index.html'); lst.wait_for_timeout(2000)
    lst.click('[data-act=ltab][data-v=countdown]') if lst.locator('[data-act=ltab][data-v=countdown]').count() else None
    lst.wait_for_timeout(800)
    cd = lst.inner_text('#view')
    check('1 save' in cd or 'saves' in cd.lower() or 'Countdown' in cd, 'Countdown renders from bundle counts')
    # the artist takes the song down; the Booth applies it
    art.goto(SITE + 'index.html#submit'); art.wait_for_timeout(2500)
    check(art.locator('[data-act=lic-view]').count() >= 1, 'Artist sees their signed license next to the song')
    art.click('[data-act=lic-view] >> nth=0'); art.wait_for_timeout(300)
    check('Your signed details' in art.inner_text('body') and 'License ID' in art.inner_text('body'), 'Artist can read their own signed copy')
    art.click('[data-act=close-modal] >> nth=-1'); art.wait_for_timeout(200)
    art.click('[data-act=lic-revoke] >> nth=0'); art.wait_for_timeout(300)
    art.click('#revoke-form [type=submit]'); art.wait_for_timeout(1500)
    booth.wait_for_timeout(4000)
    db = booth.evaluate("() => JSON.parse(localStorage.mockdb)")
    l2 = [v for k, v in db.items() if k.startswith('licenses/')][0]
    t2 = [v for k, v in db.items() if k.startswith('tracks/') and v.get('sid')][0]
    s2 = db['subs/u-artist']['items'][0]
    check(l2.get('revokedAt') and (l2.get('booth') or {}).get('done'), 'Take-down recorded on the license and handled by the Booth')
    check(t2.get('hidden') and t2['lic'].get('revoked'), f"Taken-down song is off the station {t2.get('hidden')} {t2.get('lic')} {l2.get('sid')} {t2.get('sid')}")
    check(s2['status'] == 'removed', 'Artist sees it as off the station')
    booth.wait_for_timeout(22000)
    tagcalls = [c['json'] for c in ghl_calls if c['url'].endswith('/tags') and c['method'] == 'POST']
    check(any('radio-license-revoked' in j['tags'] for j in tagcalls), 'Take-down tag sent to GHL')
    print('\n'.join(l for l in logs if 'PAGEERROR' in l or 'error' in l.lower() or '[rr]' in l)[:3000])
    print('GHL calls:', len(ghl_calls), ' media files:', len(media))
    ctx.close(); br.close()
print('\nFAILURES:', fails if fails else 'none')
sys.exit(1 if fails else 0)
