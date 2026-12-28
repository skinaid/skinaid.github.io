// Тестийн туслах (тест биш): Google-ийн санах ойн ХУУРАМЧ сервер — `fetch`-ийн оронд тарина. api/_lib/consult/-ийн
// ашигладаг endpoint-ууд л: OAuth token (код солих, refresh), revoke, Calendar events (insert / get / patch / delete), Gmail send,
// Meet spaces (унших, нэвтрэх дүрэм солих).
// Бодит Google-ийн зан төлөвөөс тест хийхэд хэрэгтэйг нь дуурайна:
//   · revoke нь тухайн ХАЯГИЙН энэ апп-д өгсөн зөвшөөрлийг БҮХЭЛД нь цуцална (тэр хаягийн бүх token хүчингүй болно);
//   · ижил id-тай тэмдэглэл дахин үүсгэхэд 409; устгасныг дахин устгахад 410;
//   · тэмдэглэл өөрчлөхөд (patch) зочдын жагсаалт БҮТНЭЭРЭЭ солигдоно: нэмэгдсэнд урилга, хасагдсанд цуцалсан мэдэгдэл, цаг
//     өөрчлөгдвөл үлдсэнд нь шинэчилсэн мэдэгдэл; Meet холбоос хэвээр;
//   · зөвшөөрөл (scope) дутуу token-д 403 insufficientPermissions; хүчингүй token-д 401.
// Хүсэлтийн ХЭЛБЭРИЙГ жинхэнэ Google-ээс ХАТУУ шалгана (манай илгээдэг хэлбэрээс гажвал тест унана): token / revoke = form
// толгойтой; Calendar / Gmail = JSON толгойтой; тэмдэглэл = зөв id ([a-v0-9]{5,}), эхлэх < дуусах, зөв зочид, Meet хүсэлт бол
// requestId + hangoutsMeet; захидал = base64url, нэг To, From = token-ий хаяг.
// Бүх хаяг, нэр, token ЗОХИОМОЛ. Сүлжээгүй.
import './_no-network.mjs';

export const FAKE_CLIENT_ID = '123456789012-abcdefghijklmnopqrstuvwxyz012345.apps.googleusercontent.com';
export const FAKE_CLIENT_SECRET = 'fake-client-secret-0123456789';
const CAL = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
const MEET = 'https://meet.googleapis.com/v2/spaces';
export const SCOPES = Object.freeze({
  calendar: 'https://www.googleapis.com/auth/calendar.events', gmail: 'https://www.googleapis.com/auth/gmail.send', meet: 'https://www.googleapis.com/auth/meetings.space.settings',
});
const b64 = (o) => Buffer.from(JSON.stringify(o), 'utf8').toString('base64url');

