using System;
using System.Collections.Generic;
using TimeSurvival.Core;
using UnityEngine;
using UnityEngine.Rendering;

namespace TimeSurvival.Runtime
{
    /// <summary>
    /// Storybook ink-and-watercolor 3D Pop-up Papercraft world renderer:
    /// - Wide 45-degree portrait miniature camera (FOV=32°, H=26, B=26)
    /// - Clean SINGLE-SHEET upright 0° paper-cut standees (zero double-backing shadow ghosting!)
    /// - Multi-directional sprites:
    ///     * Hero C01: front / back / side / side_walk (8Hz alternation) / attack / hit
    ///     * Core enemies E01-E04: front / back / side (+ fallback for other enemies)
    /// - True infinite 2D sparse random scenery grid (buildings, slotted-cross trees, fences,
    ///   lantern posts, stone lanterns, bushes & mushrooms scattered organically in ALL directions)
    /// - Calm moonlit night lighting (1 directional key, 0 PointLights) + soft amber ground decals
    /// - Vivid illustrated W01/WE01 paper-cut fan sweep VFX aligned with player move direction
    /// - Shared pooled materials & preallocated scratch collections for 60+ FPS WebGL
    /// Zero colliders anywhere (WebGL Physics-stripped safe).
    /// </summary>
    public sealed class PopupBookWorldView : MonoBehaviour
    {
        private const float WorldScale = 1f / GameCatalog.SimUnitsPerMeter; // 100 sim units = 1.0 Unity unit = 1.0m
        private const float GroundHalfSize = 48f; // 96m x 96m
        private const float GroundTiles = 15f;    // broad calm painterly watercolor washes
        private const float PropCellSize = 6.2f;  // 6.2m 2D infinite sparse chunk cell
        private const int MaxDamageTexts = 48;
        private const int MaxConfetti = 72;

        public readonly DioramaDebugConfig DebugCfg = new DioramaDebugConfig();
        private Light _sunLight;

        private Camera _cam;
        private Transform _worldRoot;
        private MeshRenderer _groundRenderer;
        private Material _groundMat;
        private Material _standeeMat;
        private Material _unlitSpriteMat;
        private Shader _spriteShader;
        private Sprite _circleSprite;
        private Sprite _softGlowSprite;
        private Sprite _quadSprite;
        private Sprite _crescentSprite;
        private Sprite _sugarFrostSprite;
        private Sprite _warmHearthSprite;
        private Sprite _fireRingSprite;
        private Sprite _warnRingSprite;
        private Sprite _glueTrailSprite;
        private Font _dmgFont;
        private float _simVisualTime;
        private float _zoneMoteTimer;

        private readonly Dictionary<string, Sprite> _spriteCache = new Dictionary<string, Sprite>();

        // Preallocated scratch collections (zero per-frame GC in Sync)
        private readonly HashSet<int> _scratchAliveIds = new HashSet<int>();
        private readonly List<int> _scratchRemoveIds = new List<int>();
        private readonly HashSet<string> _scratchWantedKeys = new HashSet<string>();
        private readonly List<string> _scratchRemoveKeys = new List<string>();

        // Hero upright single-sheet standee
        private Transform _heroRoot;
        private Transform _heroTurnPivot;
        private SpriteRenderer _heroSr;
        private SpriteRenderer _heroShadow;
        private SpriteRenderer _hearthAuraSr;
        private GameObject _heroHpBarGo;
        private Transform _heroHpFillTr;
        private Vec2 _lastHeroDir = new Vec2(0f, -1f);
        private bool _heroLastFacingLeft;
        private float _heroFlipSqueeze;

        public Sprite CircleSprite => _circleSprite;
        public Sprite JoyRingSprite { get; private set; }
        public Sprite JoyThumbSprite { get; private set; }

        private sealed class StandeeObj
        {
            public GameObject Go;
            public Transform TurnPivot;
            public SpriteRenderer Sr;
            public SpriteRenderer CrossSr;
            public SpriteRenderer Shadow;
            public GameObject HpBarGo;
            public Transform HpFillTr;
            public bool LastFacingLeft;
            public float FlipSqueeze;
        }

        private readonly Dictionary<int, StandeeObj> _enemyViews = new Dictionary<int, StandeeObj>();
        private readonly Stack<StandeeObj> _enemyPool = new Stack<StandeeObj>();

        private readonly Dictionary<int, StandeeObj> _pickupViews = new Dictionary<int, StandeeObj>();
        private readonly Stack<StandeeObj> _pickupPool = new Stack<StandeeObj>();

        private sealed class ProjObj
        {
            public GameObject Go;
            public SpriteRenderer Sr;
            public SpriteRenderer CrossSr;
        }
        private readonly Dictionary<int, ProjObj> _projViews = new Dictionary<int, ProjObj>();
        private readonly Stack<ProjObj> _projPool = new Stack<ProjObj>();

        private readonly Dictionary<int, SpriteRenderer> _zoneViews = new Dictionary<int, SpriteRenderer>();
        private readonly Stack<SpriteRenderer> _zonePool = new Stack<SpriteRenderer>();

        private sealed class SceneryPropObj
        {
            public GameObject Go;
            public Transform HingePivot;
            public Transform VisualHolder;
            public float BaseScale;
            public float BaseHeight;
            public float FoldAngleDeg;
            public float FoldVel;
        }
        private readonly Dictionary<string, SceneryPropObj> _activeProps = new Dictionary<string, SceneryPropObj>();

        private sealed class FloatingText
        {
            public GameObject Go;
            public TextMesh Tm;
            public float Life;
            public float MaxLife;
            public Vector3 Vel;
        }
        private readonly List<FloatingText> _activeTexts = new List<FloatingText>();
        private readonly Stack<FloatingText> _textPool = new Stack<FloatingText>();

        private sealed class ConfettiPiece
        {
            public GameObject Go;
            public SpriteRenderer Sr;
            public float Life;
            public float MaxLife;
            public Vector3 Vel;
            public float Spin;
        }
        private readonly List<ConfettiPiece> _activeConfetti = new List<ConfettiPiece>();
        private readonly Stack<ConfettiPiece> _confettiPool = new Stack<ConfettiPiece>();

        private sealed class SlashVfx
        {
            public GameObject Go;
            public SpriteRenderer Sr;
            public SpriteRenderer GlowSr;
            public float Life;
            public float MaxLife;
            public float StartScale;
            public float EndScale;
            public float BaseYawDeg;
            public float SweepDeg;
            public Color BaseColor;
            public bool IsFanSweep;
        }
        private readonly List<SlashVfx> _activeSlashes = new List<SlashVfx>();
        private readonly Stack<SlashVfx> _slashPool = new Stack<SlashVfx>();

        // Settings & Juice
        private bool _reducedMotion;
        private int _qualityTier;
        private float _shakeTimer;
        private float _shakeAmp;
        private string _activeStageId = "M01";
        private Color _stageGlowColor = WarmLanternDecal;

        private static readonly Color CalmMoonShadowLeak = new Color(0.17f, 0.24f, 0.48f, 1f);
        private static readonly Color WarmLanternDecal = new Color(1.00f, 0.72f, 0.30f, 0.32f);
        private static readonly Color HeroGlowDecal = new Color(1.00f, 0.76f, 0.38f, 0.22f);
        private static readonly Color[] ConfettiColors =
        {
            new Color(0.92f, 0.28f, 0.22f, 1f),
            new Color(1.00f, 0.82f, 0.30f, 1f),
            new Color(0.18f, 0.62f, 0.54f, 1f),
            new Color(1.00f, 0.94f, 0.82f, 1f),
        };

        private static readonly string[] BuildingSprites =
        {
            "Art/Stage/prop_01", // courtyard house
            "Art/Stage/prop_02", // two-tier pagoda pavilion
            "Art/Stage/prop_03", // paifang archway
            "Art/Stage/prop_04", // night market stall
            "Art/Stage/prop_05", // moon gate garden wall
        };

        public int ActivePropCount => _activeProps.Count;
        public int ActiveVfxCount => _activeConfetti.Count + _activeSlashes.Count + _activeTexts.Count;

        public void Initialize()
        {
            _cam = Camera.main;
            var lights = FindObjectsOfType<Light>();
            for (int i = 0; i < lights.Length; i++)
                if (lights[i].type == LightType.Directional) { _sunLight = lights[i]; break; }

            if (_cam != null)
            {
                _cam.fieldOfView = DebugCfg.cameraFov;
                _cam.farClipPlane = 180f;
                _cam.transform.rotation = Quaternion.Euler(DebugCfg.cameraTiltDeg, 0f, 0f);
            }

            _spriteShader = Shader.Find("Sprites/Default");
            _unlitSpriteMat = new Material(_spriteShader);
            _circleSprite = CreateProceduralCircleSprite(64);
            _softGlowSprite = CreateSoftGlowSprite(64);
            _quadSprite = CreateProceduralQuadSprite(16);
            _crescentSprite = CreateCrescentArcSprite(64);
            _sugarFrostSprite = CreateSugarFrostSprite(128);
            _warmHearthSprite = CreateWarmHearthSprite(128);
            _fireRingSprite = CreateFireRingSprite(128);
            _warnRingSprite = CreateWarnRingSprite(128);
            _glueTrailSprite = CreateGlueTrailSprite(128);
            JoyRingSprite = CreateJoyRingSprite(128);
            JoyThumbSprite = CreateJoyThumbSprite(96);
            _dmgFont = Resources.Load<Font>("Fonts/GameFont");

            BuildPapercraftMaterials();
            ConfigureLightingAndAtmosphere();

            _worldRoot = new GameObject("PopupBookWorld").transform;
            _worldRoot.SetParent(transform, false);

            CreateGroundPlane();
            CreateHeroStandee();
            ApplyStageTheme("M01");
            ApplyDebugConfig();
        }

        public void ApplyDebugConfig()
        {
            float tiltRad = DebugCfg.cameraTiltDeg * Mathf.Deg2Rad;
            if (_cam != null)
            {
                _cam.fieldOfView = DebugCfg.cameraFov;
                _cam.transform.rotation = Quaternion.Euler(DebugCfg.cameraTiltDeg, 0f, 0f);
                var tilt = _cam.GetComponent<TiltShiftMiniatureEffect>();
                if (tilt != null && !_reducedMotion && _qualityTier < 2)
                {
                    tilt.BlurRadius = DebugCfg.tiltShiftBlur;
                    tilt.FocusBand = DebugCfg.tiltShiftFocusBand;
                }
            }
            if (_sunLight != null) _sunLight.intensity = DebugCfg.lightIntensity;
            if (_heroHpBarGo != null) _heroHpBarGo.transform.localRotation = Quaternion.Euler(DebugCfg.cameraTiltDeg, 0f, 0f);

            // Live-rescale all active scenery props (meters)
            foreach (var kv in _activeProps)
            {
                var p = kv.Value;
                if (p.VisualHolder == null) continue;
                float sc = p.BaseScale * DebugCfg.propScale;
                p.VisualHolder.localScale = new Vector3(sc, sc, 1f);
                p.VisualHolder.localPosition = new Vector3(0f, p.BaseHeight * DebugCfg.propScale * 0.5f - 0.04f, 0f);
            }
            foreach (var kv in _enemyViews)
            {
                if (kv.Value.HpBarGo != null)
                    kv.Value.HpBarGo.transform.localRotation = Quaternion.Euler(DebugCfg.cameraTiltDeg, 0f, 0f);
            }
            // Also keep camera snapped cleanly if on Home
            if (_cam != null && _heroRoot != null && !_heroRoot.gameObject.activeSelf)
            {
                float h = DebugCfg.cameraDistanceM * Mathf.Sin(tiltRad);
                float b = DebugCfg.cameraDistanceM * Mathf.Cos(tiltRad);
                _cam.transform.position = new Vector3(0f, h, -b + DebugCfg.cameraOffsetZM);
            }
        }

        private void BuildPapercraftMaterials()
        {
            var resPaper = Resources.Load<Material>("Materials/PaperCutLit");
            if (resPaper != null) _standeeMat = new Material(resPaper);
            else
            {
                var sh = Resources.Load<Shader>("Shaders/PaperCutLit") ?? Shader.Find("TimeSurvival/PaperCutLit") ?? _spriteShader;
                _standeeMat = new Material(sh);
            }
            if (_standeeMat.HasProperty("_ShadowLeak")) _standeeMat.SetColor("_ShadowLeak", CalmMoonShadowLeak);
            if (_standeeMat.HasProperty("_Wrap")) _standeeMat.SetFloat("_Wrap", 0.42f);
        }

        private void ConfigureLightingAndAtmosphere()
        {
            QualitySettings.pixelLightCount = 1;
            QualitySettings.shadows = ShadowQuality.All;
            QualitySettings.shadowResolution = ShadowResolution.Medium;
            QualitySettings.shadowDistance = 58f;

            RenderSettings.ambientMode = AmbientMode.Trilight;
            RenderSettings.ambientSkyColor = new Color(0.36f, 0.43f, 0.60f, 1f);
            RenderSettings.ambientEquatorColor = new Color(0.28f, 0.34f, 0.49f, 1f);
            RenderSettings.ambientGroundColor = new Color(0.20f, 0.25f, 0.38f, 1f);

            RenderSettings.fog = true;
            RenderSettings.fogMode = FogMode.Linear;
            RenderSettings.fogStartDistance = 38f;
            RenderSettings.fogEndDistance = 82f;
            RenderSettings.fogColor = new Color(0.075f, 0.125f, 0.259f, 1f);
        }

