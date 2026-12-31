using System;
using System.Collections.Generic;
using TimeSurvival.Core;
using UnityEngine;
using UnityEngine.UI;

namespace TimeSurvival.Runtime
{
    /// <summary>
    /// Standalone interactive VFX & Animation Gallery ("特效图鉴") opened from the Debug Drawer.
    /// Showcases all 6 Heroes' 6-pose animations, all 14 Enemies' directional/hit animations,
    /// and all 17 Weapons' live Base & Evolved VFX using the exact PopupBookWorldView procedural textures.
    /// </summary>
    public sealed class VfxShowcaseController : MonoBehaviour
    {
        private static readonly Color ColBg = Hex("#FFF8EA");
        private static readonly Color ColPanel = Hex("#FFF1D6");
        private static readonly Color ColCard = Hex("#FFFDF7");
        private static readonly Color ColInk = Hex("#3A2118");
        private static readonly Color ColMuted = Hex("#6B574B");
        private static readonly Color ColBorder = Hex("#E9DCC9");
        private static readonly Color ColRed = Hex("#C9342B");
        private static readonly Color ColGold = Hex("#FFC843");
        private static readonly Color ColJade = Hex("#0C6B62");
        private static readonly Color ColStageNight = Hex("#1A2238");

        private GameApp _app;
        private Font _font;
        private RectTransform _root;
        private Action _onBack;

        // Tab & selection state
        private int _tab = 2; // 0=Heroes, 1=Enemies, 2=Weapons
        private string _heroId = "C01";
        private int _heroPose; // 0=Auto, 1=Front, 2=Back, 3=RightWalk, 4=LeftWalk, 5=Attack, 6=Hit
        private string _enemyId = "E01";
        private int _enemyPose; // 0=Auto, 1=Front, 2=Back, 3=SideWalk, 4=Hit
        private string _weaponId = "W12"; // Open straight onto redesigned 春联笔 for quick inspection
        private bool _weaponEvolved;

        // Stage animation refs
        private float _animTime;
        private float _cycleTime;
        private RectTransform _stageArea;
        private Image _actorImg;
        private RectTransform _actorRt;
        private Image _dummyImg;
        private RectTransform _dummyRt;
        private RectTransform _fxLayer;
        private Text _poseBadgeTxt;

        // Pooled FX images inside _fxLayer
        private struct FxSlot
        {
            public RectTransform Rt;
            public Image Img;
        }
        private readonly List<FxSlot> _fxSlots = new List<FxSlot>();
        private int _fxUsed;

        // Cached hero/enemy sprites for smooth zero-GC animation ticks
        private Sprite[] _heroSprites = new Sprite[6]; // front, back, side, side_walk, attack, hit
        private Sprite[] _enemySprites = new Sprite[3]; // front, back, side

        public void Build(RectTransform parent, GameApp app, Font font, Action onBack)
        {
            _app = app;
            _font = font;
            _onBack = onBack;
            _root = MakeFullRect(parent, "VfxShowcaseRoot");
            RebuildAll();
        }

        private void Update()
        {
            if (_root == null || !_root.gameObject.activeInHierarchy || _app == null) return;
            float dt = Mathf.Min(Time.unscaledDeltaTime, 0.05f);
            _animTime += dt;
            _cycleTime += dt;

            if (_tab == 0) TickHeroStage();
            else if (_tab == 1) TickEnemyStage();
            else TickWeaponStage();
        }

        private void RebuildAll()
        {
            ClearChildren(_root);
            _fxSlots.Clear();
            _fxUsed = 0;

            var bg = MakeImage(_root, "Bg", ColBg);
            Stretch(bg.rectTransform);

            // Header bar
            var bar = MakeImage(_root, "Header", ColPanel);
            bar.rectTransform.anchorMin = new Vector2(0f, 1f);
            bar.rectTransform.anchorMax = new Vector2(1f, 1f);
            bar.rectTransform.offsetMin = new Vector2(0f, -88f);
            bar.rectTransform.offsetMax = Vector2.zero;

            var back = MakeButton(bar.rectTransform, "< 返回", 21, ColCard, ColInk, () =>
            {
                _app.AudioEngine.PlayPageFlip();
                _onBack?.Invoke();
            });
            SetRect(back.GetComponent<RectTransform>(), new Vector2(0f, 0.5f), new Vector2(0f, 0.5f), new Vector2(70f, 0f), new Vector2(114f, 48f));
            MakeText(bar.rectTransform, "特效图鉴 · 动画与招式预览", 25, ColInk, TextAnchor.MiddleCenter, bold: true);

            // 3 Top Tabs
            string[] tabNames = { "搭档动画 (6)", "小热闹 (14)", "武器特效 (17)" };
            for (int i = 0; i < 3; i++)
            {
                int captured = i;
                bool active = _tab == i;
                var tb = MakeButton(_root, tabNames[i], 20, active ? ColRed : ColCard, active ? Color.white : ColInk, () =>
                {
                    _app.AudioEngine.PlayUiTap();
                    _tab = captured;
                    _cycleTime = 0f;
                    RebuildAll();
                });
                SetRect(tb.GetComponent<RectTransform>(), new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(-224f + i * 224f, -124f), new Vector2(214f, 48f));
            }

            // Live Preview Stage Card
            var stageFrame = MakeCard(_root, "StageFrame", new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -310f), new Vector2(684f, 300f), ColStageNight, ColGold);
            _stageArea = MakeFullRect(stageFrame, "StageArea");
            _stageArea.offsetMin = new Vector2(4f, 4f);
            _stageArea.offsetMax = new Vector2(-4f, -4f);
            _stageArea.gameObject.AddComponent<RectMask2D>();

            // Subtle stage spotlight disc
            var floorGlow = MakeImage(_stageArea, "FloorGlow", new Color(0.28f, 0.36f, 0.56f, 0.28f));
            floorGlow.sprite = _app.WorldView.CircleSprite;
            floorGlow.raycastTarget = false;
            SetRect(floorGlow.rectTransform, new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(0f, -54f), new Vector2(560f, 110f));

