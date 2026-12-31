using System;
using System.Collections.Generic;
using System.Linq;
using TimeSurvival.Core;
using UnityEngine;
using UnityEngine.Rendering;

namespace TimeSurvival.Runtime
{
    /// <summary>
    /// Reusable, self-contained 5-wall recessed 3D white wireframe showcase box ("内凹 3D 展示盒").
    /// Uses one unified box size and one fixed close-up camera across all 3 tabs (搭档 / 小热闹 / 武器特效)
    /// and directly executes the real RunSimulation + PopupBookWorldView pipeline so any newly added or
    /// updated hero/enemy/weapon/VFX asset automatically previews here with zero duplicate animation code.
    /// </summary>
    public sealed class VfxStudioStage : IDisposable
    {
        // Unified carved-in 3D showcase window dimensions (meters, exact 2:1 front aperture)
        public const float BoxHalfW = 3.5f;    // 7.0m wide front opening
        public const float BoxHeight = 3.5f;   // 3.5m tall front opening
        public const float BoxZFront = -2.0f;  // exact front aperture plane (locked to NDC ±1)
        public const float BoxZBack = 3.2f;    // 5.2m carved straight inward

        // Off-axis 1-point perspective fixed camera (0° pitch, 0° yaw — verticals stay 100% straight!)
        public const float EyeY = 2.32f;       // ~66% up the window (rich floor + clear ceiling overhang)
        public const float CamDist = 5.4f;     // close-up viewing distance in front of aperture plane
        public const float NearClip = 0.5f;
        public const float FarClip = 45f;
        private static readonly Vector3 StudioOrigin = new Vector3(0f, -260f, 0f);

        public RenderTexture Texture { get; private set; }

        private readonly PopupBookWorldView _sharedWorld;
        private readonly SaveProfileStore _sandboxProfile;
        private GameObject _hostGo;
        private Camera _cam;
        private PopupBookWorldView _studioView;
        private Texture2D _gridTex;
        private Material _boxMat;
        private Mesh _seamMesh;
        private RunSimulation _sim;
        private float _accumulator;
        private float _dummyRespawnTimer;
        private string _activeWeaponId;
        private bool _disposed;

        private struct DummyAnchor
        {
            public string DefId;
            public float X;
            public float Y;
            public int Hp;
        }
        private readonly List<DummyAnchor> _anchors = new List<DummyAnchor>();

        public VfxStudioStage(PopupBookWorldView sharedWorld)
        {
            _sharedWorld = sharedWorld;
            _sandboxProfile = new SaveProfileStore(null);

            Texture = new RenderTexture(1024, 512, 24, RenderTextureFormat.ARGB32)
            {
                name = "VfxRecessedBoxRT",
                filterMode = FilterMode.Bilinear,
                antiAliasing = 1
            };
            Texture.Create();

            _hostGo = new GameObject("VfxRecessedBoxStudio");
            var camGo = new GameObject("StudioFixedCamera");
            camGo.transform.SetParent(_hostGo.transform, false);
            _cam = camGo.AddComponent<Camera>();
            _cam.targetTexture = Texture;
            _cam.depth = -10f;

            _studioView = _hostGo.AddComponent<PopupBookWorldView>();
            _studioView.InitializeAsStudio(_cam, StudioOrigin, _sharedWorld, buildDefaultFloor: false);

            _cam.clearFlags = CameraClearFlags.SolidColor;
            _cam.backgroundColor = new Color(0.95f, 0.965f, 0.985f, 1f);
            ApplyFixedCamera();

            BuildRecessedBox(_studioView.WorldRoot);
        }

        public void ShowHero(string heroId)
        {
            _activeWeaponId = null;
            _anchors.Clear();
            _accumulator = 0f;
            _dummyRespawnTimer = 0f;
            _studioView.ResetWorld();

            _sim = new RunSimulation(GameMode.Standard, heroId, "M01", 101u, null, _sandboxProfile);
            _sim.EnterSandboxMode(null, false, 1, heroX: 0f, heroY: -20f);
            _studioView.SetHeroVisible(true);
            _studioView.Sync(_sim, 0f);
            ApplyFixedCamera();
        }