        public void SetSettings(bool reducedMotion, int qualityTier)
        {
            _reducedMotion = reducedMotion;
            _qualityTier = Mathf.Clamp(qualityTier, 0, 2);
            QualitySettings.shadows = _qualityTier >= 2 ? ShadowQuality.HardOnly : ShadowQuality.All;
            if (_cam != null)
            {
                var tilt = _cam.GetComponent<TiltShiftMiniatureEffect>();
                if (tilt != null) tilt.ApplyQuality(_qualityTier, _reducedMotion);
            }
        }

        public void ApplyStageTheme(string stageId)
        {
            string newId = string.IsNullOrEmpty(stageId) ? "M01" : stageId;
            bool changed = _activeStageId != newId;
            _activeStageId = newId;

            if (changed)
            {
                foreach (var kv in _activeProps) Destroy(kv.Value.Go);
                _activeProps.Clear();
            }

            if (_groundMat == null) return;

            var floorTex = Resources.Load<Texture2D>($"Art/Stage/floor_{_activeStageId.ToLower()}")
                           ?? Resources.Load<Texture2D>("Art/Stage/floor_m01");
            if (floorTex != null)
            {
                floorTex.wrapMode = TextureWrapMode.Repeat;
                _groundMat.mainTexture = floorTex;
                _groundMat.mainTextureScale = new Vector2(GroundTiles, GroundTiles);
            }

            Color floorTint;
            Color fogCol;
            Color sunCol;
            Color skyAmb, eqAmb, grdAmb;
            Color shadowLeak;

            if (_activeStageId == "M02")
            {
                // 年货大集: warm sunset terracotta-amber fairground
                floorTint = new Color(1.00f, 0.96f, 0.90f, 1f);
                fogCol = new Color(0.231f, 0.125f, 0.098f, 1f); // #3B2019
                sunCol = new Color(1.00f, 0.839f, 0.612f, 1f);  // #FFD69C
                skyAmb = new Color(0.56f, 0.38f, 0.28f, 1f);
                eqAmb = new Color(0.45f, 0.28f, 0.20f, 1f);
                grdAmb = new Color(0.30f, 0.18f, 0.14f, 1f);
                shadowLeak = new Color(0.38f, 0.20f, 0.16f, 1f);
                _stageGlowColor = new Color(1.00f, 0.54f, 0.20f, 0.42f);
            }
            else if (_activeStageId == "M03")
            {
                // 团圆小院: frosted snow-jade winter plum courtyard
                floorTint = new Color(0.96f, 1.00f, 0.99f, 1f);
                fogCol = new Color(0.098f, 0.188f, 0.220f, 1f); // #193038
                sunCol = new Color(0.863f, 0.957f, 0.941f, 1f); // #DCF4F0
                skyAmb = new Color(0.44f, 0.56f, 0.60f, 1f);
                eqAmb = new Color(0.34f, 0.44f, 0.48f, 1f);
                grdAmb = new Color(0.24f, 0.32f, 0.36f, 1f);
                shadowLeak = new Color(0.20f, 0.32f, 0.38f, 1f);
                _stageGlowColor = new Color(1.00f, 0.64f, 0.34f, 0.36f);
            }
            else
            {
                // 花灯街: moonlit indigo-slate lantern street
                floorTint = new Color(0.94f, 0.96f, 1.00f, 1f);
                fogCol = new Color(0.075f, 0.125f, 0.259f, 1f); // #132042
                sunCol = new Color(0.784f, 0.859f, 1.00f, 1f);  // #C8DBFF
                skyAmb = new Color(0.36f, 0.43f, 0.60f, 1f);
                eqAmb = new Color(0.28f, 0.34f, 0.49f, 1f);
                grdAmb = new Color(0.20f, 0.25f, 0.38f, 1f);
                shadowLeak = CalmMoonShadowLeak;
                _stageGlowColor = new Color(1.00f, 0.72f, 0.30f, 0.34f);
            }

            _groundMat.color = floorTint;
            RenderSettings.fogColor = fogCol;
            RenderSettings.ambientSkyColor = skyAmb;
            RenderSettings.ambientEquatorColor = eqAmb;
            RenderSettings.ambientGroundColor = grdAmb;
            if (_sunLight != null) _sunLight.color = sunCol;
            if (_standeeMat != null && _standeeMat.HasProperty("_ShadowLeak"))
                _standeeMat.SetColor("_ShadowLeak", shadowLeak);
            if (_cam != null) _cam.backgroundColor = fogCol;
        }

        public void ResetWorld()
        {
            foreach (var kv in _enemyViews) ReleaseStandee(kv.Value, _enemyPool);
            _enemyViews.Clear();

            foreach (var kv in _pickupViews) ReleaseStandee(kv.Value, _pickupPool);
            _pickupViews.Clear();

            foreach (var kv in _projViews) { kv.Value.Go.SetActive(false); _projPool.Push(kv.Value); }
            _projViews.Clear();

            foreach (var kv in _zoneViews) { kv.Value.gameObject.SetActive(false); _zonePool.Push(kv.Value); }
            _zoneViews.Clear();

            foreach (var kv in _activeProps) Destroy(kv.Value.Go);
            _activeProps.Clear();

            foreach (var t in _activeTexts) { t.Go.SetActive(false); _textPool.Push(t); }
            _activeTexts.Clear();

            foreach (var c in _activeConfetti) { c.Go.SetActive(false); _confettiPool.Push(c); }
            _activeConfetti.Clear();

            foreach (var s in _activeSlashes) { s.Go.SetActive(false); _slashPool.Push(s); }
            _activeSlashes.Clear();

            _shakeTimer = 0f;
            _shakeAmp = 0f;
            _simVisualTime = 0f;
            _zoneMoteTimer = 0f;
            _heroFlipSqueeze = 0f;
            _heroLastFacingLeft = false;
            _lastHeroDir = new Vec2(0f, -1f);
            if (_hearthAuraSr != null) _hearthAuraSr.gameObject.SetActive(false);
            if (_heroRoot != null) _heroRoot.position = Vector3.zero;
        }

        public void Sync(RunSimulation sim, float dt)
        {
            if (sim == null)
            {
                if (_heroRoot != null) _heroRoot.gameObject.SetActive(false);
                return;
            }

            _simVisualTime += dt;
            if (_activeStageId != sim.Stage.Id) ApplyStageTheme(sim.Stage.Id);
            if (_heroRoot != null) _heroRoot.gameObject.SetActive(true);

            Vector3 heroPos = ToWorld(sim.PlayerX, sim.PlayerY);
            if (sim.LastMoveDir.LengthSq > 0.01f) _lastHeroDir = sim.LastMoveDir;

            if (_groundRenderer != null)
            {
                _groundRenderer.transform.position = new Vector3(heroPos.x, 0f, heroPos.z);
                const float uvPerUnit = GroundTiles / (GroundHalfSize * 2f);
                _groundMat.mainTextureOffset = new Vector2(heroPos.x * uvPerUnit, heroPos.z * uvPerUnit);
            }

            // Infinite 2D sparse random diorama props in ALL directions
            UpdateSceneryProps2D(heroPos, dt);

            // Clean single-sheet multi-directional hero standee
            UpdateHero(sim, heroPos, dt);

            SyncEnemies(sim, dt);
            SyncPickups(sim);
            SyncProjectiles(sim);
            SyncGroundZones(sim, dt);
            UpdateFloatingTexts(dt);
            UpdateConfetti(dt);
            UpdateSlashes(dt);

            // Snappy 45-degree camera follow (stays responsive even while DebugFreeze is active)
            if (_cam != null)
            {
                Vector3 shakeOffset = Vector3.zero;
                if (_shakeTimer > 0f && !_reducedMotion)
                {
                    _shakeTimer -= dt;
                    float amp = _shakeAmp * Mathf.Clamp01(_shakeTimer / 0.14f);
                    shakeOffset = new Vector3(
                        UnityEngine.Random.Range(-amp, amp),
                        0f,
                        UnityEngine.Random.Range(-amp, amp));
                }
                float tiltRad = DebugCfg.cameraTiltDeg * Mathf.Deg2Rad;
                float camH = DebugCfg.cameraDistanceM * Mathf.Sin(tiltRad);
                float camB = DebugCfg.cameraDistanceM * Mathf.Cos(tiltRad);
                Vector3 targetPos = heroPos + new Vector3(0f, camH, -camB + DebugCfg.cameraOffsetZM) + shakeOffset;
                float camDt = Mathf.Min(Time.unscaledDeltaTime, 0.05f);
                _cam.transform.position = Vector3.Lerp(_cam.transform.position, targetPos, Mathf.Clamp01(camDt * 18f));
                _cam.transform.rotation = Quaternion.Euler(DebugCfg.cameraTiltDeg, 0f, 0f);
                _cam.fieldOfView = DebugCfg.cameraFov;
            }
        }

        public void HandleFxEvent(FxEvent ev)
        {
            if (ev == null) return;
            Vector3 wp = ToWorld(ev.X, ev.Y);

            switch (ev.Type)
            {
                case FxEventType.Hit:
                    SpawnDamageText(wp + Vector3.up * 1.0f, ((int)ev.Value).ToString(), new Color(1.00f, 0.90f, 0.48f, 1f), 0.30f);
                    break;
                case FxEventType.PlayerHit:
                    SpawnDamageText(wp + Vector3.up * 1.25f, $"-{(int)ev.Value}", new Color(1.00f, 0.30f, 0.28f, 1f), 0.36f);
                    break;
                case FxEventType.WeaponFired:
                    if (ev.VisualId == "W01" || ev.VisualId == "WE01")
                        SpawnFanSweepVfx(wp + Vector3.up * 0.55f, ev.VisualId == "WE01", _lastHeroDir, ev.Value);
                    else if (ev.VisualId == "W07" || ev.VisualId == "WE07")
                    {
                        float dia = ev.Value > 0f ? ev.Value * WorldScale * 2f : (ev.VisualId == "WE07" ? 4.7f : 3.3f);
                        Color ringCol = ev.VisualId == "WE07"
                            ? new Color(1.00f, 0.58f, 0.24f, 0.90f)
                            : new Color(1.00f, 0.72f, 0.26f, 0.88f);
                        SpawnAuraVfx(wp + Vector3.up * 0.08f, dia, ringCol, _warmHearthSprite);
                        float rad = dia * 0.42f;
                        for (int m = 0; m < 3; m++)
                        {
                            float ang = UnityEngine.Random.Range(0f, Mathf.PI * 2f);
                            SpawnAmbientMote(wp + new Vector3(Mathf.Cos(ang) * rad, 0.24f, Mathf.Sin(ang) * rad), new Color(1.00f, 0.82f, 0.36f, 0.92f));
                        }
                    }
                    break;
                case FxEventType.EnemyDefeated:
                    SpawnConfetti(wp + Vector3.up * 0.45f, _qualityTier == 2 ? 3 : (_qualityTier == 1 ? 5 : 8));
                    break;
                case FxEventType.Explosion:
                    SpawnConfetti(wp + Vector3.up * 0.40f, _qualityTier == 2 ? 5 : 10);
                    SpawnAuraVfx(wp + Vector3.up * 0.09f, Mathf.Max(1.6f, ev.Value * WorldScale * 2f), new Color(1.00f, 0.48f, 0.18f, 0.90f), _fireRingSprite);
                    break;
                case FxEventType.ScreenShake:
                    if (!_reducedMotion)
                    {
                        float cap = Mathf.Min(ev.Value, 6f) * 0.025f;
                        _shakeAmp = Mathf.Max(_shakeAmp, cap);
                        _shakeTimer = Mathf.Max(_shakeTimer, 0.14f);
                    }
                    break;
            }
        }

        private void CreateGroundPlane()
        {
            var plane = new GameObject("GroundPlane");
            plane.transform.SetParent(_worldRoot, false);
            var mf = plane.AddComponent<MeshFilter>();
            _groundRenderer = plane.AddComponent<MeshRenderer>();

            const float h = GroundHalfSize;
            var mesh = new Mesh
            {
                name = "WatercolorGroundQuad",
                vertices = new[]
                {
                    new Vector3(-h, 0f, -h),
                    new Vector3( h, 0f, -h),
                    new Vector3(-h, 0f,  h),
                    new Vector3( h, 0f,  h),
                },
                normals = new[] { Vector3.up, Vector3.up, Vector3.up, Vector3.up },
                uv = new[]
                {
                    new Vector2(0f, 0f),
                    new Vector2(1f, 0f),
                    new Vector2(0f, 1f),
                    new Vector2(1f, 1f),
                },
                triangles = new[] { 0, 2, 1, 2, 3, 1 }
            };
            mesh.RecalculateBounds();
            mf.sharedMesh = mesh;

            var resMat = Resources.Load<Material>("Materials/GroundLit");
            _groundMat = resMat != null ? new Material(resMat) : new Material(Shader.Find("Standard") ?? Shader.Find("Diffuse"));
            if (_groundMat.HasProperty("_Glossiness")) _groundMat.SetFloat("_Glossiness", 0f);
            if (_groundMat.HasProperty("_Metallic")) _groundMat.SetFloat("_Metallic", 0f);
            _groundMat.DisableKeyword("_NORMALMAP");

            var floorTex = Resources.Load<Texture2D>("Art/Stage/floor_m01");
            if (floorTex != null)
            {
                floorTex.wrapMode = TextureWrapMode.Repeat;
                _groundMat.mainTexture = floorTex;
                _groundMat.mainTextureScale = new Vector2(GroundTiles, GroundTiles);
            }
            _groundRenderer.sharedMaterial = _groundMat;
            _groundRenderer.receiveShadows = true;
            _groundRenderer.shadowCastingMode = ShadowCastingMode.Off;
        }

