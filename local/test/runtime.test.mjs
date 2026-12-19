import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CompanionEngine } from '../core/companion.mjs';
import { loadOrCreateConfig, saveConfig, updateSettings } from '../runtime/config-store.mjs';
import { ChatStore, StateStore, pruneMessages } from '../runtime/state-store.mjs';
import { createUiServer } from '../runtime/ui-server.mjs';

const PUBLIC_DIR = fileURLToPath(new URL('../public', import.meta.url));

async function tempDir() {
  return mkdtemp(join(tmpdir(), 'coplay-aru-fork-test-'));
}

test('第一次启动生成配置和本机 MCP 口令，第二次不会换口令', async () => {
  const dir = await tempDir();
  try {
    const a = await loadOrCreateConfig(dir);
    assert.match(a.mcp.token, /^[a-f0-9]{48}$/);
    assert.equal(a.prompts.auto, '（游戏内容更新啦）');
    assert.equal(a.trigger.lines, 8);
    assert.equal(a.chatRetentionDays, 3);
    assert.equal(a.aruSenderBundle, null);
    const b = await loadOrCreateConfig(dir);
    assert.equal(b.mcp.token, a.mcp.token);
    const text = await readFile(join(dir, 'config.local.json'), 'utf8');
    assert.equal(text.includes(a.mcp.token), true, '口令只应存在被 gitignore 的本地配置里');
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('改文案和门槛会写回本地配置，重启仍生效', async () => {
  const dir = await tempDir();
  try {
    const config = await loadOrCreateConfig(dir);
    const next = updateSettings(config, {
      prompts: { auto: '（我又有新剧情了）', manual: '（来看看）', chatPrefix: '（电脑窗）：' },
      trigger: { lines: 5, characters: 250 },
    });
    Object.assign(config, next);
    await saveConfig(dir, config);
    const again = await loadOrCreateConfig(dir);
    assert.equal(again.prompts.auto, '（我又有新剧情了）');
    assert.equal(again.prompts.manual, '（来看看）');
    assert.equal(again.prompts.chatPrefix, '（电脑窗）：');
    assert.equal(again.trigger.lines, 5);
    assert.equal(again.trigger.characters, 250);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('进度快照写到磁盘后还能读回来', async () => {
  const dir = await tempDir();
  try {
    const store = new StateStore(dir);
    await store.save({ readCursor: 3, story: { entries: [] } });
    const back = await store.load();
    assert.equal(back.readCursor, 3);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('电脑聊天记录按 3 天清理，只删过期的那几条', async () => {
  const now = Date.UTC(2026, 11, 19, 12, 0, 0);
  const day = 24 * 60 * 60 * 1000;
  const messages = [
    { id: 'old', role: 'user', text: '旧话', at: new Date(now - 3 * day - 1).toISOString() },
    { id: 'keep', role: 'user', text: '新话', at: new Date(now - 2 * day).toISOString() },
  ];
  assert.deepEqual(pruneMessages(messages, now, 3).map(message => message.id), ['keep']);

  const dir = await tempDir();
  try {
    const chat = new ChatStore(dir, { retentionDays: 3 });
    await chat.add({ id: 'old', role: 'user', text: '旧话', at: messages[0].at }, now);
    await chat.add({ id: 'keep', role: 'companion', text: '新话', at: messages[1].at }, now);
    assert.deepEqual(chat.list(now).map(message => message.id), ['keep']);
    const disk = JSON.parse(await readFile(join(dir, 'chat.json'), 'utf8'));
    assert.deepEqual(disk.messages.map(message => message.id), ['keep']);
    await chat.clear();
    assert.equal(chat.list(now).length, 0);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('电脑窗的接口：发原文、改设置、保存凭据、清空聊天都不回显密钥', async () => {
  const dir = await tempDir();
  try {
    const config = await loadOrCreateConfig(dir);
    config.ui.host = '127.0.0.1';
    config.ui.port = 0;
    const stateStore = new StateStore(dir);
    const chatStore = new ChatStore(dir, { retentionDays: 3 });
    await chatStore.load();
    let engine;
    engine = new CompanionEngine({
      settings: config,
      sendWake: async () => {},
      onReply: async reply => { await chatStore.add({ id: 'x-' + Date.now(), role: 'companion', text: reply.text, at: new Date(reply.at).toISOString() }); },
    });
    const configStore = { save: next => saveConfig(dir, next) };
    const ui = createUiServer({ engine, chatStore, config, stateStore, configStore, publicDir: PUBLIC_DIR });
    const address = await ui.listen();
    const base = `http://127.0.0.1:${address.port}`;
    try {
      const html = await (await fetch(base + '/')).text();
      assert.match(html, /文字游戏陪玩/);
      const state0 = await (await fetch(base + '/api/state')).json();
      assert.equal(state0.connection.configured, false);
      assert.equal(JSON.stringify(state0).includes('aruSenderBundle'), false);

      const send = await fetch(base + '/api/send', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: '你觉得他像凶手吗' }) });
      assert.equal(send.status, 200);
      const afterSend = await (await fetch(base + '/api/state')).json();
      assert.equal(afterSend.messages.at(-1).text, '你觉得他像凶手吗');
      assert.equal(afterSend.status.active.reason, 'chat');
      assert.equal(afterSend.messages.at(-1).role, 'user');

      const savedSettings = await fetch(base + '/api/settings', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ prompts: { auto: '（新剧情来啦）', manual: '（来看看）', chatPrefix: '（电脑窗）：' }, trigger: { lines: 6, characters: 300 }, capture: { windowTitle: '示例游戏' }, chatRetentionDays: 7 }),
      });
      assert.equal(savedSettings.status, 200);
      assert.equal(engine.settings.prompts.auto, '（新剧情来啦）');
      assert.equal(engine.settings.trigger.lines, 6);
      assert.equal(config.capture.windowTitle, '示例游戏');
      assert.equal(chatStore.retentionDays, 7);

      const bundle = {
        schema: 'aru.wake-bridge.sender-bundle.v2',
        triggerId: 'trigger-test',
        submitURL: 'https://example.invalid/submit',
        submitToken: 'not-to-be-echoed',
        encryptionKey: 'A'.repeat(43) + '=',
      };
      const savedBundle = await fetch(base + '/api/connection', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ senderBundle: bundle }),
      });
      const savedText = await savedBundle.text();
      assert.equal(savedBundle.status, 200);
      assert.equal(savedText.includes(bundle.submitToken), false);
      assert.equal(savedText.includes(bundle.encryptionKey), false);
      const state1 = await (await fetch(base + '/api/state')).json();
      assert.equal(state1.connection.configured, true);
      assert.equal(JSON.stringify(state1).includes(bundle.submitToken), false);
      assert.equal(JSON.stringify(state1).includes(bundle.encryptionKey), false);
      assert.equal(config.aruSenderBundle.submitToken, bundle.submitToken);

      const cleared = await fetch(base + '/api/chat/clear', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
      assert.equal(cleared.status, 200);
      const state2 = await (await fetch(base + '/api/state')).json();
      assert.equal(state2.messages.length, 0);
    } finally { await ui.close(); }
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('不是本机 Host 的请求不收，避免随便网页操作电脑窗', async () => {
  const dir = await tempDir();
  try {
    const config = await loadOrCreateConfig(dir);
    config.ui.host = '127.0.0.1';
    config.ui.port = 0;
    const chatStore = new ChatStore(dir);
    const engine = new CompanionEngine({ settings: config, sendWake: async () => {} });
    const ui = createUiServer({ engine, chatStore, config, publicDir: PUBLIC_DIR });
    const address = await ui.listen();
    try {
      const status = await new Promise((resolve, reject) => {
        const req = request({ hostname: '127.0.0.1', port: address.port, path: '/api/state', headers: { host: 'evil.example' } }, res => {
          res.resume();
          resolve(res.statusCode);
        });
        req.on('error', reject);
        req.end();
      });
      assert.equal(status, 403);
    } finally { await ui.close(); }
  } finally { await rm(dir, { recursive: true, force: true }); }
});
