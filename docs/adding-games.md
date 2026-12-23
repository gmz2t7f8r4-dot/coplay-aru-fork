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

## 可选的新接口：可见文字、心跳状态和成就

这些是通用核心支持的接口。**月华插件刚加入可见文字扫描和 Steam 成就心跳，WelcomeHome2 的 RPG Maker 桥也加了可见窗口文字扫描（都尚未实机验证）；Ren'Py 还没接；逆裁456 这一步暂不做。** 给新游戏写适配器时按下面约定送：

- **可见文字增量**：屏幕新出现、当前真的显示的文字写成普通事件：`{ "kind": "event", "tag": "visible_text", "priority": "normal", "text": "…" }`，最好带稳定 `id`。它会进 `game_read` 并计入原来的文字版门槛。要按上一份可见文字快照比较，只送新增；已作为对话、旁白、选项或上一份屏幕文字送过的不要重复，但真正的新台词不要被纯文本去重吞掉。自身、父级和所在页面都可见才算；从不读隐藏页面、未展开内容或未来脚本。动态数字可能产生很多新事件，先去重相同文字，再按实际叫醒频率调门槛。可见文字仍不替代原来的台词/选项流水。
- **状态快照与心跳**：适配器约每 5 秒发一次 `{ "kind": "state", "state": { … } }`，即使状态没变也发。状态里的 `game` 是当前游戏显示名，`achievements` 若有则是 `{ unlocked_count, total_count, unlocked: [{ name, description }] }`。状态不进剧情日志；文字游戏版不把它暴露为 `game_state` 工具，它只供内部成就时效、去重等使用。只报告此刻确实可显示/可读的值，取不到就不报，不用旧数组、默认值、基础值或隐藏数据库补。
- **成就解锁事件**：有成就系统且实际拿到新解锁时，发普通事件 `{ "kind": "event", "tag": "achievement_unlocked", "priority": "normal", "text": "成就解锁：<名称>——<说明>" }` 并更新状态里的成就快照。只报已解锁的名称和说明，不猜隐藏成就；成就本身不单独触发自动叫醒。适配器的成就查询要按实际游戏能力做，没有就跳过，不要伪造。
- **读档/回退**：电脑窗的 **“读档了”** 按钮已实现，调用 `/api/timeline/reset`。它能直接作废未回执旧轮次、清旧日志、保留当前状态并立刻发校准提醒。适配器若能检测游戏加载完成，也可以补一条 `{ "kind": "event", "tag": "timeline_reset", "priority": "milestone", "text": "…读档或进度回退了…" }`；没有该标志就靠按钮。旧字段常在场景切换后残留，要跟当前可见界面一起校验，不能把旧值当现在。
- **唤醒规则不要从别的非文字游戏照抄**：文字游戏版保留 8 条或 400 字门槛、选项/结局立即叫醒，不额外要静默等待或冷却。可见文字事件按普通事件计门槛，成就不单独叫醒。

## 跳过已读与读档定位

文字游戏常要读档换选项，玩家会用 Skip 快速跳过已读旧文。**已读回放不是新剧情**：不送进 `game_read` 的未读队列、不计 8 条/400 字门槛、不触发自动叫醒。也不要用文字哈希/前缀去猜已读——像“……”这样的短句会正常重复出现；**只信游戏自己的已读标记 + 跳过状态**。

- **跳过中且当前句已读**：记进一个本地尾部缓存就够，不发普通事件。尾部只留最近约 6 条、最多约 600 字；整段回放不灌给搭档。若通用可见文字扫描也可能看到同一段，要一并压住，避免从别的通道漏出来。
- **跳过停下时**：在接下来的一条正常事件（未读台词、选项或玩家手动停止后的下一段）之前，先发一条 `replay_anchor` 定位：`{ "kind": "event", "tag": "replay_anchor", "priority": "minor", "text": "【读档定位｜已读回看，不是新剧情】\n…缓存尾部…" }`。它进入 `game_read`，但 `priority: minor` 不计门槛、不单独叫醒；紧接其后的真正新内容照原来的普通事件/8 条或 400 字规则。
- **“读档了”仍照旧**：清旧进度日志并立刻提醒旧进度作废。它和“跳过旧文不重复喂”不冲突：定位只用于让新内容接得上，不是让 AI 把旧剧情当现在。
- **定位从当前可见的旧文尾部取**，不读整本历史、隐藏数据或存档文件。没有跳过键/已读标记的游戏不用加这套逻辑。

