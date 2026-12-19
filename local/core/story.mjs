// The story's raw text is kept as structured events. Numbers in this file are
// only internal bookkeeping; formatEntries() never puts them in front of the AI.

const PAIRS = {
  '？': '?', '！': '!', '，': ',', '：': ':', '；': ';',
  '（': '(', '）': ')', '“': '"', '”': '"', '‘': "'", '’': "'",
  '…': '.', '。': '.',
};

export const STORY_KINDS = new Set(['dialogue', 'narration', 'choice', 'selected', 'ending', 'system']);

export function cleanText(value) {
  return String(value ?? '').replace(/\r\n?/g, '\n').trim();
}

export function normalizeKey(value) {
  return cleanText(value)
    .replace(/\s+/g, '')
    .replace(/[？！，：；（）“”‘’…。]/g, ch => PAIRS[ch])
    .replace(/\.+/g, '.');
}

// A simple bilingual weight. It is intentionally not a word counter: one
// Chinese character and one English character both count as one unit, which
// keeps the setting easy to explain.
export function textWeight(value) {
  return [...cleanText(value).replace(/\s+/g, '')].length;
}

function cleanKind(value, speaker) {
  if (STORY_KINDS.has(value)) return value;
  return speaker ? 'dialogue' : 'narration';
}

function cleanSpeaker(value) {
  const speaker = String(value ?? '').replace(/[\r\n\t]+/g, ' ').trim();
  return speaker ? speaker.slice(0, 80) : null;
}

export function formatEntries(entries = []) {
  return entries.map(entry => {
    const text = cleanText(entry.text);
    switch (entry.kind) {
      case 'choice': return `选项：${text}`;
      case 'selected': return `她选了：${text}`;
      case 'ending': return text ? `结局：${text}` : '结局';
      case 'system': return text ? `提示：${text}` : '';
      case 'narration': return `旁白：${text}`;
      case 'dialogue':
      default: return entry.speaker ? `${entry.speaker}：${text}` : `旁白：${text}`;
    }
  }).filter(Boolean).join('\n');
}

function tailChoiceKeys(entries) {
  const out = [];
  for (let i = entries.length - 1; i >= 0 && entries[i].kind === 'choice'; i -= 1) {
    out.unshift(normalizeKey(entries[i].text));
  }
  return out;
}

function sameList(a, b) {
  return a.length === b.length && a.every((value, i) => value === b[i]);
}

export class StoryLog {
  constructor(snapshot = {}) {
    this.entries = Array.isArray(snapshot.entries) ? snapshot.entries.map(entry => ({ ...entry })) : [];
    let last = 0;
    for (const entry of this.entries) {
      if (Number.isSafeInteger(entry.seq) && entry.seq > last) last = entry.seq;
    }
    this.lastSeq = Number.isSafeInteger(snapshot.lastSeq) ? Math.max(snapshot.lastSeq, last) : last;
  }

  snapshot() {
    return { entries: this.entries.map(entry => ({ ...entry })), lastSeq: this.lastSeq };
  }

  since(cursor) {
    return this.entries.filter(entry => entry.seq > cursor);
  }

  addEvents(rawEvents, now = () => Date.now()) {
    const incoming = Array.isArray(rawEvents) ? rawEvents : [rawEvents];
    const fresh = [];
    let i = 0;
    while (i < incoming.length) {
      const raw = incoming[i];
      const speaker = cleanSpeaker(raw?.speaker);
      const kind = cleanKind(raw?.kind, speaker);
      const text = cleanText(raw?.text);
      i += 1;
      if (!text) continue;

      if (kind === 'choice') {
        // A whole set of options is one screen. If the exact same set is sent
        // again while still at the tail, it is a repeated read, not a new menu.
        const group = [{ text, key: normalizeKey(text) }];
        while (i < incoming.length) {
          const next = incoming[i];
          const nextSpeaker = cleanSpeaker(next?.speaker);
          const nextKind = cleanKind(next?.kind, nextSpeaker);
          const nextText = cleanText(next?.text);
          if (nextKind !== 'choice' || !nextText) break;
          group.push({ text: nextText, key: normalizeKey(nextText) });
          i += 1;
        }
        const keys = group.map(item => item.key);
        if (sameList(keys, tailChoiceKeys(this.entries))) continue;
        for (let j = 0; j < group.length; j += 1) {
          const entry = {
            seq: ++this.lastSeq,
            at: new Date(now()).toISOString(),
            kind: 'choice',
            speaker: null,
            text: group[j].text,
          };
          this.entries.push(entry);
          fresh.push(entry);
        }
        continue;
      }

      const key = normalizeKey(text);
      const recentPool = kind === 'selected'
        ? this.entries.filter(entry => entry.kind === 'selected').slice(-12)
        : this.entries.slice(-12);
      const recent = recentPool.map(entry => normalizeKey(entry.text));
      if (recent.includes(key)) continue;
      // Long lines repeated after loading a save or skipping back are the same
      // story line. Short lines such as “……” occur naturally many times.
      if (key.length >= 12 && this.entries.slice(-600).some(entry => normalizeKey(entry.text) === key)) continue;

      const entry = {
        seq: ++this.lastSeq,
        at: new Date(now()).toISOString(),
        kind,
        speaker: kind === 'dialogue' ? speaker : null,
        text,
      };
      this.entries.push(entry);
      fresh.push(entry);
    }
    return fresh;
  }
}
