// Messenger webhook — гарын үсэг, verify, payload задлалт (бодит Meta хэлбэрийн fixture), давхардал, echo,
// зураг/стикер, ярианы төлвийн машин, Graph клиент (mock fetch): node --test 'tools/test/*.test.mjs'
// Эх сурвалж: skinaid/ubbeauty@1a43c95c scripts/test-meta-webhook.mjs (import зам, route/DB-ийн статик тестийг хассан —
// SkinAid-ийн урсгалыг tools/test/messenger-flow.test.mjs шалгана). Meta апп хараахан үүсээгүй — сүлжээ, DB-гүй.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { metaSignature, safeEqual, verifyMetaSignature, verifyWebhookChallenge } from '../../api/_lib/social/meta-signature.js';
import { PAGE_INBOX_APP_ID, parseMessagingItem, parseWebhook, psidHash } from '../../api/_lib/social/meta-events.js';
import {
  AUTOMATION_ECHO_MS,
  classifyEcho,
  ECHO_WAIT_MS,
  echoFingerprint,
  HUMAN_IDLE_HOURS,
  planBatch,
  STRICT_AUTOMATION_ECHO_MS,
  unansweredTail,
  unansweredUserText,
} from '../../api/_lib/social/conversation-logic.js';
import { redactForLlm, TRUNCATED_MARK } from '../../api/_lib/guardrails.js';
import { classifyMetaError, createMetaClient, GRAPH_BASE, GRAPH_VERSION, MetaApiError, SUBSCRIBED_FIELDS } from '../../api/_lib/social/meta-client.js';

const SECRET = "test-app-secret-not-real-0001";
const PAGE = "104729382716453";
const PSID = "6789012345678901";
const APP = "1122334455667788";
const T = 1764000000000;

// ── Бодит Meta payload-ын хэлбэр (developers.facebook.com/docs/messenger-platform/webhooks) ─────
const fx = {
  text: (mid = "m_AbCdEf123", text = "Сайн байна уу, миний утас 99112233, a@b.mn") => ({
    sender: { id: PSID },
    recipient: { id: PAGE },
    timestamp: T,
    message: { mid, text },
  }),
  image: () => ({
    sender: { id: PSID },
    recipient: { id: PAGE },
    timestamp: T + 1000,
    message: { mid: "m_img1", attachments: [{ type: "image", payload: { url: "https://scontent.xx.fbcdn.net/v/t1.15752-9/secret.jpg" } }] },
  }),
  sticker: () => ({
    sender: { id: PSID },
    recipient: { id: PAGE },
    timestamp: T + 2000,
    message: { mid: "m_st1", sticker_id: 369239263222822, attachments: [{ type: "image", payload: { url: "https://x/like.png", sticker_id: 369239263222822 } }] },
  }),
  echo: (appId = PAGE_INBOX_APP_ID, ts = T + 3000) => ({
    sender: { id: PAGE },
    recipient: { id: PSID },
    timestamp: ts,
    message: { mid: `m_echo${ts}`, is_echo: true, app_id: Number(appId), text: "Сайн байна уу, ажилтан байна" },
  }),
  postback: () => ({
    sender: { id: PSID },
    recipient: { id: PAGE },
    timestamp: T + 4000,
    postback: { mid: "m_pb1", title: "Ажилтантай ярих", payload: "HUMAN" },
  }),
  read: () => ({ sender: { id: PSID }, recipient: { id: PAGE }, timestamp: T, read: { watermark: T } }),
  delivery: () => ({ sender: { id: PSID }, recipient: { id: PAGE }, timestamp: T, delivery: { mids: ["m_x"], watermark: T } }),
  reaction: () => ({ sender: { id: PSID }, recipient: { id: PAGE }, timestamp: T, reaction: { mid: "m_x", action: "react", reaction: "love" } }),
  referral: () => ({ sender: { id: PSID }, recipient: { id: PAGE }, timestamp: T, referral: { ref: "promo_winter", source: "SHORTLINK", type: "OPEN_THREAD" } }),
  take: () => ({ sender: { id: PSID }, recipient: { id: PAGE }, timestamp: T + 5000, take_thread_control: { previous_owner_app_id: APP, metadata: "x" } }),
  // Click-to-Messenger зарын анхны мессеж — referral нь message дотор (ads_context_data-д зураг/URL)
  adMessage: () => ({
    sender: { id: PSID },
    recipient: { id: PAGE },
    timestamp: T,
    message: {
      mid: "m_ad1",
      text: "Энэ урамшууллын талаар дэлгэрэнгүй",
      referral: {
        source: "ADS",
        type: "OPEN_THREAD",
        ref: "winter_promo",
        ad_id: "120212345678901234",
        ads_context_data: { ad_title: "Өвлийн урамшуулал", photo_url: "https://scontent.xx.fbcdn.net/ad.jpg", post_id: "1_2" },
      },
    },
  }),
};
const body = (messaging, extra = {}) => ({ object: "page", entry: [{ id: PAGE, time: T, messaging, ...extra }] });

// ── Гарын үсэг ───────────────────────────────────────────────────────────

test("гарын үсэг: түүхий body-ийн HMAC-SHA256 зөв = true; өөрчилсөн body, буруу нууц, толгойгүй, хэлбэр буруу = false", () => {
  const raw = Buffer.from(JSON.stringify(body([fx.text()])), "utf8");
  const sig = `sha256=${createHmac("sha256", SECRET).update(raw).digest("hex")}`;
  assert.equal(metaSignature(raw, SECRET), sig);
  assert.equal(verifyMetaSignature(raw, sig, SECRET), true);
  assert.equal(verifyMetaSignature(new Uint8Array(raw), sig.toUpperCase().replace("SHA256=", "sha256="), SECRET), true, "hex том үсэг");
  const tampered = Buffer.from(raw.toString().replace("Сайн", "Сайх"), "utf8");
  assert.equal(verifyMetaSignature(tampered, sig, SECRET), false);
  assert.equal(verifyMetaSignature(raw, sig, "өөр-нууц-0000000000"), false);
  assert.equal(verifyMetaSignature(raw, null, SECRET), false);
  assert.equal(verifyMetaSignature(raw, "sha1=abc", SECRET), false);
  assert.equal(verifyMetaSignature(raw, `${sig}00`, SECRET), false);
  assert.equal(verifyMetaSignature(raw, sig, ""), false, "нууцгүй = fail-closed");
  // Дахин сериалчилсан (зай өөрчилсөн) body таарахгүй — заавал ТҮҮХИЙ байтаар
  const reser = Buffer.from(JSON.stringify(JSON.parse(raw.toString()), null, 1), "utf8");
  assert.equal(verifyMetaSignature(reser, sig, SECRET), false);
});