三款桥的实际入口（都还没完整实机验证）：

- **Ren'Py（WelcomeHome 本篇）**：角色回调里看 `renpy.is_skipping()` 和 `renpy.game.context().seen_current(True)`；回调在句子显示前跑，`seen_current(True)` 为真表示此前读过。不能只看 `is_skipping()`——按住 Ctrl 的慢跳过在第一句未读上可能仍为真，必须同时要求“已读”。`preferences.skip_unseen` 可以开启跳过未读；用逐句 `seen_current` 判断，未读那类仍要送正常事件。快速跳过的快路径可能 `renpy.is_skipping()` 在回调前已被清掉，此时自然不会被缓存。弹出选项前（`display_menu` 包装里）也先刷新定位，避免停在选项时丢上下文。见 `local/adapters/renpy.mjs`。
- **月华（Unity）**：条件是 `Dialog.GameSpeed == Dialog.EGameSpeed.Skip`（不要误算 `Auto` 或玩家点一下的 `Skip1`）且 `DataManager.Global.IsRead(dialog.Pro.Id)`。月华另有 `SkipType` 开关，打开时会连未读也能跳，所以不能只看正在 Skip，必须逐句看 `IsRead`；未读依旧当新内容。它的对话桥原本要等 0.28 秒显示稳定才发，快速跳过会等不到——跳过中的已读句要在第一次看到时就收进缓存；停跳后的正常新句仍走原来的稳定等待，并在发它之前先发定位。见 `local/adapters/unity-month/Plugin.cs`。
- **RPG Maker MV（WelcomeHome2）**：在 `Window_Message.prototype.startMessage` 的日志入口检查 `VN_MessageUI.isSkipForcing()`；它就是“正在 Skip 且当前对话已读（`VN.currentRead()`）”。为真时只缓存并返回，不写事件；为假时先刷新定位、再照原桥发对话。选项那边在 `logChoices` 发选项前也先刷新定位。屏幕文字扫描本来就跳过 `Window_Message`，不会从可见文字通道重发。见 `local/adapters/rpg-maker-mv-bridge.js`。

离线验证：核心测试覆盖 `replay_anchor` 的 `priority: minor` 能进 `game_read` 但不计门槛、不单独叫醒；RPG Maker 的假窗口测试模拟 `VN.isSkipForcing()` 连跳两句已读时不产生任何事件，停到新句时事件顺序是“定位(anchor) → 新台词”，停到选项前时是“定位 → 选项”。Ren'Py 生成了跳过/已读判断和定位再刷新，月华编译通过。三款仍需分别实机核对。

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
- **本轮新增（月华，尚未实机验证）——可见文字**：除了对白字段，约每 0.3 秒遍历 `UnityEngine.Object.FindObjectsOfType<UnityEngine.UI.Text>()` 和 `FindObjectsOfType<TMPro.TMP_Text>()`，只取启用、激活、`color.a`/父级 `CanvasGroup.alpha` 大于 0 且 `canvasRenderer.cull` 不为真的文字。文本按窗口和上一份快照增量比较，新出现的才发 `visible_text`；比对已发的对话/选项文字去重（记录时用去空白后的文字键）。只取当前加载场景中当前显示的控件，不遍历数据表、隐藏对象或未解锁内容；TMP 与普通 Text 都可能承载正文，不能只搜其中一种。这个做法依赖目标是 UGUI/TMP；UGUI 之外的 IMGUI/自绘文字不会自动覆盖。
- **本轮新增（月华，尚未实机验证）——Steam 成就**：只用游戏已经加载的 `Steamworks.SteamUserStats` 读取。先看 `SteamManager.Initialized`；再枚举 `GetNumAchievements()` / `GetAchievementName(i)`，用 `GetAchievement(id, out achieved)` 判断已解锁，用 `GetAchievementDisplayAttribute(id, "name"/"desc")` 取名称与说明。只读，不调用 `SetAchievement`、`StoreStats` 或任何写成就的接口。每约 5 秒发 `state` 心跳，包含 `game`、唯一的 `game_id` 和 `achievements={unlocked_count,total_count,unlocked:[{name,description}]}`；第一次成功查询只建立基线，不把历史成就当“新解锁”，之后新增的 ID 才发 `achievement_unlocked` 普通事件。未初始化/查询失败时不要发空列表冒充“已解锁 0 个”，只发不带 `achievements` 的心跳。
- Unity 的其它游戏可能用 Naninovel、Yarn Spinner、Fungus 或完全自写；先认框架，不要按引擎名硬套月华的插件。

