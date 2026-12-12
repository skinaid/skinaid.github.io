import { collection, doc, query, orderBy, limit, getDocs, getDoc, runTransaction, serverTimestamp } from 'https://www.gstatic.com/firebasejs/12.16.0/firebase-firestore.js';
import { $, $$, db, esc, session, errText, fmtDate, msOf, ADMIN_EMAILS } from './core.js?v=2c361933';
import { dialog, registerForm, snack } from './ui.js?v=0c4177b0';
import { dayKey } from './lib.js?v=380592c0';
import { deskSnapshot } from './m-bookings.js?v=106027d0';
import { visits, cases, summarize, kinds, channels, statuses, ages, origins, caseStates, attendance, uuid } from './desk-lib.js?v=945f58a4';

const options = (labels) => Object.entries(labels).map(([key,text]) => `<option value="${esc(key)}">${esc(text)}</option>`).join('');
$('#deskChannel').innerHTML = options({ all: 'Бүгд', ...channels });
$('#deskCaseState').innerHTML = options({ active: 'Шийдээгүй', all: 'Бүгд', ...caseStates });
const sources = { chat: ['messenger_bookings','createdAt','Чатын захиалга'], entries: ['desk_visits','updatedAt','Ажилтны бүртгэл'],
  feedback: ['desk_feedback','updatedAt','Санал хүсэлт'], drafts: ['messenger_drafts','createdAt','Чат'], threads: ['messenger_threads','updatedAt','Яриа'] };
let data = {}, failures = [], capped = false, readLimit = 100, gen = 0, reading = false, readAt = null;
let active = false, tab = 'today', queue = 'today', rows = [], tickets = [], editing = null, writing = false;
const form = $('#deskForm'), modal = $('#deskDialog');
const freshId = () => crypto.randomUUID();
const dateToday = () => dayKey(Date.now());
const line = (title, detail, action = '') => `<div class="desk-row"><div><strong>${esc(title)}</strong><small>${esc(detail)}</small></div>${action}</div>`;
const button = (key,id,title) => `<button type="button" class="btn btn--outline btn--sm" data-${key}="${esc(id)}">${title}</button>`;
const empty = (msg) => `<p class="muted">${esc(msg)}</p>`;
const visitLines = (list) => list.map(r => line(r.service || 'Үйлчилгээ тодорхойгүй',
  [r.date || 'Өдөр тохироогүй', r.time, channels[r.channel], statuses[r.status], r.proof].filter(Boolean).join(' · '),button('visit',r.id,'Дэлгэрэнгүй'))).join('') || empty('Харуулах захиалга алга.');
const caseLines = list => list.map(c => line(c.title, [kinds[c.kind], caseStates[c.state], channels[c.channel], c.owner || 'Хариуцагчгүй'].join(' · '), (c.thread ? button('thread',c.thread,'Яриа') : '') + button('case',c.id,'Нээх'))).join('') || empty('Харуулах санал, хүсэлт алга.');