test("GET verify: subscribe + зөв token → challenge; буруу token/mode, token тохируулаагүй, сэжигтэй challenge → null", () => {
  const p = (o) => new URLSearchParams(o);
  assert.equal(verifyWebhookChallenge(p({ "hub.mode": "subscribe", "hub.verify_token": "tok-123456789012", "hub.challenge": "1158201444" }), "tok-123456789012"), "1158201444");
  assert.equal(verifyWebhookChallenge(p({ "hub.mode": "subscribe", "hub.verify_token": "буруу", "hub.challenge": "1" }), "tok-123456789012"), null);
  assert.equal(verifyWebhookChallenge(p({ "hub.mode": "unsubscribe", "hub.verify_token": "tok-123456789012", "hub.challenge": "1" }), "tok-123456789012"), null);
  assert.equal(verifyWebhookChallenge(p({ "hub.mode": "subscribe", "hub.verify_token": "", "hub.challenge": "1" }), ""), null);
  assert.equal(verifyWebhookChallenge(p({ "hub.mode": "subscribe", "hub.verify_token": "tok-123456789012", "hub.challenge": "<script>" }), "tok-123456789012"), null);
  assert.equal(safeEqual("a", "a"), true);
  assert.equal(safeEqual("a", "ab"), false);
});

// ── Задлалт ──────────────────────────────────────────────────────────────

test("хэт урт текст (2026-12-20): нууцлаад 2000 тэмдэгтээр таслахад төгсгөлд тогтмол тэмдэг; таслагдсан хэсэг хадгалагдахгүй; ≤ 2000 хуучнаар; postback гарчиг ч мөн", () => {
  const RISK = " амьсгал давчдаж байна";
  const long = "я".repeat(2100) + RISK;
  const msg = (text, mid = "m_long1") => ({ sender: { id: PSID }, recipient: { id: PAGE }, timestamp: T, message: { mid, text } });
  const { events } = parseWebhook(body([msg(long), msg("я".repeat(2000), "m_long2"), msg(`${"я".repeat(1990)} 99112233 ${"я".repeat(50)}`, "m_long3")]));
  const [a, b, c] = events.map((e) => e.payload.text);
  assert.equal(a.length, 2000);
  assert.ok(a.endsWith(TRUNCATED_MARK) && !a.includes("амьсгал"), "таслагдсан + тэмдэг");
  assert.equal(b, "я".repeat(2000), "яг 2000 — хуучнаар");
  assert.ok(c.endsWith(TRUNCATED_MARK) && !/\d{4}/.test(c), "хил дээрх дугаар таслахаас ӨМНӨ нууцлагдсан");
  const pb = parseMessagingItem({ sender: { id: PSID }, recipient: { id: PAGE }, timestamp: T, postback: { mid: "m_pb1", title: long, payload: "X" } }, PAGE, false);
  assert.ok(pb.payload.text.length === 2000 && pb.payload.text.endsWith(TRUNCATED_MARK));
});

test("текст мессеж: утас/имэйл нууцлагдана, PSID payload-д ОРОХГҮЙ, event_key = mid", () => {
  const { events } = parseWebhook(body([fx.text()]));
  assert.equal(events.length, 1);
  const e = events[0];
  assert.equal(e.kind, "message");
  assert.equal(e.mid, "m_AbCdEf123");
  assert.equal(e.eventKey, "m_AbCdEf123");
  assert.equal(e.pageId, PAGE);
  assert.equal(e.eventTime.getTime(), T);
  assert.ok(!e.payload.text.includes("99112233") && !e.payload.text.includes("a@b.mn"));
  assert.match(e.payload.text, /\[утас\]/);
  assert.ok(!JSON.stringify(e.payload).includes(PSID));
});

test("зураг: зөвхөн ТӨРӨЛ, CDN URL хадгалахгүй; стикер = sticker; echo = PSID хүлээн авагчаас, app_id", () => {
  const { events } = parseWebhook(body([fx.image(), fx.sticker(), fx.echo()]));
  const [img, st, echo] = events;
  assert.equal(img.kind, "attachment");
  assert.deepEqual(img.payload.attachments, ["image"]);
  assert.ok(!JSON.stringify(events).includes("fbcdn") && !JSON.stringify(events).includes("http"));
  assert.deepEqual(st.payload.attachments, ["sticker"]);
  assert.equal(echo.kind, "echo");
  assert.equal(echo.psid, PSID, "echo-д хэрэглэгч = recipient");
  assert.equal(echo.payload.app_id, PAGE_INBOX_APP_ID);
});

test("quick reply (user_phone_number / user_email), postback payload дахь утас/имэйл ХАДГАЛАХГҮЙ", () => {
  const { events } = parseWebhook(
    body([
      { ...fx.text("m_qr1", "99112233"), message: { mid: "m_qr1", text: "99112233", quick_reply: { payload: "99112233" } } },
      { ...fx.text("m_qr2", "a@b.mn"), message: { mid: "m_qr2", text: "a@b.mn", quick_reply: { payload: "a@b.mn" } } },
      { ...fx.text("m_qr3", "Цаг захиалах"), message: { mid: "m_qr3", text: "Цаг захиалах", quick_reply: { payload: "QR:Цаг захиалах" } } },
      { sender: { id: PSID }, recipient: { id: PAGE }, timestamp: T, postback: { mid: "m_pb9", title: "Утас", payload: "PHONE_99 11 22 33" } },
    ]),
  );
  const json = JSON.stringify(events);
  assert.ok(!json.includes("99112233") && !json.includes("a@b.mn") && !json.includes("99 11 22 33"));
  assert.equal(events[2].payload.quick_reply, "QR:Цаг захиалах");
  assert.equal(events[3].payload.postback, undefined);
});

