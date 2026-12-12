/* Restoration Radio: standalone platform layer.
   Gives the app the same window.claude interface it has inside Claude, backed by Google Firebase:
   Firestore (data + live sync), Firebase Auth (Google sign-in; anonymous for listeners),
   Cloud Storage (songs and artwork) and the browser's speech voice for mic breaks.
   Configure with window.RR_CONFIG = {firebase:{apiKey, authDomain, projectId, storageBucket, appId}, ghlWebhook:'https://...'}.
   ghlWebhook (optional) is a GoHighLevel workflow "Inbound Webhook" URL: sign-ups, artist profiles, song submissions
   and the station's decisions are sent there so they land in the GoHighLevel CRM as contacts. */
(function () {
  'use strict';
  var FB = 'https://www.gstatic.com/firebasejs/12.19.0/';
  var cfg = window.RR_CONFIG || {};
  var fc = cfg.firebase || {};
  var bucket = fc.storageBucket || '';
  var emu = cfg.emulator || null;
  var media = emu ? 'http://' + emu.storage + '/v0/b/' : 'https://firebasestorage.googleapis.com/v0/b/';
  window.RR_MEDIA_URL = function (id) { return media + encodeURIComponent(bucket) + '/o/media%2F' + encodeURIComponent(id) + '?alt=media'; };

  /* ---------- GoHighLevel CRM hook ---------- */
  var hook = /^https:\/\/[^\s]+$/.test(String(cfg.ghlWebhook || '')) ? String(cfg.ghlWebhook) : '';
  var acct = {email: '', name: ''};
  window.RR_CRM = function (kind, data) {
    if (!hook) return;
    var body = new URLSearchParams();
    body.set('event', String(kind)); body.set('source', 'Restoration Radio'); body.set('page', location.href.split('#')[0]);
    if (kind !== 'song_decision') { body.set('email', acct.email); body.set('full_name', acct.name); }
    Object.keys(data || {}).forEach(function (k) { var v = data[k]; if (v !== undefined && v !== null && v !== '') body.set(k, String(v).slice(0, 1000)); });
    if (!body.get('email')) return; /* a contact needs an email */
    /* form-encoded + no-cors: a plain cross-site POST the browser allows without a preflight */
    try { fetch(hook, {method: 'POST', mode: 'no-cors', keepalive: true, body: body}).catch(function () {}); } catch (e) {}
  };
  window.RR_CRM.email = ''; window.RR_CRM.on = !!hook;

  var norm = function (e) { if (e && typeof e.code === 'string') { var c = e.code.replace(/^(firestore|storage|auth)\//, '').replace(/-/g, '_'); if (c === 'unauthorized' || c === 'unauthenticated') c = 'permission_denied'; return {code: c, message: e.message}; } return e; };
  var wrap = function (p) { return Promise.resolve(p).catch(function (e) { throw norm(e); }); };

  var ready = (async function () {
    if (!fc.projectId) throw new Error('RR_CONFIG.firebase is missing');
    var m = await Promise.all(['firebase-app.js', 'firebase-auth.js', 'firebase-firestore.js', 'firebase-storage.js'].map(function (f) { return import(FB + f); }));
    var A = m[0], Au = m[1], F = m[2], St = m[3];
    var app = A.initializeApp(fc);
    var auth = Au.getAuth(app);
    var fs = F.initializeFirestore(app, {ignoreUndefinedProperties: true, localCache: F.memoryLocalCache()});
    var st = St.getStorage(app);
    if (emu) { Au.connectAuthEmulator(auth, 'http://' + emu.auth, {disableWarnings: true}); F.connectFirestoreEmulator(fs, emu.firestore.split(':')[0], +emu.firestore.split(':')[1]); St.connectStorageEmulator(st, emu.storage.split(':')[0], +emu.storage.split(':')[1]); }
    await Au.setPersistence(auth, Au.browserLocalPersistence).catch(function () {});
    var user = await new Promise(function (res) { var off = Au.onAuthStateChanged(auth, function (u) { off(); res(u); }); });
    if (!user) { try { user = (await Au.signInAnonymously(auth)).user; } catch (e) { user = null; } }
    return {A: A, Au: Au, F: F, St: St, auth: auth, fs: fs, st: st, user: user};
  })();
  ready.catch(function (e) { console.warn('[rr] platform', e && e.message); });

  var real = function (u) { return !!u && !u.isAnonymous; };

  /* ---------- db: the same small API the app uses inside Claude ---------- */
  function makeDb(K) {
    var F = K.F, fs = K.fs;
    var wDoc = function (d) { return {id: d.id, exists: d.exists(), data: function () { return d.data(); }, metadata: {fromCache: d.metadata.fromCache}}; };
    var wQ = function (s) { return {docs: s.docs.map(wDoc), metadata: {fromCache: s.metadata.fromCache}}; };
    function D(p) {
      var r = function () { return F.doc(fs, p); };
      return {
        get: function () { return wrap(F.getDoc(r()).then(wDoc)); },
        set: function (v) { return wrap(F.setDoc(r(), v)); },
        update: function (v) { return wrap(F.updateDoc(r(), v)); },
        delete: function () { return wrap(F.deleteDoc(r())); },
        onSnapshot: function (n, e) { return F.onSnapshot(r(), function (s) { n(wDoc(s)); }, function (x) { e && e(norm(x)); }); }
      };
    }
    function Q(path, cons) {
      var q = function () { return cons.length ? F.query.apply(null, [F.collection(fs, path)].concat(cons)) : F.collection(fs, path); };
      return {
        where: function (a, o, v) { return Q(path, cons.concat([F.where(a, o, v)])); },
        orderBy: function (f, d) { return Q(path, cons.concat([F.orderBy(f, d || 'asc')])); },
        limit: function (n) { return Q(path, cons.concat([F.limit(n)])); },
        doc: function (id) { return D(path + '/' + id); },
        get: function () { return wrap(F.getDocs(q()).then(wQ)); },
        onSnapshot: function (n, e) { return F.onSnapshot(q(), function (s) { n(wQ(s)); }, function (x) { e && e(norm(x)); }); }
      };
    }
    return {collection: function (p) { return Q(p, []); }, doc: D};
  }

  /* ---------- user ---------- */
  async function makeUser(K) {
    var u = K.user, F = K.F, fs = K.fs;
    var me = {id: null, name: '', avatarUrl: '', canEdit: false, isOwner: false};
    if (real(u)) {
      me.id = u.uid; me.name = u.displayName || (u.email || '').split('@')[0] || 'Listener'; me.avatarUrl = u.photoURL || '';
      try { var a = await F.getDoc(F.doc(fs, 'admins/' + String(u.email || '').toLowerCase())); me.canEdit = me.isOwner = a.exists(); } catch (e) {}
      acct.email = String(u.email || '').toLowerCase(); acct.name = me.name; if (hook) window.RR_CRM.email = acct.email;
      var pref = F.doc(fs, 'profiles/' + u.uid);
      F.getDoc(pref).then(function (d) { if (!d.exists()) window.RR_CRM('listener_signup', {}); }).catch(function () {})
        .then(function () { return F.setDoc(pref, {name: me.name, avatarUrl: me.avatarUrl, ts: Date.now()}); }).catch(function () {});
    }
    return {
      me: async function () { return me; },
      id: async function () { return me.id; },
      can: async function (what) { return what === 'data.write' ? !!me.id : false; },
      profiles: async function (ids) {
        var out = {};
        await Promise.all(ids.slice(0, 60).map(function (id) { return F.getDoc(F.doc(fs, 'profiles/' + id)).then(function (d) { if (d.exists()) { var v = d.data(); out[id] = {name: v.name || 'Listener', avatarUrl: v.avatarUrl || ''}; } }).catch(function () {}); }));
        return out;
      }
    };
  }

  /* ---------- room: who's listening + live reactions ---------- */
  function makeRoom(K) {
    var u = K.user, F = K.F, fs = K.fs; if (!u) return null;
    var mine = null, peersCb = [], timer = 0, last = [], t0 = Date.now();
    var push = function () { if (!mine) return; F.setDoc(F.doc(fs, 'presence/' + u.uid), {by: real(u) ? u.uid : null, tuned: !!mine.tuned, tid: mine.tid || null, ts: Date.now()}).catch(function () {}); };
    var emit = function () { var now = Date.now(); var list = last.filter(function (p) { return now - p.ts < 90000; }).map(function (p) { return {peer: p.id, by: p.by || null, isMe: p.id === u.uid, kind: 'viewer', presence: {tuned: p.tuned, tid: p.tid, uid: p.by || null}}; }); peersCb.forEach(function (f) { f({peers: list}); }); };
    F.onSnapshot(F.query(F.collection(fs, 'presence'), F.orderBy('ts', 'desc'), F.limit(500)), function (s) { last = s.docs.map(function (d) { var v = d.data(); return {id: d.id, by: v.by, tuned: v.tuned, tid: v.tid, ts: +v.ts || 0}; }); emit(); }, function () {});
    setInterval(function () { push(); emit(); }, 30000);
    addEventListener('pagehide', function () { F.deleteDoc(F.doc(fs, 'presence/' + u.uid)).catch(function () {}); });
    var evL = {};
    F.onSnapshot(F.query(F.collection(fs, 'events'), F.where('ts', '>', t0), F.orderBy('ts', 'asc'), F.limit(200)), function (s) {
      s.docChanges().forEach(function (c) { if (c.type !== 'added') return; var v = c.doc.data(); (evL[v.t] || []).forEach(function (f) { f({data: v.d, isMe: v.uid === u.uid}); }); });
    }, function () {});
    return {
      presence: function (pr) { mine = pr || {}; clearTimeout(timer); timer = setTimeout(push, 300); return Promise.resolve(); },
      onPeers: function (f) { peersCb.push(f); emit(); return function () {}; },
      emit: function (t, d) { return wrap(F.addDoc(F.collection(fs, 'events'), {t: t, d: d, uid: u.uid, ts: Date.now()})); },
      on: function (t, f) { (evL[t] = evL[t] || []).push(f); return function () {}; }
    };
  }

  /* ---------- uploads ---------- */
  function makeAssets(K) {
    if (!real(K.user)) return null;
    return {upload: async function (b, o) {
      var id = Array.from(crypto.getRandomValues(new Uint8Array(15)), function (x) { return 'abcdefghijklmnopqrstuvwxyz0123456789'[x % 36]; }).join('');
      if (b.size > 40 * 1048576) throw {code: 'too_large'};
      await wrap(K.St.uploadBytes(K.St.ref(K.st, 'media/' + id), b, {contentType: (o && o.type) || b.type, cacheControl: 'public, max-age=31536000, immutable'}));
      return {id: id, url: window.RR_MEDIA_URL(id)};
    }};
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
    signOut: async function () { var K = await ready; await K.Au.signOut(K.auth); location.reload(); }
  };
  /* test hook: only exists when pointed at the local Firebase emulator */
  if (emu) window.claude.__testSignIn = async function (email, name) {
    var K = await ready; var pw = 'test-pass-123';
    try { await K.Au.signInWithEmailAndPassword(K.auth, email, pw); }
    catch (e) { var c = await K.Au.createUserWithEmailAndPassword(K.auth, email, pw); await K.Au.updateProfile(c.user, {displayName: name}); }
    location.reload();
  };
})();
