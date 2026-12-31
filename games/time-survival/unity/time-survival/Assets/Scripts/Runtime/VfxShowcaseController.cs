using System;
using TimeSurvival.Core;
using UnityEngine;
using UnityEngine.UI;

namespace TimeSurvival.Runtime
{
    /// <summary>
    /// Clean UI controller for "特效图鉴". Delegates all 3D recessed-box rendering and live
    /// RunSimulation playback to VfxStudioStage so every hero, enemy, and weapon uses one
    /// unified fixed 3D showcase box with zero duplicate VFX code.
    /// </summary>
    public sealed class VfxShowcaseController : MonoBehaviour
    {
        private static readonly Color ColBg = Hex("#FFF8EA");
        private static readonly Color ColPanel = Hex("#FFF1D6");
        private static readonly Color ColCard = Hex("#FFFDF7");
        private static readonly Color ColInk = Hex("#3A2118");
        private static readonly Color ColBorder = Hex("#E9DCC9");
        private static readonly Color ColRed = Hex("#C9342B");
        private static readonly Color ColGold = Hex("#FFC843");
        private static readonly Color ColJade = Hex("#0C6B62");
        private static readonly Color ColStudioFrame = Hex("#97AAC4");
        private static readonly Color ColStudioBg = Hex("#F2F5FA");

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
        private string _weaponId = "W01";
        private bool _weaponEvolved;

        private VfxStudioStage _stage;
        private Sprite _innerShadowSprite;
        private float _animTime;
        private float _cycleTime;
        private Text _poseBadgeTxt;

        public void Build(RectTransform parent, GameApp app, Font font, Action onBack)
        {
            _app = app;
            _font = font;
            _onBack = onBack;
            _root = MakeFullRect(parent, "VfxShowcaseRoot");

            if (_stage == null) _stage = new VfxStudioStage(_app.WorldView);
            RebuildAll();
            RefreshStageTarget();
        }

        private void OnDestroy()
        {
            _stage?.Dispose();
            _stage = null;
            if (_innerShadowSprite != null)
            {
                if (_innerShadowSprite.texture != null) Destroy(_innerShadowSprite.texture);
                Destroy(_innerShadowSprite);
                _innerShadowSprite = null;
            }
        }

        private void Update()
        {
            if (_root == null || !_root.gameObject.activeInHierarchy || _stage == null) return;
            float dt = Mathf.Min(Time.unscaledDeltaTime, 0.05f);
            _animTime += dt;
            _cycleTime += dt;

            if (_tab == 0) TickHero(dt);
            else if (_tab == 1) TickEnemy(dt);
            else _stage.TickWeapon(dt);
        }

        private void RefreshStageTarget()
        {
            if (_stage == null) return;
            _cycleTime = 0f;
            if (_tab == 0) _stage.ShowHero(_heroId);
            else if (_tab == 1) _stage.ShowEnemy(_enemyId);
            else _stage.ShowWeapon(_weaponId, _weaponEvolved);
            UpdateStageBadge();
        }

        private void TickHero(float dt)
        {
            int pose = _heroPose == 0 ? (((int)(_cycleTime / 1.35f)) % 6) + 1 : _heroPose;
            Vec2 dir = new Vec2(0f, -1f);
            bool facingLeft = false;
            bool isMoving = false;
            float moveT = _stage.CurrentHeroMoveTimer;
            float atkT = 0f;
            float hitT = 0f;
            string label = "正面待机";

            switch (pose)
            {
                case 1: label = "正面待机"; break;
                case 2: dir = new Vec2(0f, 1f); isMoving = true; moveT += dt; label = "背面行走"; break;
                case 3: dir = new Vec2(1f, 0f); isMoving = true; moveT += dt; label = "向右行走 (8Hz)"; break;
                case 4: dir = new Vec2(-1f, 0f); facingLeft = true; isMoving = true; moveT += dt; label = "向左行走 (翻转)"; break;
                case 5: dir = new Vec2(1f, 0f); atkT = 0.2f; label = "攻击挥招"; break;
                case 6: hitT = 0.2f; label = "受击闪白"; break;
            }

            _stage.TickHero(dir, facingLeft, isMoving, moveT, atkT, hitT, dt);
            if (_poseBadgeTxt != null) _poseBadgeTxt.text = $"{GameCatalog.Heroes[_heroId].Name} · {label}";
        }

