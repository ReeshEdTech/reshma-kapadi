/* Reads Excel (.xlsx) and CSV files for the records editor (/admin/records online, or records-editor.html).
   RecordsImport.read(file) -> [{ name, rows }]; RecordsImport.convert(sheets, options) -> { items, skipped, unused } */
window.RecordsImport = (() => {
'use strict';
const norm = s => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

/* ---------- CSV ---------- */
function csvRows(text) {
  const first = text.split(/\r?\n/, 1)[0].replace(/"[^"]*"/g, '');
  const sep = [',', ';', '\t'].map(c => [first.split(c).length, c]).sort((a, b) => b[0] - a[0])[0][1];
  const rows = [[]]; let cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
    else if (c === '"' && !cell.trim()) { cell = ''; quoted = true; }
    else if (c === sep) { rows.at(-1).push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; rows.at(-1).push(cell); cell = ''; rows.push([]); }
    else cell += c;
  }
  rows.at(-1).push(cell);
  return rows;
}
function decode(buf) {
  const b = new Uint8Array(buf);
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { return new TextDecoder('windows-1252').decode(buf); }
}

/* ---------- Excel: an .xlsx file is a zip of XML files ---------- */
async function unzip(buf) {
  const v = new DataView(buf); let e = buf.byteLength - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('This Excel file is damaged or password-protected.');
  const files = new Map(); let p = v.getUint32(e + 16, true);
  for (let n = v.getUint16(e + 10, true); n > 0; n--) {
    const nameLen = v.getUint16(p + 28, true);
    files.set(new TextDecoder().decode(new Uint8Array(buf, p + 46, nameLen)), { method: v.getUint16(p + 10, true), size: v.getUint32(p + 20, true), at: v.getUint32(p + 42, true) });
    p += 46 + nameLen + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return async name => {
    const f = files.get(name); if (!f) return null;
    const data = new Uint8Array(buf, f.at + 30 + v.getUint16(f.at + 26, true) + v.getUint16(f.at + 28, true), f.size);
    const xml = f.method === 0 ? new TextDecoder().decode(data) : await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
    return new DOMParser().parseFromString(xml, 'application/xml');
  };
}
const tags = (n, t) => [...n.getElementsByTagNameNS('*', t)];
const richText = n => tags(n, 't').filter(t => t.parentNode.localName !== 'rPh').map(t => t.textContent).join('');
async function xlsxSheets(buf) {
  const open = await unzip(buf), book = await open('xl/workbook.xml');
  if (!book) throw new Error('This does not look like an Excel workbook.');
  const strings = tags((await open('xl/sharedStrings.xml')) || book, 'si').map(richText);
  const paths = new Map(tags(await open('xl/_rels/workbook.xml.rels'), 'Relationship').map(r => [r.getAttribute('Id'), r.getAttribute('Target')]));
  const is1904 = tags(book, 'workbookPr').some(w => /^(1|true)$/.test(w.getAttribute('date1904') || ''));
  const out = [];
  for (const s of tags(book, 'sheet')) {
    if ((s.getAttribute('state') || 'visible') !== 'visible') continue;
    const target = paths.get(s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') || s.getAttribute('r:id')) || '';
    const doc = await open(target.startsWith('/') ? target.slice(1) : 'xl/' + target); if (!doc) continue;
    const rows = [];
    for (const r of tags(doc, 'row')) {
      const row = [];
      for (const c of tags(r, 'c')) {
        const ref = /^[A-Z]+/.exec(c.getAttribute('r') || ''), t = c.getAttribute('t'), raw = tags(c, 'v')[0]?.textContent ?? '';
        const col = ref ? [...ref[0]].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1 : row.length;
        row[col] = t === 's' ? strings[raw] ?? '' : t === 'inlineStr' ? richText(c) : t === 'e' ? '' : t === 'str' || t === 'b' || t === 'd' || raw === '' ? raw : Number(raw);
      }
      rows[(Number(r.getAttribute('r')) || rows.length + 1) - 1] = Array.from(row, x => x ?? '');
    }
    out.push({ name: s.getAttribute('name') || '', rows: Array.from(rows, r => r || []), is1904 });
  }
  return out;
}
async function read(file) {
  const buf = await file.arrayBuffer(), b = new Uint8Array(buf);
  if (b[0] === 0x50 && b[1] === 0x4b) return xlsxSheets(buf);
  if (b[0] === 0xd0 && b[1] === 0xcf) throw new Error('This is an old Excel format (.xls) or has a password. In Excel choose File, Save As, “Excel Workbook (.xlsx)” without a password, then try again.');
  if (!/\.(csv|tsv|txt)$/i.test(file.name)) throw new Error('Choose an Excel (.xlsx) or CSV file.');
  return [{ name: '', rows: csvRows(decode(buf).replace(/^\uFEFF/, '')) }];
}

/* ---------- column and category names people commonly use ---------- */
const COLS = { // the first name is used in the template
  category: 'Category|Type|Record type|Record category',
  title: 'Title|Title of paper|Paper title|Title of the paper|Course name|Name of course|Course title|Name of FDP|FDP title|FDP name|Name of training|Training name|Workshop title|Workshop name|Name of workshop|Event name|Name of event|Topic|Achievement|Award|Award name|Degree|Exam|Position|Designation|Patent title|Title of patent|Title of invention|Programme title|Program title|Programme name|Program name|Certificate name|Project title|Title of project|Title of the project|Name of project|Project name',
  start: 'Start date|Date|From|From date|Date from|Date of publication|Publication date|Issue date|Date of filing|Filing date|Sanction date|Date of sanction|Completion date',
  end: 'End date|To|To date|Date to|Till',
  year: 'Academic year|Year|AY',
  venue: 'Organiser, journal or conference|Organised by|Organized by|Organiser|Organizer|Organisation|Organization|Organising institute|Organizing institute|Conducted by|Journal|Journal name|Name of journal|Conference|Conference name|Name of conference|Platform|Awarded by|Issued by|Event or organiser|College|College or school|Institute|Institution|Patent office or country|Company|Funding agency|Funded by|Funding body|Agency|Name of funding agency',
  authors: 'Authors|Author|Name of authors|Author names|Inventors|Inventor|Co-authors',
  duration: 'Duration|No of days|Number of days|Days|Hours|Weeks',
  mode: 'Mode',
  role: 'Role|Your role',
  level: 'Level',
  sponsor: 'Sponsored by|Sponsor|Sponsoring agency',
  scheme: 'Scheme|Scheme name|Name of scheme|Funding scheme',
  amount: 'Amount|Amount sanctioned|Sanctioned amount|Funding amount|Grant amount|Amount in Rs|Amount in rupees|Amount in INR|Funds received',
  volume: 'Volume, issue, pages|Volume|Vol|Volume and issue',
  issn: 'ISSN|ISSN number|ISSN no|ISBN',
  indexing: 'Indexing|Indexed in|Publisher|Publisher or indexing',
  number: 'Patent number|Application number|Application no|Application or patent number|Patent no',
  status: 'Status',
  area: 'Area or subject|Area|Specialisation|Specialization|Subject|Subjects|Subjects or responsibilities|Branch',
  score: 'Score or grade|Score|Grade|Marks|Percentage|CGPA|Percentage or CGPA',
  board: 'University or board|University|Board',
  when: 'Year of passing or period|Year of passing|Passing year|Period',
  place: 'Place|Venue|Location|City',
  link: 'Link|DOI|URL|DOI or link|Certificate link|Website',
  notes: 'Notes|Note|Remarks|Remark|Description|Details'
};
const HEADERS = new Map(Object.entries(COLS).flatMap(([k, l]) => l.split('|').map(n => [norm(n), k])));
const LABEL = k => COLS[k].split('|')[0];
const KINDS = {
  journal: 'journal|paper|papers|publication|publications|paper publication|paper publications|journal paper|journal papers|journal publication|journal publications|research paper|research papers',
  conference: 'conference|conferences|conference paper|conference papers|conference publication|conference publications',
  patent: 'patent|patents',
  funding: 'funding|fundings|funded project|funded projects|grant|grants|research grant|research grants|research funding|sponsored project|sponsored projects',
  course: 'course|courses|online course|online courses|nptel|mooc|moocs|certification|certifications',
  training: 'training|trainings|training programme|training program',
  fdp: 'fdp|fdps|faculty development programme|faculty development program|sttp|fdp sttp',
  workshop: 'workshop|workshops',
  achievement: 'achievement|achievements|award|awards',
  participation: 'participation|participations',
  qualifications: 'qualification|qualifications|education',
  experience: 'experience|work experience|employment'
};
const KIND = new Map(Object.entries(KINDS).flatMap(([k, l]) => l.split('|').map(n => [norm(n), k])));
const kindOf = s => KIND.get(norm(s)) || '';

/* ---------- dates ---------- */
const pad = n => String(n).padStart(2, '0');
const iso = (y, m, d) => { const t = new Date(Date.UTC(y, m - 1, d)); return y >= 1950 && y <= 2100 && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? `${y}-${pad(m)}-${pad(d)}` : ''; };
const MON = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
const SLASH = /^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4}|\d{2})(?:\s.*)?$/;
const isSerial = v => typeof v === 'number' && v > 18000 && v < 74000;
function toDate(v, o) {
  if (isSerial(v)) return new Date(Math.round((Math.floor(v) + (o.is1904 ? 1462 : 0) - 25569) * 864e5)).toISOString().slice(0, 10);
  const s = String(v).trim(); let m;
  if ((m = /^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})(?:[T\s].*)?$/.exec(s))) return iso(+m[1], +m[2], +m[3]);
  if ((m = SLASH.exec(s))) { const y = +m[3] < 100 ? 2000 + +m[3] : +m[3]; return o.monthFirst ? iso(y, +m[1], +m[2]) : iso(y, +m[2], +m[1]); }
  const mon = w => MON.indexOf(w.slice(0, 3).toLowerCase()) + 1, yr = y => +y < 100 ? 2000 + +y : +y;
  if ((m = /^(\d{1,2})(?:st|nd|rd|th)?[\s\-]+([a-z]{3,9})\.?,?[\s\-]+(\d{4}|\d{2})$/i.exec(s))) return mon(m[2]) ? iso(yr(m[3]), mon(m[2]), +m[1]) : '';
  if ((m = /^([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/i.exec(s))) return mon(m[1]) ? iso(+m[3], mon(m[1]), +m[2]) : '';
  return '';
}
function toYear(v) { // 2025-26, 2025-2026, 25-26
  const m = /^(?:AY\s*)?(\d{4}|\d{2})\s*[-–—\/]\s*(\d{4}|\d{2})$/i.exec(String(v).trim()); if (!m) return '';
  const a = +m[1] < 100 ? 2000 + +m[1] : +m[1];
  return a >= 1950 && a <= 2100 && +m[2] % 100 === (a + 1) % 100 ? `${a}-${pad((a + 1) % 100)}` : '';
}

/* ---------- rows to entries ---------- */
function convert(sheets, { CATS, LISTS, yearOf, safeUrl, uid, fallback }) {
  const items = [], skipped = [], unused = new Set(); let found = false;
  for (const sheet of sheets) {
    const { rows } = sheet;
    const h = rows.slice(0, 15).findIndex(r => r.some(c => HEADERS.get(norm(c)) === 'title'));
    if (h < 0) continue;
    found = true;
    const cols = [], taken = new Set();
    rows[h].forEach((c, i) => {
      const k = HEADERS.get(norm(c));
      if (k && !taken.has(k)) { cols[i] = k; taken.add(k); }
      else if (norm(c) && !/^(sr|sl|s)?(no|number)?$/.test(norm(c)) && rows.slice(h + 1).some(r => String(r[i] ?? '').trim())) unused.add(String(c).trim());
    });
    const slashes = rows.slice(h + 1).flatMap(r => r.filter((_, i) => cols[i] === 'start' || cols[i] === 'end')).map(c => SLASH.exec(String(c).trim())).filter(Boolean);
    const o = { is1904: sheet.is1904, monthFirst: slashes.some(m => +m[2] > 12) && !slashes.some(m => +m[1] > 12) };
    rows.slice(h + 1).forEach((r, n) => {
      const raw = {}; cols.forEach((k, i) => { const v = r[i]; if (k && v != null && String(v).trim()) raw[k] = v; });
      if (!Object.keys(raw).length) return;
      const where = `${sheets.length > 1 && sheet.name ? sheet.name + ', ' : ''}row ${h + n + 2}`;
      const txt = k => raw[k] == null ? '' : String(raw[k]).replace(/\s+/g, ' ').trim();
      const title = txt('title').slice(0, 400), skip = why => skipped.push({ where, title, why });
      if (!title) return skip('no title');
      const kind = raw.category != null ? kindOf(raw.category) : kindOf(sheet.name) || fallback;
      if (!kind) return skip(raw.category != null ? `category “${txt('category')}” not recognised` : 'no category');
      const rec = !!CATS[kind], extra = [], item = { id: uid(), title, fields: {}, proofs: [] };
      if (kind === 'funding' && raw.venue == null && raw.sponsor != null) { raw.venue = raw.sponsor; delete raw.sponsor; }
      if (typeof raw.amount === 'number') raw.amount = raw.amount.toLocaleString('en-IN');
      const defs = new Map((rec ? CATS[kind] : LISTS[kind]).fields.map(f => [f[0], f]));
      if (rec) {
        item.category = kind; item.start = item.end = '';
        for (const k of ['start', 'end']) if (raw[k] != null) { item[k] = toDate(raw[k], o); if (!item[k]) extra.push(`${LABEL(k)}: ${txt(k)}`); }
        if (item.end && !item.start) { item.start = item.end; item.end = ''; }
        if (item.start && item.end && item.end < item.start) return skip('the end date is before the start date');
        item.year = toYear(txt('year')) || (item.start ? yearOf(item.start) : '');
        if (!item.year) return skip('no date or academic year that could be read (use 2025-26, or a date such as 15/08/2025)');
      } else if (raw.when == null) {
        const period = ['start', 'end'].map(k => isSerial(raw[k]) ? toDate(raw[k], o) : txt(k)).filter(Boolean).join(' to ');
        if (txt('year') || period) raw.when = txt('year') || period;
      }
      for (const k of Object.keys(COLS)) {
        if (['category', 'title', 'start', 'end', 'year', 'notes'].includes(k) || raw[k] == null) continue;
        let v = k === 'when' && isSerial(raw[k]) ? toDate(raw[k], o) : txt(k); const def = defs.get(k);
        if (k === 'link') { if (/^www\./i.test(v)) v = 'https://' + v; if (def && safeUrl(v)) { item.fields.link = v; continue; } }
        else if (def && !def[2]) { item.fields[k] = v; continue; }
        else if (def) { const hit = def[2].find(x => norm(x) === norm(v)); if (hit) { item.fields[k] = hit; continue; } }
        extra.push(`${LABEL(k)}: ${v}`); // this category has no such field, so keep it in the notes
      }
      item.notes = [raw.notes != null ? String(raw.notes).trim() : '', ...extra].filter(Boolean).join('\n').slice(0, 1000);
      items.push({ list: rec ? 'records' : kind, item, where });
    });
  }
  if (!found) throw new Error('No “Title” column was found. Use the template, or name one column “Title”.');
  return { items, skipped, unused: [...unused] };
}
const template = () => '\uFEFF' + Object.keys(COLS).map(k => /,/.test(LABEL(k)) ? `"${LABEL(k)}"` : LABEL(k)).join(',') + '\r\n';
return { read, convert, template, iso };
})();
