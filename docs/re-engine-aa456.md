# 《逆转裁判456 王泥喜精选集》读取桥：未完成状态说明

**这份兼容目前没做完。** 只完成了逆裁4（Apollo Justice）对白的部分读取，并在实机上验证了自动叫醒和回信。逆裁5、逆裁6、法庭记录/证据栏、普通文字选项都还不能用。

## 已实机验证（只有逆裁4）

- 从 REFramework Lua 钩子读取 `app.gs4.MsgWndTextGS4.nowTextStr`，得到游戏当前显示的中文原文；实测读到 13 条，包含换行。
- 说话人用 `app.gs4.MessageWindowGUI.getNameId()` 查 `MessageWindowGUI.NameTbl[id]`。实测“雅香”“霧人”“亜内”等名字正确；逆裁4的王泥喜在表里是日文读音 **おどろき**。AI 客户端看得懂日文，这次回复里也正确认成了“王泥喜”。
- 注意：`MessageWindowGUI.mpNameTag` 不是可靠来源；测试里它在不同说话人时仍是旧日文“ナルホド”。正式脚本没有使用它。
- 正文变化时写一行 JSONL 到 REFramework 的 `data` 目录（`coplay_aa456_events.jsonl`），`source` 为 `reengine`。陪玩服务通过 `local/state/extra-event-files.json` 里的额外路径读取它；原有 Ren'Py/Unity/RPG Maker 事件文件不受影响。
- 自动叫醒和 Aru 回信已在逆裁4实机上走通一次。

## 还没写 / 还没测

- **逆裁5、逆裁6没做。** 类型清单里看到它们各有不同的类（`app.gs5.uScriptPlayer` / `app.gs6.uScriptPlayer`、`uMsgWndGUI` 等），但没有验证过从哪个字段取当前台词/名字，也没有实机进入那两作测试。
- **证据栏 / 法庭记录没接。** 实测打开了逆裁4的法庭记录（律师徽章等物品界面），`app.gs4.ChoiceGUIGS4.setChoice` 没有触发，所以那个钩子不能当证据选择读取。尚未实现证据列表、当前选中物品或“出示证据”的回传。
- **普通文字选项没实测。** 逆裁系列多用证言/证据选择，极少普通选项；`ChoiceGUIGS4` 的去重和结果没有实机证据。
- **没写安装/卸载脚本。** 目前是手动安装 REFramework，手动把 Lua 放进 `reframework/autorun/`，再手动写 `local/state/extra-event-files.json`。
- **屏幕可见文字与成就读取未接。** 逆裁456 有成就，但目前只读逆裁4对白；成就工具和状态心跳的通用核心有了，还没写进这个 Lua 桥。

## 当前手动安装方式（仅逆裁4）

1. 使用 [praydog/REFramework](https://github.com/praydog/REFramework) 的官方 **DD2 build**（本次测试版本 v1.5.9.1，MIT 许可）。按它的说明把 `dinput8.dll` 与 `reframework/` 目录放到游戏根目录；项目不转载该框架的二进制文件。
2. 把 `local/adapters/re-engine-aa456/coplay_aa456.lua` 复制到 `<游戏目录>/reframework/autorun/coplay_aa456.lua`。
3. 在 `<项目>/local/state/extra-event-files.json` 写入一个 JSON 数组，里面放 `<游戏目录>/reframework/data/coplay_aa456_events.jsonl` 的绝对路径（正斜杠或转义后的反斜杠都行）。这个文件只属于本机，不入 Git。
4. 重启陪玩服务，再正常启动游戏进入逆裁4。事件会写到游戏目录下 `reframework/data/coplay_aa456_events.jsonl`。
5. 停用或卸载时，删除新增的 Lua 脚本和 `extra-event-files.json`；卸掉 REFramework 则删除这次新增的 `dinput8.dll`、`reframework/` 等文件。不要动游戏原来的存档和 pak。

这套读取只读游戏已显示的文字，不模拟按键、不读截图识字、不修改存档、不依赖翻译工具。只有以普通桌面权限启动陪玩服务时，截图才继续走窗口级捕获；这和读取桥无关。
