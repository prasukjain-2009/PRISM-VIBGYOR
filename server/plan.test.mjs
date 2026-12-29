import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPair, SignJWT } from 'jose';
import { createHash } from 'node:crypto';
import { createPlan, readAnswer } from './plan.mjs';

const { privateKey, publicKey } = await generateKeyPair('RS256');
function setup({ invalidNonce = false, missingGrant = false } = {}) {
  let params,
    saved,
    revoked = false;
  const plan = createPlan({
    store: {
      data: { host: 'urn:uuid:test' },
      save: (data) => {
        saved = data;
      },
    },
    launch: async (url) => {
      params = new URL(url).searchParams;
    },
    jwks: publicKey,
    request: async (url, { body, headers }) => {
      if (url.endsWith('/revoke')) {
        revoked = body.get('token') === 'rotated';
        return new Response();
      }
      if (url.endsWith('/token')) {
        if (body.get('grant_type') === 'refresh_token') {
          assert.equal(body.get('refresh_token'), 'first');
          return Response.json({
            access_token: 'new',
            refresh_token: 'rotated',
            expires_in: 3600,
          });
        }
        assert.equal(body.get('client_id'), 'issued');
        assert.equal(body.get('redirect_uri'), params.get('redirect_uri'));
        assert.equal(
          createHash('sha256')
            .update(body.get('code_verifier'))
            .digest('base64url'),
          params.get('code_challenge'),
        );
        const id_token = await new SignJWT({
          nonce: invalidNonce ? 'bad' : params.get('nonce'),
        })
          .setProtectedHeader({ alg: 'RS256' })
          .setIssuer('https://auth.openai.com')
          .setSubject('person')
          .setAudience('issued')
          .setExpirationTime('5m')
          .sign(privateKey);
        return Response.json({
          id_token,
          access_token: 'old',
          refresh_token: 'first',
          expires_in: 30,
          scope: missingGrant ? 'openid' : params.get('scope'),
        });
      }
      assert.equal(headers.Authorization, 'Bearer new');
      if (url.endsWith('/models'))
        return Response.json({
          models: [{ visibility: 'list', slug: 'demo' }],
        });
      const data = JSON.parse(body);
      assert.equal(data.model, 'demo');
      assert.equal(data.stream, true);
      assert.equal(data.store, false);
      assert.equal(data.input[0].content, 'Hello');
      const event = {
        type: 'response.completed',
        response: { output: [{ content: [{ text: 'Hi' }] }] },
      };
      return new Response('data: ' + JSON.stringify(event) + '\n\n');
    },
  });
  const callback = () =>
    new URLSearchParams({
      state: params.get('state'),
      client_id: 'issued',
      code: 'code',
    });
  return { plan, callback, check: () => ({ saved, params, revoked }) };
}

test('register, validate, rotate, stream, revoke and reuse registration', async () => {
  const { plan, callback, check } = setup();
  await plan.start(8787);
  assert.equal(check().params.get('client_id'), 'dynamic_agent_client');
  assert.equal(await plan.callback(new URLSearchParams('state=wrong')), false);
  assert.equal(await plan.callback(callback()), true);
  assert.equal(await plan.callback(callback()), false);
  assert.deepEqual(check().saved, {
    client: 'issued',
    sub: 'person',
    host: 'urn:uuid:test',
  });
  assert.deepEqual(await plan.ask('Hello'), [200, { answer: 'Hi' }]);
  await plan.logout();
  assert.ok(check().revoked);
  assert.equal((await plan.ask('Hello'))[0], 401);
  await plan.start(8787);
  assert.equal(check().params.get('client_id'), 'issued');
  assert.equal(check().params.has('agent_name_hint'), false);
  const changed = callback();
  changed.set('client_id', 'different');
  assert.equal(await plan.callback(changed), false);
});
test('invalid nonce or missing consent never enables inference', async () => {
  for (const options of [{ invalidNonce: true }, { missingGrant: true }]) {
    const { plan, callback } = setup(options);
    await plan.start(8787);
    assert.equal(await plan.callback(callback()), false);
    assert.equal(plan.status().signedIn, false);
  }
});
test('incomplete streams are rejected', async () => {
  await assert.rejects(readAnswer(new Response('data: [DONE]\n\n').body));
});
