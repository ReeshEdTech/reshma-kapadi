/* Sign-in for the My Records page.
   GitHub is the real lock: nothing can be read from the private repository or changed on the website without the owner's GitHub key.
   The key is stored on this device only, encrypted with the login name and password (PBKDF2 + AES-GCM). It never goes to the website. */
(() => {
'use strict';
const REPOS = { owner: 'ReeshEdTech', records: 'reshma-kapadi-records', site: 'reshma-kapadi' };
const SLOT = 'my-records-login', OPEN = 'my-records-open', ROUNDS = 600000;
const NEW_KEY = `https://github.com/settings/personal-access-tokens/new?name=My+Records+page&description=Lets+my+website+page+save+my+records&target_name=${REPOS.owner}&expires_in=365&contents=write`;
const $ = id => document.getElementById(id), gate = $('gate');
const enc = new TextEncoder(), b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))), un64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

if (window.top !== window.self) { gate.textContent = 'Open this page directly, not inside another site.'; return; }
if (!window.crypto?.subtle) { gate.textContent = 'This browser is too old for a safe sign-in. Please use a current Chrome, Edge or Safari.'; return; }

async function lock(login, password, salt) {
  const k = await crypto.subtle.importKey('raw', enc.encode(`${login.trim().toLowerCase()}\n${password}`), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ROUNDS }, k, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
const saved = () => { try { return JSON.parse(localStorage.getItem(SLOT)); } catch { return null; } };

const requester = key => async (method, path, body) => {
  let r;
  try {
    r = await fetch('https://api.github.com' + path, { method, cache: 'no-store', body: body && JSON.stringify(body),
      headers: { Authorization: `Bearer ${key}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' } });
  } catch { throw new Error('there is no internet connection'); }
  if (r.ok) return r.json();
  const why = r.status === 401 ? 'your GitHub key has expired or was removed. Sign out, then choose “use a new GitHub key”'
    : (r.status === 403 && r.headers.get('x-ratelimit-remaining') === '0') || r.status === 429 ? 'GitHub is busy. Wait a few minutes and try again'
    : r.status === 403 || r.status === 404 ? 'your GitHub key is not allowed to do this. It needs both repositories, with Contents set to Read and write'
    : `GitHub did not accept it (${r.status})`;
  throw Object.assign(new Error(why), { status: r.status });
};
const store = key => window.RecordsGitHub(requester(key), REPOS);

async function open(key) {
  gate.hidden = true; $('signOut').hidden = false;
  window.mountRecords($('app'), { store: store(key) });
}
const field = (id, label, type, extra) => `<label class="fld"><span>${label}</span><input id="${id}" type="${type}" required ${extra}></label>`;
function show(html, submit) {
  gate.hidden = false;
  gate.innerHTML = `<form class="gate" novalidate>${html}<p class="err" role="alert" hidden></p></form>`;
  const form = gate.querySelector('form'), err = form.querySelector('.err'), go = form.querySelector('[type=submit]'), text = go.textContent;
  form.addEventListener('submit', async e => {
    e.preventDefault(); err.hidden = true; go.disabled = true; go.textContent = 'Please wait…';
    try { await submit(id => $(id).value); } catch (x) { err.textContent = x.message; err.hidden = false; go.disabled = false; go.textContent = text; }
  });
  form.querySelector('input').focus();
}

function signIn() {
  show(`<h2>Sign in</h2><p>Only you can add or change records.</p>
    ${field('login', 'Login name', 'text', 'autocomplete="username" autocapitalize="none" spellcheck="false"')}${field('pass', 'Password', 'password', 'autocomplete="current-password"')}
    <button type="submit" class="sbtn pri">Sign in</button>
    <button type="button" class="link" id="again">Forgot password, or use a new GitHub key</button>`, async v => {
    const s = saved();
    let key;
    try { key = new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: un64(s.iv) }, await lock(v('login'), v('pass'), un64(s.salt)), un64(s.data))); }
    catch { throw new Error('The login name or password is wrong.'); }
    try { sessionStorage.setItem(OPEN, key); } catch { /* a refresh will ask for the password again */ }
    await open(key);
  });
  $('again').addEventListener('click', setUp);
}

function setUp() {
  show(`<h2>Set up this device</h2><p>You do this once on each computer or phone. After that, you only need your login name and password.</p>
    <ol><li><a href="${NEW_KEY}" target="_blank" rel="noopener noreferrer">Create your GitHub key</a> (sign in to GitHub if it asks).</li>
    <li>Under <b>Repository access</b>, choose <b>Only select repositories</b> and pick <b>${REPOS.records}</b> and <b>${REPOS.site}</b>.</li>
    <li>Click <b>Generate token</b>, copy it, and paste it here.</li></ol>
    ${field('key', 'GitHub key (starts with github_pat_)', 'password', 'autocomplete="off" spellcheck="false"')}
    ${field('login', 'Choose a login name', 'text', 'autocomplete="username" autocapitalize="none" spellcheck="false"')}
    ${field('pass', 'Choose a password (12 or more characters)', 'password', 'autocomplete="new-password"')}
    ${field('pass2', 'Type the password again', 'password', 'autocomplete="new-password"')}
    <button type="submit" class="sbtn pri">Save and sign in</button>
    ${saved() ? '<button type="button" class="link" id="back">Back to sign in</button>' : ''}`, async v => {
    const key = v('key').trim(), login = v('login').trim(), pass = v('pass');
    if (!/^github_pat_\w{20,}$/.test(key)) throw new Error('Paste the whole GitHub key. It starts with github_pat_');
    if (!login) throw new Error('Choose a login name.');
    if (pass.length < 12) throw new Error('Use a password of 12 or more characters.');
    if (pass !== v('pass2')) throw new Error('The two passwords are different.');
    try { await store(key).check(); } catch (e) { throw new Error(`This key did not work: ${e.status === 401 ? 'GitHub does not recognise it. Copy it again' : e.message}.`); }
    const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await lock(login, pass, salt), enc.encode(key));
    try { localStorage.setItem(SLOT, JSON.stringify({ salt: b64(salt), iv: b64(iv), data: b64(data) })); } catch { throw new Error('This browser is blocking storage. Turn off private browsing and try again.'); }
    try { sessionStorage.setItem(OPEN, key); } catch { /* a refresh will ask for the password */ }
    await open(key);
  });
  $('back')?.addEventListener('click', signIn);
}

$('signOut').addEventListener('click', () => { sessionStorage.removeItem(OPEN); location.reload(); });
let key = null;
try { key = sessionStorage.getItem(OPEN); } catch { /* storage blocked */ }
if (key && saved()) open(key); else if (saved()) signIn(); else setUp();
})();