            _fxLayer = MakeFullRect(_stageArea, "FxLayer");

            var actorGo = MakeImage(_stageArea, "Actor", Color.white);
            actorGo.preserveAspect = true;
            actorGo.raycastTarget = false;
            _actorImg = actorGo;
            _actorRt = actorGo.rectTransform;

            var dummyGo = MakeImage(_stageArea, "Dummy", Color.white);
            dummyGo.preserveAspect = true;
            dummyGo.raycastTarget = false;
            _dummyImg = dummyGo;
            _dummyRt = dummyGo.rectTransform;

            var badgePill = MakeCard(_stageArea, "PoseBadge", new Vector2(0f, 1f), new Vector2(0f, 1f), new Vector2(126f, -24f), new Vector2(226f, 32f), new Color(0.08f, 0.10f, 0.18f, 0.72f), ColGold);
            _poseBadgeTxt = MakeText(badgePill, "", 15, ColGold, TextAnchor.MiddleCenter, bold: true);

            // Control Strip directly beneath Stage
            BuildControlStrip();

            // Info Card beneath Controls
            BuildInfoCard();

            // 3-Column Bottom Selector Grid
            BuildSelectorGrid();

            // Prime stage sprites
            PrepareStageSprites();
            _cycleTime = 0f;
            if (_tab == 0) TickHeroStage();
            else if (_tab == 1) TickEnemyStage();
            else TickWeaponStage();
        }