test("postback (ice breaker / persistent menu), referral, handover; read/delivery/reaction алгасна", () => {
  const r = parseWebhook(body([fx.postback(), fx.referral(), fx.take(), fx.read(), fx.delivery(), fx.reaction()]));
  assert.deepEqual(r.events.map((e) => e.kind), ["postback", "referral", "handover"]);
  assert.equal(r.skipped, 3);
  const [pb, ref, take] = r.events;
  assert.equal(pb.payload.postback, "HUMAN");
  assert.equal(pb.payload.text, "Ажилтантай ярих");
  assert.deepEqual(ref.payload.referral, { source: "SHORTLINK", ref: "promo_winter" });
  assert.match(ref.eventKey, /^referral:[0-9a-f]{40}$/);
  assert.equal(take.payload.handover, "take");
});

test("зар (click-to-Messenger): referral = эх үүсвэр, ref, зарын id л — зарын зураг/URL хадгалахгүй", () => {
  const { events } = parseWebhook(body([fx.adMessage()]));
  assert.equal(events.length, 1);
  assert.equal(events[0].kind, "message");
  assert.deepEqual(events[0].payload.referral, { source: "ADS", ref: "winter_promo", ad_id: "120212345678901234" });
  assert.ok(!JSON.stringify(events).includes("fbcdn") && !JSON.stringify(events).includes("photo_url"));
});

test("standby (Page Inbox эзэмшиж байх үе) тэмдэглэгдэнэ; олон entry, пэйж; page биш object = хоосон; буруу id алгасна", () => {
  const b = {
    object: "page",
    entry: [
      { id: PAGE, time: T, standby: [fx.text("m_sb1", "Сайн уу")] },
      { id: "999999999999", time: T, messaging: [{ ...fx.text("m_p2"), recipient: { id: "999999999999" } }] },
      { id: "bad", time: T, messaging: [fx.text("m_bad")] },
    ],
  };
  const { events } = parseWebhook(b);
  assert.deepEqual(events.map((e) => [e.pageId, e.payload.standby === true]), [[PAGE, true], ["999999999999", false]]);
  assert.deepEqual(parseWebhook({ object: "instagram", entry: [] }).events, []);
  assert.deepEqual(parseWebhook(null).events, []);
  assert.equal(parseMessagingItem({ sender: { id: "abc" }, message: { mid: "m", text: "x" } }, PAGE, false), null);
});

test("давхардал: Meta дахин илгээсэн ижил event = ижил event_key (mid-гүй event-д ч тогтмол hash)", () => {
  const a = parseWebhook(body([fx.text(), fx.referral(), fx.take()])).events.map((e) => e.eventKey);
  const b = parseWebhook(body([fx.text(), fx.referral(), fx.take()])).events.map((e) => e.eventKey);
  assert.deepEqual(a, b);
  assert.equal(new Set(a).size, 3);
});

test("psidHash: тогтмол, пэйж бүрт өөр, 64 hex, PSID агуулахгүй", () => {
  const h = psidHash(PAGE, PSID, "key-1");
  assert.match(h, /^[0-9a-f]{64}$/);
  assert.equal(h, psidHash(PAGE, PSID, "key-1"));
  assert.notEqual(h, psidHash("999999999999", PSID, "key-1"));
  assert.notEqual(h, psidHash(PAGE, PSID, "key-2"));
  assert.ok(!h.includes(PSID));
});

// ── Ярианы төлвийн машин ──────────────────────────────────────────────────

const conv0 = { state: "bot", humanSince: null, lastStaffAt: null, lastUserAt: null };
const ev = (id, kind, t, payload = {}) => ({ id, kind, mid: `m_${id}`, eventTime: new Date(t), payload });
const now = new Date(T + 60_000);
const plan = (conv, events, mode = "shadow") => planBatch(conv, events, { mode, ownAppId: APP, now });

test("горим off → бүх event skipped, мессеж хадгалахгүй, агент ажиллахгүй", () => {
  const p = plan(conv0, [ev("a", "message", T, { text: "Сайн уу" })], "off");
  assert.deepEqual(p.eventStatus, { a: "skipped" });
  assert.equal(p.messages.length, 0);
  assert.deepEqual(p.action, { type: "none", reason: "mode_off" });
});

test("текст → НЭГ агентын ажиллагаа (дараалсан мессежүүдэд нэг ноорог); зөвхөн зураг → LLM-гүй загвар", () => {
  const p = plan(conv0, [ev("a", "message", T, { text: "Сайн уу" }), ev("b", "message", T + 1, { text: "Үнэ хэд вэ" })]);
  assert.deepEqual(p.action, { type: "agent", replyToEventId: "b" });
  assert.equal(p.messages.length, 2);
  assert.equal(p.conversation.addedUserMessages, 2);
  const m = plan(conv0, [ev("i", "attachment", T, { attachments: ["image"] })]);
  assert.deepEqual(m.action, { type: "media_template", replyToEventId: "i" });
  // Текст + дараа нь зураг: хариулаагүй хэсэгт текст бий → агент (зургийг LLM-д агуулгагүйгээр тэмдэглэнэ)
  const mix = plan(conv0, [ev("a", "message", T, { text: "Энэ юу вэ" }), ev("i", "attachment", T + 1, { attachments: ["image"] })]);
  assert.equal(mix.action.type, "agent");
});

