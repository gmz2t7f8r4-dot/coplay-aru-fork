import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { installRpgMakerBridge, uninstallRpgMakerBridge } from '../adapters/rpg-maker-mv.mjs';

const args = process.argv.slice(2);
const action = args[0];
const gameDir = args[1];
if (!['install', 'remove'].includes(action) || !gameDir) {
  console.error('用法：node local/tools/install-rpg-maker.mjs install|remove "<RPG Maker MV 游戏根目录>"');
  process.exit(1);
}

try {
  if (action === 'install') {
    const stateDir = process.env.COPLAY_LOCAL_STATE
      || fileURLToPath(new URL('../state', import.meta.url));
    const eventFile = process.env.COPLAY_GAME_EVENTS || join(stateDir, 'game-events.jsonl');
    const result = await installRpgMakerBridge({ gameDir, eventFile });
    console.log(result.changed ? '读取桥已装好，重开游戏生效。' : '读取桥已更新。');
    console.log('只会改 www/index.html 加一行脚本引用，并新增 www/js/' + 'zz_coplay_bridge.js' + '；remove 可撤销。');
  } else {
    const result = await uninstallRpgMakerBridge({ gameDir });
    console.log(result.existed ? '读取桥已撤掉，重开游戏恢复原样。' : '这个游戏里没有找到我们的读取桥。');
  }
} catch (error) {
  console.error(error?.message || String(error));
  process.exit(1);
}
