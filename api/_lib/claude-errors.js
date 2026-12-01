/**
 * Messenger AI — Claude (Anthropic API)-ийн алдааны ШАЛТГААНЫ ТҮЛХҮҮР. ЦЭВЭР модуль (import-гүй, I/O-гүй).
 *
 * Яагаад: 2026-11-30 13:12-оос Claude бүх дуудлагад HTTP 400 буцааж, 16:11-д систем AI-г автоматаар зогсоосон. Firestore-д
 * зөвхөн `api_400` код хадгалагддаг, жинхэнэ шалтгаан («кредит дууссан») зөвхөн Vercel-ийн лог-д (Hobby: 1 цаг) байсан тул
 * эзэмшигч admin-аас ЮУ болсныг харж чадаагүй (2026-11-26-нд мөн адил).
 *
 * Шийдэл: алдааг ЦӨӨН, ТОГТМОЛ түлхүүрт ангилж (`CLAUDE_ERROR_REASONS`), Firestore-д ЗӨВХӨН түлхүүрийг (+ хуучин кодыг)
 * хадгална — `ai_runs.errorReason`, `messenger_status/main.lastError.reason`, автомат зогсолтын `detail.errorReason`.
 * Anthropic-ийн алдааны МЕССЕЖ хэзээ ч хадгалагдахгүй (үйлчлүүлэгчийн текст давтагдаж болзошгүй) — мессежийг энд зөвхөн
 * УНШИЖ ангилна; бүтэн (цэвэрлэсэн) тайлбар хуучнаар Vercel-ийн лог-д л (claude.js apiErrorDetail).
 * Түлхүүр бүрийн монгол тайлбар, хаана засах нь admin/messenger-lib.js CLAUDE_ERROR_TEXT-д (тест түлхүүрүүдийг тулгана).
 *
 * Ангиллын эх сурвалж (platform.claude.com/docs — api/errors, api/rate-limits; 2026-12-01):
 *   · бүтэцлэгдсэн `error.details.error_code` (байвал хамгийн найдвартай): `enforced_spend_limit_reached` = түвшний сарын
 *     дээд хязгаар (HTTP 429, `retry-after`-гүй — дахин оролдоод ЗАСРАХГҮЙ)
 *   · тусдаа төрөл/кодгүй алдаанууд — мессежийн тогтсон эхлэлээр: «Your credit balance is too low…» (400), «You have
 *     reached your specified [workspace] API usage limits…» (400 — өөрийн тавьсан хязгаар), «…anthropic-beta…» (400)
 *   · бусад нь төрөл / HTTP статусаар: 401 authentication_error, 402 billing_error, 403 permission_error,
 *     404 not_found_error (модель), 413 request_too_large, 400 invalid_request_error
 */

export const CLAUDE_ERROR_REASONS = Object.freeze([
  'credit_low',    // урьдчилж төлсөн кредит дууссан
  'spend_limit',   // өөрсдийн тавьсан сарын зарцуулалтын хязгаар
  'spend_cap',     // хэрэглээний түвшний (tier) сарын дээд хязгаар
  'org_disabled',  // байгууллагын бүртгэл хаагдсан / түр зогсоосон
  'beta_header',   // anthropic-beta толгойн утгыг хүлээж авсангүй (кодын асуудал)
  'auth',          // 401 — API түлхүүр буруу / хүчингүй
  'billing',       // 402 — төлбөрийн асуудал
  'permission',    // 403 — түлхүүр / байгууллагад зөвшөөрөлгүй
  'model',         // 404 — модель олдсонгүй эсвэл манай бүртгэлд нээлттэй биш
  'too_large',     // 413 — хүсэлт хэт том
  'bad_request',   // 400 — хүсэлтийн хэлбэр (кодын асуудал)
  'temporary',     // timeout / сүлжээ / 408 / 409 / 429 / 5xx — өөрөө дахин оролдоно
  'other',         // ангилагдаагүй (кодыг харна)
]);
const REASONS = new Set(CLAUDE_ERROR_REASONS);

/** Түр зуурын Claude алдааны КОД — дахин оролдож болно (шалтгаан нь `temporary` үед л: agent.js) */
export const isRetryable = (code) => /^(?:timeout|network|api_(?:408|409|429|5\d\d))$/.test(String(code));

/** Firestore-д бичихийн өмнө: зөвхөн жагсаалтад буй түлхүүр, эс бөгөөс null (чөлөөт текст хэзээ ч үгүй) */
export const reasonKey = (v) => (typeof v === 'string' && REASONS.has(v) ? v : null);
/** Алдааны код (`api_400`, `timeout`…) — [A-Za-z0-9_], ≤ 40; эс бөгөөс null */
export const codeKey = (v) => String(v ?? '').replace(/[^\w]/g, '').slice(0, 40) || null;
/** Claude-ийн дуудлагын код мөн эсэх (messenger_status/main.lastError-т Firestore, cron-ын код ч бичигддэг) */
export const isClaudeCode = (v) => /^(?:api_\d{3}|timeout|network|max_tokens)$/.test(String(v));

/**
 * SDK-ийн алдаа (APIError: `status`, `error` = хариуны бие) → шалтгааны түлхүүр. Мессежийг зөвхөн уншина — буцаахгүй.
 * @param {unknown} e
 * @param {string} [code]  claude.js-ийн код (`api_<status>` | `timeout` | `network`)
 * @returns {typeof CLAUDE_ERROR_REASONS[number]}
 */
export function claudeErrorReason(e, code = '') {
  const err = /** @type {any} */ (e);
  const body = err?.error?.error ?? err?.error ?? null;
  const type = typeof body?.type === 'string' && body.type !== 'error' ? body.type : typeof err?.type === 'string' ? err.type : '';
  const ec = typeof body?.details?.error_code === 'string' ? body.details.error_code : '';
  const msg = typeof body?.message === 'string' ? body.message.slice(0, 600).toLowerCase() : '';
  const status = Number(err?.status);

  if (ec === 'enforced_spend_limit_reached') return 'spend_cap';
  if (/^organi[sz]ation_(?:on_hold|disabled)$/.test(ec)) return 'org_disabled';

  if (msg.includes('credit balance is too low')) return 'credit_low';
  if (/reached your specified (?:workspace )?api usage limits/.test(msg)) return 'spend_limit';
  if (msg.includes('reached your api usage limits')) return 'spend_cap';
  if (msg.includes('organization has been disabled')) return 'org_disabled';
  if (msg.includes('anthropic-beta')) return 'beta_header';

  if (status === 401 || type === 'authentication_error') return 'auth';
  if (status === 402 || type === 'billing_error') return 'billing';
  if (status === 403 || type === 'permission_error') return 'permission';
  if (status === 404 || type === 'not_found_error') return 'model';
  if (status === 413 || type === 'request_too_large') return 'too_large';
  if (isRetryable(code)) return 'temporary';
  if (status === 400 || type === 'invalid_request_error') return 'bad_request';
  return 'other';
}

/**
 * Хадгалах хос (`{ reason?, code? }`) — хоёулаа шүүгдсэн; юу ч үгүй бол хоосон объект. Автомат зогсолтын `detail`,
 * `lastError`-т нэмэхэд.
 * @param {{ reason?: unknown, code?: unknown } | null | undefined} x
 * @param {{ reason: string, code: string }} [names]  талбарын нэр
 */
export function errorKeys(x, names = { reason: 'reason', code: 'code' }) {
  const reason = reasonKey(x?.reason);
  const code = codeKey(x?.code);
  return { ...(reason ? { [names.reason]: reason } : {}), ...(code ? { [names.code]: code } : {}) };
}