function render() {
  if (!active || !session.user) return;
  const web = deskSnapshot();
  rows = visits(web.ready ? web.rows : [], data.chat || [], data.entries || []);
  tickets = cases(data.feedback ? (data.drafts || []).filter(d => d.intent === 'complaint') : [], data.feedback || []);
  const issues = [...failures];
  if (!web.ready) issues.push(web.error || 'Сайтын захиалга ачаалж байна');
  const unknown = rows.filter(r => r.proof === 'UB Beauty' && r.status === 'unknown').length;
  if (unknown) issues.push(`Онлайн ${unknown} захиалгын төлөв тодорхойгүй. «Захиалга» хэсгээс шинэчилнэ үү.`);
  const scope = `Эх үүсвэр бүрийн сүүлийн ${readLimit} хүртэлх бүртгэл, «Захиалга»-д ачаалсан сайтын ${web.ready ? web.rows.length : '…'} мөр.`;
  $('#deskHealth').textContent = [reading ? 'Уншиж байна…' : readAt ? 'Шинэчилсэн ' + fmtDate(readAt) : '', scope, ...issues].filter(Boolean).join(' ');
  $('#deskMore').hidden = !capped && !web.capped;
  $('#deskMore').disabled = reading;
  $('#deskReload').disabled = reading;
  $('#deskDate').textContent = dateToday() + ' · Улаанбаатар';
  const today = rows.filter(r => r.date === dateToday() && r.status === 'confirmed').sort((a,b) => String(a.time || '').localeCompare(String(b.time || '')));
  const pending = rows.filter(r => ['new','contacted','pending_confirmation','pending_payment'].includes(r.status));
  const latest = new Map();
  for (const draft of data.drafts || []) {
    if (!latest.has(draft.threadId)) latest.set(draft.threadId,draft);
  }
  const waiting = (data.threads || []).filter(d => {
    const draft = latest.get(d.id);
    return (d.state === 'human' || (draft?.route === 'handoff' && msOf(draft.createdAt) >= msOf(d.lastUserAt))) &&
      msOf(d.lastUserAt) > (msOf(d.lastStaffAt) || 0);
  });
  const open = tickets.filter(d => d.state !== 'closed');
  const tiles = [
    ['today','Өнөөдрийн баталгаажсан цаг',today.length], ['pending','Хүлээгдэж буй захиалга',pending.length],
    ['threads','Ажилтны хариу хүлээж буй чат',waiting.length], ['feedback','Шийдээгүй санал, гомдол',open.length],
  ];
  const unavailable = { today: !web.ready || !data.chat || !data.entries, pending: !web.ready || !data.chat || !data.entries,
    threads: !data.threads || !data.drafts, feedback: !data.feedback || !data.drafts };
  $('#deskMetrics').innerHTML = tiles.map(([key,title,n]) => `<button type="button" aria-pressed="${key === queue}" data-queue="${key}">${title}<strong>${unavailable[key] ? '—' : n}</strong></button>`).join('');
  $('#deskQueueH').textContent = tiles.find(t => t[0] === queue)[1];
  $('#deskQueue').innerHTML = queue === 'feedback' ? caseLines(open) : queue === 'threads'
    ? waiting.map(d => line('Яриа · ' + d.id.slice(-8), 'Сүүлийн мессеж · ' + fmtDate(d.lastUserAt),button('thread',d.id,'Мессеж харах'))).join('') + '<a href="#/messenger">Messenger AI-г нээх</a>'
    : visitLines(queue === 'today' ? today : pending);
  const queryText = $('#deskSearch').value.trim().toLowerCase();
  $('#deskVisits').innerHTML = visitLines(rows.filter(r => ($('#deskChannel').value === 'all' || $('#deskChannel').value === r.channel) && String(r.service || '').toLowerCase().includes(queryText)));
  const state = $('#deskCaseState').value;
  $('#deskCases').innerHTML = caseLines(tickets.filter(c => state === 'all' || (state === 'active' ? c.state !== 'closed' : c.state === state)));
  const client = $('#deskClient').value.trim().toUpperCase();
  const clients = [...new Set(rows.map(r => r.client).filter(Boolean))].sort();
  $('#deskHistory').innerHTML = client ? visitLines(rows.filter(r => r.client === client))
    : clients.map(k => line(k,'',button('client',k,'Түүх харах'))).join('') || empty('Дотоод кодтой бүртгэл алга.');
  const from = $('#deskFrom').value, to = $('#deskTo').value, dim = $('#deskDimension').value;
  const service = $('#deskReportService').value.trim().toLowerCase();
  const selected = rows.filter(r => (!from || r.date >= from) && (!to || (r.date && r.date <= to)) && String(r.service || '').toLowerCase().includes(service));
  const groups = summarize(selected, dim, { channel: channels, origin: origins, age: ages }[dim]);
  const table = groups.map(g => `<tr><th scope="row">${esc(g.label)}</th><td>${g.count}</td><td>${g.confirmed}</td><td>${g.cancelled}</td><td>${g.arrived}</td></tr>`).join('');
  $('#deskReport').innerHTML = from && to && from > to ? empty('Дуусах өдөр эхлэх өдрөөс өмнө байна.') : !table ? empty('Энэ хугацаанд бүртгэл алга.')
    : `<p>${selected.length} бүртгэл</p><div class="ms-tbl-wrap" tabindex="0"><table class="ms-tbl"><thead><tr><th>Ангилал</th><th>Нийт</th><th>Баталгаажсан</th><th>Цуцалсан</th><th>Ирсэн</th></tr></thead><tbody>${table}</tbody></table></div>`;
}