test("ажилтан (Page Inbox) хариулсан echo → state human, бот чимээгүй; дараагийн мессеж 12 цагийн дотор human_active", () => {
  const p = plan(conv0, [ev("u", "message", T, { text: "Сайн уу" }), ev("e", "echo", T + 60_000, { text: "Сайн байна уу", app_id: PAGE_INBOX_APP_ID })]);
  assert.equal(p.conversation.state, "human");
  assert.deepEqual(p.action, { type: "none", reason: "already_answered" });
  assert.equal(p.messages[1].role, "staff");
  const later = plan(p.conversation, [ev("u2", "message", T + 3600_000, { text: "Баярлалаа" })]);
  assert.deepEqual(later.action, { type: "none", reason: "human_active" });
  const idle = plan(p.conversation, [ev("u3", "message", T + 60_000 + HUMAN_IDLE_HOURS * 3600_000, { text: "Дахиад асууя" })]);
  assert.equal(idle.conversation.state, "bot");
  assert.equal(idle.action.type, "agent");
});

test("яриа ажилтных (human_active): `waiting` = хариулаагүй үлдсэн хэрэглэгчийн мессежүүд — үйлдэл хэвээр «юу ч үгүй»; бусад үед талбар байхгүй", () => {
  const human = { ...conv0, state: "human", humanSince: new Date(T - 3600_000), lastStaffAt: new Date(T - 3600_000) };
  const pay = { text: "Төлбөр шалгах", postback: "BK:pay:abcdefghijkl" };
  const p = plan(human, [ev("a", "message", T, { text: "Төлчихлөө" }), ev("i", "attachment", T + 1000, { attachments: ["image"] }), ev("b", "postback", T + 2000, pay)]);
  assert.deepEqual(p.action, { type: "none", reason: "human_active" }, "үйлдэл хэвээр — бот дуугүй");
  assert.deepEqual(p.waiting, { replyToEventId: "b", standby: false, eventIds: ["a", "i", "b"] });
  assert.deepEqual(p.unanswered, [], "AI-д очих текст байхгүй хэвээр");
  assert.equal(p.conversation.state, "human");
  // Ажилтан багцын дунд хариулсан — түүнээс ХОЙШХИ мессеж л хүлээгдэж байна
  const mid = plan(human, [ev("a", "message", T, { text: "Төлчихлөө" }), ev("e", "echo", T + 60_000, { text: "Шалгая", app_id: PAGE_INBOX_APP_ID }), ev("b", "postback", T + 120_000, pay)]);
  assert.deepEqual([mid.action.reason, mid.waiting.eventIds], ["human_active", ["b"]]);
  // Ажилтан хамгийн сүүлд хариулсан → хүлээгдэж буй мессеж алга
  const done = plan(human, [ev("b", "postback", T, pay), ev("e", "echo", T + 60_000, { text: "Төлбөр орсон байна", app_id: PAGE_INBOX_APP_ID })]);
  assert.deepEqual([done.action.reason, "waiting" in done], ["already_answered", false]);
  // Яриаг өөр апп эзэмшиж байна (standby) — тэмдэглэнэ (pipeline тэнд юу ч илгээхгүй)
  assert.equal(plan(human, [ev("s", "postback", T, { ...pay, standby: true })]).waiting.standby, true);
  // Ботын яриа, зогсоолт, унтраалттай горим — талбар байхгүй
  assert.equal("waiting" in plan(conv0, [ev("n", "message", T, { text: "Сайн уу" })]), false);
  assert.equal("waiting" in planBatch(human, [ev("n", "postback", T, pay)], { mode: "shadow", ownAppId: APP, now: new Date(T + 5000), stateOnly: true }), false);
  assert.equal("waiting" in planBatch(human, [ev("n", "postback", T, pay)], { mode: "off", ownAppId: APP, now: new Date(T + 5000) }), false);
  // 12 цаг өнгөрсөн → бот руу буцна: ердийн үйлдэл, `waiting` байхгүй
  const back = plan(human, [ev("l", "message", T + HUMAN_IDLE_HOURS * 3600_000, { text: "Сайн байна уу" })]);
  assert.deepEqual([back.conversation.state, back.action.type, "waiting" in back], ["bot", "agent", false]);
});

test("манай аппын echo (META_APP_ID) = ботын мессеж, төлөв өөрчлөхгүй; take_thread_control → human; standby → оролцохгүй", () => {
  const own = plan(conv0, [ev("e", "echo", T, { text: "AI хариу", app_id: APP })]);
  assert.equal(own.messages[0].role, "bot");
  assert.equal(own.conversation.state, "bot");
  const take = plan(conv0, [ev("t", "handover", T, { handover: "take" }), ev("u", "message", T + 1, { text: "Сайн уу" })]);
  assert.equal(take.conversation.state, "human");
  assert.deepEqual(take.action, { type: "none", reason: "human_active" });
  // standby (Page Inbox яриаг эзэмшиж байна) — ноорог бичсээр; action.standby = true (outbound.js илгээхгүй)
  const sb = plan(conv0, [ev("s", "message", T, { text: "Сайн уу", standby: true })]);
  assert.deepEqual(sb.action, { type: "agent", replyToEventId: "s", standby: true });
  // standby биш мессежид талбар огт байхгүй
  assert.deepEqual(plan(conv0, [ev("n", "message", T, { text: "Сайн уу" })]).action, { type: "agent", replyToEventId: "n" });
  const ref = plan(conv0, [ev("r", "referral", T, { referral: { source: "SHORTLINK", ref: "x" } })]);
  assert.deepEqual(ref.action, { type: "none", reason: "no_user_message" });
  assert.equal(ref.conversation.referral.ref, "x");
});

// ── Meta-ийн өөрийн автомат хариу (SkinAid-д 12 автоматжуулалт асаалттай, 2026-11-24) ──
// Page Inbox-оос илгээсэн бүх echo (хүн ч, Business Suite-ийн Auto reply/Away/FAQ ч) app_id = 263902037430900 (Meta, v12+)
// тул хугацаагаар ялгана: хэрэглэгчийн мессежээс ≤ 15 сек = автомат.

