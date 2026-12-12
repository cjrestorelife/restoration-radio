// Builds the standalone Restoration Radio bundle for radio.restorationrecords.net (GoHighLevel).
// Output in dist/: rr.js (page shell + Firebase platform layer + app), rr.css, index.html (full page), ghl-snippet.html.
// Run: node build.js
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..'), OUT = path.join(__dirname, 'dist');
fs.mkdirSync(OUT, {recursive: true});
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const body = html.slice(html.indexOf('<body>') + 6, html.indexOf('<script src="app.js">')).trim();
const app = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
const platform = fs.readFileSync(path.join(__dirname, 'rr-platform.js'), 'utf8');
const pkg = {version: process.env.RR_VERSION || '1.0.0'};
// The GHL snippet pins the app to an exact commit (jsDelivr serves gh/<owner>/<repo>@<commit>), so a later
// change never reaches listeners until the snippet is updated. Defaults to the current commit.
let REF = process.env.RR_REF || '';
if (!REF) { try { REF = require('child_process').execSync('git rev-parse HEAD', {cwd: __dirname}).toString().trim(); } catch (e) { REF = 'v' + pkg.version; } }

const shell = `/* Restoration Radio ${pkg.version} · radio.restorationrecords.net · a DBA of Restoration Media Group */
(function () {
  'use strict';
  if (window.__rrLoaded) return; window.__rrLoaded = true;
  var me = document.currentScript || [].slice.call(document.scripts).reverse().find(function (s) { return /[/]rr[.]js([?]|$)/.test(s.src); }), base = window.RR_BASE || (me && me.src ? me.src.replace(/[^/?#]*([?#].*)?$/, '') : '');
  var SHELL = ${JSON.stringify(body)};
  function head(tag, attrs) { var e = document.createElement(tag); for (var k in attrs) e.setAttribute(k, attrs[k]); document.head.appendChild(e); return e; }
  function mount() {
    document.documentElement.classList.add('rr-on');
    if (!document.querySelector('meta[name=viewport]')) head('meta', {name: 'viewport', content: 'width=device-width,initial-scale=1,viewport-fit=cover'});
    head('meta', {name: 'theme-color', content: '#0a0a0b'});
    head('link', {rel: 'preconnect', href: 'https://fonts.googleapis.com'});
    head('link', {rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,300..900&family=IBM+Plex+Mono:wght@400;500;600&display=swap'});
    if (!document.querySelector('link[data-rr-css]')) head('link', {rel: 'stylesheet', href: base + 'rr.css', 'data-rr-css': '1'});
    if (!document.title || /untitled|home/i.test(document.title)) document.title = 'Restoration Radio';
    var t = document.createElement('div'); t.innerHTML = SHELL;
    while (t.firstChild) { var n = t.firstChild; if (n.nodeType === 1) n.classList.add('rr-keep'); document.body.appendChild(n); }
    startApp();
  }
  function startApp() {
${platform}
${app}
  }
  if (document.body) mount(); else document.addEventListener('DOMContentLoaded', mount);
})();
`;
// Write every non-ASCII character as an escape so the bundle reads correctly even on pages without a UTF-8 charset.
const asciiJs = t => t.replace(/[^\x00-\x7f]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
const asciiCss = t => t.replace(/[^\x00-\x7f]/g, c => '\\' + c.charCodeAt(0).toString(16) + ' ');
fs.writeFileSync(path.join(OUT, 'rr.js'), asciiJs(shell));
// When hosted inside a GoHighLevel page, hide the builder's own wrappers and let the station fill the screen.
const css = fs.readFileSync(path.join(ROOT, 'app.css'), 'utf8') + `
/* standalone host */
html.rr-on,html.rr-on body{margin:0!important;padding:0!important;background:#0a0a0b!important;overflow-x:hidden}
html.rr-on body>:not(.rr-keep):not(script):not(style):not(link){display:none!important}
html.rr-on .rr-keep *,html.rr-on .rr-keep *::before,html.rr-on .rr-keep *::after{box-sizing:border-box}
`;
fs.writeFileSync(path.join(OUT, 'rr.css'), asciiCss(css));
const cfgTpl = `<script>
  window.RR_CONFIG = {
    firebase: {
      apiKey: "PASTE_API_KEY",
      authDomain: "PASTE_PROJECT_ID.firebaseapp.com",
      projectId: "PASTE_PROJECT_ID",
      storageBucket: "PASTE_PROJECT_ID.firebasestorage.app",
      appId: "PASTE_APP_ID"
    },
    // Optional: your GoHighLevel workflow "Inbound Webhook" URL. Leave "" to turn the CRM link off.
    ghlWebhook: ""
  };
</script>`;
fs.writeFileSync(path.join(OUT, 'ghl-snippet.html'), `<!-- Restoration Radio: paste this whole block into ONE "Custom Code" element on a blank GoHighLevel page. -->
${cfgTpl}
<script src="https://cdn.jsdelivr.net/gh/cjrestorelife/restoration-radio@${REF}/standalone/dist/rr.js"></script>
`);
fs.writeFileSync(path.join(OUT, 'index.html'), `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>Restoration Radio</title>
<meta name="description" content="Restoration Radio: 24/7 Kingdom radio from Atlanta. For the people, by the people.">
</head><body>
${cfgTpl}
<script src="rr.js"></script>
</body></html>
`);
// Copy for Firebase Hosting (the no-GitHub option): firebase deploy --only hosting serves rr.js and rr.css from https://<project>.web.app/
const PUB = path.join(__dirname, 'firebase', 'public'); fs.mkdirSync(PUB, {recursive: true});
for (const f of ['rr.js', 'rr.css']) fs.copyFileSync(path.join(OUT, f), path.join(PUB, f));
fs.writeFileSync(path.join(OUT, 'ghl-snippet-firebase-hosting.html'), fs.readFileSync(path.join(OUT, 'ghl-snippet.html'), 'utf8').replace(/<script src="https:\/\/cdn[^"]+"><\/script>/, '<script src="https://PASTE_PROJECT_ID.web.app/rr.js?v=' + pkg.version + '"></script>'));
console.log('built', Object.fromEntries(fs.readdirSync(OUT).map(f => [f, fs.statSync(path.join(OUT, f)).size])));
