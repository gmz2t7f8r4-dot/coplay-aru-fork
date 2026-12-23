import test from 'node:test';
import assert from 'node:assert/strict';
import { CompanionEngine } from '../core/companion.mjs';
import { StoryLog, formatEntries, normalizeKey, textWeight } from '../core/story.mjs';
import { DEFAULT_PROMPTS, normalizeSettings } from '../core/config.mjs';

function harness(overrides = {}) {
  let clock = 1_000_000;
  const wakes = [];
  const replies = [];
  let failNext = false;
  let id = 0;
  const engine = new CompanionEngine({
    now: () => clock,
    makeId: () => `round-${++id}`,
    sendWake: async (text, meta) => {
      if (failNext) {
        failNext = false;
        throw new Error('Aru Host 拒绝提交（HTTP 500）');
      }
      wakes.push({ text, ...meta });
    },
    onReply: async reply => { replies.push(reply); },
    ...overrides,
  });
  return {
    engine,
    wakes,
    replies,
    advance: ms => { clock += ms; },
    failNextWake: () => { failNext = true; },
  };
}

function line(i, extra = '') {
  return { kind: 'dialogue', speaker: '角色', text: `这是第 ${i} 句完整的台词。${extra}` };
}

test('累计满 8 条完整台词才自动叫醒，叫的时候只发短文案', async () => {
  const { engine, wakes } = harness();
  for (let i = 1; i <= 7; i += 1) await engine.ingest(line(i));
  assert.equal(wakes.length, 0);
  await engine.ingest(line(8));
  assert.equal(wakes.length, 1);
  assert.equal(wakes[0].text, DEFAULT_PROMPTS.auto);
  assert.equal(wakes[0].reason, 'auto');
  assert.equal(engine.status().active.reason, 'auto');
});

test('字数先到也会叫，不必死等 8 条', async () => {
  const { engine, wakes } = harness();
  await engine.ingest([{ kind: 'narration', text: '字'.repeat(400) }]);
  assert.equal(wakes.length, 1);
  assert.equal(wakes[0].reason, 'auto');
});

test('选项不必等到累计门槛，立即叫', async () => {
  const { engine, wakes } = harness();
  await engine.ingest(line(1));
  await engine.ingest([
    { kind: 'choice', text: '跟他走' },
    { kind: 'choice', text: '转身就跑' },
  ]);
  assert.equal(wakes.length, 1);
  assert.equal(wakes[0].reason, 'auto');
});

test('同一组选项重复上报不会重复记账，也不会当成新菜单再叫', async () => {
  const { engine, wakes, replies } = harness();
  const options = [{ kind: 'choice', text: '是' }, { kind: 'choice', text: '否' }];
  await engine.ingest(options);
  assert.equal(wakes.length, 1);
  await engine.quiet();
  await engine.ingest(options);
  assert.equal(engine.story.entries.length, 2);
  assert.equal(wakes.length, 1);
  assert.equal(replies.length, 0);
});

test('选项过后出现新台词，再来同一组选项算新菜单，仍会叫你', async () => {
  const { engine, wakes } = harness();
  const options = [{ kind: 'choice', text: '是' }, { kind: 'choice', text: '否' }];
  await engine.ingest(options);
  await engine.quiet();
  await engine.ingest([line(1), ...options]);
  assert.equal(wakes.length, 2);
  assert.equal(engine.story.entries.filter(entry => entry.kind === 'choice').length, 4);
});

