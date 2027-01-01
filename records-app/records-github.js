/* Storage for the My Records page, using only GitHub:
   - the private repository keeps records.json (all entries) and files/<id> (original certificates)
   - the public repository is the website: visitors' data and the watermarked pictures in records-app/
   `request(method, path, body)` calls the GitHub API with the owner's key and returns the parsed answer. */
(() => {
'use strict';
const WHO = { name: 'ReeshEdTech', email: 'ReeshEdTech@users.noreply.github.com' }; // never the account's own email address
const PICS = 'records-app/proofs/', DATA = 'records-app/portfolio-data.js';
const toB64 = blob => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.slice(r.result.indexOf(',') + 1)); r.onerror = () => no(new Error('a file could not be read')); r.readAsDataURL(blob); });
const bytes = b64 => Uint8Array.from(atob(b64.replace(/\s/g, '')), c => c.charCodeAt(0));
const file = (path, x) => ({ path, mode: '100644', type: 'blob', ...x });

window.RecordsGitHub = (request, { owner, records, site, branch = 'main' }) => {
  const R = `/repos/${owner}/${records}`, W = `/repos/${owner}/${site}`;
  let head, base, files; // the version of the private repository this page has loaded

  async function snapshot(repo) {
    const sha = (await request('GET', `${repo}/git/ref/heads/${branch}`)).object.sha;
    const tree = (await request('GET', `${repo}/git/commits/${sha}`)).tree.sha;
    const list = await request('GET', `${repo}/git/trees/${tree}?recursive=1`);
    if (list.truncated) throw new Error('GitHub could not list all the files');
    return { sha, tree, files: new Map(list.tree.filter(f => f.type === 'blob').map(f => [f.path, f.sha])) };
  }
  const read = async (repo, sha) => bytes((await request('GET', `${repo}/git/blobs/${sha}`)).content);
  const put = async (repo, blob) => (await request('POST', `${repo}/git/blobs`, { content: await toB64(blob), encoding: 'base64' })).sha;
  async function commit(repo, message, baseTree, changes, parents) {
    const tree = (await request('POST', `${repo}/git/trees`, { base_tree: baseTree, tree: changes })).sha;
    const sha = (await request('POST', `${repo}/git/commits`, { message, tree, parents, author: WHO, committer: WHO })).sha;
    await request('PATCH', `${repo}/git/refs/heads/${branch}`, { sha, force: !parents.length });
    return { sha, tree };
  }

  return {
    /** Makes sure the key can write to both repositories. The tiny test file is never attached to anything. */
    async check() { for (const repo of [R, W]) await request('POST', `${repo}/git/blobs`, { content: 'ok', encoding: 'utf-8' }); },

    async load() {
      const s = await snapshot(R);
      head = s.sha; base = s.tree; files = s.files;
      return files.has('records.json') ? JSON.parse(new TextDecoder().decode(await read(R, files.get('records.json')))) : null;
    },
    async original(p) {
      const sha = files.get(`files/${p.id}`);
      return sha ? new Blob([await read(R, sha)], { type: p.type }) : null;
    },
    /** Entries and originals go in as one commit, so there is never an entry without its file. */
    async save(state, blobs, ids, progress) {
      const added = new Map();
      for (const [i, [id, blob]] of blobs.entries()) { progress(i + 1, blobs.length); added.set(`files/${id}`, await put(R, blob)); }
      const gone = [...files.keys()].filter(f => f.startsWith('files/') && !ids.has(f.slice(6)));
      const changes = [file('records.json', { content: JSON.stringify(state, null, 1) }), ...[...added].map(([f, sha]) => file(f, { sha })), ...gone.map(f => file(f, { sha: null }))];
      let done;
      try { done = await commit(R, 'Update records', base, changes, [head]); }
      catch (e) { throw e.status === 422 || e.status === 409 ? new Error('your records were changed in another window or device. Refresh this page, then make the change again') : e; }
      head = done.sha; base = done.tree;
      added.forEach((sha, f) => files.set(f, sha)); gone.forEach(f => files.delete(f));
    },

    /** What the website shows now: ids that have a picture, and the data file. */
    async live() {
      const s = await snapshot(W);
      return { ...s, ids: new Set([...s.files.keys()].filter(f => f.startsWith(PICS)).map(f => f.slice(PICS.length, -4))), text: async () => s.files.has(DATA) ? new TextDecoder().decode(await read(W, s.files.get(DATA))) : '' };
    },
    /** Replaces the website's records. The commit has no parent, so removed or hidden pictures don't stay in the public history. */
    async publish(live, text, pics, keep) {
      const changes = [file(DATA, { content: text })];
      for (const [id, blob] of pics) changes.push(file(`${PICS}${id}.jpg`, { sha: await put(W, blob) }));
      for (const id of live.ids) if (!keep.has(id)) changes.push(file(`${PICS}${id}.jpg`, { sha: null }));
      const now = (await request('GET', `${W}/git/ref/heads/${branch}`)).object.sha;
      if (now !== live.sha) throw new Error('the website was being updated at the same moment');
      await commit(W, 'Publish site', live.tree, changes, []);
    }
  };
};
})();