test("classifyEcho: манай апп = own_bot; хэрэглэгчээс ≤ 15 сек = automation; удаан = ажилтан (ижил Page Inbox app_id)", () => {
  const user = new Date(T);
  const at = (ms) => ({ eventTime: new Date(T + ms), payload: { app_id: PAGE_INBOX_APP_ID } });
  assert.equal(classifyEcho({ eventTime: new Date(T + 1000), payload: { app_id: APP } }, { ownAppId: APP, lastUserAt: user }), "own_bot");
  assert.equal(classifyEcho(at(1500), { ownAppId: APP, lastUserAt: user }), "automation");
  assert.equal(classifyEcho(at(AUTOMATION_ECHO_MS), { ownAppId: APP, lastUserAt: user }), "automation");
  assert.equal(classifyEcho(at(AUTOMATION_ECHO_MS + 1), { ownAppId: APP, lastUserAt: user }), "staff");
  assert.equal(classifyEcho(at(3 * 60_000), { ownAppId: APP, lastUserAt: user }), "staff");
  assert.equal(classifyEcho(at(1000), { ownAppId: APP, lastUserAt: null }), "automation", "хэрэглэгч бичээгүй ярианы echo = Page-ээс эхэлсэн автомат");
  assert.equal(classifyEcho(at(-500), { ownAppId: APP, lastUserAt: user }), "staff");
});

// SkinAid пэйжийн бодит автомат хариу (нийтийн текст, хамтрагч session 2026-11-24): webhook-д нууцлагдсанаар ирнэ
const AUTO_REPLY = redactForLlm("Сайн байна уу ? Бид танд тун удахгүй хариу өгөх болно. Та сонирхсон асуултаа бичиж үлдээнэ үү. Лавлах утас: 7600-0505, баярлалаа");
const HOURS_REPLY = "Өдөр бүр 09:00-19:00 цагийн хооронд ажиллаж байна.";

test("echoFingerprint: нууцалсан текст, зай/цэг/emoji/үсгийн хэмжээ ялгахгүй; богино текст = null", () => {
  assert.match(AUTO_REPLY, /\[утас\]/, "лавлах утас нууцлагдана");
  const h = echoFingerprint(AUTO_REPLY);
  assert.match(h, /^[0-9a-f]{32}$/);
  assert.equal(echoFingerprint(`  ${AUTO_REPLY.toUpperCase()} 🙂 `), h);
  assert.equal(echoFingerprint(AUTO_REPLY.replace(/\s+/g, "  ")), h);
  assert.notEqual(echoFingerprint(HOURS_REPLY), h);
  assert.equal(echoFingerprint("Баярлалаа"), echoFingerprint("баярлалаа!"));
  assert.equal(echoFingerprint("За"), null);
  assert.equal(echoFingerprint(""), null);
});

test("автомат загвар (≥ 3 ярианд ижил текст) = automation — хэрэглэгчээс 15 сек хэтэрсэн ч", () => {
  const hashes = new Set([echoFingerprint(HOURS_REPLY)]);
  const user = new Date(T);
  const late = { eventTime: new Date(T + 10 * 60_000), payload: { text: HOURS_REPLY, app_id: PAGE_INBOX_APP_ID } };
  assert.equal(classifyEcho(late, { ownAppId: APP, lastUserAt: user, automationHashes: hashes }), "automation");
  assert.equal(classifyEcho(late, { ownAppId: APP, lastUserAt: user }), "staff", "загвар таниагүй бол ажилтан");
  const p = plan({ ...conv0, lastUserAt: user }, [ev("h", "echo", T + 10 * 60_000, { text: HOURS_REPLY, app_id: PAGE_INBOX_APP_ID })], "shadow");
  assert.equal(p.messages[0].textHash, echoFingerprint(HOURS_REPLY), "echo-д hash хадгална (загвар тоолоход)");
  const withTpl = planBatch({ ...conv0, lastUserAt: user }, [ev("h", "echo", T + 10 * 60_000, { text: HOURS_REPLY, app_id: PAGE_INBOX_APP_ID })], {
    mode: "shadow",
    ownAppId: APP,
    now,
    automationHashes: hashes,
  });
  assert.equal(withTpl.conversation.state, "bot");
  assert.equal(withTpl.messages[0].role, "automation");
});

test("Comment to message / зарын greeting: Page-ээс эхэлсэн echo (хэрэглэгч бичээгүй) → automation, яриа bot хэвээр", () => {
  const p = plan(conv0, [ev("c2m", "echo", T, { text: "Сэтгэгдэл үлдээсэнд баярлалаа! Дэлгэрэнгүй мэдээллийг энд илгээлээ.", app_id: PAGE_INBOX_APP_ID })]);
  assert.equal(p.messages[0].role, "automation");
  assert.equal(p.conversation.state, "bot");
  // Дараа нь хэрэглэгч хариулбал агент ноорог бичнэ
  const next = plan(p.conversation, [ev("u", "message", T + 3600_000, { text: "Үнэ хэд вэ?" })]);
  assert.equal(next.action.type, "agent");
});

test("Meta автомат хариу: яриаг human болгохгүй, «хариулсан» гэж тооцохгүй — сүүдэр ноорог бичигдсээр", () => {
  const p = plan(conv0, [
    ev("u", "message", T, { text: "Сайн байна уу, ботокс хэд вэ" }),
    ev("auto", "echo", T + 1200, { text: AUTO_REPLY, app_id: PAGE_INBOX_APP_ID }),
  ]);
  assert.equal(p.conversation.state, "bot");
  assert.equal(p.conversation.lastStaffAt, null);
  assert.deepEqual(p.action, { type: "agent", replyToEventId: "u" });
  assert.equal(p.messages[1].role, "automation");
  // Дараа нь ажилтан (5 минутын дараа) хариулбал → human
  const human = plan(p.conversation, [ev("h", "echo", T + 5 * 60_000, { text: "Ботокс 350 мянга", app_id: PAGE_INBOX_APP_ID })]);
  assert.equal(human.conversation.state, "human");
  assert.equal(human.messages[0].role, "staff");
});

