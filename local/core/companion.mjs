import { randomUUID } from 'node:crypto';
import { DEFAULT_SETTINGS, normalizeSettings } from './config.mjs';
import { cleanText, formatEntries, normalizeKey, StoryLog, textWeight } from './story.mjs';

function lastSeq(entries) {
  return entries.length ? entries[entries.length - 1].seq : 0;
}

function isUrgent(entries) {
  return entries.some(entry => entry.kind === 'choice' || entry.kind === 'ending');
}

// The engine owns three separate ideas that must not be conflated:
//   * readCursor   — text actually handed to the AI by game_read();
//   * awareCursor  — text the AI was woken about or explicitly chose to skip;
//   * notifiedCursor — the newest text included in a wake notice.
// Only readCursor moves when the AI actually reads. Waking never consumes text.
export class CompanionEngine {
  constructor({
    sendWake,
    settings = DEFAULT_SETTINGS,
    state = null,
    now = () => Date.now(),
    makeId = () => randomUUID(),
    log = () => {},
    onReply = () => {},
  } = {}) {
    if (typeof sendWake !== 'function') throw new Error('sendWake is required');
    this.sendWake = sendWake;
    this.settings = normalizeSettings(settings);
    this.now = now;
    this.makeId = makeId;
    this.log = log;
    this.onReply = onReply;

    this.story = new StoryLog(state?.story ?? {});
    const max = this.story.lastSeq;
    this.readCursor = Math.min(Math.max(0, Number(state?.readCursor) || 0), max);
    this.awareCursor = Math.min(Math.max(this.readCursor, Number(state?.awareCursor) || 0), max);
    this.notifiedCursor = Math.min(Math.max(0, Number(state?.notifiedCursor) || 0), max);
    this.autoEnabled = state?.autoEnabled !== false;
    this.activeRound = null; // deliberately not restored after a restart
    // Her typed messages wait for the current round to finish. They are kept
    // in the saved state so a restart does not silently lose them.
    this.pendingChats = Array.isArray(state?.pendingChats)
      ? state.pendingChats.filter(text => typeof text === 'string' && text.trim()).slice(0, 20)
      : [];
    // Messages in this queue were already delivered to Aru while a previous
    // round was finishing. After that old round settles, the first one becomes
    // the active chat round without being sent a second time.
    this.announcedChats = Array.isArray(state?.announcedChats)
      ? state.announcedChats.filter(text => typeof text === 'string' && text.trim()).slice(0, 20)
      : [];
    this.retryAfter = 0;
    this.lastError = '';
    this.lastOutcome = '';
    this.lastOutcomeAt = 0;
  }

  snapshot() {
    return {
      story: this.story.snapshot(),
      readCursor: this.readCursor,
      awareCursor: this.awareCursor,
      notifiedCursor: this.notifiedCursor,
      autoEnabled: this.autoEnabled,
      pendingChats: this.pendingChats.slice(),
      announcedChats: this.announcedChats.slice(),
    };
  }

  readNew() {
    const entries = this.story.since(this.readCursor);
    if (entries.length) {
      this.readCursor = lastSeq(entries);
      this.awareCursor = Math.max(this.awareCursor, this.readCursor);
      this.log(`搭档取走 ${entries.length} 条原文，读到进度 ${this.readCursor}`);
    }
    return {
      entries: entries.map(entry => ({ ...entry })),
      text: entries.length ? formatEntries(entries) : '现在没有新的游戏原文。',
    };
  }

  unseen() {
    return this.story.since(this.awareCursor);
  }

  normalPending(entries = this.unseen()) {
    const normal = entries.filter(entry => entry.kind === 'dialogue' || entry.kind === 'narration' || entry.kind === 'system');
    return {
      lines: normal.length,
      characters: normal.reduce((sum, entry) => sum + textWeight(entry.text), 0),
    };
  }

  shouldAutoWake() {
    if (!this.autoEnabled) return false;
    const pending = this.unseen();
    if (!pending.length) return false;
    if (isUrgent(pending)) return true;
    const { lines, characters } = this.normalPending(pending);
    return lines >= this.settings.trigger.lines || characters >= this.settings.trigger.characters;
  }

  _newRound(reason, prompt) {
    return {
      id: this.makeId(),
      reason,
      prompt,
      createdAt: this.now(),
      expiresAt: this.now() + this.settings.replyTimeoutMs,
      notifiedCursor: this.story.lastSeq,
    };
  }

  async _deliver(round) {
    this.activeRound = round;
    try {
      await this.sendWake(round.prompt, {
        roundId: round.id,
        reason: round.reason,
        notifiedCursor: round.notifiedCursor,
      });
      this.notifiedCursor = Math.max(this.notifiedCursor, round.notifiedCursor);
      this.retryAfter = 0;
      this.lastError = '';
      this.log(`已叫搭档：${round.reason}（${round.prompt}）`);
      return { ok: true, roundId: round.id };
    } catch (error) {
      if (this.activeRound?.id === round.id) this.activeRound = null;
      this.retryAfter = this.now() + Math.min(15_000, Math.max(2_000, this.settings.replyTimeoutMs / 30));
      this.lastError = String(error?.message || error || '叫醒失败').slice(0, 300);
      this.log('叫醒失败：' + this.lastError);
      return { ok: false, error: this.lastError };
    }
  }

  async ingest(events) {
    const added = this.story.addEvents(events, this.now);
    if (added.length) this.log(`记下 ${added.length} 条新原文`);
    await this.evaluate();
    return added;
  }