async function refresh() {
  if (!active || !session.user) return;
  const token = ++gen;
  reading = true; render();
  const next = {}, errors = [];
  let more = false;
  await Promise.all(Object.entries(sources).map(async ([key,[name,field,label]]) => {
    try {
      const snap = await getDocs(query(collection(db,name), orderBy(field,'desc'), limit(readLimit + 1)));
      next[key] = snap.docs.slice(0,readLimit).map(d => {
        const x = d.data();
        if (key === 'drafts') return { id: d.id, intent: x.intent, route: x.route, threadId: x.threadId, createdAt: x.createdAt };
        if (key === 'threads') return { id: d.id, state: x.state, lastUserAt: x.lastUserAt, lastStaffAt: x.lastStaffAt };
        return { ...x, id: d.id };
      });
      more ||= snap.size > readLimit;
    } catch (e) { errors.push(label + ' — ' + errText(e)); }
  }));
  if (token !== gen || !session.user) return;
  // Хаасан гомдол жагсаалтын хязгаараас гарсан ч дахин «Шинэ» болж харагдахгүй.
  if (next.drafts && next.feedback && next.feedback.length >= readLimit) {
    const known = new Set(next.feedback.map(d => d.id));
    const missing = next.drafts.filter(d => d.intent === 'complaint' && !known.has('draft_' + d.id));
    try {
      const docs = await Promise.all(missing.map(d => getDoc(doc(db,'desk_feedback','draft_' + d.id))));
      next.feedback.push(...docs.filter(d => d.exists()).map(d => ({...d.data(),id:d.id})));
    } catch (e) { delete next.drafts; errors.push('Чатын гомдол — ' + errText(e)); }
  }
  if (token !== gen || !session.user) return;
  data = next; failures = errors; capped = more; reading = false; readAt = new Date(); render();
}
export function route(on) {
  const enter = on && !active;
  active = on;
  if (!on) return;
  const path = location.hash.split('/')[2];
  tab = ['visits','cases','clients','report'].includes(path) ? path : 'today';
  for (const panel of $$('[data-desk]')) panel.hidden = panel.dataset.desk !== tab;
  for (const a of $$('#deskNav a')) {
    if (a.hash === (tab === 'today' ? '#/desk' : '#/desk/' + tab)) a.setAttribute('aria-current','page');
    else a.removeAttribute('aria-current');
  }
  if (enter) refresh(); else render();
}