test("Meta автомат хариу ӨМНӨХ багцын хэрэглэгчийн мессежид (DB-ийн last_user_at) — тусдаа webhook-оор ирсэн ч automation", () => {
  const conv = { ...conv0, lastUserAt: new Date(T) };
  const p = plan(conv, [ev("auto", "echo", T + 2000, { text: "Автомат", app_id: PAGE_INBOX_APP_ID })]);
  assert.equal(p.conversation.state, "bot");
  assert.equal(p.messages[0].role, "automation");
});

test("зарын referral → ярианд хадгалагдана (хамгийн сүүлийнх)", () => {
  const p = plan(conv0, [ev("a", "message", T, { text: "Сайн уу", referral: { source: "ADS", ref: "winter", ad_id: "120212345678901234" } })]);
  assert.equal(p.conversation.referral.source, "ADS");
  assert.equal(p.conversation.referral.ad_id, "120212345678901234");
  assert.equal(p.conversation.referral.at.getTime(), T);
  assert.equal(plan(conv0, [ev("b", "message", T, { text: "x" })]).conversation.referral, null);
});

test("дараалал алдагдсан багц last_user_at-ийг ухраахгүй", () => {
  const p = plan({ ...conv0, lastUserAt: new Date(T + 3600_000) }, [ev("old", "message", T, { text: "Хуучин мессеж" })]);
  assert.equal(p.conversation.lastUserAt.getTime(), T + 3600_000);
});

test("unansweredUserText: сүүлийн ажилтан/ботын хариунаас хойшхи хэрэглэгчийн текст л", () => {
  assert.equal(
    unansweredUserText([
      { role: "user", text: "Хавдсан" },
      { role: "staff", text: "Эмчид дамжууллаа" },
      { role: "user", text: "Үнэ хэд вэ" },
      { role: "user", text: "" },
      { role: "automation", text: "Бид удахгүй хариулна" },
      { role: "user", text: "Маргааш болох уу" },
    ]),
    "Үнэ хэд вэ\nМаргааш болох уу",
  );
});

test("planBatch echoWaitMs: ботыг дуугүй болгох гэж буй ШИНЭ «ажилтан» echo-гийн цаана үйлчлүүлэгчийн мессеж алга бол `wait` (echo + хүлээх хугацаа); бусад бүх талбар опцгүйтэй ИЖИЛ", () => {
  const W = ECHO_WAIT_MS;
  assert.ok(W > STRICT_AUTOMATION_ECHO_MS);
  const strict = (conv, events, over = {}) => planBatch(conv, events, { mode: "shadow", ownAppId: APP, now: new Date(T + 1000), echoPolicy: "strict", ...over });
  const e = (id, t, extra = {}) => ev(id, "echo", t, { text: "Ажилтан байна", app_id: PAGE_INBOX_APP_ID, ...extra });
  const bot = { ...conv0, lastUserAt: new Date(T - 60_000) };
  // default: өмнөх мессежээс > 8 с → «ажилтан» → хүлээнэ
  const p = strict(bot, [e("s", T)], { echoWaitMs: W });
  assert.equal(p.wait.getTime(), T + W);
  const { wait: _w, ...rest } = p;
  assert.deepEqual(rest, strict(bot, [e("s", T)]), "хүлээх мөчөөс бусад нь опцгүйтэй ижил");
  assert.equal("wait" in strict(bot, [e("s", T)]), false, "опцгүй бол талбар байхгүй");
  // no_user: үйлчлүүлэгч энэ ярианд хараахан бичээгүй (пэйжээс эхэлсэн — эсвэл мессеж нь хоцорч байна)
  assert.equal(strict(conv0, [e("s", T)], { echoWaitMs: W }).wait.getTime(), T + W);
  // Дараалал мэдэгдэж байна: echo-оос ХОЙШХИ үйлчлүүлэгчийн event багцад бий → хүлээхгүй (ажилтан)
  const after = strict(bot, [e("s", T), ev("u", "message", T + 500, { text: "Баярлалаа" })], { echoWaitMs: W });
  assert.deepEqual([after.wait, after.conversation.state], [undefined, "human"]);
  // Хоцорсон мессеж ирсний дараа (ижил багцад, echo-оос 2 с өмнө): ирэх ёстой дарааллаар — Meta-ийн автомат, бот хариулна
  const ooo = strict(bot, [e("a", T), ev("u", "message", T - 2000, { text: "Сайн уу" })], { echoWaitMs: W });
  assert.deepEqual([ooo.wait, ooo.messages.find((m) => m.eventId === "a").role, ooo.messages.find((m) => m.eventId === "a").echoWhy, ooo.conversation.state, ooo.action.type],
    [undefined, "automation", "fast_gap", "bot", "agent"]);
  // Хадгалсан echo (дахин боловсруулалт): ангилал, хүлээлт дахин тооцогдохгүй
  assert.equal(strict(bot, [e("s", T)], { echoWaitMs: W, knownEchoes: new Map([["s", { role: "staff", echoWhy: "default" }]]) }).wait, undefined);
  // Хуучин echo (хүлээх хугацаа өнгөрсөн)
  assert.equal(strict(bot, [e("s", T + 1000 - W)], { echoWaitMs: W }).wait, undefined);
  assert.equal(strict(bot, [e("s", T + 1001 - W)], { echoWaitMs: W }).wait.getTime(), T + 1001);
  // Яриа ажилтных (идэвхтэй) — дуугүй болгох зүйлгүй; ажилтан 12 цаг идэвхгүй бол echo яриаг дахин ажилтных болгох гэж байна → хүлээнэ
  const human = { ...bot, state: "human", humanSince: new Date(T - 3600_000), lastStaffAt: new Date(T - 3600_000) };
  assert.equal(strict(human, [e("s", T)], { echoWaitMs: W }).wait, undefined);
  const idleAt = new Date(T - HUMAN_IDLE_HOURS * 3600_000);
  assert.equal(strict({ ...human, humanSince: idleAt, lastStaffAt: idleAt }, [e("s", T)], { echoWaitMs: W }).wait.getTime(), T + W);
  // Meta-ийн автомат (≤ 8 с), манай апп, яаралтай зогсоолт (stateOnly), горим off — хүлээхгүй
  assert.equal(strict({ ...conv0, lastUserAt: new Date(T - 3000) }, [e("s", T)], { echoWaitMs: W }).wait, undefined);
  assert.equal(strict(bot, [e("s", T, { app_id: APP })], { echoWaitMs: W }).wait, undefined);
  assert.equal(strict(bot, [e("s", T)], { echoWaitMs: W, stateOnly: true }).wait, undefined);
  assert.equal(strict(bot, [e("s", T)], { echoWaitMs: W, mode: "off" }).wait, undefined);
  assert.equal(strict(bot, [e("s", T)], { echoWaitMs: 0 }).wait, undefined);
  // Хоёр echo: эхнийх нь яриаг ажилтных болгосон тул хоёр дахь нь (ажилтан идэвхтэй) нэр дэвшихгүй — эхнийхийн мөч хүртэл
  assert.equal(strict(bot, [e("s1", T - 3000), e("s2", T)], { echoWaitMs: W }).wait.getTime(), T - 3000 + W);
  // Сүүдрийн бодлого хэвээр (no_user = автомат); pipeline опцыг зөвхөн амьд ярианд өгдөг (messenger-send.test.mjs)
  assert.equal(planBatch(conv0, [e("s", T)], { mode: "shadow", ownAppId: APP, now: new Date(T + 1000) }).messages[0].role, "automation");
});

