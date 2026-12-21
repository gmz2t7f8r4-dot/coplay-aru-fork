import test from 'node:test';
import assert from 'node:assert/strict';
import { CompanionEngine } from '../core/companion.mjs';
import { createMcpHandler, processMcpPayload } from '../mcp/protocol.mjs';
import { buildInstructions, createToolCaller } from '../mcp/tools.mjs';
import { createCompanionMcpServer } from '../mcp/server.mjs';

function setup({ failCapture = false } = {}) {
  const wakes = [];
  const replies = [];
  const engine = new CompanionEngine({
    sendWake: async (text, meta) => wakes.push({ text, ...meta }),
    onReply: async reply => replies.push(reply),
  });
  const captureScreenshot = async () => {
    if (failCapture) throw new Error('没找到游戏窗口');
    return { data: Buffer.from([1, 2, 3, 4]), mimeType: 'image/png' };
  };
  const callTool = createToolCaller({ engine, captureScreenshot });
  const handleOne = createMcpHandler({ engine, callTool, instructions: buildInstructions(engine.settings.prompts) });
  const call = async (name, args = {}) => handleOne({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });
  return { engine, wakes, replies, handleOne, call, callTool };
}

function line(i) {
  return { kind: 'dialogue', speaker: '角色', text: `这是用于测试的新原文第${i}句。` };
}

test('initialize 会告诉搭档三种情境怎么写，工具齐全', async () => {
  const { handleOne, engine } = setup();
  const init = await handleOne({
    jsonrpc: '2.0', id: 1, method: 'initialize',
    params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'test', version: '1' } },
  });
  assert.equal(init.result.protocolVersion, '2025-11-25');
  assert.match(init.result.instructions, /游戏内容更新啦/);
  assert.match(init.result.instructions, /游戏中叫你/);
  assert.match(init.result.instructions, /游戏聊天窗和你说话/);
  assert.match(init.result.instructions, /game_reply/);

  const listed = await handleOne({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  assert.deepEqual(listed.result.tools.map(tool => tool.name), [
    'game_read', 'game_screenshot', 'game_achievements', 'game_reply', 'game_quiet',
  ]);
  assert.equal(engine.autoEnabled, true);
});

test('搭档被叫醒后先读原文，想说话就回传，电脑收到同一段', async () => {
  const { engine, wakes, replies, call } = setup();
  for (let i = 1; i <= 8; i += 1) await engine.ingest(line(i));
  assert.equal(wakes.length, 1);
  assert.equal(wakes[0].text, '（游戏内容更新啦）');

  const read = await call('game_read');
  assert.equal(read.result.isError, false);
  assert.match(read.result.content[0].text, /这是用于测试的新原文第1句/);
  assert.match(read.result.content[0].text, /这是用于测试的新原文第8句/);
  assert.doesNotMatch(read.result.content[0].text, /序号|#\d/);
  assert.equal(engine.readCursor, 8);

  const replied = await call('game_reply', { text: '我猜这个角色有问题。' });
  assert.equal(replied.result.isError, false);
  assert.equal(replies.length, 1);
  assert.equal(replies[0].text, '我猜这个角色有问题。');
  assert.equal(engine.activeRound, null);
});

test('看过不想插话就走安静的出口，之后有新一批仍会再叫', async () => {
  const { engine, wakes, call } = setup();
  for (let i = 1; i <= 8; i += 1) await engine.ingest(line(i));
  await call('game_read');
  const quiet = await call('game_quiet');
  assert.equal(quiet.result.isError, false);
  assert.equal(engine.activeRound, null);
  for (let i = 9; i <= 16; i += 1) await engine.ingest(line(i));
  assert.equal(wakes.length, 2);
});

test('没有轮次时回传安静会明确报错，不装作成功', async () => {
  const { call } = setup();
  assert.equal((await call('game_reply', { text: '嗯' })).result.isError, true);
  assert.equal((await call('game_quiet')).result.isError, true);
  assert.equal((await call('game_nope')).result.isError, true);
});

test('截图工具把原图作为 MCP image 附件交回去，不走 OCR', async () => {
  const { call } = setup();
  const shot = await call('game_screenshot');
  assert.equal(shot.result.isError, false);
  assert.equal(shot.result.content.length, 1);
  assert.equal(shot.result.content[0].type, 'image');
  assert.equal(shot.result.content[0].mimeType, 'image/png');
  assert.equal(Buffer.from(shot.result.content[0].data, 'base64').toString('hex'), '01020304');
});

test('截图失败会如实说抓不到，不会误调用另一款模型', async () => {
  const { call } = setup({ failCapture: true });
  const shot = await call('game_screenshot');
  assert.equal(shot.result.isError, true);
  assert.match(shot.result.content[0].text, /没找到游戏窗口/);
});

test('同一连接可换一个真正接 CompanionEngine 的工具执行器', async () => {
  const { engine, callTool } = setup();
  for (let i = 1; i <= 8; i += 1) await engine.ingest(line(i));
  const read = await callTool('game_read');
  assert.equal(read.isError, false);
  assert.match(read.content[0].text, /第8句/);
});

test('Streamable HTTP：健康检查不要钥匙，MCP 要 Bearer；支持批量请求', async () => {
  const { engine, callTool } = setup();
  const token = 'test-mcp-token';
  const mcp = createCompanionMcpServer({ engine, callTool, token, host: '127.0.0.1', port: 0 });
  const address = await mcp.listen();
  const base = `http://127.0.0.1:${address.port}`;
  try {
    assert.equal((await fetch(base + '/health')).status, 200);
    assert.equal((await fetch(base + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status, 401);

    const response = await fetch(base + '/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
      body: JSON.stringify([
        { jsonrpc: '2.0', id: 'init', method: 'initialize', params: { protocolVersion: '2025-11-25' } },
        { jsonrpc: '2.0', id: 'list', method: 'tools/list' },
      ]),
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('mcp-protocol-version'), '2025-11-25');
    const body = await response.json();
    assert.equal(body.length, 2);
    assert.equal(body[0].id, 'init');
  assert.equal(body[1].result.tools.length, 5);

    const sse = await fetch(base + '/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'text/event-stream', authorization: 'Bearer ' + token },
      body: JSON.stringify({ jsonrpc: '2.0', id: 'list', method: 'tools/list' }),
    });
    assert.match(sse.headers.get('content-type'), /text\/event-stream/);
    assert.match(await sse.text(), /event: message/);
  } finally {
    await mcp.close();
  }
});

test('processMcpPayload 对通知不回包', async () => {
  const { handleOne } = setup();
  const out = await processMcpPayload(
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    { handleOne },
  );
  assert.equal(out.responses, null);
});
