# Coplay Aru Fork · 给 Aru 用的本地文字游戏陪玩（二改版）

> **原项目**：[CabowithKai/coplay](https://github.com/CabowithKai/coplay)，MIT 许可。原项目及其上游代码的版权归原作者所有；来源和许可见 [CREDITS.md](CREDITS.md) 与 [LICENSE](LICENSE)。
>
> **二改说明**：本仓库是 **Coplay 的二次修改版**，项目名 `Coplay Aru Fork`，不是原作者官方版本。在原项目基础上新增和修改的 Aru 本地陪玩部分（本地 MCP、Aru Host 唤醒、电脑窗、游戏读取桥与截图）由 DeepSeek Harness 中的 DeepSeek 模型（deepseek-flash）编写；需求提出、验收和部署由项目所有者完成。原项目已有的代码不是本次修改者原创。

它让 **Aru 里原本的 AI 搭档**陪玩家玩电脑上的文字游戏。

- **读游戏原文，不靠 OCR。** 从 Ren'Py、Unity 等游戏的文本入口拿台词、旁白和选项。
- **屏幕文字也进新增内容。** 适配器以后可以把当前真正看得见的界面文字作为普通事件写进 `game_read`，不只是台词和选项；未显示的菜单、数据库和未来脚本不能读。
- **成就和读档校准。** 有成就的游戏可以走 `game_achievements`（只认当前游戏、心跳新鲜的已解锁成就）；读档后在电脑窗点“读档了”，旧进度作废，立刻提醒搭档以现在为准。
- **按累计剧情主动叫醒。** 默认攒够 8 条完整台词或约 400 字，或在选项、结局时，通过 Aru Host 的触发器叫醒原来的 AI 搭档；他来决定要不要说话。
- **不重造 AI。** 人设、记忆和聊天都留在 Aru，电脑这边只提供 MCP 工具和一段短文案。
- **按需截图。** 搭档想看立绘、CG 或现在的画面时，调用 `game_screenshot`；返回游戏窗口原图，不做文字识别，也不另送识图模型。
- **电脑聊天窗。** 本机小窗可输入、看回复；回复通过同一个 Aru 对话框往返。
- **本地运行。** 不经过公网服务器；截图和游戏原文只交给已连接的 Aru 对话。

当前实际验证过：**Ren'Py 8.5.3 的《WelcomeHome》本篇**（开着实时翻译器也能读到原文）、**Unity 2021.3 的《月华辉映之刻》**（读原文、自动叫醒、搭档回信、MCP 截图），以及 **RPG Maker MV 的《WelcomeHome: Once Upon a Time》第二部**（翻译器开着时读原文，名字、选项、选择结果都能取到）。

> **未完成提醒**：《逆转裁判456 王泥喜精选集》的兼容**只做通了逆裁4的对白和日文说话人读取**，并在实机上验证过一次自动叫醒/回信；逆裁5、逆裁6、证据栏/法庭记录和普通文字选项阅读都还没做，安装脚本也还没写。详见 [RE Engine 逆裁456 状态说明](docs/re-engine-aa456.md)。

---

## 它需要什么

- Windows 10／11。
- Node.js 20 或更新版本。
- 手机端 Aru，已装好并连着原来的搭档。
- 一份 Aru Host 的文字触发器发送凭据（在 Aru 里新建，见下文）。
- 游戏本体和正版账号。各游戏是否支持见下面“游戏读取桥”。

不需要云端服务器、不需要自备大模型 API Key，也不要求安装翻译器；如果某游戏需要翻译器才能看懂，它照常可以同时开，但我们的项目不调用它。

## 启动电脑窗

在这个仓库根目录打开终端：

```powershell
node local/app.mjs
```

也可以在资源管理器里双击 `启动陪玩.cmd`。

看到 `电脑聊天窗：http://127.0.0.1:8766/` 后，用电脑浏览器打开它。**这个窗口只绑定本机地址，不要把端口转到公网。**

首次启动会生成：

- 本机的 MCP 口令（保存在 `local/state/config.local.json`，这个文件不进 Git）
- 空白的进度与聊天缓存

## 在 Aru 里接上

### 1. 新建 Aru Host 触发器

在手机 Aru 里新建一个只给这套陪玩用的 Host 文字触发器，并让它指向要陪玩的原始对话。不要复用别的项目的触发器。

复制它的**发送凭据**，在电脑窗的 **设置 → 接上 Aru → 保存凭据** 里粘贴。保存后不会回显；界面只显示“已设置”。

### 2. 给 Aru 加 MCP 服务

在电脑窗同一处有“给手机 Aru 的 MCP 地址”。在 Aru 的 MCP 服务设置里新增一个 **Streamable HTTP** 服务：

- **地址**：复制不带口令的纯地址，例如 `http://<电脑局域网IP>:8765/mcp`
- **请求头／Headers**：名称 `Authorization`，值用电脑窗的“复制请求头”按钮取得（已经包含 `Bearer `）

电脑和手机要在同一个 Wi-Fi。Windows 防火墙若询问，只允许“专用网络”。手机上的 `127.0.0.1` 指的是手机自己，不能用；电脑窗会自动略过 WSL、虚拟网卡这类没用的地址。

> 兼容旧方式：网址也可以带 `?token=<口令>`。但这样口令可能进入浏览记录或访问日志，优先用请求头。

接上后 Aru 里应该能看到 5 个工具：`game_read`、`game_screenshot`、`game_achievements`、`game_reply`、`game_quiet`。**文字游戏版不提供 `game_state`。**

### 3. 把世界书交给搭档

电脑窗 **设置 → 叫他的三句话** 下面有一个 **复制世界书** 按钮。把复制出来的整段贴进 Aru 的世界书：

- 不想开电脑窗时，也可以直接复制默认版 [世界书文本](docs/worldbook.md)；如果你改过那三句情境文案，以电脑窗重新复制出的为准。
- 世界书只在陪玩时开启；
- 它告诉搭档：哪三种短句是电脑窗发出的、什么时候调用哪个工具、读完可以自己决定说不说话、不要向玩家提工具和规则；
- 如果修改了那三句情境文案，请再复制一次世界书，让它们保持一致。

世界书里默认的三种情境文案是。前两种是能单独发出的完整短句，第三种是前缀，后面会接上你打的原文：

1. 游戏内容更新：`（游戏内容更新啦）`
2. 手动叫他来看：`（游戏中叫你）`
3. 电脑窗说话（前缀，不是固定整句）：`（在游戏聊天窗和你说话）：` + 你打的原文

公开版默认文案使用通用称呼，可在设置里自行修改。

## 让 agent 帮忙安装：先把这两条本机路径和游戏名告诉它

**不是下载下来就自动知道装在哪。** Agent 不会猜到你的项目放在哪、游戏装在哪、该用哪个桥；这些必须先由使用者告诉它：

1. **项目根目录**：里面有 `local/app.mjs` 的那个文件夹（不是 `local/state`）。
2. **游戏根目录**：Ren'Py 应能看到 `game/script.rpy`；RPG Maker 应能看到 `www/js/rpg_core.js`；月华应能看到 `BepInEx/` 或 `UnityPlayer.dll` 等游戏文件。
3. 要陪玩的游戏名和引擎（例如“Ren'Py 的 WelcomeHome 本篇”），以及游戏当前是否开着。

然后按桥把路径写对（以下路径都从**这台运行陪玩的电脑**看，用绝对路径，不能用相对路径）：

- **Ren'Py**：在项目根目录运行 `node local/tools/install-renpy.mjs install "<游戏根目录>"`。installer 自动把 `<项目根目录>\local\state\game-events.jsonl` 写进游戏新增的 `.rpy`；不用手改路径。重启游戏后生效。
- **RPG Maker MV**：运行 `node local/tools/install-rpg-maker.mjs install "<游戏根目录>"`；同样由 installer 自动写 `<项目根目录>\local\state\game-events.jsonl` 到游戏新增的 JS 里。
- **月华（Unity）**：没有自动 installer。把这一行**绝对路径**写进 `<游戏根目录>\BepInEx\plugins\CoplayMonthBridge\coplay-event-path.txt`（纯文本，不是 JSON）：
  `<项目根目录>\local\state\game-events.jsonl`
- **逆裁456（RE Engine，未完成）**：没有自动 installer。需要 REFramework，并把它写到 `<游戏根目录>\reframework\data\coplay_aa456_events.jsonl`。在 `<项目根目录>\local\state\extra-event-files.json` 写入一个 JSON 数组，例如：
  ```json
  ["<游戏根目录>/reframework/data/coplay_aa456_events.jsonl"]
  ```
  Windows 路径用正斜杠最省事；反斜杠要在 JSON 里写成 `\\`。当前只支持逆裁4的对白/名字，详见 [RE Engine 逆裁456 状态说明](docs/re-engine-aa456.md)。

不要把 `local/state/`、口令、`config.local.json` 或带本机绝对路径的文件提交到 GitHub。改完路径后要重启陪玩服务；游戏桥需要重启对应游戏才生效。

## 游戏读取桥

### Ren'Py（较通用）

用官方 Ren'Py 回调读取台词、名字、选项与选择，不需要改游戏剧本或存档。

```powershell
node local/tools/install-renpy.mjs install "<游戏根目录>"
```

命令会在该游戏的 `game/` 里新增一个 `zz_coplay_local_bridge.rpy`。启动游戏后它会写本地事件文件；重启游戏生效。

卸载：

```powershell
node local/tools/install-renpy.mjs remove "<游戏根目录>"
```

卸载时会一并清掉编译出来的同名 `.rpyc`。同一套桥适用于 Ren'Py 8.x 的大多数游戏，但每款仍建议先看一次实机结果。

### Unity：《月华辉映之刻》

这是一套月华专用的只读读取插件，**不是通用 Unity 支持**：

- 需要 BepInEx 5.4.23.6（x64，MIT）；
- 插件源码在 `local/adapters/unity-month/`；
- 读取 `Dialog.Content`、`Dialog.Nickname` 和选项文本；本轮又加了当前可见 UI 文字扫描和 Steam 已解锁成就读取（**新增部分尚未实机验证**，见下）。不替玩家点击、不改存档、不写 Steam 成就；
- **新加的可见文字扫描**：约每 0.3 秒扫一次当前激活且实际显示的 UGUI `Text` 和 TextMeshPro 文本，只取新出现的文字，作为 `visible_text` 普通事件进入 `game_read`，并与已发的对话/选项去重。地图上的提示、书页正文、吃东西的描写、物品说明等只要出现在可见控件里就会进；隐藏页面、未激活控件、透明文本不读。只读文本，不靠 OCR。
- **新加的成就**：约每 5 秒用 Steam 的 `GetAchievement` 核对当前已解锁项，并写一条当前游戏心跳；`game_achievements` 可查名称与说明。新解锁发一条普通事件（`成就解锁：名称——说明`），不单独叫醒。Steam 未就绪或查询失败时不编造成就，只保留心跳。
- 游戏要从正常启动的 Steam 启动，Steam 本身不要在受限环境下跑。

安装时把 BepInEx 的 `winhttp.dll`、`doorstop_config.ini`、`BepInEx/` 放到游戏根目录，再把编译出的 `CoplayMonthBridge.dll` 和一个写着本地事件文件路径的 `coplay-event-path.txt` 放进 `BepInEx/plugins/CoplayMonthBridge/`。卸载只需删除这次新增的 `BepInEx/`、`winhttp.dll`、`doorstop_config.ini`；如果游戏本来就有 BepInEx，只删除 `BepInEx/plugins/CoplayMonthBridge/`。

### RPG Maker MV：《WelcomeHome: Once Upon a Time》第二部

这套桥专门适配第二部用的消息插件（Yanfly/YEP、VN_MessageUI、SS_Language 等），不是所有 RPG Maker MV 游戏都能直接用：

```powershell
node local/tools/install-rpg-maker.mjs install "<游戏根目录>"
```

它只在 `www/index.html` 里加一行脚本引用，并新增 `www/js/zz_coplay_bridge.js`；不改存档或译文。桥在消息开始时读 `$gameMessage` 的**原文来源**（`ssSourceText()`/`_ssChoicesRaw`），不是屏幕上已翻译的字符串；并记录选项列表和玩家实际选择。测试时同样要让 RenpyThief 正常开着并启动游戏。卸载用同一条命令把 `install` 换成 `remove`。

**本轮新增（尚未实机验证）**：桥还会只读截住引擎实际画字的 `Window_Base.drawText/drawTextEx` 和直接 `Bitmap.drawText`；窗口 `clear` 时清掉旧页记录。约每 0.3 秒扫描当前场景 `_windowLayer` 里真正可见的窗口（自身和父级可见、透明度/打开程度大于 0、位置在屏幕内），把新画面上的文字作为 `visible_text` 普通事件进入 `game_read`。对话窗 `Window_Message` 与消息选项窗 `Window_ChoiceList` 仍走原桥，不在这里重复发。这样地图上的帮助/提示、书页、吃东西描写（若显示在这些窗口里）、菜单和物品/技能说明都能进同一条文字流；隐藏页面、未打开窗口和数据库里的未显示内容不读，也没有 OCR。

### RE Engine：《逆转裁判456 王泥喜精选集》——未完成，只做了逆裁4的读取

使用 REFramework 的 DD2 版本读取逆裁4（`app.gs4`）显示中的正文和说话人。已实机验证逆裁4的原文、日文说话人、自动叫醒和回信；**逆裁5/6、证据栏、选项尚未完成，也没有安装器**。当前状态、已验证字段和手动安装步骤见 [RE Engine 逆裁456 状态说明](docs/re-engine-aa456.md)。

### 其它引擎

其它 RPG Maker MZ/MV 游戏、Godot 和其它 Unity 游戏还没做读取桥。不要按引擎名猜兼容，判断顺序和已有经验写在 [docs/adding-games.md](docs/adding-games.md)。添加新游戏时先看那份文档。

## 陪玩时是什么样

- 游戏原文按**完整台词**记录；逐字动画的中间状态不会重复算作新内容。
- 默认累计：**8 条台词或 400 字，先到为准**；到选项、结局时不等门槛。门槛可在电脑窗设置里改。攒够自动叫醒时发 `（游戏内容更新啦）`。
- 手动点 **叫他来看** 会发 `（游戏中叫你）`；不会把编号、后台字段或操作说明发进聊天。
- 在电脑窗打的字会原样发出，只在前面加一个可改的 `（在游戏聊天窗和你说话）：` 情境头，搭档才知道要把回复带回来。
- 被叫来的搭档先调用 `game_read` 看新增原文；想说话就在 Aru 正常回复，并把同一段文字交给 `game_reply`；看过不想插话就调用 `game_quiet`。
- 屏幕上新出现的可见文字（道具/技能说明、提示、菜单、书页等适配器报告过的内容）会作为普通事件进 `game_read`，也计入文字版原来的普通唤醒门槛（8 条或 400 字）。同一段已作为台词/选项/屏幕文字送过的内容不会重复送。**月华插件已加入可见文字扫描、Steam 成就心跳；WelcomeHome2 的 RPG Maker 桥也已加入可见窗口文字扫描；两者都还没实机验证。Ren'Py 还没接。** 可见文字事件的场景去重/普通门槛由核心测试覆盖，RPG Maker 扫描有离线模拟测试。
- **读档重选时，Skip 跳过的已读旧文不当新内容。** 跳过中且已读的文字只留在本地尾部缓存，不进 `game_read`、不计门槛、不叫醒；跳过停下来遇到新句或选项时，会先附一条标着“已读回看，不是新剧情”的 **读档定位**（只作上下文，不单独叫醒），再送真正的新内容。三款桥分别使用各自的已读标记和跳过状态判断；正常速度重读、未读新内容不受影响。这部分已写进桥并有核心/模拟测试，**尚未实机验证**。
- 搭档想看已解锁成就时调用 `game_achievements`：只读当前正在运行、最近约 20 秒有心跳的游戏，列出已解锁成就的名称与说明；游戏关闭、切走或没心跳就明确说识别不到。新解锁成就应作为普通事件进入 `game_read`，不单独叫醒。目前只有月华代码接了这个查询；其他游戏没有就跳过。
- 读档或进度回退后，电脑窗底部点 **“读档了”**：清掉本地旧进度日志、未读位置和排队聊天，立刻发一条校准提醒（即使上一轮搭档还没回执也能点）。搭档的 Aru 记忆不会本地删除，所以提醒会告诉他：旧进度作废，只以之后 `game_read` 读到的新内容为准；当前内部状态快照保留。按钮只处理本地状态，不会操作游戏存档。
- `game_screenshot` 只截当前游戏窗口。优先尝试 Windows Graphics Capture 按窗口直接抓（需要可选的 `windows-capture` 组件）；**以普通桌面权限启动时，游戏被别的窗口盖住也能截到该窗口自身画面**。装不了或抓不到时会回退到“游戏窗口需在前台”的裁屏；两者都不行就明确报错，不会把别的窗口当游戏图。各窗口模式的取舍见 [截图兼容](docs/screenshot-compatibility.md)。
- **截图要告诉程序找哪个窗口。** 在电脑窗“设置 → 截图和本地记录 → 游戏窗口标题里的一段字”填写当前游戏窗口标题里的片段。现在是本篇，填 `Welcome Home`；玩第二部时改成 `Welcome Home: Once`。换游戏要改，别同时开两个标题都命中的游戏窗口；填错就找不到截图窗口。此设置只存本机，不上传。
- 一轮没结束时新出现的文字不会漏：叫醒不等于已读，只有实际交给搭档的文字才推进已读位置；失败或重启也仍留在未读里。
- 同一时间只让一轮说话。如果发消息时正好撞上搭档还在回上一轮：**你的话仍先发出**；上一轮迟到的回执只归旧的剧情轮，等它收尾后搭档先回你；你这边聊完了，攒着的游戏内容才接着送。避免迟到的回信串到你新发的话上。
- 电脑窗里的聊天文字和本地展示用记录默认留 3 天，可在设置里改并清空；Aru 自己的聊天记录不归这里管。

## 数据、隐私和边界

- `local/state/config.local.json` 含 MCP 口令和 Aru 发送凭据；`local/state/` 含进度、聊天缓存。它们都在 `.gitignore` 中，**不要上传、截图或发给别人**。
- 游戏原文和截图会通过本机 MCP 交给已连接的 Aru 搭档——也就是会经 Aru 现有的模型链路，这一点和发消息、发图给 Aru 一样。
- 本工具不调用 RenpyThief 或其它汉化工具，不包含它们的 DLL 或翻译文件。开着它只是为了玩家自己看懂译文；两边能否共存要实测。
- 不提供 OCR 回退；读不到的游戏会明说未支持，不偷偷截图识字。
- Windows 10 19045 已实测：普通桌面权限启动时 WGC 能抓后台窗口；受限子进程里会报 `GraphicsCaptureItem` 转换失败，换普通权限重启即可，不是系统隐私权限被关。Windows 10 不支持关闭捕获边框（不要传 `draw_border=False`）。独占全屏不保证能抓，抓不到时只返回提示，不会发错图或强退。

## 可选的窗口级截图（Windows Graphics Capture）

`game_screenshot` 优先用 Windows Graphics Capture 直接抓游戏窗口。装了下面的可选组件后，普通窗口被聊天窗盖住时也能截；它只影响截图，不影响读原文、叫醒和聊天。不装或装失败时，仍会退回“游戏窗口需在前台”的裁屏。

**需要什么**：Windows 电脑、Python 3.9 或更新版本（独立安装的 Python 也可以），以及能从网上安装 Python 包。项目**不上传** Python、`windows-capture`、numpy、opencv 这些大依赖；安装后它们落在项目的 `local\third_party\py-windows-capture`，已被 `.gitignore` 排除，不会进 Git。

在仓库根目录的 PowerShell 里安装（如果 `local\third_party\py-windows-capture` 已经存在，就跳过安装）：

```powershell
$py = (py -3 -c "import sys; print(sys.executable)")
& $py -m pip install --target local\third_party\py-windows-capture -r local\eyes\requirements-capture.txt
```

如果系统没有 `py` 命令，就把第一行换成 Python 解释器的完整路径，例如：

```powershell
$py = "<你的 Python 路径>\python.exe"
```

然后让陪玩程序找到这个 Python：

```powershell
$env:COPLAY_PYTHON = $py
node local\app.mjs
```

- `$env:COPLAY_PYTHON` 只在当前 PowerShell 窗口有效。想以后双击 `启动陪玩.cmd` 也自动找到，需要把 `COPLAY_PYTHON` 加到 Windows 的用户环境变量，值填 `python.exe` 的完整路径，然后新开窗口再启动。
- 如果本机装了 DSH，程序也会尝试用它自带的 Python；已经装过组件时不用重复安装。
- **要用普通桌面权限启动**。在 DSH 等工具的受限终端子进程里，Windows 会拒绝按窗口捕获并报 `GraphicsCaptureItem` 转换失败；这不是系统隐私权限被关。
- 安装组件时联网下载；装好后截图不需要联网。本项目的截图不做 OCR（从图片识字），抓不到会明确报错，不会退回识字。

## 开发与测试

```powershell
npm run test:local
```

也可以直接跑每个 `node local/test/*.test.mjs` 文件。测试不启动真实游戏、不调用真实 Aru。

目录：

- `local/core/`：事件去重、累计触发、已读/叫醒游标、世界书、设置
- `local/aru/`：Aru Host 发送凭据的加密提交
- `local/mcp/`：MCP 工具定义与 Streamable HTTP 服务
- `local/adapters/renpy.mjs`：Ren'Py 桥
- `local/adapters/unity-month/`：月华的 BepInEx 只读观察插件
- `local/adapters/rpg-maker-mv.mjs` + `rpg-maker-mv-bridge.js`：第二部的 RPG Maker MV 只读桥
- `local/adapters/re-engine-aa456/`：未完成；目前只有逆裁4的只读 Lua 桥
- `local/adapters/event-tailer.mjs`：读取桥写出的本地 JSONL
- `local/eyes/`：按需窗口截图
- `local/eyes/wgc_capture.py`：可选的 Windows Graphics Capture 窗口抓取；依赖见 `local/eyes/requirements-capture.txt`，Python 路径可用 `COPLAY_PYTHON` 指定
- `local/public/`：电脑聊天窗界面
- `local/tools/install-renpy.mjs`：Ren'Py 桥的安装和卸载
- `docs/adding-games.md`：以后给新游戏加兼容的判断顺序
- `docs/re-engine-aa456.md`：逆裁456目前做到哪、哪些还没做和手动安装步骤
- 原有的 `door/`、`eyes/`、`solo/`、`lab/` 是 Coplay 上游的网页版代码，保留作来源对照，不是本地方案依赖。

## 许可

本项目沿用 Coplay 的 MIT 许可，原项目版权与致谢见 [CREDITS.md](CREDITS.md)。依赖的 BepInEx 5 为 MIT；各游戏本身及其商标、素材、存档归各自权利人，游戏内文本只在本机读取，不改写、不再分发。
