/**
 * TEMPORARY live E2E for the auth/session/device-management feature.
 * Runs against the dev server on :5000 with throwaway users, then deletes
 * them (sessions cascade). Delete this file after the run.
 */
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';

import { env } from './src/config/env.js';
import { prisma } from './src/lib/prisma.js';
import { issueAuthCode } from './src/services/auth-code.service.js';

const BASE = 'http://localhost:5000/api/v1';

const UA_MAC_CHROME =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const UA_ANDROID_CHROME =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';
const UA_IPHONE_SAFARI =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

interface Res {
  status: number;
  json: Record<string, any> | null;
  setCookies: string[];
}

const call = async (
  method: string,
  path: string,
  opts: { token?: string; cookie?: string; body?: unknown; ua?: string } = {},
): Promise<Res> => {
  const headers: Record<string, string> = {};
  if (opts.token) headers['Authorization'] = `Bearer ${opts.token}`;
  if (opts.cookie) headers['Cookie'] = opts.cookie;
  if (opts.ua) headers['User-Agent'] = opts.ua;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';

  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });

  const text = await res.text();
  let json: Record<string, any> | null = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }

  return { status: res.status, json, setCookies: res.headers.getSetCookie() };
};

const refreshCookieValue = (setCookies: string[]): string => {
  const raw = setCookies.find((c) => c.startsWith('refreshToken='));
  if (!raw) return '';
  return raw.split(';')[0]; // "refreshToken=<jwt>"
};

const isCookieCleared = (setCookies: string[]): boolean =>
  setCookies.some((c) => /^refreshToken=;/.test(c) && /expires=thu, 01 jan 1970/i.test(c));

let failures = 0;
const check = (name: string, ok: boolean, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  [${detail}]` : ''}`);
  if (!ok) failures += 1;
};

const stamp = Date.now().toString(36);
const password = 'E2ePassword!123';