        public void ShowEnemy(string enemyId)
        {
            _activeWeaponId = null;
            _anchors.Clear();
            _accumulator = 0f;
            _dummyRespawnTimer = 0f;
            _studioView.ResetWorld();

            float ez = enemyId == "B01" ? 20f : 0f;
            _sim = new RunSimulation(GameMode.Standard, "C01", "M01", 202u, null, _sandboxProfile);
            _sim.EnterSandboxMode(null, false, 1, heroX: 0f, heroY: 0f);
            _sim.SpawnSandboxDummy(enemyId, 0f, ez, hp: 999999);
            _studioView.SetHeroVisible(false);
            _studioView.Sync(_sim, 0f);
            ApplyFixedCamera();
        }

        public void ShowWeapon(string weaponId, bool evolved)
        {
            _activeWeaponId = weaponId;
            _anchors.Clear();
            _accumulator = 0f;
            _dummyRespawnTimer = 0f;
            _studioView.ResetWorld();

            string heroId = ResolveShowcaseHeroForWeapon(weaponId);
            var wDef = GameCatalog.Weapons[weaponId];
            bool isSelfAura = wDef.Targeting == TargetingType.Self;
            bool isMelee = wDef.Targeting == TargetingType.MoveDir && wDef.BaseSpeed <= 0f;

            float heroX = isSelfAura ? -25f : (isMelee ? -105f : -165f);
            float heroY = 0f;

            _sim = new RunSimulation(GameMode.Standard, heroId, "M01", 303u, null, _sandboxProfile);
            _sim.EnterSandboxMode(weaponId, evolved, level: 6, heroX: heroX, heroY: heroY);
            _studioView.SetHeroVisible(true);

            // Auto-derive dummy placements directly from GameCatalog weapon metadata inside closer 7m x 5.2m box
            if (isSelfAura)
            {
                float r = Mathf.Clamp(wDef.BaseRange * 0.72f, 95f, 145f);
                _anchors.Add(new DummyAnchor { DefId = "E01", X = heroX + r, Y = 0f, Hp = 999999 });
                _anchors.Add(new DummyAnchor { DefId = "E01", X = heroX - r * 0.85f, Y = r * 0.50f, Hp = 999999 });
                _anchors.Add(new DummyAnchor { DefId = "E01", X = heroX + r * 0.50f, Y = -r * 0.65f, Hp = 999999 });
            }
            else if (isMelee)
            {
                _anchors.Add(new DummyAnchor { DefId = "E01", X = 40f, Y = 0f, Hp = 999999 });
                _anchors.Add(new DummyAnchor { DefId = "E01", X = 75f, Y = 70f, Hp = 999999 });
                _anchors.Add(new DummyAnchor { DefId = "E01", X = 75f, Y = -70f, Hp = 999999 });
            }
            else
            {
                // Front dummy has low HP on evolved weapons so kill-split VFX (e.g., WE11) triggers naturally!
                _anchors.Add(new DummyAnchor { DefId = "E01", X = 95f, Y = 0f, Hp = evolved ? 25 : 999999 });
                _anchors.Add(new DummyAnchor { DefId = "E01", X = 155f, Y = 80f, Hp = 999999 });
                _anchors.Add(new DummyAnchor { DefId = "E01", X = 155f, Y = -80f, Hp = 999999 });
            }

            RespawnDummies();
            _studioView.Sync(_sim, 0f);
            ApplyFixedCamera();
        }

        public void TickHero(Vec2 dir, bool facingLeft, bool isMoving, float moveT, float atkT, float hitT, float dt)
        {
            if (_sim == null || _studioView == null) return;
            _sim.SetSandboxHeroPose(dir, facingLeft, isMoving, moveT, atkT, hitT);
            _studioView.Sync(_sim, dt);
            ApplyFixedCamera();
        }

