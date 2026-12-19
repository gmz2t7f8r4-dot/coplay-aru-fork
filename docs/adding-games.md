# 给新游戏加兼容：维护者的判断顺序

这套工具把“读游戏原文”和“陪玩逻辑”分开。新游戏只需要补一个薄薄的**读取适配器**；去重、累计、叫醒、已读进度、MCP 和截图都走同一套核心，不要为每款游戏复制一遍。

## 先记住三条

1. **读原文，不读截图。** 剧情来自游戏自己的文本对象或对话回调；截图只作为 `game_screenshot` 原图交给 AI 客户端看，不做 OCR，不把截图交给另一个模型转写。
2. **一个适配器只负责把游戏信号换成统一事件。** 不要让它直接决定什么时候叫 AI、说什么话。
3. **能借官方回调就不注入；必须注入就做成独立、可撤销的桥。** 不改游戏剧本、存档，不把翻译工具当依赖。

## 统一事件长这样

```json
{ "kind": "dialogue", "speaker": "角色名", "text": "完整台词" }
{ "kind": "narration", "text": "旁白" }
{ "kind": "choice", "text": "某个选项" }
{ "kind": "selected", "text": "玩家选择的选项" }
{ "kind": "ending", "text": "" }
```

- `dialogue` / `narration` 用来累计“攒够多少句或多少字”。
- 连续几条 `choice` 是一组选项，会立刻叫醒，不必等累计门槛。
- 每个事件是**完整的一句/一段**，不要按逐字动画的每一次刷新发事件。适配器应先等文字稳定。
- 编号只留在电脑内部；不要写进游戏、提示词或给 AI 的正文。

## 事件文件路径怎么定

桥要写的 JSONL 文件不是游戏存档，而是给陪玩服务读的本地事件。**路径由安装时决定，不要把作者机器上的绝对路径写进公共源码、README 或例子。**

- 默认的共享事件文件是 `<项目根目录>/local/state/game-events.jsonl`。Ren'Py 和 RPG Maker 的安装命令会把用户本机的这个绝对路径写进新生成的桥文件；用户移动项目或游戏目录后，要重跑安装命令更新路径。
- 有些沙箱只允许桥写入游戏自己的目录，例如 REFramework 的 Lua `io` 只能写 `reframework/data`。这时让桥写游戏目录里的相对文件名，再由安装器把该文件的**绝对路径**放进 `<项目根目录>/local/state/extra-event-files.json` 的 JSON 数组；陪玩服务启动时会同时监听共享文件与这些额外文件。不要把别人机器上的路径塞进公共仓库。
- 通过同目录文本文件传路径的（如月华插件的 `coplay-event-path.txt`）：纯文本一行绝对路径，UTF-8，不放 JSON 引号。
- Windows 路径在 JSON 里用正斜杠，或把反斜杠写成 `\\`；带空格、中文的路径也要能处理。路径必须从运行陪玩服务的同一台电脑视角填写。
- 每个新引擎的 `source` 字段要加进 `local/adapters/event-tailer.mjs` 的允许列表。游戏桥需要重启游戏，陪玩服务需要重启或重新加载配置后才生效。
- 带绝对路径的生成桥、`local/state/`、`extra-event-files.json` 都是本机数据，不进 Git，也不要复制别人的。验收时至少确认一条事件真的写到磁盘并被陪玩服务读到。

## 新游戏来了，按顺序看

### 1. 先看它用什么显示对白

引擎只是第一条线索，真正重要的是对白系统：

| 看到什么 | 大类 | 通常从哪下手 |
| --- | --- | --- |
| `renpy/`、`game/script.rpy`、`.rpa` | Ren'Py | 角色回调和菜单入口，最容易做成通用桥 |
| `UnityPlayer.dll` + `_Data/Managed` | Unity Mono | 看有没有 Naninovel、Yarn Spinner、Fungus 等框架；没有就是自写脚本 |
| `GameAssembly.dll` + `il2cpp_data` | Unity IL2CPP | 和 Mono 不是同一套注入工具，先确认是否有现成框架级入口 |
| `www/js/rpg_core.js`、`www/data/*.json` | RPG Maker MV／MZ | 消息窗口、选项窗口、游戏解释器 |
| 独立的 `.pck` 文件 | Godot | 先确认包是否加密，再找对话节点/资源 |

**同引擎不等于同一入口。** 例如 Unity 的 Naninovel 游戏和自写对白系统的游戏，后者要单独找显示函数；Godot 也一样。

### 2. 先选最不打扰游戏的桥

按这个顺序考虑：

1. **官方回调**：游戏运行时主动通知“显示了一句话/一个选项”。不碰游戏文件或只加一份独立脚本。
2. **运行时监听显示对象**：定时读游戏画在界面上的文本控件；只读，不改状态。必须等文字稳定、去重。
3. **进程内插件**：如 Unity 的 BepInEx 插件，拿到与显示同一份的字段或回调。
4. **实在没有入口才考虑更深的注入**；这类风险高，单独评估并确保能卸载。

读不到就明确报“这款还没适配”，**不要偷偷退回截图识字**。

### 3. 先跑通三个最小证据

1. 读到一个旁白／叙述行；
2. 读到一个带角色名的对话行；
3. 读到一组选项，并且重复上报同一屏不会重复记账。

这三样通过后，再测：同屏重复、动画中文字、回看/读档、在翻译工具开启和关闭时各一次。

