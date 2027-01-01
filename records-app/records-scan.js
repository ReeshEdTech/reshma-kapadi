/* Reads certificates and works out the tab, year and details for the records editor (/admin/records online, or records-editor.html).
   Everything runs in this browser: the files are never uploaded. Photos and scans need the free Tesseract reader,
   which is downloaded the first time. The result is a best guess, so the editor always shows it for checking. */
window.RecordsScan = (() => {
'use strict';
const OCR = { js: 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js', sri: 'sha512-mpQLT7yiRJ06RkhNTYhVnvvr3c71il3h+wEI16ICc+fnFHxrBRoJrMmDJ8iBY04+U/FgTj7xah5Vbltq5pg+aQ==', worker: 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js', core: 'https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1' }; // used by records-editor.html; the online editor passes its own copy as `vendor`
const squash = s => String(s ?? '').replace(/[\u201c\u201d\u201e\u2033]/g, '"').replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, ' ').trim();

/* ---------- reading: file -> [{ text, size }] ---------- */
async function pdfLines(blob, openPdf) {
  const pdf = await openPdf(blob), out = [];
  try {
    for (let n = 1; n <= Math.min(2, pdf.numPages); n++) {
      const rows = [];
      for (const i of (await (await pdf.getPage(n)).getTextContent()).items) {
        if (!i.str.trim()) continue;
        const y = i.transform[5], size = Math.hypot(i.transform[2], i.transform[3]) || 10;
        const row = rows.find(r => Math.abs(r.y - y) < Math.max(2, size * .35));
        if (row) { row.bits.push(i); row.size = Math.max(row.size, size); } else rows.push({ y, size, bits: [i] });
      }
      rows.sort((a, b) => b.y - a.y).forEach(r => out.push({ size: r.size, text: squash(r.bits.sort((a, b) => a.transform[4] - b.transform[4]).map(b => b.str).join(' ')) }));
    }
  } finally { pdf.destroy(); }
  return out;
}
let worker;
const reader = (loadScript, vendor) => worker ||= (async () => {
  if (!window.Tesseract) await (vendor ? loadScript(vendor + 'tesseract.min.js') : loadScript(OCR.js, OCR.sri));
  const dir = vendor && vendor.replace(/\/$/, '');
  // gzip is off online because download managers take over .gz requests
  const paths = vendor ? { workerPath: vendor + 'worker.min.js', corePath: dir, langPath: dir, workerBlobURL: false, gzip: false } : { workerPath: OCR.worker, corePath: OCR.core };
  return new Promise((ok, no) => window.Tesseract.createWorker('eng', 1, { ...paths, errorHandler: no }).then(ok, no)); // a failed start is reported only to errorHandler
})().catch(() => { worker = null; throw new Error('The text reader could not load. Connect to the internet and try again, or fill in the details yourself.'); });
const SAYS = /complet|participat|attend|certif(?:y|ies)|award|publish|publication|sanction|grant|patent|present(?:ed|ation)|appreciat|marks|work(?:ed|ing)|secured|\bfor\b/i; // a certificate whose text was really read has one of these
async function read(blob, { openPdf, draw, loadScript, vendor }) {
  if (blob.type === 'application/pdf') {
    const lines = await pdfLines(blob, openPdf);
    const text = lines.map(l => l.text).join(' ');
    if (text.length > 250 || (text.length > 60 && SAYS.test(text))) return { lines, clear: true };
    if (text.length > 60) try { const pic = await readPicture(blob, draw, loadScript, vendor); return pic.lines.length > lines.length ? pic : { lines, clear: true }; } catch { return { lines, clear: true }; } // the main words are drawn as shapes, so only the picture has them
  }
  return readPicture(blob, draw, loadScript, vendor);
}
async function readPicture(blob, draw, loadScript, vendor) {
  const { data } = await (await reader(loadScript, vendor)).recognize(await draw(blob, 2200));
  return { clear: data.confidence >= 65, lines: (data.lines || []).filter(l => l.confidence > 30).map(l => ({ text: squash(l.text).replace(/\bAl\b/g, 'AI'), size: l.bbox.y1 - l.bbox.y0 })).filter(l => /[a-z0-9]{2}/i.test(l.text)) };
}

/* ---------- which tab ---------- */
const SIGNS = {
  fdp: [[10, /faculty\s+development\s+program|\bF\.?\s?D\.?\s?P\b|\bS\.?T\.?T\.?P\b|short[\s-]+term\s+training/i]],
  patent: [[6, /\bpatents?\b/i], [6, /patent\s+(?:office|act|application)|controller\s+(?:general\s+)?of\s+patents|title\s+of\s+(?:the\s+)?invention|design\s+registration|intellectual\s+property\s+(?:india|office)/i], [3, /\binventors?\b/i]],
  funding: [[5, /\bsanction(?:ed|s)?\b/i], [6, /grants?[\s-]+in[\s-]+aid|research\s+grant|seed\s+(?:money|grant|fund)|financial\s+(?:assistance|support)|\bfunding\b|\bfunded\b/i], [4, /principal\s+investigator/i], [3, /(?:Rs\.?|₹|INR|rupees)\s*\d/i]],
  course: [[9, /\bnptel\b|\bswayam\b|coursera|udemy|\bedx\b|great\s+learning|infosys\s+springboard|simplilearn|linkedin\s+learning|\bmooc\b|researcher\s*academy|\bhp\s+life\b|\banthrop/i], [2, /certificate\s+of\s+completion/i], [6, /online\s+(?:certification\s+)?course|course\s+(?:completion|certificate)/i], [4, /complet\w+\s+(?:the|an?|this)?\s*(?:[\w-]+\s+){0,6}(?:course|module)\b/i]],
  workshop: [[7, /\bworkshop\b/i]],
  training: [[6, /\btraining\b|\btrainee\b|internal\s+auditor|lead\s+auditor|\binternship\b/i]],
  journal: [[6, /certificate\s+of\s+publication|publication\s+certificate/i], [5, /\bjournal\b/i], [4, /\bI?SSN\b|impact\s+factor/i], [3, /\bvolume\b|\bpublished\b/i]],
  conference: [[6, /\bconference\b|\bsymposium\b/i], [4, /present(?:ed|ing|ation)\s+(?:of\s+)?(?:an?\s+|the\s+|his\s+|her\s+)?(?:research\s+)?paper|paper\s+(?:presentation|presented|entitled|titled)|proceedings/i]],
  achievement: [[9, /\bbest\s+(?:paper|teacher|faculty|project|researcher)|\baward\b(?!\s+of\s+(?:the\s+)?degree)|\bwinner\b|runner[\s-]*up|(?:first|second|third|1st|2nd|3rd)\s+(?:prize|place|rank|position)/i], [6, /appreciation|excellence|achievement|felicitat|\btopper\b|recognition/i]],
  participation: [[3, /participat/i], [5, /\bwebinar\b|\bseminar\b|\bquiz\b|competition|hackathon|\bcontest\b/i]],
  qualifications: [[11, /statement\s+of\s+(?:marks|grades)|mark\s*sheet|grade\s+card|convocation|passing\s+certificate|provisional\s+certificate|secondary\s+(?:school\s+)?certificate|degree\s+of\s+(?:bachelor|master|doctor)/i]],
  experience: [[11, /experience\s+certificate|certificate\s+of\s+experience|relieving\s+letter|has\s+(?:been\s+)?work(?:ed|ing)\s+(?:with\s+us|as\s+an?)/i]]
};
function kindOf(text, name) {
  const score = Object.entries(SIGNS).map(([k, l]) => [k, l.reduce((n, [w, re]) => n + (re.test(text) ? w : 0) + (re.test(name) ? w / 2 : 0), 0)]);
  const get = k => score.find(s => s[0] === k);
  if (get('conference')[1] && !/\bpaper\b|proceedings|present(?:ed|ing|ation)\s+(?:on|at)/i.test(text)) { get('participation')[1] += get('conference')[1]; get('conference')[1] = 0; } // attended, no paper
  score.sort((a, b) => b[1] - a[1]);
  const [a, b] = score;
  return a[1] ? { kind: a[0], sure: a[1] >= 5 && a[1] - b[1] >= 2 } : { kind: '', sure: false };
}

/* ---------- dates ---------- */
const M = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?';
const D = '(\\d{1,2})\\s*(?:st|nd|rd|th|"|\')?', TO = '\\s*(?:to|till|until|and|&|-|–|—)\\s*', Y = ',?\\s*[-\']?\\s*(20\\d{2}|19\\d{2})', NUM = '(\\d{1,2})[/.\\-](\\d{1,2})[/.\\-](\\d{4})';
const mon = s => 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ').indexOf(s.slice(0, 3).toLowerCase()) + 1;
const SEP = '[\\s,\\-]*(?:day\\s+)?(?:of\\s+)?';
function findDates(text, iso) {
  const num = (d, m, y) => iso(+y, +m, +d) || iso(+y, +d, +m), out = [];
  const scan = (src, make) => { for (const m of text.matchAll(new RegExp('(?<![\\d/])' + src + '(?!\\d)', 'gi'))) { const r = make(m); if (r.start && !/birth|d\.?o\.?b|\b(?:issue|no|vol|volume|pages?|pp)[.:\s]*$/i.test(text.slice(Math.max(0, m.index - 25), m.index))) out.push({ ...r, at: m.index, before: text.slice(Math.max(0, m.index - 40), m.index) }); } };
  scan(`${D}(?:${SEP}${M}(?:${Y})?)?${TO}${D}${SEP}${M}${Y}`, m => ({ start: iso(+(m[3] || m[6]), mon(m[2] || m[5]), +m[1]), end: iso(+m[6], mon(m[5]), +m[4]) }));
  scan(`${M}\\s*${D}(?:${Y})?${TO}(?:${M}\\s*)?${D}${Y}`, m => ({ start: iso(+(m[3] || m[6]), mon(m[1]), +m[2]), end: iso(+m[6], mon(m[4] || m[1]), +m[5]) }));
  scan(`${NUM}${TO}${NUM}`, m => ({ start: num(m[1], m[2], m[3]), end: num(m[4], m[5], m[6]) }));
  scan(`(20\\d{2})-(\\d{1,2})-(\\d{1,2})${TO}(20\\d{2})-(\\d{1,2})-(\\d{1,2})`, m => ({ start: iso(+m[1], +m[2], +m[3]), end: iso(+m[4], +m[5], +m[6]) }));
  const ranges = out.filter(r => r.end && r.end >= r.start); out.length = 0;
  scan(`${D}${SEP}${M}${Y}`, m => ({ start: iso(+m[3], mon(m[2]), +m[1]) }));
  scan(`${M}\\s*${D}${Y}`, m => ({ start: iso(+m[3], mon(m[1]), +m[2]) }));
  scan(NUM, m => ({ start: num(m[1], m[2], m[3]) }));
  scan('(20\\d{2})-(\\d{1,2})-(\\d{1,2})', m => ({ start: iso(+m[1], +m[2], +m[3]) }));
  return { ranges: ranges.sort((a, b) => a.at - b.at), singles: out.sort((a, b) => a.at - b.at) };
}

/* ---------- details ---------- */
const END = '(?=\\s*(?:"|[.;](?:\\s|$)|$)|\\s*[,(]?\\s*\\b(?:organi[sz]ed|conducted|held|hosted|offered|sponsored|jointly|scheduled|from|during|by|under|dated|in\\s+(?:association|collaboration)|with\\s+(?:an?|grade|score|marks|\\d)|between|as\\s+disclosed|has\\s+been|was|an\\s+online|at\\s+(?:the\\s+)?[A-Z]|in\\s+(?:the\\s+)?(?:\\d+(?:st|nd|rd|th)\\s+)?(?:IEEE|International|National|Journal)|on\\s+(?:the\\s+)?(?:\\d|(?:mon|tues|wednes|thurs|fri|satur|sun)day|' + M + '))\\b)';
const EVENT = '(?:faculty\\s+development\\s+program(?:me)?|FDP|STTP|short[\\s-]+term\\s+training\\s+program(?:me)?|training(?:\\s+(?:program(?:me)?|course))?|workshop|webinar|seminar|conference|symposium|course|competition|hackathon|quiz|internship|program(?:me)?)';
const first = (text, list) => { for (const re of list) { const m = re.exec(text); const v = m && tidy(m[1]); if (v && v.length > 3) return v; } return ''; };
const tidy = s => squash(s).replace(/^[\s"':;,.|\-–—_*]+|[\s"':;,|\-–—_*]+$/g, '').replace(/^(?:the|an?)\s+(?=[A-Z])/, '');
const QUOTED = /\b(?:entitled|titled|title|on|topic|theme|course|in|for)\b\s*[:\-]?\s*"([^"]{5,220})"/i;
const TITLES = {
  patent: [/title\s+of\s+(?:the\s+)?invention\s*[:\-]?\s*"?(.{5,220}?)(?="|\s+(?:name|applicant|inventors?|application|date|field|abstract)\b|\s*\(\d+\)|[.;]|$)/i, new RegExp('(?:invention|patent)\\s+(?:is\\s+)?(?:entitled|titled|for)\\s*[:\\-]?\\s*"?(.{5,220}?)' + END, 'i')],
  funding: [new RegExp('(?:project|proposal|research)\\s*(?:is\\s+)?(?:entitled|titled|title)\\s*[:\\-]?\\s*"?(.{5,220}?)(?="|\\s+(?:principal|submitted|name|scheme|amount|under|has|is|of\\s+(?:Dr|Prof|Ms|Mr))\\b|[.;]|$)', 'i')],
  paper: [new RegExp('paper\\s*id\\b.{0,40}?\\b(?:entitled|titled)\\s*[:\\-]?\\s*"?(.{5,260}?)' + END, 'i'), new RegExp('(?:paper|article|manuscript|research\\s+work)\\s*(?:is\\s+)?(?:entitled|titled|title|on)\\s*[:\\-]?\\s*"?(.{5,260}?)' + END, 'i')],
  event: [new RegExp(EVENT + '\\s*(?:\\([^)]{1,30}\\)\\s*)?(?:on|titled|entitled|in|:|-)\\s*(?:the\\s+topic\\s+)?"?(?!\\d)(.{4,200}?)' + END, 'i'), new RegExp('(?:successfully\\s+)?complet(?:ed|ing|ion\\s+of)\\s+(?:the\\s+|an?\\s+)?(?:online\\s+)?(?:following\\s+)?(?:(?:non-credit\\s+)?(?:course|module)\\s+)?(?:on\\s+)?"?(?!course|\\d|on\\s+(?:\\d|' + M.replace('(', '(?:') + '))(.{5,160}?)' + END, 'i'), /\b(?:award|prize|place|rank)\s+(?:for|in)\s+"?(.{4,160}?)(?="|[.;]|\s+(?:held|organi[sz]ed|on|at|during|by)\b|$)/i]
};
/* Many certificates print the title on its own line, just after "has successfully completed the following module". */
const INTRO = /\b(?:complet(?:ed|ing|ion\s+of)|attended|participated\s+in|finished|passed)(?:\s+[\w.&'-]+){0,7}$/i, INTRO_END = /(?:complet(?:ed|ing|ion\s+of)|attended|participated\s+in|finished|passed|\b(?:course|module|training|program(?:me)?|workshop|webinar|session|certification|exam(?:ination)?|lesson|learning\s+path)(?:\s+(?:on|in|titled|entitled))?)$/i;
const NOT_TITLE = /^(?:on|from|by|with|dated?|issued?|presented|held|organi[sz]ed|conducted|offered|through|during|at|in\s+recognition|this|has|certificate|credential|serial|verif\w*|valid|venue|an?\s+(?:online|non-credit))\b|https?:|www\.|@|^[^a-z]*$/i;
function announced(lines, own) {
  const i = lines.findIndex(l => { const t = l.text.replace(/[\s:,\-–—]+$/, ''); return INTRO.test(t) && INTRO_END.test(t); }), a = lines[i], t = lines[i + 1];
  const fits = l => l && l.text.length > 3 && l.text.length < 160 && !NOT_TITLE.test(l.text) && !own.some(w => l.text.toLowerCase().includes(w));
  if (i < 0 || !fits(t)) return '';
  const near = (x, y) => Math.abs(x - y) <= .12 * Math.max(x, y), heading = !near(a.size, t.size), next = lines[i + 2];
  if (!heading) return first(t.text, [new RegExp('^"?(.{4,160}?)' + END, 'i')]); // part of a sentence: stop where the title ends
  return tidy(t.text + (fits(next) && near(next.size, t.size) ? ' ' + next.text : '')); // a heading may run over two lines
}
const AGENCY = /\b(AICTE|SERB|ANRF|DST|UGC|CSIR|ICSSR|ICMR|ICAR|DBT|DRDO|ISRO|BCUD|Savitribai Phule Pune University|SPPU|All India Council for Technical Education|University Grants Commission|Department of Science (?:and|&) Technology|Science and Engineering Research Board)\b/i;
const PLATFORM = [['NPTEL', /nptel/i], ['SWAYAM', /swayam/i], ['Coursera', /coursera/i], ['Udemy', /udemy/i], ['edX', /\bedx\b/i], ['Great Learning', /great\s+learning/i], ['Infosys Springboard', /infosys\s+springboard/i], ['Simplilearn', /simplilearn/i], ['LinkedIn Learning', /linkedin\s+learning/i], ['Elsevier Researcher Academy', /researcher\s*academy/i], ['HP LIFE', /\bhp\s+life\b/i], ['Anthropic', /\banthrop[i\\|\/l1]*c\b/i]];
const PLACE = /college|institut|universit|academy|council|society|\bclub\b|association|foundation|technolog(?:y|ies)\s+(?:pvt|private|ltd)|pvt|limited|school\s+of/i;
const COUNT = '(one|two|three|four|five|six|seven|eight|ten|twelve|\\d{1,3})';

function sort({ lines, clear }, fileName, { yearOf, iso, owner, thisYear }, forced) {
  const text = squash(lines.map(l => l.text).join(' ')), name = fileName.replace(/\.[^.]+$/, '').replace(/[_\-.]+/g, ' ');
  const guess = kindOf(text, name), kind = forced || guess.kind, check = [], f = {};
  const list = kind === 'qualifications' || kind === 'experience' ? kind : 'records';
  if (!forced && !guess.sure) check.push('category');

  /* title */
  const paper = kind === 'journal' || kind === 'conference';
  const own = (owner || '').toLowerCase().split(/\s+/).filter(w => w.length > 3);
  const event = !['patent', 'funding', 'achievement'].includes(kind) && !paper;
  let title = (event && first(text, [QUOTED])) || (event && announced(lines, own)) || first(text, [...(kind === 'patent' ? TITLES.patent : kind === 'funding' ? [...TITLES.funding, QUOTED] : paper ? [...TITLES.paper, QUOTED] : [QUOTED, ...TITLES.event, /participat(?:ed|ing|ion)\s+in\s+(?:the\s+|an?\s+)?([^".;]{4,120}?\b(?:competition|hackathon|contest|quiz|convention|championship|olympiad|exhibition))\b/i])]);
  if (kind === 'achievement') title = squash(/\b(best\s+[\w ]{3,40}?\s+award|(?:first|second|third|1st|2nd|3rd)\s+(?:prize|place|rank))\b/i.exec(text)?.[1] || lines.find(l => /\baward\b/i.test(l.text) && l.text.length < 70 && !/certificate|presented|awarded/i.test(l.text))?.text || '') + (title ? (/award|prize|place|rank/i.test(text) ? ', ' : '') + title : '');
  title = title.replace(/^,\s*/, '');
  if (kind === 'qualifications') title = squash(/\b((?:bachelor|master|doctor)\s+of\s+[a-z]+(?:\s*\([^)]{2,40}\))?|higher\s+secondary\s+(?:school\s+)?certificate|secondary\s+school\s+certificate)/i.exec(text)?.[1]);
  if (kind === 'experience') title = first(text, [/work(?:ed|ing)\s+(?:with\s+us\s+)?as\s+(?:an?\s+)?"?(.{4,80}?)(?="|\s+(?:in|at|from|since|with|for|during)\b|[.,;]|$)/i]);
  if (!title || title.length < 4) {
    check.push('title');
    const big = [...lines].filter(l => l.text.length > 7 && l.text.length < 140 && !/certificate|certif(?:y|ied)|awarded|presented\s+to|successfully|signature|director|principal\b|coordinator|\bdate\b/i.test(l.text) && !NOT_TITLE.test(l.text) && !PLACE.test(l.text) && !own.some(w => l.text.toLowerCase().includes(w))).sort((a, b) => b.size - a.size)[0];
    title = tidy(big?.text || name);
  }

  /* dates and academic year */
  const { ranges, singles } = findDates(text, iso), label = { patent: /filing|filed|application/i, funding: /sanction|dated|date/i, journal: /publi/i }[kind] || /held|\bon\b|from|during|dated|date/i;
  const hit = ranges[0] || singles.find(s => label.test(s.before)) || singles[0], item = { title: title.slice(0, 400), notes: '' };
  if (list === 'records') {
    item.category = kind; item.start = hit?.start || ''; item.end = hit?.end && hit.end !== hit.start ? hit.end : '';
    const ay = [...text.matchAll(/\b(20\d{2})\s*[-–\/]\s*(?:20)?(\d{2})\b/g)].find(m => +m[2] === (+m[1] + 1) % 100);
    const my = new RegExp(`${M}(?:\\s*[-–]\\s*${M})?${Y}`, 'i').exec(text);
    item.year = item.start ? yearOf(item.start) : ay ? `${ay[1]}-${ay[2]}` : my ? yearOf(`${my[3]}-${String(mon(my[1])).padStart(2, '0')}`) : '';
    if (item.year && +item.year.slice(0, 4) > +thisYear.slice(0, 4)) { item.start = item.end = item.year = ''; } // a future date was misread
    if (!item.start) check.push(item.year ? 'date' : 'year');
    else if (!ranges[0] && singles.length > 1 && new Set(singles.map(s => s.start)).size > 1) check.push('date');
  }

  /* who, where, how much */
  const by = first(text, [new RegExp('(?:organi[sz]ed|conducted|hosted|offered|awarded|issued)\\s+(?:and\\s+\\w+\\s+)?(?:jointly\\s+)?by\\s*:?\\s*(?:the\\s+)?(.{3,160}?)(?=\\s*(?:"|(?<!\\b[A-Z])[.;](?:\\s|$)|$)|\\s*,?\\s*\\b(?:from|between|during|held|under|sponsored|in\\s+(?:association|collaboration)|with|for|to|on|has|is)\\b|\\s+\\d{1,2}(?:st|nd|rd|th)?[\\s\\-/])', 'i')]);
  const place = lines.find(l => PLACE.test(l.text) && l.text.length < 140 && !/certificate|certify|participat|present(?:ed|ing)/i.test(l.text));
  const sponsor = first(text, [/(?:sponsored|funded|supported)\s+by\s*:?\s*(?:the\s+)?(.{2,100}?)(?=\s*(?:"|[.;,](?:\s|$)|$)|\s+(?:from|during|held|on|at|and\s+organi[sz]ed|organi[sz]ed|under|in|for|is|has)\b)/i]);
  const agency = AGENCY.exec(text)?.[1], platform = PLATFORM.find(([, re]) => re.test(text))?.[0];
  const journal = first(text, [/(?:published|publication|accepted)\s+in\s+(?:the\s+)?"?(?!vol)(.{5,140}?)(?="|[.;]|\s*,?\s*(?:volume|vol|issn|issue|on|with|having)\b|$)/i, /\b(International\s+(?:Research\s+)?Journal\s+(?:of|for)\s.{5,100}?)(?="|[.;]|\s*,?\s*(?:volume|vol|issn|issue|on|with)\b|$)/i]) || lines.find(l => /journal/i.test(l.text) && l.text.length < 120)?.text;
  const conf = /\b((?:\d+\s*(?:st|nd|rd|th)\s+)?(?:IEEE\s+)?(?:international|national)\s+(?:conference|symposium)\b.{0,140}?)(?=\s*(?:"|[.;](?:\s|$)|$)|\s*,?\s*\b(?:held|organi[sz]ed|from|during|by|at|certificate|this|is|on\s+\d)\b)/i.exec(text)?.[1];
  const set = (k, v) => { if ((v = tidy(v))) f[k] = v.slice(0, 200); };
  set('venue', kind === 'funding' ? sponsor || agency : kind === 'patent' ? (/\bindia\b/i.test(text) ? 'Patent Office, India' : '') : kind === 'course' ? platform || by : kind === 'journal' ? journal : kind === 'conference' ? conf : by || (place && place.text.replace(/^venue\s*[:\-]\s*/i, '')));
  if (sponsor && sponsor !== f.venue) set('sponsor', sponsor);
  const money = [...text.matchAll(/(?:Rs\.?|₹|INR|rupees)\s*:?\s*(\d[\d,]*(?:\.\d+)?)(?:\s*\/-)?(\s*(?:lakhs?|lacs?|crores?))?/gi)].map(m => ({ s: `₹${m[1].replace(/,$/, '')}${m[2] || ''}`, n: +m[1].replace(/,/g, '') * (/cr/i.test(m[2] || '') ? 1e7 : m[2] ? 1e5 : 1) })).sort((a, b) => b.n - a.n)[0];
  if (kind === 'funding' && money) set('amount', money.s); else if (kind === 'funding') check.push('amount');
  set('scheme', /under\s+(?:the\s+)?(.{3,80}?\bscheme)\b/i.exec(text)?.[1] || /\bscheme\s*(?:name)?\s*:\s*(.{3,60}?)(?=[.;,]|\s+(?:amount|duration|title|project|principal)\b|$)/i.exec(text)?.[1]);
  const no = /(?:application|patent|design)\s*(?:no|number|num)\s*[.:]*\s*:?\s*([A-Z]{0,4}[\d][\dA-Z\/\-]{4,20})/i.exec(text)?.[1];
  if (kind === 'patent') { set('number', no); if (!no) check.push('patent number'); set('authors', /inventors?\s*(?:\(s\))?\s*(?:name)?\s*[:\-]\s*(.{4,160}?)(?=[.;]|\s*\(\d+\)|\s+(?:applicants?|application|title|date|address|field|country|nationality)\b|$)/i.exec(text)?.[1]); }
  if (paper) set('authors', /authors?\s*(?:\(s\))?\s*[:\-]\s*(.{4,160}?)(?=[.;]|\s+(?:title|published|volume|issn|date)\b|$)/i.exec(text)?.[1]);
  set('status', kind === 'patent' ? (/\bgranted\b|certificate\s+of\s+(?:grant|registration)|patent\s+certificate/i.test(text) ? 'Granted' : /\bpublished\b|publication\s+date/i.test(text) ? 'Published' : /\bfil(?:ed|ing)\b|application/i.test(text) ? 'Filed' : '') : kind === 'funding' ? (/\bsanction|\bapproved\b/i.test(text) ? 'Sanctioned' : '') : kind === 'qualifications' ? 'Completed' : '');
  const dur = new RegExp(`\\b${COUNT}\\s*[-–]?\\s*(days?|weeks?|months?|hours?|hrs?|years?)\\b`, 'i').exec(text);
  if (dur) set('duration', `${dur[1].toLowerCase()} ${dur[2].toLowerCase()}`.replace(/^\w/, c => c.toUpperCase()));
  set('mode', /\bhybrid\b|blended\s+mode/i.test(text) ? 'Hybrid' : /\bonline\b|virtual(?:ly)?\s+mode|\bwebinar\b/i.test(text) ? 'Online' : /\boffline\b|in[\s-]person|physical\s+mode/i.test(text) ? 'Offline' : '');
  const coPi = /co[\s-]*(?:principal\s+)?investigator\s*(?:is)?\s*[:\-]?\s*(?:(?:Dr|Mrs|Ms|Mr|Prof)\.?\s*)*([\w.]+(?:\s+[\w.]+)?)/i.exec(text)?.[1]?.toLowerCase(), me = (owner || '').toLowerCase();
  set('role', kind === 'funding' ? (coPi && me && (me.includes(coPi) || coPi.includes(me)) ? 'Co-PI' : /co[\s-]*(?:principal\s+)?investigator|co-?\s?PI\b/i.test(text) && !/(?<!co[\s-]*)principal\s+investigator/i.test(text) ? 'Co-PI' : /principal\s+investigator/i.test(text) ? 'PI' : '') : /resource\s+person|as\s+(?:an?\s+)?(?:speaker|trainer)|conducted\s+an?\b/i.test(text) ? 'Conducted' : /(?:as|worked)\s+(?:an?\s+)?(?:co-?)?ordinator|coordinated/i.test(text) ? 'Coordinated' : kind === 'workshop' && /participat|attend|complet/i.test(text) ? 'Attended' : '');
  if (kind === 'participation' && !f.role) set('role', 'Participant');
  set('level', /\binternational\b/i.test(text) ? 'International' : /\bnational\b/i.test(text) ? 'National' : /\bstate\s+level\b/i.test(text) ? 'State' : /\buniversity\s+level\b/i.test(text) ? 'University' : /\b(?:institute|college)[\s-]+level\b/i.test(text) ? 'Institute' : '');
  set('score', /(?:score|marks|percentage|secured|obtained)\s*(?:of|is|:)?\s*(\d{1,3}(?:\.\d+)?\s*%)/i.exec(text)?.[1] || /\b([1-9]\d{0,2}(?:\.\d+)?\s?%)/.exec(text)?.[1] || /\b(?:CGPA|SGPA)\s*[:\-]?\s*(\d{1,2}\.\d{1,2})/i.exec(text)?.[1]);
  set('issn', /\bE?-?ISSN\b[^\d]{0,14}(\d{4}\s?[-–]\s?\d{3}[\dX])/i.exec(text)?.[1]);
  set('volume', /\b(vol(?:ume)?\.?\s*[:\-]?\s*\d+(?:\s*,?\s*(?:issue|no)\.?\s*[:\-]?\s*\d+)?(?:\s*,?\s*(?:pages?|pp)\.?\s*[:\-]?\s*\d+\s*[-–]\s*\d+)?)/i.exec(text)?.[1]);
  set('indexing', [['Scopus', /scopus/i], ['Web of Science', /web\s+of\s+science/i], ['UGC CARE', /ugc[\s-]*care/i], ['IEEE', /\bieee\b/i], ['Springer', /springer/i]].filter(([, re]) => re.test(text)).map(x => x[0]).join(', '));
  const doi = /\b(10\.\d{4,9}\/[^\s"]+)/.exec(text)?.[1]?.replace(/[.,;)]+$/, ''), url = /https?:\/\/[^\s"]+/i.exec(text)?.[0]?.replace(/[.,;)]+$/, '');
  f.link = doi || url || ''; if (!f.link) delete f.link;
  if (list !== 'records') { set('when', list === 'experience' && hit?.end ? `${hit.start} to ${hit.end}` : [...text.matchAll(/\b(?:19|20)\d{2}\b/g)].pop()?.[0]); set('board', /\b([A-Z][\w.]+(?:\s+[A-Z][\w.]+){0,5}\s+(?:University|Board))\b/.exec(text)?.[1]); }
  if (!f.venue && !['patent', 'qualifications'].includes(kind)) check.push('organiser');
  if (!clear) check.unshift('all details, as the picture is not clear');
  item.fields = f;
  return { list, item, check };
}
return { read, sort };
})();
