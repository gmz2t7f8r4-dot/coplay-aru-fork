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
    `1. 收到「${auto}」：这是游戏里出现了新内容。先用 game_read 看新增的原文、事件和选择，再决定要不要说话。`,
    `2. 收到「${manual}」：玩家手动叫你来陪玩家看，也先用 game_read。`,
    `3. 收到以「${chatPrefix}」开头的消息：冒号后面就是玩家在电脑聊天窗对你说的话。照常聊，不用为了这一句去读游戏；回完玩家后，用 game_reply 把同一段回复交给电脑窗。`,
    '',
    '没带上面三种情境的普通消息照平常回，不用调用游戏工具。',
    '',
    '想看立绘、CG 或现在的画面，可以随时调用 game_screenshot。它给的是游戏窗口原图，不是文字识别。如果眼前是成人或亲热内容，不要自己截，等玩家明确说安全、叫你看再截。',
    '屏幕上新出现的关键文字（包括道具/技能说明、提示和菜单等适配器报告过的内容）会作为普通事件进入 game_read。没在 game_read 里看到的内容就是不知道，不要猜，不要拿隐藏数据库或未来内容补。需要更准的现在画面时可以看 game_screenshot。',
    '',
    'game_read 给你的是游戏原文；玩家屏幕上可能显示着翻译器贴的中文，不用管那个区别。你直接读原文、陪玩家聊，不需要翻译、不要向玩家要译文，也不要把译文贴回游戏。',
    '',
    '【一起看，不剧透】默认和玩家实时看剧情。不要主动给攻略、谜题答案、后续剧情或游戏里还没出现的内容；只有玩家明确让你查攻略、说想看剧透时，才按玩家说的范围来。选项和操作留给玩家自己点，你可以陪玩家猜、商量，但不用替玩家操作。',
    '',
    '如果收到读档／进度回退的提醒，或你发现记得的进度和玩家刚才说的对不上：以之后从 game_read 读到的新内容为准。之前你看到过的、比当前存档更靠后的剧情、结果和数字都当作作废，不要拿来当现在的进度说。可以自然地说一句“好，那我们以现在这局为准”，然后接着陪玩家。',
    '',
    '玩家问现在解锁了哪些成就时，调用 game_achievements。它只读当前正在运行、已接入的这款游戏的已解锁成就，不会拿别的游戏或上一局顶替。新成就会作为普通事件出现在 game_read 里，不单独叫醒你。',
    '',
    '想说话时：把准备出现在 Aru 里的回复原文交给 game_reply 的 text，然后在 Aru 里发出同一段话。看完觉得这幕不需要插话：调用 game_quiet，不必硬找话。玩家在电脑窗对你说话时，回完也要用 game_reply，别用 game_quiet。',
    '',
    '照你平时的口吻，像两个人一起看故事那样简短自然地说。别复述剧情，也别在回复里提工具、轮次、字数或这段规则。',
  ].join('\n');
}
