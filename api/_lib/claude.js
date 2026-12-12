/**
 * Messenger AI — Claude дуудлага (Anthropic Messages API, `@anthropic-ai/sdk`). Энэ файл л SDK-г импортолно
 * (tools/test/messenger-architecture.test.mjs). SDK-г lazy `import()` хийнэ — тестүүд хуурамч клиент тарьна.
 *
 *   · Модель `claude-opus-5-5`, effort `low` (Opus 5.5-д thinking унтраах боломжгүй, анхдагч `medium` тул тодорхой заана).
 *   · Structured output: `output_config.format` = prompt.js SOCIAL_OUTPUT_SCHEMA (json_schema).
 *   · Prompt caching: system-ийн 2–3 блок `cache_control: ephemeral, ttl 1h` (prompt.js). `usage.cache_read_input_tokens`-оор шалгана.
 *   · Refusal: server-side `fallbacks: "default"` (beta `server-side-fallback-2026-07-01`) — татгалзвал Anthropic-ийн
 *     санал болгосон моделиор дахин оролдоно; бүх гинж татгалзвал `stop_reason: "refusal"` → policy хүнд шилжүүлнэ.
 *   · Нууц: ANTHROPIC_API_KEY-г SDK env-ээс уншина; лог, алдааны кодонд хэзээ ч гаргахгүй.
 */
import { SOCIAL_OUTPUT_SCHEMA } from './social/prompt.js';
import { scrub } from './errors.js';
import { claudeErrorReason } from './claude-errors.js';

const CYRILLIC_RUN = /[Ѐ-ӿ][Ѐ-ӿ\s.,!?'"«»-]*/g;

/**
 * Anthropic API-ийн алдааны тайлбар — ЗӨВХӨН Vercel-ийн лог-д (Firestore-д код + шалтгааны ТҮЛХҮҮР л: claude-errors.js).
 * SDK-ийн APIError-ийн бүтэцлэгдсэн
 * биеэс (`error.error.type`, `error.error.message`) авна; `e.message`-ийг ашиглахгүй. Кирилл текстийг (үйлчлүүлэгчийн
 * мессеж байж болзошгүй) «…» болгож, token/урт тоог scrub хасна, ≤160 тэмдэгт. 2026-11-26: анхны бодит дуудлага
 * `api_400` буцаасан ч шалтгаан нь хаана ч харагдаагүй.
 * @param {unknown} e
 */
export function apiErrorDetail(e) {
  const err = /** @type {any} */ (e);
  const body = err?.error?.error ?? err?.error ?? null;
  const type = typeof body?.type === 'string' && body.type !== 'error' ? body.type.replace(/[^\w]/g, '').slice(0, 40) : '';
  const msg = typeof body?.message === 'string' ? scrub(body.message.replace(CYRILLIC_RUN, '…')).slice(0, 160) : '';
  return [type, msg].filter(Boolean).join(': ') || 'no_detail';
}

export const MESSENGER_MODEL = 'claude-opus-5-5';
export const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

/** $/1M токен (2026-11, claude-api skill). cacheWrite = 5 минутын (1.25×), cacheWrite1h = 1 цагийн (2×) кэш бичилт.
 *  Fallback моделиуд тусдаа үнэтэй; мэдэгдэхгүй бол хамгийн өндрийг авна. */
export const PRICES = Object.freeze({
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5, cacheWrite1h: 8 },
  'claude-opus-5': { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25, cacheWrite1h: 10 },
  'claude-opus-4-8': { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25, cacheWrite1h: 10 },
});
const MAX_PRICE = { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25, cacheWrite1h: 10 };

const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const priced = (model, u) => {
  const p = PRICES[model] ?? MAX_PRICE;
  // cache_creation задаргаа байвал 1 цагийн бичилтийг 2×-ээр; үгүй бол бүгдийг 5 минутын үнээр
  const w = n(u.cache_creation_input_tokens);
  const w1h = Math.min(w, n(u.cache_creation?.ephemeral_1h_input_tokens));
  return (n(u.input_tokens) * p.input + n(u.output_tokens) * p.output + n(u.cache_read_input_tokens) * p.cacheRead
    + (w - w1h) * p.cacheWrite + w1h * p.cacheWrite1h) / 1e6;
};