        public void TickEnemy(string enemyId, float dirX, float dirY, bool facingLeft, float hitFlash, float dt)
        {
            if (_sim == null || _studioView == null) return;
            if (_sim.Enemies.Count == 0) _sim.SpawnSandboxDummy(enemyId, 0f, 10f, hp: 999999);
            var e = _sim.Enemies[0];
            e.MoveDirX = dirX;
            e.MoveDirY = dirY;
            e.FacingLeft = facingLeft;
            e.HitFlashTimer = hitFlash;
            _studioView.Sync(_sim, dt);
            ApplyFixedCamera();
        }

        public void TickWeapon(float dt)
        {
            if (_sim == null || _studioView == null) return;
            _accumulator += dt;
            int steps = 0;
            while (_accumulator >= RunSimulation.FixedDt && steps < 6)
            {
                _sim.Step(Vec2.Zero);
                _accumulator -= RunSimulation.FixedDt;
                steps++;
            }

            if (_sim.Events.Count > 0)
            {
                for (int i = 0; i < _sim.Events.Count; i++)
                    _studioView.HandleFxEvent(_sim.Events[i]);
                _sim.Events.Clear();
            }

            // Reset dummies that die (e.g. kill-split demo) or get knocked/pulled near box walls
            bool needsReset = _sim.Enemies.Count < _anchors.Count;
            if (!needsReset)
            {
                for (int i = 0; i < _sim.Enemies.Count; i++)
                {
                    var e = _sim.Enemies[i];
                    if (!e.Alive) { needsReset = true; break; }
                    if (Mathf.Abs(e.X) > 290f || e.Y < -145f || e.Y > 235f) { needsReset = true; break; }
                    float dx = e.X - _sim.PlayerX, dy = e.Y - _sim.PlayerY;
                    if (_activeWeaponId == "W15" && (dx * dx + dy * dy) < 85f * 85f && e.PullTimer <= 0f)
                    {
                        needsReset = true;
                        break;
                    }
                }
            }
            if (needsReset)
            {
                _dummyRespawnTimer += dt;
                if (_dummyRespawnTimer >= 0.85f)
                {
                    _dummyRespawnTimer = 0f;
                    RespawnDummies();
                }
            }
            else
            {
                _dummyRespawnTimer = 0f;
            }

            _studioView.Sync(_sim, dt);
            ApplyFixedCamera();
        }

        public float CurrentHeroMoveTimer => _sim != null ? _sim.PlayerMoveAnimTimer : 0f;

        private void ApplyFixedCamera()
        {
            if (_cam == null) return;
            _cam.transform.position = StudioOrigin + new Vector3(0f, EyeY, BoxZFront - CamDist);
            _cam.transform.rotation = Quaternion.identity;
            _cam.nearClipPlane = NearClip;
            _cam.farClipPlane = FarClip;
            float s = NearClip / CamDist;
            _cam.projectionMatrix = Matrix4x4.Frustum(
                -BoxHalfW * s,
                BoxHalfW * s,
                (0f - EyeY) * s,
                (BoxHeight - EyeY) * s,
                NearClip,
                FarClip);
        }

        private void RespawnDummies()
        {
            if (_sim == null) return;
            _sim.Enemies.Clear();
            for (int i = 0; i < _anchors.Count; i++)
            {
                var a = _anchors[i];
                _sim.SpawnSandboxDummy(a.DefId, a.X, a.Y, a.Hp);
            }
        }