let messageGen = 0, currentThread = '';
async function showMessages(thread) {
  if (!session.user || !/^[0-9a-f]{64}$/.test(thread)) return;
  currentThread = thread;
  const n = ++messageGen, box = $('#deskMessages');
  box.textContent = 'Мессеж ачаалж байна…';
  $('#deskChatDialog').showModal();
  try {
    const snap = await getDocs(query(collection(db,'messenger_threads',thread,'messages'),orderBy('sentAt','desc'),limit(12)));
    if (n !== messageGen) return;
    const roles = { user:'Үйлчлүүлэгч', staff:'Ажилтан', bot:'Messenger AI', automation:'Автомат хариу' };
    box.innerHTML = snap.docs.reverse().map(doc => {
      const m = doc.data();
      return line(roles[m.role] || 'Мессеж',fmtDate(m.sentAt) + ' · ' + (m.text || 'Хавсралт эсвэл үйлдэл'));
    }).join('') || empty('Хадгалагдсан мессеж алга.');
  } catch (e) { if (n === messageGen) box.textContent = errText(e); }
}
$('#deskThreadCase').onclick = () => {
  $('#deskChatDialog').close(); editor('case',null,currentThread);
};
$('#deskChatDialog').addEventListener('close',() => {messageGen++; $('#deskMessages').replaceChildren();});
const input = (name,label,value='',max=80,extra='') => `<label>${label}<input name="${name}" value="${esc(value)}" maxlength="${max}" ${extra}></label>`;
const select = (name,label,labels,value) => `<label>${label}<select name="${name}">${Object.entries(labels).map(([k,t]) => `<option value="${esc(k)}"${k === value ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
function editor(type,id,thread = '') {
  if (!session.user || writing || modal.open) return;
  const feedback = type === 'case', collectionName = feedback ? 'desk_feedback' : 'desk_visits';
  const saved = (feedback ? data.feedback : data.entries)?.find(x => x.id === id);
  const row = feedback ? tickets.find(x => x.id === id) : rows.find(x => x.id === id);
  const d = { ...row, ...saved };
  const manual = saved?.manual ?? !row;
  editing = { type, id: id || freshId(), collectionName, version: saved?.version || 0, thread: d.thread || thread, manual, isNew: !id, dirty: false };
  const fields = feedback ? [
    input('title','Товч утга',d.title,120,'required'), select('kind','Төрөл',kinds,d.kind || 'request'),
    select('channel','Ирсэн суваг',channels,d.channel || (thread ? 'messenger' : 'phone')), select('state','Төлөв',caseStates,d.state || 'open'),
    input('subject','Санал хамаарах ажилтан',d.subject,60), input('owner','Хариуцах ажилтан',d.owner,60), input('note','Авсан арга хэмжээ',d.note,500),
  ] : [
    manual ? select('channel','Цаг авсан суваг',{phone:channels.phone, clinic:channels.clinic},d.channel) : '',
    manual && !id ? input('ubId','UB Beauty-ийн захиалгын дугаар (байвал)','',36) : '',
    manual ? input('service','Үйлчилгээ',d.service,120,'required') + input('date','Үзүүлэх өдөр',d.date || dateToday(),10,'type="date" required') + input('time','Үзүүлэх цаг',d.time,5,'type="time"') +
      select('recordedStatus','Ажилтны бүртгэсэн төлөв', { pending_confirmation:statuses.pending_confirmation, confirmed:statuses.confirmed, cancelled:statuses.cancelled },d.recordedStatus) : '',
    select('origin','Анх хаанаас мэдсэн',origins,d.origin || 'unknown'), select('attendance','Ирц',attendance,d.attendance),
    input('client','Эмнэлгийн дотоод код',d.client,32,'pattern="[A-Za-z0-9_\\-]{1,32}"'), select('age','Насны бүлэг',ages,d.age),
    input('country','Улс',d.country,60),input('region','Аймаг, хот',d.region,60),
  ];
  $('#deskEditH').textContent = feedback ? 'Санал, хүсэлт' : manual ? 'Ажилтны бүртгэл' : d.service || 'Захиалгын мэдээлэл';
  $('#deskFields').innerHTML = fields.join('') + '<p class="desk-help">Нэр, утас, регистр, онош болон чатын эх бичвэр оруулахгүй.</p>';
  $('#deskErr').textContent = ''; modal.showModal();
}
async function cancelEditor() {
  if (writing) return;
  if (editing?.dirty && !await dialog({ title:'Засварыг орхих уу?',body:'Бичсэн өөрчлөлтийг хадгалаагүй байна.',confirm:'Орхих',cancel:'Үргэлжлүүлэх' })) return;
  editing = null; modal.close();
}
form.addEventListener('input',() => { if (editing) editing.dirty = true; });
modal.addEventListener('cancel',e => { e.preventDefault(); cancelEditor(); });
$('#deskCancel').onclick = cancelEditor;
form.onsubmit = async e => {
  e.preventDefault();
  if (!editing || writing || !session.user) return;
  const ed = editing, user = session.user, values = Object.fromEntries([...new FormData(form)].map(([k,v]) => [k,v.trim()]));
  let id = ed.id;
  if (ed.type === 'visit') {
    if (values.ubId) {
      const ub = values.ubId.toLowerCase();
      if (!uuid.test(ub)) { $('#deskErr').textContent = 'UB Beauty-ийн захиалгын дугаарыг бүтнээр оруулна уу.'; return; }
      id = 'ub_' + ub;
      if (rows.some(r => r.id === id)) { $('#deskErr').textContent = 'Энэ дугаар бүртгэлд байна. Тухайн мөрийн «Дэлгэрэнгүй»-г нээнэ үү.'; return; }
    }
    delete values.ubId; values.client = values.client.toUpperCase(); values.manual = ed.manual;
  }
  if (ed.type === 'case') values.thread = ed.thread;
  const ref = doc(db,ed.collectionName,id);
  writing = true; $('#deskFields').disabled = true; $('#deskSave').disabled = true; $('#deskCancel').disabled = true;
  try {
    await runTransaction(db,async tx => {
      const prev = await tx.get(ref);
      if (editing !== ed || session.user !== user) throw new Error('session_changed');
      if ((prev.data()?.version || 0) !== ed.version) throw new Error('desk_stale');
      const stamp = serverTimestamp();
      tx.set(ref,{ ...values, createdAt: prev.data()?.createdAt || stamp, updatedAt: stamp, updatedBy: user.email, version: ed.version + 1 });
    });
    if (editing !== ed) return;
    editing = null; modal.close(); snack('Бүртгэлийг хадгаллаа.'); await refresh();
  } catch (err) {
    if (editing === ed) $('#deskErr').textContent = err.message === 'desk_stale' ? 'Бүртгэл өөрчлөгдсөн байна. Буцаж шинэчлээд дахин нээнэ үү.' : errText(err);
  } finally {
    if (session.user === user) { writing = false; $('#deskFields').disabled = false; $('#deskSave').disabled = false; $('#deskCancel').disabled = false; }
  }
};
$('#view-desk').addEventListener('click',e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.queue) { queue = b.dataset.queue; render(); $(`[data-queue="${queue}"]`).focus(); }
  if (b.dataset.thread) showMessages(b.dataset.thread);
  if (b.dataset.visit || b.id === 'deskNewVisit') editor('visit',b.dataset.visit);
  if (b.dataset.case || b.id === 'deskNewCase') editor('case',b.dataset.case);
  if (b.dataset.client) { $('#deskClient').value = b.dataset.client; render(); $('#deskClient').focus(); }
});
$('#deskReload').onclick = refresh;
$('#deskMore').onclick = () => { if (deskSnapshot().capped) $('#bkMore').click(); readLimit += 100; refresh(); };
$('#view-desk').addEventListener('input',e => { if (!modal.contains(e.target)) render(); });
window.addEventListener('desk-bookings',render);
registerForm('desk',{ bar:false,isDirty:() => Boolean(editing?.dirty) });
export function reset() {
  gen++; active = false; reading = false; readAt = null; data = {}; failures = []; rows = []; tickets = []; capped = false;
  readLimit = 100; queue = 'today'; editing = null; writing = false;
  messageGen++; if ($('#deskChatDialog').open) $('#deskChatDialog').close();
  if (modal.open) modal.close();
  $('#deskFields').disabled = false; $('#deskFields').replaceChildren();
  systemGen++; $('#deskSystem').open = false; $('#deskSystemInfo').replaceChildren();
  for (const id of ['deskMetrics','deskQueue','deskCases','deskVisits','deskHistory','deskReport','deskErr','deskHealth']) $('#'+id).replaceChildren();
  for (const c of $$('#view-desk input')) c.value = '';
  for (const c of $$('#view-desk select')) c.selectedIndex = 0;
  $('#deskSave').disabled = false; $('#deskCancel').disabled = false;
}

