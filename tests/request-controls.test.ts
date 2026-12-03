import assert from 'node:assert/strict';
import test from 'node:test';
import { readChatRequest } from '../src/features/chat/read-request';
import { allowRequest, reserveRequest } from '../src/lib/http/rate-limit';

test('chat rejects an oversized streamed body without a content-length header', async () => {
  const request = new Request('http://localhost/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: 'hello', padding: 'x'.repeat(64 * 1024) }),
  });
  assert.equal(request.headers.get('content-length'), null);
  const response = await readChatRequest(request);
  assert.ok(response instanceof Response);
  assert.equal(response.status, 413);
});

test('request and active reply limits are scoped by key', () => {
  assert.equal(allowRequest('test:account-a', 1, 60_000), true);
  assert.equal(allowRequest('test:account-a', 1, 60_000), false);
  assert.equal(allowRequest('test:account-b', 1, 60_000), true);

  const release = reserveRequest('test:workspace', 1);
  assert.ok(release);
  assert.equal(reserveRequest('test:workspace', 1), undefined);
  release();
  const next = reserveRequest('test:workspace', 1);
  assert.ok(next);
  next();
});
