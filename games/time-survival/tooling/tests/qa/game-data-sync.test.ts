/** 独立 QA：Cocos 应用的打包数据必须与当前 config 真源逐键同值，避免旧快照让新 parser 收不到变化。 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
const root = resolve(__dirname, '../../..');
it('data/gameData.ts 中 GAME_DATA 与 config/*.json 逐项同值（武器、被动、敌人、英雄、关卡、地图、物品、升级、成就、成长）', () => {
  const source = readFileSync(resolve(root, 'cocos/time-survival/assets/scripts/data/gameData.ts'), 'utf8');
  const match = source.match(/=\s*(\{[\s\S]*\});?\s*$/);
  expect(match, 'gameData.ts 导出格式应可解析为 JSON 对象').not.toBeNull();
  const bundled = JSON.parse(match![1]);
  const keys = ['weapons', 'passives', 'enemies', 'heroes', 'stages', 'maps', 'items', 'upgrades', 'achievements', 'progression'];
  for (const key of keys) {
    const raw = JSON.parse(readFileSync(resolve(root, `config/${key}.json`), 'utf8'));
    expect(bundled[key], `打包快照 ${key} 与 config/${key}.json 不同，应重新运行 build:data`).toEqual(raw);
  }
});
