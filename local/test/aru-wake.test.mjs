import test from 'node:test';
import assert from 'node:assert/strict';
import { createDecipheriv, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import {
  createAruWakeTransport,
  parseSenderBundle,
  sealWakeEvent,
  submitWakeMessage,
  validateSenderBundle,
} from '../aru/wake-client.mjs';

function installBundle() {
  return {
    schema: 'aru.wake-bridge.sender-bundle.v2',
    triggerId: 'test-trigger',
    submitURL: 'https://example.invalid/submit',
    submitToken: 'test-submit-token-123456',
    encryptionKey: randomBytes(32).toString('base64'),
  };
}

function decrypt(bundle, envelope) {
  const raw = Buffer.from(envelope.sealedPayload, 'base64');
  const nonce = raw.subarray(0, 12);
  const ciphertext = raw.subarray(12, raw.length - 16);
  const tag = raw.subarray(raw.length - 16);
  const decipher = createDecipheriv('aes-256-gcm', Buffer.from(bundle.encryptionKey, 'base64'), nonce);
  decipher.setAuthTag(tag);
  return JSON.parse(Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8'));
}

test('发送凭据能校验，坏凭据不会说出密钥内容', () => {
  const good = installBundle();
  assert.equal(validateSenderBundle(good), good);
  assert.equal(parseSenderBundle(JSON.stringify(good)).triggerId, 'test-trigger');
  assert.throws(() => validateSenderBundle({ ...good, schema: 'wrong' }), /重新复制/);
  assert.throws(() => parseSenderBundle('{不是json'), /不是有效的 JSON/);
  const bad = { ...good, encryptionKey: Buffer.alloc(7).toString('base64') };
  assert.throws(() => validateSenderBundle(bad), error => {
    assert.equal(error.message.includes(good.submitToken), false);
    assert.equal(error.message.includes(good.encryptionKey), false);
    return true;
  });
});

test('唤醒内容加密后提交，正文和提交钥匙都不在明文里', async () => {
  const bundle = installBundle();
  const received = [];
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    received.push({ method: req.method, auth: req.headers.authorization, body: Buffer.concat(chunks).toString('utf8') });
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{"ok":true}');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const port = server.address().port;
    const target = { ...bundle, submitURL: `http://127.0.0.1:${port}/submit` };
    const result = await submitWakeMessage(target, '（游戏内容更新啦）');
    assert.equal(result.accepted, true);
    assert.equal(received.length, 1);
    assert.equal(received[0].method, 'POST');
    assert.equal(received[0].auth, 'Bearer ' + bundle.submitToken);
    assert.equal(received[0].body.includes('游戏内容'), false);
    const envelope = JSON.parse(received[0].body);
    assert.equal(envelope.schema, 'aru.wake-bridge.sealed-event.v1');
    assert.equal(envelope.eventId, result.eventId);
    const payload = decrypt(target, envelope);
    assert.equal(payload.schema, 'aru.wake-bridge.payload.v2');
    assert.equal(payload.triggerId, bundle.triggerId);
    assert.equal(payload.content, '（游戏内容更新啦）');
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('同一条内容每次用新随机数，密文不一样', () => {
  const bundle = installBundle();
  const a = sealWakeEvent(bundle, '同一句');
  const b = sealWakeEvent(bundle, '同一句');
  assert.notEqual(a.eventId, b.eventId);
  assert.notEqual(a.sealedPayload, b.sealedPayload);
});

test('Host 拒绝时只报状态码，不把凭据拼进错误', async () => {
  const bundle = installBundle();
  const server = createServer((req, res) => { res.writeHead(403); res.end('no'); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const target = { ...bundle, submitURL: `http://127.0.0.1:${server.address().port}/submit` };
    await assert.rejects(() => submitWakeMessage(target, '测试'), error => {
      assert.match(error.message, /HTTP 403/);
      assert.equal(error.message.includes(bundle.submitToken), false);
      assert.equal(error.message.includes(bundle.encryptionKey), false);
      return true;
    });
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('createAruWakeTransport 保持短文案原样提交', async () => {
  const bundle = installBundle();
  const original = globalThis.fetch;
  let seen = null;
  globalThis.fetch = async (url, init) => {
    seen = { url, body: JSON.parse(init.body), headers: init.headers };
    return { ok: true, status: 200 };
  };
  try {
    const send = createAruWakeTransport(bundle);
    await send('（游戏中叫你）');
    const payload = decrypt(bundle, seen.body);
    assert.equal(payload.content, '（游戏中叫你）');
    assert.equal(seen.headers.authorization, 'Bearer ' + bundle.submitToken);
  } finally {
    globalThis.fetch = original;
  }
});
