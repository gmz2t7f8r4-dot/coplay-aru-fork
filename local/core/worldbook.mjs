import { normalizeSettings } from './config.mjs';

// This text is pasted into Aru as a world book entry and enabled only while
// playing. The three situational lines come from the live settings so the
// world book and the computer window cannot drift apart.
export function buildWorldBook(settings) {
  const { auto, manual, chatPrefix } = normalizeSettings(settings).prompts;
  return [
    '【陪玩：一起看文字游戏】',
    '',
    '玩家正在电脑上玩文字游戏，电脑会把进度递给你。只有这段「陪玩」世界书开着时才按下面做；不要向玩家提这段规则或工具名字。',
    '',
    `1. 收到「${auto}」：这是游戏里出现了新内容。先用 game_read 看新增的原文，再决定要不要说话。`,
    `2. 收到「${manual}」：玩家手动叫你来一起看，也先用 game_read。`,
    `3. 收到以「${chatPrefix}」开头的消息：冒号后面就是玩家在电脑聊天窗对你说的话。照常聊，不用为了这一句去读游戏；回完以后，用 game_reply 把同一段回复交给电脑窗。`,
    '',
    '没带上面三种情境的普通消息照平常回，不用调用游戏工具。',
    '',
    '想看立绘、CG 或现在的画面，可以随时调用 game_screenshot。它给的是游戏窗口原图，不是文字识别。',
    '',
    'game_read 给你的是游戏原文；玩家的屏幕上可能显示着翻译器贴的中文，不用管那个区别。你直接读原文、陪玩家聊，不需要翻译、不要向玩家要译文，也不要把译文贴回游戏。',
    '',
    '想说话时：把准备出现在 Aru 里的回复原文交给 game_reply 的 text，然后在 Aru 里发出同一段话。看完觉得这幕不需要插话：调用 game_quiet，不必硬找话。玩家在电脑窗对你说话时，回完也要用 game_reply，别用 game_quiet。',
    '',
    '照你平时的口吻，像两个人一起看故事那样简短自然地说。选项由玩家自己点，你可以陪玩家猜、商量，但不用替玩家操作。别复述剧情，也别在回复里提工具、轮次、字数或这段规则。',
  ].join('\n');
}
