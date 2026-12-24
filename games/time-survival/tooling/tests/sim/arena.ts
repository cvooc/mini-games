import { createBuiltinContent, type SimContent } from '../../../cocos/time-survival/assets/scripts/core/sim/index';
import type { MapDef } from '../../../cocos/time-survival/assets/scripts/core/sim/content';

/** Clone the built-in content and replace its S01 map with a small synthetic arena.
 * Synthetic arenas are bounded unless explicitly marked infinite; streaming scenery is opt-in
 * (infinite: true with streamingDecor/streamMarginPx) so geometry tests observe only authored fixtures. */
export function arenaContent(map: Partial<MapDef> = {}): SimContent {
  const c = createBuiltinContent();
  const base = c.maps.M01;
  if (!base) throw new Error('builtin M01 missing');
  const infinite = map.infinite === true;
  const streamingDecor = map.streamingDecor;
  const merged: MapDef = {
    ...base,
    id: 'M01',
    name: 'Test Arena',
    width: map.width ?? 1000,
    height: map.height ?? 1000,
    spawnX: map.spawnX ?? 100,
    spawnY: map.spawnY ?? 100,
    obstacles: map.obstacles ?? [],
    infinite,
    walkableRects: map.walkableRects,
    blockedRects: map.blockedRects,
    collisionModel: map.collisionModel,
    camera: map.camera,
    themeTokens: map.themeTokens,
    source: 'builtin',
  };
  if (streamingDecor !== undefined) merged.streamingDecor = streamingDecor; else delete merged.streamingDecor;
  c.maps.M01 = merged;
  return c;
}