## 已有的几条路线

### Ren'Py

参考实现：`local/adapters/renpy.mjs`、`local/adapters/event-tailer.mjs`。

- 用 `config.all_character_callbacks` 的 `begin` 事件取完整文本；用 `renpy.exports.last_say().who.name` 取说话人，旁白没有说话人。
- 临时替换 `renpy.exports.display_menu`，同时把 `renpy.store.menu` 指到同一个包装，才能截到选项和选择结果。
- 桥是一个独立的 `.rpy` 文件，输出本地 JSONL；事件文件的绝对路径直接写在生成的 `.rpy` 里的 `_coplay_event_file` 中，由安装命令写入。移动项目或游戏目录后要重新运行安装命令。删掉 `.rpy` 和同名 `.rpyc` 即撤掉。
- 同一个 Ren'Py 8.x 桥通常可直接用于别的 Ren'Py 游戏；仍需对每个版本实机确认一次。
- 翻译工具可能把屏幕上的显示换成译文；角色回调拿到的仍是游戏原文。这一点已实机验证过。

### Unity：自写对白系统的游戏

参考实现：`local/adapters/unity-month/`。

- 用 BepInEx 5 加载一个只读插件。月华是 Unity 2021.3 Mono 64 位。
- 插件只轮询已存在、正在显示的文本对象（`Dialog.Content`、`Dialog.Nickname`）和选项文本（`Popup.Seltext`），等文字稳定后写 JSONL。
- 不修改游戏数据、不调用按钮、不改存档。
- 选项文本可能是私有字段，只读反射即可，不需要改游戏程序集。
- 注意：`Text` 字段里可能有富文本标签，发送前清掉；名字背景没激活时不要把残留昵称当说话人。
- Unity 的其它游戏可能用 Naninovel、Yarn Spinner、Fungus 或完全自写；先认框架，不要按引擎名硬套月华的插件。

### RPG Maker MV／MZ

参考实现：`local/adapters/rpg-maker-mv.mjs`、`local/adapters/rpg-maker-mv-bridge.js`。这是针对《WelcomeHome: Once Upon a Time》第二部那一套消息插件做的桥，**不是通用 MV／MZ 桥**。

- MV 常见外壳是 NW.js，对白由 `www/js/rpg_*` 和消息插件负责；数据目录通常是 JSON。
- 先查消息核心插件（如 `Window_Message` / `Game_Message` 一类）和自定义消息插件。第二部装了 SS_Language、VN_MessageUI、Yanfly 等一堆插件，入口都变了。
- 第二部的做法：只往 `www/index.html` 末尾加一行脚本引用，新增一个 JS。桥挂 `Window_Message.prototype.startMessage`、`Window_ChoiceList.prototype.start` 和 `Game_Message.prototype.onChoice`。
- 原文来自 `$gameMessage.ssSourceText()`（SS_Language 保存的未翻译源文本）和 `_ssChoicesRaw`；**不要直接把 `allText()` 或 `choices()` 当原文**，开着翻译时它们已经被换成译文。说话人从原文的 `\nc<Name>` 等名字代码取；清理控制码可以复用该游戏自己的 `VN_MessageUI.convertPlain` / `cleanText`。
- 第二部已经实机看到：旁白、带名字对白（Haki）、选项、已选择，以及开着 RenpyThief 时的原文读取。
- 不要直接按地图 JSON 猜台词：实际对话经常来自公共事件、脚本命令或自定义插件数据。

### Godot

还没做桥：

- 先看 `.pck` 是否加密、是否可列出资源，再认对话系统。
- 不要承诺“Godot 通用”。

## 怎么保证叫醒不丢字

核心的 `StoryLog` 和 `CompanionEngine` 把三种进度分开记：

- **已读**：只有 AI 真的通过 `game_read` 取走文字才前进。
- **已知**：被叫醒看过或明确选择不插话后才前进；叫醒本身不吞文字。
- **正在等待回应**：同一时间只处理一轮；他在读或想的时候出现的新字，继续留在未读队列里。

适配器只要如实送事件、按屏幕去重，不要自己推进这些进度。

## 共存和收尾

- 本工具不依赖任何翻译工具运行；翻译工具开着时，要单独实测两边的钩子能否共存。
- 只参考别人的产品行为，不复制闭源程序的 DLL、注入器或翻译文件。
- 每个游戏桥都要能说清楚：新增了哪些文件、怎么卸载、会不会写存档。默认只新增独立文件。
- 公开仓库里不写本机路径、游戏安装目录、密钥、局域网地址或个人信息。

## 加完一款后的验收单

- [ ] 旁白、带角色的台词、选项都能读到
- [ ] 重复显示同一句不会重复叫醒
- [ ] 一轮没结束时继续进字，下一次 `game_read` 不漏
- [ ] 选项或结局能立刻叫醒
- [ ] 手动“叫他来看”和电脑窗聊天都能带回回复
- [ ] 不想说话时 `game_quiet` 不卡住下一轮
- [ ] `game_screenshot` 截到的是游戏窗口而不是聊天窗
- [ ] 截图在不同窗口模式下的支持情况，按 [截图兼容](screenshot-compatibility.md) 里的项目实测并记录
- [ ] 翻译工具开/不开各试一次；不需要它时也照常读原文
- [ ] 卸载桥文件后游戏可正常启动
