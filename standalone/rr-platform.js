/* Restoration Radio: standalone platform layer (free-tier edition).
   Gives the app the same window.claude interface it has inside Claude, backed only by services the station
   already has, at no added cost:
   - Firebase on the free Spark plan: Google sign-in, anonymous listeners, Firestore for data and live sync.
     No Cloud Storage (that needs the paid Blaze plan).
   - GoHighLevel Media Storage for songs and artwork: the Booth uploads there directly through the GHL API.
     Artists' uploads wait in Firestore (media_pending) until a Booth member's browser moves them to GHL.
   - GoHighLevel CRM through the free API: sign-ups, artist profiles, submissions and decisions are queued in
     Firestore (outbox) and a Booth member's browser upserts the contacts, tags and notes. No paid webhook.
   - Listeners read one bundled catalog (pub/*) that the Booth keeps up to date, so a visit costs a few reads
     instead of hundreds, and the listener count is a cheap count query, so the free daily quotas go far.
   Configure with window.RR_CONFIG = {firebase:{apiKey, authDomain, projectId, appId}}. */
(function () {
  'use strict';
  var FB = 'https://www.gstatic.com/firebasejs/12.19.0/';
  var GHL = 'https://services.leadconnectorhq.com';
  var cfg = window.RR_CONFIG || {};
  var fc = cfg.firebase || {};
  var emu = cfg.emulator || null;
  var MAX_FILE = 25 * 1048576; /* GoHighLevel media upload limit */
  var CHUNK = 1000000; /* bytes per Firestore document for pending uploads and the catalog bundle */

  var norm = function (e) { if (e && typeof e.code === 'string') { var c = e.code.replace(/^(firestore|auth)\//, '').replace(/-/g, '_'); if (c === 'unauthorized' || c === 'unauthenticated') c = 'permission_denied'; return {code: c, message: e.message}; } return e; };
  var wrap = function (p) { return Promise.resolve(p).catch(function (e) { throw norm(e); }); };
  var rid = function (n) { return Array.from(crypto.getRandomValues(new Uint8Array(n || 15)), function (x) { return 'abcdefghijklmnopqrstuvwxyz0123456789'[x % 36]; }).join(''); };
  var hashStr = function (s) { var h = 2166136261; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36) + ':' + s.length; };
  var visible = function () { return document.visibilityState !== 'hidden'; };
  var route = function () { return decodeURIComponent(location.hash.slice(1)) || 'listen'; };
  var poke = function () { try { dispatchEvent(new Event('rr:media')); } catch (e) {} };

  /* ---------- status the Booth can show ---------- */
  var SYNC = window.RR_SYNC = {connected: false, outbox: 0, pending: 0, lastError: '', lastOk: 0, published: 0};

  /* ---------- media ids ----------
     Songs and art are full https URLs (GoHighLevel media). Ids starting with "p_" are artist uploads still
     waiting in Firestore; Booth browsers load them for preview and move them to GoHighLevel. */
  var local = new Map(); /* pid -> object URL (the uploader's own device, and Booth previews) */
  var loading = new Set();
  var K0 = null; /* resolved platform kit, for lazy loads */
  window.RR_MEDIA_URL = function (id) {
    id = String(id || '');
    if (/^p_[a-z0-9]{6,40}$/.test(id)) {
      if (local.has(id)) return local.get(id);
      if (K0 && K0.admin && !loading.has(id)) { loading.add(id); loadPending(K0, id).then(function (b) { if (b) { local.set(id, URL.createObjectURL(b)); poke(); } }).catch(function () {}).then(function () { loading.delete(id); }); }
      return '';
    }
    return '';
  };

  /* ---------- CRM queue ---------- */
  var acct = {email: '', name: '', uid: ''};
  var outboxQ = [];
  window.RR_CRM = function (kind, data) {
    var item = {kind: String(kind), data: {}, ts: Date.now(), page: location.href.split('#')[0]};
    Object.keys(data || {}).forEach(function (k) { var v = data[k]; if (v !== undefined && v !== null && v !== '') item.data[k] = String(v).slice(0, k === 'license_summary' ? 3000 : 1000); });
    /* events about someone else (the artist a decision is for, a parent or guardian's copy) carry their own email */
    if (kind === 'song_decision' || kind === 'license_guardian') { item.email = String((data && data.email) || '').toLowerCase(); item.name = String((data && data.full_name) || ''); }
    else { item.email = acct.email; item.name = acct.name; }
    if (!item.email) return; /* a contact needs an email */
    outboxQ.push(item); flushOutbox();
  };
  window.RR_CRM.email = ''; window.RR_CRM.on = true;
  function flushOutbox() {
    if (!K0 || !acct.uid) return;
    var F = K0.F, fs = K0.fs;
    while (outboxQ.length) { var it = outboxQ.shift(); it.uid = acct.uid; F.addDoc(F.collection(fs, 'outbox'), it).catch(function (e) { console.warn('[rr] outbox', e && e.code); }); }
  }

  /* ---------- boot ---------- */
  var ready = (async function () {
    if (!fc.projectId || /PASTE_/.test(fc.projectId)) throw new Error('RR_CONFIG.firebase is missing');
    var m = await Promise.all(['firebase-app.js', 'firebase-auth.js', 'firebase-firestore.js'].map(function (f) { return import(FB + f); }));
    var A = m[0], Au = m[1], F = m[2];
    var app = A.initializeApp(fc);
    var auth = Au.getAuth(app);
    var fs = F.initializeFirestore(app, {ignoreUndefinedProperties: true, localCache: F.memoryLocalCache()});
    if (emu) { Au.connectAuthEmulator(auth, 'http://' + emu.auth, {disableWarnings: true}); F.connectFirestoreEmulator(fs, emu.firestore.split(':')[0], +emu.firestore.split(':')[1]); }
    await Au.setPersistence(auth, Au.browserLocalPersistence).catch(function () {});
    try { await Au.getRedirectResult(auth); } catch (e) {}
    var user = await new Promise(function (res) { var off = Au.onAuthStateChanged(auth, function (u) { off(); res(u); }); });
    if (!user) { try { user = (await Au.signInAnonymously(auth)).user; } catch (e) { user = null; } }
    var admin = false;
    if (real(user) && user.email) { try { admin = (await F.getDoc(F.doc(fs, 'admins/' + String(user.email).toLowerCase()))).exists(); } catch (e) {} }
    var K = {A: A, Au: Au, F: F, auth: auth, fs: fs, user: user, admin: admin};
    K0 = K;
    if (real(user)) { acct.uid = user.uid; acct.email = String(user.email || '').toLowerCase(); acct.name = user.displayName || acct.email.split('@')[0] || ''; window.RR_CRM.email = acct.email; flushOutbox(); }
    if (admin) startBoothWorkers(K);
    return K;
  })();
  ready.catch(function (e) { console.warn('[rr] platform', e && e.message); });

  function real(u) { return !!u && !u.isAnonymous; }

  /* ---------- the public catalog bundle ----------
     Listeners read pub/meta + pub/c0..cN (a few documents) instead of every track, artist, show, post and like.
     Booth browsers rebuild it a few seconds after anything changes. */
  var BUNDLE_KEYS = ['tracks', 'artists', 'shows', 'content'];
  var bundle = {data: null, ts: 0, subs: [], state: 'idle', fallback: false};
  function bundleSub(K, cb) {
    bundle.subs.push(cb); if (bundle.data || bundle.fallback) cb();
    if (bundle.state !== 'idle') return;
    bundle.state = 'on';
    var F = K.F, fs = K.fs, got = false;
    var t = setTimeout(function () { if (!got) { bundle.fallback = true; bundle.subs.forEach(function (f) { f(); }); } }, 9000);
    F.onSnapshot(F.collection(fs, 'pub'), function (s) {
      if (s.metadata.fromCache) return;
      got = true; clearTimeout(t);
      var docs = {}; s.docs.forEach(function (d) { docs[d.id] = d.data(); });
      var meta = docs.meta;
      if (!meta || !meta.n) { if (!bundle.data) { bundle.fallback = true; bundle.subs.forEach(function (f) { f(); }); } return; }
      var parts = [];
      for (var i = 0; i < meta.n; i++) { var c = docs['c' + i]; if (!c || c.v !== meta.v) return; parts.push(c.b.toUint8Array()); }
      var len = parts.reduce(function (n, p) { return n + p.length; }, 0), all = new Uint8Array(len), o = 0;
      parts.forEach(function (p) { all.set(p, o); o += p.length; });
      try { bundle.data = JSON.parse(new TextDecoder().decode(all)); bundle.ts = meta.ts || 0; bundle.fallback = false; } catch (e) { return; }
      bundle.subs.forEach(function (f) { f(); });
    }, function (e) { clearTimeout(t); console.warn('[rr] pub', e && e.code); bundle.fallback = true; bundle.subs.forEach(function (f) { f(); }); });
  }

  /* ---------- db: the same small API the app uses inside Claude ---------- */
  function makeDb(K) {
    var F = K.F, fs = K.fs;
    var wDoc = function (d) { return {id: d.id, exists: d.exists(), data: function () { return d.data(); }, metadata: {fromCache: d.metadata.fromCache}}; };
    var fake = function (id, v) { return {id: id, exists: true, data: function () { return v; }, metadata: {fromCache: false}}; };
    var wQ = function (s) { return {docs: s.docs.map(wDoc), metadata: {fromCache: s.metadata.fromCache}}; };
    var capLimit = function (path, n) { return path === 'chat' || path === 'comments' ? Math.min(n, 60) : n; };
    function D(p) {
      var r = function () { return F.doc(fs, p); };
      return {
        get: function () { return wrap(F.getDoc(r()).then(wDoc)); },
        set: function (v) { return wrap(F.setDoc(r(), v)); },
        update: function (v) { return wrap(F.updateDoc(r(), v)); },
        delete: function () { return wrap(F.deleteDoc(r())); },
        onSnapshot: function (n, e) {
          if (p === 'station/config' && !K.admin) return viaBundle(function (b) { n(b.config ? fake('config', b.config) : {id: 'config', exists: false, data: function () { return undefined; }, metadata: {fromCache: false}}); }, function () { return F.onSnapshot(r(), function (s) { n(wDoc(s)); }, function (x) { e && e(norm(x)); }); });
          return F.onSnapshot(r(), function (s) { n(wDoc(s)); }, function (x) { e && e(norm(x)); });
        }
      };
    }
    /* serve a listener from the bundle; fall back to a live Firestore listener when no bundle exists yet */
    function viaBundle(fromBundle, live) {
      var off = null, dead = false;
      bundleSub(K, function () {
        if (dead) return;
        if (bundle.data) { if (off) { off(); off = null; } fromBundle(bundle.data); }
        else if (bundle.fallback && !off) off = live();
      });
      return function () { dead = true; if (off) off(); };
    }
    function Q(path, cons, lim) {
      var q = function () { var c = cons.slice(); if (lim) c.push(F.limit(capLimit(path, lim))); return c.length ? F.query.apply(null, [F.collection(fs, path)].concat(c)) : F.collection(fs, path); };
      var liveSnap = function (n, e) { return F.onSnapshot(q(), function (s) { n(wQ(s)); }, function (x) { e && e(norm(x)); }); };
      return {
        where: function (a, o, v) { return Q(path, cons.concat([F.where(a, o, v)]), lim); },
        orderBy: function (f, d) { return Q(path, cons.concat([F.orderBy(f, d || 'asc')]), lim); },
        limit: function (n) { return Q(path, cons, n); },
        doc: function (id) { return D(path + '/' + id); },
        get: function () { return wrap(F.getDocs(q()).then(wQ)); },
        onSnapshot: function (n, e) {
          if (K.admin || cons.length && path !== 'content') return liveSnap(n, e);
          if (BUNDLE_KEYS.indexOf(path) >= 0) {
            var own = null, ownOff = null;
            if (path === 'artists' && real(K.user)) ownOff = F.onSnapshot(F.doc(fs, 'artists/' + K.user.uid), function (s) { own = s.exists() ? s.data() : null; if (bundle.data) emitB(bundle.data); }, function () {});
            var emitB = function (b) {
              var list = (b[path] || []).filter(function (x) { return !(own && x.id === K.user.uid); }).map(function (x) { var v = Object.assign({}, x); delete v.id; return fake(x.id, v); });
              if (own) list.push(fake(K.user.uid, own));
              n({docs: list, metadata: {fromCache: false}});
            };
            var off = viaBundle(emitB, function () { return liveSnap(n, e); });
            return function () { off(); if (ownOff) ownOff(); };
          }
          if (path === 'likes') return likesSnap(n, e, liveSnap);
          return liveSnap(n, e);
        }
      };
    }
    /* likes: counts come from the bundle, the listener's own saves come live */
    function likesSnap(n, e, liveSnap) {
      var mine = [], b = null;
      var emitL = function () {
        if (!b) return;
        var out = [], owned = {};
        mine.forEach(function (d) { out.push(fake(d.id, d)); if ((+d.ts || 0) <= bundle.ts) owned[d.tid] = (owned[d.tid] || 0) + 1; });
        Object.keys(b.likes || {}).forEach(function (tid) {
          var c = b.likes[tid], total = Math.max(0, (c[0] || 0) - (owned[tid] || 0)), recent = Math.min(total, c[1] || 0);
          for (var i = 0; i < total; i++) out.push(fake('~' + tid + i, {tid: tid, uid: '~', ts: i < recent ? bundle.ts : 1}));
        });
        n({docs: out, metadata: {fromCache: false}});
      };
      var mineOff = real(K.user) ? F.onSnapshot(F.query(F.collection(fs, 'likes'), F.where('uid', '==', K.user.uid)), function (s) { mine = s.docs.map(function (d) { return Object.assign({id: d.id}, d.data()); }); emitL(); }, function () {}) : null;
      var off = viaBundle(function (bd) { b = bd; emitL(); }, function () { return liveSnap(n, e); });
      return function () { off(); if (mineOff) mineOff(); };
    }
    return {collection: function (p) { return Q(p, [], 0); }, doc: D};
  }

  /* ---------- user ---------- */
  async function makeUser(K) {
    var u = K.user, F = K.F, fs = K.fs;
    var me = {id: null, name: '', avatarUrl: '', canEdit: false, isOwner: false};
    if (real(u)) {
      me.id = u.uid; me.name = u.displayName || (u.email || '').split('@')[0] || 'Listener'; me.avatarUrl = u.photoURL || '';
      me.canEdit = me.isOwner = !!K.admin;
      var pref = F.doc(fs, 'profiles/' + u.uid);
      F.getDoc(pref).then(function (d) {
        var v = d.exists() ? d.data() : null;
        if (!v) window.RR_CRM('listener_signup', {});
        if (!v || v.name !== me.name || v.avatarUrl !== me.avatarUrl) return F.setDoc(pref, {name: me.name, avatarUrl: me.avatarUrl, ts: Date.now()});
      }).catch(function () {});
    }
    var names = {};
    return {
      me: async function () { return me; },
      id: async function () { return me.id; },
      can: async function (what) { return what === 'data.write' ? !!me.id : false; },
      profiles: async function (ids) {
        var out = {};
        await Promise.all(ids.slice(0, 40).map(function (id) {
          if (names[id]) { out[id] = names[id]; return null; }
          return F.getDoc(F.doc(fs, 'profiles/' + id)).then(function (d) { if (d.exists()) { var v = d.data(); out[id] = names[id] = {name: v.name || 'Listener', avatarUrl: v.avatarUrl || ''}; } }).catch(function () {});
        }));
        return out;
      }
    };
  }

  /* ---------- room: who's listening + live reactions ----------
     A listener writes a heartbeat only while tuned in (every 4 minutes); the count is one count query every
     3 minutes. Named listeners are only fetched on the Live room and the Booth. */
  function makeRoom(K) {
    var u = K.user, F = K.F, fs = K.fs; if (!u) return null;
    var mine = {tuned: false}, peersCb = [], timer = 0, beat = 0, count = 0, named = [], wrote = false;
    var pref = F.doc(fs, 'presence/' + u.uid);
    var write = function () {
      if (mine.tuned) { wrote = true; return F.setDoc(pref, {by: real(u) ? u.uid : null, tuned: true, tid: mine.tid || null, ts: Date.now()}).then(function () { refreshCount(); }).catch(function () {}); }
      if (wrote) { wrote = false; return F.deleteDoc(pref).then(function () { refreshCount(); }).catch(function () {}); }
      return Promise.resolve();
    };
    var since = function () { return Date.now() - 9 * 60000; };
    var lastCount = 0, lastNamed = 0;
    function refreshCount(force) {
      if (!visible() && !force) return;
      lastCount = Date.now();
      F.getCountFromServer(F.query(F.collection(fs, 'presence'), F.where('ts', '>', since()))).then(function (s) { count = s.data().count || 0; emit(); }).catch(function () {});
      var r = route();
      if ((r === 'live' || r === 'control') && (force || Date.now() - lastNamed > 150000)) {
        lastNamed = Date.now();
        F.getDocs(F.query(F.collection(fs, 'presence'), F.orderBy('ts', 'desc'), F.limit(40))).then(function (s) { named = s.docs.map(function (d) { var v = d.data(); return {id: d.id, by: v.by || null, tid: v.tid || null, ts: +v.ts || 0}; }).filter(function (p) { return p.ts > since(); }); emit(); }).catch(function () {});
      }
    }
    function emit() {
      var list = [], seen = {};
      named.forEach(function (p) { seen[p.id] = 1; list.push({peer: p.id, by: p.by, isMe: p.id === u.uid, kind: 'viewer', presence: {tuned: true, tid: p.tid, uid: p.by}}); });
      if (mine.tuned && !seen[u.uid]) { seen[u.uid] = 1; list.push({peer: u.uid, by: real(u) ? u.uid : null, isMe: true, kind: 'viewer', presence: {tuned: true, tid: mine.tid || null, uid: real(u) ? u.uid : null}}); }
      for (var i = list.length; i < count; i++) list.push({peer: 'anon' + i, by: null, isMe: false, kind: 'viewer', presence: {tuned: true, tid: null, uid: null}});
      peersCb.forEach(function (f) { try { f({peers: list}); } catch (e) {} });
    }
    setInterval(function () { if (Date.now() - lastCount > 180000) refreshCount(); }, 20000);
    addEventListener('hashchange', function () { var r = route(); if (r === 'live' || r === 'control') refreshCount(true); syncEvents(); });
    document.addEventListener('visibilitychange', function () { if (visible() && Date.now() - lastCount > 60000) refreshCount(); });
    addEventListener('pagehide', function () { if (wrote) F.deleteDoc(pref).catch(function () {}); });
    refreshCount(true);

    /* reactions: only listened to where they show (Listen and the Live room) */
    var evL = {}, evOff = null, t0 = Date.now(), lastEmit = 0;
    function syncEvents() {
      var want = ['listen', 'live'].indexOf(route()) >= 0;
      if (want && !evOff) {
        evOff = F.onSnapshot(F.query(F.collection(fs, 'events'), F.where('ts', '>', Math.max(t0, Date.now() - 60000)), F.orderBy('ts', 'asc'), F.limit(100)), function (s) {
          s.docChanges().forEach(function (c) { if (c.type !== 'added' || c.doc.metadata.hasPendingWrites) return; var v = c.doc.data(); (evL[v.t] || []).forEach(function (f) { f({data: v.d, isMe: v.uid === u.uid}); }); });
        }, function () {});
      } else if (!want && evOff) { evOff(); evOff = null; }
    }
    syncEvents();
    return {
      presence: function (pr) {
        var next = {tuned: !!(pr && pr.tuned), tid: (pr && pr.tid) || null};
        var changed = next.tuned !== mine.tuned || next.tid !== mine.tid; mine = next;
        if (!changed) return Promise.resolve();
        clearTimeout(timer); timer = setTimeout(write, 1500);
        clearInterval(beat); if (mine.tuned) beat = setInterval(write, 240000);
        emit(); return Promise.resolve();
      },
      onPeers: function (f) { peersCb.push(f); emit(); return function () {}; },
      emit: function (t, d) {
        if (Date.now() - lastEmit < 1500) { (evL[t] || []).forEach(function (f) { f({data: d, isMe: true}); }); return Promise.resolve(); }
        lastEmit = Date.now(); (evL[t] || []).forEach(function (f) { f({data: d, isMe: true}); });
        return wrap(F.addDoc(F.collection(fs, 'events'), {t: t, d: d, uid: u.uid, ts: Date.now()}));
      },
      on: function (t, f) { (evL[t] = evL[t] || []).push(f); return function () {}; }
    };
  }

  /* ---------- GoHighLevel connection (Booth only) ---------- */
  var ghl = {token: '', loc: '', folder: ''};
  function ghlFetch(path, opts) {
    if (!ghl.token) return Promise.reject({code: 'ghl_not_connected'});
    opts = opts || {}; var h = Object.assign({Authorization: 'Bearer ' + ghl.token, Version: '2021-07-28', Accept: 'application/json'}, opts.headers || {});
    return fetch(GHL + path, Object.assign({}, opts, {headers: h})).then(function (r) {
      return r.text().then(function (t) { var j = null; try { j = t ? JSON.parse(t) : {}; } catch (e) { j = {raw: t}; } if (!r.ok) throw {code: r.status === 401 || r.status === 403 ? 'ghl_auth' : 'ghl_error', status: r.status, message: (j && (j.message || j.error)) || ('HTTP ' + r.status)}; return j; });
    });
  }
  /* GoHighLevel checks a file's type against its name, and takes some audio labels and not others, so a
     converted song is offered under each label it may accept, in turn. The one that works is remembered. */
  var LABELS = {mp4: [['audio/mp4', 'm4a'], ['video/mp4', 'mp4'], ['audio/x-m4a', 'm4a'], ['audio/aac', 'm4a']], webm: [['audio/webm', 'webm'], ['video/webm', 'webm']],
    mpeg: [['audio/mpeg', 'mp3']], wav: [['audio/wav', 'wav'], ['audio/x-wav', 'wav']]};
  var goodLabel = {};
  async function ghlUpload(blob, name) {
    if (blob.size > MAX_FILE) throw {code: 'too_large'};
    var t = String(blob.type || ''), ext = (name.split('.').pop() || '').toLowerCase();
    var fam = /webm/.test(t) ? 'webm' : /mp4|m4a|aac/.test(t) ? 'mp4' : /mpeg|mp3/.test(t) ? 'mpeg' : /wav/.test(t) ? 'wav' :
      !t && /^(m4a|mp4)$/.test(ext) ? 'mp4' : !t && ext === 'webm' ? 'webm' : !t && ext === 'mp3' ? 'mpeg' : !t && ext === 'wav' ? 'wav' : '';
    var tries = fam ? LABELS[fam].slice() : [[t, name.split('.').pop()]];
    if (goodLabel[fam] != null) tries.unshift(tries.splice(goodLabel[fam], 1)[0]);
    var stem = name.replace(/\.[a-z0-9]+$/i, ''), last = null;
    for (var i = 0; i < tries.length; i++) {
      var lab = tries[i], file = new File([blob], stem + '.' + lab[1], {type: lab[0]});
      var fd = new FormData(); fd.append('file', file, file.name); fd.append('name', file.name);
      if (ghl.folder) fd.append('parentId', ghl.folder);
      try {
        var j = await ghlFetch('/medias/upload-file', {method: 'POST', body: fd});
        var url = j.url || (j.file && j.file.url) || j.fileUrl;
        if (!url) throw {code: 'ghl_error', message: 'No file URL came back'};
        if (fam) goodLabel[fam] = LABELS[fam].findIndex(function (x) { return x[0] === lab[0] && x[1] === lab[1]; });
        return url;
      } catch (e) { last = e; if (!(e && e.code === 'ghl_error' && /type|format|extension|mime/i.test(String(e.message || '')))) throw e; }
    }
    throw last;
  }
  var extOf = function (type) { return /mp4|m4a/.test(type) ? 'm4a' : /webm/.test(type) ? 'webm' : /mpeg|mp3/.test(type) ? 'mp3' : /wav/.test(type) ? 'wav' : /png/.test(type) ? 'png' : /webp/.test(type) ? 'webp' : /jpe?g/.test(type) ? 'jpg' : 'bin'; };

  /* ---------- uploads ---------- */
  async function savePending(K, b, type) {
    var F = K.F, fs = K.fs;
    if (b.size > MAX_FILE) throw {code: 'too_large'};
    var pid = 'p_' + rid(18), bytes = new Uint8Array(await b.arrayBuffer()), n = Math.ceil(bytes.length / CHUNK);
    for (var i = 0; i < n; i++) await wrap(F.setDoc(F.doc(fs, 'media_pending/' + pid + '/c/' + i), {b: F.Bytes.fromUint8Array(bytes.subarray(i * CHUNK, (i + 1) * CHUNK)), owner: K.user.uid}));
    await wrap(F.setDoc(F.doc(fs, 'media_pending/' + pid), {owner: K.user.uid, type: type || b.type || '', size: b.size, n: n, ts: Date.now()}));
    local.set(pid, URL.createObjectURL(b));
    return pid;
  }
  async function loadPending(K, pid) {
    var F = K.F, fs = K.fs;
    var m = await F.getDoc(F.doc(fs, 'media_pending/' + pid)); if (!m.exists()) return null;
    var v = m.data(), parts = [];
    for (var i = 0; i < v.n; i++) { var c = await F.getDoc(F.doc(fs, 'media_pending/' + pid + '/c/' + i)); if (!c.exists()) return null; parts.push(c.data().b.toUint8Array()); }
    return new Blob(parts, {type: v.type || 'application/octet-stream'});
  }
  var promoting = new Map();
  /* move one pending upload to GoHighLevel and point every reference at the new URL */
  function promote(K, pid) {
    if (promoting.has(pid)) return promoting.get(pid);
    var p = (async function () {
      var F = K.F, fs = K.fs;
      var m = await F.getDoc(F.doc(fs, 'media_pending/' + pid));
      if (!m.exists()) { var done = await F.getDoc(F.doc(fs, 'media_moved/' + pid)); return done.exists() ? done.data().url : ''; }
      var v = m.data(); var b = await loadPending(K, pid); if (!b) return '';
      var url = await ghlUpload(b, 'radio-' + pid.slice(2, 10) + '.' + extOf(v.type));
      await F.setDoc(F.doc(fs, 'media_moved/' + pid), {url: url, ts: Date.now()});
      await repoint(K, pid, url, v.owner);
      for (var i = 0; i < v.n; i++) await F.deleteDoc(F.doc(fs, 'media_pending/' + pid + '/c/' + i)).catch(function () {});
      await F.deleteDoc(F.doc(fs, 'media_pending/' + pid)).catch(function () {});
      if (!local.has(pid)) local.set(pid, url);
      poke(); return url;
    })();
    promoting.set(pid, p); p.catch(function () { promoting.delete(pid); });
    return p;
  }
  async function repoint(K, pid, url, owner) {
    var F = K.F, fs = K.fs;
    var fix = function (o) { var ch = false; ['audio', 'art', 'photo'].forEach(function (k) { if (o && o[k] === pid) { o[k] = url; ch = true; } }); return ch; };
    if (owner) {
      var s = await F.getDoc(F.doc(fs, 'subs/' + owner));
      if (s.exists()) { var d = s.data(), items = (d.items || []).map(function (i) { return Object.assign({}, i); }), ch = false; items.forEach(function (i) { if (fix(i)) ch = true; }); if (ch) await F.updateDoc(F.doc(fs, 'subs/' + owner), {items: items}); }
      var a = await F.getDoc(F.doc(fs, 'artists/' + owner));
      if (a.exists()) { var av = a.data(); if (av.photo === pid) await F.updateDoc(F.doc(fs, 'artists/' + owner), {photo: url}); }
    }
    for (var k of ['audio', 'art']) {
      var q = await F.getDocs(F.query(F.collection(fs, 'tracks'), F.where(k, '==', pid)));
      for (var d2 of q.docs) { var up = {}; up[k] = url; await F.updateDoc(d2.ref, up); }
    }
  }
  function makeAssets(K) {
    if (!real(K.user)) return null;
    return {
      upload: async function (b, o) {
        var type = (o && o.type) || b.type || '';
        if (K.admin && ghl.token) return {id: await ghlUpload(b, 'radio-' + rid(8) + '.' + extOf(type)), url: ''};
        if (K.admin && !ghl.token) throw {code: 'ghl_not_connected'};
        return {id: await savePending(K, b, type), url: ''};
      },
      /* turn a pending id into its GoHighLevel URL (Booth only); anything else comes back unchanged */
      resolve: async function (id) {
        if (!/^p_/.test(String(id || ''))) return id;
        if (!K.admin) return id;
        var url = await promote(K, id); if (!url) throw {code: 'media_missing'}; return url;
      }
    };
  }

  /* ---------- Booth workers: GHL token, pending uploads, CRM outbox, catalog bundle ---------- */
  function startBoothWorkers(K) {
    var F = K.F, fs = K.fs;
    var seen = null;
    F.onSnapshot(F.doc(fs, 'secret/ghl'), function (s) {
      var v = s.exists() ? s.data() : {};
      var tok = String(v.token || ''), changed = tok !== seen; seen = tok;
      ghl.token = tok; ghl.loc = String(v.locationId || ''); ghl.folder = String(v.folderId || '');
      SYNC.connected = !!(ghl.token && ghl.loc);
      if (SYNC.connected && changed) { SYNC.lastError = ''; drainOutbox(); drainPending(); }
      poke();
    }, function () {});
    /* pending artist uploads -> GoHighLevel media */
    var pend = [];
    F.onSnapshot(F.query(F.collection(fs, 'media_pending'), F.orderBy('ts', 'asc'), F.limit(30)), function (s) { pend = s.docs.map(function (d) { return d.id; }); SYNC.pending = pend.length; drainPending(); poke(); }, function () {});
    var pendBusy = false;
    async function drainPending() {
      if (pendBusy || !SYNC.connected) return; pendBusy = true;
      try { for (var pid of pend.slice()) { try { await promote(K, pid); SYNC.lastOk = Date.now(); } catch (e) { SYNC.lastError = 'Media: ' + ((e && e.message) || (e && e.code) || 'upload failed'); console.warn('[rr] promote', pid, e); } } }
      finally { pendBusy = false; poke(); }
    }
    /* CRM outbox -> GoHighLevel contacts */
    var box = [];
    F.onSnapshot(F.query(F.collection(fs, 'outbox'), F.orderBy('ts', 'asc'), F.limit(25)), function (s) { box = s.docs.map(function (d) { return {ref: d.ref, v: d.data()}; }); SYNC.outbox = box.length; drainOutbox(); poke(); }, function () {});
    /* Events that arrive while a drain is running are picked up by a rerun right after it, never left waiting */
    var boxBusy = false, boxAgain = false, boxDone = {};
    async function drainOutbox() {
      if (!SYNC.connected) return;
      if (boxBusy) { boxAgain = true; return; }
      boxBusy = true;
      var authStop = false;
      try {
        do {
          boxAgain = false;
          for (var it of box.slice()) {
            var id = it.ref.id;
            if (boxDone[id] || (it.v.tries || 0) >= 5) continue;
            try { await sendToCrm(it.v); boxDone[id] = 1; await F.deleteDoc(it.ref); SYNC.lastOk = Date.now(); }
            catch (e) { SYNC.lastError = 'CRM: ' + ((e && e.message) || (e && e.code) || 'failed'); await F.updateDoc(it.ref, {tries: (it.v.tries || 0) + 1, err: String((e && e.message) || (e && e.code) || '').slice(0, 300)}).catch(function () {}); if (e && e.code === 'ghl_auth') { authStop = true; break; } }
          }
        } while (boxAgain && !authStop);
      } finally { boxBusy = false; poke(); }
    }
    /* Sticky tags describe the contact; event tags start GoHighLevel workflows ("Contact Tag added"). An event tag
       is removed and added again every time, so a second approval or a second license still starts the workflow.
       Tags go through the add-tags endpoint, never the upsert body, so a contact's other tags are never replaced. */
    var TAGS = {listener_signup: ['radio', 'radio-listener'], artist_profile: ['radio', 'radio-artist'], artist_updated: ['radio', 'radio-artist'], song_submitted: ['radio', 'radio-artist'], song_decision: ['radio', 'radio-artist'],
      license_signed: ['radio', 'radio-artist'], license_revoked: ['radio', 'radio-artist'], license_guardian: ['radio', 'radio-guardian']};
    var LABEL = {listener_signup: 'Signed up on Restoration Radio', artist_profile: 'Created a Restoration Radio artist profile', artist_updated: 'Updated their Restoration Radio artist profile', song_submitted: 'Submitted a song to Restoration Radio', song_decision: 'Restoration Radio decision on a submitted song',
      license_signed: 'Signed the Restoration Radio Artist Direct License', license_revoked: 'Took a song down and ended its Restoration Radio license', license_guardian: 'Parent or guardian copy of a Restoration Radio artist license'};
    /* GoHighLevel contact custom fields the emails merge in, e.g. {{contact.radio_song_title}} */
    var FIELDS = {song_title: 'radio_song_title', artist_name: 'radio_artist_name', decision: 'radio_decision', note: 'radio_station_note', license_id: 'radio_license_id', license_summary: 'radio_license_summary'};
    function eventTags(v, d) {
      switch (v.kind) {
        case 'song_submitted': return ['radio-submitted'];
        case 'song_decision': return [/approved/i.test(d.decision || '') ? 'radio-approved' : /changes/i.test(d.decision || '') ? 'radio-changes-requested' : 'radio-not-selected'];
        case 'license_signed': return ['radio-license-signed'];
        case 'license_revoked': return ['radio-license-revoked'];
        case 'license_guardian': return ['radio-guardian-copy'];
        default: return [];
      }
    }
    var json = function (m, b) { return {method: m, headers: {'Content-Type': 'application/json'}, body: JSON.stringify(b)}; };
    var cfVals = function (r) { return ((r && r.contact && r.contact.customFields) || []).map(function (f) { return String(f.value != null ? f.value : f.fieldValue != null ? f.fieldValue : f.field_value || ''); }); };
    async function upsert(body, cf) {
      if (!cf.length) return ghlFetch('/contacts/upsert', json('POST', body));
      /* custom fields are addressed by key; GoHighLevel accounts differ on the "contact." prefix, so learn which works once */
      var modes = ghl.cfMode != null ? [ghl.cfMode] : ['', 'contact.'], last = null;
      for (var m of modes) {
        try {
          var r = await ghlFetch('/contacts/upsert', json('POST', Object.assign({}, body, {customFields: cf.map(function (x) { return {key: m + x[0], field_value: x[1], fieldValue: x[1]}; })})));
          last = r; var got = cfVals(r);
          if (cf.some(function (x) { return got.indexOf(x[1]) >= 0; })) { ghl.cfMode = m; return r; }
        } catch (e) { if (e && e.code === 'ghl_auth') throw e; }
      }
      if (!ghl.cfWarned) { ghl.cfWarned = true; console.warn('[rr] GoHighLevel custom fields not found: create them (see docs/GHL-SETUP.md)'); }
      return last || ghlFetch('/contacts/upsert', json('POST', body));
    }
    var lastSent = {};
    async function sendToCrm(v) {
      var d = v.data || {}, base = (TAGS[v.kind] || ['radio']).slice(), evt = eventTags(v, d);
      if (v.kind === 'license_signed') { if (d.under_18 === 'yes') base.push('radio-minor-guardian'); if (d.label_interest === 'yes') base.push('radio-label-interest'); if (d.needs_pro_coverage === 'yes') base.push('radio-needs-pro'); }
      /* give a workflow time to send one email before the same contact's fields change again */
      var gap = Date.now() - (lastSent[v.email] || 0); if (evt.length && gap < 20000) await new Promise(function (r) { setTimeout(r, 20000 - gap); });
      var nm = String(v.name || '').trim(), sp = nm.split(/\s+/);
      var body = {locationId: ghl.loc, email: v.email, source: 'Restoration Radio'};
      if (nm) { body.name = nm; body.firstName = sp[0]; if (sp.length > 1) body.lastName = sp.slice(1).join(' '); }
      if (v.kind === 'artist_profile' || v.kind === 'artist_updated') { if (d.city) body.city = d.city; if (d.website) body.website = d.website; }
      var cf = Object.keys(FIELDS).filter(function (k) { return d[k] != null && d[k] !== ''; }).map(function (k) { return [FIELDS[k], String(d[k])]; });
      if (v.kind === 'song_decision' && !d.note) cf.push([FIELDS.note, '']);
      var r = await upsert(body, cf);
      var cid = (r.contact && r.contact.id) || r.id; if (!cid) throw {code: 'ghl_error', message: 'No contact id came back'};
      if (evt.length) await ghlFetch('/contacts/' + cid + '/tags', json('DELETE', {tags: evt})).catch(function () {});
      await ghlFetch('/contacts/' + cid + '/tags', json('POST', {tags: base.concat(evt)}));
      if (evt.length) lastSent[v.email] = Date.now();
      var lines = [LABEL[v.kind] || v.kind]; Object.keys(d).forEach(function (k) { if (k !== 'email' && k !== 'full_name' && k !== 'license_summary') lines.push(k.replace(/_/g, ' ') + ': ' + d[k]); });
      if (d.license_summary) lines.push('', d.license_summary);
      lines.push('When: ' + new Date(v.ts || Date.now()).toLocaleString('en-US', {timeZone: 'America/New_York'}) + ' ET');
      if (v.kind !== 'listener_signup') await ghlFetch('/contacts/' + cid + '/notes', json('POST', {body: lines.join('\n')}));
    }
    /* the public catalog bundle */
    var src = {tracks: null, artists: null, shows: null, content: null, config: null, likes: null}, pubTimer = 0, lastHash = '';
    var rowsOf = function (s) { return s.docs.map(function (d) { return Object.assign({id: d.id}, d.data()); }); };
    var sched = function () { clearTimeout(pubTimer); pubTimer = setTimeout(publish, 4000); };
    F.onSnapshot(F.collection(fs, 'tracks'), function (s) { src.tracks = rowsOf(s); sched(); }, function () {});
    F.onSnapshot(F.collection(fs, 'artists'), function (s) { src.artists = rowsOf(s); sched(); }, function () {});
    F.onSnapshot(F.collection(fs, 'shows'), function (s) { src.shows = rowsOf(s); sched(); }, function () {});
    F.onSnapshot(F.query(F.collection(fs, 'content'), F.orderBy('ts', 'desc'), F.limit(200)), function (s) { src.content = rowsOf(s); sched(); }, function () {});
    F.onSnapshot(F.doc(fs, 'station/config'), function (s) { src.config = s.exists() ? s.data() : {}; sched(); }, function () {});
    F.onSnapshot(F.query(F.collection(fs, 'likes'), F.limit(10000)), function (s) { src.likes = rowsOf(s); sched(); }, function () {});
    var prevN = 0;
    async function publish() {
      for (var k in src) if (src[k] === null) return;
      var since = Date.now() - 30 * 864e5, likes = {};
      src.likes.forEach(function (l) { var c = likes[l.tid] = likes[l.tid] || [0, 0]; c[0]++; if ((+l.ts || 0) >= since) c[1]++; });
      var data = {tracks: src.tracks, artists: src.artists, shows: src.shows, content: src.content, config: src.config, likes: likes};
      var json = JSON.stringify(data), h = hashStr(json);
      if (h === lastHash) return;
      try { var cur = await F.getDoc(F.doc(fs, 'pub/meta')); if (cur.exists() && cur.data().h === h) { lastHash = h; prevN = cur.data().n || 0; return; } if (cur.exists()) prevN = Math.max(prevN, cur.data().n || 0); } catch (e) {}
      var bytes = new TextEncoder().encode(json), n = Math.max(1, Math.ceil(bytes.length / CHUNK)), v = rid(8), ts = Date.now();
      var batch = F.writeBatch(fs);
      for (var i = 0; i < n; i++) batch.set(F.doc(fs, 'pub/c' + i), {b: F.Bytes.fromUint8Array(bytes.subarray(i * CHUNK, (i + 1) * CHUNK)), v: v});
      for (var j = n; j < prevN; j++) batch.delete(F.doc(fs, 'pub/c' + j));
      batch.set(F.doc(fs, 'pub/meta'), {n: n, v: v, h: h, ts: ts, size: bytes.length});
      try { await batch.commit(); lastHash = h; prevN = n; SYNC.published = ts; poke(); } catch (e) { console.warn('[rr] publish', e && e.code); SYNC.lastError = 'Catalog: ' + ((e && e.code) || 'publish failed'); }
    }
  }

  /* ---------- the station voice ---------- */
  var tts = !('speechSynthesis' in window) ? null : {
    speak: function (text) {
      return new Promise(function (res) {
        try {
          var s = new SpeechSynthesisUtterance(String(text || '').slice(0, 1200));
          var vs = speechSynthesis.getVoices().filter(function (v) { return /^en(-|_)US/i.test(v.lang); });
          var pick = vs.find(function (v) { return /natural|neural|samantha|google us/i.test(v.name); }) || vs[0];
          if (pick) s.voice = pick; s.rate = 1; s.pitch = 1;
          var done = false; var fin = function () { if (!done) { done = true; res(); } };
          s.onend = fin; s.onerror = fin; setTimeout(fin, 60000);
          speechSynthesis.speak(s);
        } catch (e) { res(); }
      });
    },
    stop: function () { try { speechSynthesis.cancel(); } catch (e) {} }
  };

  var caps = null;
  var getCaps = function () {
    if (!caps) caps = ready.then(async function (K) {
      return {db: makeDb(K), user: await makeUser(K), room: makeRoom(K), assets: makeAssets(K), tts: tts, sample: null};
    });
    return caps;
  };

  window.claude = {
    use: function (name) { return getCaps().then(function (c) { return c[name] == null ? null : c[name]; }); },
    signIn: async function () {
      var K = await ready; var p = new K.Au.GoogleAuthProvider(); p.setCustomParameters({prompt: 'select_account'});
      try { await K.Au.signInWithPopup(K.auth, p); location.reload(); }
      catch (e) {
        var c = e && e.code || '';
        if (/popup-blocked|operation-not-supported/.test(c)) return K.Au.signInWithRedirect(K.auth, p);
        if (/popup-closed|cancelled-popup/.test(c)) throw {code: 'cancelled'};
        throw norm(e);
      }
    },
    signOut: async function () { var K = await ready; await K.Au.signOut(K.auth); location.reload(); },
    /* Booth: save the GoHighLevel connection (Firestore secret/ghl, readable only by the Booth team) */
    ghlConnect: async function (token, locationId) {
      var K = await ready; if (!K.admin) throw {code: 'permission_denied'};
      var prev = ghl.token, prevLoc = ghl.loc; ghl.token = String(token || '').trim(); ghl.loc = String(locationId || '').trim();
      try {
        await ghlFetch('/contacts/?locationId=' + encodeURIComponent(ghl.loc) + '&limit=1');
        var folder = '';
        try { var f = await ghlFetch('/medias/folder', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({altId: ghl.loc, altType: 'location', name: 'Restoration Radio'})}); folder = f._id || f.id || (f.folder && (f.folder._id || f.folder.id)) || ''; } catch (e) {}
        await wrap(K.F.setDoc(K.F.doc(K.fs, 'secret/ghl'), {token: ghl.token, locationId: ghl.loc, folderId: folder, ts: Date.now()}));
        return true;
      } catch (e) { ghl.token = prev; ghl.loc = prevLoc; throw e; }
    }
  };
  /* test hook: only exists when pointed at the local Firebase emulator */
  if (emu) window.claude.__testSignIn = async function (email, name) {
    var K = await ready; var pw = 'test-pass-123';
    try { await K.Au.signInWithEmailAndPassword(K.auth, email, pw); }
    catch (e) { var c = await K.Au.createUserWithEmailAndPassword(K.auth, email, pw); await K.Au.updateProfile(c.user, {displayName: name}); }
    location.reload();
  };
})();