        private void TickEnemy(float dt)
        {
            int pose = _enemyPose == 0 ? (((int)(_cycleTime / 1.4f)) % 4) + 1 : _enemyPose;
            float dx = 0f, dy = -1f, hitFlash = 0f;
            bool facingLeft = false;
            string label = "正面朝向";

            switch (pose)
            {
                case 1: label = "正面朝向"; break;
                case 2: dy = 1f; label = "背面朝向"; break;
                case 3:
                    bool left = ((int)(_cycleTime / 1.2f) % 2) == 1;
                    dx = left ? -1f : 1f; dy = 0f; facingLeft = left;
                    label = left ? "侧面走 (左)" : "侧面走 (右)";
                    break;
                case 4:
                    hitFlash = ((int)(_animTime * 14f) % 2 == 0) ? 0.12f : 0f;
                    label = "受击闪白";
                    break;
            }

            _stage.TickEnemy(_enemyId, dx, dy, facingLeft, hitFlash, dt);
            if (_poseBadgeTxt != null) _poseBadgeTxt.text = $"{GameCatalog.Enemies[_enemyId].Name} · {label}";
        }

        private void UpdateStageBadge()
        {
            if (_poseBadgeTxt == null || _tab != 2) return;
            var wDef = GameCatalog.Weapons[_weaponId];
            string nm = _weaponEvolved ? wDef.EvolvedName : wDef.Name;
            _poseBadgeTxt.text = $"{nm} · {(_weaponEvolved ? "进化实战" : "基础实战")}";
        }