        private void CreateHeroStandee()
        {
            _heroRoot = new GameObject("HeroStandee").transform;
            _heroRoot.SetParent(_worldRoot, false);

            var shadowGo = new GameObject("Shadow");
            shadowGo.transform.SetParent(_heroRoot, false);
            shadowGo.transform.rotation = Quaternion.Euler(90f, 0f, 0f);
            shadowGo.transform.localPosition = new Vector3(0f, 0.02f, 0f);
            shadowGo.transform.localScale = new Vector3(1.12f, 0.60f, 1f);
            _heroShadow = shadowGo.AddComponent<SpriteRenderer>();
            _heroShadow.sharedMaterial = _unlitSpriteMat;
            _heroShadow.sprite = _circleSprite;
            _heroShadow.color = new Color(0.08f, 0.12f, 0.26f, 0.28f);
            _heroShadow.sortingOrder = 1;

            AddGroundGlowDecal(_heroRoot, Vector3.zero, 3.4f, HeroGlowDecal);

            // Persistent rotating hollow lantern-cloud aura for W07/WE07 (暖手炉)
            var hearthGo = new GameObject("HearthAura");
            hearthGo.transform.SetParent(_heroRoot, false);
            hearthGo.transform.localPosition = new Vector3(0f, 0.05f, 0f);
            hearthGo.transform.localRotation = Quaternion.Euler(90f, 0f, 0f);
            _hearthAuraSr = hearthGo.AddComponent<SpriteRenderer>();
            _hearthAuraSr.sharedMaterial = _unlitSpriteMat;
            _hearthAuraSr.sprite = _warmHearthSprite;
            _hearthAuraSr.sortingOrder = 4;
            hearthGo.SetActive(false);

            _heroTurnPivot = new GameObject("TurnPivot").transform;
            _heroTurnPivot.SetParent(_heroRoot, false);
            _heroTurnPivot.localRotation = Quaternion.identity;

            var srGo = new GameObject("Front");
            srGo.transform.SetParent(_heroTurnPivot, false);
            _heroSr = srGo.AddComponent<SpriteRenderer>();
            _heroSr.sharedMaterial = _standeeMat;
            _heroSr.shadowCastingMode = ShadowCastingMode.On;
            _heroSr.receiveShadows = true;
            _heroSr.sortingOrder = 25;

            // Slim world-space mini HP bar underneath the sheep (shown when damaged)
            _heroHpBarGo = new GameObject("HeroMiniHp");
            _heroHpBarGo.transform.SetParent(_heroRoot, false);
            _heroHpBarGo.transform.localPosition = new Vector3(0f, 0.04f, -0.58f);
            _heroHpBarGo.transform.localRotation = Quaternion.Euler(DebugCfg.cameraTiltDeg, 0f, 0f);
            var hpBg = _heroHpBarGo.AddComponent<SpriteRenderer>();
            hpBg.sharedMaterial = _unlitSpriteMat;
            hpBg.sprite = _quadSprite;
            hpBg.color = new Color(0.12f, 0.08f, 0.08f, 0.80f);
            hpBg.sortingOrder = 30;
            _heroHpBarGo.transform.localScale = new Vector3(1.18f, 0.14f, 1f);

            var hpFillGo = new GameObject("Fill");
            hpFillGo.transform.SetParent(_heroHpBarGo.transform, false);
            var hpFillSr = hpFillGo.AddComponent<SpriteRenderer>();
            hpFillSr.sharedMaterial = _unlitSpriteMat;
            hpFillSr.sprite = _quadSprite;
            hpFillSr.color = new Color(0.95f, 0.28f, 0.24f, 1f);
            hpFillSr.sortingOrder = 31;
            _heroHpFillTr = hpFillGo.transform;
            _heroHpFillTr.localPosition = Vector3.zero;
            _heroHpFillTr.localScale = new Vector3(0.92f, 0.68f, 1f);
            _heroHpBarGo.SetActive(false);
        }

        private void AddGroundGlowDecal(Transform parent, Vector3 localOffset, float diameter, Color tint)
        {
            var go = new GameObject("GlowDecal");
            go.transform.SetParent(parent, false);
            go.transform.localPosition = new Vector3(localOffset.x, 0.025f, localOffset.z);
            go.transform.localRotation = Quaternion.Euler(90f, 0f, 0f);
            go.transform.localScale = new Vector3(diameter, diameter * 0.85f, 1f);
            var sr = go.AddComponent<SpriteRenderer>();
            sr.sharedMaterial = _unlitSpriteMat;
            sr.sprite = _softGlowSprite;
            sr.color = tint;
            sr.sortingOrder = 2;
        }

        private void UpdateHero(RunSimulation sim, Vector3 heroPos, float dt)
        {
            _heroRoot.position = heroPos;

            string heroId = sim.Hero.Id;
            Sprite spr;
            bool flipX = sim.PlayerFacingLeft;

            if (heroId == "C01")
            {
                if (sim.PlayerHitAnimTimer > 0f)
                {
                    spr = LoadSprite("Art/Heroes/C01_hit");
                }
                else if (sim.PlayerAttackAnimTimer > 0f)
                {
                    spr = LoadSprite("Art/Heroes/C01_attack");
                }
                else
                {
                    float dx = sim.LastMoveDir.X;
                    float dy = sim.LastMoveDir.Y;
                    if (Mathf.Abs(dy) > Mathf.Abs(dx) * 1.15f)
                    {
                        spr = dy > 0f ? LoadSprite("Art/Heroes/C01_back") : LoadSprite("Art/Heroes/C01_front");
                        flipX = false;
                    }
                    else
                    {
                        if (sim.PlayerIsMoving)
                        {
                            bool walkB = (Mathf.FloorToInt(sim.PlayerMoveAnimTimer * 8f) % 2) == 1;
                            spr = LoadSprite(walkB ? "Art/Heroes/C01_side_walk" : "Art/Heroes/C01_side");
                        }
                        else
                        {
                            spr = LoadSprite("Art/Heroes/C01_side");
                        }
                    }
                }
                if (spr == null) spr = LoadSprite("Art/Heroes/C01_idle");
            }
            else
            {
                spr = LoadSprite($"Art/Heroes/{heroId}");
            }

            if (spr != null) _heroSr.sprite = spr;

            if (sim.PlayerFacingLeft != _heroLastFacingLeft)
            {
                _heroLastFacingLeft = sim.PlayerFacingLeft;
                _heroFlipSqueeze = 0.08f;
            }
            if (_heroFlipSqueeze > 0f) _heroFlipSqueeze = Mathf.Max(0f, _heroFlipSqueeze - dt);
            float flipScaleX = _heroFlipSqueeze > 0f ? Mathf.Lerp(1f, 0.68f, _heroFlipSqueeze / 0.08f) : 1f;

            _heroSr.flipX = flipX;

            float waddleZ = sim.PlayerIsMoving ? Mathf.Sin(sim.PlayerMoveAnimTimer * 14f) * 5.5f : 0f;
            _heroTurnPivot.localRotation = Quaternion.Euler(0f, 0f, waddleZ);

            float hop = sim.PlayerIsMoving ? Mathf.Abs(Mathf.Sin(sim.PlayerMoveAnimTimer * 14f)) * 0.14f : Mathf.Sin(_simVisualTime * 2.5f) * 0.02f;
            // Unified meter scale: hero ~1.55m tall * DebugCfg.heroScale
            float baseScale = (heroId == "C01" ? 0.62f : 0.66f) * DebugCfg.heroScale;
            float squash = sim.PlayerHitAnimTimer > 0f ? 0.86f : (sim.PlayerAttackAnimTimer > 0f ? 1.08f : 1f);
            float halfH = _heroSr.sprite != null ? (_heroSr.sprite.bounds.size.y * baseScale * 0.5f) : 0.72f;
            _heroTurnPivot.localPosition = new Vector3(0f, halfH * (2f - squash) + hop, 0f);
            _heroTurnPivot.localScale = new Vector3(baseScale * squash * flipScaleX, baseScale * (2f - squash), 1f);

            Color tint = Color.white;
            if (sim.PlayerHitAnimTimer > 0f) tint = new Color(1f, 0.72f, 0.70f, 1f);
            if (sim.PlayerInvulnTimer > 0f && Mathf.FloorToInt(_simVisualTime * 18f) % 2 == 0)
                tint = new Color(0.85f, 0.90f, 1f, 1f);
            _heroSr.color = tint;

            // Sync persistent rotating 暖手炉 (W07/WE07) aura ring when equipped
            if (_hearthAuraSr != null)
            {
                WeaponSlotState w07 = null;
                for (int i = 0; i < sim.Weapons.Count; i++)
                    if (sim.Weapons[i].WeaponId == "W07") { w07 = sim.Weapons[i]; break; }
                if (w07 != null)
                {
                    _hearthAuraSr.gameObject.SetActive(true);
                    float rad = (w07.Evolved ? 235f : (w07.Level >= 2 ? 195f : 165f)) * sim.ComputeAreaMult();
                    float dia = rad * WorldScale * 2f;
                    _hearthAuraSr.transform.localScale = new Vector3(dia, dia, 1f);
                    _hearthAuraSr.transform.localRotation = Quaternion.Euler(90f, _simVisualTime * (w07.Evolved ? 34f : 24f), 0f);
                    float pulseAlpha = 0.68f + 0.14f * Mathf.Sin(_simVisualTime * 5f);
                    _hearthAuraSr.color = w07.Evolved
                        ? new Color(1.00f, 0.62f, 0.24f, pulseAlpha)
                        : new Color(1.00f, 0.78f, 0.34f, pulseAlpha);
                }
                else
                {
                    _hearthAuraSr.gameObject.SetActive(false);
                }
            }

            if (_heroHpBarGo != null)
            {
                bool damaged = sim.PlayerHp < sim.PlayerMaxHp;
                _heroHpBarGo.SetActive(damaged);
                if (damaged && _heroHpFillTr != null)
                {
                    float r = sim.PlayerMaxHp > 0 ? Mathf.Clamp01((float)sim.PlayerHp / sim.PlayerMaxHp) : 0f;
                    _heroHpFillTr.localScale = new Vector3(0.92f * r, 0.68f, 1f);
                    _heroHpFillTr.localPosition = new Vector3(-0.46f * (1f - r), 0f, 0f);
                }
            }
        }

        private static uint Hash2D(int x, int z)
        {
            unchecked
            {
                uint h = (uint)x * 374761393u + (uint)z * 668265263u;
                h = (h ^ (h >> 13)) * 1274126177u;
                return h ^ (h >> 16);
            }
        }

        private void UpdateSceneryProps2D(Vector3 heroPos, float dt)
        {
            int cxCenter = Mathf.FloorToInt(heroPos.x / PropCellSize);
            int czCenter = Mathf.FloorToInt(heroPos.z / PropCellSize);
            _scratchWantedKeys.Clear();

            for (int gx = cxCenter - 3; gx <= cxCenter + 3; gx++)
            {
                for (int gz = czCenter - 3; gz <= czCenter + 5; gz++)
                {
                    if (gx == 0 && gz == 0) continue; // open starting courtyard clearing
                    uint h = Hash2D(gx, gz);
                    if ((h % 100u) >= 36u) continue; // sparse airy ~36% occupancy in ALL directions!

                    string key = $"{gx}_{gz}";
                    _scratchWantedKeys.Add(key);

                    if (!_activeProps.TryGetValue(key, out var prop))
                    {
                        prop = SpawnSceneryProp(gx, gz, h);
                        _activeProps[key] = prop;
                    }

                    if (Mathf.Abs(prop.FoldAngleDeg) > 0.05f || Mathf.Abs(prop.FoldVel) > 0.05f)
                    {
                        float force = -prop.FoldAngleDeg * 140f;
                        prop.FoldVel = (prop.FoldVel + force * dt) * Mathf.Exp(-12f * dt);
                        prop.FoldAngleDeg += prop.FoldVel * dt;
                        if (prop.HingePivot != null)
                            prop.HingePivot.localRotation = Quaternion.Euler(prop.FoldAngleDeg, 0f, 0f);
                    }
                }
            }

            _scratchRemoveKeys.Clear();
            foreach (var kv in _activeProps)
                if (!_scratchWantedKeys.Contains(kv.Key)) _scratchRemoveKeys.Add(kv.Key);
            for (int i = 0; i < _scratchRemoveKeys.Count; i++)
            {
                string k = _scratchRemoveKeys[i];
                Destroy(_activeProps[k].Go);
                _activeProps.Remove(k);
            }
        }