test("planBatch answerIds: агент / зургийн салаанд энэ багцын хариулах (хариулаагүй) мессежүүдийн id; бусад үед хоосон", () => {
  assert.deepEqual(plan(conv0, [ev("a", "message", T, { text: "Сайн уу" }), ev("b", "postback", T + 1, { text: "1", postback: "BK:abcdefgh:1" })]).answerIds, ["a", "b"]);
  assert.deepEqual(plan(conv0, [ev("i", "attachment", T, { attachments: ["image"] })]).answerIds, ["i"]);
  // Багцын дундах ажилтны хариу: түүнээс ӨМНӨХ мессеж хариулагдсан (үйлдэл «юу ч үгүй»)
  const human = { ...conv0, state: "human", humanSince: new Date(T - 3600_000), lastStaffAt: new Date(T - 3600_000) };
  assert.deepEqual(plan(human, [ev("a", "message", T, { text: "Төлчихлөө" })]).answerIds, []);
  assert.deepEqual(plan(conv0, [ev("a", "message", T, { text: "Сайн уу" }), ev("e", "echo", T + 60_000, { text: "Сайн байна уу", app_id: PAGE_INBOX_APP_ID })]).answerIds, []);
  // Meta-ийн автомат хариу (сүүдэр ≤ 15 с) хариулсанд тооцогдохгүй — мессеж хариулах хэсэгт хэвээр
  assert.deepEqual(plan(conv0, [ev("a", "message", T, { text: "Сайн уу" }), ev("e", "echo", T + 2000, { text: "Удахгүй хариулна", app_id: PAGE_INBOX_APP_ID })]).answerIds, ["a"]);
});

