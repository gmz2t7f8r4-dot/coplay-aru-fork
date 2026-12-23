import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { buildRpgMakerBridge } from '../adapters/rpg-maker-mv.mjs';

test('RPG Maker 屏幕文字只取当前可见窗口，清屏换页，并避开对话窗重复', async () => {
  const writes = [];
  const timers = [];
  const sandbox = {
    console,
    require: () => ({ appendFileSync: (_file, line) => writes.push(JSON.parse(line)) }),
    setInterval: fn => { timers.push(fn); return timers.length; },
    Graphics: { width: 816, height: 624 },
    SceneManager: { _scene: { _windowLayer: { children: [] } } },
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);

  function Bitmap(width, height) {
    this.width = width;
    this.height = height;
  }
  Bitmap.prototype.clearRect = function () {};
  Bitmap.prototype.clear = function () { this.clearRect(0, 0, this.width, this.height); };
  Bitmap.prototype.drawText = function () {};
  Bitmap.prototype.measureTextWidth = text => String(text).length * 10;

  function Window_Base() {
    this._isWindow = true;
    this.contents = new Bitmap(300, 100);
    this.visible = true;
    this.alpha = 1;
    this.width = 300;
    this.height = 100;
    this.x = 10;
    this.y = 10;
    this.openness = 255;
    this.opacity = 255;
    this.contentsOpacity = 255;
  }
  Window_Base.prototype.drawText = function (text, x, y) {
    this.contents.drawText(text, x, y, 200, 36);
  };
  Window_Base.prototype.drawTextEx = function (text, x, y) {
    for (let i = 0; i < text.length; i++) this.contents.drawText(text[i], x + i * 10, y, 20, 36);
  };
  Window_Base.prototype.convertEscapeCharacters = function (text) { return String(text); };

  function Window_Message() { Window_Base.call(this); }
  Window_Message.prototype = Object.create(Window_Base.prototype);
  Window_Message.prototype.constructor = Window_Message;
  Window_Message.prototype.startMessage = function () {};
  function Window_ChoiceList() {}
  Window_ChoiceList.prototype.start = function () {};
  function Game_Message() {}
  Game_Message.prototype.onChoice = function () {};

  Object.assign(sandbox, { Bitmap, Window_Base, Window_Message, Window_ChoiceList, Game_Message });
  const source = await buildRpgMakerBridge('C:/fake-events.jsonl');
  vm.runInContext(source, sandbox, { filename: 'rpg-maker-bridge.js' });

  const scene = sandbox.SceneManager._scene;
  const tick = () => { for (const fn of timers) fn(); };
  const visibleEvents = () => writes.flatMap(record => record.events)
    .filter(event => event.kind === 'event' && event.tag === 'visible_text');

  const book = new Window_Base();
  scene._windowLayer.children.push(book);
  book.drawTextEx('书页第一段', 0, 0);
  tick();
  assert.deepEqual(visibleEvents().map(event => event.text), ['书页第一段']);

  tick();
  assert.equal(visibleEvents().length, 1, '同一屏没有变化不重复发');

  book.contents.clear();
  book.drawTextEx('翻到下一页', 0, 0);
  tick();
  assert.deepEqual(visibleEvents().map(event => event.text), ['书页第一段', '翻到下一页']);
  assert.equal(visibleEvents().some(event => event.text.includes('书页第一段') && event !== visibleEvents()[0]), false, '清屏后的旧页不重发');

  book.visible = false;
  const hidden = new Window_Base();
  hidden.visible = false;
  hidden.contents.clear();
  hidden.drawTextEx('未展开的隐藏说明', 0, 0);
  scene._windowLayer.children.push(hidden);
  tick();
  assert.equal(visibleEvents().some(event => event.text.includes('未展开的隐藏说明')), false);

  book.visible = true;
  tick();
  assert.equal(visibleEvents().length, 2, '同一段重新可见不重复发');

  book.contents.clear();
  book.contents.drawText('直接画在内容上的提示', 0, 0);
  tick();
  assert.equal(visibleEvents().some(event => event.text === '直接画在内容上的提示'), true);

  const message = new Window_Message();
  message.contents.clear();
  message.drawTextEx('这句已经由对话桥发出', 0, 0);
  scene._windowLayer.children.push(message);
  tick();
  assert.equal(visibleEvents().some(event => event.text === '这句已经由对话桥发出'), false, '对话窗不重复当可见文字发');

  // VN_MessageUI only reports isSkipForcing() for already-read text while
  // skipping; unread text stops skip before it is reported.
  const skipState = { read: true };
  sandbox.VN_MessageUI = { isSkipForcing: () => skipState.read };
  sandbox.$gameMessage = {
    text: '',
    _ssSpeakerRaw: '甲',
    ssSourceText() { return this.text; },
  };
  const allEvents = () => writes.flatMap(record => record.events);
  const baseCount = allEvents().length;

  sandbox.$gameMessage.text = '旧的已读第一句';
  message.startMessage();
  sandbox.$gameMessage.text = '旧的已读第二句';
  message.startMessage();
  assert.equal(allEvents().length, baseCount, '已读跳过中的文字不发任何事件');

  skipState.read = false;
  sandbox.$gameMessage.text = '真正的新支线台词';
  message.startMessage();
  let added = allEvents().slice(baseCount);
  assert.equal(added[0].kind, 'event');
  assert.equal(added[0].tag, 'replay_anchor');
  assert.equal(added[0].priority, 'minor');
  assert.match(added[0].text, /读档定位/);
  assert.match(added[0].text, /旧的已读第一句/);
  assert.match(added[0].text, /旧的已读第二句/);
  assert.equal(added[1].kind, 'dialogue');
  assert.equal(added[1].text, '真正的新支线台词');

  const choiceBase = allEvents().length;
  skipState.read = true;
  sandbox.$gameMessage.text = '跳过后停在选项前的一句已读';
  message.startMessage();
  skipState.read = false;
  sandbox.$gameMessage._ssChoicesRaw = ['继续看', '换个选择'];
  new Window_ChoiceList().start();
  added = allEvents().slice(choiceBase);
  assert.equal(added[0].tag, 'replay_anchor', '定位先于选项');
  assert.deepEqual(added.slice(1).map(event => [event.kind, event.text]), [
    ['choice', '继续看'],
    ['choice', '换个选择'],
  ]);
});