        private SceneryPropObj SpawnSceneryProp(int gx, int gz, uint h)
        {
            float jx = (((h >> 8) % 1000u) / 1000f - 0.5f) * 3.6f;
            float jz = (((h >> 18) % 1000u) / 1000f - 0.5f) * 3.6f;
            float wx = (gx + 0.5f) * PropCellSize + jx;
            float wz = (gz + 0.5f) * PropCellSize + jz;

            var root = new GameObject($"Prop_{gx}_{gz}");
            root.transform.SetParent(_worldRoot, false);
            root.transform.position = new Vector3(wx, 0f, wz);

            var hinge = new GameObject("HingePivot").transform;
            hinge.SetParent(root.transform, false);

            uint roll = (h >> 4) % 100u;
            bool flipX = ((h >> 28) & 1u) == 1u;
            float gentleYaw = (((h >> 12) % 21u) - 10f);

            Transform visualHolder;
            float baseScale;
            float baseHeight;

            if (_activeStageId == "M02")
            {
                // 年货大集: bustling night market stalls, paifang gates, street lanterns & festive bushes
                if (roll < 30u)
                {
                    baseScale = 0.96f + ((h >> 24) % 2u) * 0.10f;
                    visualHolder = BuildUprightCutoutProp(hinge, "Art/Stage/prop_04", baseScale * DebugCfg.propScale, gentleYaw, 7, out baseHeight, flipX: flipX);
                    baseHeight /= Mathf.Max(0.01f, DebugCfg.propScale);
                    AddGroundGlowDecal(root.transform, new Vector3(0f, 0f, -0.55f), 4.0f, _stageGlowColor);
                }
                else if (roll < 40u)
                {
                    baseScale = 1.02f;
                    visualHolder = BuildUprightCutoutProp(hinge, "Art/Stage/prop_03", baseScale * DebugCfg.propScale, gentleYaw * 0.5f, 7, out baseHeight);
                    baseHeight /= Mathf.Max(0.01f, DebugCfg.propScale);
                    AddGroundGlowDecal(root.transform, new Vector3(0f, 0f, -0.55f), 4.2f, _stageGlowColor);
                }
                else if (roll < 60u)
                {
                    baseScale = 0.76f;
                    visualHolder = BuildUprightCutoutProp(hinge, "Art/Stage/nature_03", baseScale * DebugCfg.propScale, 0f, 10, out baseHeight, flipX: flipX);
                    baseHeight /= Mathf.Max(0.01f, DebugCfg.propScale);
                    AddGroundGlowDecal(root.transform, new Vector3(flipX ? -0.32f : 0.32f, 0f, -0.2f), 3.1f, _stageGlowColor);
                }
                else if (roll < 78u)
                {
                    baseScale = 0.70f;
                    visualHolder = BuildUprightCutoutProp(hinge, "Art/Stage/prop_06", baseScale * DebugCfg.propScale, gentleYaw, 8, out baseHeight, flipX: flipX);
                    baseHeight /= Mathf.Max(0.01f, DebugCfg.propScale);
                }
                else if (roll < 90u)
                {
                    baseScale = 0.56f + ((h >> 25) % 2u) * 0.08f;
                    visualHolder = BuildUprightCutoutProp(hinge, "Art/Stage/nature_04", baseScale * DebugCfg.propScale, gentleYaw * 0.6f, 8, out baseHeight, flipX: flipX);
                    baseHeight /= Mathf.Max(0.01f, DebugCfg.propScale);
                }
                else
                {
                    baseScale = 0.44f;
                    visualHolder = BuildUprightCutoutProp(hinge, "Art/Stage/nature_05", baseScale * DebugCfg.propScale, 0f, 8, out baseHeight, flipX: flipX);
                    baseHeight /= Mathf.Max(0.01f, DebugCfg.propScale);
                }
            }
            else if (_activeStageId == "M03")
            {
                // 团圆小院: snowy courtyard homes, moon-gate garden walls, red plum blossom trees & stone lanterns
                if (roll < 16u)
                {
                    baseScale = 0.96f + ((h >> 24) % 2u) * 0.10f;
                    visualHolder = BuildUprightCutoutProp(hinge, "Art/Stage/prop_01", baseScale * DebugCfg.propScale, gentleYaw, 7, out baseHeight, flipX: flipX);
                    baseHeight /= Mathf.Max(0.01f, DebugCfg.propScale);
                    AddGroundGlowDecal(root.transform, new Vector3(0f, 0f, -0.55f), 3.8f, _stageGlowColor);
                }
                else if (roll < 30u)
                {
                    baseScale = 0.88f;
                    visualHolder = BuildUprightCutoutProp(hinge, "Art/Stage/prop_05", baseScale * DebugCfg.propScale, gentleYaw * 0.8f, 7, out baseHeight, flipX: flipX);
                    baseHeight /= Mathf.Max(0.01f, DebugCfg.propScale);
                }
                else if (roll < 58u)
                {
                    string treePath = ((h >> 21) % 5u) == 0u ? "Art/Stage/nature_01" : "Art/Stage/nature_02";
                    baseScale = 0.92f + ((h >> 22) % 3u) * 0.10f;
                    float treeYaw = (flipX ? -1f : 1f) * (14f + (h % 21u));
                    visualHolder = BuildSlottedCrossProp(hinge, treePath, baseScale * DebugCfg.propScale, treeYaw, 8, out baseHeight);
                    baseHeight /= Mathf.Max(0.01f, DebugCfg.propScale);
                }
                else if (roll < 74u)
                {
                    baseScale = 0.50f;
                    visualHolder = BuildUprightCutoutProp(hinge, "Art/Stage/nature_06", baseScale * DebugCfg.propScale, 0f, 9, out baseHeight);
                    baseHeight /= Mathf.Max(0.01f, DebugCfg.propScale);
                    AddGroundGlowDecal(root.transform, new Vector3(0f, 0f, -0.2f), 2.8f, _stageGlowColor);
                }
                else if (roll < 86u)
                {
                    baseScale = 0.66f;
                    visualHolder = BuildUprightCutoutProp(hinge, "Art/Stage/prop_06", baseScale * DebugCfg.propScale, gentleYaw, 8, out baseHeight, flipX: flipX);
                    baseHeight /= Mathf.Max(0.01f, DebugCfg.propScale);
                }
                else
                {
                    baseScale = 0.42f + ((h >> 26) % 2u) * 0.08f;
                    visualHolder = BuildUprightCutoutProp(hinge, "Art/Stage/nature_05", baseScale * DebugCfg.propScale, 0f, 8, out baseHeight, flipX: flipX);
                    baseHeight /= Mathf.Max(0.01f, DebugCfg.propScale);
                }
            }
            else
            {
                // 花灯街 (M01): paifangs, pagodas, courtyards, pines & rich red street lantern posts
                if (roll < 18u)
                {
                    string[] m01Buildings = { "Art/Stage/prop_03", "Art/Stage/prop_02", "Art/Stage/prop_01", "Art/Stage/prop_03", "Art/Stage/prop_02" };
                    string bPath = m01Buildings[(h >> 20) % (uint)m01Buildings.Length];
                    baseScale = 0.94f + ((h >> 24) % 3u) * 0.10f;
                    visualHolder = BuildUprightCutoutProp(hinge, bPath, baseScale * DebugCfg.propScale, gentleYaw, 7, out baseHeight);
                    baseHeight /= Mathf.Max(0.01f, DebugCfg.propScale);
                    AddGroundGlowDecal(root.transform, new Vector3(0f, 0f, -0.55f), 3.8f, _stageGlowColor);
                }
                else if (roll < 42u)
                {
                    string treePath = ((h >> 21) & 1u) == 0u ? "Art/Stage/nature_01" : "Art/Stage/nature_02";
                    baseScale = 0.88f + ((h >> 22) % 3u) * 0.11f;
                    float treeYaw = (flipX ? -1f : 1f) * (14f + (h % 21u));
                    visualHolder = BuildSlottedCrossProp(hinge, treePath, baseScale * DebugCfg.propScale, treeYaw, 8, out baseHeight);
                    baseHeight /= Mathf.Max(0.01f, DebugCfg.propScale);
                }
                else if (roll < 68u)
                {
                    bool isPost = ((h >> 23) % 4u) != 0u;
                    if (isPost)
                    {
                        baseScale = 0.76f;
                        visualHolder = BuildUprightCutoutProp(hinge, "Art/Stage/nature_03", baseScale * DebugCfg.propScale, 0f, 10, out baseHeight, flipX: flipX);
                        baseHeight /= Mathf.Max(0.01f, DebugCfg.propScale);
                        AddGroundGlowDecal(root.transform, new Vector3(flipX ? -0.32f : 0.32f, 0f, -0.2f), 3.1f, _stageGlowColor);
                    }
                    else
                    {
                        baseScale = 0.48f;
                        visualHolder = BuildUprightCutoutProp(hinge, "Art/Stage/nature_06", baseScale * DebugCfg.propScale, 0f, 9, out baseHeight);
                        baseHeight /= Mathf.Max(0.01f, DebugCfg.propScale);
                        AddGroundGlowDecal(root.transform, new Vector3(0f, 0f, -0.2f), 2.5f, _stageGlowColor);
                    }
                }
                else if (roll < 80u)
                {
                    baseScale = 0.68f;
                    visualHolder = BuildUprightCutoutProp(hinge, "Art/Stage/prop_06", baseScale * DebugCfg.propScale, gentleYaw, 8, out baseHeight, flipX: flipX);
                    baseHeight /= Mathf.Max(0.01f, DebugCfg.propScale);
                }
                else if (roll < 90u)
                {
                    baseScale = 0.54f + ((h >> 25) % 2u) * 0.08f;
                    visualHolder = BuildUprightCutoutProp(hinge, "Art/Stage/nature_04", baseScale * DebugCfg.propScale, gentleYaw * 0.6f, 8, out baseHeight, flipX: flipX);
                    baseHeight /= Mathf.Max(0.01f, DebugCfg.propScale);
                }
                else
                {
                    baseScale = 0.42f + ((h >> 26) % 2u) * 0.08f;
                    visualHolder = BuildUprightCutoutProp(hinge, "Art/Stage/nature_05", baseScale * DebugCfg.propScale, 0f, 8, out baseHeight, flipX: flipX);
                    baseHeight /= Mathf.Max(0.01f, DebugCfg.propScale);
                }
            }

            return new SceneryPropObj
            {
                Go = root,
                HingePivot = hinge,
                VisualHolder = visualHolder,
                BaseScale = baseScale,
                BaseHeight = baseHeight,
                FoldAngleDeg = 78f,
                FoldVel = 0f
            };
        }

        private Transform BuildUprightCutoutProp(Transform parent, string path, float scale, float yawDeg, int sortOrder, out float worldHeight, bool flipX = false)
        {
            var spr = LoadSprite(path);
            worldHeight = spr != null ? spr.bounds.size.y * scale : 2.0f;

            var holder = new GameObject("Cutout").transform;
            holder.SetParent(parent, false);
            holder.localPosition = new Vector3(0f, worldHeight * 0.5f - 0.04f, 0f);
            holder.localRotation = Quaternion.Euler(0f, yawDeg, 0f);
            holder.localScale = new Vector3(scale, scale, 1f);

            var frontGo = new GameObject("Front");
            frontGo.transform.SetParent(holder, false);
            var sr = frontGo.AddComponent<SpriteRenderer>();
            sr.sprite = spr;
            sr.flipX = flipX;
            sr.sharedMaterial = _standeeMat;
            sr.shadowCastingMode = ShadowCastingMode.On;
            sr.receiveShadows = true;
            sr.sortingOrder = sortOrder;
            return holder;
        }

        private Transform BuildSlottedCrossProp(Transform parent, string path, float scale, float yawDeg, int sortOrder, out float worldHeight)
        {
            var spr = LoadSprite(path);
            worldHeight = spr != null ? spr.bounds.size.y * scale : 2.2f;

            var crossRoot = new GameObject("SlottedCross").transform;
            crossRoot.SetParent(parent, false);
            crossRoot.localPosition = new Vector3(0f, worldHeight * 0.5f - 0.04f, 0f);
            crossRoot.localRotation = Quaternion.Euler(0f, yawDeg, 0f);
            crossRoot.localScale = new Vector3(scale, scale, scale);

            for (int c = 0; c < 2; c++)
            {
                var card = new GameObject($"Plane_{c}");
                card.transform.SetParent(crossRoot, false);
                card.transform.localRotation = Quaternion.Euler(0f, c * 90f, 0f);
                var sr = card.AddComponent<SpriteRenderer>();
                sr.sprite = spr;
                sr.sharedMaterial = _standeeMat;
                sr.shadowCastingMode = ShadowCastingMode.On;
                sr.receiveShadows = true;
                sr.sortingOrder = sortOrder;
            }
            return crossRoot;
        }

        private Sprite LoadDirectionalEnemySprite(string defId, float dirX, float dirY, out bool allowFlipX)
        {
            Sprite front = LoadSprite($"Art/Enemies/{defId}_front");
            if (front != null)
            {
                if (Mathf.Abs(dirY) > Mathf.Abs(dirX) * 1.15f)
                {
                    allowFlipX = false;
                    return (dirY > 0f ? LoadSprite($"Art/Enemies/{defId}_back") : front) ?? front;
                }
                allowFlipX = true;
                return LoadSprite($"Art/Enemies/{defId}_side") ?? front;
            }
            allowFlipX = true;
            return LoadSprite($"Art/Enemies/{defId}");
        }

