import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { installRenpyBridge, uninstallRenpyBridge } from '../adapters/renpy.mjs';

const args = process.argv.slice(2);
const action = args[0];
const gameDir = args[1];
if (!['install', 'remove'].includes(action) || !gameDir) {
  console.error('用法：node local/tools/install-renpy.mjs install|remove <Ren\'Py 游戏根目录>');
  process.exit(1);
}

try {
  if (action === 'install') {
    const stateDir = process.env.COPLAY_LOCAL_STATE
      || fileURLToPath(new URL('../state', import.meta.url));
    const eventFile = process.env.COPLAY_GAME_EVENTS || join(stateDir, 'game-events.jsonl');
    const result = await installRenpyBridge({ gameDir, eventFile });
    console.log(result.changed ? '读取桥已装好。' : '读取桥已经是最新的，不用重装。');
    console.log('下次启动游戏就会生效；不玩时可运行同一条命令把 install 换成 remove 撤掉。');
  } else {
    const result = await uninstallRenpyBridge({ gameDir });
    console.log(result.existed ? '读取桥已撤掉。' : '这个游戏里没有找到我们的读取桥。');
  }
} catch (error) {
  console.error(error?.message || String(error));
  process.exit(1);
}