let systemGen = 0;
async function systemStatus() {
  if (!session.user || !$('#deskSystem').open) return;
  const n = ++systemGen, out = $('#deskSystemInfo');
  out.textContent = 'Уншиж байна…';
  const [catalog,messenger,audit] = await Promise.allSettled([
    getDoc(doc(db,'settings','catalog')), getDoc(doc(db,'messenger_settings','main')),
    getDocs(query(collection(db,'messenger_audit'),orderBy('at','desc'),limit(8))),
  ]);
  if (n !== systemGen || !session.user) return;
  const details = (result,fn) => result.status === 'fulfilled' ? fn(result.value) : errText(result.reason);
  out.innerHTML = line('Админы эрхтэй бүртгэл',ADMIN_EMAILS.join(', ')) +
    line('Каталогийн сүүлийн шинэчлэлт',details(catalog,s => fmtDate(s.data()?.updatedAt))) +
    line('Messenger AI',details(messenger,s => ({shadow:'Сүүдэр',auto:'Автомат',off:'Унтраалттай'})[s.data()?.mode] || 'Тохиргоо бүртгэгдээгүй')) +
    '<h3>Messenger тохиргооны сүүлийн өөрчлөлт</h3>' +
    (audit.status === 'fulfilled' ? audit.value.docs.map(s => line(fmtDate(s.data().at),s.data().by || 'Систем')).join('') || empty('Өөрчлөлт алга.') : empty(errText(audit.reason)));
}
$('#deskSystem').addEventListener('toggle',systemStatus);
$('#deskSystemReload').onclick = systemStatus;