        private void RebuildAll()
        {
            ClearChildren(_root);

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
            MakeText(bar.rectTransform, "特效图鉴 · 3D 展示盒", 25, ColInk, TextAnchor.MiddleCenter, bold: true);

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
                    RebuildAll();
                    RefreshStageTarget();
                });
                SetRect(tb.GetComponent<RectTransform>(), new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(-224f + i * 224f, -124f), new Vector2(214f, 48f));
            }

            // Fixed Recessed 3D Showcase Box (exact 2:1 matching 1024x512 RenderTexture — zero rotation/preset clutter)
            var stageFrame = MakeCard(_root, "StageFrame", new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -328f), new Vector2(688f, 348f), ColStudioBg, ColStudioFrame);

            var rawGo = new GameObject("Studio3DBoxViewport");
            rawGo.transform.SetParent(stageFrame, false);
            var rawImg = rawGo.AddComponent<RawImage>();
            rawImg.texture = _stage != null ? _stage.Texture : null;
            rawImg.color = Color.white;
            rawImg.raycastTarget = false;
            Stretch(rawImg.rectTransform, 4f);

            // Subtle carved-in aperture inner bevel shadow anchoring the 3D cavity behind the UI frame
            if (_innerShadowSprite == null) _innerShadowSprite = CreateCarvedInnerShadowSprite(128, 64);
            var shadowGo = new GameObject("CarvedInnerShadow");
            shadowGo.transform.SetParent(stageFrame, false);
            var shImg = shadowGo.AddComponent<Image>();
            shImg.sprite = _innerShadowSprite;
            shImg.color = Color.white;
            shImg.raycastTarget = false;
            Stretch(shImg.rectTransform, 4f);

            // Single clean top-left badge pill
            var badgePill = MakeCard(stageFrame, "PoseBadge", new Vector2(0f, 1f), new Vector2(0f, 1f), new Vector2(124f, -26f), new Vector2(224f, 32f), new Color(0.14f, 0.17f, 0.24f, 0.84f), ColGold);
            _poseBadgeTxt = MakeText(badgePill, "", 15, ColGold, TextAnchor.MiddleCenter, bold: true);

            // Control Strip directly beneath Box
            BuildControlStrip();

            // Info Card beneath Controls
            BuildInfoCard();

            // 3-Column Bottom Selector Grid
            BuildSelectorGrid();

            UpdateStageBadge();
        }

        private void BuildControlStrip()
        {
            var strip = MakeRect(_root, "Controls", new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -530f), new Vector2(684f, 44f));
            if (_tab == 0)
            {
                string[] poses = { "自动轮播", "正面", "背面", "右走", "左走", "攻击", "受击" };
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
                    SetRect(b.GetComponent<RectTransform>(), new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(-294f + i * 98f, 0f), new Vector2(92f, 40f));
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
                    RebuildAll();
                    RefreshStageTarget();
                });
                SetRect(baseBtn.GetComponent<RectTransform>(), new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(-224f, 0f), new Vector2(214f, 40f));

                var evoBtn = MakeButton(strip, "进化形态", 18, _weaponEvolved ? ColRed : ColCard, _weaponEvolved ? Color.white : ColInk, () =>
                {
                    _app.AudioEngine.PlayUiTap();
                    _weaponEvolved = true;
                    RebuildAll();
                    RefreshStageTarget();
                });
                SetRect(evoBtn.GetComponent<RectTransform>(), new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(0f, 0f), new Vector2(214f, 40f));

                var replayBtn = MakeButton(strip, "重播特效", 18, ColGold, ColInk, () =>
                {
                    _app.AudioEngine.PlaySealStamp();
                    RefreshStageTarget();
                });
                SetRect(replayBtn.GetComponent<RectTransform>(), new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(224f, 0f), new Vector2(214f, 40f));
            }
        }

        private void BuildInfoCard()
        {
            var card = MakeCard(_root, "InfoCard", new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -616f), new Vector2(684f, 110f), ColCard, ColBorder);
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
                       $"进化配对：{pair}  |  数量 {(_weaponEvolved ? w.EvolvedCount : w.BaseCount)}  |  穿透 {(_weaponEvolved ? w.EvolvedPierce : w.BasePierce)}\n" +
                       $"<color=#6B574B>{desc}</color>";
            }
            var txt = MakeText(card, body, 17, ColInk, TextAnchor.MiddleLeft);
            txt.rectTransform.offsetMin = new Vector2(14f, 6f);
            txt.rectTransform.offsetMax = new Vector2(-14f, -6f);
        }

        private void BuildSelectorGrid()
        {
            var grid = MakeGridScrollArea(_root, -682f, -14f, new Vector2(214f, 96f), new Vector2(10f, 10f), 3);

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
                    btn.onClick.AddListener(() => { _app.AudioEngine.PlayUiTap(); _heroId = cap.Id; RebuildAll(); RefreshStageTarget(); });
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
                    btn.onClick.AddListener(() => { _app.AudioEngine.PlayUiTap(); _enemyId = cap.Id; RebuildAll(); RefreshStageTarget(); });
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
                    btn.onClick.AddListener(() => { _app.AudioEngine.PlayUiTap(); _weaponId = cap.Id; RebuildAll(); RefreshStageTarget(); });
                }
            }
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

        private static Sprite CreateCarvedInnerShadowSprite(int w, int h)
        {
            var tex = new Texture2D(w, h, TextureFormat.RGBA32, false) { wrapMode = TextureWrapMode.Clamp };
            Color shCol = new Color(0.16f, 0.22f, 0.34f, 1f);
            Color hiLip = new Color(1.00f, 1.00f, 1.00f, 1f);
            for (int y = 0; y < h; y++)
            {
                float dTop = (h - 1 - y) / (float)h;
                float dBot = y / (float)h;
                for (int x = 0; x < w; x++)
                {
                    float dLeft = x / (float)w;
                    float dRight = (w - 1 - x) / (float)w;

                    float aTop = Mathf.Pow(Mathf.Clamp01(1f - dTop / 0.14f), 2.0f) * 0.24f;
                    float aLeft = Mathf.Pow(Mathf.Clamp01(1f - dLeft / 0.06f), 2.0f) * 0.16f;
                    float aRight = Mathf.Pow(Mathf.Clamp01(1f - dRight / 0.06f), 2.0f) * 0.16f;
                    float aSh = Mathf.Clamp01(aTop + aLeft + aRight);

                    if (dBot < 0.035f && dTop > 0.14f)
                    {
                        float aHi = Mathf.Clamp01(1f - dBot / 0.035f) * 0.30f;
                        tex.SetPixel(x, y, new Color(hiLip.r, hiLip.g, hiLip.b, aHi));
                    }
                    else
                    {
                        tex.SetPixel(x, y, new Color(shCol.r, shCol.g, shCol.b, aSh));
                    }
                }
            }
            tex.Apply();
            return Sprite.Create(tex, new Rect(0, 0, w, h), new Vector2(0.5f, 0.5f), 100f);
        }

        private static Color Hex(string hex)
        {
            return ColorUtility.TryParseHtmlString(hex, out var c) ? c : Color.white;
        }

        #endregion
    }
}
