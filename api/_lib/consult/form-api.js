/**
 * Асуумжийн хуудас (/online-uzleg/asuumj, assets/js/consult-form.js) — POST https://www.skinaid.mn/api/consult-form. НЭВТРЭЛТГҮЙ:
 * захидлаар очсон хувийн холбоосын түлхүүр (tokens.js formToken) л эрх нь. Origin → төрөл → хэмжээ → түлхүүрийн гарын үсэг → сан гэсэн
 * дарааллаар шалгана: түлхүүргүй хүн серверээр сан, зургийн сан руу нэг ч хүсэлт явуулж чадахгүй. Нэг холбоосоор өдөрт FORM_DAY_MAX
 * хүсэлт (холбоосын гарын үсэг үзлэгийн дараа ч хүчинтэй: өдөржин асууж, сангийн үнэгүй уншилтыг дуусгаж болохгүй).
 *
 * JSON үйлдлүүд `{ action, id, token, … }`:
 *   · open   — үзлэгийн цаг, эмч; оруулсан боловч илгээгээгүй зургийн дугаарууд; эмчийн зураг хүссэн тайлбар; ноорогийн түлхүүр
 *   · submit — `{ v, answers, photos }`: хариултыг хуудастай ИЖИЛ дүрмээр дахин шалгаж, зурагтай нь хамт хадгална → эмчид мэдэгдэл.
 *     Аль хэдийн илгээсэн бол өмнөх нь хэвээр, хариуд `already`
 *   · add    — `{ photos }`: асуумжаа илгээсний дараа нэмж оруулсан зургаа илгээнэ → эмчид мэдэгдэл
 *   · remove — `{ photo }`: илгээгээгүй зургаа устгана; замдаа байгаа нь хожуу ирсэн ч орохгүй (`dropped`)
 *   `photos` = хуудсанд нь харагдаж байгаа зургийн дугаарууд: хассан боловч замдаа байсан, өөр табд оруулсан зураг эмчид очихгүй.
 * Зураг (`image/jpeg`, ≤ PHOTO.bytes): хүсэлт бүрт НЭГ; `X-Consult-Id`, `-Token`, `-Kind`, `-Photo` (хуудасны үүсгэсэн дугаар: хариу нь
 * алдагдаж дахин ирсэн зураг давхар бүртгэгдэхгүй) толгойтой.
 *
 * Бичсэн хариулт, оруулсан зургийг ХЭЗЭЭ Ч буцаахгүй (холбоос бусдын гарт орж болно). Лог = тогтмол мессеж + код.
 */
import { ADULT, FORM_VERSION, isUrgent, PHOTO, PHOTO_KINDS, photoProblem, privateOnly, readAnswers, rowsOf } from '../../../assets/js/consult-form-schema.js';
import { randomHex } from './crypto.js';
import { countKinds, drafts, eraseAt, fileName, formOpen, formView, isPhotoId, MAX_DROPPED, room } from './forms.js';
import { conflict, fail, isType, json, kindOf, readBytes, readJson, SITE_ORIGIN } from './http.js';
import { cleanJpeg } from './jpeg.js';
import { createLimiter, DAY_MS } from './limit.js';
import { draftKey, readFormToken } from './tokens.js';
import { isBookingId } from './ub-consult.js';

/** Бүх асуултыг дээд хэмжээнд нь бөглөсөн хариулт ч багтана */
export const FORM_MAX_BODY = 98_304;
/** Бөглөж, зургаа оруулж дуусахад 15–30 хүсэлт; тасалдсан интернэтээр олон дахин оролдсон ч багтана */
export const FORM_DAY_MAX = 400;
/** Зэрэг ирсэн хоёр хүсэлт нэг баримтыг өөрчлөх үед дахин оролдох тоо */
const TRIES = 6;
const LOST_PHOTO = 'Зарим зураг хадгалагдаагүй байна. Зургаа шалгаад дахин илгээнэ үү.';