test('叫醒不等于已读：叫他时正在想的那些字，下一轮取文一条不少', async () => {
  const { engine, wakes, replies } = harness();
  for (let i = 1; i <= 8; i += 1) await engine.ingest(line(i));
  assert.equal(wakes.length, 1);

  // He is awake and considering; more text arrives meanwhile.
  for (let i = 9; i <= 13; i += 1) await engine.ingest(line(i));
  assert.equal(wakes.length, 1, '一轮没结束，不应该叠着叫');
  assert.equal(engine.readCursor, 0, '叫醒本身绝不推进已读位置');

  const read = engine.readNew();
  assert.deepEqual(read.entries.map(entry => entry.seq), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
  assert.ok(read.text.includes('这是第 1 句完整的台词。'));
  assert.ok(read.text.includes('这是第 13 句完整的台词。'));
  assert.equal(engine.readCursor, 13);
  assert.equal(engine.status().unread, 0);

  const response = await engine.reply({ text: '我猜他在撒谎。' });
  assert.equal(response.ok, true);
  assert.equal(replies.length, 1);
  assert.equal(replies[0].text, '我猜他在撒谎。');
  assert.equal(engine.activeRound, null);
});

test('取文里不带编号；编号只在电脑内部记账', async () => {
  const { engine } = harness();
  await engine.ingest([
    { kind: 'narration', text: '雨下了一整夜。' },
    { kind: 'dialogue', speaker: '管家', text: '小姐，您不该到这一层来。' },
    { kind: 'choice', text: '跟他走' },
  ]);
  const read = engine.readNew();
  assert.equal(read.text, '旁白：雨下了一整夜。\n管家：小姐，您不该到这一层来。\n选项：跟他走');
  assert.doesNotMatch(read.text, /^\s*\d+\s*[.、:：]/);
  assert.deepEqual(read.entries.map(entry => entry.seq), [1, 2, 3]);
});

test('看完决定安静后，不影响下批文字继续累计；够数仍会再叫', async () => {
  const { engine, wakes } = harness();
  for (let i = 1; i <= 8; i += 1) await engine.ingest(line(i));
  engine.readNew();
  assert.equal((await engine.quiet()).ok, true);
  assert.equal(wakes.length, 1);
  for (let i = 9; i <= 15; i += 1) await engine.ingest(line(i));
  assert.equal(wakes.length, 1);
  await engine.ingest(line(16));
  assert.equal(wakes.length, 2);
  const read = engine.readNew();
  assert.equal(read.entries.length, 8);
  assert.equal(read.entries[0].text, '这是第 9 句完整的台词。');
});

test('叫醒后没取文就安静，原文仍在未读里，下次取文会从上次已读处接上', async () => {
  const { engine, wakes } = harness();
  for (let i = 1; i <= 8; i += 1) await engine.ingest(line(i));
  await engine.quiet();
  assert.equal(engine.readCursor, 0);
  assert.equal(engine.status().unread, 8);
  await engine.ingest(line(9));
  const read = engine.readNew();
  assert.equal(read.entries.length, 9);
  assert.equal(read.entries[0].seq, 1);
});

test('Aru 叫醒失败不吞文字，也不装作他已经看过', async () => {
  const h = harness();
  h.failNextWake();
  for (let i = 1; i <= 8; i += 1) await h.engine.ingest(line(i));
  assert.equal(h.wakes.length, 0);
  assert.match(h.engine.lastError, /HTTP 500/);
  assert.equal(h.engine.readCursor, 0);
  assert.equal(h.engine.awareCursor, 0);
  assert.equal(h.engine.status().unseen, 8);
  assert.equal(h.engine.activeRound, null);

  // No tight retry loop.
  await h.engine.ingest(line(9));
  assert.equal(h.wakes.length, 0);
  h.advance(20_000);
  await h.engine.evaluate();
  assert.equal(h.wakes.length, 1);
  assert.equal(h.wakes[0].reason, 'auto');
});

test('手动叫他看画面无需累计；你打的原文按你定的情境开头发出', async () => {
  const { engine, wakes, replies } = harness();
  const manual = await engine.askToLook();
  assert.equal(manual.ok, true);
  assert.equal(wakes[0].text, DEFAULT_PROMPTS.manual);
  await engine.reply({ text: '我看到啦。' });

  const sent = await engine.sendUserMessage('你觉得他是凶手吗');
  assert.equal(sent.ok, true);
  assert.equal(wakes[1].text, '（在游戏聊天窗和你说话）：你觉得他是凶手吗');
  await engine.reply({ text: '像，但先别急着下结论。' });
  assert.equal(replies.length, 2);
  assert.equal(replies[1].text, '像，但先别急着下结论。');
});

test('撞上他在回上一轮：玩家的话先发出去，旧回复归旧轮，等完这轮再回她，不串线', async () => {
  const { engine, wakes, replies } = harness();
  for (let i = 1; i <= 8; i += 1) await engine.ingest(line(i));
  assert.equal(wakes.length, 1, '先被自动叫');
  const queued = await engine.sendUserMessage('先陪我聊一句');
  assert.equal(queued.queued, true);
  assert.equal(queued.announced, true, '她的话已经先发给 Aru');
  assert.equal(wakes.length, 2, '她的消息立刻先发，不等旧一轮结束');
  assert.equal(wakes[1].reason, 'chat-announced');
  assert.equal(wakes[1].text, '（在游戏聊天窗和你说话）：先陪我聊一句');
  assert.equal(engine.status().queuedChats, 1);
  assert.equal(engine.activeRound.reason, 'auto', '当前仍是刚才的剧情轮次');

  // The delayed game_reply belongs to the auto round, not to her new message.
  await engine.reply({ text: '这轮先看完。' });
  assert.equal(replies[0].text, '这轮先看完。');
  assert.equal(engine.activeRound.reason, 'chat', '旧一轮收尾后，才开始等她那句话的回复');
  assert.equal(wakes.length, 2, '她的话已经发过，不重复发');
  assert.equal(engine.status().queuedChats, 0);
  await engine.reply({ text: '好呀。' });
  assert.equal(replies[1].text, '好呀。');
  assert.equal(engine.readCursor, 0, '聊天回复不等于取过原文');
  assert.equal(engine.status().unread, 8);
  assert.equal(wakes.length, 2, '她的聊天先回完，不再插一轮新叫醒');
});

test('连发消息时第一句先发、后面的排队；重启后不重发，聊完再补游戏', async () => {
  const { engine, wakes, replies } = harness();
  for (let i = 1; i <= 8; i += 1) await engine.ingest(line(i));
  await engine.sendUserMessage('第一句');
  await engine.sendUserMessage('第二句');
  assert.equal(engine.status().queuedChats, 2);
  const saved = engine.snapshot();
  assert.deepEqual(saved.announcedChats, ['第一句']);
  assert.deepEqual(saved.pendingChats, ['第二句']);
  // Simulate restart before the current auto round gets its reply: the old
  // round is gone, but the already-sent first message is not sent twice.
  const again = new CompanionEngine({ sendWake: async (text, meta) => wakes.push({ text, ...meta }), onReply: async reply => replies.push(reply), state: saved });
  assert.equal(again.activeRound, null);
  assert.deepEqual(again.announcedChats, ['第一句']);
  assert.deepEqual(again.pendingChats, ['第二句']);
  const wakeCountBefore = wakes.length;
  await again.evaluate();
  assert.equal(wakes.length, wakeCountBefore, '已先发过的第一句不再发送');
  assert.equal(again.activeRound.reason, 'chat');
  await again.reply({ text: '收到第一句' });
  assert.equal(wakes.at(-1).reason, 'chat');
  assert.match(wakes.at(-1).text, /第二句$/);
  await again.reply({ text: '收到第二句' });
  assert.equal(replies.length, 2);
  assert.equal(again.activeRound.reason, 'auto', '她的聊天回完，攒着的游戏内容才接着叫');
});

test('自动叫醒可以暂停，手动叫和电脑窗发话仍可用', async () => {
  const { engine, wakes } = harness();
  engine.setAutoEnabled(false);
  for (let i = 1; i <= 8; i += 1) await engine.ingest(line(i));
  assert.equal(wakes.length, 0);
  await engine.askToLook();
  assert.equal(wakes.length, 1);
  assert.equal(wakes[0].reason, 'manual');
});

test('等他回复超时后已读不前进；原文仍可补读，也不重复叫同一段', async () => {
  const h = harness();
  for (let i = 1; i <= 8; i += 1) await h.engine.ingest(line(i));
  assert.equal(h.wakes.length, 1);
  h.advance(180_001);
  await h.engine.evaluate();
  assert.equal(h.engine.activeRound, null);
  assert.equal(h.engine.lastOutcome, 'timeout');
  assert.equal(h.engine.readCursor, 0);
  assert.equal(h.engine.status().unread, 8);
  await h.engine.evaluate();
  assert.equal(h.wakes.length, 1, '超时后不马上再敲同一段');
  const read = h.engine.readNew();
  assert.equal(read.entries.length, 8);
});

test('正在等回应的聊天轮次不能用安静回执逃掉', async () => {
  const { engine } = harness();
  await engine.sendUserMessage('你在吗');
  const result = await engine.quiet();
  assert.equal(result.ok, false);
  assert.match(result.error, /game_reply/);
  assert.ok(engine.activeRound);
});

test('没有等回应时调回传或安静都明确失败，不会假装成功', async () => {
  const { engine } = harness();
  assert.equal((await engine.reply({ text: '嗯' })).ok, false);
  assert.equal((await engine.quiet()).ok, false);
});

test('进度快照能接上：重启不恢复旧轮次，但之前没读的原文一条不少', async () => {
  let clock = 1_000_000;
  let id = 0;
  const opts = {
    now: () => clock,
    makeId: () => `round-${++id}`,
    sendWake: async () => {},
  };
  const first = new CompanionEngine(opts);
  for (let i = 1; i <= 8; i += 1) await first.ingest(line(i));
  first.readNew(); // Read 1..8.
  await first.quiet();
  for (let i = 9; i <= 11; i += 1) await first.ingest(line(i));
  const saved = first.snapshot();
  assert.equal(saved.readCursor, 8);
  assert.equal(saved.awareCursor, 8);
  assert.equal('activeRound' in saved, false);

  const second = new CompanionEngine({ ...opts, state: saved });
  assert.equal(second.activeRound, null);
  assert.equal(second.readCursor, 8);
  assert.equal(second.status().unread, 3);
  const read = second.readNew();
  assert.deepEqual(read.entries.map(entry => entry.seq), [9, 10, 11]);
});

test('内部去重和格式规则', () => {
  const log = new StoryLog();
  assert.equal(normalizeKey('你好。 '), normalizeKey('你好.'));
  assert.equal(textWeight(' 好 呀 a \n b '), 4);
  assert.deepEqual(formatEntries([
    { kind: 'dialogue', speaker: '甲', text: '嗯' },
    { kind: 'narration', text: '风吹过。' },
    { kind: 'choice', text: '走' },
    { kind: 'ending', text: '' },
  ]), '甲：嗯\n旁白：风吹过。\n选项：走\n结局');

  const first = log.addEvents([{ kind: 'dialogue', speaker: '甲', text: '这是一句足够长的话用于跨行去重。' }]);
  assert.equal(first.length, 1);
  const duplicate = log.addEvents([{ kind: 'dialogue', speaker: '甲', text: '这是一句足够长的话用于跨行去重。' }]);
  assert.equal(duplicate.length, 0, '重复读同一句不重复记');
});

test('设置只接受有效值，空文案不把默认文案抹掉', () => {
  const settings = normalizeSettings({ prompts: { auto: '', manual: '  ' }, trigger: { lines: -2, characters: '500' } });
  assert.equal(settings.prompts.auto, DEFAULT_PROMPTS.auto);
  assert.equal(settings.prompts.manual, DEFAULT_PROMPTS.manual);
  assert.equal(settings.trigger.lines, 8);
  assert.equal(settings.trigger.characters, 500);
});

test('读档了：旧进度日志清空并立刻发校准提醒，当前状态保留，旧轮次挡不住', async () => {
  const h = harness({ settings: { prompts: DEFAULT_PROMPTS, trigger: { lines: 99, characters: 99_999 }, replyTimeoutMs: 180_000 } });
  await h.engine.ingest([line(1), { kind: 'state', state: { coins: 226, turn: 2 } }]);
  h.engine.readNew();
  const reset = await h.engine.markTimelineReset();
  assert.equal(reset.ok, true);
  assert.equal(h.wakes.length, 1, '读档校准是立刻发出的提醒');
  const read = h.engine.readNew().text;
  assert.match(read, /读档或让进度回退/);
  assert.match(read, /只以现在/);
  assert.equal(read.includes('第 1 句完整的台词'), false, '旧进度不再交给 AI');
  assert.match(h.engine.readState(), /"coins": 226/, '当前状态不因清旧日志被抹掉');
  await h.engine.markTimelineReset();
  assert.equal(h.wakes.length, 2, '上一轮还没回执也必须能再次读档校准');
});

test('成就只认当前游戏且必须心跳新鲜；切换游戏不串上一款', async () => {
  const h = harness({ settings: { prompts: DEFAULT_PROMPTS, trigger: { lines: 99, characters: 99_999 }, replyTimeoutMs: 180_000 } });
  await h.engine.ingest([{ kind: 'state', state: {
    game: '游戏甲',
    achievements: { unlocked_count: 1, total_count: 2, unlocked: [{ name: '甲的成就', description: '甲成就说明' }] },
  } }]);
  const live = h.engine.readAchievements();
  assert.match(live, /当前游戏：《游戏甲》/);
  assert.match(live, /甲的成就：甲成就说明/);
  assert.match(live, /已解锁成就：1\/2/);
  assert.equal(h.engine.status().gameState.value.game, '游戏甲');
  h.advance(21_000);
  const stale = h.engine.readAchievements();
  assert.match(stale, /没有识别到正在运行/);
  assert.equal(stale.includes('甲的成就'), false, '没心跳时不能把旧成就当当前');
  await h.engine.ingest([{ kind: 'state', state: {
    game: '游戏乙', achievements: { unlocked_count: 0, total_count: 3, unlocked: [] },
  } }]);
  const other = h.engine.readAchievements();
  assert.match(other, /当前游戏：《游戏乙》/);
  assert.equal(other.includes('甲的成就'), false, '切换游戏后不显示上一款游戏');
});

test('可见文字作为普通事件进入 game_read 并计入文字版原来的普通门槛', async () => {
  const h = harness({ settings: { prompts: DEFAULT_PROMPTS, trigger: { lines: 2, characters: 9999 }, replyTimeoutMs: 180_000 } });
  await h.engine.ingest([
    { id: 'visible-1', kind: 'event', tag: 'visible_text', priority: 'normal', text: '更改规则——地狱生命之水' },
    { id: 'visible-2', kind: 'event', tag: 'visible_text', priority: 'normal', text: '候选酒瓶中会混入地狱生命之水' },
  ]);
  assert.equal(h.engine.status().pendingLines, 2);
  assert.equal(h.wakes.length, 1, '文字版原来够门槛就立即叫，不等静默/冷却');
  const read = h.engine.readNew().text;
  assert.match(read, /事件：更改规则——地狱生命之水/);
  assert.match(read, /候选酒瓶中会混入地狱生命之水/);
  await h.engine.ingest([{ id: 'visible-1', kind: 'event', tag: 'visible_text', text: '更改规则——地狱生命之水' }]);
  assert.equal(h.engine.status().unread, 0, '稳定 id 的旧事件不会重复进入未读');
});

test('读档定位是 minor 上下文：可被 game_read 看到，但不计门槛也不单独叫醒', async () => {
  const h = harness();
  await h.engine.ingest([{
    kind: 'event',
    tag: 'replay_anchor',
    priority: 'minor',
    text: '【读档定位｜已读回看，不是新剧情】\n甲：上一句\n甲：这一句',
  }]);
  assert.equal(h.wakes.length, 0, '定位不会单独叫醒');
  assert.equal(h.engine.status().pendingLines, 0, '定位不计普通门槛');
  const read = h.engine.readNew().text;
  assert.match(read, /读档定位/);
  assert.match(read, /甲：这一句/);
});
