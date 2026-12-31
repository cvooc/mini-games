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
        private const float GroundHalfSize = 26.2f; // 52.4m x 52.4m finite arena matching MapLayout.HalfWidth/Height
        private const float GroundTiles = 14f;      // crisp static painted floor tiles (zero sliding!)
        private const int MaxDamageTexts = 48;
        private const int MaxConfetti = 72;

        public readonly DioramaDebugConfig DebugCfg = new DioramaDebugConfig();
        private Light _sunLight;

        private Camera _cam;
        private Transform _worldRoot;
        private Transform _craftedMapRoot;
        private MeshRenderer _groundRenderer;
        private MeshRenderer _apronRenderer;
        private Material _groundMat;
        private Material _apronMat;
        private Material _waterMat;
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
        private Sprite _coupletBeamSprite;
        private Sprite _sparklerBeamSprite;
        private Sprite _reunionChainSprite;
        private Sprite _fanRibbonArcSprite;
        private Sprite _fanFullCircleRibbonSprite;
        private Sprite _cannonShellSprite;
        private Sprite _kaleidoShellSprite;
        private Sprite _featherDartSprite;
        private Sprite _featherBloomSprite;
        private Sprite _talismanBoltSprite;
        private Sprite _talismanBoltEvoSprite;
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
        public Sprite SugarFrostSprite => _sugarFrostSprite;
        public Sprite WarmHearthSprite => _warmHearthSprite;
        public Sprite FireRingSprite => _fireRingSprite;
        public Sprite WarnRingSprite => _warnRingSprite;
        public Sprite CoupletBeamSprite => _coupletBeamSprite;
        public Sprite SparklerBeamSprite => _sparklerBeamSprite;
        public Sprite ReunionChainSprite => _reunionChainSprite;
        public Sprite CrescentSprite => _crescentSprite;
        public Sprite FanRibbonArcSprite => _fanRibbonArcSprite;
        public Sprite FanFullCircleRibbonSprite => _fanFullCircleRibbonSprite;
        public Sprite CannonShellSprite => _cannonShellSprite;
        public Sprite KaleidoShellSprite => _kaleidoShellSprite;
        public Sprite FeatherDartSprite => _featherDartSprite;
        public Sprite FeatherBloomSprite => _featherBloomSprite;
        public Sprite TalismanBoltSprite => _talismanBoltSprite;
        public Sprite TalismanBoltEvoSprite => _talismanBoltEvoSprite;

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

        private readonly Dictionary<int, StandeeObj> _destructibleViews = new Dictionary<int, StandeeObj>();
        private readonly Stack<StandeeObj> _destructiblePool = new Stack<StandeeObj>();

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

        public bool IsStudioMode { get; private set; }
        public Transform WorldRoot => _worldRoot;
        public Material UnlitSpriteMaterial => _unlitSpriteMat;
        public Sprite QuadSprite => _quadSprite;
        private Vector3 _worldOrigin = Vector3.zero;
        private bool _studioHeroForcedHidden;
        private Material _studioGridMat;
        private Texture2D _studioGridTex;

        public int ActivePropCount => _activeProps.Count;
        public int ActiveVfxCount => _activeConfetti.Count + _activeSlashes.Count + _activeTexts.Count;

        private sealed class StudioCameraHook : MonoBehaviour
        {
            public Light SunLight;
            private bool _savedFog;
            private AmbientMode _savedAmbMode;
            private Color _savedSky, _savedEq, _savedGrd;
            private Color _savedSunColor;
            private float _savedSunIntensity;

            private void OnPreRender()
            {
                _savedFog = RenderSettings.fog;
                _savedAmbMode = RenderSettings.ambientMode;
                _savedSky = RenderSettings.ambientSkyColor;
                _savedEq = RenderSettings.ambientEquatorColor;
                _savedGrd = RenderSettings.ambientGroundColor;

                RenderSettings.fog = false;
                RenderSettings.ambientMode = AmbientMode.Trilight;
                RenderSettings.ambientSkyColor = new Color(0.94f, 0.96f, 0.99f, 1f);
                RenderSettings.ambientEquatorColor = new Color(0.92f, 0.94f, 0.97f, 1f);
                RenderSettings.ambientGroundColor = new Color(0.88f, 0.91f, 0.95f, 1f);

                if (SunLight != null)
                {
                    _savedSunColor = SunLight.color;
                    _savedSunIntensity = SunLight.intensity;
                    SunLight.color = new Color(1.00f, 0.99f, 0.97f, 1f);
                    SunLight.intensity = 1.05f;
                }
            }

            private void OnPostRender()
            {
                RenderSettings.fog = _savedFog;
                RenderSettings.ambientMode = _savedAmbMode;
                RenderSettings.ambientSkyColor = _savedSky;
                RenderSettings.ambientEquatorColor = _savedEq;
                RenderSettings.ambientGroundColor = _savedGrd;
                if (SunLight != null)
                {
                    SunLight.color = _savedSunColor;
                    SunLight.intensity = _savedSunIntensity;
                }
            }
        }

        public void InitializeAsStudio(Camera studioCam, Vector3 origin, PopupBookWorldView sharedSource, bool buildDefaultFloor = true)
        {
            IsStudioMode = true;
            _cam = studioCam;
            _worldOrigin = origin;
            _sunLight = sharedSource != null ? sharedSource._sunLight : null;
            _spriteShader = Shader.Find("Sprites/Default");
            _unlitSpriteMat = new Material(_spriteShader);

            // Share all procedural textures zero-duplication so visuals match gameplay 1:1
            if (sharedSource != null)
            {
                _circleSprite = sharedSource._circleSprite;
                _softGlowSprite = sharedSource._softGlowSprite;
                _quadSprite = sharedSource._quadSprite;
                _crescentSprite = sharedSource._crescentSprite;
                _sugarFrostSprite = sharedSource._sugarFrostSprite;
                _warmHearthSprite = sharedSource._warmHearthSprite;
                _fireRingSprite = sharedSource._fireRingSprite;
                _warnRingSprite = sharedSource._warnRingSprite;
                _glueTrailSprite = sharedSource._glueTrailSprite;
                _coupletBeamSprite = sharedSource._coupletBeamSprite;
                _sparklerBeamSprite = sharedSource._sparklerBeamSprite;
                _reunionChainSprite = sharedSource._reunionChainSprite;
                _fanRibbonArcSprite = sharedSource._fanRibbonArcSprite;
                _fanFullCircleRibbonSprite = sharedSource._fanFullCircleRibbonSprite;
                _cannonShellSprite = sharedSource._cannonShellSprite;
                _kaleidoShellSprite = sharedSource._kaleidoShellSprite;
                _featherDartSprite = sharedSource._featherDartSprite;
                _featherBloomSprite = sharedSource._featherBloomSprite;
                _talismanBoltSprite = sharedSource._talismanBoltSprite;
                _talismanBoltEvoSprite = sharedSource._talismanBoltEvoSprite;
                _dmgFont = sharedSource._dmgFont;
            }

            // Crisp bright standee material for pure white studio lighting
            BuildPapercraftMaterials();
            if (_standeeMat != null)
            {
                if (_standeeMat.HasProperty("_ShadowLeak"))
                    _standeeMat.SetColor("_ShadowLeak", new Color(0.84f, 0.88f, 0.94f, 1f));
                if (_standeeMat.HasProperty("_Wrap"))
                    _standeeMat.SetFloat("_Wrap", 0.58f);
            }

            _worldRoot = new GameObject("VfxStudioWorld").transform;
            _worldRoot.SetParent(transform, false);
            _worldRoot.position = _worldOrigin;

            if (buildDefaultFloor) CreateStudioGridPlane();
            CreateHeroStandee();

            if (_cam != null)
            {
                _cam.clearFlags = CameraClearFlags.SolidColor;
                _cam.backgroundColor = new Color(0.95f, 0.965f, 0.985f, 1f);
                _cam.nearClipPlane = 0.5f;
                _cam.farClipPlane = 75f;
                _cam.fieldOfView = 30f;
                var hook = _cam.GetComponent<StudioCameraHook>() ?? _cam.gameObject.AddComponent<StudioCameraHook>();
                hook.SunLight = _sunLight;
            }
        }

        public void SetHeroVisible(bool visible)
        {
            _studioHeroForcedHidden = !visible;
            if (_heroRoot != null) _heroRoot.gameObject.SetActive(visible);
        }

        public void SyncStudioCamera(Vector3 focusLocalOffset, float tiltDeg, float yawDeg, float distanceM)
        {
            if (_cam == null) return;
            Vector3 focusWorld = _worldOrigin + focusLocalOffset;
            float tiltRad = Mathf.Clamp(tiltDeg, 12f, 82f) * Mathf.Deg2Rad;
            float yawRad = yawDeg * Mathf.Deg2Rad;
            float horiz = distanceM * Mathf.Cos(tiltRad);
            float y = distanceM * Mathf.Sin(tiltRad);
            Vector3 offset = new Vector3(Mathf.Sin(yawRad) * horiz, y, -Mathf.Cos(yawRad) * horiz);
            _cam.transform.position = focusWorld + offset;
            _cam.transform.LookAt(focusWorld, Vector3.up);
        }

        private void CreateStudioGridPlane()
        {
            // 128x128 tileable 1m wireframe grid texture (crisp light white floor + 1m slate line + 0.5m sub-grid)
            const int sz = 128;
            _studioGridTex = new Texture2D(sz, sz, TextureFormat.RGBA32, true)
            {
                wrapMode = TextureWrapMode.Repeat,
                filterMode = FilterMode.Trilinear
            };
            Color bg = new Color(0.949f, 0.961f, 0.980f, 1f);       // #F2F5FA
            Color major = new Color(0.761f, 0.812f, 0.878f, 1f);    // #C2CFE0
            Color minor = new Color(0.886f, 0.914f, 0.949f, 1f);    // #E2E9F2

            for (int y = 0; y < sz; y++)
            {
                for (int x = 0; x < sz; x++)
                {
                    bool isMajor = x <= 1 || y <= 1 || x == sz - 1 || y == sz - 1;
                    bool isMinor = Mathf.Abs(x - 64) <= 0 || Mathf.Abs(y - 64) <= 0;
                    _studioGridTex.SetPixel(x, y, isMajor ? major : (isMinor ? minor : bg));
                }
            }
            _studioGridTex.Apply();

            var plane = new GameObject("StudioGridPlane");
            plane.transform.SetParent(_worldRoot, false);
            plane.transform.localPosition = Vector3.zero;
            var mf = plane.AddComponent<MeshFilter>();
            var mr = plane.AddComponent<MeshRenderer>();

            const float h = 22f; // 44m x 44m
            const float rep = 44f; // 1 tile = 1.0m
            var mesh = new Mesh
            {
                name = "StudioWhiteGridQuad",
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
                    new Vector2(rep, 0f),
                    new Vector2(0f, rep),
                    new Vector2(rep, rep),
                },
                triangles = new[] { 0, 2, 1, 2, 3, 1 }
            };
            mesh.RecalculateBounds();
            mf.sharedMesh = mesh;

            _studioGridMat = new Material(Shader.Find("Unlit/Texture") ?? _spriteShader)
            {
                mainTexture = _studioGridTex
            };
            mr.sharedMaterial = _studioGridMat;
            mr.shadowCastingMode = ShadowCastingMode.Off;
            mr.receiveShadows = false;

            // Subtle X / Z origin crosshair reference axes (zero clutter)
            var axisX = new GameObject("AxisX");
            axisX.transform.SetParent(_worldRoot, false);
            axisX.transform.localPosition = new Vector3(0f, 0.008f, 0f);
            axisX.transform.localRotation = Quaternion.Euler(90f, 0f, 0f);
            axisX.transform.localScale = new Vector3(16f, 0.055f, 1f);
            var axSr = axisX.AddComponent<SpriteRenderer>();
            axSr.sharedMaterial = _unlitSpriteMat;
            axSr.sprite = _quadSprite;
            axSr.color = new Color(0.84f, 0.42f, 0.40f, 0.45f);
            axSr.sortingOrder = 0;

            var axisZ = new GameObject("AxisZ");
            axisZ.transform.SetParent(_worldRoot, false);
            axisZ.transform.localPosition = new Vector3(0f, 0.008f, 0f);
            axisZ.transform.localRotation = Quaternion.Euler(90f, 0f, 0f);
            axisZ.transform.localScale = new Vector3(0.055f, 16f, 1f);
            var azSr = axisZ.AddComponent<SpriteRenderer>();
            azSr.sharedMaterial = _unlitSpriteMat;
            azSr.sprite = _quadSprite;
            azSr.color = new Color(0.32f, 0.56f, 0.84f, 0.45f);
            azSr.sortingOrder = 0;
        }

        private void OnDestroy()
        {
            if (IsStudioMode)
            {
                if (_studioGridMat != null) Destroy(_studioGridMat);
                if (_studioGridTex != null) Destroy(_studioGridTex);
                if (_unlitSpriteMat != null) Destroy(_unlitSpriteMat);
                if (_standeeMat != null) Destroy(_standeeMat);
            }
        }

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
            _coupletBeamSprite = CreateCoupletInkBeamSprite(256, 64);
            _sparklerBeamSprite = CreateSparklerBeamSprite(256, 64);
            _reunionChainSprite = CreateReunionChainSprite(256, 64);
            _fanRibbonArcSprite = CreateFanRibbonArcSprite(160);
            _fanFullCircleRibbonSprite = CreateFanFullCircleRibbonSprite(192);
            _cannonShellSprite = CreateCannonShellSprite(96, 64, evolved: false);
            _kaleidoShellSprite = CreateCannonShellSprite(96, 64, evolved: true);
            _featherDartSprite = CreateFeatherDartSprite(96, 64, evolved: false);
            _featherBloomSprite = CreateFeatherDartSprite(96, 64, evolved: true);
            _talismanBoltSprite = CreateTalismanBoltSprite(96, 64, evolved: false);
            _talismanBoltEvoSprite = CreateTalismanBoltSprite(96, 64, evolved: true);
            JoyRingSprite = CreateJoyRingSprite(128);
            JoyThumbSprite = CreateJoyThumbSprite(96);
            _dmgFont = Resources.Load<Font>("Fonts/GameFont");

            BuildPapercraftMaterials();
            ConfigureLightingAndAtmosphere();

            _worldRoot = new GameObject("PopupBookWorld").transform;
            _worldRoot.SetParent(transform, false);

            _craftedMapRoot = new GameObject("CraftedMapRoot").transform;
            _craftedMapRoot.SetParent(_worldRoot, false);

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
                BuildCraftedStageMap(MapLayout.CreateForStage(_activeStageId));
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
            if (_apronMat != null) _apronMat.color = fogCol;
            if (_waterMat != null)
            {
                _waterMat.color = _activeStageId == "M02"
                    ? new Color(0.86f, 0.94f, 0.96f, 1f)
                    : (_activeStageId == "M03" ? new Color(0.80f, 0.96f, 0.98f, 1f) : Color.white);
            }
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

            foreach (var kv in _destructibleViews) ReleaseStandee(kv.Value, _destructiblePool);
            _destructibleViews.Clear();

            foreach (var kv in _projViews) { kv.Value.Go.SetActive(false); _projPool.Push(kv.Value); }
            _projViews.Clear();

            foreach (var kv in _zoneViews) { kv.Value.gameObject.SetActive(false); _zonePool.Push(kv.Value); }
            _zoneViews.Clear();

            if (!IsStudioMode)
                BuildCraftedStageMap(MapLayout.CreateForStage(_activeStageId));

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
            if (_heroRoot != null) _heroRoot.position = _worldOrigin;
        }

        public void Sync(RunSimulation sim, float dt)
        {
            if (sim == null)
            {
                if (_heroRoot != null) _heroRoot.gameObject.SetActive(false);
                return;
            }

            _simVisualTime += dt;
            if (!IsStudioMode && _activeStageId != sim.Stage.Id) ApplyStageTheme(sim.Stage.Id);
            if (_heroRoot != null) _heroRoot.gameObject.SetActive(!_studioHeroForcedHidden);

            Vector3 heroPos = ToWorld(sim.PlayerX, sim.PlayerY);
            if (sim.LastMoveDir.LengthSq > 0.01f) _lastHeroDir = sim.LastMoveDir;

            if (!IsStudioMode && _waterMat != null && dt > 0f)
            {
                Vector2 off = _waterMat.mainTextureOffset;
                off.x += 0.035f * dt;
                off.y += 0.012f * dt;
                _waterMat.mainTextureOffset = off;
            }

            // Gentle pop-up spring settle for handcrafted stage props
            foreach (var kv in _activeProps)
            {
                var prop = kv.Value;
                if (Mathf.Abs(prop.FoldAngleDeg) > 0.05f || Mathf.Abs(prop.FoldVel) > 0.05f)
                {
                    float force = -prop.FoldAngleDeg * 140f;
                    prop.FoldVel = (prop.FoldVel + force * dt) * Mathf.Exp(-12f * dt);
                    prop.FoldAngleDeg += prop.FoldVel * dt;
                    if (prop.HingePivot != null)
                        prop.HingePivot.localRotation = Quaternion.Euler(prop.FoldAngleDeg, 0f, 0f);
                }
            }

            // Clean single-sheet multi-directional hero standee
            UpdateHero(sim, heroPos, dt);

            SyncEnemies(sim, dt);
            SyncDestructibles(sim);
            SyncPickups(sim);
            SyncProjectiles(sim);
            SyncGroundZones(sim, dt);
            UpdateFloatingTexts(dt);
            UpdateConfetti(dt);
            UpdateSlashes(dt);

            // Snappy 45-degree camera follow (stays responsive even while DebugFreeze is active; Studio manages its own orbit camera)
            if (!IsStudioMode && _cam != null)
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
                    SpawnDamageText(wp + Vector3.up * 1.0f, ((int)ev.Value).ToString(), IsStudioMode ? new Color(0.86f, 0.28f, 0.14f, 1f) : new Color(1.00f, 0.90f, 0.48f, 1f), 0.30f);
                    break;
                case FxEventType.PlayerHit:
                    SpawnDamageText(wp + Vector3.up * 1.25f, $"-{(int)ev.Value}", new Color(1.00f, 0.30f, 0.28f, 1f), 0.36f);
                    break;
                case FxEventType.PickupHeal:
                    SpawnDamageText(wp + Vector3.up * 1.35f, $"+{(int)ev.Value}", new Color(0.42f, 1.00f, 0.56f, 1f), 0.32f);
                    break;
                case FxEventType.PickupFortune:
                    if (ev.VisualId == "ITEM04")
                        SpawnDamageText(wp + Vector3.up * 1.15f, $"+{(int)ev.Value} 福", new Color(1.00f, 0.88f, 0.32f, 1f), 0.32f);
                    break;
                case FxEventType.WeaponFired:
                    if (ev.VisualId == "W01" || ev.VisualId == "WE01")
                        SpawnFanSweepVfx(wp + Vector3.up * 0.55f, ev.VisualId == "WE01", _lastHeroDir, ev.Value);
                    else if (ev.VisualId == "W10" || ev.VisualId == "WE10")
                    {
                        Vector3 muzzle = wp + new Vector3(_lastHeroDir.X * 0.55f, 0.62f, _lastHeroDir.Y * 0.55f);
                        SpawnAmbientMote(muzzle, ev.VisualId == "WE10" ? new Color(1.00f, 0.90f, 0.42f, 0.96f) : new Color(1.00f, 0.64f, 0.24f, 0.95f));
                        SpawnAmbientMote(muzzle + new Vector3(0.08f, 0.06f, 0.08f), new Color(1.00f, 0.96f, 0.78f, 0.92f));
                    }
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
                    if (ev.VisualId == "W13" || ev.VisualId == "WE13")
                    {
                        SpawnAuraVfx(wp + Vector3.up * 0.22f, Mathf.Max(1.1f, ev.Value * WorldScale * 1.15f), new Color(1.00f, 0.92f, 0.52f, 0.95f), _fanFullCircleRibbonSprite);
                        SpawnCandyHopVfx(wp + Vector3.up * 0.45f, ev.VisualId == "WE13");
                    }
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

            // Outer dark mist apron plane extending past map walls so edges fade smoothly into night fog
            var apron = new GameObject("OuterMistApron");
            apron.transform.SetParent(_worldRoot, false);
            apron.transform.position = new Vector3(0f, -0.025f, 0f);
            var amf = apron.AddComponent<MeshFilter>();
            _apronRenderer = apron.AddComponent<MeshRenderer>();
            const float ah = 58f;
            var am = new Mesh
            {
                name = "OuterApronQuad",
                vertices = new[] { new Vector3(-ah, 0f, -ah), new Vector3(ah, 0f, -ah), new Vector3(-ah, 0f, ah), new Vector3(ah, 0f, ah) },
                normals = new[] { Vector3.up, Vector3.up, Vector3.up, Vector3.up },
                uv = new[] { Vector2.zero, Vector2.right, Vector2.up, Vector2.one },
                triangles = new[] { 0, 2, 1, 2, 3, 1 }
            };
            am.RecalculateBounds();
            amf.sharedMesh = am;
            _apronMat = new Material(Shader.Find("Unlit/Color") ?? _spriteShader) { color = RenderSettings.fogColor };
            _apronRenderer.sharedMaterial = _apronMat;
            _apronRenderer.shadowCastingMode = ShadowCastingMode.Off;

            // Shared animated watercolor water material
            var waterTex = Resources.Load<Texture2D>("Art/Stage/water_tile");
            _waterMat = new Material(Shader.Find("Unlit/Texture") ?? _spriteShader);
            if (waterTex != null)
            {
                waterTex.wrapMode = TextureWrapMode.Repeat;
                _waterMat.mainTexture = waterTex;
            }
        }

        private void BuildCraftedStageMap(MapLayout layout)
        {
            if (_craftedMapRoot == null || layout == null) return;
            for (int i = _craftedMapRoot.childCount - 1; i >= 0; i--)
                Destroy(_craftedMapRoot.GetChild(i).gameObject);
            _activeProps.Clear();

            // 1. Animated Watercolor Water Meshes + Stone Embankments
            for (int i = 0; i < layout.WaterRects.Count; i++)
            {
                var w = layout.WaterRects[i];
                float wx0 = w.MinX * WorldScale, wx1 = w.MaxX * WorldScale;
                float wz0 = w.MinY * WorldScale, wz1 = w.MaxY * WorldScale;
                float ww = Mathf.Max(0.5f, wx1 - wx0);
                float wh = Mathf.Max(0.5f, wz1 - wz0);
                float uRep = ww / 4.2f;
                float vRep = wh / 4.2f;

                var wGo = new GameObject($"Water_{i}");
                wGo.transform.SetParent(_craftedMapRoot, false);
                wGo.transform.position = new Vector3((wx0 + wx1) * 0.5f, 0.03f, (wz0 + wz1) * 0.5f);
                var mf = wGo.AddComponent<MeshFilter>();
                var mr = wGo.AddComponent<MeshRenderer>();
                float hw = ww * 0.5f, hh = wh * 0.5f;
                var mesh = new Mesh
                {
                    vertices = new[] { new Vector3(-hw, 0f, -hh), new Vector3(hw, 0f, -hh), new Vector3(-hw, 0f, hh), new Vector3(hw, 0f, hh) },
                    normals = new[] { Vector3.up, Vector3.up, Vector3.up, Vector3.up },
                    uv = new[] { new Vector2(0f, 0f), new Vector2(uRep, 0f), new Vector2(0f, vRep), new Vector2(uRep, vRep) },
                    triangles = new[] { 0, 2, 1, 2, 3, 1 }
                };
                mesh.RecalculateBounds();
                mf.sharedMesh = mesh;
                mr.sharedMaterial = _waterMat;
                mr.shadowCastingMode = ShadowCastingMode.Off;

                // Subtle stone embankment strips framing water body
                Color bankCol = _activeStageId == "M02" ? new Color(0.54f, 0.40f, 0.30f, 1f) : new Color(0.60f, 0.58f, 0.54f, 1f);
                CreateEmbankmentStrip($"BankN_{i}", new Vector3((wx0 + wx1) * 0.5f, 0.042f, wz1 + 0.14f), new Vector3(ww + 0.4f, 0.32f, 1f), bankCol);
                CreateEmbankmentStrip($"BankS_{i}", new Vector3((wx0 + wx1) * 0.5f, 0.042f, wz0 - 0.14f), new Vector3(ww + 0.4f, 0.32f, 1f), bankCol);
                CreateEmbankmentStrip($"BankW_{i}", new Vector3(wx0 - 0.14f, 0.042f, (wz0 + wz1) * 0.5f), new Vector3(0.32f, wh + 0.4f, 1f), bankCol);
                CreateEmbankmentStrip($"BankE_{i}", new Vector3(wx1 + 0.14f, 0.042f, (wz0 + wz1) * 0.5f), new Vector3(0.32f, wh + 0.4f, 1f), bankCol);
            }

            // 2. Passable Bridge Decks + Papercraft Bridge Arch Standees
            for (int i = 0; i < layout.Bridges.Count; i++)
            {
                var b = layout.Bridges[i];
                float bx = b.X * WorldScale, bz = b.Y * WorldScale;
                float bw = b.Width * WorldScale, bl = b.Length * WorldScale;
                bool isWood = b.SpritePath != null && b.SpritePath.Contains("wood");

                var deck = new GameObject($"BridgeDeck_{i}");
                deck.transform.SetParent(_craftedMapRoot, false);
                deck.transform.position = new Vector3(bx, 0.06f, bz);
                deck.transform.rotation = Quaternion.Euler(90f, 0f, 0f);
                deck.transform.localScale = b.IsVertical ? new Vector3(bw, bl, 1f) : new Vector3(bl, bw, 1f);
                var dsr = deck.AddComponent<SpriteRenderer>();
                dsr.sharedMaterial = _unlitSpriteMat;
                dsr.sprite = _quadSprite;
                dsr.color = isWood ? new Color(0.62f, 0.34f, 0.20f, 1f) : new Color(0.68f, 0.65f, 0.58f, 1f);
                dsr.sortingOrder = 2;

                // Decorative plank / flagstone cross-stripes along the bridge deck so it reads unmistakably as a crafted bridge
                int slats = Mathf.Max(5, Mathf.RoundToInt(bl / 0.58f));
                Color slatCol = isWood ? new Color(0.46f, 0.24f, 0.14f, 0.90f) : new Color(0.50f, 0.48f, 0.44f, 0.85f);
                for (int s = 1; s < slats; s++)
                {
                    float frac = s / (float)slats - 0.5f;
                    if (b.IsVertical)
                        CreateEmbankmentStrip($"Slat_{i}_{s}", new Vector3(bx, 0.072f, bz + frac * bl), new Vector3(bw * 0.88f, 0.08f, 1f), slatCol);
                    else
                        CreateEmbankmentStrip($"Slat_{i}_{s}", new Vector3(bx + frac * bl, 0.072f, bz), new Vector3(0.08f, bw * 0.88f, 1f), slatCol);
                }

                // Carved side rails + glowing golden-red corner lantern posts framing BOTH bridge ends (never blocking the center deck!)
                Color railCol = isWood ? new Color(0.76f, 0.20f, 0.16f, 1f) : new Color(0.86f, 0.82f, 0.74f, 1f);
                Color postCol = isWood ? new Color(0.96f, 0.74f, 0.26f, 1f) : new Color(0.96f, 0.78f, 0.34f, 1f);
                if (b.IsVertical)
                {
                    float rx = bw * 0.46f;
                    CreateEmbankmentStrip($"BridgeRailL_{i}", new Vector3(bx - rx, 0.10f, bz), new Vector3(0.28f, bl, 1f), railCol);
                    CreateEmbankmentStrip($"BridgeRailR_{i}", new Vector3(bx + rx, 0.10f, bz), new Vector3(0.28f, bl, 1f), railCol);
                    // 4 glowing finial lantern bollards at bridge corners
                    foreach (float sx in new[] { -rx, rx })
                    {
                        foreach (float sz in new[] { -bl * 0.44f, 0f, bl * 0.44f })
                        {
                            var post = new GameObject($"BridgePost_{i}");
                            post.transform.SetParent(_craftedMapRoot, false);
                            post.transform.position = new Vector3(bx + sx, 0.34f, bz + sz);
                            post.transform.localScale = new Vector3(0.32f, 0.68f, 0.32f);
                            var psr = post.AddComponent<SpriteRenderer>();
                            psr.sharedMaterial = _unlitSpriteMat;
                            psr.sprite = _quadSprite;
                            psr.color = railCol;
                            psr.sortingOrder = 10;

                            var cap = new GameObject($"BridgeCap_{i}");
                            cap.transform.SetParent(_craftedMapRoot, false);
                            cap.transform.position = new Vector3(bx + sx, 0.74f, bz + sz);
                            cap.transform.localScale = new Vector3(0.34f, 0.34f, 1f);
                            var csr = cap.AddComponent<SpriteRenderer>();
                            csr.sharedMaterial = _unlitSpriteMat;
                            csr.sprite = _circleSprite;
                            csr.color = postCol;
                            csr.sortingOrder = 11;
                        }
                    }
                    AddGroundGlowDecal(_craftedMapRoot, new Vector3(bx, 0f, bz), bw * 1.4f, _stageGlowColor);
                }
                else
                {
                    CreateEmbankmentStrip($"BridgeRailB_{i}", new Vector3(bx, 0.10f, bz - bw * 0.46f), new Vector3(bl, 0.28f, 1f), railCol);
                    CreateEmbankmentStrip($"BridgeRailT_{i}", new Vector3(bx, 0.10f, bz + bw * 0.46f), new Vector3(bl, 0.28f, 1f), railCol);
                    var archGo = new GameObject($"BridgeArch_{i}");
                    archGo.transform.SetParent(_craftedMapRoot, false);
                    archGo.transform.position = new Vector3(bx, 0f, bz - bw * 0.46f);
                    BuildUprightCutoutProp(archGo.transform, b.SpritePath, 0.92f, 0f, 6, out _);
                }
            }

            // 3. Handcrafted Architecture, Gates, Lanterns, Walls & Trees
            for (int i = 0; i < layout.Props.Count; i++)
            {
                var p = layout.Props[i];
                var root = new GameObject(p.Id ?? $"MapProp_{i}");
                root.transform.SetParent(_craftedMapRoot, false);
                root.transform.position = new Vector3(p.X * WorldScale, 0f, p.Y * WorldScale);

                var hinge = new GameObject("HingePivot").transform;
                hinge.SetParent(root.transform, false);

                float baseHeight;
                Transform visualHolder = p.IsSlottedCross
                    ? BuildSlottedCrossProp(hinge, p.SpritePath, p.Scale * DebugCfg.propScale, p.YawDeg, p.SortOrder, out baseHeight)
                    : BuildUprightCutoutProp(hinge, p.SpritePath, p.Scale * DebugCfg.propScale, p.YawDeg, p.SortOrder, out baseHeight, flipX: p.FlipX);
                baseHeight /= Mathf.Max(0.01f, DebugCfg.propScale);

                if (p.GlowRadius > 0.05f)
                    AddGroundGlowDecal(root.transform, new Vector3(0f, 0f, -0.35f), p.GlowRadius, _stageGlowColor);

                _activeProps[p.Id ?? $"MapProp_{i}"] = new SceneryPropObj
                {
                    Go = root,
                    HingePivot = hinge,
                    VisualHolder = visualHolder,
                    BaseScale = p.Scale,
                    BaseHeight = baseHeight,
                    FoldAngleDeg = 0f,
                    FoldVel = 0f
                };
            }
        }

        private void CreateEmbankmentStrip(string name, Vector3 pos, Vector3 scale, Color color)
        {
            var go = new GameObject(name);
            go.transform.SetParent(_craftedMapRoot, false);
            go.transform.position = pos;
            go.transform.rotation = Quaternion.Euler(90f, 0f, 0f);
            go.transform.localScale = scale;
            var sr = go.AddComponent<SpriteRenderer>();
            sr.sharedMaterial = _unlitSpriteMat;
            sr.sprite = _quadSprite;
            sr.color = color;
            sr.sortingOrder = 2;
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

            if (!IsStudioMode)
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

            Sprite frontSpr = LoadSprite($"Art/Heroes/{heroId}_front");
            if (frontSpr != null)
            {
                if (sim.PlayerHitAnimTimer > 0f)
                {
                    spr = LoadSprite($"Art/Heroes/{heroId}_hit") ?? frontSpr;
                }
                else if (sim.PlayerAttackAnimTimer > 0f)
                {
                    spr = LoadSprite($"Art/Heroes/{heroId}_attack") ?? frontSpr;
                }
                else
                {
                    float dx = sim.LastMoveDir.X;
                    float dy = sim.LastMoveDir.Y;
                    if (Mathf.Abs(dy) > Mathf.Abs(dx) * 1.15f)
                    {
                        spr = dy > 0f ? (LoadSprite($"Art/Heroes/{heroId}_back") ?? frontSpr) : frontSpr;
                        flipX = false;
                    }
                    else if (sim.PlayerIsMoving)
                    {
                        bool walkB = (Mathf.FloorToInt(sim.PlayerMoveAnimTimer * 8f) % 2) == 1;
                        spr = LoadSprite(walkB ? $"Art/Heroes/{heroId}_side_walk" : $"Art/Heroes/{heroId}_side") ?? frontSpr;
                    }
                    else
                    {
                        spr = LoadSprite($"Art/Heroes/{heroId}_side") ?? frontSpr;
                    }
                }
            }
            else
            {
                spr = LoadSprite($"Art/Heroes/{heroId}") ?? LoadSprite("Art/Heroes/C01_idle");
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

            float hop = heroId == "C03"
                ? (0.14f + Mathf.Sin(_simVisualTime * 11f) * 0.08f)
                : (sim.PlayerIsMoving ? Mathf.Abs(Mathf.Sin(sim.PlayerMoveAnimTimer * 14f)) * 0.14f : Mathf.Sin(_simVisualTime * 2.5f) * 0.02f);
            // Unified meter scale: all 6 heroes stand at cohesive ~1.55m tall * DebugCfg.heroScale
            float baseScale = 0.64f * DebugCfg.heroScale;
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

                // Unified meter scale normalized against actual sprite bounds (so 512px B01 = exact 3.20m, NOT 6.40m!)
                float targetScale = (e.DefId == "B01" ? 1.25f : (e.DefId == "EL01" ? 0.88f : 0.50f)) * DebugCfg.enemyScale;
                if (e.Kind == EnemyKind.Split) targetScale *= 0.72f;
                if (e.IsEnhanced) targetScale *= 1.16f;
                float spriteRefH = view.Sr.sprite != null ? Mathf.Max(0.5f, view.Sr.sprite.bounds.size.y) : 2.56f;
                float baseScale = targetScale * (2.56f / spriteRefH);

                float squash = e.HitReactionTimer > 0f ? 1.14f : 1f;
                float halfH = view.Sr.sprite != null ? (view.Sr.sprite.bounds.size.y * baseScale * 0.5f) : targetScale * 0.75f;
                Vector3 wp = ToWorld(e.X, e.Y);
                view.Go.transform.position = wp;
                view.TurnPivot.localPosition = new Vector3(0f, halfH * (2f - squash) + hop, 0f);
                view.TurnPivot.localScale = new Vector3(baseScale * squash * flipXScale, baseScale * (2f - squash), 1f);
                view.Sr.sortingOrder = e.DefId == "B01" ? 28 : (e.DefId == "EL01" ? 26 : 15);
                view.Shadow.transform.localScale = new Vector3(targetScale * 1.25f, targetScale * 0.62f, 1f);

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

        private void SyncDestructibles(RunSimulation sim)
        {
            _scratchAliveIds.Clear();
            for (int i = 0; i < sim.Destructibles.Count; i++)
            {
                var d = sim.Destructibles[i];
                if (!d.Alive) continue;
                _scratchAliveIds.Add(d.Handle);

                if (!_destructibleViews.TryGetValue(d.Handle, out var view))
                {
                    view = AcquireStandee(_destructiblePool, "Brazier", withCross: true);
                    _destructibleViews[d.Handle] = view;
                }

                Sprite spr = LoadSprite($"Art/Items/{d.DefId}");
                if (spr != null)
                {
                    view.Sr.sprite = spr;
                    if (view.CrossSr != null) view.CrossSr.sprite = spr;
                }

                float sc = 0.56f;
                float halfH = view.Sr.sprite != null ? (view.Sr.sprite.bounds.size.y * sc * 0.5f) : 0.72f;
                float pulse = 1f + 0.04f * Mathf.Sin(_simVisualTime * 6f + d.Handle);
                view.Go.transform.position = ToWorld(d.X, d.Y);
                view.TurnPivot.localPosition = new Vector3(0f, halfH, 0f);
                view.TurnPivot.localRotation = Quaternion.Euler(0f, 18f, 0f);
                view.TurnPivot.localScale = Vector3.one * (sc * pulse);
                view.Sr.sortingOrder = 16;
                if (view.CrossSr != null)
                {
                    view.CrossSr.gameObject.SetActive(true);
                    view.CrossSr.sortingOrder = 16;
                }
                view.Shadow.transform.localScale = new Vector3(sc * 1.45f, sc * 0.72f, 1f);
                view.Sr.color = Color.Lerp(Color.white, new Color(1.00f, 0.88f, 0.62f, 1f), 0.15f + 0.15f * Mathf.Sin(_simVisualTime * 8f + d.Handle));
            }

            _scratchRemoveIds.Clear();
            foreach (var kv in _destructibleViews)
                if (!_scratchAliveIds.Contains(kv.Key)) _scratchRemoveIds.Add(kv.Key);
            for (int i = 0; i < _scratchRemoveIds.Count; i++)
            {
                int h = _scratchRemoveIds[i];
                ReleaseStandee(_destructibleViews[h], _destructiblePool);
                _destructibleViews.Remove(h);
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
                bool isBag = p.ItemId == "ITEM04";
                bool isHeal = p.ItemId == "ITEM03";
                float bob = Mathf.Sin(_simVisualTime * (isChest ? 3.5f : 5.0f) + p.Handle) * 0.05f;
                float sc = isChest ? 0.56f : (isBag ? 0.48f : (isHeal ? 0.46f : 0.38f));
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
                    po.CrossSr.gameObject.SetActive(false);
                    float lifeRatio = p.MaxLife > 0.001f ? Mathf.Clamp01(p.Life / p.MaxLife) : 1f;
                    float len = p.BeamLength * WorldScale;
                    float baseWid = Mathf.Max(0.28f, p.BeamWidth * WorldScale * 1.45f);
                    float ang = p.BeamAngle;
                    float pulse = 1f + 0.14f * Mathf.Sin(_simVisualTime * 28f + p.Handle);

                    if (p.VisualId == "W12" || p.VisualId == "WE12")
                    {
                        po.Sr.sprite = _coupletBeamSprite;
                        float fade = Mathf.Clamp01(lifeRatio * 1.8f);
                        float wid = baseWid * (p.VisualId == "WE12" ? 1.55f : 1.35f) * Mathf.Lerp(0.45f, 1.15f, lifeRatio);
                        po.Go.transform.position = wp + new Vector3(Mathf.Cos(ang) * len * 0.5f, 0.52f, Mathf.Sin(ang) * len * 0.5f);
                        po.Go.transform.rotation = Quaternion.Euler(90f, -ang * Mathf.Rad2Deg, 0f);
                        po.Go.transform.localScale = new Vector3(len, wid, 1f);
                        po.Sr.color = p.VisualId == "WE12"
                            ? new Color(1.00f, 0.90f, 0.55f, fade)
                            : new Color(1.00f, 0.96f, 0.88f, fade);
                        po.Sr.sortingOrder = 25;
                    }
                    else if (p.VisualId == "W14" || p.VisualId == "WE14")
                    {
                        po.Sr.sprite = _sparklerBeamSprite;
                        float fade = Mathf.Clamp01(lifeRatio * 1.6f);
                        float wid = baseWid * (p.VisualId == "WE14" ? 1.45f : 1.25f) * pulse;
                        po.Go.transform.position = wp + new Vector3(Mathf.Cos(ang) * len * 0.5f, 0.54f, Mathf.Sin(ang) * len * 0.5f);
                        po.Go.transform.rotation = Quaternion.Euler(90f, -ang * Mathf.Rad2Deg, 0f);
                        po.Go.transform.localScale = new Vector3(len, wid, 1f);
                        po.Sr.color = new Color(1.00f, 0.97f, 0.80f, fade);
                        po.Sr.sortingOrder = 26;
                    }
                    else if (p.VisualId == "W15" || p.VisualId == "WE15")
                    {
                        po.Sr.sprite = _reunionChainSprite;
                        float fade = Mathf.Clamp01(lifeRatio * 2.0f);
                        float wid = Mathf.Max(0.32f, p.BeamWidth * WorldScale * 1.2f) * (p.VisualId == "WE15" ? 1.25f : 1.0f);
                        po.Go.transform.position = wp + new Vector3(Mathf.Cos(ang) * len * 0.5f, 0.48f, Mathf.Sin(ang) * len * 0.5f);
                        po.Go.transform.rotation = Quaternion.Euler(90f, -ang * Mathf.Rad2Deg, 0f);
                        po.Go.transform.localScale = new Vector3(len, wid, 1f);
                        po.Sr.color = new Color(1.00f, 0.94f, 0.84f, fade);
                        po.Sr.sortingOrder = 24;
                    }
                    else
                    {
                        po.Sr.sprite = _sparklerBeamSprite;
                        po.Go.transform.position = wp + new Vector3(Mathf.Cos(ang) * len * 0.5f, 0.46f, Mathf.Sin(ang) * len * 0.5f);
                        po.Go.transform.rotation = Quaternion.Euler(90f, -ang * Mathf.Rad2Deg, 0f);
                        po.Go.transform.localScale = new Vector3(len, baseWid, 1f);
                        po.Sr.color = new Color(1.0f, 0.92f, 0.56f, 0.92f);
                        po.Sr.sortingOrder = 22;
                    }
                }
                else
                {
                    bool orientAlongVelocity = false;
                    bool spinFast = false;
                    bool useCross = false;
                    Sprite spr = p.IsPlayer
                        ? ResolveProjectileVisualSprite(p.VisualId, p.IsTurret, out orientAlongVelocity, out spinFast, out useCross)
                        : _circleSprite;
                    po.Sr.sprite = spr ?? _circleSprite;
                    po.CrossSr.sprite = po.Sr.sprite;
                    po.CrossSr.gameObject.SetActive(useCross);

                    bool isSlimAmmo = p.IsPlayer && !p.IsTurret &&
                        (p.VisualId == "W10" || p.VisualId == "WE10" ||
                         p.VisualId == "W11" || p.VisualId == "WE11" ||
                         p.VisualId == "W16" || p.VisualId == "WE16");

                    // Normalize scale against ACTUAL sprite bounds so no weapon/ammo ever blows up or clips floor
                    float spriteRefSize = po.Sr.sprite != null ? Mathf.Max(0.5f, po.Sr.sprite.bounds.size.y) : 2.56f;
                    float desiredSizeM;
                    if (!p.IsPlayer)
                        desiredSizeM = Mathf.Clamp(p.Radius * WorldScale * 2.10f, 0.34f, 0.68f);
                    else if (p.IsTurret)
                        desiredSizeM = 1.22f;
                    else if (p.VisualId == "WE11" && p.Radius < 12f)
                        desiredSizeM = 0.42f;
                    else if (isSlimAmmo)
                        desiredSizeM = Mathf.Clamp(p.Radius * WorldScale * 2.65f, 0.50f, 0.80f);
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
                    else if (spinFast)
                    {
                        // Spin near-parallel to ground at y=0.68m -> mathematically impossible to clip through floor!
                        po.Go.transform.position = wp + new Vector3(0f, 0.68f, 0f);
                        po.Go.transform.rotation = Quaternion.Euler(84f, _simVisualTime * 480f + p.Handle * 30f, 0f);
                    }
                    else if (orientAlongVelocity && (Mathf.Abs(p.Vx) > 1f || Mathf.Abs(p.Vy) > 1f))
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
                    po.Go.transform.localScale = isSlimAmmo
                        ? new Vector3(sc * 1.25f, sc, 1f)
                        : Vector3.one * sc;

                    // Preserve crisp original hand-painted & procedural sprite colors!
                    po.Sr.color = p.IsPlayer
                        ? Color.white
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
            ft.Go.transform.rotation = _cam != null ? _cam.transform.rotation : Quaternion.Euler(DebugCfg.cameraTiltDeg, 0f, 0f);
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
            float scaleMult = rangePx > 0f ? Mathf.Clamp(rangePx / 185f, 0.90f, 2.2f) : 1f;
            float dirDeg = Mathf.Atan2(moveDir.Y, moveDir.X) * Mathf.Rad2Deg;
            s.BaseYawDeg = evolved ? dirDeg : (dirDeg - 67.5f);
            s.SweepDeg = evolved ? 360f : 135f;
            s.StartScale = (evolved ? 1.15f : 0.96f) * scaleMult;
            s.EndScale = (evolved ? 1.62f : 1.38f) * scaleMult;
            s.BaseColor = Color.white;

            var fanSpr = LoadWeaponSpriteFallback(evolved ? "WE01" : "W01");
            s.Sr.sprite = fanSpr ?? _crescentSprite;
            s.Sr.color = Color.white;
            s.Sr.sortingOrder = 29;
            s.Sr.transform.localPosition = new Vector3(evolved ? 1.15f : 0.96f, 0.04f, 0f);
            s.Sr.transform.localRotation = Quaternion.Euler(90f, 0f, -90f);
            s.Sr.transform.localScale = Vector3.one * (evolved ? 0.54f : 0.52f);

            s.GlowSr.gameObject.SetActive(true);
            if (evolved)
            {
                s.GlowSr.sprite = _fanFullCircleRibbonSprite;
                s.GlowSr.color = Color.white;
                s.GlowSr.transform.localPosition = Vector3.zero;
                s.GlowSr.transform.localRotation = Quaternion.Euler(90f, 0f, 0f);
                s.GlowSr.transform.localScale = Vector3.one * 3.10f;
            }
            else
            {
                s.GlowSr.sprite = _fanRibbonArcSprite;
                s.GlowSr.color = Color.white;
                s.GlowSr.transform.localPosition = Vector3.zero;
                s.GlowSr.transform.localRotation = Quaternion.Euler(90f, 0f, 0f);
                s.GlowSr.transform.localScale = Vector3.one * 2.55f;
            }
            s.GlowSr.sortingOrder = 28;

            s.Go.transform.position = pos;
            s.Go.transform.rotation = Quaternion.Euler(0f, -s.BaseYawDeg, 0f);
            s.Go.transform.localScale = Vector3.one * s.StartScale;
            s.Life = evolved ? 0.28f : 0.24f;
            s.MaxLife = s.Life;
            s.Go.SetActive(true);
            _activeSlashes.Add(s);
        }

        private void SpawnCandyHopVfx(Vector3 pos, bool evolved)
        {
            var s = AcquireSlash();
            s.IsFanSweep = false;
            s.Sr.sprite = LoadWeaponSpriteFallback(evolved ? "WE13" : "W13") ?? _circleSprite;
            s.Sr.transform.localPosition = Vector3.up * 0.42f;
            s.Sr.transform.localRotation = Quaternion.Euler(DebugCfg.cameraTiltDeg, 0f, 0f);
            s.Sr.transform.localScale = Vector3.one * 0.42f;
            s.GlowSr.gameObject.SetActive(false);

            s.Go.transform.position = pos;
            s.Go.transform.rotation = Quaternion.identity;
            s.StartScale = 0.72f;
            s.EndScale = 1.25f;
            s.BaseColor = Color.white;
            s.Sr.color = Color.white;
            s.Sr.sortingOrder = 30;
            s.Life = 0.26f;
            s.MaxLife = 0.26f;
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

        public Sprite ResolveProjectileVisualSprite(string visualId, bool isTurret, out bool orientAlongVelocity, out bool spinFast, out bool useCross)
        {
            orientAlongVelocity = false;
            spinFast = false;
            useCross = false;

            if (string.IsNullOrEmpty(visualId)) return _circleSprite;

            if (visualId == "W10") { orientAlongVelocity = true; return _cannonShellSprite; }
            if (visualId == "WE10") { orientAlongVelocity = true; return _kaleidoShellSprite; }
            if (visualId == "W11") { orientAlongVelocity = true; return _featherDartSprite; }
            if (visualId == "WE11") { orientAlongVelocity = true; return _featherBloomSprite; }

            if (visualId == "W16" || visualId == "WE16")
            {
                if (isTurret)
                {
                    useCross = true;
                    return LoadWeaponSpriteFallback(visualId);
                }
                orientAlongVelocity = true;
                return visualId == "WE16" ? _talismanBoltEvoSprite : _talismanBoltSprite;
            }

            if (visualId == "W03" || visualId == "WE03" || visualId == "W06")
            {
                useCross = true;
                return LoadWeaponSpriteFallback(visualId);
            }
            if (visualId == "WE06")
            {
                orientAlongVelocity = true;
                return LoadWeaponSpriteFallback("WE06");
            }
            if (visualId == "W04" || visualId == "WE04" || visualId == "W08" || visualId == "W09" || visualId == "WE09")
            {
                spinFast = true;
                return LoadWeaponSpriteFallback(visualId);
            }
            if (visualId == "W02" || visualId == "WE02")
            {
                orientAlongVelocity = true;
                return LoadWeaponSpriteFallback(visualId);
            }

            return LoadWeaponSpriteFallback(visualId);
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

        private Vector3 ToWorld(float simX, float simY)
        {
            return _worldOrigin + new Vector3(simX * WorldScale, 0f, simY * WorldScale);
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

        private static Sprite CreateCoupletInkBeamSprite(int w, int h)
        {
            var tex = new Texture2D(w, h, TextureFormat.RGBA32, false) { wrapMode = TextureWrapMode.Clamp };
            Color inkCrimson = new Color(0.76f, 0.14f, 0.12f, 1f);
            Color vermilion = new Color(0.95f, 0.28f, 0.18f, 1f);
            Color goldCore = new Color(1.00f, 0.84f, 0.28f, 1f);
            Color creamHi = new Color(1.00f, 0.97f, 0.80f, 1f);

            for (int y = 0; y < h; y++)
            {
                float ny = ((y / (float)(h - 1)) - 0.5f) * 2f; // -1..1
                float absY = Mathf.Abs(ny);
                for (int x = 0; x < w; x++)
                {
                    float u = x / (float)(w - 1); // 0=brush root, 1=flying-white tip
                    // Calligraphy brush profile: bold rounded entry, slight waist, long tapered feibai tip
                    float widthEnv = u < 0.10f
                        ? Mathf.Lerp(0.32f, 0.92f, Mathf.Sin((u / 0.10f) * Mathf.PI * 0.5f))
                        : u < 0.65f
                            ? 0.84f + 0.12f * Mathf.Sin(u * 14f)
                            : Mathf.Lerp(0.84f, 0.08f, Mathf.Pow((u - 0.65f) / 0.35f, 1.25f));

                    // Organic bristle wobble along edges
                    float bristle = 0.09f * Mathf.Sin(u * 42f + ny * 9f) + 0.05f * Mathf.Cos(u * 71f - ny * 17f);
                    float effEdge = widthEnv + bristle;

                    // Flying-white (飞白) dry brush streaks near the tip
                    float feibai = 1f;
                    if (u > 0.58f)
                    {
                        float streak = Mathf.Sin(ny * 26f + u * 8f);
                        float dryFactor = (u - 0.58f) / 0.42f;
                        if (streak > 0.35f && absY > 0.12f) feibai = Mathf.Lerp(1f, 0.12f, dryFactor);
                    }

                    // Gold ink-splatter dots drifting near the margins
                    float spk = Mathf.Sin(x * 12.9898f + y * 78.233f) * 43758.5453f;
                    float frac = spk - Mathf.Floor(spk);
                    bool isSpark = absY > widthEnv * 0.75f && absY < 0.96f && frac > 0.992f && u > 0.12f && u < 0.92f;
                    if (isSpark)
                    {
                        tex.SetPixel(x, y, creamHi);
                        continue;
                    }

                    float body = Mathf.Clamp01((effEdge - absY) / 0.18f) * feibai;
                    if (body <= 0.01f) { tex.SetPixel(x, y, Color.clear); continue; }

                    // Crimson brush border -> vermilion stroke -> radiant gold calligraphy spine -> cream core
                    Color col = absY > effEdge * 0.58f
                        ? Color.Lerp(vermilion, inkCrimson, Mathf.Clamp01((absY - effEdge * 0.58f) / 0.30f))
                        : absY > effEdge * 0.24f
                            ? Color.Lerp(goldCore, vermilion, Mathf.Clamp01((absY - effEdge * 0.24f) / 0.34f))
                            : Color.Lerp(creamHi, goldCore, Mathf.Clamp01(absY / 0.24f));

                    // Faint shimmering wave inside the gold core
                    float shimmer = 0.85f + 0.15f * Mathf.Sin(u * 30f);
                    col = Color.Lerp(col, creamHi, (1f - Mathf.Clamp01(absY / 0.35f)) * 0.28f * shimmer);
                    col.a = body;
                    tex.SetPixel(x, y, col);
                }
            }
            tex.Apply();
            return Sprite.Create(tex, new Rect(0, 0, w, h), new Vector2(0.5f, 0.5f), h);
        }

        private static Sprite CreateSparklerBeamSprite(int w, int h)
        {
            var tex = new Texture2D(w, h, TextureFormat.RGBA32, false) { wrapMode = TextureWrapMode.Clamp };
            Color outerGold = new Color(1.00f, 0.64f, 0.18f, 1f);
            Color warmYellow = new Color(1.00f, 0.88f, 0.40f, 1f);
            Color whiteHot = new Color(1.00f, 0.99f, 0.88f, 1f);
            Color roseAccent = new Color(1.00f, 0.48f, 0.38f, 1f);

            for (int y = 0; y < h; y++)
            {
                float ny = ((y / (float)(h - 1)) - 0.5f) * 2f;
                float absY = Mathf.Abs(ny);
                for (int x = 0; x < w; x++)
                {
                    float u = x / (float)(w - 1);
                    float endFade = Mathf.Clamp01(u / 0.06f) * Mathf.Clamp01((1f - u) / 0.10f);
                    float wave = 0.55f + 0.14f * Mathf.Sin(u * 36f) + 0.08f * Mathf.Cos(u * 62f);

                    float core = Mathf.Clamp01(1f - absY / 0.24f);
                    float halo = Mathf.Pow(Mathf.Clamp01(1f - absY / wave), 1.6f);

                    // Periodic diamond starburst spikes along beam length
                    float burstPhase = (u * 7f) - Mathf.Floor(u * 7f);
                    float burstCenterDist = Mathf.Abs(burstPhase - 0.5f) * 2f;
                    float spike = Mathf.Clamp01(1f - burstCenterDist * 5.2f) * Mathf.Clamp01(1f - absY / 0.95f);

                    float alpha = Mathf.Clamp01((halo * 0.85f + core * 0.95f + spike * 0.72f) * endFade);
                    if (alpha <= 0.01f) { tex.SetPixel(x, y, Color.clear); continue; }

                    Color col = Color.Lerp(outerGold, warmYellow, Mathf.Clamp01(halo * 1.15f));
                    if (spike > 0.25f) col = Color.Lerp(col, roseAccent, spike * 0.32f);
                    col = Color.Lerp(col, whiteHot, Mathf.Clamp01(core * 0.95f + spike * 0.45f));
                    col.a = alpha;
                    tex.SetPixel(x, y, col);
                }
            }
            tex.Apply();
            return Sprite.Create(tex, new Rect(0, 0, w, h), new Vector2(0.5f, 0.5f), h);
        }

        private static Sprite CreateReunionChainSprite(int w, int h)
        {
            var tex = new Texture2D(w, h, TextureFormat.RGBA32, false) { wrapMode = TextureWrapMode.Clamp };
            Color darkRed = new Color(0.64f, 0.10f, 0.12f, 1f);
            Color silkRed = new Color(0.92f, 0.22f, 0.20f, 1f);
            Color knotGold = new Color(1.00f, 0.82f, 0.30f, 1f);
            Color cream = new Color(1.00f, 0.96f, 0.82f, 1f);

            for (int y = 0; y < h; y++)
            {
                float ny = ((y / (float)(h - 1)) - 0.5f) * 2f;
                for (int x = 0; x < w; x++)
                {
                    float u = x / (float)(w - 1);
                    float endCap = Mathf.Clamp01(u / 0.04f) * Mathf.Clamp01((1f - u) / 0.04f);

                    // Twin braided crimson silk strands
                    float s1 = 0.22f * Mathf.Sin(u * 40f);
                    float s2 = -0.22f * Mathf.Sin(u * 40f);
                    float d1 = Mathf.Abs(ny - s1);
                    float d2 = Mathf.Abs(ny - s2);
                    float strand = Mathf.Clamp01(1f - Mathf.Min(d1, d2) / 0.22f);

                    // Gold bead knots every ~10% length
                    float beadU = ((u * 9f) - Mathf.Floor(u * 9f)) - 0.5f;
                    float beadR = Mathf.Sqrt(beadU * beadU * 14f + ny * ny * 3.8f);
                    float bead = Mathf.Clamp01((0.92f - beadR) / 0.28f);

                    // Golden ladle hook glow at the target end (u > 0.86)
                    float hook = u > 0.84f ? Mathf.Clamp01(1f - Mathf.Sqrt((u - 0.93f) * (u - 0.93f) * 90f + ny * ny * 2.2f)) : 0f;

                    float alpha = Mathf.Clamp01(Mathf.Max(strand * 0.95f, Mathf.Max(bead, hook)) * endCap);
                    if (alpha <= 0.01f) { tex.SetPixel(x, y, Color.clear); continue; }

                    Color col = Color.Lerp(darkRed, silkRed, strand);
                    if (bead > 0.1f)
                        col = Color.Lerp(col, Color.Lerp(knotGold, cream, Mathf.Clamp01(1f - beadR)), bead);
                    if (hook > 0.1f)
                        col = Color.Lerp(col, Color.Lerp(knotGold, cream, hook * 0.65f), hook);

                    col.a = alpha;
                    tex.SetPixel(x, y, col);
                }
            }
            tex.Apply();
            return Sprite.Create(tex, new Rect(0, 0, w, h), new Vector2(0.5f, 0.5f), h);
        }

        private static Sprite CreateFanRibbonArcSprite(int size)
        {
            var tex = new Texture2D(size, size, TextureFormat.RGBA32, false) { wrapMode = TextureWrapMode.Clamp };
            float half = (size - 1) * 0.5f;
            Color deepCrimson = new Color(0.76f, 0.12f, 0.14f, 1f);
            Color silkRed = new Color(0.96f, 0.28f, 0.20f, 1f);
            Color goldTrim = new Color(1.00f, 0.84f, 0.30f, 1f);
            Color creamWind = new Color(1.00f, 0.96f, 0.82f, 1f);

            for (int y = 0; y < size; y++)
            {
                for (int x = 0; x < size; x++)
                {
                    float nx = (x - half) / half;
                    float ny = (y - half) / half;
                    float r = Mathf.Sqrt(nx * nx + ny * ny);
                    if (r > 0.98f || r < 0.24f) { tex.SetPixel(x, y, Color.clear); continue; }
                    float ang = Mathf.Atan2(ny, nx);
                    float maxAng = 1.18f; // ~135 deg total sweep
                    if (Mathf.Abs(ang) > maxAng) { tex.SetPixel(x, y, Color.clear); continue; }

                    float angT = 1f - Mathf.Abs(ang) / maxAng;
                    float wave = 0.72f + 0.06f * Mathf.Sin(ang * 8f);
                    float band = Mathf.Clamp01(1f - Mathf.Abs(r - wave) / 0.24f);
                    float trail = Mathf.Clamp01(1f - Mathf.Abs(r - (wave - 0.19f)) / 0.12f) * 0.65f;
                    float goldEdge = Mathf.Clamp01(1f - Mathf.Abs(r - (wave + 0.13f)) / 0.055f);
                    float alpha = Mathf.Clamp01((Mathf.Max(band, trail) + goldEdge * 0.6f) * Mathf.Pow(angT, 0.55f));
                    if (alpha <= 0.01f) { tex.SetPixel(x, y, Color.clear); continue; }

                    float stripe = 0.5f + 0.5f * Mathf.Sin(r * 28f - ang * 6f);
                    Color col = Color.Lerp(deepCrimson, silkRed, band);
                    col = Color.Lerp(col, creamWind, trail * 0.45f * stripe);
                    col = Color.Lerp(col, goldTrim, goldEdge * 0.92f);
                    col.a = alpha * 0.94f;
                    tex.SetPixel(x, y, col);
                }
            }
            tex.Apply();
            return Sprite.Create(tex, new Rect(0, 0, size, size), new Vector2(0.5f, 0.5f), size * 0.5f);
        }

        private static Sprite CreateFanFullCircleRibbonSprite(int size)
        {
            var tex = new Texture2D(size, size, TextureFormat.RGBA32, false) { wrapMode = TextureWrapMode.Clamp };
            float half = (size - 1) * 0.5f;
            Color deepCrimson = new Color(0.76f, 0.10f, 0.14f, 1f);
            Color silkRed = new Color(0.98f, 0.28f, 0.22f, 1f);
            Color goldTrim = new Color(1.00f, 0.86f, 0.30f, 1f);
            Color creamHi = new Color(1.00f, 0.97f, 0.84f, 1f);

            for (int y = 0; y < size; y++)
            {
                for (int x = 0; x < size; x++)
                {
                    float nx = (x - half) / half;
                    float ny = (y - half) / half;
                    float r = Mathf.Sqrt(nx * nx + ny * ny);
                    if (r > 0.98f || r < 0.20f) { tex.SetPixel(x, y, Color.clear); continue; }
                    float ang = Mathf.Atan2(ny, nx);

                    // Swirling 4-tail crimson-gold silk cyclone ring (clearly distinct from WarmHearth!)
                    float swirl = 0.72f + 0.08f * Mathf.Sin(4f * ang + r * 5f);
                    float outerSilk = Mathf.Clamp01(1f - Mathf.Abs(r - swirl) / 0.18f);
                    float innerSilk = Mathf.Clamp01(1f - Mathf.Abs(r - (swirl - 0.24f)) / 0.10f) * 0.72f;
                    float goldRim = Mathf.Clamp01(1f - Mathf.Abs(r - (swirl + 0.10f)) / 0.048f);
                    float flow = 0.65f + 0.35f * Mathf.Sin(4f * ang);

                    float alpha = Mathf.Clamp01(Mathf.Max(outerSilk * flow, innerSilk) + goldRim * 0.85f);
                    if (alpha <= 0.01f) { tex.SetPixel(x, y, Color.clear); continue; }

                    Color col = Color.Lerp(deepCrimson, silkRed, outerSilk);
                    col = Color.Lerp(col, goldTrim, Mathf.Clamp01(goldRim + innerSilk * 0.42f));
                    col = Color.Lerp(col, creamHi, Mathf.Clamp01(goldRim * 0.55f));
                    col.a = alpha * 0.94f * Mathf.Clamp01((0.98f - r) / 0.06f);
                    tex.SetPixel(x, y, col);
                }
            }
            tex.Apply();
            return Sprite.Create(tex, new Rect(0, 0, size, size), new Vector2(0.5f, 0.5f), size * 0.5f);
        }

        private static Sprite CreateCannonShellSprite(int w, int h, bool evolved)
        {
            var tex = new Texture2D(w, h, TextureFormat.RGBA32, false) { wrapMode = TextureWrapMode.Clamp };
            Color cream = new Color(1.00f, 0.97f, 0.88f, 1f);
            Color bodyA = evolved ? new Color(0.14f, 0.68f, 0.64f, 1f) : new Color(0.84f, 0.18f, 0.16f, 1f);
            Color bodyB = evolved ? new Color(0.96f, 0.28f, 0.24f, 1f) : new Color(0.98f, 0.44f, 0.18f, 1f);
            Color gold = new Color(1.00f, 0.84f, 0.28f, 1f);
            Color hot = new Color(1.00f, 0.98f, 0.82f, 1f);

            for (int y = 0; y < h; y++)
            {
                float ny = ((y / (float)(h - 1)) - 0.5f) * 2f;
                for (int x = 0; x < w; x++)
                {
                    float u = x / (float)(w - 1); // 0=tail left, 1=nose right
                    // Radiant spark comet tail
                    if (u < 0.54f)
                    {
                        float tEnv = Mathf.Pow(u / 0.54f, 0.9f) * (evolved ? 0.58f : 0.48f);
                        float flick = 0.78f + 0.22f * Mathf.Sin(u * 40f + ny * 8f);
                        float a = Mathf.Clamp01((tEnv - Mathf.Abs(ny)) / 0.18f) * Mathf.Clamp01(u / 0.12f) * flick;
                        if (a <= 0.01f) { tex.SetPixel(x, y, Color.clear); continue; }
                        Color tc = Color.Lerp(evolved ? bodyA : bodyB, gold, Mathf.Clamp01(u / 0.50f));
                        tc = Color.Lerp(tc, hot, Mathf.Clamp01(1f - Mathf.Abs(ny) / 0.24f) * 0.75f);
                        tc.a = a * 0.92f;
                        tex.SetPixel(x, y, tc);
                        continue;
                    }

                    // Rounded cannonball / shell nosecone at u in [0.44..0.95]
                    float bx = (u - 0.68f) / 0.26f;
                    float by = ny / 0.56f;
                    float d = Mathf.Sqrt(bx * bx + by * by);
                    if (d > 1.08f) { tex.SetPixel(x, y, Color.clear); continue; }

                    Color col;
                    if (d > 0.88f) col = cream; // die-cut cream border
                    else
                    {
                        col = Color.Lerp(bodyA, bodyB, Mathf.Clamp01(0.5f + bx * 0.45f));
                        if (evolved && Mathf.Abs(bx) < 0.22f) col = Color.Lerp(col, gold, 0.85f);
                        else if (!evolved && Mathf.Abs(bx + 0.15f) < 0.16f) col = Color.Lerp(col, gold, 0.90f);
                        float hi = Mathf.Clamp01(1f - Mathf.Sqrt((bx - 0.25f) * (bx - 0.25f) + (by - 0.30f) * (by - 0.30f)) / 0.36f);
                        col = Color.Lerp(col, hot, hi * 0.75f);
                    }
                    col.a = Mathf.Clamp01((1.08f - d) / 0.14f);
                    tex.SetPixel(x, y, col);
                }
            }
            tex.Apply();
            return Sprite.Create(tex, new Rect(0, 0, w, h), new Vector2(0.5f, 0.5f), h);
        }

        private static Sprite CreateFeatherDartSprite(int w, int h, bool evolved)
        {
            var tex = new Texture2D(w, h, TextureFormat.RGBA32, false) { wrapMode = TextureWrapMode.Clamp };
            Color cream = new Color(1.00f, 0.97f, 0.88f, 1f);
            Color quill = new Color(0.96f, 0.90f, 0.74f, 1f);
            Color plumeA = evolved ? new Color(0.10f, 0.62f, 0.58f, 1f) : new Color(0.84f, 0.24f, 0.14f, 1f);
            Color plumeB = evolved ? new Color(0.96f, 0.32f, 0.26f, 1f) : new Color(0.98f, 0.62f, 0.22f, 1f);
            Color gold = new Color(1.00f, 0.86f, 0.34f, 1f);

            for (int y = 0; y < h; y++)
            {
                float ny = ((y / (float)(h - 1)) - 0.5f) * 2f;
                for (int x = 0; x < w; x++)
                {
                    float u = x / (float)(w - 1); // 0=tail shaft, 1=feather tip
                    if (u < 0.05f || u > 0.97f) { tex.SetPixel(x, y, Color.clear); continue; }

                    // Tapered leaf-feather silhouette
                    float t = (u - 0.14f) / 0.80f;
                    float env = t < 0f ? 0.12f : Mathf.Sin(Mathf.Clamp01(t) * Mathf.PI) * (evolved ? 0.78f : 0.66f);
                    // Subtle swept feather barbs
                    float notch = 0.06f * Mathf.Sin(u * 48f - Mathf.Abs(ny) * 10f);
                    float effEnv = env + notch * Mathf.Clamp01(t);
                    float absY = Mathf.Abs(ny);

                    if (absY > effEnv + 0.11f) { tex.SetPixel(x, y, Color.clear); continue; }

                    Color col;
                    if (absY > effEnv) col = cream;
                    else if (absY < 0.08f) col = quill;
                    else
                    {
                        float barbStripe = 0.5f + 0.5f * Mathf.Sin(u * 54f - absY * 18f);
                        col = Color.Lerp(plumeA, plumeB, Mathf.Clamp01(u * 0.85f + barbStripe * 0.25f));
                        if (evolved && u > 0.62f && absY < env * 0.60f) col = Color.Lerp(col, gold, 0.68f);
                    }
                    col.a = Mathf.Clamp01((effEnv + 0.11f - absY) / 0.10f);
                    tex.SetPixel(x, y, col);
                }
            }
            tex.Apply();
            return Sprite.Create(tex, new Rect(0, 0, w, h), new Vector2(0.5f, 0.5f), h);
        }

        private static Sprite CreateTalismanBoltSprite(int w, int h, bool evolved)
        {
            var tex = new Texture2D(w, h, TextureFormat.RGBA32, false) { wrapMode = TextureWrapMode.Clamp };
            Color cream = new Color(1.00f, 0.98f, 0.88f, 1f);
            Color outer = evolved ? new Color(0.95f, 0.26f, 0.20f, 1f) : new Color(0.86f, 0.22f, 0.18f, 1f);
            Color gold = new Color(1.00f, 0.84f, 0.28f, 1f);
            Color jade = new Color(0.22f, 0.82f, 0.72f, 1f);

            for (int y = 0; y < h; y++)
            {
                float ny = ((y / (float)(h - 1)) - 0.5f) * 2f;
                for (int x = 0; x < w; x++)
                {
                    float u = x / (float)(w - 1);
                    // Glowing trail behind diamond talisman
                    if (u < 0.50f)
                    {
                        float env = (u / 0.50f) * 0.42f;
                        float a = Mathf.Clamp01((env - Mathf.Abs(ny)) / 0.16f) * Mathf.Clamp01(u / 0.10f);
                        if (a <= 0.01f) { tex.SetPixel(x, y, Color.clear); continue; }
                        Color tc = Color.Lerp(outer, evolved ? jade : gold, u / 0.50f);
                        tc.a = a * 0.88f;
                        tex.SetPixel(x, y, tc);
                        continue;
                    }

                    // Crisp lucky-charm diamond arrowhead at right half
                    float dx = Mathf.Abs(u - 0.70f) / 0.26f;
                    float dy = Mathf.Abs(ny) / 0.68f;
                    float manh = dx + dy;
                    if (manh > 1.12f) { tex.SetPixel(x, y, Color.clear); continue; }

                    Color col;
                    if (manh > 0.92f) col = cream;
                    else if (manh > 0.52f) col = evolved ? Color.Lerp(outer, jade, 0.35f) : outer;
                    else if (manh > 0.26f) col = gold;
                    else col = cream;

                    col.a = Mathf.Clamp01((1.12f - manh) / 0.14f);
                    tex.SetPixel(x, y, col);
                }
            }
            tex.Apply();
            return Sprite.Create(tex, new Rect(0, 0, w, h), new Vector2(0.5f, 0.5f), h);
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
