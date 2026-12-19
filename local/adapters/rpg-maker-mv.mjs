import { access, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const RPGMAKER_SCRIPT = 'zz_coplay_bridge.js';
export const RPGMAKER_TAG = '    <script type="text/javascript" src="js/' + RPGMAKER_SCRIPT + '"></script>';

const TEMPLATE = fileURLToPath(new URL('./rpg-maker-mv-bridge.js', import.meta.url));

export async function buildRpgMakerBridge(eventFile) {
  const template = await readFile(TEMPLATE, 'utf8');
  return template.replace("'__COPLAY_EVENT_FILE__'", JSON.stringify(String(eventFile)));
}

export async function installRpgMakerBridge({ gameDir, eventFile }) {
  const www = join(gameDir, 'www');
  const indexPath = join(www, 'index.html');
  try {
    await access(join(www, 'js', 'rpg_core.js'));
    await access(indexPath);
  } catch {
    throw new Error('这个目录不像 RPG Maker MV 游戏根目录（没找到 www/js/rpg_core.js）。');
  }
  const html = await readFile(indexPath, 'utf8');
  if (html.includes(RPGMAKER_SCRIPT)) {
    await writeFile(join(www, 'js', RPGMAKER_SCRIPT), await buildRpgMakerBridge(eventFile), 'utf8');
    return { indexPath, scriptPath: join(www, 'js', RPGMAKER_SCRIPT), changed: false };
  }
  if (!/<\/body>/i.test(html)) throw new Error('index.html 里没有 </body>，我不乱改它。');
  const next = html.replace(/<\/body>/i, RPGMAKER_TAG + '\n</body>');
  await writeFile(indexPath, next, 'utf8');
  await writeFile(join(www, 'js', RPGMAKER_SCRIPT), await buildRpgMakerBridge(eventFile), 'utf8');
  return { indexPath, scriptPath: join(www, 'js', RPGMAKER_SCRIPT), changed: true };
}

export async function uninstallRpgMakerBridge({ gameDir }) {
  const www = join(gameDir, 'www');
  const indexPath = join(www, 'index.html');
  let existed = true;
  try { await access(join(www, 'js', RPGMAKER_SCRIPT)); } catch { existed = false; }
  await rm(join(www, 'js', RPGMAKER_SCRIPT), { force: true });
  try {
    const html = await readFile(indexPath, 'utf8');
    const next = html.split(RPGMAKER_TAG + '\n').join('').split(RPGMAKER_TAG).join('');
    if (next !== html) await writeFile(indexPath, next, 'utf8');
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }
  return { existed };
}
