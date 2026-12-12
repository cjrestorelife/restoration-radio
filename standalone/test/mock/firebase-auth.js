// Auth mock: the test sets sessionStorage.mockIdentity = JSON {uid,email,displayName} before load; otherwise anonymous.
export const browserLocalPersistence = {};
export function getAuth() { return {currentUser: null}; }
export async function setPersistence() {}
export async function getRedirectResult() { return null; }
export function connectAuthEmulator() {}
const ident = () => { try { return JSON.parse(sessionStorage.getItem('mockIdentity') || 'null'); } catch { return null; } };
export function onAuthStateChanged(auth, cb) { const i = ident(); setTimeout(() => cb(i ? {uid: i.uid, email: i.email, displayName: i.displayName, photoURL: '', isAnonymous: false} : null), 5); return () => {}; }
export async function signInAnonymously() { let id = sessionStorage.getItem('anonId'); if (!id) { id = 'anon-' + Math.random().toString(36).slice(2, 10); sessionStorage.setItem('anonId', id); } return {user: {uid: id, isAnonymous: true}}; }
export class GoogleAuthProvider { setCustomParameters() {} }
export async function signInWithPopup() { const e = new Error('popup'); e.code = 'auth/popup-closed-by-user'; throw e; }
export async function signInWithRedirect() {}
export async function signOut() { sessionStorage.removeItem('mockIdentity'); }