        private static string ResolveShowcaseHeroForWeapon(string weaponId)
        {
            // Data-driven lookup: starter match first, then pool membership, then C01
            for (int i = 0; i < GameCatalog.HeroList.Count; i++)
                if (GameCatalog.HeroList[i].StartWeaponId == weaponId)
                    return GameCatalog.HeroList[i].Id;
            for (int i = 0; i < GameCatalog.HeroList.Count; i++)
            {
                var pool = GameCatalog.HeroList[i].WeaponPool;
                if (pool != null && pool.Contains(weaponId))
                    return GameCatalog.HeroList[i].Id;
            }
            return "C01";
        }

        private void BuildRecessedBox(Transform parent)
        {
            var boxRoot = new GameObject("Recessed3DBox").transform;
            boxRoot.SetParent(parent, false);
            boxRoot.localPosition = Vector3.zero;

            // Tileable 1m wireframe grid texture (crisp pure white + slate-blue major + light sub-grid)
            const int sz = 128;
            _gridTex = new Texture2D(sz, sz, TextureFormat.RGBA32, true)
            {
                wrapMode = TextureWrapMode.Repeat,
                filterMode = FilterMode.Trilinear
            };
            Color bg = new Color(0.965f, 0.973f, 0.988f, 1f);     // #F6F8FC
            Color major = new Color(0.737f, 0.792f, 0.863f, 1f);  // #BCCADC
            Color minor = new Color(0.890f, 0.918f, 0.957f, 1f);  // #E3EAF4
            for (int y = 0; y < sz; y++)
            {
                for (int x = 0; x < sz; x++)
                {
                    bool isMajor = x <= 1 || y <= 1 || x >= sz - 2 || y >= sz - 2;
                    bool isMinor = Mathf.Abs(x - 64) <= 0 || Mathf.Abs(y - 64) <= 0;
                    _gridTex.SetPixel(x, y, isMajor ? major : (isMinor ? minor : bg));
                }
            }
            _gridTex.Apply();

            // Sprites/Default supports vertex colors (for architectural AO shading) and stays crisp unlit
            _boxMat = new Material(Shader.Find("Sprites/Default")) { mainTexture = _gridTex };

            float w = BoxHalfW;
            float h = BoxHeight;
            float zf = BoxZFront;
            float zb = BoxZBack;
            float boxW = w * 2f;
            float boxD = zb - zf;
            // Symmetrical architectural tiling: exactly 8 tiles wide x 4 tiles high x 6 tiles deep
            const float uvW = 8f;
            const float uvH = 4f;
            const float uvD = 6f;

            // Strong front-to-back recessed light falloff so the box reads unmistakably carved INTO the window!
            Color floorFront = new Color(1.00f, 1.00f, 1.00f, 1f);
            Color floorBack = new Color(0.824f, 0.863f, 0.922f, 1f);    // #D2DCEB
            Color backTop = new Color(0.906f, 0.933f, 0.969f, 1f);      // #E7EEF7
            Color backCorner = new Color(0.800f, 0.847f, 0.910f, 1f);   // #CCD8E8
            Color sideNear = new Color(0.941f, 0.957f, 0.980f, 1f);     // #F0F4FA
            Color sideFar = new Color(0.769f, 0.824f, 0.894f, 1f);      // #C4D2E4
            Color ceilNear = new Color(0.894f, 0.925f, 0.965f, 1f);     // #E4ECF6
            Color ceilFar = new Color(0.729f, 0.784f, 0.855f, 1f);      // #BAC8DA

            // 1. Floor (y = 0)
            AddBoxWall(boxRoot, "Floor",
                new Vector3(-w, 0f, zf), new Vector3(-w, 0f, zb), new Vector3(w, 0f, zb), new Vector3(w, 0f, zf),
                new Vector2(0f, 0f), new Vector2(0f, uvD), new Vector2(uvW, uvD), new Vector2(uvW, 0f),
                floorFront, floorBack, floorBack, floorFront);

            // 2. BackWall (z = zb)
            AddBoxWall(boxRoot, "BackWall",
                new Vector3(-w, 0f, zb), new Vector3(-w, h, zb), new Vector3(w, h, zb), new Vector3(w, 0f, zb),
                new Vector2(0f, 0f), new Vector2(0f, uvH), new Vector2(uvW, uvH), new Vector2(uvW, 0f),
                backCorner, backTop, backTop, backCorner);

            // 3. LeftWall (x = -w)
            AddBoxWall(boxRoot, "LeftWall",
                new Vector3(-w, 0f, zf), new Vector3(-w, h, zf), new Vector3(-w, h, zb), new Vector3(-w, 0f, zb),
                new Vector2(0f, 0f), new Vector2(0f, uvH), new Vector2(uvD, uvH), new Vector2(uvD, 0f),
                sideNear, sideNear, sideFar, sideFar);

            // 4. RightWall (x = +w)
            AddBoxWall(boxRoot, "RightWall",
                new Vector3(w, 0f, zb), new Vector3(w, h, zb), new Vector3(w, h, zf), new Vector3(w, 0f, zf),
                new Vector2(0f, 0f), new Vector2(0f, uvH), new Vector2(uvD, uvH), new Vector2(uvD, 0f),
                sideFar, sideFar, sideNear, sideNear);

            // 5. Ceiling overhang (y = h)
            AddBoxWall(boxRoot, "Ceiling",
                new Vector3(-w, h, zb), new Vector3(-w, h, zf), new Vector3(w, h, zf), new Vector3(w, h, zb),
                new Vector2(0f, 0f), new Vector2(0f, uvD), new Vector2(uvW, uvD), new Vector2(uvW, 0f),
                ceilFar, ceilNear, ceilNear, ceilFar);

            // Crisp architectural slate-blue inner frame crease lines (4 back seams + 4 receding diagonals straight from window corners!)
            Color seamCol = new Color(0.541f, 0.624f, 0.725f, 0.96f); // #8A9FB9
            const float th = 0.032f;
            AddSeamEdge(boxRoot, "SeamBackBottom", new Vector3(0f, 0.014f, zb - 0.014f), new Vector3(boxW, th, th), seamCol);
            AddSeamEdge(boxRoot, "SeamBackTop", new Vector3(0f, h - 0.014f, zb - 0.014f), new Vector3(boxW, th, th), seamCol);
            AddSeamEdge(boxRoot, "SeamBackLeft", new Vector3(-w + 0.014f, h * 0.5f, zb - 0.014f), new Vector3(th, h, th), seamCol);
            AddSeamEdge(boxRoot, "SeamBackRight", new Vector3(w - 0.014f, h * 0.5f, zb - 0.014f), new Vector3(th, h, th), seamCol);

            AddSeamEdge(boxRoot, "SeamDepthBL", new Vector3(-w + 0.014f, 0.014f, (zf + zb) * 0.5f), new Vector3(th, th, boxD), seamCol);
            AddSeamEdge(boxRoot, "SeamDepthBR", new Vector3(w - 0.014f, 0.014f, (zf + zb) * 0.5f), new Vector3(th, th, boxD), seamCol);
            AddSeamEdge(boxRoot, "SeamDepthTL", new Vector3(-w + 0.014f, h - 0.014f, (zf + zb) * 0.5f), new Vector3(th, th, boxD), seamCol);
            AddSeamEdge(boxRoot, "SeamDepthTR", new Vector3(w - 0.014f, h - 0.014f, (zf + zb) * 0.5f), new Vector3(th, th, boxD), seamCol);

            // Subtle floor center X/Z crosshairs
            var q = _studioView.QuadSprite;
            var um = _studioView.UnlitSpriteMaterial;
            AddFloorAxis(boxRoot, "AxisX", new Vector3(0f, 0.008f, 0f), new Vector3(boxW * 0.72f, 0.042f, 1f), new Color(0.84f, 0.42f, 0.40f, 0.36f), q, um);
            AddFloorAxis(boxRoot, "AxisZ", new Vector3(0f, 0.008f, 0f), new Vector3(0.042f, boxD * 0.72f, 1f), new Color(0.32f, 0.56f, 0.84f, 0.36f), q, um);
        }

