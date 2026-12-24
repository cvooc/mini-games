/** Graphics system facade (docs/20): injected atlas, pure determinism, nearest-neighbour drawing and docs/21 feedback. No platform globals or RNG. */
import { parseAtlasIndex, createSpriteStore, validateAtlasTexture, type AtlasIndex, type SpriteStore } from './atlas';
import type { AnomalyEvent } from './fallback';
import { GraphicsError, type Ctx2D, type GfxImage, type PixelBridge, type StageSettings } from './contract';
import { HitFeedbackManager } from './pixelfx/adapter';
import type { DrawSpriteOptions, DrawSpriteResult, SpriteDeformation } from './sprites';
import { drawSprite as drawSpriteRaw } from './sprites';
import { SKIN01, type ThemeTokens } from './theme/skin01';
import { DEFAULT_VISUAL_REGISTRY, type VisualBinding, type VisualRegistry } from './registry';
import { iconQueryIdFor } from './icons';

export interface GraphicsSystemOptions {
  /** Parsed runtime index JSON (compact {schemaVersion,tileSize,texture,width,height,sprites}). */
  readonly index: unknown;
  readonly image: GfxImage;
  readonly theme?: ThemeTokens;
  readonly settings?: StageSettings;
  readonly bridge?: PixelBridge | null;
  readonly tilePixels?: ((queryId: string) => Uint8ClampedArray | null) | null;
  readonly onAnomaly?: (event: AnomalyEvent) => void;
  readonly registry?: VisualRegistry;
}
export type DrawSpriteCallOptions = Omit<DrawSpriteOptions, 'store' | 'image' | 'queryId' | 'x' | 'y' | 'scale' | 'theme'> & { readonly theme?: ThemeTokens };
export type DrawVisualCallOptions = Omit<DrawSpriteCallOptions, 'scale' | 'anchor'> & { readonly scale?: number; readonly anchor?: 'foot' | 'center' | 'top-left' };
export type DrawQueryIdCallOptions = DrawVisualCallOptions;
export type DrawIconCallOptions = DrawVisualCallOptions;

export class GraphicsSystem {
  readonly ready = true as const;
  readonly index: AtlasIndex;
  readonly image: GfxImage;
  readonly theme: ThemeTokens;
  readonly store: SpriteStore;
  readonly registry: VisualRegistry;
  readonly feedback: HitFeedbackManager;
  private readonly onAnomaly: ((event: AnomalyEvent) => void) | undefined;
  constructor(options: GraphicsSystemOptions) {
    if (!options || typeof options !== 'object') throw new GraphicsError('CONFIG_ERROR', 'createGraphicsSystem requires { index, image }');
    this.index = parseAtlasIndex(options.index);
    this.image = options.image;
    validateAtlasTexture(options.image, this.index);
    this.theme = options.theme ?? SKIN01;
    this.registry = options.registry ?? DEFAULT_VISUAL_REGISTRY;
    this.store = createSpriteStore(this.index);
    this.onAnomaly = options.onAnomaly;
    this.feedback = new HitFeedbackManager({ theme: this.theme, settings: options.settings, bridge: options.bridge, atlas: this.index, tilePixels: options.tilePixels ?? null });
  }
  /** Missing referenced ids (a single missing query_id is drawn as a neutral silhouette + visible anomaly hint). */
  missingRequired(): string[] { return this.registry.missingIn(this.store); }
  drawSprite(ctx: Ctx2D, queryId: string, x: number, y: number, scale: number, opts: DrawSpriteCallOptions = {}): DrawSpriteResult {
    const { theme, onAnomaly, ...rest } = opts;
    return drawSpriteRaw(ctx, { ...rest, store: this.store, image: this.image, queryId, x, y, scale, theme: theme ?? this.theme, onAnomaly: onAnomaly ?? this.onAnomaly });
  }
  resolveVisual(key: string): VisualBinding | null { return this.registry.resolve(key); }
  resolveChest(kind: string, opened: boolean): VisualBinding | null { return this.registry.resolveChest(kind, opened); }
  drawVisual(ctx: Ctx2D, key: string, x: number, y: number, opts: DrawVisualCallOptions = {}): DrawSpriteResult {
    const binding = this.registry.resolve(key);
    if (!binding) throw new GraphicsError('CONFIG_ERROR', 'unknown visual key ' + key);
    const { scale, anchor, ...rest } = opts;
    return this.drawSprite(ctx, binding.queryId, x, y, scale ?? binding.scale, { ...rest, anchor: anchor ?? binding.anchor });
  }
  /**
   * Draw any atlas-backed query_id. A registered binding supplies the default scale/anchor;
   * an unknown query_id still draws (scale 3, center) and follows the normal missing-sprite
   * neutral silhouette + anomaly path instead of throwing CONFIG_ERROR.
   */
  drawQueryId(ctx: Ctx2D, queryId: string, x: number, y: number, opts: DrawQueryIdCallOptions = {}): DrawSpriteResult {
    const binding = this.registry.resolve(queryId);
    const { scale, anchor, ...rest } = opts;
    return this.drawSprite(ctx, queryId, x, y, scale ?? binding?.scale ?? 3, { ...rest, anchor: anchor ?? binding?.anchor ?? 'center' });
  }
  /** Draw a UI/content icon by any ID accepted by iconQueryIdFor (config ID, alias or query_id). */
  drawIcon(ctx: Ctx2D, iconId: string, x: number, y: number, opts: DrawIconCallOptions = {}): DrawSpriteResult {
    const queryId = iconQueryIdFor(iconId) ?? this.registry.resolve(iconId)?.queryId ?? null;
    if (!queryId) throw new GraphicsError('CONFIG_ERROR', 'unknown icon ' + iconId);
    return this.drawQueryId(ctx, queryId, x, y, opts);
  }
  /** Draw a feedback-managed target: base sprite with squash/pulse deformation, then white silhouette flash if the optional bridge is ready. */
  drawTarget(ctx: Ctx2D, targetKey: string, queryId: string, x: number, y: number, opts: DrawSpriteCallOptions & { readonly scale: number }): DrawSpriteResult & { readonly flashed: boolean } {
    const deform: SpriteDeformation = this.feedback.applyToDeformation(targetKey, this.feedback.tick, opts.deformation);
    const result = this.drawSprite(ctx, queryId, x, y, opts.scale, { ...opts, deformation: deform });
    let flashed = false;
    if (!result.fallback) flashed = this.feedback.flashOverlay(ctx, targetKey, queryId, x, y, { scale: opts.scale, anchor: opts.anchor ?? 'foot', flipX: opts.flipX, deformation: deform });
    return { ...result, flashed };
  }
  get settings(): Readonly<StageSettings> { return this.feedback.getSettings(); }
  setSettings(patch: Partial<StageSettings>): void { this.feedback.setSettings(patch); }
  reset(): void { this.feedback.reset(); }
}
export function createGraphicsSystem(options: GraphicsSystemOptions): GraphicsSystem { return new GraphicsSystem(options); }