        private void SyncEnemies(RunSimulation sim, float dt)
        {
            _scratchAliveIds.Clear();
            for (int i = 0; i < sim.Enemies.Count; i++)
            {
                var e = sim.Enemies[i];
                if (!e.Alive) continue;
                _scratchAliveIds.Add(e.Handle);

                if (!_enemyViews.TryGetValue(e.Handle, out var view))
                {
                    view = AcquireStandee(_enemyPool, "Enemy", withCross: false);
                    view.LastFacingLeft = e.FacingLeft;
                    view.FlipSqueeze = 0f;
                    _enemyViews[e.Handle] = view;
                }

                Sprite spr = LoadDirectionalEnemySprite(e.DefId, e.MoveDirX, e.MoveDirY, out bool allowFlipX);
                if (spr != null) view.Sr.sprite = spr;

                if (e.FacingLeft != view.LastFacingLeft)
                {
                    view.LastFacingLeft = e.FacingLeft;
                    view.FlipSqueeze = 0.07f;
                }
                if (view.FlipSqueeze > 0f) view.FlipSqueeze = Mathf.Max(0f, view.FlipSqueeze - dt);
                float flipXScale = (allowFlipX && view.FlipSqueeze > 0f) ? Mathf.Lerp(1f, 0.68f, view.FlipSqueeze / 0.07f) : 1f;

                view.Sr.flipX = allowFlipX && e.FacingLeft;
                float waddle = Mathf.Sin(_simVisualTime * 10f + e.Handle * 1.7f) * 6f;
                float hop = Mathf.Abs(Mathf.Sin(_simVisualTime * 10f + e.Handle * 1.7f)) * 0.07f;
                view.TurnPivot.localRotation = Quaternion.Euler(0f, 0f, waddle);

                // Unified meter scale: normal ~1.28m, elite ~2.25m, boss ~3.2m
                float baseScale = (e.DefId == "B01" ? 1.25f : (e.DefId == "EL01" ? 0.88f : 0.50f)) * DebugCfg.enemyScale;
                if (e.Kind == EnemyKind.Split) baseScale *= 0.72f;
                if (e.IsEnhanced) baseScale *= 1.16f;

                float squash = e.HitReactionTimer > 0f ? 1.14f : 1f;
                float halfH = view.Sr.sprite != null ? (view.Sr.sprite.bounds.size.y * baseScale * 0.5f) : baseScale * 0.75f;
                Vector3 wp = ToWorld(e.X, e.Y);
                view.Go.transform.position = wp;
                view.TurnPivot.localPosition = new Vector3(0f, halfH * (2f - squash) + hop, 0f);
                view.TurnPivot.localScale = new Vector3(baseScale * squash * flipXScale, baseScale * (2f - squash), 1f);
                view.Sr.sortingOrder = e.DefId == "B01" ? 28 : (e.DefId == "EL01" ? 26 : 15);
                view.Shadow.transform.localScale = new Vector3(baseScale * 1.25f, baseScale * 0.62f, 1f);

                Color c = Color.white;
                if (e.HitFlashTimer > 0f) c = new Color(1f, 0.90f, 0.55f, 1f);
                else if (e.IsEnhanced) c = new Color(1.0f, 0.86f, 0.44f, 1f);
                else if (e.SlowTimer > 0f) c = new Color(0.75f, 0.90f, 1f, 1f);
                view.Sr.color = c;

                if (view.HpBarGo != null)
                {
                    bool showHp = e.Hp < e.MaxHp && e.Hp > 0;
                    view.HpBarGo.SetActive(showHp);
                    if (showHp && view.HpFillTr != null)
                    {
                        float barW = e.DefId == "B01" ? 2.1f : (e.DefId == "EL01" ? 1.45f : 0.92f);
                        view.HpBarGo.transform.localScale = new Vector3(barW, 0.12f, 1f);
                        view.HpBarGo.transform.localRotation = Quaternion.Euler(DebugCfg.cameraTiltDeg, 0f, 0f);
                        float r = e.MaxHp > 0 ? Mathf.Clamp01((float)e.Hp / e.MaxHp) : 0f;
                        view.HpFillTr.localScale = new Vector3(0.92f * r, 0.68f, 1f);
                        view.HpFillTr.localPosition = new Vector3(-0.46f * (1f - r), 0f, 0f);
                    }
                }
            }

            _scratchRemoveIds.Clear();
            foreach (var kv in _enemyViews)
                if (!_scratchAliveIds.Contains(kv.Key)) _scratchRemoveIds.Add(kv.Key);
            for (int i = 0; i < _scratchRemoveIds.Count; i++)
            {
                int h = _scratchRemoveIds[i];
                ReleaseStandee(_enemyViews[h], _enemyPool);
                _enemyViews.Remove(h);
            }
        }

        private void SyncPickups(RunSimulation sim)
        {
            _scratchAliveIds.Clear();
            for (int i = 0; i < sim.Pickups.Count; i++)
            {
                var p = sim.Pickups[i];
                if (!p.Alive) continue;
                _scratchAliveIds.Add(p.Handle);

                if (!_pickupViews.TryGetValue(p.Handle, out var view))
                {
                    view = AcquireStandee(_pickupPool, "Pickup", withCross: true);
                    _pickupViews[p.Handle] = view;
                }

                string path = p.ItemId == "CHEST01" ? "Art/Items/CHEST01_closed"
                    : p.ItemId == "CHEST02" ? "Art/Items/CHEST02_closed"
                    : $"Art/Items/{p.ItemId}";
                Sprite spr = LoadSprite(path);
                if (spr != null)
                {
                    view.Sr.sprite = spr;
                    if (view.CrossSr != null) view.CrossSr.sprite = spr;
                }

                bool isChest = p.ItemId == "CHEST01" || p.ItemId == "CHEST02";
                float bob = Mathf.Sin(_simVisualTime * (isChest ? 3.5f : 5.0f) + p.Handle) * 0.05f;
                float sc = isChest ? 0.56f : 0.38f;
                float halfH = view.Sr.sprite != null ? (view.Sr.sprite.bounds.size.y * sc * 0.5f) : sc * 0.72f;
                Vector3 wp = ToWorld(p.X, p.Y);
                view.Go.transform.position = wp;
                view.TurnPivot.localPosition = new Vector3(0f, halfH + bob, 0f);
                view.TurnPivot.localRotation = Quaternion.Euler(0f, isChest ? 24f : _simVisualTime * 60f + p.Handle * 20f, 0f);
                view.TurnPivot.localScale = Vector3.one * sc;
                view.Sr.sortingOrder = isChest ? 18 : 10;
                if (view.CrossSr != null)
                {
                    view.CrossSr.gameObject.SetActive(isChest || p.ItemId == "ITEM02");
                    view.CrossSr.sortingOrder = view.Sr.sortingOrder;
                }
                view.Shadow.transform.localScale = new Vector3(sc * 1.32f, sc * 0.65f, 1f);
                view.Sr.color = p.ItemId == "ITEM01" ? new Color(0.85f, 1f, 0.96f, 1f) : Color.white;
            }

            _scratchRemoveIds.Clear();
            foreach (var kv in _pickupViews)
                if (!_scratchAliveIds.Contains(kv.Key)) _scratchRemoveIds.Add(kv.Key);
            for (int i = 0; i < _scratchRemoveIds.Count; i++)
            {
                int h = _scratchRemoveIds[i];
                ReleaseStandee(_pickupViews[h], _pickupPool);
                _pickupViews.Remove(h);
            }
        }

        private void SyncProjectiles(RunSimulation sim)
        {
            _scratchAliveIds.Clear();
            for (int i = 0; i < sim.Projectiles.Count; i++)
            {
                var p = sim.Projectiles[i];
                if (!p.Alive) continue;
                _scratchAliveIds.Add(p.Handle);

                if (!_projViews.TryGetValue(p.Handle, out var po))
                {
                    po = AcquireProj();
                    _projViews[p.Handle] = po;
                }

                Vector3 wp = ToWorld(p.X, p.Y);

                if (p.IsBeam)
                {
                    po.Sr.sprite = _quadSprite;
                    po.CrossSr.gameObject.SetActive(false);
                    float len = p.BeamLength * WorldScale;
                    float wid = Mathf.Max(0.16f, p.BeamWidth * WorldScale);
                    float ang = p.BeamAngle;
                    po.Go.transform.position = wp + new Vector3(Mathf.Cos(ang) * len * 0.5f, 0.42f, Mathf.Sin(ang) * len * 0.5f);
                    po.Go.transform.rotation = Quaternion.Euler(90f, -ang * Mathf.Rad2Deg, 0f);
                    po.Go.transform.localScale = new Vector3(len, wid, 1f);
                    po.Sr.color = p.VisualId == "W12" || p.VisualId == "WE12"
                        ? new Color(1.0f, 0.84f, 0.30f, 0.94f)
                        : new Color(1.0f, 0.96f, 0.62f, 0.94f);
                    po.Sr.sortingOrder = 22;
                }
                else
                {
                    Sprite spr = p.IsPlayer ? LoadWeaponSpriteFallback(p.VisualId) : _circleSprite;
                    po.Sr.sprite = spr ?? _circleSprite;
                    po.CrossSr.sprite = po.Sr.sprite;
                    bool useCross = p.IsPlayer && (p.IsOrbit || p.IsTurret || p.VisualId == "W03" || p.VisualId == "WE03" || p.VisualId == "W06" || p.VisualId == "WE06");
                    po.CrossSr.gameObject.SetActive(useCross);

                    // Normalize scale against ACTUAL sprite bounds (256px@100PPU = 2.56m!) so no weapon ever blows up or clips floor
                    float spriteRefSize = po.Sr.sprite != null ? Mathf.Max(0.5f, po.Sr.sprite.bounds.size.y) : 2.56f;
                    float desiredSizeM;
                    if (!p.IsPlayer)
                        desiredSizeM = Mathf.Clamp(p.Radius * WorldScale * 2.10f, 0.34f, 0.68f);
                    else if (p.IsTurret)
                        desiredSizeM = 1.22f;
                    else if (p.IsOrbit)
                        desiredSizeM = Mathf.Clamp(p.Radius * WorldScale * 2.15f, 0.62f, 0.96f);
                    else if (p.VisualId == "W09" || p.VisualId == "WE09")
                        desiredSizeM = Mathf.Clamp(p.Radius * WorldScale * 1.95f, 0.60f, 0.98f);
                    else
                        desiredSizeM = Mathf.Clamp(p.Radius * WorldScale * 2.10f, 0.54f, 0.95f);

                    float sc = desiredSizeM / spriteRefSize;

                    if (useCross)
                    {
                        float yPos = desiredSizeM * 0.5f + (p.IsTurret ? 0.03f : 0.24f);
                        po.Go.transform.position = wp + new Vector3(0f, yPos, 0f);
                        po.Go.transform.rotation = Quaternion.Euler(0f, _simVisualTime * (p.IsTurret ? 18f : 220f) + p.Handle * 25f, 0f);
                    }
                    else if (p.IsPlayer && (p.VisualId == "W04" || p.VisualId == "WE04" || p.VisualId == "W08" || p.VisualId == "WE08" || p.VisualId == "W09" || p.VisualId == "WE09"))
                    {
                        // Spin near-parallel to ground at y=0.68m -> mathematically impossible to clip through floor!
                        po.Go.transform.position = wp + new Vector3(0f, 0.68f, 0f);
                        po.Go.transform.rotation = Quaternion.Euler(84f, _simVisualTime * 480f + p.Handle * 30f, 0f);
                    }
                    else if (p.IsPlayer && (Mathf.Abs(p.Vx) > 1f || Mathf.Abs(p.Vy) > 1f))
                    {
                        float flyAng = Mathf.Atan2(p.Vy, p.Vx) * Mathf.Rad2Deg;
                        po.Go.transform.position = wp + new Vector3(0f, 0.66f, 0f);
                        po.Go.transform.rotation = Quaternion.Euler(82f, -flyAng, 0f);
                    }
                    else
                    {
                        po.Go.transform.position = wp + new Vector3(0f, Mathf.Max(0.45f, desiredSizeM * 0.55f), 0f);
                        po.Go.transform.rotation = Quaternion.Euler(DebugCfg.cameraTiltDeg, 0f, 0f);
                    }
                    po.Go.transform.localScale = Vector3.one * sc;

                    bool isEvolved = p.VisualId != null && p.VisualId.StartsWith("WE");
                    po.Sr.color = p.IsPlayer
                        ? (isEvolved ? new Color(1f, 0.92f, 0.52f, 1f) : new Color(1f, 0.98f, 0.92f, 1f))
                        : new Color(1.0f, 0.30f, 0.24f, 0.98f);
                    po.Sr.sortingOrder = 24;
                    po.CrossSr.sortingOrder = 24;
                }
            }

            _scratchRemoveIds.Clear();
            foreach (var kv in _projViews)
                if (!_scratchAliveIds.Contains(kv.Key)) _scratchRemoveIds.Add(kv.Key);
            for (int i = 0; i < _scratchRemoveIds.Count; i++)
            {
                int h = _scratchRemoveIds[i];
                _projViews[h].Go.SetActive(false);
                _projPool.Push(_projViews[h]);
                _projViews.Remove(h);
            }
        }

