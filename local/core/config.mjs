// Local companion defaults. Everything in this file is safe to publish:
// no secrets, machine paths or account identifiers.

export const DEFAULT_PROMPTS = Object.freeze({
  auto: '（游戏内容更新啦）',
  manual: '（游戏中叫你）',
  chatPrefix: '（在游戏聊天窗和你说话）：',
});

export const DEFAULT_TRIGGER = Object.freeze({
  lines: 8,
  characters: 400,
});

export const DEFAULT_SETTINGS = Object.freeze({
  prompts: DEFAULT_PROMPTS,
  trigger: DEFAULT_TRIGGER,
  replyTimeoutMs: 180_000,
});

function object(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function positiveInt(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

// Merge only the known settings, so an old config file can never smuggle
// unexpected fields into the runtime state.
export function normalizeSettings(input = {}) {
  const source = object(input);
  const prompts = object(source.prompts);
  const trigger = object(source.trigger);
  return {
    prompts: {
      auto: typeof prompts.auto === 'string' && prompts.auto.trim() ? prompts.auto : DEFAULT_PROMPTS.auto,
      manual: typeof prompts.manual === 'string' && prompts.manual.trim() ? prompts.manual : DEFAULT_PROMPTS.manual,
      chatPrefix: typeof prompts.chatPrefix === 'string' && prompts.chatPrefix.trim()
        ? prompts.chatPrefix
        : DEFAULT_PROMPTS.chatPrefix,
    },
    trigger: {
      lines: positiveInt(trigger.lines, DEFAULT_TRIGGER.lines),
      characters: positiveInt(trigger.characters, DEFAULT_TRIGGER.characters),
    },
    replyTimeoutMs: positiveInt(source.replyTimeoutMs, DEFAULT_SETTINGS.replyTimeoutMs),
  };
}

export function publicSettings(settings) {
  return normalizeSettings(settings);
}