/**
 * usage → зардал (микро-доллар, бүхэл). Server-side fallback-тай үед `usage.iterations` нь оролдлого бүрийг (татгалзсан
 * оролдлогыг ч) өөрийн моделиор агуулна — тэгвэл тус бүрийг үнэлж нэмнэ; эс бөгөөс дээд түвшний usage.
 */
export function costMicroUsd(model, usage) {
  const u = usage || {};
  const its = Array.isArray(u.iterations) ? u.iterations.filter((i) => i && (i.type === 'message' || i.type === 'fallback_message')) : [];
  const usd = its.length ? its.reduce((sum, i) => sum + priced(i.model || model, i), 0) : priced(model, u);
  return Math.round(usd * 1e6);
}

/** API-ийн хүсэлтийн бие (цэвэр функц — тест шалгана) */
export function buildParams(req, model = MESSENGER_MODEL) {
  return {
    model,
    max_tokens: 16000,
    betas: [FALLBACK_BETA],
    fallbacks: 'default',
    output_config: { effort: 'low', format: { type: 'json_schema', schema: SOCIAL_OUTPUT_SCHEMA } },
    system: req.system,
    messages: [{ role: 'user', content: req.user }],
  };
}

/**
 * @typedef {{ status: 'ok', text: string, model: string, usage: any }
 *   | { status: 'refusal', category: string|null, model: string, usage: any }
 *   | { status: 'error', code: string, reason: string, model: string, usage: any }} ClaudeResult
 *   reason — шалтгааны түлхүүр (claude-errors.js CLAUDE_ERROR_REASONS); алдааны мессеж хэзээ ч буцахгүй
 */

/**
 * @param {{ client?: any, importer?: (name: string) => Promise<any>, model?: string, log?: (m: string) => void }} [opts]
 * @returns {(req: { system: any[], user: string }) => Promise<ClaudeResult>}
 */
export function createClaudeCaller(opts = {}) {
  const model = opts.model ?? MESSENGER_MODEL;
  const log = opts.log ?? ((m) => console.warn(m));
  let client = opts.client ?? null;
  let SDK = null;
  // Тогтмол нэртэй import — Vercel-ийн bundler (nft) SDK-г функцийн багцад оруулна (gcp-auth.js-ийн тайлбарыг үз)
  const importer = opts.importer ?? (() => import('@anthropic-ai/sdk'));

  return async function callClaude(req) {
    try {
      if (!client) {
        SDK = (await importer('@anthropic-ai/sdk')).default;
        // Webhook-ийн waitUntil maxDuration (60 с) дотор багтаана: SDK дахин оролдохгүй (timeout × retry 60 с-ээс хэтэрнэ),
        // 25 с timeout. Түр зуурын алдааг pipeline event-ийн түвшинд дахин оролдоно (agent.js isRetryable).
        client = new SDK({ maxRetries: 0, timeout: 25_000 });
      }
      const res = await client.beta.messages.create(buildParams(req, model));
      const usage = res.usage ?? null;
      const used = String(res.model || model);
      if (res.stop_reason === 'refusal') return { status: 'refusal', category: res.stop_details?.category ?? null, model: used, usage };
      if (res.stop_reason === 'max_tokens') return { status: 'error', code: 'max_tokens', reason: 'other', model: used, usage };
      const text = (res.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
      return { status: 'ok', text, model: used, usage };
    } catch (e) {
      // Firestore-д (ai_runs) зөвхөн код + шалтгааны түлхүүр (admin-д «кредит дууссан» г.м. харуулна); алдааны мессеж нь
      // лог-д л, үйлчлүүлэгчийн текстгүй (apiErrorDetail)
      const status = Number(e?.status);
      const code = Number.isFinite(status) && status > 0 ? `api_${status}` : e?.name === 'APIConnectionTimeoutError' ? 'timeout' : 'network';
      const reason = claudeErrorReason(e, code);
      log(`[messenger] Claude алдаа ${code}: ${apiErrorDetail(e)}`);
      return { status: 'error', code, reason, model, usage: null };
    }
  };
}