        private void AddBoxWall(Transform parent, string name,
            Vector3 v0, Vector3 v1, Vector3 v2, Vector3 v3,
            Vector2 uv0, Vector2 uv1, Vector2 uv2, Vector2 uv3,
            Color c0, Color c1, Color c2, Color c3)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            var mf = go.AddComponent<MeshFilter>();
            var mr = go.AddComponent<MeshRenderer>();
            var mesh = new Mesh
            {
                name = $"BoxWall_{name}",
                vertices = new[] { v0, v1, v2, v3 },
                uv = new[] { uv0, uv1, uv2, uv3 },
                colors = new[] { c0, c1, c2, c3 },
                triangles = new[] { 0, 1, 2, 0, 2, 3 }
            };
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            mf.sharedMesh = mesh;
            mr.sharedMaterial = _boxMat;
            mr.shadowCastingMode = ShadowCastingMode.Off;
            mr.receiveShadows = false;
            mr.sortingOrder = -10;
        }

        private void AddSeamEdge(Transform parent, string name, Vector3 localPos, Vector3 size, Color col)
        {
            if (_seamMesh == null) _seamMesh = CreateUnitCubeMesh();
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            go.transform.localPosition = localPos;
            go.transform.localScale = size;
            var mf = go.AddComponent<MeshFilter>();
            mf.sharedMesh = _seamMesh;
            var mr = go.AddComponent<MeshRenderer>();
            mr.sharedMaterial = _studioView.UnlitSpriteMaterial;
            mr.shadowCastingMode = ShadowCastingMode.Off;
            mr.receiveShadows = false;
            mr.sortingOrder = -8;
            var mpb = new MaterialPropertyBlock();
            mpb.SetColor("_Color", col);
            mr.SetPropertyBlock(mpb);
        }