        private void BuildControlStrip()
        {
            var strip = MakeRect(_root, "Controls", new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -488f), new Vector2(684f, 44f));
            if (_tab == 0)
            {
                string[] poses = { "自动轮播", "正面", "背面", "右走", "左走", "攻击", "受击" };
                float w = 92f;
                for (int i = 0; i < poses.Length; i++)
                {
                    int cap = i;
                    bool on = _heroPose == i;
                    var b = MakeButton(strip, poses[i], 15, on ? ColJade : ColCard, on ? Color.white : ColInk, () =>
                    {
                        _app.AudioEngine.PlayUiTap();
                        _heroPose = cap;
                        _cycleTime = 0f;
                        RebuildAll();
                    });
                    SetRect(b.GetComponent<RectTransform>(), new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(-294f + i * 98f, 0f), new Vector2(w, 40f));
                }
            }
            else if (_tab == 1)
            {
                string[] poses = { "自动轮播", "正面", "背面", "侧面走", "受击闪白" };
                for (int i = 0; i < poses.Length; i++)
                {
                    int cap = i;
                    bool on = _enemyPose == i;
                    var b = MakeButton(strip, poses[i], 16, on ? ColJade : ColCard, on ? Color.white : ColInk, () =>
                    {
                        _app.AudioEngine.PlayUiTap();
                        _enemyPose = cap;
                        _cycleTime = 0f;
                        RebuildAll();
                    });
                    SetRect(b.GetComponent<RectTransform>(), new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(-264f + i * 132f, 0f), new Vector2(124f, 40f));
                }
            }
            else
            {
                var baseBtn = MakeButton(strip, "基础形态", 18, !_weaponEvolved ? ColJade : ColCard, !_weaponEvolved ? Color.white : ColInk, () =>
                {
                    _app.AudioEngine.PlayUiTap();
                    _weaponEvolved = false;
                    _cycleTime = 0f;
                    RebuildAll();
                });
                SetRect(baseBtn.GetComponent<RectTransform>(), new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(-224f, 0f), new Vector2(214f, 40f));

                var evoBtn = MakeButton(strip, "进化形态", 18, _weaponEvolved ? ColRed : ColCard, _weaponEvolved ? Color.white : ColInk, () =>
                {
                    _app.AudioEngine.PlayUiTap();
                    _weaponEvolved = true;
                    _cycleTime = 0f;
                    RebuildAll();
                });
                SetRect(evoBtn.GetComponent<RectTransform>(), new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(0f, 0f), new Vector2(214f, 40f));

                var replayBtn = MakeButton(strip, "重播特效", 18, ColGold, ColInk, () =>
                {
                    _app.AudioEngine.PlaySealStamp();
                    _cycleTime = 0f;
                });
                SetRect(replayBtn.GetComponent<RectTransform>(), new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(224f, 0f), new Vector2(214f, 40f));
            }
        }

        private void BuildInfoCard()
        {
            var card = MakeCard(_root, "InfoCard", new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -578f), new Vector2(684f, 118f), ColCard, ColBorder);
            string body;
            if (_tab == 0)
            {
                var h = GameCatalog.Heroes[_heroId];
                body = $"<b>{h.Name}（{h.Id}）</b>  ·  特性：{h.TraitName}（{h.TraitSummary}）\n" +
                       $"元气上限：{h.BaseHp}  |  初始招式：{GameCatalog.Weapons[h.StartWeaponId].Name}  |  {h.PoolSummary}\n" +
                       $"<color=#6B574B>{h.Description}</color>";
            }
            else if (_tab == 1)
            {
                var e = GameCatalog.Enemies[_enemyId];
                string kindTag = e.Group == 4 ? "压轴首领" : (e.Group == 3 ? "精英" : $"第 {e.Group + 1} 梯队");
                body = $"<b>{e.Name}（{e.Id} · {kindTag}）</b>  ·  生命 {e.BaseHp}  ·  伤害 {e.BaseDamage}  ·  移速 {(e.BaseSpeed / GameCatalog.SimUnitsPerMeter):F2}m/s\n" +
                       $"护甲 {e.Armor}  ·  喜气 {e.Xp}  ·  福气 {e.FortuneAmount}（掉率 {(int)(e.FortuneChance * 100)}%）  ·  体积半径 {(e.Radius / GameCatalog.SimUnitsPerMeter):F2}m\n" +
                       $"<color=#6B574B>{e.Description}</color>";
            }
            else
            {
                var w = GameCatalog.Weapons[_weaponId];
                string pair = string.IsNullOrEmpty(w.PairedPassiveId)
                    ? "任意剪春专属被动 (SI01–SI04)"
                    : $"{GameCatalog.Passives[w.PairedPassiveId].Name} ({w.PairedPassiveId})";
                float dmg = _weaponEvolved ? w.EvolvedDamage : w.BaseDamage;
                float cd = _weaponEvolved ? w.EvolvedCooldown : w.BaseCooldown;
                float rngM = (_weaponEvolved ? w.EvolvedRange : w.BaseRange) / GameCatalog.SimUnitsPerMeter;
                string nm = _weaponEvolved ? $"{w.EvolvedName}（{w.EvolvedId} · 进化）" : $"{w.Name}（{w.Id} · 基础）";
                string desc = _weaponEvolved ? w.EvolvedDescription : w.Description;
                body = $"<b>{nm}</b>  ·  伤害 {dmg:F0}  ·  冷却 {cd:F2}s  ·  射程 {(rngM > 0.01f ? rngM.ToString("F1") + "m" : "追踪/全屏")}\n" +
                       $"进化配对：{pair}  |  数量 {( _weaponEvolved ? w.EvolvedCount : w.BaseCount )}  |  穿透 {(_weaponEvolved ? w.EvolvedPierce : w.BasePierce)}\n" +
                       $"<color=#6B574B>{desc}</color>";
            }
            var txt = MakeText(card, body, 17, ColInk, TextAnchor.MiddleLeft);
            txt.rectTransform.offsetMin = new Vector2(14f, 6f);
            txt.rectTransform.offsetMax = new Vector2(-14f, -6f);
        }

        private void BuildSelectorGrid()
        {
            var grid = MakeGridScrollArea(_root, -650f, -14f, new Vector2(214f, 96f), new Vector2(10f, 10f), 3);

            if (_tab == 0)
            {
                foreach (var h in GameCatalog.HeroList)
                {
                    var cap = h;
                    bool sel = h.Id == _heroId;
                    var c = MakeGridCard(grid, sel ? ColPanel : ColCard, sel ? ColRed : ColBorder);
                    var icon = MakeImage(c, "Icon", Color.white);
                    icon.sprite = _app.WorldView.LoadSprite($"Art/Heroes/{h.Id}_front") ?? _app.WorldView.LoadSprite($"Art/Heroes/{h.Id}");
                    icon.preserveAspect = true;
                    icon.raycastTarget = false;
                    SetRect(icon.rectTransform, new Vector2(0f, 0.5f), new Vector2(0f, 0.5f), new Vector2(44f, 0f), new Vector2(72f, 72f));
                    var lb = MakeText(c, $"<b>{h.Name}</b>\n<color=#6B574B>{h.TraitName}</color>", 16, ColInk, TextAnchor.MiddleLeft);
                    lb.rectTransform.offsetMin = new Vector2(84f, 4f);
                    lb.rectTransform.offsetMax = new Vector2(-6f, -4f);
                    var btn = c.gameObject.AddComponent<Button>();
                    btn.targetGraphic = c.GetComponent<Image>();
                    btn.onClick.AddListener(() => { _app.AudioEngine.PlayUiTap(); _heroId = cap.Id; RebuildAll(); });
                }
            }
            else if (_tab == 1)
            {
                foreach (var e in GameCatalog.EnemyList)
                {
                    var cap = e;
                    bool sel = e.Id == _enemyId;
                    var c = MakeGridCard(grid, sel ? ColPanel : ColCard, sel ? ColRed : ColBorder);
                    var icon = MakeImage(c, "Icon", Color.white);
                    icon.sprite = _app.WorldView.LoadSprite($"Art/Enemies/{e.Id}_front") ?? _app.WorldView.LoadSprite($"Art/Enemies/{e.Id}");
                    icon.preserveAspect = true;
                    icon.raycastTarget = false;
                    SetRect(icon.rectTransform, new Vector2(0f, 0.5f), new Vector2(0f, 0.5f), new Vector2(42f, 0f), new Vector2(68f, 68f));
                    var lb = MakeText(c, $"<b>{e.Name}</b>\n<color=#6B574B>{e.Id}</color>", 16, ColInk, TextAnchor.MiddleLeft);
                    lb.rectTransform.offsetMin = new Vector2(80f, 4f);
                    lb.rectTransform.offsetMax = new Vector2(-6f, -4f);
                    var btn = c.gameObject.AddComponent<Button>();
                    btn.targetGraphic = c.GetComponent<Image>();
                    btn.onClick.AddListener(() => { _app.AudioEngine.PlayUiTap(); _enemyId = cap.Id; RebuildAll(); });
                }
            }
            else
            {
                foreach (var w in GameCatalog.WeaponList)
                {
                    var cap = w;
                    bool sel = w.Id == _weaponId;
                    var c = MakeGridCard(grid, sel ? ColPanel : ColCard, sel ? ColRed : ColBorder);
                    var icon = MakeImage(c, "Icon", Color.white);
                    icon.sprite = _app.WorldView.LoadWeaponSpriteFallback(_weaponEvolved ? w.EvolvedId : w.Id);
                    icon.preserveAspect = true;
                    icon.raycastTarget = false;
                    SetRect(icon.rectTransform, new Vector2(0f, 0.5f), new Vector2(0f, 0.5f), new Vector2(40f, 0f), new Vector2(64f, 64f));
                    string wName = _weaponEvolved ? w.EvolvedName : w.Name;
                    string tag = _weaponEvolved ? w.EvolvedId : w.Id;
                    var lb = MakeText(c, $"<b>{wName}</b>\n<color=#6B574B>{tag}</color>", 16, ColInk, TextAnchor.MiddleLeft);
                    lb.rectTransform.offsetMin = new Vector2(76f, 4f);
                    lb.rectTransform.offsetMax = new Vector2(-6f, -4f);
                    var btn = c.gameObject.AddComponent<Button>();
                    btn.targetGraphic = c.GetComponent<Image>();
                    btn.onClick.AddListener(() => { _app.AudioEngine.PlayUiTap(); _weaponId = cap.Id; _cycleTime = 0f; RebuildAll(); });
                }
            }
        }

        private void PrepareStageSprites()
        {
            var wv = _app.WorldView;
            // Hero poses
            string hid = _tab == 2 ? (_weaponId == "W09" ? "C05" : "C01") : _heroId;
            var fallbackHero = wv.LoadSprite($"Art/Heroes/{hid}_front") ?? wv.LoadSprite($"Art/Heroes/{hid}");
            _heroSprites[0] = fallbackHero;
            _heroSprites[1] = wv.LoadSprite($"Art/Heroes/{hid}_back") ?? fallbackHero;
            _heroSprites[2] = wv.LoadSprite($"Art/Heroes/{hid}_side") ?? fallbackHero;
            _heroSprites[3] = wv.LoadSprite($"Art/Heroes/{hid}_side_walk") ?? _heroSprites[2];
            _heroSprites[4] = wv.LoadSprite($"Art/Heroes/{hid}_attack") ?? fallbackHero;
            _heroSprites[5] = wv.LoadSprite($"Art/Heroes/{hid}_hit") ?? fallbackHero;

            // Enemy poses
            var fallbackEnemy = wv.LoadSprite($"Art/Enemies/{_enemyId}_front") ?? wv.LoadSprite($"Art/Enemies/{_enemyId}");
            _enemySprites[0] = fallbackEnemy;
            _enemySprites[1] = wv.LoadSprite($"Art/Enemies/{_enemyId}_back") ?? fallbackEnemy;
            _enemySprites[2] = wv.LoadSprite($"Art/Enemies/{_enemyId}_side") ?? fallbackEnemy;

            _dummyImg.sprite = wv.LoadSprite("Art/Enemies/E01_front") ?? wv.LoadSprite("Art/Enemies/E01");
        }

        private void TickHeroStage()
        {
            BeginFxFrame();
            _dummyImg.enabled = false;
            _actorImg.enabled = true;

            int pose = _heroPose == 0 ? (((int)(_cycleTime / 1.35f)) % 6) + 1 : _heroPose;
            Sprite spr = _heroSprites[0];
            bool flipX = false;
            float waddle = 0f;
            float bob = 0f;
            Color tint = Color.white;
            string label = "正面待机";

            switch (pose)
            {
                case 1:
                    spr = _heroSprites[0];
                    bob = Mathf.Sin(_animTime * 4f) * 6f;
                    label = "正面待机";
                    break;
                case 2:
                    spr = _heroSprites[1];
                    bob = Mathf.Abs(Mathf.Sin(_animTime * 8f)) * 10f;
                    waddle = Mathf.Sin(_animTime * 8f) * 5f;
                    label = "背面行走";
                    break;
                case 3:
                    spr = ((int)(_animTime * 8f) % 2 == 0) ? _heroSprites[2] : _heroSprites[3];
                    bob = Mathf.Abs(Mathf.Sin(_animTime * 10f)) * 11f;
                    waddle = Mathf.Sin(_animTime * 10f) * 6f;
                    label = "向右行走 (8Hz)";
                    break;
                case 4:
                    spr = ((int)(_animTime * 8f) % 2 == 0) ? _heroSprites[2] : _heroSprites[3];
                    flipX = true;
                    bob = Mathf.Abs(Mathf.Sin(_animTime * 10f)) * 11f;
                    waddle = Mathf.Sin(_animTime * 10f) * 6f;
                    label = "向左行走 (翻转)";
                    break;
                case 5:
                    spr = _heroSprites[4];
                    bob = Mathf.Sin(_animTime * 14f) * 8f;
                    waddle = -8f + Mathf.Sin(_animTime * 18f) * 5f;
                    label = "攻击挥招";
                    break;
                case 6:
                    spr = _heroSprites[5];
                    tint = ((int)(_animTime * 12f) % 2 == 0) ? new Color(1f, 0.72f, 0.62f, 1f) : Color.white;
                    waddle = Mathf.Sin(_animTime * 28f) * 7f;
                    label = "受击闪白";
                    break;
            }

            _actorImg.sprite = spr;
            _actorImg.color = tint;
            SetRect(_actorRt, new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(0f, -2f + bob), new Vector2(218f, 218f));
            _actorRt.localScale = new Vector3(flipX ? -1f : 1f, 1f, 1f);
            _actorRt.localRotation = Quaternion.Euler(0f, 0f, waddle);
            if (_poseBadgeTxt != null) _poseBadgeTxt.text = $"{GameCatalog.Heroes[_heroId].Name} · {label}";
            EndFxFrame();
        }

        private void TickEnemyStage()
        {
            BeginFxFrame();
            _dummyImg.enabled = false;
            _actorImg.enabled = true;

            int pose = _enemyPose == 0 ? (((int)(_cycleTime / 1.4f)) % 4) + 1 : _enemyPose;
            Sprite spr = _enemySprites[0];
            bool flipX = false;
            float waddle = Mathf.Sin(_animTime * 9f) * 6f;
            float bob = Mathf.Abs(Mathf.Sin(_animTime * 9f)) * 10f;
            Color tint = Color.white;
            string label = "正面";

            switch (pose)
            {
                case 1: spr = _enemySprites[0]; label = "正面朝向"; break;
                case 2: spr = _enemySprites[1]; label = "背面朝向"; break;
                case 3:
                    spr = _enemySprites[2];
                    flipX = ((int)(_cycleTime / 1.2f) % 2) == 1;
                    label = flipX ? "侧面走 (左)" : "侧面走 (右)";
                    break;
                case 4:
                    spr = _enemySprites[0];
                    tint = ((int)(_animTime * 14f) % 2 == 0) ? new Color(1f, 0.90f, 0.52f, 1f) : Color.white;
                    waddle = Mathf.Sin(_animTime * 28f) * 9f;
                    label = "受击闪白";
                    break;
            }

            float sz = _enemyId == "B01" ? 236f : (_enemyId == "EL01" ? 212f : 186f);
            _actorImg.sprite = spr;
            _actorImg.color = tint;
            SetRect(_actorRt, new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(0f, -4f + bob), new Vector2(sz, sz));
            _actorRt.localScale = new Vector3(flipX ? -1f : 1f, 1f, 1f);
            _actorRt.localRotation = Quaternion.Euler(0f, 0f, waddle);
            if (_poseBadgeTxt != null) _poseBadgeTxt.text = $"{GameCatalog.Enemies[_enemyId].Name} · {label}";
            EndFxFrame();
        }

        private void TickWeaponStage()
        {
            BeginFxFrame();
            var wv = _app.WorldView;
            var wDef = GameCatalog.Weapons[_weaponId];
            string vis = _weaponEvolved ? wDef.EvolvedId : wDef.Id;
            Sprite wSpr = wv.LoadWeaponSpriteFallback(vis) ?? wv.CircleSprite;

            float period = 1.65f;
            float t = (_cycleTime % period) / period; // 0..1 loop

            Vector2 heroPos = new Vector2(-190f, -14f);
            Vector2 dummyPos = new Vector2(186f, -14f);

            // Position hero & dummy
            _actorImg.enabled = true;
            _actorImg.sprite = t < 0.25f ? _heroSprites[4] : _heroSprites[0];
            _actorImg.color = Color.white;
            SetRect(_actorRt, new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), heroPos + new Vector2(0f, Mathf.Sin(_animTime * 5f) * 4f), new Vector2(118f, 118f));
            _actorRt.localScale = Vector3.one;
            _actorRt.localRotation = Quaternion.Euler(0f, 0f, t < 0.22f ? -6f : 0f);

            _dummyImg.enabled = true;
            bool dummyHit = t > 0.24f && t < 0.42f;
            _dummyImg.color = dummyHit ? new Color(1f, 0.86f, 0.48f, 1f) : Color.white;
            Vector2 dummyShift = (_weaponId == "W15" && t > 0.20f)
                ? Vector2.Lerp(dummyPos, heroPos + new Vector2(115f, 0f), Mathf.Clamp01((t - 0.20f) / 0.45f))
                : dummyPos + (dummyHit ? new Vector2(Mathf.Sin(_animTime * 45f) * 6f, 0f) : Vector2.zero);
            SetRect(_dummyRt, new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), dummyShift, new Vector2(104f, 104f));

            if (_poseBadgeTxt != null)
            {
                string nm = _weaponEvolved ? wDef.EvolvedName : wDef.Name;
                _poseBadgeTxt.text = $"{nm} · {(_weaponEvolved ? "进化特效" : "基础特效")}";
            }

            // Live animated weapon preview matching real in-game PopupBookWorldView textures!
            switch (_weaponId)
            {
                case "W01": // Fan sweep / 360° crimson-gold halo
                {
                    if (_weaponEvolved)
                        PlaceFx(wv.WarmHearthSprite, heroPos, new Vector2(280f, 280f) * Mathf.Lerp(0.45f, 1.15f, t), _animTime * 110f, new Color(1f, 0.46f, 0.26f, 0.88f * (1f - t * 0.65f)));
                    float sweep = Mathf.Lerp(-68f, 68f, Mathf.Clamp01(t / 0.55f));
                    PlaceFx(wv.CrescentSprite, heroPos + new Vector2(Mathf.Cos(sweep * Mathf.Deg2Rad) * 64f, Mathf.Sin(sweep * Mathf.Deg2Rad) * 64f), new Vector2(140f, 140f), sweep, _weaponEvolved ? new Color(1f, 0.90f, 0.40f, 0.92f * (1f - t * 0.5f)) : new Color(1f, 0.42f, 0.28f, 0.90f * (1f - t * 0.5f)));
                    PlaceFx(wSpr, heroPos + new Vector2(Mathf.Cos(sweep * Mathf.Deg2Rad) * 90f, Mathf.Sin(sweep * Mathf.Deg2Rad) * 90f), new Vector2(82f, 82f), sweep, Color.white);
                    break;
                }
                case "W02": // Tanghulu linear pierce
                {
                    int cnt = _weaponEvolved ? 5 : 2;
                    for (int i = 0; i < cnt; i++)
                    {
                        float spread = cnt == 1 ? 0f : Mathf.Lerp(-24f, 24f, i / (float)(cnt - 1));
                        float rad = spread * Mathf.Deg2Rad;
                        float dist = t * 520f;
                        PlaceFx(wSpr, heroPos + new Vector2(Mathf.Cos(rad) * dist, Mathf.Sin(rad) * dist), new Vector2(68f, 68f), spread, Color.white);
                    }
                    break;
                }
                case "W03": // Orbit lanterns
                {
                    int cnt = _weaponEvolved ? 4 : 2;
                    for (int i = 0; i < cnt; i++)
                    {
                        float a = _animTime * 2.8f + i * (Mathf.PI * 2f / cnt);
                        PlaceFx(wSpr, heroPos + new Vector2(Mathf.Cos(a) * 96f, Mathf.Sin(a) * 76f), new Vector2(68f, 68f), 0f, _weaponEvolved ? new Color(1f, 0.92f, 0.52f, 1f) : Color.white);
                    }
                    break;
                }
                case "W04": // Boomerang greeting card
                {
                    int cnt = _weaponEvolved ? 2 : 1;
                    for (int i = 0; i < cnt; i++)
                    {
                        float s = i == 0 ? 1f : -1f;
                        float dist = Mathf.Sin(t * Mathf.PI) * 380f;
                        PlaceFx(wSpr, heroPos + new Vector2(dist * s, Mathf.Sin(t * Mathf.PI * 2f) * 26f * s), new Vector2(72f, 72f), _animTime * 480f, Color.white);
                    }
                    break;
                }
                case "W05": // Sugar frost ground rings
                {
                    int cnt = _weaponEvolved ? 3 : 2;
                    for (int i = 0; i < cnt; i++)
                    {
                        Vector2 p = dummyPos + new Vector2(-120f + i * 95f, (i % 2 == 0 ? -36f : 32f));
                        float s = (160f + (_weaponEvolved ? 34f : 0f)) * (0.94f + 0.06f * Mathf.Sin(_animTime * 5f + i));
                        PlaceFx(wv.SugarFrostSprite, p, new Vector2(s, s * 0.72f), _animTime * 24f + i * 40f, new Color(1f, 0.97f, 0.88f, 0.90f));
                    }
                    break;
                }
                case "W06": // Firecracker orbit / homing
                {
                    int cnt = _weaponEvolved ? 3 : 2;
                    for (int i = 0; i < cnt; i++)
                    {
                        if (_weaponEvolved)
                        {
                            float lt = Mathf.Clamp01((t - i * 0.14f) / 0.55f);
                            Vector2 p = Vector2.Lerp(heroPos, dummyPos, lt) + new Vector2(0f, Mathf.Sin(lt * Mathf.PI) * (40f + i * 24f));
                            PlaceFx(wSpr, p, new Vector2(64f, 64f), _animTime * 320f, Color.white);
                            if (lt > 0.92f)
                                PlaceFx(wv.FireRingSprite, dummyPos, new Vector2(160f, 160f) * (1f + (t - 0.5f)), 0f, new Color(1f, 0.52f, 0.20f, 0.85f * (1f - t)));
                        }
                        else
                        {
                            float a = _animTime * 3.5f + i * Mathf.PI;
                            PlaceFx(wSpr, heroPos + new Vector2(Mathf.Cos(a) * 108f, Mathf.Sin(a) * 80f), new Vector2(62f, 62f), _animTime * 180f, Color.white);
                        }
                    }
                    break;
                }
                case "W07": // Warm hearth aura
                {
                    float dia = (_weaponEvolved ? 270f : 210f) * (0.94f + 0.08f * Mathf.Sin(_animTime * 4f));
                    PlaceFx(wv.WarmHearthSprite, heroPos, new Vector2(dia, dia * 0.82f), _animTime * 18f, _weaponEvolved ? new Color(1f, 0.58f, 0.24f, 0.92f) : new Color(1f, 0.78f, 0.34f, 0.88f));
                    PlaceFx(wSpr, heroPos + new Vector2(0f, 82f), new Vector2(54f, 54f), 0f, Color.white);
                    break;
                }
                case "W08": // Giant firecracker explosion + fire ring
                {
                    if (t < 0.48f)
                    {
                        float lt = t / 0.48f;
                        Vector2 p = Vector2.Lerp(heroPos, dummyPos, lt) + new Vector2(0f, Mathf.Sin(lt * Mathf.PI) * 90f);
                        PlaceFx(wSpr, p, new Vector2(72f, 72f), lt * 540f, Color.white);
                    }
                    else
                    {
                        float bt = (t - 0.48f) / 0.52f;
                        float s = Mathf.Lerp(100f, _weaponEvolved ? 270f : 210f, bt);
                        PlaceFx(wv.FireRingSprite, dummyPos, new Vector2(s, s * 0.78f), _animTime * 45f, new Color(1f, 0.50f, 0.20f, 0.95f * (1f - bt * 0.5f)));
                    }
                    break;
                }
                case "W09": // Scissors ricochet
                {
                    int cnt = _weaponEvolved ? 8 : 3;
                    for (int i = 0; i < cnt; i++)
                    {
                        float ang = _weaponEvolved ? i * (Mathf.PI * 2f / cnt) : Mathf.Lerp(-0.45f, 0.45f, i / 2f);
                        float dist = t * 240f;
                        Vector2 p = heroPos + new Vector2(Mathf.Cos(ang) * dist, Mathf.Sin(ang) * dist);
                        float sz = (_weaponEvolved && i % 2 == 0) ? 72f : 52f;
                        PlaceFx(wSpr, p, new Vector2(sz, sz), _animTime * 540f, Color.white);
                    }
                    break;
                }
                case "W10": // Salvo cannon
                {
                    int cnt = _weaponEvolved ? 8 : 4;
                    for (int i = 0; i < cnt; i++)
                    {
                        float lt = ((t * 2f + i * 0.14f) % 1f);
                        Vector2 p = Vector2.Lerp(heroPos, dummyPos, lt);
                        PlaceFx(wSpr, p, new Vector2(46f, 46f), 0f, _weaponEvolved ? new Color(1f, 0.92f, 0.54f, 1f) : Color.white);
                    }
                    break;
                }
                case "W11": // Feather duster fan
                {
                    int cnt = _weaponEvolved ? 10 : 5;
                    for (int i = 0; i < cnt; i++)
                    {
                        float spread = Mathf.Lerp(_weaponEvolved ? -42f : -26f, _weaponEvolved ? 42f : 26f, i / (float)(cnt - 1));
                        float rad = spread * Mathf.Deg2Rad;
                        float dist = t * 440f;
                        PlaceFx(wSpr, heroPos + new Vector2(Mathf.Cos(rad) * dist, Mathf.Sin(rad) * dist), new Vector2(54f, 54f), spread, Color.white);
                    }
                    break;
                }
                case "W12": // Couplet brush calligraphy ink stroke!
                {
                    float fade = t < 0.72f ? 1f : Mathf.Clamp01((1f - t) / 0.28f);
                    float grow = Mathf.Clamp01(t / 0.18f);
                    float mainLen = Mathf.Lerp(120f, 540f, grow);
                    float mainWid = (_weaponEvolved ? 72f : 56f) * (0.92f + 0.08f * Mathf.Sin(_animTime * 22f));
                    Vector2 mainMid = heroPos + new Vector2(mainLen * 0.5f, 0f);
                    PlaceFx(wv.CoupletBeamSprite, mainMid, new Vector2(mainLen, mainWid), 0f, _weaponEvolved ? new Color(1f, 0.92f, 0.58f, fade) : new Color(1f, 0.97f, 0.90f, fade));
                    if (_weaponEvolved)
                    {
                        float subLen = 280f * grow;
                        PlaceFx(wv.CoupletBeamSprite, dummyPos + new Vector2(0f, 64f), new Vector2(subLen, 42f), 45f, new Color(1f, 0.88f, 0.50f, fade));
                        PlaceFx(wv.CoupletBeamSprite, dummyPos + new Vector2(0f, -64f), new Vector2(subLen, 42f), -45f, new Color(1f, 0.88f, 0.50f, fade));
                    }
                    PlaceFx(wSpr, heroPos + new Vector2(28f, 18f), new Vector2(68f, 68f), -25f + t * 20f, Color.white);
                    break;
                }
                case "W13": // Popping candy bounce bombs
                {
                    int hops = _weaponEvolved ? 3 : 2;
                    for (int i = 0; i < hops; i++)
                    {
                        float ht = Mathf.Clamp01((t - i * 0.24f) / 0.36f);
                        if (ht <= 0f) continue;
                        Vector2 p = dummyPos + new Vector2(-110f + i * 95f, i % 2 == 0 ? 10f : -28f);
                        float sc = Mathf.Lerp(60f, 170f, ht) * Mathf.Pow(0.85f, i);
                        PlaceFx(wv.FireRingSprite, p, new Vector2(sc, sc * 0.78f), _animTime * 40f, new Color(1f, 0.62f, 0.26f, 0.92f * (1f - ht * 0.5f)));
                    }
                    break;
                }
                case "W14": // Sparkler starburst stream!
                {
                    float pulse = 1f + 0.14f * Mathf.Sin(_animTime * 28f);
                    float ang = _weaponEvolved ? _animTime * 110f : Mathf.Sin(_animTime * 3.5f) * 14f;
                    float rad = ang * Mathf.Deg2Rad;
                    float len = 410f;
                    Vector2 mid = heroPos + new Vector2(Mathf.Cos(rad) * len * 0.5f, Mathf.Sin(rad) * len * 0.5f);
                    PlaceFx(wv.SparklerBeamSprite, mid, new Vector2(len, (_weaponEvolved ? 54f : 44f) * pulse), ang, new Color(1f, 0.97f, 0.80f, 0.96f));
                    if (_weaponEvolved)
                    {
                        Vector2 mid2 = heroPos - new Vector2(Mathf.Cos(rad) * len * 0.5f, Mathf.Sin(rad) * len * 0.5f);
                        PlaceFx(wv.SparklerBeamSprite, mid2, new Vector2(len, 54f * pulse), ang + 180f, new Color(1f, 0.92f, 0.70f, 0.96f));
                    }
                    PlaceFx(wSpr, heroPos + new Vector2(36f, 8f), new Vector2(62f, 62f), ang, Color.white);
                    break;
                }
                case "W15": // Reunion ladle silk tether rope!
                {
                    int chains = _weaponEvolved ? 3 : 1;
                    for (int i = 0; i < chains; i++)
                    {
                        float yOff = chains == 1 ? 0f : (i - 1) * 44f;
                        Vector2 target = dummyShift + new Vector2(0f, yOff);
                        Vector2 delta = target - heroPos;
                        float len = Mathf.Max(80f, delta.magnitude);
                        float ang = Mathf.Atan2(delta.y, delta.x) * Mathf.Rad2Deg;
                        PlaceFx(wv.ReunionChainSprite, (heroPos + target) * 0.5f, new Vector2(len, _weaponEvolved ? 46f : 38f), ang, Color.white);
                    }
                    PlaceFx(wSpr, dummyShift, new Vector2(66f, 66f), -20f, Color.white);
                    break;
                }
                case "W16": // Door god turret
                {
                    int cnt = _weaponEvolved ? 2 : 1;
                    for (int i = 0; i < cnt; i++)
                    {
                        Vector2 tp = heroPos + new Vector2(96f, i == 0 ? 0f : 56f);
                        PlaceFx(wSpr, tp, new Vector2(82f, 82f), 0f, Color.white);
                        float lt = ((t * 2.4f + i * 0.45f) % 1f);
                        PlaceFx(wv.SparklerBeamSprite, Vector2.Lerp(tp, dummyPos, lt), new Vector2(56f, 18f), 0f, new Color(1f, 0.92f, 0.45f, 0.95f));
                    }
                    break;
                }
                case "W17": // Wishing lantern homing missiles
                {
                    int cnt = _weaponEvolved ? 5 : 3;
                    for (int i = 0; i < cnt; i++)
                    {
                        float lt = Mathf.Clamp01((t - i * 0.08f) / 0.75f);
                        float arcH = (i - (cnt - 1) * 0.5f) * 58f;
                        Vector2 p = Vector2.Lerp(heroPos, dummyPos, lt) + new Vector2(0f, Mathf.Sin(lt * Mathf.PI) * arcH);
                        PlaceFx(wSpr, p, new Vector2(56f, 56f), Mathf.Sin(lt * Mathf.PI) * 20f, Color.white);
                        if (lt > 0.90f)
                            PlaceFx(wv.FireRingSprite, dummyPos, new Vector2(128f, 128f), 0f, new Color(1f, 0.65f, 0.25f, 0.78f * (1f - lt)));
                    }
                    break;
                }
            }

            EndFxFrame();
        }

        private void BeginFxFrame() { _fxUsed = 0; }

        private void PlaceFx(Sprite sprite, Vector2 pos, Vector2 size, float rotDeg, Color color)
        {
            if (sprite == null) return;
            FxSlot slot;
            if (_fxUsed < _fxSlots.Count)
            {
                slot = _fxSlots[_fxUsed];
                slot.Img.gameObject.SetActive(true);
            }
            else
            {
                var go = new GameObject($"Fx_{_fxUsed}");
                go.transform.SetParent(_fxLayer, false);
                var img = go.AddComponent<Image>();
                img.raycastTarget = false;
                slot = new FxSlot { Rt = img.rectTransform, Img = img };
                _fxSlots.Add(slot);
            }
            _fxUsed++;
            slot.Img.sprite = sprite;
            slot.Img.color = color;
            slot.Img.preserveAspect = false;
            SetRect(slot.Rt, new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), pos, size);
            slot.Rt.localRotation = Quaternion.Euler(0f, 0f, rotDeg);
        }

        private void EndFxFrame()
        {
            for (int i = _fxUsed; i < _fxSlots.Count; i++)
                _fxSlots[i].Img.gameObject.SetActive(false);
        }

        #region Minimal UGUI Helpers

        private RectTransform MakeCard(Transform parent, string name, Vector2 aMin, Vector2 aMax, Vector2 pos, Vector2 size, Color fill, Color border)
        {
            var outer = new GameObject(name);
            outer.transform.SetParent(parent, false);
            var rt = outer.AddComponent<RectTransform>();
            rt.anchorMin = aMin; rt.anchorMax = aMax;
            rt.anchoredPosition = pos; rt.sizeDelta = size;
            outer.AddComponent<Image>().color = border;
            var inner = MakeImage(rt, "Inner", fill);
            Stretch(inner.rectTransform, 3f);
            inner.raycastTarget = false;
            return rt;
        }

        private RectTransform MakeGridScrollArea(RectTransform parent, float topOffset, float bottomOffset, Vector2 cellSize, Vector2 spacing, int cols)
        {
            var svGo = new GameObject("VfxGridScroll");
            svGo.transform.SetParent(parent, false);
            var svRt = svGo.AddComponent<RectTransform>();
            svRt.anchorMin = Vector2.zero;
            svRt.anchorMax = Vector2.one;
            svRt.offsetMin = new Vector2(18f, -bottomOffset);
            svRt.offsetMax = new Vector2(-18f, topOffset);
            svGo.AddComponent<Image>().color = new Color(0f, 0f, 0f, 0f);
            var sr = svGo.AddComponent<ScrollRect>();
            sr.horizontal = false;
            sr.scrollSensitivity = 36f;

            var vp = MakeFullRect(svGo.transform, "Viewport");
            vp.gameObject.AddComponent<RectMask2D>();
            sr.viewport = vp;

            var content = new GameObject("Content").AddComponent<RectTransform>();
            content.SetParent(vp, false);
            content.anchorMin = new Vector2(0f, 1f);
            content.anchorMax = new Vector2(1f, 1f);
            content.pivot = new Vector2(0.5f, 1f);
            content.sizeDelta = Vector2.zero;
            var glg = content.gameObject.AddComponent<GridLayoutGroup>();
            glg.cellSize = cellSize;
            glg.spacing = spacing;
            glg.padding = new RectOffset(4, 4, 8, 60);
            glg.constraint = GridLayoutGroup.Constraint.FixedColumnCount;
            glg.constraintCount = cols;
            glg.childAlignment = TextAnchor.UpperCenter;
            content.gameObject.AddComponent<ContentSizeFitter>().verticalFit = ContentSizeFitter.FitMode.PreferredSize;
            sr.content = content;
            return content;
        }

        private RectTransform MakeGridCard(RectTransform grid, Color fill, Color border)
        {
            var go = new GameObject("Card");
            go.transform.SetParent(grid, false);
            var rt = go.AddComponent<RectTransform>();
            go.AddComponent<Image>().color = border;
            var inner = MakeImage(rt, "Inner", fill);
            Stretch(inner.rectTransform, 3f);
            inner.raycastTarget = false;
            return rt;
        }

        private Button MakeButton(Transform parent, string label, int fontSize, Color bgCol, Color txtCol, Action onClick)
        {
            var go = new GameObject("Btn_" + label);
            go.transform.SetParent(parent, false);
            go.AddComponent<RectTransform>();
            var img = go.AddComponent<Image>();
            img.color = bgCol;
            var btn = go.AddComponent<Button>();
            btn.targetGraphic = img;
            btn.onClick.AddListener(() => onClick?.Invoke());
            var txt = MakeText(go.transform, label, fontSize, txtCol, TextAnchor.MiddleCenter, bold: true);
            Stretch(txt.rectTransform, 4f);
            return btn;
        }

        private Text MakeText(Transform parent, string content, int size, Color color, TextAnchor align, bool bold = false)
        {
            var go = new GameObject("Text");
            go.transform.SetParent(parent, false);
            var t = go.AddComponent<Text>();
            t.font = _font;
            t.fontSize = size;
            t.color = color;
            t.alignment = align;
            t.fontStyle = bold ? FontStyle.Bold : FontStyle.Normal;
            t.supportRichText = true;
            t.horizontalOverflow = HorizontalWrapMode.Wrap;
            t.verticalOverflow = VerticalWrapMode.Overflow;
            t.raycastTarget = false;
            t.text = content;
            Stretch(t.rectTransform, 8f);
            return t;
        }

        private static Image MakeImage(Transform parent, string name, Color color)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            var img = go.AddComponent<Image>();
            img.color = color;
            return img;
        }

        private static RectTransform MakeFullRect(Transform parent, string name)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            var rt = go.AddComponent<RectTransform>();
            Stretch(rt);
            return rt;
        }

        private static RectTransform MakeRect(Transform parent, string name, Vector2 aMin, Vector2 aMax, Vector2 pos, Vector2 size)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            var rt = go.AddComponent<RectTransform>();
            rt.anchorMin = aMin; rt.anchorMax = aMax;
            rt.anchoredPosition = pos; rt.sizeDelta = size;
            return rt;
        }

        private static void SetRect(RectTransform rt, Vector2 aMin, Vector2 aMax, Vector2 pos, Vector2 size)
        {
            rt.anchorMin = aMin; rt.anchorMax = aMax;
            rt.anchoredPosition = pos; rt.sizeDelta = size;
        }

        private static void Stretch(RectTransform rt, float pad = 0f)
        {
            rt.anchorMin = Vector2.zero; rt.anchorMax = Vector2.one;
            rt.offsetMin = new Vector2(pad, pad);
            rt.offsetMax = new Vector2(-pad, -pad);
        }

        private static void ClearChildren(Transform t)
        {
            for (int i = t.childCount - 1; i >= 0; i--) Destroy(t.GetChild(i).gameObject);
        }

        private static Color Hex(string hex)
        {
            return ColorUtility.TryParseHtmlString(hex, out var c) ? c : Color.white;
        }

        #endregion
    }
}