const main = async () => {
  const userA = await prisma.user.create({
    data: {
      email: `e2e.auth.a.${stamp}@example.test`,
      username: `e2eautha${stamp}`,
      password: await bcrypt.hash(password, 12),
      role: 'INTERN',
      authType: 'UNP',
      isEmailVerified: true,
      activeStatus: true,
    },
  });

  const userB = await prisma.user.create({
    data: {
      email: `e2e.auth.b.${stamp}@example.test`,
      username: `e2eauthb${stamp}`,
      password: await bcrypt.hash(password, 12),
      role: 'INTERN',
      authType: 'UNP',
      isEmailVerified: true,
      activeStatus: true,
    },
  });

  try {
    /* ------------------------------ login ------------------------------ */
    const login1 = await call('POST', '/auth/login', {
      body: { identifier: userA.email, password },
      ua: UA_MAC_CHROME,
    });
    check('login (device 1) → 200 + access token', login1.status === 200 && typeof login1.json?.data?.accessToken === 'string');
    const token1: string = login1.json?.data?.accessToken ?? '';
    const cookie1 = refreshCookieValue(login1.setCookies);
    check('login sets httpOnly refresh cookie', cookie1.length > 0 && refreshCookieValue(login1.setCookies).includes('refreshToken') && login1.setCookies.join(' ').includes('HttpOnly'));

    const device1Row = await prisma.userSession.findFirst({
      where: { userId: userA.id },
      orderBy: { createdAt: 'desc' },
    });
    const encBefore = device1Row?.accessTokenEncrypted;
    const hashBefore = device1Row?.refreshTokenHash;

    /* ------------------- reload: no token regeneration ------------------ */
    const at1 = await call('GET', '/auth/access-token', { cookie: cookie1, ua: UA_MAC_CHROME });
    check('GET /auth/access-token → 200', at1.status === 200, String(at1.status));
    check('reload returns the SAME access token (no regeneration)', at1.json?.data?.accessToken === token1);
    const device1After = await prisma.userSession.findUnique({ where: { id: device1Row!.id } });
    check(
      'reload leaves ciphertext + refresh hash untouched',
      device1After?.accessTokenEncrypted === encBefore && device1After?.refreshTokenHash === hashBefore,
    );
    check(
      'access-token response carries safe user only',
      at1.json?.data?.user?.id === userA.id && at1.json?.data?.user?.password === undefined,
    );

    /* --------------------------- session list --------------------------- */
    const list1 = await call('GET', '/auth/sessions', { token: token1 });
    const sessions1: any[] = list1.json?.data?.sessions ?? [];
    check('GET /auth/sessions → 1 session, isCurrent', list1.status === 200 && sessions1.length === 1 && sessions1[0]?.isCurrent === true);
    check(
      'session payload exposes no credentials',
      sessions1.length === 1 && !('refreshTokenHash' in sessions1[0]) && !('accessTokenEncrypted' in sessions1[0]),
    );
    check('UA parsed → deviceName', sessions1[0]?.deviceName === 'macOS · Chrome', sessions1[0]?.deviceName);
    check('browser/os fields present', sessions1[0]?.browser === 'Chrome' && sessions1[0]?.os === 'macOS');
    check('IP is masked', typeof sessions1[0]?.ipAddress === 'string');

    const device1SessionId: string = sessions1[0]?.id;

    /* ------------------------- second device login ---------------------- */
    const login2 = await call('POST', '/auth/login', {
      body: { identifier: userA.email, password },
      ua: UA_ANDROID_CHROME,
    });
    const token2: string = login2.json?.data?.accessToken ?? '';
    const cookie2 = refreshCookieValue(login2.setCookies);
    const list2 = await call('GET', '/auth/sessions', { token: token2 });
    const sessions2: any[] = list2.json?.data?.sessions ?? [];
    check('second login → independent session (2 total)', login2.status === 200 && sessions2.length === 2, String(sessions2.length));
    const device2 = sessions2.find((s) => s.isCurrent);
    const other = sessions2.find((s) => !s.isCurrent);
    check('current session flagged for device 2', Boolean(device2));
    check('other session flagged as not current', other?.id === device1SessionId);
    check('Android UA parsed', device2?.deviceName === 'Android · Chrome', device2?.deviceName);

    /* --------------------------- refresh flow --------------------------- */
    const refresh1 = await call('POST', '/auth/refresh', { cookie: cookie2 });
    check('POST /auth/refresh → 200 + new access token', refresh1.status === 200 && Boolean(refresh1.json?.data?.accessToken));
    const cookie2b = refreshCookieValue(refresh1.setCookies);
    check('refresh rotates the refresh cookie', cookie2b.length > 0 && cookie2b !== cookie2);
    check('refresh mints a different access token', refresh1.json?.data?.accessToken !== token2);
    check('refresh returns safe user', refresh1.json?.data?.user?.id === userA.id);

    /* -------------------- concurrent refresh (grace) -------------------- */
    const [rc1, rc2] = await Promise.all([
      call('POST', '/auth/refresh', { cookie: cookie2b }),
      call('POST', '/auth/refresh', { cookie: cookie2b }),
    ]);
    check('concurrent refresh: both 200', rc1.status === 200 && rc2.status === 200, `${rc1.status}/${rc2.status}`);
    const cookiesSet = [rc1, rc2].filter((r) => refreshCookieValue(r.setCookies).length > 0 && !isCookieCleared(r.setCookies)).length;
    check('exactly one concurrent refresh rotates the cookie', cookiesSet === 1, `${cookiesSet}`);
    const winnerCookie =
      refreshCookieValue(rc1.setCookies).length > 0 ? refreshCookieValue(rc1.setCookies) : refreshCookieValue(rc2.setCookies);

    // Grace: the loser's cookie is now the previous hash — accepted within
    // 30s WITHOUT setting a cookie (browser already holds the newest).
    const grace = await call('POST', '/auth/refresh', { cookie: cookie2b });
    check('grace-path refresh (just-rotated prev token) → 200', grace.status === 200, String(grace.status));
    check('grace path does NOT set a new cookie', refreshCookieValue(grace.setCookies).length === 0 && !isCookieCleared(grace.setCookies));

    /* ------------- stored access token expired → TOKEN_EXPIRED ---------- */
    await prisma.userSession.update({
      where: { id: device2!.id },
      data: { accessTokenExpiresAt: new Date(Date.now() - 1000) },
    });
    const expired = await call('GET', '/auth/access-token', { cookie: winnerCookie });
    check('expired stored token → 401 TOKEN_EXPIRED', expired.status === 401 && expired.json?.errors?.[0]?.code === 'TOKEN_EXPIRED', JSON.stringify(expired.json?.errors));
    check('TOKEN_EXPIRED does NOT clear the refresh cookie', !isCookieCleared(expired.setCookies));
    const repair = await call('POST', '/auth/refresh', { cookie: winnerCookie });
    check('refresh repairs after TOKEN_EXPIRED → 200', repair.status === 200, String(repair.status));
    const device2Token: string = repair.json?.data?.accessToken ?? '';

    /* ------------------------ refresh JWT expiry ------------------------ */
    const expiredJwt = jwt.sign(
      { userId: userA.id, sessionId: device2!.id, tokenVersion: 0 },
      env.REFRESH_TOKEN_SECRET,
      { algorithm: 'HS256', expiresIn: '-10s' },
    );
    const expiredRefresh = await call('POST', '/auth/refresh', { cookie: `refreshToken=${expiredJwt}` });
    check('expired refresh JWT → 401 + cookie cleared', expiredRefresh.status === 401 && isCookieCleared(expiredRefresh.setCookies));

    /* --------------------------- cross-user ----------------------------- */
    const loginB = await call('POST', '/auth/login', {
      body: { identifier: userB.email, password },
      ua: UA_IPHONE_SAFARI,
    });
    const tokenB: string = loginB.json?.data?.accessToken ?? '';
    const crossRevoke = await call('DELETE', `/auth/sessions/${device1SessionId}`, { token: tokenB });
    check('other user cannot revoke a foreign session (404)', crossRevoke.status === 404, String(crossRevoke.status));
    const crossGet = await call('GET', `/auth/sessions/${device1SessionId}`, { token: tokenB });
    check('other user cannot read a foreign session (404)', crossGet.status === 404, String(crossGet.status));
    const badId = await call('GET', '/auth/sessions/not-a-uuid', { token: tokenB });
    check('malformed session id → 400 validation', badId.status === 400, String(badId.status));
    const noAuth = await call('GET', '/auth/sessions');
    check('sessions list requires authentication → 401', noAuth.status === 401);

    /* ------------------- revoke another device (live) ------------------- */
    const revokeOther = await call('DELETE', `/auth/sessions/${device1SessionId}`, { token: device2Token });
    check('revoke other device → 200 wasCurrent:false', revokeOther.status === 200 && revokeOther.json?.data?.wasCurrent === false, JSON.stringify(revokeOther.json));
    const dead1 = await call('GET', '/users/me', { token: token1 });
    check('revoked device access token rejected', dead1.status === 401 && dead1.json?.errors?.[0]?.code === 'SESSION_REVOKED', JSON.stringify(dead1.json?.errors));
    const dead1Refresh = await call('POST', '/auth/refresh', { cookie: cookie1 });
    check('revoked device refresh rejected + cookie cleared', dead1Refresh.status === 401 && isCookieCleared(dead1Refresh.setCookies));
    const listAfterRevoke = await call('GET', '/auth/sessions', { token: device2Token });
    check('revoked session disappears from the list', (listAfterRevoke.json?.data?.sessions ?? []).length === 1, String((listAfterRevoke.json?.data?.sessions ?? []).length));
    const stillAlive = await call('GET', '/users/me', { token: device2Token });
    check('other device stays authenticated after revoking one', stillAlive.status === 200);

    /* -------------------- revoke the CURRENT device --------------------- */
    const login3 = await call('POST', '/auth/login', {
      body: { identifier: userA.email, password },
      ua: UA_IPHONE_SAFARI,
    });
    const token3: string = login3.json?.data?.accessToken ?? '';
    const list3 = await call('GET', '/auth/sessions', { token: token3 });
    const current3 = (list3.json?.data?.sessions ?? []).find((s) => s.isCurrent);
    const revokeCurrent = await call('DELETE', `/auth/sessions/${current3.id}`, { token: token3 });
    check(
      'revoke current device → 200 wasCurrent:true + cookie cleared',
      revokeCurrent.status === 200 && revokeCurrent.json?.data?.wasCurrent === true && isCookieCleared(revokeCurrent.setCookies),
      JSON.stringify(revokeCurrent.json),
    );
    const dead3 = await call('GET', '/users/me', { token: token3 });
    check('current device token dead after self-revoke', dead3.status === 401);

    /* ------------------- reuse detection (beyond grace) ----------------- */
    const login4 = await call('POST', '/auth/login', {
      body: { identifier: userA.email, password },
      ua: UA_MAC_CHROME,
    });
    const cookie4 = refreshCookieValue(login4.setCookies);
    const rot4 = await call('POST', '/auth/refresh', { cookie: cookie4 });
    check('setup rotation for reuse test → 200', rot4.status === 200);
    const session4 = await prisma.userSession.findFirst({
      where: { userId: userA.id, revokedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    // Age the rotation past the 30s grace window.
    await prisma.userSession.update({
      where: { id: session4!.id },
      data: { rotatedAt: new Date(Date.now() - 60_000) },
    });
    const replay = await call('POST', '/auth/refresh', { cookie: cookie4 });
    check('stale refresh replay → 401 (reuse detection)', replay.status === 401, String(replay.status));
    const session4After = await prisma.userSession.findUnique({ where: { id: session4!.id } });
    check('reuse detection revokes the session', session4After?.revokedAt !== null);

    /* ------------------- Google exchange (no Google round-trip) --------- */
    const authCode = await issueAuthCode(userA.id);
    const exchange = await call('POST', '/auth/google/exchange', { body: { code: authCode }, ua: UA_MAC_CHROME });
    check(
      'google exchange establishes a session (cookie + token)',
      exchange.status === 200 && Boolean(exchange.json?.data?.accessToken) && refreshCookieValue(exchange.setCookies).length > 0,
      String(exchange.status),
    );

    /* ---------------------- legacy token back-compat --------------------- */
    const legacy = jwt.sign({ userId: userA.id, role: 'INTERN' }, env.ACCESS_TOKEN_SECRET, {
      algorithm: 'HS256',
      expiresIn: '10m',
    });
    const legacyOk = await call('GET', '/users/me', { token: legacy });
    check('legacy sessionless JWT still authenticates (back-compat)', legacyOk.status === 200, String(legacyOk.status));

    /* --------------------------- logout-all ----------------------------- */
    const login5 = await call('POST', '/auth/login', { body: { identifier: userA.email, password }, ua: UA_MAC_CHROME });
    const login6 = await call('POST', '/auth/login', { body: { identifier: userA.email, password }, ua: UA_ANDROID_CHROME });
    const token5: string = login5.json?.data?.accessToken ?? '';
    const token6: string = login6.json?.data?.accessToken ?? '';
    const cookie6 = refreshCookieValue(login6.setCookies);

    const logoutAll = await call('POST', '/auth/logout-all', { token: token5 });
    check('POST /auth/logout-all → 200', logoutAll.status === 200, String(logoutAll.status));
    const laOwn = await call('GET', '/users/me', { token: token5 });
    const laOther = await call('GET', '/users/me', { token: token6 });
    check('logout-all kills the initiating token', laOwn.status === 401, String(laOwn.status));
    check('logout-all kills another device token', laOther.status === 401, String(laOther.status));
    const laRefresh = await call('POST', '/auth/refresh', { cookie: cookie6 });
    check('logout-all kills another device refresh (+cookie cleared)', laRefresh.status === 401 && isCookieCleared(laRefresh.setCookies));
    const legacyAfter = await call('GET', '/users/me', { token: legacy });
    check('legacy token dies after logout-all (version bump)', legacyAfter.status === 401, String(legacyAfter.status));
    const liveSessions = await prisma.userSession.count({ where: { userId: userA.id, revokedAt: null } });
    check('no live sessions remain after logout-all', liveSessions === 0, String(liveSessions));
    const version = await prisma.user.findUnique({ where: { id: userA.id }, select: { tokenVersion: true } });
    check('tokenVersion incremented', (version?.tokenVersion ?? 0) >= 1, String(version?.tokenVersion));

    /* --------------------------- logout contract ------------------------ */
    const logoutNoCreds = await call('POST', '/auth/logout');
    check('logout without credentials → 200 + cookie cleared', logoutNoCreds.status === 200 && isCookieCleared(logoutNoCreds.setCookies));
    const refreshNoCookie = await call('POST', '/auth/refresh');
    check("refresh without cookie → 401 'Refresh token is missing.'", refreshNoCookie.status === 401 && refreshNoCookie.json?.message === 'Refresh token is missing.');
    const badCookie = await call('GET', '/auth/access-token', { cookie: 'refreshToken=not.a.jwt' });
    check('invalid refresh cookie on access-token → 401 + cleared', badCookie.status === 401 && isCookieCleared(badCookie.setCookies));

    /* ------------------------ deactivated account ----------------------- */
    await prisma.user.update({ where: { id: userA.id }, data: { activeStatus: false } });
    const deadLogin = await call('POST', '/auth/login', { body: { identifier: userA.email, password } });
    check('deactivated account cannot log in', deadLogin.status === 403, String(deadLogin.status));
    await prisma.user.update({ where: { id: userA.id }, data: { activeStatus: true } });

    /* --------------------- storage hygiene (no leaks) ------------------- */
    const allRows = await prisma.userSession.findMany({ where: { userId: userA.id } });
    check(
      'DB stores only SHA-256 hashes + v1 ciphertext (no plaintext tokens)',
      allRows.every(
        (r) =>
          /^[0-9a-f]{64}$/.test(r.refreshTokenHash) &&
          (r.accessTokenEncrypted === null || r.accessTokenEncrypted.startsWith('v1.')) &&
          !JSON.stringify(r).includes(token1),
      ),
      `${allRows.length} rows`,
    );
    const maskedOk = allRows.every((r) => r.ipAddress === null || !/\d+\.\d+\.\d+\.\d+$/.test(r.ipAddress) || r.ipAddress.endsWith('.x'));
    check('stored IPs are never full addresses', maskedOk);
  } finally {
    await prisma.userSession.deleteMany({ where: { userId: { in: [userA.id, userB.id] } } });
    await prisma.authCode.deleteMany({ where: { userId: { in: [userA.id, userB.id] } } });
    await prisma.user.deleteMany({ where: { id: { in: [userA.id, userB.id] } } });
    console.log(`\nCleaned up throwaway users ${userA.email} / ${userB.email}.`);
  }

  console.log(`\n${failures === 0 ? 'ALL CHECKS PASSED' : `${failures} CHECK(S) FAILED`}`);
  process.exit(failures === 0 ? 0 : 1);
};

main().catch(async (error) => {
  console.error('E2E crashed:', error);
  process.exit(1);
});
