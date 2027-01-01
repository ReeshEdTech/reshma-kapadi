/* "My progress" for the records editor (/admin/records online, or records-editor.html): compares two academic years and
   points out what to work on. Never loaded on the public pages, so visitors can't see it. */
(() => {
'use strict';
const count = (list, year, cat) => list.filter(r => r.year === year && (!cat || r.category === cat)).length;
const n = (k, one, many = one + 's') => `${k} ${k === 1 ? one : many}`;

/* The same day one year earlier, so a half-finished year isn't judged against a full one. */
function sameDay(records, year, now) {
  const [y, m, d] = [now.getFullYear() - 1, now.getMonth() + 1, now.getDate()];
  const cut = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`, list = records.filter(r => r.year === year);
  return { done: list.filter(r => r.start && r.start <= cut).length, undated: list.filter(r => !r.start).length };
}

function advice(records, { CATS, a, b, current }) {
  const work = [], good = [];
  for (const [k, c] of Object.entries(CATS)) {
    const x = count(records, a, k), y = count(records, b, k), ever = records.some(r => r.category === k);
    if (x > y) good.push({ cat: k, name: c.name, text: `${x} in ${a}, up from ${y}.` });
    else if (!x && y) work.push({ cat: k, name: c.name, gap: y, text: current ? `Nothing yet this year. You had ${y} in ${b}.` : `None in ${a}. You had ${y} in ${b}.` });
    else if (x < y) work.push({ cat: k, name: c.name, gap: y - x, text: current ? `${x} so far. Add ${y - x} more to match ${b}.` : `${x} in ${a}, down from ${y}.` });
    else if (!x) work.push({ cat: k, name: c.name, gap: 0, text: ever ? `Nothing in ${a} or ${b}.` : 'No entries in any year yet.' });
  }
  return { work: work.sort((p, q) => q.gap - p.gap), good };
}

/* Gaps that cause a last-minute rush at appraisal time. */
function missing(records, year) {
  const list = records.filter(r => r.year === year), out = [], add = (items, text) => items.length && out.push({ items, text });
  add(list.filter(r => !r.proofs.length), 'No certificate or proof attached');
  add(list.filter(r => !r.start), 'Date not added');
  add(list.filter(r => ['journal', 'conference'].includes(r.category) && !r.fields.indexing), 'Indexing or publisher not added');
  add(records.filter(r => !r.year), 'Academic year not added, so not counted in any year');
  return out;
}

function html(state, { CATS, years, thisYear, now, esc, a, b }) {
  const R = state.records, current = a === thisYear, A = count(R, a), B = count(R, b), prev = years[years.indexOf(a) + 1];
  const rows = Object.entries(CATS).map(([k, c]) => ({ k, name: c.name, x: count(R, a, k), y: count(R, b, k) }));
  const max = Math.max(1, ...rows.flatMap(r => [r.x, r.y])), { work, good } = advice(R, { CATS, a, b, current }), gaps = missing(R, a);
  const pick = (id, label, value, list) => `<label class="fld"><span>${label}</span><select id="${id}">${list.map(y => `<option${y === value ? ' selected' : ''}>${y}</option>`).join('')}</select></label>`;
  const diff = d => d > 0 ? `<b>▲ ${d} more</b>` : d < 0 ? `▼ ${-d} fewer` : 'Same';
  const bar = (v, cls) => `<span class="db-bar"><i class="${cls}" style="width:${v / max * 100}%"></i></span>`;
  const day = current && b === prev ? sameDay(R, b, now) : null;
  const trend = years.slice(0, 6).reverse().map(y => ({ y, v: count(R, y) })), top = Math.max(1, ...trend.map(t => t.v));
  const list = (items, empty) => items.length ? `<ul class="db-list">${items.map(i => `<li><div><b>${esc(i.name)}</b><span>${esc(i.text)}</span></div><button type="button" class="sbtn" data-dash-cat="${i.cat}" aria-label="Open ${esc(i.name)}">Open</button></li>`).join('')}</ul>` : `<p class="hint">${empty}</p>`;
  return `
    ${pick('dashA', 'Year', a, years.slice(0, -1))}${pick('dashB', 'Compare with', b, years.slice(years.indexOf(a) + 1))}
    <div class="wide db-tiles">
      <div><span>${a}${current ? ' so far' : ''}</span><strong>${A}</strong><small>${n(A, 'entry', 'entries').replace(/^\d+ /, '')} in ${rows.filter(r => r.x).length} of ${rows.length} categories</small></div>
      <div><span>${b}, full year</span><strong>${B}</strong><small>${n(B, 'entry', 'entries').replace(/^\d+ /, '')} in ${rows.filter(r => r.y).length} of ${rows.length} categories</small></div>
      ${day ? `<div><span>${b}, by this date</span><strong>${day.done}</strong><small>${A > day.done ? `You are ${A - day.done} ahead` : A < day.done ? `You are ${day.done - A} behind` : 'You are level'}${day.undated ? `. ${n(day.undated, 'entry', 'entries')} without a date not counted` : ''}</small></div>` : ''}
    </div>
    <section class="wide"><h4>Growth by category</h4>
      <p class="db-key"><span><i class="db-a"></i>${a}${current ? ' so far' : ''}</span><span><i class="db-b"></i>${b}</span></p>
      <table class="db-table"><thead><tr><th scope="col">Category</th><th scope="col"><span class="db-sr">Chart</span></th><th scope="col">${a}</th><th scope="col">${b}</th><th scope="col">Change</th></tr></thead>
      <tbody>${rows.map(r => `<tr><th scope="row">${esc(r.name)}</th><td aria-hidden="true">${bar(r.x, 'db-a')}${bar(r.y, 'db-b')}</td><td>${r.x}</td><td>${r.y}</td><td>${diff(r.x - r.y)}</td></tr>`).join('')}</tbody></table></section>
    <section class="wide"><h4>Where to improve</h4>${list(work, `You have matched or passed ${b} in every category.`)}
      <p class="hint">This compares your own years. It is not an official appraisal score.</p></section>
    <section class="wide"><h4>Going well</h4>${list(good, `No category is ahead of ${b} yet.`)}</section>
    <section class="wide"><h4>Fix before appraisal</h4>${gaps.length ? gaps.map(g => `<details class="db-gap"><summary>${esc(g.text)}: <b>${n(g.items.length, 'entry', 'entries')}</b></summary><ul class="db-list">${g.items.map(r => `<li><div><b>${esc(r.title)}</b><span>${esc(CATS[r.category].name)}</span></div><button type="button" class="sbtn" data-dash-edit="${esc(r.id)}" aria-label="Edit ${esc(r.title)}">Edit</button></li>`).join('')}</ul></details>`).join('') : `<p class="hint">${A ? `Every ${a} entry has its proof and date.` : `No entries in ${a} yet.`}</p>`}</section>
    <section class="wide"><h4>Entries each year</h4><ol class="db-trend">${trend.map(t => `<li><span>${t.v}</span><i style="height:${Math.max(2, t.v / top * 110)}px"></i><small>${t.y}${t.y === thisYear ? '<br>so far' : ''}</small></li>`).join('')}</ol></section>`;
}
window.RecordsDashboard = { html };
})();