export function createFakeGoogle({ clientId = FAKE_CLIENT_ID, clientSecret = FAKE_CLIENT_SECRET, redirectUri = 'https://www.skinaid.mn/api/consult-google', now = () => Date.now() } = {}) {
  let seq = 0;
  const codes = new Map();      // код → { email, verified, scopes, idToken }
  const refresh = new Map();    // refresh token → { email, scopes }
  const access = new Map();     // access token → { email, scopes, exp }
  const events = new Map();     // id → тэмдэглэл (status: confirmed | cancelled)
  const spaces = new Map();     // Meet-ийн код → { name, accessType }
  const calls = [];             // { url, method, headers, body }
  const invitations = [];       // { id, to: [...], kind: 'invite' | 'update' | 'cancel' } — Google-ийн зочдод явуулсан захидал
  const mails = [];             // { to, subject, mime }
  const failNext = [];          // { match(url, init), status, body } | { match, throw }
  // meet: ready | pending | failure | refused | none; meetApi: true | false («Google Meet API» идэвхжүүлээгүй төсөл)
  const opts = { meet: 'ready', pendingReads: 1, meetApi: true };

  const reply = (status, body) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const apiErr = (status, reason, st) => reply(status, { error: { code: status, message: `fake ${reason} for someone@example.invalid`, status: st, errors: [{ domain: 'global', reason, message: 'fake' }] } });
  const ctype = (init) => String((init.headers ?? {})['Content-Type'] ?? '');
  const isForm = (init) => /^application\/x-www-form-urlencoded\b/i.test(ctype(init));
  const isJson = (init) => /^application\/json\b/i.test(ctype(init));
  const parse = (init) => { try { const v = JSON.parse(init.body); return v && typeof v === 'object' ? v : null; } catch { return null; } };
  /** Тэмдэглэлийн биеийн шалгалт → Google-ийн алдааны код ('' = зөв) */
  const badEvent = (body) => {
    if (typeof body.id !== 'string' || !/^[a-v0-9]{5,1024}$/.test(body.id)) return 'invalid';
    const priv = body.extendedProperties && body.extendedProperties.private;
    if (priv && !Object.values(priv).every((v) => typeof v === 'string' && v.length <= 1024)) return 'invalid';
    const at = (x) => (x && typeof x === 'object' && typeof x.dateTime === 'string' ? Date.parse(x.dateTime) : NaN);
    if (Number.isNaN(at(body.start)) || Number.isNaN(at(body.end))) return 'required';
    if (!(at(body.start) < at(body.end))) return 'timeRangeEmpty';
    if (body.attendees !== undefined && !Array.isArray(body.attendees)) return 'invalid';
    for (const a of body.attendees ?? []) if (!a || typeof a.email !== 'string' || !/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(a.email)) return 'invalid';
    if (body.conferenceData !== undefined) {
      const cr = body.conferenceData && body.conferenceData.createRequest;
      if (!cr || typeof cr.requestId !== 'string' || !cr.requestId || !cr.conferenceSolutionKey || cr.conferenceSolutionKey.type !== 'hangoutsMeet') return 'invalid';
    }
    return '';
  };
  const badQuery = (u) => (u.searchParams.has('sendUpdates') && !['all', 'externalOnly', 'none'].includes(u.searchParams.get('sendUpdates')))
    || (u.searchParams.has('conferenceDataVersion') && !['0', '1'].includes(u.searchParams.get('conferenceDataVersion')));
  const bearer = (init) => {
    const m = /^Bearer (.+)$/.exec(init.headers?.Authorization ?? '');
    const t = m && access.get(m[1]);
    return t && t.exp > now() ? t : null;
  };
  /** Зочны бичлэг: ирсэн хариу (responseStatus) нь хадгалагдана; хаяг жижиг үсгээр */
  const guest = (a) => ({ responseStatus: 'needsAction', ...a, email: String(a.email).toLowerCase(), optional: a.optional === true ? true : undefined });
  const newAccess = (grant) => {
    const token = `ya29.fake-access-${++seq}`;
    access.set(token, { email: grant.email, scopes: grant.scopes, exp: now() + 3599_000 });
    return token;
  };
  const meetOf = (id, mode) => {
    const link = `https://meet.google.com/abc-${id.slice(1, 5)}-xyz`;
    if (mode === 'ready') return { hangoutLink: link, conferenceData: { createRequest: { requestId: id, conferenceSolutionKey: { type: 'hangoutsMeet' }, status: { statusCode: 'success' } }, entryPoints: [{ entryPointType: 'video', uri: link, label: link.slice(8) }], conferenceId: link.slice(24) } };
    if (mode === 'pending') return { conferenceData: { createRequest: { requestId: id, conferenceSolutionKey: { type: 'hangoutsMeet' }, status: { statusCode: 'pending' } } } };
    if (mode === 'failure') return { conferenceData: { createRequest: { requestId: id, conferenceSolutionKey: { type: 'hangoutsMeet' }, status: { statusCode: 'failure' } } } };
    return {};
  };

  async function fetchImpl(url, init = {}) {
    const u = new URL(String(url));
    const method = init.method ?? 'GET';
    calls.push({ url: String(url), method, headers: { ...(init.headers ?? {}) }, body: init.body });
    const f = failNext.findIndex((x) => x.match(String(url), init));
    if (f >= 0) {
      const x = failNext.splice(f, 1)[0];
      if (x.throw) throw x.throw;
      return reply(x.status, x.body);
    }
    const base = `${u.origin}${u.pathname}`;

    if (base === 'https://oauth2.googleapis.com/token' && method === 'POST') {
      if (!isForm(init)) return reply(400, { error: 'invalid_request', error_description: 'Bad content type' });
      const p = new URLSearchParams(String(init.body ?? ''));
      if (p.get('client_id') !== clientId || p.get('client_secret') !== clientSecret) return reply(401, { error: 'invalid_client', error_description: 'The OAuth client was not found.' });
      if (p.get('grant_type') === 'authorization_code') {
        const c = codes.get(p.get('code'));
        if (!c || p.get('redirect_uri') !== redirectUri) return reply(400, { error: 'invalid_grant', error_description: 'Bad Request' });
        codes.delete(p.get('code'));   // код нэг удаагийн
        const out = { access_token: newAccess(c), expires_in: 3599, scope: ['openid', 'https://www.googleapis.com/auth/userinfo.email', ...c.scopes].join(' '), token_type: 'Bearer' };
        if (c.refresh !== false) {
          const rt = `1//fake-refresh-${++seq}`;
          refresh.set(rt, { email: c.email, scopes: c.scopes });
          out.refresh_token = rt;
        }
        // Хугацаатай зөвшөөрөл (Google Cloud төсөл «Testing» горимд): утгыг ХЭВЭЭР нь дамжуулна (буруу хэлбэрийг ч тестэд өгч болно)
        if (c.refreshExpiresIn !== undefined) out.refresh_token_expires_in = c.refreshExpiresIn;
        if (c.idToken !== false) out.id_token = `${b64({ alg: 'RS256', kid: 'fake' })}.${b64({ iss: 'https://accounts.google.com', aud: c.aud ?? clientId, sub: `sub-${c.email}`, email: c.email, email_verified: c.verified, iat: Math.floor(now() / 1000), exp: Math.floor(now() / 1000) + 3600 })}.fake-signature`;
        return reply(200, out);
      }
      if (p.get('grant_type') === 'refresh_token') {
        const g = refresh.get(p.get('refresh_token'));
        if (!g) return reply(400, { error: 'invalid_grant', error_description: 'Token has been expired or revoked.' });
        return reply(200, { access_token: newAccess(g), expires_in: 3599, scope: g.scopes.join(' '), token_type: 'Bearer' });
      }
      return reply(400, { error: 'unsupported_grant_type' });
    }

    if (base === 'https://oauth2.googleapis.com/revoke' && method === 'POST') {
      if (!isForm(init)) return reply(400, { error: 'invalid_request', error_description: 'Bad content type' });
      const token = new URLSearchParams(String(init.body ?? '')).get('token');
      const g = refresh.get(token) || access.get(token);
      if (!g) return reply(400, { error: 'invalid_token', error_description: 'Token expired or revoked' });
      // Тэр хаягийн энэ апп-д өгсөн зөвшөөрөл бүхэлдээ цуцлагдана
      for (const [k, v] of refresh) if (v.email === g.email) refresh.delete(k);
      for (const [k, v] of access) if (v.email === g.email) access.delete(k);
      return reply(200, {});
    }

    if (base === CAL || base.startsWith(`${CAL}/`)) {
      const t = bearer(init);
      if (!t) return apiErr(401, 'authError', 'UNAUTHENTICATED');
      if (!t.scopes.includes('https://www.googleapis.com/auth/calendar.events')) return apiErr(403, 'insufficientPermissions', 'PERMISSION_DENIED');
      const id = base === CAL ? '' : decodeURIComponent(base.slice(CAL.length + 1));
      if (badQuery(u)) return apiErr(400, 'invalid', 'INVALID_ARGUMENT');
      if (!id && method === 'POST') {
        const body = isJson(init) ? parse(init) : null;
        if (!body) return apiErr(400, 'parseError', 'INVALID_ARGUMENT');
        const bad = badEvent(body);
        if (bad) return apiErr(400, bad, 'INVALID_ARGUMENT');
        if (events.has(body.id)) return apiErr(409, 'duplicate', 'ALREADY_EXISTS');
        if (opts.meet === 'refused' && body.conferenceData) return apiErr(400, 'invalid', 'INVALID_ARGUMENT');
        const withMeet = u.searchParams.get('conferenceDataVersion') === '1' && body.conferenceData;
        const ev = {
          kind: 'calendar#event', status: 'confirmed', htmlLink: `https://www.google.com/calendar/event?eid=${body.id}`, organizer: { email: t.email, self: true },
          ...body, attendees: (body.attendees ?? []).map(guest), ...(withMeet ? meetOf(body.id, opts.meet) : { conferenceData: undefined }), reads: 0,
        };
        events.set(body.id, ev);
        if (u.searchParams.get('sendUpdates') === 'all') invitations.push({ id: body.id, kind: 'invite', from: t.email, to: (body.attendees ?? []).map((a) => a.email) });
        return reply(200, { ...ev, reads: undefined });
      }
      const ev = events.get(id);
      if (method === 'GET') {
        if (!ev) return apiErr(404, 'notFound', 'NOT_FOUND');
        ev.reads += 1;
        if (opts.meet === 'pending' && ev.status === 'confirmed' && ev.reads >= opts.pendingReads) Object.assign(ev, meetOf(id, 'ready'));
        return reply(200, { ...ev, reads: undefined });
      }
      if (method === 'PATCH') {
        const body = isJson(init) ? parse(init) : null;
        if (!body) return apiErr(400, 'parseError', 'INVALID_ARGUMENT');
        if (!ev) return apiErr(404, 'notFound', 'NOT_FOUND');
        // Хатуу: манай код цуцлагдсан тэмдэглэлийг өөрчлөх, БАЙГАА Meet-ийг солих ёсгүй
        if (ev.status === 'cancelled' || (body.id !== undefined && body.id !== id)) return apiErr(400, 'invalid', 'INVALID_ARGUMENT');
        if (body.conferenceData !== undefined) {
          if (ev.hangoutLink || Object.keys(body).length !== 1 || badEvent({ ...ev, conferenceData: body.conferenceData }) || u.searchParams.get('conferenceDataVersion') !== '1') return apiErr(400, 'invalid', 'INVALID_ARGUMENT');
          // Жинхэнэ Google: өмнөхтэй ижил requestId-г ҮЛ ТООНО
          const { requestId } = body.conferenceData.createRequest;
          if (requestId !== ev.conferenceData?.createRequest.requestId) {
            Object.assign(ev, meetOf(id, opts.meet), { reads: 0 });
            if (ev.conferenceData) ev.conferenceData.createRequest.requestId = requestId;
          }
          return reply(200, { ...ev, reads: undefined });
        }
        const next = { ...ev, ...body, id, extendedProperties: { private: { ...ev.extendedProperties?.private, ...body.extendedProperties?.private } } };
        const bad = badEvent({ ...next, conferenceData: undefined });
        if (bad) return apiErr(400, bad, 'INVALID_ARGUMENT');
        const before = (ev.attendees ?? []).map((a) => a.email);
        next.attendees = (next.attendees ?? []).map(guest);
        const after = next.attendees.map((a) => a.email);
        const moved = next.start.dateTime !== ev.start.dateTime || next.end.dateTime !== ev.end.dateTime;
        Object.assign(ev, next);
        if (u.searchParams.get('sendUpdates') === 'all') {
          const tell = (kind, to) => { if (to.length) invitations.push({ id, kind, from: t.email, to }); };
          tell('cancel', before.filter((e) => !after.includes(e)));
          tell('invite', after.filter((e) => !before.includes(e)));
          if (moved) tell('update', after.filter((e) => before.includes(e)));
        }
        return reply(200, { ...ev, reads: undefined });
      }
      if (method === 'DELETE') {
        if (!ev) return apiErr(404, 'notFound', 'NOT_FOUND');
        if (ev.status === 'cancelled') return apiErr(410, 'deleted', 'GONE');
        ev.status = 'cancelled';
        if (u.searchParams.get('sendUpdates') === 'all') invitations.push({ id, kind: 'cancel', from: t.email, to: (ev.attendees ?? []).map((a) => a.email) });
        return reply(204);
      }
    }

    if (base === 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send' && method === 'POST') {
      const t = bearer(init);
      if (!t) return apiErr(401, 'authError', 'UNAUTHENTICATED');
      if (!t.scopes.includes('https://www.googleapis.com/auth/gmail.send')) return apiErr(403, 'insufficientPermissions', 'PERMISSION_DENIED');
      const sent = isJson(init) ? parse(init) : null;
      if (!sent) return apiErr(400, 'parseError', 'INVALID_ARGUMENT');
      if (typeof sent.raw !== 'string' || !/^[A-Za-z0-9_-]+$/.test(sent.raw)) return apiErr(400, 'invalidArgument', 'INVALID_ARGUMENT');
      const mime = Buffer.from(sent.raw, 'base64url').toString('utf8');
      const cut = mime.indexOf('\r\n\r\n');
      const head = cut < 0 ? '' : mime.slice(0, cut).replace(/\r\n(?=[ \t])/g, '');
      const tos = [...head.matchAll(/^To: <([^>]+)>$/gm)].map((m) => m[1]);
      const from = (/^From: .*<([^>]+)>$/m.exec(head) ?? [])[1] ?? '';
      // Жинхэнэ Gmail: хүлээн авагчгүй бол 400; From-ыг холбосон хаягаар СОЛЬДОГ — энд хатуу: манай код холбосон хаягаараа л илгээнэ
      if (tos.length !== 1 || /^(?:Cc|Bcc):/mi.test(head) || from !== t.email) return apiErr(400, 'invalidArgument', 'INVALID_ARGUMENT');
      const to = tos[0];
      mails.push({ from: t.email, to, mime });
      return reply(200, { id: `msg-${++seq}`, threadId: `thr-${seq}`, labelIds: ['SENT'] });
    }

    if (base.startsWith(`${MEET}/`) && (method === 'GET' || method === 'PATCH')) {
      const t = bearer(init);
      const err = (status, st, reason) => reply(status, { error: { code: status, message: 'fake for someone@example.invalid', status: st, details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason, domain: 'googleapis.com' }] } });
      if (!t) return err(401, 'UNAUTHENTICATED', 'ACCESS_TOKEN_EXPIRED');
      if (!opts.meetApi) return err(403, 'PERMISSION_DENIED', 'SERVICE_DISABLED');
      if (!t.scopes.includes(SCOPES.meet)) return err(403, 'PERMISSION_DENIED', 'ACCESS_TOKEN_SCOPE_INSUFFICIENT');
      const key = base.slice(MEET.length + 1);
      const code = method === 'GET' ? key : [...spaces].find(([, v]) => v.name === `spaces/${key}`)?.[0];
      const known = [...events.values()].some((e) => e.hangoutLink === `https://meet.google.com/${code}`);
      if (!code || !known) return reply(404, { error: { code: 404, message: 'fake', status: 'NOT_FOUND' } });
      if (!spaces.has(code)) spaces.set(code, { name: `spaces/fake_${code}`, accessType: 'TRUSTED' });
      const s = spaces.get(code);
      if (method === 'PATCH') {
        const body = isJson(init) ? parse(init) : null;
        const to = body && body.config && body.config.accessType;
        if (u.searchParams.get('updateMask') !== 'config.accessType' || !['OPEN', 'TRUSTED', 'RESTRICTED'].includes(to)) return reply(400, { error: { code: 400, message: 'fake', status: 'INVALID_ARGUMENT' } });
        s.accessType = to;
      }
      return reply(200, { name: s.name, meetingUri: `https://meet.google.com/${code}`, meetingCode: code, config: { accessType: s.accessType, entryPointAccess: 'ALL' } });
    }

    throw new Error(`fake google: ${method} ${u.origin}${u.pathname}`);
  }

  return {
    fetchImpl, calls, events, spaces, invitations, mails, failNext, opts, refresh, access,
    /** Хүн календариас гараар устгасныг дуурайна (зочдод Google өөрөө мэдэгдэнэ) */
    dropByHand(id) {
      const ev = events.get(id);
      ev.status = 'cancelled';
      invitations.push({ id, kind: 'cancel', from: ev.organizer.email, to: ev.attendees.map((a) => a.email) });
    },
    /** Зөвшөөрлийн дэлгэц дээр «Зөвшөөрөх» дарсныг дуурайна → буцах хаягт ирэх `code` */
    issueCode({ email, verified = true, scopes = ['https://www.googleapis.com/auth/calendar.events', 'https://www.googleapis.com/auth/gmail.send'], refresh: r, idToken, aud, refreshExpiresIn } = {}) {
      const code = `4/fake-code-${++seq}`;
      codes.set(code, { email, verified, scopes, refresh: r, idToken, aud, refreshExpiresIn });
      return code;
    },
    /** Эзэмшигч Google-ийн тохиргооноос зөвшөөрлөө цуцалсан / нууц үгээ сольсныг дуурайна */
    revokeAll(email) {
      for (const [k, v] of refresh) if (v.email === email) refresh.delete(k);
      for (const [k, v] of access) if (v.email === email) access.delete(k);
    },
    /** Захидлын MIME-аас хэсгийг задлана (тестэд) */
    mailParts(mime) {
      const subjectRaw = (/^Subject: ((?:.*)(?:\r\n .*)*)/m.exec(mime) ?? [])[1] ?? '';
      // RFC 5322 unfold (CRLF-ийг л хасна, зай үлдэнэ) → RFC 2047 §6.2: зэрэгцээ encoded-word-ийн хоорондох зайг үл тооно
      const decodeWords = (s) => s.replace(/\r\n(?=[ \t])/g, '').replace(/(\?=)\s+(?==\?)/g, '$1').replace(/=\?UTF-8\?B\?([^?]+)\?=/g, (_, b) => Buffer.from(b, 'base64').toString('utf8'));
      const bodies = [...mime.matchAll(/Content-Type: (text\/\w+); charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n([\s\S]*?)\r\n--/g)]
        .map((m) => [m[1], Buffer.from(m[2].replace(/\r\n/g, ''), 'base64').toString('utf8')]);
      const fromRaw = (/^From: ((?:.*)(?:\r\n .*)*)/m.exec(mime) ?? [])[1] ?? '';
      return { subject: decodeWords(subjectRaw), from: decodeWords(fromRaw), ...Object.fromEntries(bodies) };
    },
  };
}
