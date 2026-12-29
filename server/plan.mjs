import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { createParser } from 'eventsource-parser';
import open from 'open';

const issuer = 'https://auth.openai.com';
const resource = 'https://api.openai.com/v1';
const keys = createRemoteJWKSet(new URL(issuer + '/.well-known/jwks.json'));
const dynamic = 'dynamic_agent_client';
const grant = 'chatgpt.tokens.use.direct';
const random = () => randomBytes(32).toString('base64url');

export function registration(dir = join(homedir(), '.prism-vibgyor')) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = join(dir, 'registration.json');
  function save(value) {
    const temp = file + '.' + randomUUID();
    writeFileSync(temp, JSON.stringify(value), { mode: 0o600, flag: 'wx' });
    renameSync(temp, file);
  }
  let data;
  try {
    data = JSON.parse(readFileSync(file, 'utf8'));
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
    data = { host: 'urn:uuid:' + randomUUID() };
    save(data);
  }
  return { data, save };
}

export async function readAnswer(body) {
  let answer;
  const parser = createParser({
    onEvent({ data }) {
      if (data === '[DONE]') return;
      const event = JSON.parse(data);
      if (
        ['response.failed', 'response.incomplete', 'error'].includes(event.type)
      )
        throw new Error();
      if (event.type === 'response.completed') {
        answer = event.response.output
          .flatMap((item) => item.content || [])
          .map((part) => part.text || part.refusal)
          .filter(Boolean)
          .join('\n')
          .trim();
      }
    },
  });
  for await (const chunk of body.pipeThrough(new TextDecoderStream())) {
    parser.feed(chunk);
    if (answer) return answer;
  }
  throw new Error('Incomplete response');
}

