// Админы ажлын самбарын өгөгдөл. Үйлчлүүлэгчийн нэр, утсаар мөр нэгтгэхгүй.
export const channels = { web: 'Вэб', messenger: 'Messenger', phone: 'Утас', clinic: 'Эмнэлэгт' };
export const origins = { unknown: 'Тодорхойгүй', reel: 'Рийл', instagram: 'Instagram', facebook: 'Facebook', messenger: 'Messenger', google: 'Google', friend: 'Танилаасаа', other: 'Бусад' };
export const statuses = { new: 'Шинэ хүсэлт', contacted: 'Холбогдсон', confirmed: 'Баталгаажсан', pending_confirmation: 'Батлахыг хүлээж буй', pending_payment: 'Төлбөр хүлээж буй', cancelled: 'Цуцалсан', unknown: 'Төлөв тодорхойгүй' };
export const ages = { unknown: 'Мэдээлэлгүй', under18: '18-аас доош', '18-24': '18–24', '25-34': '25–34', '35-44': '35–44', '45-54': '45–54', '55+': '55 ба түүнээс дээш' };
export const kinds = { complaint: 'Гомдол', idea: 'Сайжруулах санаа', request: 'Хүсэлт', staff: 'Ажилтанд өгсөн санал' };
export const caseStates = { open: 'Шинэ', working: 'Шийдэж байгаа', closed: 'Шийдсэн' };
export const attendance = { unknown: 'Бүртгээгүй', arrived: 'Ирсэн', missed: 'Ирээгүй' };
export const uuid = /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const ubKey = (id, fallback) => uuid.test(String(id).toLowerCase()) ? 'ub_' + id.toLowerCase() : fallback;
const knownStatus = s => Object.hasOwn(statuses, s) ? s : 'unknown';

export function visits(web, chat, entries) {
  const rows = new Map();
  for (const b of web) {
    const online = b.source === 'ub';
    const id = online ? ubKey(b.ubId, 'w_' + b.id) : 'w_' + b.id;
    rows.set(id, { id, date: b.date, time: b.time, service: b.service, origin: b.origin, channel: 'web',
      status: knownStatus(online ? b.liveStatus : b.status), proof: online ? 'UB Beauty' : 'Сайтын хүсэлт' });
  }
  for (const b of chat) {
    const id = ubKey(b.bookingId, 'm_' + b.id);
    const webRow = rows.get(id);
    rows.set(id, { id, date: b.date, time: b.label, service: b.serviceName, channel: 'messenger', origin: webRow?.origin,
      status: knownStatus(b.status), proof: 'Чатын бүртгэл' });
    // Ижил дугаарт UB-ийн сүүлийн уншилт байгаа бол хуучин чатын төлвөөс давуу.
    if (webRow?.proof === 'UB Beauty' && webRow.status !== 'unknown') {
      Object.assign(rows.get(id), { date: webRow.date, time: webRow.time, status: webRow.status, proof: webRow.proof });
    }
  }
  for (const d of entries) {
    let row = rows.get(d.id);
    if (!row && d.manual) {
      row = { id: d.id, date: d.date, time: d.time, service: d.service, channel: d.channel, status: knownStatus(d.recordedStatus), proof: 'Ажилтны бүртгэл' };
      rows.set(d.id, row);
    }
    if (!row) continue;
    if (d.origin !== 'unknown') row.origin = d.origin;
    Object.assign(row, { age: d.age, country: d.country, region: d.region, client: d.client, attendance: d.attendance });
  }
  return [...rows.values()].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || String(a.time || '').localeCompare(String(b.time || '')));
}

export function cases(drafts, saved) {
  const all = new Map(saved.map(d => [d.id, d]));
  for (const d of drafts) {
    const id = 'draft_' + d.id;
    if (!all.has(id)) all.set(id, { id, kind: 'complaint', state: 'open', channel: 'messenger', title: 'Чатаар ирсэн гомдол', thread: d.threadId || '', createdAt: d.createdAt, owner: '', note: '' });
  }
  return [...all.values()].sort((a,b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
}

export function summarize(rows, field, labels = {}) {
  const groups = new Map();
  for (const row of rows) {
    const key = row[field] || 'unknown';
    const label = Object.hasOwn(labels, key) ? labels[key] : key === 'unknown' ? 'Мэдээлэлгүй' : key;
    const group = groups.get(label) || { label, count: 0, confirmed: 0, cancelled: 0, arrived: 0 };
    group.count++;
    if (row.status === 'confirmed') group.confirmed++;
    if (row.status === 'cancelled') group.cancelled++;
    if (row.attendance === 'arrived') group.arrived++;
    groups.set(label, group);
  }
  return [...groups.values()].sort((a,b) => b.count - a.count);
}
