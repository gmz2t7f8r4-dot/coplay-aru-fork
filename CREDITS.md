# 致谢与第三方来源

本仓库名为 **Coplay Aru Fork**，是 [CabowithKai/coplay](https://github.com/CabowithKai/coplay) 的二次修改版。下面先列原项目；二次修改新增的 Aru 本地陪玩部分见仓库 README 开头的说明。

## Coplay

本项目从 [CabowithKai/coplay](https://github.com/CabowithKai/coplay) 的 MIT 许可代码继续改造。
上游的网页陪玩代码保留在 `door/`、`eyes/`、`solo/`、`lab/` 中，供对照和追溯；本地的 MCP、Aru 唤醒、电脑聊天窗和游戏读取桥是新增的。

- 原作者：CabowithKai
- 许可：MIT（完整许可见仓库根目录的 `LICENSE`）
- 我们保留原版权声明，没有把上游代码说成自己的。

## BepInEx

《月华辉映之刻》的只读 Unity 观察插件由本项目编写，但它作为插件运行时依赖
[BepInEx 5](https://github.com/BepInEx/BepInEx) 5.4.23.6（MIT）。
仓库不提交它的可执行文件；使用说明会指向官方发布页，由使用者自行安装。

## Ren'Py

Ren'Py 读取桥只使用游戏自带 Ren'Py 的公开回调与正常脚本加载机制，不包含 Ren'Py 引擎源码。

## REFramework

《逆转裁判456 王泥喜精选集》的逆裁4读取桥使用 [praydog/REFramework](https://github.com/praydog/REFramework)（MIT 许可）的 DD2 build 作为脚本加载器；本次实测版本为 v1.5.9.1。仓库只包含我们写的 Lua 读取脚本，不转载 REFramework 的二进制程序。

## 没有收录的东西

- 没有收录或调用 RenpyThief 的代码、DLL、注入器或翻译文件。它只是玩家可自行运行的翻译工具，本项目不依赖它。
- 没有收录游戏本体的素材、剧本、字体或存档。
- 没有收录任何个人配置、口令、局域网地址或本机路径。