export function createPlan({
  store = registration(),
  request = fetch,
  launch = open,
  jwks = keys,
} = {}) {
  let saved = store.data;
  let pending, session, refreshing, message, welcome;
  function status() {
    if (pending && pending.until < Date.now()) {
      pending = undefined;
      message = 'Sign-in expired. Try again.';
    }
    return {
      signedIn: !!session,
      pending: !!pending,
      error: message,
      returning: !!saved.client,
      welcome: !!welcome,
    };
  }
  async function start(port, fresh) {
    if (status().pending || session) return;
    message = undefined;
    const client = fresh ? undefined : saved.client;
    const attempt = (pending = {
      client,
      state: random(),
      nonce: random(),
      verifier: random(),
      redirect: 'http://127.0.0.1:' + port + '/auth/callback',
      until: Date.now() + 300000,
    });
    const params = new URLSearchParams({
      client_id: client || dynamic,
      ...(client ? {} : { agent_name_hint: 'PRISM-VIBGYOR' }),
      ext_agent_host_id: saved.host,
      response_type: 'code',
      redirect_uri: attempt.redirect,
      scope: 'openid profile email offline_access resource.invoke ' + grant,
      resource,
      state: attempt.state,
      nonce: attempt.nonce,
      code_challenge_method: 'S256',
      code_challenge: createHash('sha256')
        .update(attempt.verifier)
        .digest('base64url'),
    });
    try {
      await launch(issuer + '/api/accounts/authorize?' + params);
    } catch {
      pending = undefined;
      message = 'Could not open the browser on the server computer.';
    }
  }
  async function exchange(client, fields, previous) {
    const result = await request(issuer + '/api/accounts/oauth/token', {
      method: 'POST',
      body: new URLSearchParams({ ...fields, client_id: client, resource }),
      signal: AbortSignal.timeout(15000),
      redirect: 'error',
    });
    if (!result.ok) throw new Error();
    const data = await result.json();
    const scopes = (data.scope ?? previous?.scope ?? '').split(/\s+/);
    if (
      !scopes.includes(grant) ||
      !scopes.includes('resource.invoke') ||
      !data.access_token ||
      !(data.expires_in > 0)
    )
      throw new Error();
    return {
      access: data.access_token,
      refresh: data.refresh_token || previous?.refresh,
      id: data.id_token,
      scope: scopes.join(' '),
      expires: Date.now() + data.expires_in * 1000,
    };
  }
  async function callback(params) {
    const attempt = pending;
    if (
      !status().pending ||
      attempt.used ||
      !params.get('state') ||
      params.get('state') !== attempt.state
    )
      return false;
    attempt.used = true;
    try {
      const client = params.get('client_id') ?? attempt.client;
      const code = params.get('code');
      if (
        params.has('error') ||
        !code ||
        !client ||
        client === dynamic ||
        (attempt.client && attempt.client !== client)
      )
        throw new Error();
      const next = await exchange(client, {
        grant_type: 'authorization_code',
        code,
        redirect_uri: attempt.redirect,
        code_verifier: attempt.verifier,
      });
      const { payload } = await jwtVerify(next.id, jwks, {
        algorithms: ['RS256'],
        issuer,
        audience: client,
        requiredClaims: ['exp', 'sub', 'nonce'],
      });
      if (
        !payload.sub ||
        payload.nonce !== attempt.nonce ||
        (attempt.client && saved.sub !== payload.sub) ||
        pending !== attempt
      )
        throw new Error();
      const record = { host: saved.host, client, sub: payload.sub };
      store.save(record);
      welcome = !saved.client;
      saved = record;
      session = next;
      return true;
    } catch {
      if (pending === attempt)
        message =
          'ChatGPT plan access was not granted or verified. Check eligibility and retry.';
      return false;
    } finally {
      if (pending === attempt) pending = undefined;
    }
  }
  async function logout() {
    const previous = session,
      client = saved.client;
    pending = session = message = welcome = undefined;
    if (!previous?.refresh) return;
    for (let i = 0; i < 2; i++) {
      if (i) await new Promise((resolve) => setTimeout(resolve, 500));
      const response = await request(issuer + '/api/accounts/oauth/revoke', {
        method: 'POST',
        body: new URLSearchParams({
          token: previous.refresh,
          token_type_hint: 'refresh_token',
          client_id: client,
        }),
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
      }).catch(() => null);
      if (response?.ok) return;
      if (response && response.status < 500) break;
    }
    message = 'Signed out locally. Confirm disconnection in ChatGPT settings.';
  }
  async function ask(question) {
    if (!session) return [401, { error: 'Continue with ChatGPT first.' }];
    if (session.expires < Date.now() + 60000) {
      const before = session;
      refreshing ??= exchange(
        saved.client,
        { grant_type: 'refresh_token', refresh_token: before.refresh },
        before,
      )
        .catch(() => undefined)
        .finally(() => {
          refreshing = undefined;
        });
      const next = await refreshing;
      if (session === before) session = next;
      if (!session || session !== next)
        return [401, { error: 'Please sign in again.' }];
    }
    const current = session;
    const headers = { Authorization: 'Bearer ' + current.access };
    const signal = AbortSignal.timeout(45000);
    function failure(r) {
      if (r.status === 401 && current === session) session = undefined;
      return [
        r.status,
        {
          error:
            r.status === 429
              ? 'ChatGPT usage limit reached. Manage usage or retry later.'
              : r.status === 401
                ? 'Please sign in again.'
                : 'Request unavailable. Check ChatGPT plan access.',
        },
      ];
    }
    if (!current.model) {
      const catalog = await request(resource + '/models', { headers, signal });
      if (!catalog.ok) return failure(catalog);
      current.model = (await catalog.json()).models?.find(
        (m) => m.visibility === 'list',
      )?.slug;
      if (!current.model)
        return [403, { error: 'No eligible ChatGPT model found.' }];
    }
    if (current !== session) return [401, { error: 'Session changed.' }];
    const result = await request(resource + '/responses', {
      method: 'POST',
      signal,
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: current.model,
        store: false,
        stream: true,
        instructions: 'Answer concisely in plain text.',
        input: [{ role: 'user', content: question }],
      }),
    });
    if (!result.ok) return failure(result);
    return [200, { answer: await readAnswer(result.body) }];
  }
  return {
    status,
    start,
    callback,
    logout,
    ask,
    dismiss() {
      welcome = false;
    },
  };
}