  async evaluate() {
    if (this.activeRound) {
      await this.expireIfNeeded();
      return;
    }
    if (this.announcedChats.length) {
      // The Host message was already delivered during the previous round.
      // Now wait for the delayed reply to it; do not send it again.
      const said = this.announcedChats.shift();
      this.activeRound = this._newRound('chat', this.settings.prompts.chatPrefix + said);
      this.log('上一轮收尾了，开始等那条电脑窗消息的回复');
      return;
    }
    if (this.now() < this.retryAfter) return;
    if (this.pendingChats.length) {
      const said = this.pendingChats.shift();
      const result = await this._deliver(this._newRound('chat', this.settings.prompts.chatPrefix + said));
      if (!result.ok) this.pendingChats.unshift(said);
      return;
    }
    if (!this.shouldAutoWake()) return;
    await this._deliver(this._newRound('auto', this.settings.prompts.auto));
  }

  async askToLook() {
    if (this.activeRound) return { ok: false, error: '搭档还在回应上一轮。' };
    if (this.now() < this.retryAfter) return { ok: false, error: '刚才没叫醒，稍微等一下再试。' };
    return this._deliver(this._newRound('manual', this.settings.prompts.manual));
  }

  async sendUserMessage(text) {
    const said = cleanText(text);
    if (!said) throw new Error('不能发送空消息。');
    if (said.length > 4000) throw new Error('这条消息太长了，分几次发吧。');
    // A collision must not misattribute the old round's delayed game_reply to
    // her new message. Send her message immediately for priority, but keep the
    // old round active; after it settles, announcedChats becomes the chat round
    // without sending the message twice. Only further messages wait in line.
    if (this.activeRound) {
      if (this.activeRound.reason !== 'chat' && this.announcedChats.length === 0 && this.pendingChats.length === 0) {
        try {
          await this.sendWake(this.settings.prompts.chatPrefix + said, {
            roundId: this.makeId(),
            reason: 'chat-announced',
            notifiedCursor: this.story.lastSeq,
          });
        } catch (error) {
          this.lastError = String(error?.message || error || '消息先发失败').slice(0, 300);
          this.log('电脑窗消息先发失败：' + this.lastError);
          return { ok: false, error: this.lastError };
        }
        this.announcedChats.push(said);
        this.log('电脑窗消息已经先发出去了，等上一轮收尾后回它');
        return { ok: true, queued: true, announced: true, text: said };
      }
      this.pendingChats.push(said);
      this.log(`电脑窗的新消息先排队（${this.pendingChats.length} 条），等前面回复完再送`);
      return { ok: true, queued: true, announced: false, text: said };
    }
    if (this.now() < this.retryAfter) throw new Error('刚才没叫醒，稍微等一下再试。');
    const sent = await this._deliver(this._newRound('chat', this.settings.prompts.chatPrefix + said));
    return { ...sent, queued: false, text: said };
  }

  _finishLookRound() {
    const round = this.activeRound;
    if (round && (round.reason === 'auto' || round.reason === 'manual')) {
      this.awareCursor = Math.max(this.awareCursor, round.notifiedCursor);
    }
    this.activeRound = null;
  }

  async reply({ text } = {}) {
    const said = cleanText(text);
    if (!this.activeRound) return { ok: false, error: '现在没有等待回传的陪玩轮次。' };
    if (!said) return { ok: false, error: '回复正文不能为空。' };
    if (said.length > 6000) return { ok: false, error: '回复文字太长，回传工具装不下。' };
    const round = this.activeRound;
    this._finishLookRound();
    this.lastOutcome = 'spoke';
    this.lastOutcomeAt = this.now();
    await this.onReply({ text: said, reason: round.reason, roundId: round.id, at: this.now() });
    this.log(`搭档回复了（${round.reason}，${said.length} 字）`);
    await this.evaluate();
    return { ok: true };
  }

  async quiet() {
    if (!this.activeRound) return { ok: false, error: '现在没有等待回应的陪玩轮次。' };
    if (this.activeRound.reason === 'chat') {
      return { ok: false, error: '这是玩家在电脑聊天窗和你说话，请用 game_reply 回传回复。' };
    }
    const round = this.activeRound;
    this._finishLookRound();
    this.lastOutcome = 'quiet';
    this.lastOutcomeAt = this.now();
    this.log(`搭档看了，但决定不说话（${round.reason}）`);
    await this.evaluate();
    return { ok: true };
  }

  async expireIfNeeded() {
    if (!this.activeRound) return false;
    if (this.now() < this.activeRound.expiresAt) return false;
    const round = this.activeRound;
    this._finishLookRound();
    this.lastOutcome = 'timeout';
    this.lastOutcomeAt = this.now();
    this.log(`这一轮等回应超时了（${round.reason}）；原文还在，没丢`);
    await this.evaluate();
    return true;
  }

  setAutoEnabled(enabled) {
    this.autoEnabled = Boolean(enabled);
    this.log(this.autoEnabled ? '自动叫你：开' : '自动叫你：关');
  }

  updateSettings(patch) {
    this.settings = normalizeSettings(patch);
  }

  status() {
    const pending = this.unseen();
    const weights = this.normalPending(pending);
    return {
      autoEnabled: this.autoEnabled,
      active: this.activeRound ? {
        reason: this.activeRound.reason,
        createdAt: new Date(this.activeRound.createdAt).toISOString(),
        expiresAt: new Date(this.activeRound.expiresAt).toISOString(),
      } : null,
      unread: this.story.since(this.readCursor).length,
      unseen: pending.length,
      pendingLines: weights.lines,
      pendingCharacters: weights.characters,
      readCursor: this.readCursor,
      awareCursor: this.awareCursor,
      notifiedCursor: this.notifiedCursor,
      lastError: this.lastError,
      lastOutcome: this.lastOutcome || null,
      queuedChats: this.pendingChats.length + this.announcedChats.length,
    };
  }
}
