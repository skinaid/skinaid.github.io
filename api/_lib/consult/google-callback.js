/**
 * «Онлайн үзлэг» — Google-ийн зөвшөөрлийн урсгалын БУЦАХ хаяг: GET https://www.skinaid.mn/api/consult-google?code=…&state=…
 * (api/consult-google.js холбоно). Google эзэмшигчийн хөтчийг энд буцаана; хуудас биш — шалгаад admin руу 302-оор чиглүүлнэ.
 *
 * Энэ хүсэлтэд Firebase ID token БАЙХГҮЙ (хөтчийн энгийн шилжилт толгой нэмж чадахгүй). Эрхийг google-oauth.js finish()
 * тогтооно: admin-ий эхлүүлсэн, гарын үсэгтэй, 10 минутын, нэг удаагийн `state` + тэр хөтчийн cookie + холбосон хаяг нь яг
 * илгээх хаяг мөн байх. Аль нэг нь таарахгүй бол юу ч хадгалахгүй.
 *
 * Хариу: үргэлж `/admin/?google=<код>#/consult` руу 302 (код = доорх ХААЛТТАЙ жагсаалтын нэг — хаягт дурын текст орохгүй),
 * cookie-г арилгана, `Cache-Control: no-store`. Код, `state`, token, хаягийг логлохгүй (тогтмол мессеж + код).
 */
import { ConnectError, STATE_COOKIE } from './google-oauth.js';

/** admin/m-consult.js GOOGLE_RESULT эдгээр кодыг монгол тайлбар болгоно (tools/test/consult-admin.test.mjs тулгана) */
export const CALLBACK_RESULTS = Object.freeze([
  'ok', 'denied', 'google', 'not_configured', 'bad_state', 'expired', 'browser', 'bad_code', 'used', 'store', 'client', 'exchange',
  'identity', 'wrong_account', 'no_refresh', 'scopes', 'error',
]);

/** Cookie толгойноос нэг утга ('' = алга) */
export function readCookie(header, name) {
  for (const part of String(header ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return '';
}

/**
 * @param {{ google: { finish(v: { state: unknown, code: unknown, cookie: unknown }): Promise<any> }, log?: (m: string) => void,
 *   adminPath?: string, cookieName?: string }} deps
 */
export function createConsultGoogleCallback(deps) {
  const log = deps.log ?? ((m) => console.warn(m));
  const adminPath = deps.adminPath ?? '/admin/';
  const cookieName = deps.cookieName ?? STATE_COOKIE;
  const back = (result) => new Response(null, {
    status: 302,
    headers: {
      Location: `${adminPath}?google=${CALLBACK_RESULTS.includes(result) ? result : 'error'}#/consult`,
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'Set-Cookie': `${cookieName}=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Lax`,
    },
  });

  /** @param {Request} request */
  return async function GET(request) {
    let q;
    try {
      q = new URL(request.url).searchParams;
    } catch {
      return back('error');
    }
    // Эзэмшигч Google-ийн дэлгэц дээр «Цуцлах» дарсан (access_denied) эсвэл Google өөр алдаа буцаасан
    const refused = q.get('error');
    if (refused) {
      const why = refused === 'access_denied' ? 'denied' : 'google';
      log(`[consult] google: зөвшөөрөл олгогдсонгүй (${why})`);
      return back(why);
    }
    try {
      await deps.google.finish({ state: q.get('state'), code: q.get('code'), cookie: readCookie(request.headers.get('cookie'), cookieName) });
      return back('ok');
    } catch (e) {
      // «ok» бол амжилтын код — алдааны замаас хэзээ ч гарахгүй
      const code = e instanceof ConnectError && e.code !== 'ok' && CALLBACK_RESULTS.includes(e.code) ? e.code : 'error';
      log(`[consult] google: холболт татгалзсан (${code})`);
      return back(code);
    }
  };
}