test("unansweredTail: өргөн горимд зөвхөн өөрийн багцад хариулсан ботын мөр (`readIds` — захиалгын товчны / зургийн хариу) өмнөх хариулаагүй мессежийг нуухгүй; нарийн горим хуучнаар; `open`", () => {
  const turns = [
    { id: "u0", role: "user", text: "Үнэ хэд вэ" },
    { id: "b0", role: "bot", text: "50,000₮" },
    { id: "u1", role: "user", text: "Тариулсан газар хавдсан" },
    { id: "u2", role: "user", text: "Төлбөр шалгах" },
    { id: "b1", role: "bot", text: "Төлбөр хараахан бүртгэгдээгүй", readIds: ["u2"] },
    { id: "u3", role: "user", text: "12/01 Мя" },
    { id: "a1", role: "automation", text: "Бид удахгүй хариулна" },
    { id: "b2", role: "bot", text: "Цагаа сонгоно уу", readIds: ["u3"] },
    { id: "u4", role: "user", text: "Сайн уу" },
  ];
  assert.deepEqual(unansweredTail(turns), { texts: ["Сайн уу"], open: false }, "нарийн горим — товчны хариугаар таслана");
  assert.deepEqual(unansweredTail(turns, { wide: true }), { texts: ["Тариулсан газар хавдсан", "Сайн уу"], open: false }, "өргөн горим — товчны хариуны цаана уншина, бүтэн хариугаар таслана");
  assert.equal(unansweredUserText(turns, { pastStatus: true }), "Тариулсан газар хавдсан\nСайн уу");
  assert.equal(unansweredUserText(turns), "Сайн уу");
  // `handled` — одоо хариулж буй багц (агент: ботын мөр хараахан бичигдээгүй)
  assert.deepEqual(unansweredTail(turns.slice(0, 4), { wide: true, handled: ["u2"] }), { texts: ["Тариулсан газар хавдсан"], open: false });
  assert.deepEqual(unansweredTail(turns.slice(0, 4), { handled: ["u2"] }), { texts: ["Тариулсан газар хавдсан", "Төлбөр шалгах"], open: false }, "нарийн горимд handled үйлчлэхгүй");
  assert.deepEqual(unansweredTail(turns.slice(2, 4), { wide: true, handled: ["u2"] }), { texts: ["Тариулсан газар хавдсан"], open: true }, "бүтэн хариуд хүрээгүй — нээлттэй");
  // Төлбөрийн төлөвийн мөр (statusOnly) хуучнаар; ажилтан / readIds-гүй ботын мөр таслана; id-гүй хэрэглэгчийн мөр алгасагдахгүй
  assert.deepEqual(unansweredTail([{ role: "user", text: "А" }, { role: "bot", text: "т", statusOnly: true }, { role: "user", text: "Б" }], { wide: true }), { texts: ["А", "Б"], open: true });
  assert.deepEqual(unansweredTail([{ role: "user", text: "А" }, { role: "staff", text: "х", readIds: ["u"] }, { role: "user", text: "Б" }], { wide: true }), { texts: ["Б"], open: false });
  assert.deepEqual(unansweredTail([{ role: "user", text: "А" }, { role: "bot", text: "х", readIds: ["u9"] }, { role: "user", text: "Б" }], { wide: true }), { texts: ["А", "Б"], open: true });
  // Хоосон readIds — урсгал бичвэрийг уншилгүй залгисан: мөр тунгалаг, юуг ч алгасахгүй
  assert.deepEqual(unansweredTail([{ id: "x", role: "user", text: "tolbor tolson" }, { role: "bot", text: "Төлбөр хүлээгдэж байна", readIds: [] }, { id: "y", role: "user", text: "Сайн уу" }], { wide: true }), { texts: ["tolbor tolson", "Сайн уу"], open: true });
  assert.deepEqual(unansweredTail([{ id: "x", role: "user", text: "tolbor tolson" }, { role: "bot", text: "Төлбөр хүлээгдэж байна", readIds: [] }, { id: "y", role: "user", text: "Сайн уу" }]), { texts: ["Сайн уу"], open: false });
  // Олон товчны хариу дараалсан: хариулсан мөрүүд бүгд алгасагдана, хамгийн өмнөх уншаагүй мессеж үлдэнэ
  const many = [{ id: "x", role: "user", text: "Нүд харахгүй болчихлоо" }];
  for (let i = 0; i < 5; i++) many.push({ id: `t${i}`, role: "user", text: "1" }, { role: "bot", text: "алхам", readIds: [`t${i}`] });
  assert.deepEqual(unansweredTail(many, { wide: true }), { texts: ["Нүд харахгүй болчихлоо"], open: true });
  assert.deepEqual(unansweredTail([]), { texts: [], open: true });
});

// ── Graph клиент (mock fetch) ─────────────────────────────────────────────

function mockFetch(responses) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url: String(url), init });
    const r = responses.shift();
    if (r instanceof Error) throw r;
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200, headers: { "Content-Type": "application/json" } });
  };
  return { fn, calls };
}

test("Graph клиент: хувилбар бэхэлсэн (v27.0), token ЗӨВХӨН Authorization толгойд (URL-д үгүй), subscribe талбарууд", async () => {
  const token = "EAAtest-page-token-not-real";
  const m = mockFetch([{ body: { id: PAGE, name: "SkinAid" } }, { body: { success: true } }]);
  const c = createMetaClient({ pageToken: token, fetchImpl: m.fn });
  // Token-ийн шалгалт: token ХЭНИЙХ вэ (`/me`) — зөвхөн id (нэр хадгалахгүй, буцаахгүй)
  assert.deepEqual(await c.getSelf(), { id: PAGE });
  assert.equal(await c.subscribeApp(PAGE), true);
  assert.equal(GRAPH_VERSION, "v27.0");
  assert.equal(m.calls[0].url, `${GRAPH_BASE}/me?fields=id`);
  assert.equal(m.calls[0].init.method, "GET");
  assert.ok(m.calls[0].url.startsWith("https://graph.facebook.com/v27.0/"));
  for (const call of m.calls) {
    assert.ok(!call.url.includes(token));
    assert.equal(call.init.headers.Authorization, `Bearer ${token}`);
  }
  assert.deepEqual(JSON.parse(m.calls[1].init.body).subscribed_fields, [...SUBSCRIBED_FIELDS]);
  assert.ok(SUBSCRIBED_FIELDS.includes("message_echoes") && SUBSCRIBED_FIELDS.includes("standby"));
});

test("Graph алдааны ангилал: 190 token, 10/2018300 routing, 551 цонх, 4 хязгаар; сүлжээ; мессежид token үгүй", async () => {
  assert.equal(classifyMetaError(400, { error: { code: 190 } }).kind, "token_invalid");
  assert.equal(classifyMetaError(400, { error: { code: 10, error_subcode: 2018300 } }).kind, "thread_owned");
  assert.equal(classifyMetaError(400, { error: { code: 10, error_subcode: 2018278 } }).kind, "window_closed");
  assert.equal(classifyMetaError(400, { error: { code: 551 } }).kind, "window_closed");
  assert.equal(classifyMetaError(400, { error: { code: 4 } }).kind, "rate_limit");
  assert.equal(classifyMetaError(403, { error: { code: 200 } }).kind, "permission");
  assert.equal(classifyMetaError(400, { error: { code: 100 } }).kind, "invalid");
  const token = "EAAsecret-token-xyz";
  const m = mockFetch([{ status: 400, body: { error: { code: 190, message: `Invalid token ${token}` } } }, new Error("ECONNRESET")]);
  const c = createMetaClient({ pageToken: token, fetchImpl: m.fn });
  await assert.rejects(c.getSelf(), (e) => e instanceof MetaApiError && e.kind === "token_invalid" && !e.message.includes(token));
  await assert.rejects(c.getSelf(), (e) => e instanceof MetaApiError && e.kind === "network");
  await assert.rejects(createMetaClient({ pageToken: "", fetchImpl: m.fn }).getSelf(), (e) => e.kind === "token_invalid");
  await assert.rejects(c.subscribeApp("../me"), (e) => e.kind === "invalid");
  assert.equal(m.calls.length, 2, "буруу id / token-гүй дуудлага Graph руу явахгүй");
});