        private static Mesh CreateUnitCubeMesh()
        {
            const float h = 0.5f;
            var mesh = new Mesh
            {
                name = "SeamUnitCubeNoCollider",
                vertices = new[]
                {
                    new Vector3(-h,-h,-h), new Vector3( h,-h,-h), new Vector3( h, h,-h), new Vector3(-h, h,-h),
                    new Vector3(-h,-h, h), new Vector3( h,-h, h), new Vector3( h, h, h), new Vector3(-h, h, h),
                },
                triangles = new[]
                {
                    0,2,1, 0,3,2, // front
                    5,6,4, 4,6,7, // back
                    4,7,0, 0,7,3, // left
                    1,2,5, 5,2,6, // right
                    3,7,2, 2,7,6, // top
                    4,0,5, 5,0,1  // bottom
                }
            };
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            return mesh;
        }

        private static void AddFloorAxis(Transform parent, string name, Vector3 pos, Vector3 scale, Color col, Sprite quad, Material mat)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            go.transform.localPosition = pos;
            go.transform.localRotation = Quaternion.Euler(90f, 0f, 0f);
            go.transform.localScale = scale;
            var sr = go.AddComponent<SpriteRenderer>();
            sr.sharedMaterial = mat;
            sr.sprite = quad;
            sr.color = col;
            sr.sortingOrder = -5;
        }

        public void Dispose()
        {
            if (_disposed) return;
            _disposed = true;
            if (_cam != null) _cam.targetTexture = null;
            if (_hostGo != null) UnityEngine.Object.Destroy(_hostGo);
            if (_boxMat != null) UnityEngine.Object.Destroy(_boxMat);
            if (_seamMesh != null) UnityEngine.Object.Destroy(_seamMesh);
            if (_gridTex != null) UnityEngine.Object.Destroy(_gridTex);
            if (Texture != null)
            {
                Texture.Release();
                UnityEngine.Object.Destroy(Texture);
                Texture = null;
            }
        }
    }
}