        private void SyncGroundZones(RunSimulation sim, float dt)
        {
            _scratchAliveIds.Clear();
            bool emitMotes = false;
            int motesLeft = 0;
            if (dt > 0f)
            {
                _zoneMoteTimer -= dt;
                if (_zoneMoteTimer <= 0f)
                {
                    _zoneMoteTimer = 0.14f;
                    emitMotes = _activeConfetti.Count < MaxConfetti - 6;
                    motesLeft = 3;
                }
            }

            for (int i = 0; i < sim.GroundZones.Count; i++)
            {
                var z = sim.GroundZones[i];
                if (!z.Alive) continue;
                _scratchAliveIds.Add(z.Handle);

                if (!_zoneViews.TryGetValue(z.Handle, out var sr))
                {
                    sr = AcquireZone();
                    _zoneViews[z.Handle] = sr;
                }

                Vector3 wp = ToWorld(z.X, z.Y);
                sr.transform.position = wp + new Vector3(0f, 0.055f, 0f);
                float fade = Mathf.Clamp01(z.Life / 0.35f) * Mathf.Clamp01((z.MaxLife - z.Life) / 0.20f + 0.25f);
                float pulse = 0.78f + 0.22f * Mathf.Sin(_simVisualTime * 8f);
                Color col;

                if (z.Kind == "dash_warn")
                {
                    sr.sprite = _quadSprite;
                    sr.transform.rotation = Quaternion.Euler(90f, -z.Angle * Mathf.Rad2Deg, 0f);
                    sr.transform.localScale = new Vector3(Mathf.Max(0.8f, z.Length * WorldScale), Mathf.Max(0.3f, z.Width * WorldScale), 1f);
                    col = new Color(1.00f, 0.26f, 0.20f, 0.44f * pulse);
                }
                else if (z.Kind == "e10_glue")
                {
                    sr.sprite = _glueTrailSprite;
                    sr.transform.rotation = Quaternion.Euler(90f, -z.Angle * Mathf.Rad2Deg, 0f);
                    sr.transform.localScale = new Vector3(Mathf.Max(0.8f, z.Length * WorldScale), Mathf.Max(0.35f, z.Width * WorldScale), 1f);
                    col = new Color(0.88f, 0.62f, 0.32f, 0.74f * fade);
                }
                else
                {
                    float dia = Mathf.Max(0.4f, z.Radius * WorldScale * 2f);
                    switch (z.Kind)
                    {
                        case "sugar":
                            sr.sprite = _sugarFrostSprite;
                            dia *= 1f + 0.03f * Mathf.Sin(_simVisualTime * 4f + z.Handle);
                            sr.transform.rotation = Quaternion.Euler(90f, _simVisualTime * 22f + z.Handle * 17f, 0f);
                            col = new Color(1.00f, 0.96f, 0.86f, 0.86f * fade);
                            if (emitMotes && motesLeft > 0)
                            {
                                float rr = z.Radius * WorldScale * UnityEngine.Random.Range(0.25f, 0.82f);
                                float aa = UnityEngine.Random.Range(0f, Mathf.PI * 2f);
                                SpawnAmbientMote(wp + new Vector3(Mathf.Cos(aa) * rr, 0.16f, Mathf.Sin(aa) * rr), new Color(1.00f, 0.97f, 0.88f, 0.90f));
                                motesLeft--;
                            }
                            break;
                        case "fire":
                            sr.sprite = _fireRingSprite;
                            sr.transform.rotation = Quaternion.Euler(90f, -_simVisualTime * 34f + z.Handle * 23f, 0f);
                            col = new Color(1.00f, 0.56f, 0.24f, 0.84f * fade);
                            if (emitMotes && motesLeft > 0)
                            {
                                float rr = z.Radius * WorldScale * UnityEngine.Random.Range(0.30f, 0.86f);
                                float aa = UnityEngine.Random.Range(0f, Mathf.PI * 2f);
                                SpawnAmbientMote(wp + new Vector3(Mathf.Cos(aa) * rr, 0.18f, Mathf.Sin(aa) * rr), new Color(1.00f, 0.62f, 0.22f, 0.92f));
                                motesLeft--;
                            }
                            break;
                        case "e07_heat":
                            sr.sprite = _fireRingSprite;
                            sr.transform.rotation = Quaternion.Euler(90f, _simVisualTime * 30f, 0f);
                            col = z.Windup > 0f
                                ? new Color(1.00f, 0.58f, 0.22f, 0.52f * pulse)
                                : new Color(0.98f, 0.30f, 0.18f, 0.82f * fade);
                            break;
                        case "slam_warn":
                        case "blink_warn":
                            sr.sprite = _warnRingSprite;
                            sr.transform.rotation = Quaternion.Euler(90f, _simVisualTime * 40f, 0f);
                            col = new Color(1.00f, 0.32f, 0.22f, 0.84f * pulse);
                            break;
                        default:
                            sr.sprite = _warmHearthSprite;
                            sr.transform.rotation = Quaternion.Euler(90f, _simVisualTime * 20f, 0f);
                            col = new Color(1.00f, 0.82f, 0.36f, 0.68f * fade);
                            break;
                    }
                    sr.transform.localScale = new Vector3(dia, dia, 1f);
                }
                sr.color = col;
                sr.sortingOrder = 3;
            }

            _scratchRemoveIds.Clear();
            foreach (var kv in _zoneViews)
                if (!_scratchAliveIds.Contains(kv.Key)) _scratchRemoveIds.Add(kv.Key);
            for (int i = 0; i < _scratchRemoveIds.Count; i++)
            {
                int h = _scratchRemoveIds[i];
                _zoneViews[h].gameObject.SetActive(false);
                _zonePool.Push(_zoneViews[h]);
                _zoneViews.Remove(h);
            }
        }

        private void SpawnDamageText(Vector3 pos, string text, Color color, float size)
        {
            if (_activeTexts.Count >= MaxDamageTexts) return;
            FloatingText ft;
            if (_textPool.Count > 0) ft = _textPool.Pop();
            else
            {
                var go = new GameObject("DmgText");
                go.transform.SetParent(_worldRoot, false);
                var tm = go.AddComponent<TextMesh>();
                tm.alignment = TextAlignment.Center;
                tm.anchor = TextAnchor.MiddleCenter;
                tm.fontSize = 42;
                tm.fontStyle = FontStyle.Bold;
                tm.characterSize = 0.095f;
                if (_dmgFont != null) tm.font = _dmgFont;
                var mr = go.GetComponent<MeshRenderer>();
                if (mr != null)
                {
                    if (_dmgFont != null) mr.sharedMaterial = _dmgFont.material;
                    mr.sortingOrder = 60;
                }
                ft = new FloatingText { Go = go, Tm = tm };
            }

            ft.Tm.text = text;
            ft.Tm.color = color;
            ft.Go.transform.position = pos + new Vector3(UnityEngine.Random.Range(-0.20f, 0.20f), 0f, 0f);
            ft.Go.transform.rotation = Quaternion.Euler(DebugCfg.cameraTiltDeg, 0f, 0f);
            ft.Go.transform.localScale = Vector3.one * (size / 0.28f);
            ft.Vel = new Vector3(UnityEngine.Random.Range(-0.3f, 0.3f), 1.45f, 0.25f);
            ft.Life = 0.55f;
            ft.MaxLife = 0.55f;
            ft.Go.SetActive(true);
            _activeTexts.Add(ft);
        }

        private void UpdateFloatingTexts(float dt)
        {
            for (int i = _activeTexts.Count - 1; i >= 0; i--)
            {
                var ft = _activeTexts[i];
                ft.Life -= dt;
                if (ft.Life <= 0f) { ft.Go.SetActive(false); _textPool.Push(ft); _activeTexts.RemoveAt(i); continue; }
                ft.Go.transform.position += ft.Vel * dt;
                Color c = ft.Tm.color;
                c.a = Mathf.Clamp01(ft.Life / ft.MaxLife);
                ft.Tm.color = c;
            }
        }

        private void SpawnFanSweepVfx(Vector3 pos, bool evolved, Vec2 moveDir, float rangePx)
        {
            var s = AcquireSlash();
            s.IsFanSweep = true;
            float scaleMult = rangePx > 0f ? Mathf.Clamp(rangePx / 175f, 0.85f, 2.2f) : 1f;
            float dirDeg = Mathf.Atan2(moveDir.Y, moveDir.X) * Mathf.Rad2Deg;
            s.BaseYawDeg = dirDeg - 68f;
            s.SweepDeg = 136f;
            s.StartScale = (evolved ? 1.25f : 0.96f) * scaleMult;
            s.EndScale = (evolved ? 1.78f : 1.40f) * scaleMult;
            s.BaseColor = evolved
                ? new Color(1.00f, 0.90f, 0.42f, 1.00f)
                : new Color(1.00f, 0.44f, 0.30f, 0.96f);

            var fanSpr = LoadWeaponSpriteFallback(evolved ? "WE01" : "W01");
            s.Sr.sprite = fanSpr ?? _crescentSprite;
            s.Sr.color = s.BaseColor;
            s.Sr.sortingOrder = 29;
            s.Sr.transform.localPosition = new Vector3(0.85f, 0f, 0f);
            s.Sr.transform.localRotation = Quaternion.Euler(90f, 0f, -90f);
            s.Sr.transform.localScale = Vector3.one * 0.68f;

            s.GlowSr.gameObject.SetActive(true);
            s.GlowSr.sprite = _crescentSprite;
            s.GlowSr.color = evolved
                ? new Color(1.00f, 0.88f, 0.36f, 0.78f)
                : new Color(1.00f, 0.42f, 0.24f, 0.72f);
            s.GlowSr.sortingOrder = 28;
            s.GlowSr.transform.localPosition = new Vector3(0.50f, -0.04f, 0f);
            s.GlowSr.transform.localRotation = Quaternion.Euler(90f, 0f, 0f);
            s.GlowSr.transform.localScale = Vector3.one * 1.55f;

            s.Go.transform.position = pos;
            s.Go.transform.rotation = Quaternion.Euler(0f, -s.BaseYawDeg, 0f);
            s.Go.transform.localScale = Vector3.one * s.StartScale;
            s.Life = 0.22f;
            s.MaxLife = 0.22f;
            s.Go.SetActive(true);
            _activeSlashes.Add(s);
        }

        private void SpawnAuraVfx(Vector3 pos, float endDia, Color color, Sprite overrideSprite = null)
        {
            var s = AcquireSlash();
            s.IsFanSweep = false;
            s.Sr.sprite = overrideSprite != null ? overrideSprite : _fireRingSprite;
            s.Sr.transform.localPosition = Vector3.zero;
            s.Sr.transform.localRotation = Quaternion.Euler(90f, 0f, 0f);
            s.Sr.transform.localScale = Vector3.one;
            s.GlowSr.gameObject.SetActive(false);

            s.Go.transform.position = pos;
            s.Go.transform.rotation = Quaternion.identity;
            s.StartScale = Mathf.Max(0.45f, endDia * 0.42f);
            s.EndScale = endDia;
            s.BaseColor = color;
            s.Sr.color = s.BaseColor;
            s.Sr.sortingOrder = 4;
            s.Life = 0.36f;
            s.MaxLife = 0.36f;
            s.Go.SetActive(true);
            _activeSlashes.Add(s);
        }

        private SlashVfx AcquireSlash()
        {
            if (_slashPool.Count > 0)
            {
                var pooled = _slashPool.Pop();
                pooled.Go.SetActive(true);
                return pooled;
            }
            var go = new GameObject("SlashVfx");
            go.transform.SetParent(_worldRoot, false);

            var fanGo = new GameObject("Main");
            fanGo.transform.SetParent(go.transform, false);
            var sr = fanGo.AddComponent<SpriteRenderer>();
            sr.sharedMaterial = _unlitSpriteMat;

            var glowGo = new GameObject("Glow");
            glowGo.transform.SetParent(go.transform, false);
            var gsr = glowGo.AddComponent<SpriteRenderer>();
            gsr.sharedMaterial = _unlitSpriteMat;
            glowGo.SetActive(false);

            return new SlashVfx { Go = go, Sr = sr, GlowSr = gsr };
        }

        private void UpdateSlashes(float dt)
        {
            for (int i = _activeSlashes.Count - 1; i >= 0; i--)
            {
                var s = _activeSlashes[i];
                s.Life -= dt;
                if (s.Life <= 0f)
                {
                    s.Go.SetActive(false);
                    _slashPool.Push(s);
                    _activeSlashes.RemoveAt(i);
                    continue;
                }
                float t = 1f - Mathf.Clamp01(s.Life / s.MaxLife);
                float sc = Mathf.Lerp(s.StartScale, s.EndScale, t);
                s.Go.transform.localScale = Vector3.one * sc;

                Color c = s.BaseColor;
                c.a = s.BaseColor.a * (1f - t * t);
                s.Sr.color = c;

                if (s.IsFanSweep)
                {
                    float yaw = s.BaseYawDeg + s.SweepDeg * t;
                    s.Go.transform.rotation = Quaternion.Euler(0f, -yaw, 0f);
                    if (s.GlowSr != null)
                    {
                        Color gc = s.GlowSr.color;
                        gc.a = 0.72f * (1f - t);
                        s.GlowSr.color = gc;
                    }
                }
                else
                {
                    s.Sr.transform.localRotation = Quaternion.Euler(90f, t * 32f, 0f);
                }
            }
        }

        private void SpawnAmbientMote(Vector3 pos, Color color)
        {
            if (_activeConfetti.Count >= MaxConfetti) return;
            ConfettiPiece cp;
            if (_confettiPool.Count > 0) cp = _confettiPool.Pop();
            else
            {
                var go = new GameObject("Confetti");
                go.transform.SetParent(_worldRoot, false);
                var sr = go.AddComponent<SpriteRenderer>();
                sr.sharedMaterial = _unlitSpriteMat;
                sr.sortingOrder = 32;
                cp = new ConfettiPiece { Go = go, Sr = sr };
            }
            cp.Sr.sprite = _quadSprite;
            cp.Go.transform.position = pos;
            cp.Go.transform.localRotation = Quaternion.Euler(0f, 0f, 45f);
            cp.Go.transform.localScale = new Vector3(0.10f, 0.10f, 1f);
            cp.Sr.color = color;
            cp.Vel = new Vector3(UnityEngine.Random.Range(-0.22f, 0.22f), UnityEngine.Random.Range(0.75f, 1.35f), UnityEngine.Random.Range(-0.22f, 0.22f));
            cp.Spin = UnityEngine.Random.Range(-140f, 140f);
            cp.Life = 0.45f;
            cp.MaxLife = 0.45f;
            cp.Go.SetActive(true);
            _activeConfetti.Add(cp);
        }