/**
 * @param {{ store: any, photos: { configured(): boolean, put(id: string, file: string, bytes: Buffer): Promise<void>, remove(id: string, file: string): Promise<any> },
 *   tokenKey: string, ready: () => boolean, now?: () => number, log?: (m: string) => void, origin?: string }} deps
 */
export function createFormHandler(deps) {
  const { store, photos, tokenKey } = deps;
  const now = deps.now ?? Date.now;
  const log = deps.log ?? ((m) => console.warn(m));
  const origin = deps.origin ?? SITE_ORIGIN;

  const daily = createLimiter({ max: FORM_DAY_MAX, windowMs: DAY_MS, now });
  /** Холбоосын гарын үсэг зөв бол хувилбар нь; үгүй бол татгалзал. Хуучин холбоостой хүн шинэ холбоосын эзнийг хааж чадахгүй (хувилбараар) */
  function enter(id, token) {
    const ver = isBookingId(id) ? readFormToken(tokenKey, id, token) : 0;
    return { ver, no: !ver ? fail(403, 'bad_token') : daily.take(`${id}:${ver}`) ? null : fail(429, 'busy') };
  }

  const view = (c, doc, more = {}) => json({ ok: true, version: FORM_VERSION, form: formView(c, doc, now()), ...more });

  /**
   * Үзлэг, асуумжийг уншаад `run(got)`-ыг гүйцэтгэнэ; энэ хооронд өөр ажил (өөр таб, шалгагч) өөрчилсөн бол шинээр уншиж давтана.
   * @param {(got: { c: any, doc: any, updateTime: string, stamp: string }) => Promise<Response>} run
   */
  async function change(id, ver, run) {
    for (let i = 0; i < TRIES; i += 1) {
      const got = await store.form(id);
      if (!got) return fail(404, 'not_found');
      if (got.c.form.ver !== ver) return fail(403, 'old_link');       // и-мэйлээ зассан: шинэ холбоос шинэ хаягт очсон
      try {
        return await run(got);
      } catch (e) {
        if (!conflict(e)) throw e;
      }
    }
    return fail(503, 'busy');
  }
  /** Энэ төрлийн зураг одоо нэмж болох уу; болохгүй бол татгалзал */
  const noRoom = ({ c, doc }, kind) => (!formOpen(c, now()) ? fail(409, 'closed') : room(c, doc)[kind] < 1 ? fail(429, 'too_many') : null);

  async function upload(request) {
    const head = (name) => request.headers.get(`x-consult-${name}`) ?? '';
    const [id, kind, name] = [head('id'), head('kind'), head('photo')];
    const { ver, no: denied } = enter(id, head('token'));
    if (denied) return denied;
    if (!PHOTO_KINDS.includes(kind) || !isPhotoId(name)) return fail(400, 'bad_request');
    const known = ({ doc }) => doc.photos.find((p) => p.id === name);
    const refusal = (got) => (got.doc.dropped.includes(name) ? fail(409, 'dropped') : noRoom(got, kind));
    const stored = (c, doc) => json({ ok: true, photo: name, room: room(c, doc) });
    // Хүлээж авах газар байгаа эсэхийг файлыг уншихаас ӨМНӨ; санд юм орж магадгүйг файлыг хадгалахаас ӨМНӨ тэмдэглэнэ (устгахад цэвэрлэнэ)
    let gen = 0;
    const early = await change(id, ver, async (got) => {
      if (known(got)) return stored(got.c, got.doc);
      const no = refusal(got);
      gen = got.c.form.gen;
      if (!no && (!got.c.form.used || got.c.form.tidy)) {
        const form = { ...got.c.form, used: true, tidy: false };
        await store.put(id, { form, nextAt: Math.min(got.c.nextAt, eraseAt({ ...got.c, form })) }, got.updateTime);
      }
      return no;
    });
    if (early) return early;

    const raw = await readBytes(request, PHOTO.bytes);
    if (!raw) return fail(413, 'too_large');
    const img = cleanJpeg(raw);
    if (!img || Math.max(img.width, img.height) > PHOTO.side || Math.min(img.width, img.height) < PHOTO.minSide) return fail(400, 'bad_photo');
    const file = fileName(gen, randomHex());
    const photo = { id: name, file, kind, w: img.width, h: img.height, bytes: img.bytes.length, at: now(), round: 0 };
    let lost = true;                                                   // энэ оролдлогын файл бүртгэгдээгүй нь ТОДОРХОЙ
    try {
      await photos.put(id, file, img.bytes);
      return await change(id, ver, async (got) => {
        lost = true;
        const same = known(got);                                       // ижил зургийн өөр оролдлого амжсан, эсвэл өөрийнх нь хожуу орсон
        if (same) {
          lost = same.file !== file;
          return stored(got.c, got.doc);
        }
        const no = refusal(got);
        if (no) return no;
        // Хадгалж байх хооронд цэвэрлэгээ хийгдсэн (админ устгасан): файл нь хуучин үеийнх → хуудас дахин илгээнэ
        if (got.c.form.gen !== gen) return fail(503, 'busy');
        const doc = { ...got.doc, photos: [...got.doc.photos, photo], uploads: got.doc.uploads + 1 };
        // Эхний зураг бол «эхэлсэн» гэж тэмдэглэнэ (орхивол устгах цаг нь дээр, хадгалахаас өмнө товлогдсон)
        const start = got.c.form.state ? null : { form: { ...got.c.form, state: 'draft' } };
        lost = false;                                                  // хариу нь тасарсан бичилт орсон байж болно: файлыг нь хөндөхгүй
        try {
          await store.putForm(id, got, { photos: doc.photos, uploads: doc.uploads }, start);
        } catch (e) {
          lost = conflict(e);
          throw e;
        }
        return stored(got.c, doc);
      });
    } finally {
      // Бүртгэгдээгүй файл санд үлдэхгүй: сангийн хариу нь тасарсан ч файл нь орсон байж болно (чадахгүй бол forms.js eraseAt-ийн цэвэрлэгээнд)
      if (lost) await photos.remove(id, file).catch(() => {});
    }
  }

  /**
   * Илгээгээгүй зургийг хасна (илгээснийг эндээс устгахгүй). Эхлээд ЖАГСААЛТААС: дундуур нь тасарвал файлгүй зураг эмчид илгээгдэхгүй.
   * Файл нь устаагүй үлдсэн ч хэн ч үзэхгүй, үзлэгийн дараах цэвэрлэгээнд устна (forms.js eraseAt). Хараахан ирээгүй зургийн дугаарыг ч
   * тэмдэглэнэ: үйлчлүүлэгч оруулж байхдаа хассан зураг хожуу хадгалагдаад эмчид очихгүй.
   */
  const remove = (id, ver, body) => change(id, ver, async (got) => {
    const { c, doc } = got;
    const name = body.photo;
    if (!isPhotoId(name)) return fail(400, 'bad_request');
    const photo = doc.photos.find((p) => p.id === name);
    if (photo ? photo.round > 0 : doc.dropped.includes(name) || !formOpen(c, now())) return json({ ok: true, room: room(c, doc) });
    const fields = { photos: doc.photos.filter((p) => p !== photo), dropped: [...doc.dropped, name].slice(-MAX_DROPPED) };
    // Асуумжийн баримт хараахан алга бол үзлэгийнх нь хувилбарт уяна: энэ хооронд бүх бичлэг нь устсан бол шинээр үүсгэхгүй
    await store.putForm(id, got, fields, got.stamp ? null : { form: c.form });
    if (photo) await photos.remove(id, photo.file).catch((e) => log(`[consult] зураг устгаж чадсангүй (${kindOf(e)})`));
    return json({ ok: true, room: room(c, { ...doc, ...fields }) });
  });

  /** Хуудсанд харагдаж байгаа, илгээгээгүй зургууд. `lost` = хуудсанд байгаа ч санд алга (админ устгасан, өөр табд хассан) */
  function listed({ c, doc }, body) {
    const ids = Array.isArray(body.photos) ? body.photos : [];
    const lost = ids.some((x) => !doc.photos.some((p) => p.id === x));
    return { chosen: drafts(c, doc).filter((p) => ids.includes(p.id)), wrong: (text) => fail(422, 'photos', { text, form: formView(c, doc, now()) }), lost };
  }
  /** Сонгосон зургуудыг `round` багцад оруулж, үзлэгт тэмдэглэнэ; эмчид мэдэгдэх ажлыг шалгагч 5 минутын дотор хийнэ */
  async function send(id, got, chosen, fields, more) {
    const t = now();
    const round = got.c.form.round + 1;
    const all = got.doc.photos.map((p) => (chosen.includes(p) ? { ...p, round } : p));
    const sent = all.filter((p) => p.round).length;
    const form = { ...got.c.form, ...more, state: 'sent', photos: sent, round, roundAt: t };
    // Туршилтын үзлэгт захидал явахгүй: `nextAt` нь устах цаг нь
    await store.putForm(id, got, { ...fields, photos: all }, { form, nextAt: got.c.sample ? got.c.nextAt : t });
    return view({ ...got.c, form }, { ...got.doc, ...fields, photos: all });
  }

  const submit = (id, ver, body) => change(id, ver, async (got) => {
    // Хариу нь алдагдсан давталт, эсвэл хоёр дахь таб: аль хэдийн илгээсэн
    if (got.c.form.state === 'sent') return view(got.c, got.doc, { already: true });
    if (!formOpen(got.c, now())) return fail(409, 'closed');
    if (body.v !== FORM_VERSION) return fail(409, 'reload', { version: FORM_VERSION });
    const { answers, errors } = readAnswers(body.answers);
    if (errors.length) return fail(422, 'answers', { errors });
    const { chosen: all, lost, wrong } = listed(got, body);
    const chosen = privateOnly(answers) ? all.filter((p) => p.kind !== 'skin') : all;
    const problem = lost ? LOST_PHOTO : photoProblem(answers, countKinds(chosen));
    if (problem) return wrong(problem);
    const t = now();
    return send(id, got, chosen, { version: FORM_VERSION, answers, rows: rowsOf(answers), sentAt: t },
      { at: t, urgent: isUrgent(answers), via: ver, other: answers.who === 'other', child: answers.age < ADULT });
  });

  const add = (id, ver, body) => change(id, ver, async (got) => {
    if (got.c.form.state !== 'sent' || !formOpen(got.c, now())) return fail(409, 'closed');
    const { chosen, lost, wrong } = listed(got, body);
    if (lost) return wrong(LOST_PHOTO);
    return chosen.length ? send(id, got, chosen, {}, {}) : view(got.c, got.doc);      // аль хэдийн илгээсэн (хариу нь алдагдсан давталт)
  });

  return async function POST(request) {
    if ((request.headers.get('origin') ?? '') !== origin) return fail(403, 'origin');
    if (!deps.ready()) return fail(503, 'not_ready');
    try {
      if (isType(request, 'image/jpeg')) return await upload(request);
      if (!isType(request, 'application/json')) return fail(415, 'content_type');
      const { body, refused } = await readJson(request, FORM_MAX_BODY);
      if (refused) return refused;
      const { ver, no } = enter(body.id, body.token);
      if (no) return no;
      switch (body.action) {
        case 'open':
          // Ноорог асуумж нээлттэй байх хугацаанд л тайлагдана
          return await change(body.id, ver, async (got) => view(got.c, got.doc, { draft: formOpen(got.c, now()) ? draftKey(tokenKey, body.id) : '' }));
        case 'submit':
          return await submit(body.id, ver, body);
        case 'add':
          return await add(body.id, ver, body);
        case 'remove':
          return await remove(body.id, ver, body);
        default:
          return fail(400, 'bad_request');
      }
    } catch (e) {
      log(`[consult] асуумж: хүсэлт амжилтгүй (${kindOf(e)})`);
      return fail(500, 'server_error');
    }
  };
}