### RPG Maker MV／MZ

参考实现：`local/adapters/rpg-maker-mv.mjs`、`local/adapters/rpg-maker-mv-bridge.js`。这是针对《WelcomeHome: Once Upon a Time》第二部那一套消息插件做的桥，**不是通用 MV／MZ 桥**。

- MV 常见外壳是 NW.js，对白由 `www/js/rpg_*` 和消息插件负责；数据目录通常是 JSON。
- 先查消息核心插件（如 `Window_Message` / `Game_Message` 一类）和自定义消息插件。第二部装了 SS_Language、VN_MessageUI、Yanfly 等一堆插件，入口都变了。
- 第二部的做法：只往 `www/index.html` 末尾加一行脚本引用，新增一个 JS。桥挂 `Window_Message.prototype.startMessage`、`Window_ChoiceList.prototype.start` 和 `Game_Message.prototype.onChoice`。
- 原文来自 `$gameMessage.ssSourceText()`（SS_Language 保存的未翻译源文本）和 `_ssChoicesRaw`；**不要直接把 `allText()` 或 `choices()` 当原文**，开着翻译时它们已经被换成译文。说话人从原文的 `\nc<Name>` 等名字代码取；清理控制码可以复用该游戏自己的 `VN_MessageUI.convertPlain` / `cleanText`。
- 第二部已经实机看到：旁白、带名字对白（Haki）、选项、已选择，以及开着 RenpyThief 时的原文读取。
- 不要直接按地图 JSON 猜台词：实际对话经常来自公共事件、脚本命令或自定义插件数据。
- **本轮新增（第二部，尚未实机验证）——可见窗口文字**：只读捕获引擎实际画字的方法 `Window_Base.prototype.drawText`、`drawTextEx`，以及直接被调用的 `Bitmap.prototype.drawText`。后者要防止 `drawTextEx` 内部逐字调用被拆成一字一条事件：用一个调用深度标记包住 `drawTextEx`，内部调用只让原方法执行、不记录，返回后记录完整文本。每条文字暂存在其 `contents` bitmap 上（带 x/y），`Bitmap.clearRect` 清屏/翻页时去掉相应旧记录；约每 0.3 秒扫描当前 `SceneManager._scene._windowLayer.children`，只收集窗口自身及父级可见、非透明、打开程度 >0、内容层不透明、且在屏幕范围内的文字。已有 `Window_Message` 和 `Window_ChoiceList` 仍走旧桥，在屏幕文字扫描中跳过，避免同一句台词/选项重复；已发送的对话、选项、选择也按文字键阻止屏幕扫描重复送。这个办法只覆盖画到这些窗口/contents 上的文字；自定义 Sprite/自绘位图不在 WindowLayer 中时不会自动被扫到。
- **路线限制**：以上验证的是第二部这套 MV 插件，不是通用 MV／MZ。MZ 的窗口类、渲染和插件结构不同，要先另认版本和实际绘制入口，不能照抄第二部的类名。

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
- [ ] 翻译工具开/不开各试一次；不需要它时也照常读原文
- [ ] 卸载桥文件后游戏可正常启动
- [ ] 地图上打开帮助/书页/书籍/吃东西描写等实际显示的文字会作为普通事件进入 `game_read`，计入 8 条/400 字门槛
- [ ] 隐藏页面、未打开菜单、透明或屏幕外文字没有被送进事件；同屏文字不重复，对话窗不重复成 `visible_text`
- [ ] 翻页/清屏后旧页文字不再出现，新页文字能继续进入未读
- [ ] `game_achievements` 只报当前运行且有新鲜心跳的游戏；关闭游戏约 20 秒后明确说识别不到，切游戏不串旧成就
- [ ] 新成就发普通事件 `成就解锁：名称——说明`，不单独叫醒；没成就或 Steam 未就绪时不编造
- [ ] 读档后点“读档了”，即使旧轮次没回执也能清旧日志并立刻发校准提醒；当前状态不丢