        private void SpawnConfetti(Vector3 pos, int count)
        {
            for (int i = 0; i < count; i++)
            {
                if (_activeConfetti.Count >= MaxConfetti) break;
                ConfettiPiece cp;
                if (_confettiPool.Count > 0) cp = _confettiPool.Pop();
                else
                {
                    var go = new GameObject("Confetti");
                    go.transform.SetParent(_worldRoot, false);
                    var sr = go.AddComponent<SpriteRenderer>();
                    sr.sprite = _quadSprite;
                    sr.sharedMaterial = _unlitSpriteMat;
                    sr.sortingOrder = 32;
                    cp = new ConfettiPiece { Go = go, Sr = sr };
                }
                cp.Go.transform.position = pos;
                cp.Go.transform.localScale = new Vector3(0.16f, 0.09f, 1f);
                cp.Sr.color = ConfettiColors[UnityEngine.Random.Range(0, ConfettiColors.Length)];
                float a = UnityEngine.Random.Range(0f, Mathf.PI * 2f);
                float sp = UnityEngine.Random.Range(1.2f, 3.2f);
                cp.Vel = new Vector3(Mathf.Cos(a) * sp, UnityEngine.Random.Range(1.6f, 3.1f), Mathf.Sin(a) * sp);
                cp.Spin = UnityEngine.Random.Range(-360f, 360f);
                cp.Life = UnityEngine.Random.Range(0.32f, 0.56f);
                cp.MaxLife = cp.Life;
                cp.Go.SetActive(true);
                _activeConfetti.Add(cp);
            }
        }

        private void UpdateConfetti(float dt)
        {
            for (int i = _activeConfetti.Count - 1; i >= 0; i--)
            {
                var cp = _activeConfetti[i];
                cp.Life -= dt;
                if (cp.Life <= 0f) { cp.Go.SetActive(false); _confettiPool.Push(cp); _activeConfetti.RemoveAt(i); continue; }
                cp.Vel.y -= 5.8f * dt;
                cp.Go.transform.position += cp.Vel * dt;
                cp.Go.transform.Rotate(0f, 0f, cp.Spin * dt);
                Color c = cp.Sr.color;
                c.a = Mathf.Clamp01(cp.Life / cp.MaxLife);
                cp.Sr.color = c;
            }
        }

        private StandeeObj AcquireStandee(Stack<StandeeObj> pool, string prefix, bool withCross)
        {
            if (pool.Count > 0)
            {
                var obj = pool.Pop();
                obj.Go.SetActive(true);
                return obj;
            }
            var go = new GameObject(prefix);
            go.transform.SetParent(_worldRoot, false);

            var shadowGo = new GameObject("Shadow");
            shadowGo.transform.SetParent(go.transform, false);
            shadowGo.transform.rotation = Quaternion.Euler(90f, 0f, 0f);
            shadowGo.transform.localPosition = new Vector3(0f, 0.02f, 0f);
            var sh = shadowGo.AddComponent<SpriteRenderer>();
            sh.sharedMaterial = _unlitSpriteMat;
            sh.sprite = _circleSprite;
            sh.color = new Color(0.08f, 0.12f, 0.26f, 0.24f);
            sh.sortingOrder = 1;

            var pivot = new GameObject("TurnPivot").transform;
            pivot.SetParent(go.transform, false);
            pivot.localRotation = Quaternion.identity;

            var frontGo = new GameObject("Front");
            frontGo.transform.SetParent(pivot, false);
            var sr = frontGo.AddComponent<SpriteRenderer>();
            sr.sharedMaterial = _standeeMat;
            sr.shadowCastingMode = ShadowCastingMode.On;
            sr.receiveShadows = true;

            SpriteRenderer csr = null;
            if (withCross)
            {
                var crossGo = new GameObject("SlottedCross");
                crossGo.transform.SetParent(pivot, false);
                crossGo.transform.localRotation = Quaternion.Euler(0f, 90f, 0f);
                csr = crossGo.AddComponent<SpriteRenderer>();
                csr.sharedMaterial = _standeeMat;
                csr.shadowCastingMode = ShadowCastingMode.On;
                csr.receiveShadows = true;
            }

            GameObject hpBarGo = null;
            Transform hpFillTr = null;
            if (prefix == "Enemy")
            {
                hpBarGo = new GameObject("EnemyHpBar");
                hpBarGo.transform.SetParent(go.transform, false);
                hpBarGo.transform.localPosition = new Vector3(0f, 0.045f, -0.42f);
                hpBarGo.transform.localRotation = Quaternion.Euler(DebugCfg.cameraTiltDeg, 0f, 0f);
                hpBarGo.transform.localScale = new Vector3(0.92f, 0.12f, 1f);
                var bgSr = hpBarGo.AddComponent<SpriteRenderer>();
                bgSr.sharedMaterial = _unlitSpriteMat;
                bgSr.sprite = _quadSprite;
                bgSr.color = new Color(0.10f, 0.07f, 0.08f, 0.82f);
                bgSr.sortingOrder = 29;

                var fillGo = new GameObject("Fill");
                fillGo.transform.SetParent(hpBarGo.transform, false);
                var fillSr = fillGo.AddComponent<SpriteRenderer>();
                fillSr.sharedMaterial = _unlitSpriteMat;
                fillSr.sprite = _quadSprite;
                fillSr.color = new Color(1.00f, 0.42f, 0.22f, 1f);
                fillSr.sortingOrder = 30;
                hpFillTr = fillGo.transform;
                hpFillTr.localScale = new Vector3(0.92f, 0.68f, 1f);
                hpBarGo.SetActive(false);
            }

            return new StandeeObj { Go = go, TurnPivot = pivot, Sr = sr, CrossSr = csr, Shadow = sh, HpBarGo = hpBarGo, HpFillTr = hpFillTr };
        }

        private void ReleaseStandee(StandeeObj obj, Stack<StandeeObj> pool)
        {
            obj.Go.SetActive(false);
            pool.Push(obj);
        }

        private ProjObj AcquireProj()
        {
            if (_projPool.Count > 0)
            {
                var p = _projPool.Pop();
                p.Go.SetActive(true);
                return p;
            }
            var go = new GameObject("Projectile");
            go.transform.SetParent(_worldRoot, false);

            var srGo = new GameObject("Front");
            srGo.transform.SetParent(go.transform, false);
            var sr = srGo.AddComponent<SpriteRenderer>();
            sr.sharedMaterial = _unlitSpriteMat;

            var crossGo = new GameObject("Cross");
            crossGo.transform.SetParent(go.transform, false);
            crossGo.transform.localRotation = Quaternion.Euler(0f, 90f, 0f);
            var csr = crossGo.AddComponent<SpriteRenderer>();
            csr.sharedMaterial = _unlitSpriteMat;
            crossGo.SetActive(false);

            return new ProjObj { Go = go, Sr = sr, CrossSr = csr };
        }

        private SpriteRenderer AcquireZone()
        {
            if (_zonePool.Count > 0)
            {
                var s = _zonePool.Pop();
                s.gameObject.SetActive(true);
                return s;
            }
            var go = new GameObject("Zone");
            go.transform.SetParent(_worldRoot, false);
            var sr = go.AddComponent<SpriteRenderer>();
            sr.sharedMaterial = _unlitSpriteMat;
            return sr;
        }

        public Sprite LoadWeaponSpriteFallback(string weaponOrEvoId)
        {
            if (string.IsNullOrEmpty(weaponOrEvoId)) return null;
            var spr = LoadSprite($"Art/Weapons/{weaponOrEvoId}");
            if (spr != null) return spr;
            if (weaponOrEvoId.StartsWith("WE"))
            {
                string baseId = "W" + weaponOrEvoId.Substring(2);
                return LoadSprite($"Art/Weapons/{baseId}");
            }
            return null;
        }

        public Sprite LoadSprite(string resourcePath)
        {
            if (string.IsNullOrEmpty(resourcePath)) return null;
            if (_spriteCache.TryGetValue(resourcePath, out var cached)) return cached;
            var spr = Resources.Load<Sprite>(resourcePath);
            if (spr == null)
            {
                var tex = Resources.Load<Texture2D>(resourcePath);
                if (tex != null)
                    spr = Sprite.Create(tex, new Rect(0, 0, tex.width, tex.height), new Vector2(0.5f, 0.5f), 100f);
            }
            _spriteCache[resourcePath] = spr;
            return spr;
        }

        private static Vector3 ToWorld(float simX, float simY)
        {
            return new Vector3(simX * WorldScale, 0f, simY * WorldScale);
        }

        private static Sprite CreateProceduralCircleSprite(int size)
        {
            var tex = new Texture2D(size, size, TextureFormat.RGBA32, false) { wrapMode = TextureWrapMode.Clamp };
            float half = (size - 1) * 0.5f;
            for (int y = 0; y < size; y++)
            {
                for (int x = 0; x < size; x++)
                {
                    float d = Mathf.Sqrt((x - half) * (x - half) + (y - half) * (y - half)) / half;
                    tex.SetPixel(x, y, new Color(1f, 1f, 1f, Mathf.Clamp01((1f - d) * 6f)));
                }
            }
            tex.Apply();
            return Sprite.Create(tex, new Rect(0, 0, size, size), new Vector2(0.5f, 0.5f), size);
        }

        private static Sprite CreateSoftGlowSprite(int size)
        {
            var tex = new Texture2D(size, size, TextureFormat.RGBA32, false) { wrapMode = TextureWrapMode.Clamp };
            float half = (size - 1) * 0.5f;
            for (int y = 0; y < size; y++)
            {
                for (int x = 0; x < size; x++)
                {
                    float d = Mathf.Sqrt((x - half) * (x - half) + (y - half) * (y - half)) / half;
                    float a = Mathf.Pow(Mathf.Clamp01(1f - d), 2.1f);
                    tex.SetPixel(x, y, new Color(1f, 1f, 1f, a));
                }
            }
            tex.Apply();
            return Sprite.Create(tex, new Rect(0, 0, size, size), new Vector2(0.5f, 0.5f), size);
        }

        private static Sprite CreateCrescentArcSprite(int size)
        {
            var tex = new Texture2D(size, size, TextureFormat.RGBA32, false) { wrapMode = TextureWrapMode.Clamp };
            float half = (size - 1) * 0.5f;
            for (int y = 0; y < size; y++)
            {
                for (int x = 0; x < size; x++)
                {
                    float nx = (x - half) / half;
                    float ny = (y - half) / half;
                    float r = Mathf.Sqrt(nx * nx + ny * ny);
                    float ang = Mathf.Atan2(ny, nx);
                    float ring = Mathf.Clamp01(1f - Mathf.Abs(r - 0.68f) / 0.24f);
                    float sector = Mathf.Clamp01(1f - Mathf.Abs(ang) / 0.92f);
                    float a = ring * sector;
                    tex.SetPixel(x, y, new Color(1f, 1f, 1f, a * a));
                }
            }
            tex.Apply();
            return Sprite.Create(tex, new Rect(0, 0, size, size), new Vector2(0.5f, 0.5f), size);
        }

        private static Sprite CreateSugarFrostSprite(int size)
        {
            var tex = new Texture2D(size, size, TextureFormat.RGBA32, false) { wrapMode = TextureWrapMode.Clamp };
            float half = (size - 1) * 0.5f;
            Color iceCream = new Color(0.96f, 0.98f, 1.00f, 1f);
            Color frostGold = new Color(1.00f, 0.90f, 0.62f, 1f);
            Color softWash = new Color(0.86f, 0.94f, 1.00f, 1f);
            for (int y = 0; y < size; y++)
            {
                for (int x = 0; x < size; x++)
                {
                    float nx = (x - half) / half;
                    float ny = (y - half) / half;
                    float r = Mathf.Sqrt(nx * nx + ny * ny);
                    if (r > 0.98f) { tex.SetPixel(x, y, Color.clear); continue; }
                    float ang = Mathf.Atan2(ny, nx);

                    // Delicate hollow crystalline frost wash (never a flat yellow blob)
                    float wash = Mathf.Clamp01(1f - r / 0.90f) * 0.14f;
                    Color col = softWash;
                    float alpha = wash;

                    // Scalloped 8-point outer crystal rim
                    float outerR = 0.86f + 0.045f * Mathf.Cos(8f * ang);
                    float outerRim = Mathf.Clamp01(1f - Mathf.Abs(r - outerR) / 0.055f);
                    if (outerRim > 0f)
                    {
                        col = Color.Lerp(col, iceCream, outerRim);
                        alpha = Mathf.Max(alpha, outerRim * 0.92f);
                    }

                    // Delicate inner gilded filigree ring
                    float innerRim = Mathf.Clamp01(1f - Mathf.Abs(r - 0.54f) / 0.032f);
                    if (innerRim > 0f)
                    {
                        col = Color.Lerp(col, frostGold, innerRim);
                        alpha = Mathf.Max(alpha, innerRim * 0.72f);
                    }

                    // 8 slender snowflake spokes radiating from inner to outer ring
                    float spokeWave = Mathf.Abs(Mathf.Sin(4f * ang));
                    if (r > 0.24f && r < outerR - 0.02f && spokeWave < 0.09f)
                    {
                        float sStr = (1f - spokeWave / 0.09f) * 0.52f;
                        col = Color.Lerp(col, iceCream, sStr);
                        alpha = Mathf.Max(alpha, sStr);
                    }

                    // 8 sparkling diamond frost stars between inner and outer rings
                    for (int k = 0; k < 8; k++)
                    {
                        float sa = k * (Mathf.PI * 0.25f) + Mathf.PI * 0.125f;
                        float dx = Mathf.Abs(nx - Mathf.Cos(sa) * 0.70f);
                        float dy = Mathf.Abs(ny - Mathf.Sin(sa) * 0.70f);
                        float dm = dx + dy;
                        if (dm < 0.085f)
                        {
                            float star = 1f - dm / 0.085f;
                            col = Color.Lerp(col, frostGold, star);
                            alpha = Mathf.Max(alpha, star * 0.96f);
                        }
                    }

                    col.a = Mathf.Clamp01(alpha * Mathf.Clamp01((0.98f - r) / 0.06f));
                    tex.SetPixel(x, y, col);
                }
            }
            tex.Apply();
            return Sprite.Create(tex, new Rect(0, 0, size, size), new Vector2(0.5f, 0.5f), size);
        }

