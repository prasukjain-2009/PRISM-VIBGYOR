import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { createPlan } from './plan.mjs';

export function createApi({
  key,
  plan = key === undefined ? createPlan() : null,
  request = fetch,
} = {}) {
  return createServer(async (req, res) => {
    const port = req.socket.localPort;
    if (
      !['127.0.0.1', 'localhost', '10.0.2.2'].some(
        (host) => req.headers.host === host + ':' + port,
      )
    )
      return send(403, {});
    if (plan && req.method === 'GET' && req.url.startsWith('/auth/callback?')) {
      const ok = await plan.callback(
        new URL(req.url, 'http://127.0.0.1').searchParams,
      );
      res.writeHead(ok ? 200 : 400, {
        'Content-Type': 'text/plain',
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
      });
      return res.end(
        ok
          ? 'Connected to ChatGPT. Return to PRISM.'
          : 'Sign-in failed. Return to PRISM to retry.',
      );
    }
    const origin = req.headers.origin;
    if (origin) {
      if (
        !['http://localhost:8081', 'http://127.0.0.1:8081'].includes(origin)
      ) {
        return send(403, {});
      }
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      res.setHeader('Access-Control-Allow-Methods', 'POST');
      if (req.method === 'OPTIONS') return send(204, {});
    }
    function send(status, data) {
      res.writeHead(status, {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
      });
      res.end(JSON.stringify(data));
    }
    if (req.method !== 'POST') return send(404, {});
    if (req.headers['content-type'] !== 'application/json')
      return send(415, {});
    if (req.url === '/session' || req.url.startsWith('/auth/')) {
      if (!plan) return send(200, { apiKey: true, signedIn: !!key });
      if (req.url === '/auth/start' || req.url === '/auth/new')
        await plan.start(port, req.url === '/auth/new');
      if (req.url === '/auth/logout') await plan.logout();
      if (req.url === '/auth/dismiss') plan.dismiss();
      return send(200, plan.status());
    }
    if (req.url !== '/ask') return send(404, {});
    let question;
    try {
      let body = '';
      req.setEncoding('utf8');
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 12000)
          return send(413, { error: 'Request too large.' });
      }
      const input = JSON.parse(body);
      if (Boolean(input.apiKey) !== !plan) return send(409,{error:'Server mode changed. Reload PRISM.'});
      question = input.question.trim();
      if (!question || question.length > 2000) throw new Error();
    } catch {
      return send(400, { error: 'Enter a question up to 2,000 characters.' });
    }
    if (plan) {
      try {
        return send(...(await plan.ask(question)));
      } catch {
        return send(502, {
          error: 'ChatGPT did not complete the request. Please retry.',
        });
      }
    }
    if (!key)
      return send(503, {
        error: 'Set OPENAI_KEY or OPENAI_API_KEY on the server and restart it.',
      });
    try {
      const response = await request('https://api.openai.com/v1/responses', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + key,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: process.env.OPENAI_MODEL || 'gpt-5.4-mini',
          input: question,
          instructions: 'Answer concisely in plain text.',
          max_output_tokens: 2048,
          store: false,
        }),
        signal: AbortSignal.timeout(45000),
      });
      if (response.status === 429) {
        const data = await response.json().catch(() => null);
        return send(429, {
          error:
            data?.error?.code === 'insufficient_quota'
              ? 'OpenAI API quota exhausted. Check project billing and limits.'
              : 'OpenAI request limit reached. Retry later.',
        });
      }
      if (!response.ok) throw new Error();
      const { output } = await response.json();
      const answer = output
        .flatMap((item) => item.content ?? [])
        .map((part) => part.text || part.refusal)
        .filter(Boolean)
        .join('\n')
        .trim();
      if (!answer) throw new Error();
      send(200, { answer });
    } catch {
      send(502, {
        error:
          'No answer received. Check the server key and model, then retry.',
      });
    }
  });
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const options = process.argv.includes('--api-key')
    ? {
        key:
          process.env.OPENAI_API_KEY ||
          process.env.OPENAI_KEY ||
          process.env.OPENAI ||
          '',
      }
    : {};
  createApi(options).listen(8787, '127.0.0.1', () =>
    console.log('PRISM API on http://127.0.0.1:8787'),
  );
}