        private static Sprite CreateWarmHearthSprite(int size)
        {
            var tex = new Texture2D(size, size, TextureFormat.RGBA32, false) { wrapMode = TextureWrapMode.Clamp };
            float half = (size - 1) * 0.5f;
            Color gold = new Color(1.00f, 0.84f, 0.34f, 1f);
            Color vermilion = new Color(0.95f, 0.32f, 0.20f, 1f);
            Color warmCore = new Color(1.00f, 0.93f, 0.68f, 1f);
            for (int y = 0; y < size; y++)
            {
                for (int x = 0; x < size; x++)
                {
                    float nx = (x - half) / half;
                    float ny = (y - half) / half;
                    float r = Mathf.Sqrt(nx * nx + ny * ny);
                    if (r > 0.98f) { tex.SetPixel(x, y, Color.clear); continue; }
                    float ang = Mathf.Atan2(ny, nx);

                    // Nearly transparent center so hero & ground stay crisp!
                    float alpha = r < 0.48f ? 0.04f : Mathf.Clamp01(1f - Mathf.Abs(r - 0.72f) / 0.30f) * 0.14f;
                    Color col = warmCore;

                    // Scalloped auspicious-cloud outer gilded rim
                    float cloudR = 0.86f + 0.045f * Mathf.Sin(12f * ang);
                    float outer = Mathf.Clamp01(1f - Mathf.Abs(r - cloudR) / 0.055f);
                    if (outer > 0f)
                    {
                        col = Color.Lerp(col, gold, outer);
                        alpha = Mathf.Max(alpha, outer * 0.94f);
                    }

                    // Crisp inner warmth ring
                    float inner = Mathf.Clamp01(1f - Mathf.Abs(r - 0.61f) / 0.036f);
                    if (inner > 0f)
                    {
                        col = Color.Lerp(col, vermilion, inner * 0.65f);
                        alpha = Mathf.Max(alpha, inner * 0.76f);
                    }

                    // 12 warm vermilion-gold lantern beads spaced cleanly around the ring
                    for (int k = 0; k < 12; k++)
                    {
                        float ba = k * (Mathf.PI * 2f / 12f);
                        float d = Mathf.Sqrt(Mathf.Pow(nx - Mathf.Cos(ba) * 0.74f, 2f) + Mathf.Pow(ny - Mathf.Sin(ba) * 0.74f, 2f));
                        if (d < 0.058f)
                        {
                            float bead = 1f - d / 0.058f;
                            col = Color.Lerp(vermilion, warmCore, bead * bead);
                            alpha = Mathf.Max(alpha, bead * 0.95f);
                        }
                    }

                    col.a = Mathf.Clamp01(alpha * Mathf.Clamp01((0.98f - r) / 0.05f));
                    tex.SetPixel(x, y, col);
                }
            }
            tex.Apply();
            return Sprite.Create(tex, new Rect(0, 0, size, size), new Vector2(0.5f, 0.5f), size);
        }

        private static Sprite CreateFireRingSprite(int size)
        {
            var tex = new Texture2D(size, size, TextureFormat.RGBA32, false) { wrapMode = TextureWrapMode.Clamp };
            float half = (size - 1) * 0.5f;
            Color crimson = new Color(0.94f, 0.24f, 0.12f, 1f);
            Color orange = new Color(1.00f, 0.54f, 0.16f, 1f);
            Color hotGold = new Color(1.00f, 0.92f, 0.52f, 1f);
            for (int y = 0; y < size; y++)
            {
                for (int x = 0; x < size; x++)
                {
                    float nx = (x - half) / half;
                    float ny = (y - half) / half;
                    float r = Mathf.Sqrt(nx * nx + ny * ny);
                    if (r > 0.98f) { tex.SetPixel(x, y, Color.clear); continue; }
                    float ang = Mathf.Atan2(ny, nx);

                    float wave = 0.78f + 0.11f * Mathf.Sin(14f * ang) * Mathf.Cos(5f * ang);
                    float dist = r - wave;
                    float alpha = 0f;
                    Color col = orange;

                    // Smoky translucent inner glow
                    if (r < wave) alpha = Mathf.Clamp01(r / wave) * 0.18f;

                    // Dynamic outer crimson-orange flame tongues
                    if (dist >= -0.06f && dist <= 0.12f)
                    {
                        float t = 1f - Mathf.Abs(dist - 0.01f) / 0.11f;
                        col = Color.Lerp(crimson, orange, Mathf.Clamp01(1f - dist * 6f));
                        alpha = Mathf.Max(alpha, Mathf.Clamp01(t) * 0.94f);
                    }

                    // Hot golden-white inner shockwave edge
                    float hot = Mathf.Clamp01(1f - Mathf.Abs(dist + 0.05f) / 0.045f);
                    if (hot > 0f)
                    {
                        col = Color.Lerp(col, hotGold, hot);
                        alpha = Mathf.Max(alpha, hot * 0.96f);
                    }

                    col.a = Mathf.Clamp01(alpha * Mathf.Clamp01((0.98f - r) / 0.06f));
                    tex.SetPixel(x, y, col);
                }
            }
            tex.Apply();
            return Sprite.Create(tex, new Rect(0, 0, size, size), new Vector2(0.5f, 0.5f), size);
        }

        private static Sprite CreateWarnRingSprite(int size)
        {
            var tex = new Texture2D(size, size, TextureFormat.RGBA32, false) { wrapMode = TextureWrapMode.Clamp };
            float half = (size - 1) * 0.5f;
            Color warnRed = new Color(1.00f, 0.24f, 0.18f, 1f);
            Color warnGold = new Color(1.00f, 0.78f, 0.30f, 1f);
            for (int y = 0; y < size; y++)
            {
                for (int x = 0; x < size; x++)
                {
                    float nx = (x - half) / half;
                    float ny = (y - half) / half;
                    float r = Mathf.Sqrt(nx * nx + ny * ny);
                    if (r > 0.98f) { tex.SetPixel(x, y, Color.clear); continue; }
                    float ang = Mathf.Atan2(ny, nx);

                    float alpha = r < 0.88f ? 0.10f : 0f;
                    Color col = warnRed;

                    // 16-segment dashed outer warning ring
                    float outer = Mathf.Clamp01(1f - Mathf.Abs(r - 0.88f) / 0.055f);
                    if (outer > 0f && Mathf.Sin(16f * ang) > -0.15f)
                    {
                        col = Color.Lerp(warnRed, warnGold, outer * 0.35f);
                        alpha = Mathf.Max(alpha, outer * 0.95f);
                    }

                    // Thin inner target ring
                    float inner = Mathf.Clamp01(1f - Mathf.Abs(r - 0.35f) / 0.032f);
                    if (inner > 0f)
                    {
                        col = warnGold;
                        alpha = Mathf.Max(alpha, inner * 0.75f);
                    }

                    col.a = Mathf.Clamp01(alpha * Mathf.Clamp01((0.98f - r) / 0.05f));
                    tex.SetPixel(x, y, col);
                }
            }
            tex.Apply();
            return Sprite.Create(tex, new Rect(0, 0, size, size), new Vector2(0.5f, 0.5f), size);
        }

        private static Sprite CreateGlueTrailSprite(int size)
        {
            var tex = new Texture2D(size, size, TextureFormat.RGBA32, false) { wrapMode = TextureWrapMode.Clamp };
            float half = (size - 1) * 0.5f;
            Color caramel = new Color(0.76f, 0.48f, 0.20f, 1f);
            Color hiGloss = new Color(1.00f, 0.82f, 0.48f, 1f);
            for (int y = 0; y < size; y++)
            {
                for (int x = 0; x < size; x++)
                {
                    float nx = (x - half) / half;
                    float ny = (y - half) / half;
                    float edge = 0.72f + 0.14f * Mathf.Sin(nx * 9.5f);
                    float endCap = Mathf.Clamp01((0.96f - Mathf.Abs(nx)) / 0.16f);
                    float side = Mathf.Clamp01((edge - Mathf.Abs(ny)) / 0.18f);
                    float alpha = side * endCap * 0.88f;
                    if (alpha <= 0.01f) { tex.SetPixel(x, y, Color.clear); continue; }
                    float gloss = Mathf.Clamp01(1f - Mathf.Abs(ny - 0.12f * Mathf.Sin(nx * 6f)) / 0.20f);
                    Color col = Color.Lerp(caramel, hiGloss, gloss * 0.52f);
                    col.a = alpha;
                    tex.SetPixel(x, y, col);
                }
            }
            tex.Apply();
            return Sprite.Create(tex, new Rect(0, 0, size, size), new Vector2(0.5f, 0.5f), size);
        }

        private static Sprite CreateJoyRingSprite(int size)
        {
            var tex = new Texture2D(size, size, TextureFormat.RGBA32, false) { wrapMode = TextureWrapMode.Clamp };
            float half = (size - 1) * 0.5f;
            Color glass = new Color(0.10f, 0.14f, 0.26f, 0.34f);
            Color gold = new Color(1.00f, 0.82f, 0.36f, 0.88f);
            Color cream = new Color(1.00f, 0.96f, 0.86f, 0.55f);
            for (int y = 0; y < size; y++)
            {
                for (int x = 0; x < size; x++)
                {
                    float nx = (x - half) / half;
                    float ny = (y - half) / half;
                    float r = Mathf.Sqrt(nx * nx + ny * ny);
                    Color col = new Color(0f, 0f, 0f, 0f);
                    if (r <= 0.92f) col = glass;
                    // Outer gold bevel ring
                    float outer = Mathf.Clamp01(1f - Mathf.Abs(r - 0.90f) / 0.065f);
                    if (outer > 0f) col = Color.Lerp(col, gold, outer);
                    // Subtle inner cream compass ring
                    float inner = Mathf.Clamp01(1f - Mathf.Abs(r - 0.56f) / 0.03f);
                    if (inner > 0f) col = Color.Lerp(col, cream, inner * 0.7f);
                    // Four subtle cardinal compass ticks
                    bool isTick = ((Mathf.Abs(nx) < 0.055f && Mathf.Abs(ny) > 0.70f && Mathf.Abs(ny) < 0.83f) ||
                                   (Mathf.Abs(ny) < 0.055f && Mathf.Abs(nx) > 0.70f && Mathf.Abs(nx) < 0.83f));
                    if (isTick) col = Color.Lerp(col, gold, 0.85f);
                    tex.SetPixel(x, y, col);
                }
            }
            tex.Apply();
            return Sprite.Create(tex, new Rect(0, 0, size, size), new Vector2(0.5f, 0.5f), size);
        }

        private static Sprite CreateJoyThumbSprite(int size)
        {
            var tex = new Texture2D(size, size, TextureFormat.RGBA32, false) { wrapMode = TextureWrapMode.Clamp };
            float half = (size - 1) * 0.5f;
            Color crimsonCore = new Color(0.82f, 0.22f, 0.18f, 0.95f);
            Color crimsonHi = new Color(0.96f, 0.36f, 0.26f, 0.96f);
            Color goldRim = new Color(1.00f, 0.82f, 0.34f, 0.98f);
            Color creamCenter = new Color(1.00f, 0.94f, 0.78f, 0.92f);
            for (int y = 0; y < size; y++)
            {
                for (int x = 0; x < size; x++)
                {
                    float nx = (x - half) / half;
                    float ny = (y - half) / half;
                    float r = Mathf.Sqrt(nx * nx + ny * ny);
                    if (r > 0.96f) { tex.SetPixel(x, y, Color.clear); continue; }
                    float shade = Mathf.Clamp01(0.5f + ny * 0.38f - nx * 0.16f);
                    Color col = Color.Lerp(crimsonCore, crimsonHi, shade);
                    float rim = Mathf.Clamp01(1f - Mathf.Abs(r - 0.84f) / 0.11f);
                    col = Color.Lerp(col, goldRim, rim);
                    float dot = Mathf.Clamp01(1f - r / 0.30f);
                    col = Color.Lerp(col, creamCenter, dot * 0.82f);
                    float aa = Mathf.Clamp01((0.96f - r) / 0.06f);
                    col.a *= aa;
                    tex.SetPixel(x, y, col);
                }
            }
            tex.Apply();
            return Sprite.Create(tex, new Rect(0, 0, size, size), new Vector2(0.5f, 0.5f), size);
        }

        private static Sprite CreateProceduralQuadSprite(int size)
        {
            var tex = new Texture2D(size, size, TextureFormat.RGBA32, false);
            var cols = new Color[size * size];
            for (int i = 0; i < cols.Length; i++) cols[i] = Color.white;
            tex.SetPixels(cols);
            tex.Apply();
            return Sprite.Create(tex, new Rect(0, 0, size, size), new Vector2(0.5f, 0.5f), size);
        }
    }
}
