using System;
using System.Collections.Generic;
using System.Linq;
using System.Runtime.InteropServices;
using TimeSurvival.Core;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.UI;

namespace TimeSurvival.Runtime
{
    public enum AppScreen
    {
        Home = 0,
        Prepare,
        HeroSelect,
        StageSelect,
        Battle,
        Shop,
        Achievements,
        Codex,
        Records,
        Settings,
        Help,
        VfxGallery
    }

    /// <summary>
    /// Full programmatic portrait UGUI (720x1280) implementing docs/13 UX-01..UX-17
    /// in warm paper-cut Chinese New Year palette.
    /// </summary>
    public sealed class PortraitUIController : MonoBehaviour
    {
        // Color tokens per docs/13
        private static readonly Color ColBg = Hex("#FFF8EA");
        private static readonly Color ColPanel = Hex("#FFF1D6");
        private static readonly Color ColCard = Hex("#FFFDF7");
        private static readonly Color ColInk = Hex("#3A2118");
        private static readonly Color ColMuted = Hex("#6B574B");
        private static readonly Color ColBorder = Hex("#E9DCC9");
        private static readonly Color ColRed = Hex("#C9342B");
        private static readonly Color ColGold = Hex("#FFC843");
        private static readonly Color ColJade = Hex("#0C6B62");
        private static readonly Color ColDarkMask = new Color(0.18f, 0.09f, 0.06f, 0.56f);

        private const float JoyDeadzonePx = 8f;
        private const float JoyMaxRadiusPx = 76f;

        private GameApp _app;
        private Font _font;
        private Canvas _canvas;
        private RectTransform _screenRoot;
        private RectTransform _overlayRoot;
        private RectTransform _perfRoot;
        private RectTransform _debugRoot;
        private RectTransform _codexModalRoot;
        private RectTransform _toastRoot;

        // Live Camera/Diorama Debug Panel
        private bool _debugOpen;
        private int _debugTab = -1; // 0=局内调试, 1=账号与图鉴, 2=镜头与参数
        private InputField _debugJsonField;
        private Text _debugFortuneTxt;

        // Animated Chest Reveal Ceremony state
        private bool _chestAnimActive;
        private float _chestAnimTimer;
        private bool _chestOpened;
        private bool _chestHasEvolution;
        private Sprite _chestOpenSprite;
        private RectTransform _chestRaysRt;
        private RectTransform _chestRaysInnerRt;
        private RectTransform _chestIconRt;
        private Image _chestIconImg;
        private Image _chestFlashImg;
        private GameObject _chestHintGo;
        private RectTransform _chestOkBtnRt;
        private RectTransform _chestConfettiRoot;
        private readonly List<RectTransform> _chestCardRts = new List<RectTransform>();
        private readonly List<CanvasGroup> _chestCardGroups = new List<CanvasGroup>();
        private struct UiConfettiPiece
        {
            public RectTransform Rt;
            public Image Img;
            public Vector2 Vel;
            public float Spin;
            public float Life;
            public float MaxLife;
        }
        private readonly List<UiConfettiPiece> _chestConfetti = new List<UiConfettiPiece>();

#if UNITY_WEBGL && !UNITY_EDITOR
        [DllImport("__Internal")]
        private static extern void CopyTextToClipboard(string text);
#endif

        // Live FPS & performance monitor state
        private RectTransform _perfBadgeRt;
        private Text _perfText;
        private readonly float[] _frameDts = new float[30];
        private int _frameIdx;
        private int _frameCount;
        private float _perfRefreshTimer;

        public AppScreen ActiveScreen { get; private set; } = AppScreen.Home;

        // Joystick state (shared touch + mouse drag for web playtesting)
        private bool _joyDragging;
        private Vector2 _joyCenter;
        private Vector2 _joyCurrent;
        private RectTransform _joyRingRt;
        private RectTransform _joyDotRt;
        private RectTransform _joyArrowRt;
        private GameObject _hintLabel;

        // Live Battle HUD refs
        private Text _hudLevelTxt;
        private Text _hudTimeTxt;
        private Text _hudFortuneTxt;
        private Text _hudKillsTxt;
        private Image _hudHpFill;
        private Text _hudHpTxt;
        private Image _hudXpFill;
        private Text _hudXpTxt;
        private GameObject _hudReviveIcon;
        private GameObject _hudBossBar;
        private Image _hudBossFill;
        private Text _hudBossName;
        private GameObject _hudWarnBanner;
        private Text _hudWarnTxt;
        private readonly Image[] _weaponIcons = new Image[6];
        private readonly Text[] _weaponLvTexts = new Text[6];
        private readonly Image[] _weaponFrames = new Image[6];
        private readonly Image[] _passiveIcons = new Image[6];
        private readonly Text[] _passiveLvTexts = new Text[6];
        private readonly Image[] _passiveFrames = new Image[6];
        private RectTransform _chestArrow01;
        private Text _chestDist01;
        private RectTransform _chestArrow02;
        private Text _chestDist02;

        // Choice / banish UI state
        private bool _banishMode;
        private string _achFilter = "all";
        private string _recordFilter = "all";
        private string _codexTab = "heroes";
        private AppScreen _vfxReturnScreen = AppScreen.Home;
        private bool _showWithdrawConfirm;
        private ScrollRect _shopScrollRect;
        private float _savedShopScrollPos = 1f;

        // Animated Prepare Endless-Mode Transition refs
        private Image _prepStdBtnImg;
        private Text _prepStdBtnTxt;
        private Image _prepEndBtnImg;
        private Text _prepEndBtnTxt;
        private Text _prepLaunchTxt;
        private RectTransform _prepDiffDeckRt;
        private CanvasGroup _prepDiffDeckCg;
        private RectTransform _prepEndlessDeckRt;
        private CanvasGroup _prepEndlessDeckCg;
        private RectTransform _prepEndlessHaloRt;
        private float _prepEndlessAnim;
        private float _prepEndlessTarget;
        private bool _prepEndlessUnlocked;
        private int _prepSelectedDiff = 1;

        // Toast queue
        private readonly Queue<string> _toastQueue = new Queue<string>();
        private float _toastTimer;
        private GameObject _toastObj;
        private Text _toastTxt;

        // Cached overlay signature to avoid rebuilding unchanged overlays every frame
        private string _lastOverlaySig = "";

        public void Initialize(GameApp app)
        {
            _app = app;
            _font = LoadChineseSafeFont();

            var canvasGo = new GameObject("PortraitCanvas");
            canvasGo.transform.SetParent(transform, false);
            _canvas = canvasGo.AddComponent<Canvas>();
            _canvas.renderMode = RenderMode.ScreenSpaceOverlay;
            _canvas.sortingOrder = 10;

            var scaler = canvasGo.AddComponent<CanvasScaler>();
            scaler.uiScaleMode = CanvasScaler.ScaleMode.ScaleWithScreenSize;
            scaler.referenceResolution = new Vector2(720f, 1280f);
            scaler.screenMatchMode = CanvasScaler.ScreenMatchMode.MatchWidthOrHeight;
            scaler.matchWidthOrHeight = 0f;

            canvasGo.AddComponent<GraphicRaycaster>();

            _screenRoot = MakeFullRect(canvasGo.transform, "ScreenRoot");
            _perfRoot = MakeFullRect(canvasGo.transform, "PerfRoot");
            _overlayRoot = MakeFullRect(canvasGo.transform, "OverlayRoot");
            _codexModalRoot = MakeFullRect(canvasGo.transform, "CodexModalRoot");
            _debugRoot = MakeFullRect(canvasGo.transform, "DebugRoot");
            _toastRoot = MakeFullRect(canvasGo.transform, "ToastRoot");

            BuildPerfMonitor();
            BuildToast();
            ShowScreen(AppScreen.Home);
        }

        public Vector2 ReadMoveInput()
        {
            // Keyboard support for effortless desktop/WebGL testing (WASD + Arrows)
            float kx = 0f, ky = 0f;
            if (Input.GetKey(KeyCode.A) || Input.GetKey(KeyCode.LeftArrow)) kx -= 1f;
            if (Input.GetKey(KeyCode.D) || Input.GetKey(KeyCode.RightArrow)) kx += 1f;
            if (Input.GetKey(KeyCode.W) || Input.GetKey(KeyCode.UpArrow)) ky += 1f;
            if (Input.GetKey(KeyCode.S) || Input.GetKey(KeyCode.DownArrow)) ky -= 1f;
            if (Mathf.Abs(kx) > 0.01f || Mathf.Abs(ky) > 0.01f)
            {
                return new Vector2(kx, ky).normalized;
            }

            if (_joyDragging)
            {
                Vector2 delta = _joyCurrent - _joyCenter;
                if (delta.magnitude < JoyDeadzonePx) return Vector2.zero;
                return delta.normalized;
            }
            return Vector2.zero;
        }

        public void EnqueueToast(string message)
        {
            if (string.IsNullOrEmpty(message)) return;
            _toastQueue.Enqueue(message);
        }

        public void UpdateHudAndOverlays(float dt)
        {
            UpdatePerfMonitor(dt);
            UpdateToast(dt);
            if (Input.GetKeyDown(KeyCode.F9) || Input.GetKeyDown(KeyCode.BackQuote))
                ToggleDebugPanel();
            if (ActiveScreen == AppScreen.Prepare)
            {
                UpdatePrepareModeTransition(dt);
                return;
            }
            if (ActiveScreen != AppScreen.Battle || _app.ActiveRun == null) return;

            var sim = _app.ActiveRun;

            // Keyboard shortcuts for crisp desktop/WebGL play
            if (Input.GetKeyDown(KeyCode.Escape) || Input.GetKeyDown(KeyCode.P))
            {
                if (sim.Phase == RunPhase.Active) { _app.AudioEngine.PlayUiTap(); sim.SetPaused(true); }
                else if (sim.Phase == RunPhase.Paused && !_showWithdrawConfirm) { _app.AudioEngine.PlayUiTap(); sim.SetPaused(false); }
            }
            if (sim.Phase == RunPhase.Choice && !_banishMode)
            {
                int pick = -1;
                if (Input.GetKeyDown(KeyCode.Alpha1) || Input.GetKeyDown(KeyCode.Keypad1)) pick = 0;
                else if (Input.GetKeyDown(KeyCode.Alpha2) || Input.GetKeyDown(KeyCode.Keypad2)) pick = 1;
                else if (Input.GetKeyDown(KeyCode.Alpha3) || Input.GetKeyDown(KeyCode.Keypad3)) pick = 2;
                if (pick >= 0 && pick < sim.CurrentChoices.Count)
                {
                    _app.AudioEngine.PlaySealStamp();
                    sim.SelectChoice(pick);
                    _lastOverlaySig = "";
                }
            }
            else if (sim.Phase == RunPhase.Chest && (Input.GetKeyDown(KeyCode.Space) || Input.GetKeyDown(KeyCode.Return)))
            {
                if (_chestAnimActive && _chestAnimTimer < 1.25f)
                {
                    FastForwardChestAnim();
                }
                else
                {
                    _app.AudioEngine.PlaySealStamp();
                    sim.CloseChestReveal();
                    _lastOverlaySig = "";
                }
            }

            if (_chestAnimActive) UpdateChestRevealAnim(dt);

            if (_hudLevelTxt != null) _hudLevelTxt.text = $"{sim.Level}";
            if (_hudTimeTxt != null) _hudTimeTxt.text = StatCalculator.FormatDuration(sim.ElapsedSeconds);
            if (_hudFortuneTxt != null) _hudFortuneTxt.text = $"福 {StatCalculator.FormatBigNumber(sim.FortuneEarned)}";
            if (_hudKillsTxt != null) _hudKillsTxt.text = $"驱散 {sim.KillsAll}";

            float hpRatio = sim.PlayerMaxHp > 0 ? Mathf.Clamp01((float)sim.PlayerHp / sim.PlayerMaxHp) : 0f;
            float xpRatio = sim.XpToNext > 0 ? Mathf.Clamp01((float)sim.CurrentXp / sim.XpToNext) : 0f;
            SetBarRatio(_hudHpFill, hpRatio);
            SetBarRatio(_hudXpFill, xpRatio);
            if (_hudHpTxt != null) _hudHpTxt.text = $"{sim.PlayerHp}/{sim.PlayerMaxHp}";
            if (_hudXpTxt != null) _hudXpTxt.text = $"{sim.CurrentXp}/{sim.XpToNext}";
            if (_hudReviveIcon != null) _hudReviveIcon.SetActive(sim.RevivalsLeft > 0);

            // 6 weapon slots (row 1) + 5 passive slots (row 2)
            for (int i = 0; i < GameCatalog.WeaponSlots; i++)
            {
                if (i < sim.Weapons.Count)
                {
                    var w = sim.Weapons[i];
                    var def = GameCatalog.Weapons[w.WeaponId];
                    bool evoReady = !w.Evolved && w.Level >= GameCatalog.MaxWeaponLevel && CanEvoHint(sim, def);
                    _weaponIcons[i].enabled = true;
                    _weaponIcons[i].sprite = _app.WorldView.LoadWeaponSpriteFallback(w.Evolved ? def.EvolvedId : w.WeaponId);
                    _weaponIcons[i].color = w.Evolved ? new Color(1f, 0.92f, 0.58f, 1f) : Color.white;
                    _weaponLvTexts[i].text = w.Evolved ? "进" : $"{w.Level}";
                    _weaponFrames[i].color = w.Evolved ? ColRed : (evoReady ? ColGold : ColBorder);
                }
                else
                {
                    _weaponIcons[i].enabled = false;
                    _weaponLvTexts[i].text = "";
                    _weaponFrames[i].color = ColBorder;
                }
            }

            for (int i = 0; i < GameCatalog.PassiveSlots; i++)
            {
                if (i < sim.Passives.Count)
                {
                    var p = sim.Passives[i];
                    _passiveIcons[i].enabled = true;
                    _passiveIcons[i].sprite = _app.WorldView.LoadSprite($"Art/Passives/{p.PassiveId}");
                    _passiveIcons[i].color = Color.white;
                    _passiveLvTexts[i].text = $"{p.Level}";
                    _passiveFrames[i].color = p.Level >= GameCatalog.MaxPassiveLevel ? ColGold : ColBorder;
                }
                else
                {
                    _passiveIcons[i].enabled = false;
                    _passiveLvTexts[i].text = "";
                    _passiveFrames[i].color = ColBorder;
                }
            }

            // Boss HP bar
            var boss = sim.Enemies.FirstOrDefault(e => e.Alive && e.DefId == "B01");
            if (_hudBossBar != null)
            {
                _hudBossBar.SetActive(boss != null);
                if (boss != null)
                {
                    _hudBossName.text = $"花灯大王  {boss.Hp}/{boss.MaxHp}";
                    SetBarRatio(_hudBossFill, boss.MaxHp > 0 ? Mathf.Clamp01((float)boss.Hp / boss.MaxHp) : 0f);
                }
            }

            // Warning banner
            if (_hudWarnBanner != null)
            {
                bool showW = sim.ActiveWarningTimer > 0f && !string.IsNullOrEmpty(sim.ActiveWarningText);
                _hudWarnBanner.SetActive(showW);
                if (showW) _hudWarnTxt.text = sim.ActiveWarningText;
            }

            // Off-screen chest directional arrows
            UpdateChestArrow(sim, "CHEST01", _chestArrow01, _chestDist01);
            UpdateChestArrow(sim, "CHEST02", _chestArrow02, _chestDist02);

            // Overlay sync
            string sig = $"{sim.Phase}|{_banishMode}|{_showWithdrawConfirm}|{sim.CurrentChoices.Count}|{sim.ActiveChestReveal?.ChestId}";
            if (sig != _lastOverlaySig)
            {
                _lastOverlaySig = sig;
                RebuildBattleOverlay(sim);
            }
        }

        public void ShowScreen(AppScreen screen)
        {
            if (screen == AppScreen.Shop && ActiveScreen == AppScreen.Shop && _shopScrollRect != null)
                _savedShopScrollPos = Mathf.Clamp01(_shopScrollRect.verticalNormalizedPosition);
            else if (screen == AppScreen.Shop)
                _savedShopScrollPos = 1f;
            _shopScrollRect = null;

            ActiveScreen = screen;
            _banishMode = false;
            _showWithdrawConfirm = false;
            _lastOverlaySig = "";
            if (_perfBadgeRt != null)
            {
                if (screen == AppScreen.Battle)
                {
                    _perfBadgeRt.anchorMin = new Vector2(1f, 1f);
                    _perfBadgeRt.anchorMax = new Vector2(1f, 1f);
                    _perfBadgeRt.pivot = new Vector2(1f, 1f);
                    _perfBadgeRt.anchoredPosition = new Vector2(-10f, -104f);
                }
                else if (screen == AppScreen.Home)
                {
                    _perfBadgeRt.anchorMin = new Vector2(1f, 1f);
                    _perfBadgeRt.anchorMax = new Vector2(1f, 1f);
                    _perfBadgeRt.pivot = new Vector2(1f, 1f);
                    _perfBadgeRt.anchoredPosition = new Vector2(-10f, -148f);
                }
                else
                {
                    _perfBadgeRt.anchorMin = new Vector2(1f, 0f);
                    _perfBadgeRt.anchorMax = new Vector2(1f, 0f);
                    _perfBadgeRt.pivot = new Vector2(1f, 0f);
                    _perfBadgeRt.anchoredPosition = new Vector2(-10f, 10f);
                }
            }
            ClearChildren(_screenRoot);
            ClearChildren(_overlayRoot);
            ClearChildren(_codexModalRoot);
            ResetChestAnimState();

            if (screen != AppScreen.Battle && screen != AppScreen.Home && screen != AppScreen.Prepare)
            {
                var pageBg = MakeImage(_screenRoot, "PageBg", ColBg);
                Stretch(pageBg.rectTransform);
            }

            switch (screen)
            {
                case AppScreen.Home: BuildHome(); break;
                case AppScreen.Prepare: BuildPrepare(); break;
                case AppScreen.HeroSelect: BuildHeroSelect(); break;
                case AppScreen.StageSelect: BuildStageSelect(); break;
                case AppScreen.Battle: BuildBattleHud(); break;
                case AppScreen.Shop: BuildShop(); break;
                case AppScreen.Achievements: BuildAchievements(); break;
                case AppScreen.Codex: BuildCodex(); break;
                case AppScreen.Records: BuildRecords(); break;
                case AppScreen.Settings: BuildSettings(); break;
                case AppScreen.Help: BuildHelp(); break;
                case AppScreen.VfxGallery: BuildVfxGallery(); break;
            }
        }

        #region Screens (UX-01 .. UX-17)

        private void BuildHome()
        {
            var data = _app.Profile.Data;
            var hero = GameCatalog.Heroes[data.LastHeroId];
            var stage = GameCatalog.Stages[data.LastStageId];

            // Stage-coordinated full-bleed portrait storybook cover backdrop
            var bg = MakeImage(_screenRoot, "Bg", ColBg);
            Stretch(bg.rectTransform);
            var bgSpr = _app.WorldView.LoadSprite($"Art/Stage/home_bg_{stage.Id.ToLower()}")
                        ?? _app.WorldView.LoadSprite("Art/Stage/home_bg_m01");
            if (bgSpr != null)
            {
                bg.sprite = bgSpr;
                bg.preserveAspect = false;
                bg.color = Color.white;
            }

            // Ultra-light stage-harmonized tint (golden lift when 万家灯火 cosmetic is active)
            Color scrimCol = data.Cos01Unlocked && data.Cos01Enabled
                ? new Color(1.00f, 0.88f, 0.56f, 0.14f)
                : (stage.Id == "M02" ? new Color(1.00f, 0.72f, 0.42f, 0.06f)
                  : stage.Id == "M03" ? new Color(0.84f, 0.96f, 0.96f, 0.05f)
                  : new Color(0.16f, 0.24f, 0.46f, 0.06f));
            var scrim = MakeImage(_screenRoot, "Scrim", scrimCol);
            Stretch(scrim.rectTransform);
            scrim.raycastTarget = false;

            // Dedicated full-screen ambient particle layer (fireflies / market sparks / snow & plum petals)
            var ambientLayer = MakeFullRect(_screenRoot, "AmbientLayer");

            // Top festive translucent ribbon
            var topRibbon = MakeImage(_screenRoot, "TopRibbon", new Color(0.08f, 0.06f, 0.10f, 0.22f));
            topRibbon.rectTransform.anchorMin = new Vector2(0f, 1f);
            topRibbon.rectTransform.anchorMax = new Vector2(1f, 1f);
            topRibbon.rectTransform.offsetMin = new Vector2(0f, -92f);
            topRibbon.rectTransform.offsetMax = Vector2.zero;
            topRibbon.raycastTarget = false;

            var fPill = MakeCard(_screenRoot, "FortunePill", new Vector2(0f, 1f), new Vector2(0f, 1f), new Vector2(118f, -48f), new Vector2(204f, 52f), ColCard, ColGold);
            var fAccent = MakeImage(fPill, "Dot", ColRed);
            fAccent.sprite = _app.WorldView.CircleSprite;
            SetRect(fAccent.rectTransform, new Vector2(0f, 0.5f), new Vector2(0f, 0.5f), new Vector2(26f, 0f), new Vector2(28f, 28f));
            MakeText(fAccent.transform, "福", 15, ColGold, TextAnchor.MiddleCenter, bold: true);
            var fTxt = MakeText(fPill, StatCalculator.FormatBigNumber(data.FortuneBalance), 25, ColRed, TextAnchor.MiddleCenter, bold: true);
            fTxt.rectTransform.offsetMin = new Vector2(42f, 2f);
            fTxt.rectTransform.offsetMax = new Vector2(-10f, -2f);

            var dbgBtn = MakeButton(_screenRoot, "调", 22, ColInk, ColGold, () => { _app.AudioEngine.PlayUiTap(); ToggleDebugPanel(); });
            SetRect(dbgBtn.GetComponent<RectTransform>(), new Vector2(1f, 1f), new Vector2(1f, 1f), new Vector2(-176f, -48f), new Vector2(52f, 52f));
            var helpBtn = MakeButton(_screenRoot, "?", 26, ColCard, ColInk, () => { _app.AudioEngine.PlayUiTap(); ShowScreen(AppScreen.Help); });
            SetRect(helpBtn.GetComponent<RectTransform>(), new Vector2(1f, 1f), new Vector2(1f, 1f), new Vector2(-114f, -48f), new Vector2(52f, 52f));
            var setBtn = MakeButton(_screenRoot, "设", 23, ColCard, ColInk, () => { _app.AudioEngine.PlayUiTap(); ShowScreen(AppScreen.Settings); });
            SetRect(setBtn.GetComponent<RectTransform>(), new Vector2(1f, 1f), new Vector2(1f, 1f), new Vector2(-52f, -48f), new Vector2(52f, 52f));

            // Double-bordered Storybook Cover Title Plaque
            var plaque = MakeCard(_screenRoot, "TitlePlaque", new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -218f), new Vector2(540f, 174f), new Color(1f, 0.98f, 0.93f, 0.94f), ColGold);
            var yearPill = MakeCard(plaque, "YearPill", new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, 4f), new Vector2(288f, 38f), ColRed, ColGold);
            MakeText(yearPill, "2027 羊年 · 立体书剪纸守岁", 17, ColGold, TextAnchor.MiddleCenter, bold: true);
            var title = MakeText(plaque, "守卫新年大作战", 56, ColRed, TextAnchor.MiddleCenter, bold: true);
            title.rectTransform.offsetMin = new Vector2(16f, 22f);
            title.rectTransform.offsetMax = new Vector2(-16f, -22f);
            var subRule = MakeText(plaque, "—  单指走位  ·  招式自动  ·  百福齐聚  —", 18, ColMuted, TextAnchor.LowerCenter);
            subRule.rectTransform.offsetMin = new Vector2(10f, 12f);
            subRule.rectTransform.offsetMax = new Vector2(-10f, -10f);

            // Stage ‹ › quick switcher ribbon right below the title plaque
            var stageSwitch = MakeCard(_screenRoot, "StageSwitcher", new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -342f), new Vector2(450f, 52f), new Color(0.10f, 0.08f, 0.14f, 0.72f), ColGold);
            var stPrev = MakeButton(stageSwitch, "‹", 28, new Color(0.82f, 0.22f, 0.18f, 0.92f), ColGold, () => CycleStage(-1, AppScreen.Home));
            SetRect(stPrev.GetComponent<RectTransform>(), new Vector2(0f, 0.5f), new Vector2(0f, 0.5f), new Vector2(28f, 0f), new Vector2(46f, 40f));
            var stNext = MakeButton(stageSwitch, "›", 28, new Color(0.82f, 0.22f, 0.18f, 0.92f), ColGold, () => CycleStage(1, AppScreen.Home));
            SetRect(stNext.GetComponent<RectTransform>(), new Vector2(1f, 0.5f), new Vector2(1f, 0.5f), new Vector2(-28f, 0f), new Vector2(46f, 40f));
            var stLbl = MakeText(stageSwitch, $"场景  ·  <b>{stage.Name}</b>", 20, new Color(1f, 0.96f, 0.84f, 1f), TextAnchor.MiddleCenter);
            stLbl.rectTransform.offsetMin = new Vector2(56f, 2f);
            stLbl.rectTransform.offsetMax = new Vector2(-56f, -2f);

            // Animated Hero Centerpiece Stage (managed cleanly by standalone HomeHeroShowcaseAnimator)
            Color haloCol = stage.Id == "M02"
                ? new Color(1.00f, 0.72f, 0.30f, 0.44f)
                : stage.Id == "M03"
                    ? new Color(0.86f, 0.98f, 0.96f, 0.40f)
                    : new Color(1.00f, 0.85f, 0.42f, 0.42f);

            var raysRt = MakeRect(_screenRoot, "HeroSunRays", new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(0f, 6f), new Vector2(380f, 380f));
            for (int r = 0; r < 6; r++)
            {
                var ray = MakeImage(raysRt, $"Ray_{r}", new Color(haloCol.r, haloCol.g, haloCol.b, 0.14f));
                ray.raycastTarget = false;
                ray.rectTransform.sizeDelta = new Vector2(34f, 370f);
                ray.rectTransform.localRotation = Quaternion.Euler(0f, 0f, r * 30f);
            }

            var halo = MakeImage(_screenRoot, "PedestalHalo", haloCol);
            halo.sprite = _app.WorldView.CircleSprite;
            halo.raycastTarget = false;
            SetRect(halo.rectTransform, new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(0f, 6f), new Vector2(360f, 360f));

            var stageDisc = MakeImage(_screenRoot, "PedestalDisc", new Color(0.08f, 0.06f, 0.12f, 0.34f));
            stageDisc.sprite = _app.WorldView.CircleSprite;
            stageDisc.raycastTarget = false;
            SetRect(stageDisc.rectTransform, new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(0f, -124f), new Vector2(246f, 52f));

            // Interactive Hero Standee (tap to cheer + jump + sparkle burst + speech bubble!)
            var heroImg = MakeImage(_screenRoot, "HeroStandee", Color.white);
            heroImg.sprite = _app.WorldView.LoadSprite($"Art/Heroes/{hero.Id}_front") ?? _app.WorldView.LoadSprite($"Art/Heroes/{hero.Id}");
            heroImg.preserveAspect = true;
            SetRect(heroImg.rectTransform, new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(0f, 14f), new Vector2(326f, 326f));

            // Left / Right Hero switcher circular arrows flanking the centerpiece
            var heroPrevCard = MakeCard(_screenRoot, "HeroPrev", new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(-246f, 14f), new Vector2(68f, 68f), new Color(0.80f, 0.20f, 0.18f, 0.92f), ColGold);
            var heroPrevBtn = heroPrevCard.gameObject.AddComponent<Button>();
            heroPrevBtn.targetGraphic = heroPrevCard.GetComponent<Image>();
            heroPrevBtn.onClick.AddListener(() => CycleHero(-1, AppScreen.Home));
            MakeText(heroPrevCard, "‹", 42, ColGold, TextAnchor.MiddleCenter, bold: true);

            var heroNextCard = MakeCard(_screenRoot, "HeroNext", new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(246f, 14f), new Vector2(68f, 68f), new Color(0.80f, 0.20f, 0.18f, 0.92f), ColGold);
            var heroNextBtn = heroNextCard.gameObject.AddComponent<Button>();
            heroNextBtn.targetGraphic = heroNextCard.GetComponent<Image>();
            heroNextBtn.onClick.AddListener(() => CycleHero(1, AppScreen.Home));
            MakeText(heroNextCard, "›", 42, ColGold, TextAnchor.MiddleCenter, bold: true);

            // Floating signature weapon charm orbiting gently beside the hero
            var charmRt = MakeCard(_screenRoot, "WeaponCharm", new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(158f, 98f), new Vector2(78f, 78f), new Color(1f, 0.97f, 0.90f, 0.92f), ColGold);
            var charmImg = MakeImage(charmRt, "Icon", Color.white);
            Stretch(charmImg.rectTransform, 8f);
            charmImg.sprite = _app.WorldView.LoadWeaponSpriteFallback(hero.StartWeaponId);
            charmImg.preserveAspect = true;
            charmImg.raycastTarget = false;

            var burstRoot = MakeRect(_screenRoot, "HeroBurstRoot", new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(0f, 24f), new Vector2(10f, 10f));

            // Festive parchment speech bubble (pops up on tap!)
            var speechRt = MakeCard(_screenRoot, "HeroSpeechBubble", new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(0f, 200f), new Vector2(308f, 54f), new Color(1f, 0.98f, 0.92f, 0.96f), ColRed);
            var speechTxt = MakeText(speechRt, "", 19, ColRed, TextAnchor.MiddleCenter, bold: true);
            speechRt.localScale = Vector3.zero;

            var showcaseGo = new GameObject("HeroShowcaseController");
            showcaseGo.transform.SetParent(_screenRoot, false);
            var showcase = showcaseGo.AddComponent<HomeHeroShowcaseAnimator>();
            showcase.Configure(
                _app.WorldView,
                _app.AudioEngine,
                hero.Id,
                stage.Id,
                data.ReducedMotion,
                ambientLayer,
                raysRt,
                halo.rectTransform,
                stageDisc.rectTransform,
                heroImg.rectTransform,
                heroImg,
                charmRt,
                burstRoot,
                speechRt,
                speechTxt);

            var heroTapBtn = heroImg.gameObject.AddComponent<Button>();
            heroTapBtn.transition = Selectable.Transition.None;
            heroTapBtn.targetGraphic = heroImg;
            heroTapBtn.onClick.AddListener(() => showcase.TriggerTapCheer());

            // High-contrast hero nameplate directly under pedestal
            var heroPlate = MakeCard(_screenRoot, "HeroNamePlate", new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(0f, -168f), new Vector2(334f, 46f), new Color(0.10f, 0.08f, 0.14f, 0.78f), ColGold);
            MakeText(heroPlate, $"<b>{hero.Name}</b>  ·  {hero.TraitName}", 19, new Color(1f, 0.96f, 0.84f, 1f), TextAnchor.MiddleCenter);

            if (data.Cos01Unlocked)
            {
                var cosBtn = MakeButton(_screenRoot, data.Cos01Enabled ? "万家灯火：开" : "万家灯火：关", 18, ColJade, Color.white, () =>
                {
                    data.Cos01Enabled = !data.Cos01Enabled;
                    _app.SaveProfile();
                    ShowScreen(AppScreen.Home);
                });
                SetRect(cosBtn.GetComponent<RectTransform>(), new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(0f, -220f), new Vector2(196f, 38f));
            }
            else
            {
                var tapHint = MakeText(_screenRoot, "轻点搭档打招呼 · 左右箭头切换", 15, new Color(1f, 0.94f, 0.78f, 0.86f), TextAnchor.MiddleCenter);
                SetRect(tapHint.rectTransform, new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(0f, -214f), new Vector2(320f, 28f));
            }

            // Compact selected stage / hero / progress pill above primary CTA
            int highestClr = _app.Profile.GetStageHighestCleared(stage.Id);
            string progTxt = highestClr >= GameCatalog.MaxDifficulty
                ? "已全通 (无尽已开)"
                : (highestClr > 0 ? $"已通难度 {GameCatalog.DifficultyRoman[highestClr - 1]}/V" : "待首通难度 I");
            var sumPill = MakeCard(_screenRoot, "SummaryPill", new Vector2(0.5f, 0f), new Vector2(0.5f, 0f), new Vector2(0f, 304f), new Vector2(586f, 48f), new Color(1f, 0.97f, 0.90f, 0.92f), ColBorder);
            MakeText(sumPill, $"<b>{stage.Name}</b>  ·  <b>{hero.Name}</b>  ·  <color=#C9342B><b>{progTxt}</b></color>", 18, ColInk, TextAnchor.MiddleCenter);

            // Layered Gold-Crimson Hero CTA -> navigates to 出发准备 (Prepare war-table screen)
            var ctaOuter = MakeCard(_screenRoot, "StartCta", new Vector2(0.5f, 0f), new Vector2(0.5f, 0f), new Vector2(0f, 208f), new Vector2(540f, 98f), ColGold, ColRed);
            var ctaBtn = ctaOuter.gameObject.AddComponent<Button>();
            ctaBtn.targetGraphic = ctaOuter.GetComponent<Image>();
            ctaBtn.onClick.AddListener(() =>
            {
                _app.AudioEngine.PlaySealStamp();
                ShowScreen(AppScreen.Prepare);
            });
            MakeText(ctaOuter, "开 始 守 岁", 38, ColInk, TextAnchor.MiddleCenter, bold: true);

            // Bottom 4-Tile Storybook Dock with colored accents & live mini counters
            int achCount = data.UnlockedAchievements.Count;
            int runCount = data.RecentRuns.Count;
            int codexDisc = data.DiscoveredCodexIds.Count;
            string[] tabTitles = { "年货铺", "福印册", "百宝图", "战绩帖" };
            string[] tabSubs = { "永久强化", $"{achCount}/36 印", $"{codexDisc} 项收录", $"{runCount} 局记录" };
            Color[] tabAccents = { ColRed, ColGold, ColJade, Hex("#7B4B3A") };
            AppScreen[] targets = { AppScreen.Shop, AppScreen.Achievements, AppScreen.Codex, AppScreen.Records };

            for (int i = 0; i < 4; i++)
            {
                var target = targets[i];
                float x = -238f + i * 158.6f;
                var tile = MakeCard(_screenRoot, $"Dock_{i}", new Vector2(0.5f, 0f), new Vector2(0.5f, 0f), new Vector2(x, 76f), new Vector2(146f, 102f), ColCard, ColBorder);
                var strip = MakeImage(tile, "Accent", tabAccents[i]);
                strip.rectTransform.anchorMin = new Vector2(0f, 1f);
                strip.rectTransform.anchorMax = new Vector2(1f, 1f);
                strip.rectTransform.offsetMin = new Vector2(3f, -12f);
                strip.rectTransform.offsetMax = new Vector2(-3f, -3f);
                strip.raycastTarget = false;

                var tBtn = tile.gameObject.AddComponent<Button>();
                tBtn.targetGraphic = tile.GetComponent<Image>();
                tBtn.onClick.AddListener(() => { _app.AudioEngine.PlayPageFlip(); ShowScreen(target); });

                var t1 = MakeText(tile, tabTitles[i], 23, ColInk, TextAnchor.MiddleCenter, bold: true);
                t1.rectTransform.offsetMin = new Vector2(4f, 24f);
                t1.rectTransform.offsetMax = new Vector2(-4f, -14f);
                var t2 = MakeText(tile, tabSubs[i], 14, ColMuted, TextAnchor.LowerCenter);
                t2.rectTransform.offsetMin = new Vector2(4f, 12f);
                t2.rectTransform.offsetMax = new Vector2(-4f, -54f);
            }
        }

        private void CycleHero(int dir, AppScreen returnScreen)
        {
            var data = _app.Profile.Data;
            int idx = GameCatalog.HeroList.FindIndex(h => h.Id == data.LastHeroId);
            if (idx < 0) idx = 0;
            idx = (idx + dir + GameCatalog.HeroList.Count) % GameCatalog.HeroList.Count;
            data.LastHeroId = GameCatalog.HeroList[idx].Id;
            _app.SaveProfile();
            _app.AudioEngine.PlayUiTap();
            ShowScreen(returnScreen);
        }

        private void CycleStage(int dir, AppScreen returnScreen)
        {
            var data = _app.Profile.Data;
            int idx = GameCatalog.StageList.FindIndex(s => s.Id == data.LastStageId);
            if (idx < 0) idx = 0;
            idx = (idx + dir + GameCatalog.StageList.Count) % GameCatalog.StageList.Count;
            data.LastStageId = GameCatalog.StageList[idx].Id;
            EnsureValidDifficultyForStage(data.LastStageId);
            _app.SaveProfile();
            _app.WorldView.ApplyStageTheme(data.LastStageId);
            _app.AudioEngine.PlayPageFlip();
            ShowScreen(returnScreen);
        }

        private void EnsureValidDifficultyForStage(string stageId)
        {
            var data = _app.Profile.Data;
            int maxUnlocked = _app.Profile.GetMaxUnlockedDifficulty(stageId);
            if (data.LastDifficulty > maxUnlocked) data.LastDifficulty = maxUnlocked;
            if (data.LastDifficulty < 1) data.LastDifficulty = 1;
            if (data.LastMode == (int)GameMode.Endless && !_app.Profile.IsEndlessUnlocked(stageId))
                data.LastMode = (int)GameMode.Standard;
        }

        private void BuildVfxGallery()
        {
            var host = new GameObject("VfxShowcaseHost");
            host.transform.SetParent(_screenRoot, false);
            var ctrl = host.AddComponent<VfxShowcaseController>();
            ctrl.Build(_screenRoot, _app, _font, () => ShowScreen(_vfxReturnScreen));
        }

        private void BuildPrepare()
        {
            var data = _app.Profile.Data;
            EnsureValidDifficultyForStage(data.LastStageId);
            var hero = GameCatalog.Heroes[data.LastHeroId];
            var stage = GameCatalog.Stages[data.LastStageId];
            int maxUnlockedDiff = _app.Profile.GetMaxUnlockedDifficulty(stage.Id);
            int highestCleared = _app.Profile.GetStageHighestCleared(stage.Id);
            bool endlessUnlocked = _app.Profile.IsEndlessUnlocked(stage.Id);
            bool isEndless = data.LastMode == (int)GameMode.Endless && endlessUnlocked;
            int selDiff = GameCatalog.ClampDifficulty(data.LastDifficulty);

            // Full-bleed illustrated stage backdrop + warm evening vignette (game war-table vibe!)
            var bg = MakeImage(_screenRoot, "PrepBg", ColBg);
            Stretch(bg.rectTransform);
            var bgSpr = _app.WorldView.LoadSprite($"Art/Stage/home_bg_{stage.Id.ToLower()}")
                        ?? _app.WorldView.LoadSprite("Art/Stage/home_bg_m01");
            if (bgSpr != null) { bg.sprite = bgSpr; bg.preserveAspect = false; bg.color = Color.white; }
            var vig = MakeImage(_screenRoot, "Vignette", new Color(0.08f, 0.05f, 0.11f, 0.60f));
            Stretch(vig.rectTransform);
            vig.raycastTarget = false;

            // Translucent golden-bordered top bar
            var bar = MakeImage(_screenRoot, "PrepHeader", new Color(0.10f, 0.07f, 0.12f, 0.72f));
            bar.rectTransform.anchorMin = new Vector2(0f, 1f);
            bar.rectTransform.anchorMax = new Vector2(1f, 1f);
            bar.rectTransform.offsetMin = new Vector2(0f, -86f);
            bar.rectTransform.offsetMax = Vector2.zero;

            var backBtn = MakeButton(bar.rectTransform, "< 返回", 21, new Color(0.98f, 0.94f, 0.86f, 0.95f), ColInk, () =>
            {
                _app.AudioEngine.PlayPageFlip();
                ShowScreen(AppScreen.Home);
            });
            SetRect(backBtn.GetComponent<RectTransform>(), new Vector2(0f, 0.5f), new Vector2(0f, 0.5f), new Vector2(72f, 0f), new Vector2(118f, 48f));
            MakeText(bar.rectTransform, "出 发 准 备", 28, ColGold, TextAnchor.MiddleCenter, bold: true);
            var dbgPill = MakeButton(bar.rectTransform, "调", 20, ColInk, ColGold, () => { _app.AudioEngine.PlayUiTap(); ToggleDebugPanel(); });
            SetRect(dbgPill.GetComponent<RectTransform>(), new Vector2(1f, 0.5f), new Vector2(1f, 0.5f), new Vector2(-190f, 0f), new Vector2(46f, 44f));
            var fPill = MakeCard(bar.rectTransform, "PrepFortune", new Vector2(1f, 0.5f), new Vector2(1f, 0.5f), new Vector2(-88f, 0f), new Vector2(144f, 44f), ColCard, ColGold);
            MakeText(fPill, $"福 {StatCalculator.FormatBigNumber(data.FortuneBalance)}", 19, ColRed, TextAnchor.MiddleCenter, bold: true);

            // 1. Stage War-Table Card (with ‹ › arrows + miniature preview + cleared seal)
            var sc = MakeCard(_screenRoot, "StageCard", new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -206f), new Vector2(676f, 206f), new Color(1f, 0.97f, 0.91f, 0.94f), ColGold);
            var stPrevBtn = MakeButton(sc, "‹", 28, ColRed, ColGold, () => CycleStage(-1, AppScreen.Prepare));
            SetRect(stPrevBtn.GetComponent<RectTransform>(), new Vector2(0f, 0.5f), new Vector2(0f, 0.5f), new Vector2(26f, 0f), new Vector2(38f, 108f));
            var stNextBtn = MakeButton(sc, "›", 28, ColRed, ColGold, () => CycleStage(1, AppScreen.Prepare));
            SetRect(stNextBtn.GetComponent<RectTransform>(), new Vector2(1f, 0.5f), new Vector2(1f, 0.5f), new Vector2(-26f, 0f), new Vector2(38f, 108f));

            var spFrame = MakeCard(sc, "PreviewFrame", new Vector2(0f, 0.5f), new Vector2(0f, 0.5f), new Vector2(160f, 0f), new Vector2(210f, 156f), ColPanel, ColGold);
            var spImg = MakeImage(spFrame, "Preview", Color.white);
            Stretch(spImg.rectTransform, 3f);
            spImg.sprite = _app.WorldView.LoadSprite($"Art/Stage/preview_{stage.Id.ToLower()}");
            spImg.preserveAspect = false;

            string clrBadge = highestCleared >= GameCatalog.MaxDifficulty
                ? "<color=#0C6B62><b>已通关 I–V</b></color>"
                : (highestCleared > 0 ? $"<color=#C9342B><b>已破 难度 {GameCatalog.DifficultyRoman[highestCleared - 1]}</b></color>" : "<color=#6B574B><b>待首通难度 I</b></color>");
            var sTxt = MakeText(sc, $"<size=25><b>{stage.Name}</b></size>  {clrBadge}\n<size=17><color=#3A2118>{stage.Description}</color></size>\n<size=15><color=#6B574B>{stage.ColorSummary}</color></size>", 18, ColInk, TextAnchor.UpperLeft);
            sTxt.rectTransform.offsetMin = new Vector2(276f, 56f);
            sTxt.rectTransform.offsetMax = new Vector2(-54f, -18f);

            var sBtn = MakeButton(sc, "选场景", 19, ColPanel, ColInk, () => { _app.AudioEngine.PlayPageFlip(); ShowScreen(AppScreen.StageSelect); });
            SetRect(sBtn.GetComponent<RectTransform>(), new Vector2(1f, 0f), new Vector2(1f, 0f), new Vector2(-118f, 34f), new Vector2(124f, 42f));

            // 2. Hero Briefing Card (with ‹ › arrows + starting weapon icon pill + active upgrades chip)
            var hc = MakeCard(_screenRoot, "HeroCard", new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -424f), new Vector2(676f, 198f), new Color(1f, 0.97f, 0.91f, 0.94f), ColGold);
            var hPrevBtn = MakeButton(hc, "‹", 28, ColRed, ColGold, () => CycleHero(-1, AppScreen.Prepare));
            SetRect(hPrevBtn.GetComponent<RectTransform>(), new Vector2(0f, 0.5f), new Vector2(0f, 0.5f), new Vector2(26f, 0f), new Vector2(38f, 108f));
            var hNextBtn = MakeButton(hc, "›", 28, ColRed, ColGold, () => CycleHero(1, AppScreen.Prepare));
            SetRect(hNextBtn.GetComponent<RectTransform>(), new Vector2(1f, 0.5f), new Vector2(1f, 0.5f), new Vector2(-26f, 0f), new Vector2(38f, 108f));

            var hFrame = MakeImage(hc, "HeroHalo", new Color(1f, 0.92f, 0.72f, 0.70f));
            hFrame.sprite = _app.WorldView.CircleSprite;
            SetRect(hFrame.rectTransform, new Vector2(0f, 0.5f), new Vector2(0f, 0.5f), new Vector2(138f, 0f), new Vector2(158f, 158f));
            var hImg = MakeImage(hc, "Icon", Color.white);
            hImg.sprite = _app.WorldView.LoadSprite($"Art/Heroes/{hero.Id}_front") ?? _app.WorldView.LoadSprite($"Art/Heroes/{hero.Id}");
            hImg.preserveAspect = true;
            SetRect(hImg.rectTransform, new Vector2(0f, 0.5f), new Vector2(0f, 0.5f), new Vector2(138f, 4f), new Vector2(152f, 152f));

            var hTxt = MakeText(hc, $"<size=25><b>{hero.Name}</b></size>  <color=#C9342B><b>{hero.TraitName}</b></color>\n<size=17>元气 {hero.BaseHp}  |  {hero.TraitSummary}</size>", 18, ColInk, TextAnchor.UpperLeft);
            hTxt.rectTransform.offsetMin = new Vector2(230f, 102f);
            hTxt.rectTransform.offsetMax = new Vector2(-54f, -18f);

            // Starting weapon icon pill
            var wDef = GameCatalog.Weapons[hero.StartWeaponId];
            var wPill = MakeCard(hc, "StartWeaponPill", new Vector2(0f, 0f), new Vector2(0f, 0f), new Vector2(314f, 68f), new Vector2(166f, 44f), ColPanel, ColBorder);
            var wIc = MakeImage(wPill, "Ic", Color.white);
            wIc.sprite = _app.WorldView.LoadWeaponSpriteFallback(hero.StartWeaponId);
            wIc.preserveAspect = true;
            SetRect(wIc.rectTransform, new Vector2(0f, 0.5f), new Vector2(0f, 0.5f), new Vector2(24f, 0f), new Vector2(32f, 32f));
            var wLb = MakeText(wPill, $"初始·{wDef.Name}", 15, ColInk, TextAnchor.MiddleLeft, bold: true);
            wLb.rectTransform.offsetMin = new Vector2(44f, 2f);
            wLb.rectTransform.offsetMax = new Vector2(-6f, -2f);

            var activeUp = _app.Profile.BuildActiveUpgradeSnapshot();
            var uChip = MakeCard(hc, "MetaChip", new Vector2(0f, 0f), new Vector2(0f, 0f), new Vector2(494f, 68f), new Vector2(174f, 44f), new Color(0.95f, 0.90f, 0.80f, 1f), ColBorder);
            MakeText(uChip, activeUp.Count > 0 ? $"年货强化 {activeUp.Count} 项生效" : "无强化 (纯手打)", 14, ColJade, TextAnchor.MiddleCenter, bold: true);

            var hBtn = MakeButton(hc, "选搭档", 19, ColPanel, ColInk, () => { _app.AudioEngine.PlayPageFlip(); ShowScreen(AppScreen.HeroSelect); });
            SetRect(hBtn.GetComponent<RectTransform>(), new Vector2(1f, 0f), new Vector2(1f, 0f), new Vector2(-118f, 26f), new Vector2(124f, 38f));

            // 3. Mode Toggle Bar: 守岁局 vs 无尽守岁 (in-place animated transition — NO jarring screen rebuild!)
            _prepEndlessUnlocked = endlessUnlocked;
            _prepSelectedDiff = selDiff;
            _prepEndlessTarget = isEndless ? 1f : 0f;
            _prepEndlessAnim = _prepEndlessTarget;

            var modeBar = MakeCard(_screenRoot, "ModeBar", new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -574f), new Vector2(676f, 70f), new Color(0.14f, 0.10f, 0.16f, 0.86f), ColGold);
            var stdBtn = MakeButton(modeBar, "守岁局 · 15分钟", 22, !isEndless ? ColRed : Color.clear, !isEndless ? Color.white : new Color(0.88f, 0.82f, 0.72f, 1f), () =>
            {
                data.LastMode = (int)GameMode.Standard;
                _app.SaveProfile();
                _app.AudioEngine.PlayUiTap();
                _prepEndlessTarget = 0f;
                RefreshPrepareModeButtons();
            });
            SetRect(stdBtn.GetComponent<RectTransform>(), new Vector2(0f, 0.5f), new Vector2(0f, 0.5f), new Vector2(170f, 0f), new Vector2(320f, 52f));
            _prepStdBtnImg = stdBtn.GetComponent<Image>();
            _prepStdBtnTxt = stdBtn.GetComponentInChildren<Text>();

            string endLabel = endlessUnlocked ? "无尽守岁 · 极限挑战" : "无尽守岁 (需通难度 V)";
            var endBtn = MakeButton(modeBar, endLabel, 20, isEndless ? ColRed : (endlessUnlocked ? Color.clear : new Color(0.22f, 0.20f, 0.24f, 0.72f)), isEndless ? Color.white : (endlessUnlocked ? new Color(0.88f, 0.82f, 0.72f, 1f) : new Color(0.60f, 0.58f, 0.62f, 1f)), () =>
            {
                if (!endlessUnlocked)
                {
                    EnqueueToast($"先通关「{stage.Name}」难度 V 即可解锁无尽守岁！");
                    return;
                }
                data.LastMode = (int)GameMode.Endless;
                _app.SaveProfile();
                _app.AudioEngine.PlaySealStamp();
                _prepEndlessTarget = 1f;
                RefreshPrepareModeButtons();
            });
            SetRect(endBtn.GetComponent<RectTransform>(), new Vector2(1f, 0.5f), new Vector2(1f, 0.5f), new Vector2(-170f, 0f), new Vector2(320f, 52f));
            _prepEndBtnImg = endBtn.GetComponent<Image>();
            _prepEndBtnTxt = endBtn.GetComponentInChildren<Text>();

            // 4A. Difficulty Seal Deck (I - V) — smoothly collapses/fades when 无尽守岁 is selected!
            var diffCard = MakeCard(_screenRoot, "DiffDeck", new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -756f), new Vector2(676f, 250f), new Color(1f, 0.96f, 0.88f, 0.95f), ColGold);
            _prepDiffDeckRt = diffCard;
            _prepDiffDeckCg = diffCard.gameObject.AddComponent<CanvasGroup>();

            string diffHeader = $"<b>守岁难度</b>  ·  <color=#C9342B><b>{GameCatalog.GetDifficultyLabel(GameMode.Standard, selDiff)}</b></color>";
            var dhTxt = MakeText(diffCard, diffHeader, 21, ColInk, TextAnchor.UpperCenter);
            dhTxt.rectTransform.offsetMin = new Vector2(14f, 198f);
            dhTxt.rectTransform.offsetMax = new Vector2(-14f, -12f);

            for (int d = 1; d <= GameCatalog.MaxDifficulty; d++)
            {
                int capD = d;
                bool unlocked = d <= maxUnlockedDiff;
                bool cleared = d <= highestCleared;
                bool active = selDiff == d;
                Color fill = active ? ColRed : (unlocked ? ColCard : new Color(0.78f, 0.75f, 0.70f, 0.78f));
                Color border = active ? ColGold : (cleared ? ColJade : ColBorder);
                float x = -256f + (d - 1) * 128f;

                var seal = MakeCard(diffCard, $"DiffSeal_{d}", new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(x, 4f), new Vector2(118f, 114f), fill, border);
                var roman = MakeText(seal, GameCatalog.DifficultyRoman[d - 1], 36, active ? ColGold : (unlocked ? ColInk : ColMuted), TextAnchor.UpperCenter, bold: true);
                roman.rectTransform.offsetMin = new Vector2(4f, 52f);
                roman.rectTransform.offsetMax = new Vector2(-4f, -10f);

                string status = !unlocked ? "未解锁" : (cleared ? "已通关" : "可挑战");
                Color stCol = active ? Color.white : (!unlocked ? ColMuted : (cleared ? ColJade : ColRed));
                var nameTxt = MakeText(seal, $"{GameCatalog.DifficultyNames[d - 1]}\n<color={(active ? "#FFE8A6" : ColorUtility.ToHtmlStringRGB(stCol) == "" ? "#6B574B" : "#" + ColorUtility.ToHtmlStringRGB(stCol))}><b>{status}</b></color>", 13, active ? Color.white : ColMuted, TextAnchor.LowerCenter);
                nameTxt.rectTransform.offsetMin = new Vector2(4f, 10f);
                nameTxt.rectTransform.offsetMax = new Vector2(-4f, -54f);

                var btn = seal.gameObject.AddComponent<Button>();
                btn.targetGraphic = seal.GetComponent<Image>();
                btn.onClick.AddListener(() =>
                {
                    if (!unlocked)
                    {
                        EnqueueToast($"需先通关难度 {GameCatalog.DifficultyRoman[capD - 2]} 才可解锁难度 {GameCatalog.DifficultyRoman[capD - 1]}！");
                        return;
                    }
                    data.LastMode = (int)GameMode.Standard;
                    data.LastDifficulty = capD;
                    _app.SaveProfile();
                    _app.AudioEngine.PlaySealStamp();
                    ShowScreen(AppScreen.Prepare);
                });
            }

            float hpM = GameCatalog.DifficultyHpMult[selDiff - 1];
            float dmgM = GameCatalog.DifficultyDmgMult[selDiff - 1];
            float denM = GameCatalog.DifficultyDensityMult[selDiff - 1];
            float fgM = GameCatalog.DifficultyFortuneMult[selDiff - 1];
            var modStrip = MakeCard(diffCard, "ModStrip", new Vector2(0.5f, 0f), new Vector2(0.5f, 0f), new Vector2(0f, 34f), new Vector2(636f, 44f), ColPanel, ColBorder);
            MakeText(modStrip, $"小热闹生命 ×{hpM:F2}   ·   伤害 ×{dmgM:F2}   ·   波次密度 ×{denM:F2}   ·   <color=#C9342B><b>福气 ×{fgM:F2}</b></color>", 17, ColInk, TextAnchor.MiddleCenter);

            // 4B. Endless Banner Panel — smoothly slides/fades IN when 无尽守岁 is selected!
            var endCard = MakeCard(_screenRoot, "EndlessDeck", new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -756f), new Vector2(676f, 250f), new Color(0.18f, 0.08f, 0.12f, 0.96f), ColGold);
            _prepEndlessDeckRt = endCard;
            _prepEndlessDeckCg = endCard.gameObject.AddComponent<CanvasGroup>();

            var haloRt = MakeRect(endCard, "EndlessHalo", new Vector2(0f, 0.5f), new Vector2(0f, 0.5f), new Vector2(104f, 14f), new Vector2(124f, 124f));
            _prepEndlessHaloRt = haloRt;
            for (int r = 0; r < 6; r++)
            {
                var ray = MakeImage(haloRt, $"Ray_{r}", new Color(1.00f, 0.80f, 0.30f, 0.22f));
                ray.raycastTarget = false;
                ray.rectTransform.sizeDelta = new Vector2(16f, 122f);
                ray.rectTransform.localRotation = Quaternion.Euler(0f, 0f, r * 30f);
            }
            var infDisc = MakeImage(endCard, "InfDisc", new Color(0.76f, 0.18f, 0.16f, 0.95f));
            infDisc.sprite = _app.WorldView.CircleSprite;
            infDisc.raycastTarget = false;
            SetRect(infDisc.rectTransform, new Vector2(0f, 0.5f), new Vector2(0f, 0.5f), new Vector2(104f, 14f), new Vector2(92f, 92f));
            MakeText(infDisc.transform, "∞", 54, ColGold, TextAnchor.MiddleCenter, bold: true);

            var eTitle = MakeText(endCard, "<b>无休无止 · 岁火长明</b>\n<size=17><color=#FFE8B8>波次永无止境，每 15 分钟迎来新一轮年味大潮\n挑战极限守岁时长与最高驱散记录！</color></size>", 26, ColGold, TextAnchor.UpperLeft);
            eTitle.rectTransform.offsetMin = new Vector2(182f, 98f);
            eTitle.rectTransform.offsetMax = new Vector2(-24f, -20f);

            var bestPill = MakeCard(endCard, "BestPill", new Vector2(0f, 0.5f), new Vector2(0f, 0.5f), new Vector2(364f, -24f), new Vector2(336f, 40f), new Color(0.30f, 0.14f, 0.16f, 0.96f), ColGold);
            MakeText(bestPill, $"历史最佳守岁：{StatCalculator.FormatDuration(data.BestEndlessSeconds)}", 17, new Color(1f, 0.95f, 0.80f, 1f), TextAnchor.MiddleCenter, bold: true);

            var eModStrip = MakeCard(endCard, "EndModStrip", new Vector2(0.5f, 0f), new Vector2(0.5f, 0f), new Vector2(0f, 34f), new Vector2(636f, 44f), new Color(0.11f, 0.06f, 0.09f, 0.96f), ColGold);
            MakeText(eModStrip, "小热闹生命 ×1.35   ·   伤害 ×1.20   ·   波次密度 ×1.25   ·   <color=#FFC843><b>福气 ×1.50</b></color>", 17, new Color(1f, 0.94f, 0.82f, 1f), TextAnchor.MiddleCenter);

            ApplyPrepareDeckAnim(_prepEndlessAnim);

            // 5. Grand Launch CTA
            var launchOuter = MakeCard(_screenRoot, "LaunchCta", new Vector2(0.5f, 0f), new Vector2(0.5f, 0f), new Vector2(0f, 118f), new Vector2(560f, 104f), ColGold, ColRed);
            var launchBtn = launchOuter.gameObject.AddComponent<Button>();
            launchBtn.targetGraphic = launchOuter.GetComponent<Image>();
            launchBtn.onClick.AddListener(() =>
            {
                _app.AudioEngine.PlaySealStamp();
                bool goEndless = data.LastMode == (int)GameMode.Endless && endlessUnlocked;
                _app.StartNewRun(goEndless ? GameMode.Endless : GameMode.Standard, data.LastHeroId, data.LastStageId, selDiff);
            });
            _prepLaunchTxt = MakeText(launchOuter, isEndless ? "无 尽 启 程" : $"擂 鼓 出 发 · {GameCatalog.DifficultyRoman[selDiff - 1]}", 38, ColInk, TextAnchor.MiddleCenter, bold: true);
        }

        private void RefreshPrepareModeButtons()
        {
            bool endless = _prepEndlessTarget > 0.5f;
            if (_prepStdBtnImg != null) _prepStdBtnImg.color = !endless ? ColRed : Color.clear;
            if (_prepStdBtnTxt != null) _prepStdBtnTxt.color = !endless ? Color.white : new Color(0.88f, 0.82f, 0.72f, 1f);
            if (_prepEndBtnImg != null) _prepEndBtnImg.color = endless ? ColRed : (_prepEndlessUnlocked ? Color.clear : new Color(0.22f, 0.20f, 0.24f, 0.72f));
            if (_prepEndBtnTxt != null) _prepEndBtnTxt.color = endless ? Color.white : (_prepEndlessUnlocked ? new Color(0.88f, 0.82f, 0.72f, 1f) : new Color(0.60f, 0.58f, 0.62f, 1f));
            if (_prepLaunchTxt != null)
                _prepLaunchTxt.text = endless ? "无 尽 启 程" : $"擂 鼓 出 发 · {GameCatalog.DifficultyRoman[Mathf.Clamp(_prepSelectedDiff, 1, 5) - 1]}";
        }

        private void UpdatePrepareModeTransition(float dt)
        {
            if (_prepEndlessHaloRt != null && !_app.Profile.Data.ReducedMotion && _prepEndlessAnim > 0.05f)
                _prepEndlessHaloRt.Rotate(0f, 0f, -18f * dt);

            if (Mathf.Abs(_prepEndlessAnim - _prepEndlessTarget) <= 0.001f) return;
            if (_app.Profile.Data.ReducedMotion)
                _prepEndlessAnim = _prepEndlessTarget;
            else
                _prepEndlessAnim = Mathf.MoveTowards(_prepEndlessAnim, _prepEndlessTarget, dt * 3.4f);

            ApplyPrepareDeckAnim(_prepEndlessAnim);
        }

        private void ApplyPrepareDeckAnim(float rawT)
        {
            // Smooth cubic ease-out
            float t = rawT * rawT * (3f - 2f * rawT);
            if (_prepDiffDeckCg != null && _prepDiffDeckRt != null)
            {
                float a = Mathf.Clamp01(1f - t * 1.45f);
                _prepDiffDeckCg.alpha = a;
                _prepDiffDeckCg.blocksRaycasts = rawT < 0.2f;
                _prepDiffDeckCg.interactable = rawT < 0.2f;
                _prepDiffDeckRt.anchoredPosition = new Vector2(0f, -756f + t * 28f);
                _prepDiffDeckRt.localScale = Vector3.one * Mathf.Lerp(1f, 0.90f, t);
            }
            if (_prepEndlessDeckCg != null && _prepEndlessDeckRt != null)
            {
                float a = Mathf.Clamp01((t - 0.15f) / 0.85f);
                _prepEndlessDeckCg.alpha = a;
                _prepEndlessDeckCg.blocksRaycasts = rawT > 0.8f;
                _prepEndlessDeckCg.interactable = rawT > 0.8f;
                _prepEndlessDeckRt.anchoredPosition = new Vector2(0f, -756f - (1f - t) * 32f);
                _prepEndlessDeckRt.localScale = Vector3.one * Mathf.Lerp(0.92f, 1f, t);
            }
        }

        private void BuildHeroSelect()
        {
            MakeHeader(_screenRoot, "选搭档", () => ShowScreen(AppScreen.Prepare));
            var content = MakeScrollArea(_screenRoot, -110f, -20f);

            foreach (var h in GameCatalog.HeroList)
            {
                var captured = h;
                bool selected = _app.Profile.Data.LastHeroId == h.Id;
                var card = MakeVerticalCard(content, 178f, selected ? ColPanel : ColCard, selected ? ColRed : ColBorder);

                var img = MakeImage(card, "Img", Color.white);
                img.sprite = _app.WorldView.LoadSprite(h.Id == "C01" ? "Art/Heroes/C01_idle" : $"Art/Heroes/{h.Id}");
                img.preserveAspect = true;
                SetRect(img.rectTransform, new Vector2(0f, 0.5f), new Vector2(0f, 0.5f), new Vector2(82f, 0f), new Vector2(130f, 130f));

                var txt = MakeText(card, $"<b>{h.Name}</b>  ·  {h.TraitName}\n元气 {h.BaseHp}  |  {h.TraitSummary}\n{h.PoolSummary}", 21, ColInk, TextAnchor.MiddleLeft);
                SetRect(txt.rectTransform, new Vector2(0f, 0.5f), new Vector2(1f, 0.5f), new Vector2(72f, 20f), new Vector2(-180f, 120f));

                var btn = MakeButton(card, selected ? "已选" : "带 TA 去守岁", 21, selected ? ColJade : ColGold, selected ? Color.white : ColInk, () =>
                {
                    _app.Profile.Data.LastHeroId = captured.Id;
                    _app.SaveProfile();
                    _app.AudioEngine.PlaySealStamp();
                    ShowScreen(AppScreen.Prepare);
                });
                SetRect(btn.GetComponent<RectTransform>(), new Vector2(1f, 0f), new Vector2(1f, 0f), new Vector2(-106f, 34f), new Vector2(180f, 46f));
            }
        }

        private void BuildStageSelect()
        {
            MakeHeader(_screenRoot, "选场景", () => ShowScreen(AppScreen.Prepare));
            var content = MakeScrollArea(_screenRoot, -110f, -20f);

            foreach (var st in GameCatalog.StageList)
            {
                var captured = st;
                bool selected = _app.Profile.Data.LastStageId == st.Id;
                var card = MakeVerticalCard(content, 210f, selected ? ColPanel : ColCard, selected ? ColRed : ColBorder);

                // Framed 4:3 miniature diorama preview image
                var prevFrame = MakeCard(card, "PrevFrame", new Vector2(0f, 0.5f), new Vector2(0f, 0.5f), new Vector2(118f, 0f), new Vector2(208f, 156f), ColPanel, selected ? ColRed : ColGold);
                var prevImg = MakeImage(prevFrame, "Preview", Color.white);
                Stretch(prevImg.rectTransform, 3f);
                prevImg.sprite = _app.WorldView.LoadSprite($"Art/Stage/preview_{st.Id.ToLower()}");
                prevImg.preserveAspect = false;

                var txt = MakeText(card, $"<b>{st.Name}</b>\n{st.Description}\n<color=#6B574B>{st.ColorSummary}</color>", 20, ColInk, TextAnchor.UpperLeft);
                txt.rectTransform.offsetMin = new Vector2(236f, 68f);
                txt.rectTransform.offsetMax = new Vector2(-16f, -18f);

                var btn = MakeButton(card, selected ? "已选" : "就在这里守岁", 21, selected ? ColJade : ColGold, selected ? Color.white : ColInk, () =>
                {
                    _app.Profile.Data.LastStageId = captured.Id;
                    _app.SaveProfile();
                    _app.WorldView.ApplyStageTheme(captured.Id);
                    _app.AudioEngine.PlaySealStamp();
                    ShowScreen(AppScreen.Prepare);
                });
                SetRect(btn.GetComponent<RectTransform>(), new Vector2(1f, 0f), new Vector2(1f, 0f), new Vector2(-110f, 34f), new Vector2(188f, 46f));
            }
        }

        private void BuildBattleHud()
        {
            // Full-screen transparent joystick drag layer (behind buttons)
            var joyZone = MakeImage(_screenRoot, "JoystickZone", new Color(0f, 0f, 0f, 0f));
            Stretch(joyZone.rectTransform);
            var trigger = joyZone.gameObject.AddComponent<EventTrigger>();
            AddTrigger(trigger, EventTriggerType.PointerDown, OnJoyDown);
            AddTrigger(trigger, EventTriggerType.Drag, OnJoyDrag);
            AddTrigger(trigger, EventTriggerType.PointerUp, OnJoyUp);

            // Top-left level seal + bars + revival lantern
            var lvSeal = MakeCard(_screenRoot, "LvSeal", new Vector2(0f, 1f), new Vector2(0f, 1f), new Vector2(56f, -64f), new Vector2(68f, 68f), ColRed, ColGold);
            _hudLevelTxt = MakeText(lvSeal, "1", 30, Color.white, TextAnchor.MiddleCenter, bold: true);

            _hudHpFill = MakeBar(_screenRoot, "HpBar", new Vector2(0f, 1f), new Vector2(194f, -45f), new Vector2(188f, 26f), new Color(0.88f, 0.25f, 0.22f, 1f), out _hudHpTxt, 14, Color.white);
            _hudXpFill = MakeBar(_screenRoot, "XpBar", new Vector2(0f, 1f), new Vector2(194f, -77f), new Vector2(188f, 20f), ColGold, out _hudXpTxt, 12, ColInk);

            var rev = MakeCard(_screenRoot, "ReviveLantern", new Vector2(0f, 1f), new Vector2(0f, 1f), new Vector2(308f, -60f), new Vector2(34f, 34f), ColGold, ColRed);
            MakeText(rev, "灯", 18, ColRed, TextAnchor.MiddleCenter, bold: true);
            _hudReviveIcon = rev.gameObject;

            // 6 weapon slots (row 1) + 5 passive slots (row 2)
            for (int i = 0; i < GameCatalog.WeaponSlots; i++)
            {
                BuildGearSlot(_screenRoot, 34f + i * 46f, -124f, 42f, out _weaponFrames[i], out _weaponIcons[i], out _weaponLvTexts[i]);
            }
            for (int i = 0; i < GameCatalog.PassiveSlots; i++)
            {
                BuildGearSlot(_screenRoot, 34f + i * 46f, -172f, 42f, out _passiveFrames[i], out _passiveIcons[i], out _passiveLvTexts[i]);
            }

            // Top-center timer / fortune / kills (shifted slightly right to clear 6 weapon slots cleanly)
            var timerCard = MakeCard(_screenRoot, "TimerCard", new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(56f, -56f), new Vector2(166f, 52f), ColCard, ColBorder);
            _hudTimeTxt = MakeText(timerCard, "00:00", 28, ColInk, TextAnchor.MiddleCenter, bold: true);

            var statPill = MakeCard(_screenRoot, "StatPill", new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(56f, -110f), new Vector2(174f, 52f), ColCard, ColBorder);
            _hudFortuneTxt = MakeText(statPill, "福 0", 20, ColRed, TextAnchor.UpperCenter, bold: true);
            SetRect(_hudFortuneTxt.rectTransform, new Vector2(0f, 0.5f), new Vector2(1f, 1f), Vector2.zero, Vector2.zero);
            _hudFortuneTxt.rectTransform.offsetMin = new Vector2(4f, -2f);
            _hudFortuneTxt.rectTransform.offsetMax = new Vector2(-4f, -2f);

            _hudKillsTxt = MakeText(statPill, "驱散 0", 18, ColInk, TextAnchor.LowerCenter);
            SetRect(_hudKillsTxt.rectTransform, new Vector2(0f, 0f), new Vector2(1f, 0.5f), Vector2.zero, Vector2.zero);
            _hudKillsTxt.rectTransform.offsetMin = new Vector2(4f, 2f);
            _hudKillsTxt.rectTransform.offsetMax = new Vector2(-4f, 2f);

            // Top-right Pause button
            var pauseBtn = MakeButton(_screenRoot, "||", 30, ColCard, ColInk, () =>
            {
                _app.AudioEngine.PlayUiTap();
                _app.ActiveRun?.SetPaused(true);
            });
            SetRect(pauseBtn.GetComponent<RectTransform>(), new Vector2(1f, 1f), new Vector2(1f, 1f), new Vector2(-58f, -64f), new Vector2(68f, 68f));

            var battleDbgBtn = MakeButton(_screenRoot, "调", 22, ColInk, ColGold, () =>
            {
                _app.AudioEngine.PlayUiTap();
                ToggleDebugPanel();
            });
            SetRect(battleDbgBtn.GetComponent<RectTransform>(), new Vector2(1f, 1f), new Vector2(1f, 1f), new Vector2(-124f, -64f), new Vector2(52f, 52f));

            // Boss HP bar (anchorMax-based so solid color never stays frozen!)
            var bCard = MakeCard(_screenRoot, "BossBar", new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -226f), new Vector2(540f, 44f), new Color(0.24f, 0.14f, 0.10f, 0.30f), ColRed);
            var bTrack = MakeFullRect(bCard, "Track");
            bTrack.offsetMin = new Vector2(4f, 4f);
            bTrack.offsetMax = new Vector2(-4f, -4f);
            _hudBossFill = MakeImage(bTrack, "Fill", ColRed);
            _hudBossFill.raycastTarget = false;
            SetBarRatio(_hudBossFill, 1f);
            _hudBossName = MakeText(bCard, "花灯大王", 20, Color.white, TextAnchor.MiddleCenter, bold: true);
            _hudBossBar = bCard.gameObject;
            _hudBossBar.SetActive(false);

            // Warning banner
            var wCard = MakeCard(_screenRoot, "WarnBanner", new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -280f), new Vector2(560f, 52f), ColRed, ColGold);
            _hudWarnTxt = MakeText(wCard, "", 24, Color.white, TextAnchor.MiddleCenter, bold: true);
            _hudWarnBanner = wCard.gameObject;
            _hudWarnBanner.SetActive(false);

            // Off-screen chest directional arrows
            _chestArrow01 = BuildChestArrow("Arrow01", ColGold, out _chestDist01);
            _chestArrow02 = BuildChestArrow("Arrow02", ColRed, out _chestDist02);

            // Polished papercraft floating joystick ring + directional pointer + crimson-gold lantern thumb
            var ring = MakeImage(_screenRoot, "JoyRing", Color.white);
            ring.sprite = _app.WorldView.JoyRingSprite;
            ring.raycastTarget = false;
            _joyRingRt = ring.rectTransform;
            _joyRingRt.sizeDelta = new Vector2(168f, 168f);
            ring.gameObject.SetActive(false);

            var arrow = MakeImage(_joyRingRt, "JoyArrow", new Color(1.00f, 0.84f, 0.36f, 0.90f));
            arrow.raycastTarget = false;
            _joyArrowRt = arrow.rectTransform;
            _joyArrowRt.sizeDelta = new Vector2(18f, 18f);
            _joyArrowRt.anchoredPosition = new Vector2(0f, 68f);
            _joyArrowRt.localRotation = Quaternion.Euler(0f, 0f, 45f);
            arrow.gameObject.SetActive(false);

            var dot = MakeImage(_joyRingRt, "JoyDot", Color.white);
            dot.sprite = _app.WorldView.JoyThumbSprite;
            dot.raycastTarget = false;
            _joyDotRt = dot.rectTransform;
            _joyDotRt.sizeDelta = new Vector2(68f, 68f);

            // One-time first-visit hint
            if (!_app.Profile.Data.TutorialCompleted)
            {
                var hCard = MakeCard(_screenRoot, "Hint", new Vector2(0.5f, 0f), new Vector2(0.5f, 0f), new Vector2(0f, 200f), new Vector2(460f, 52f), ColPanel, ColBorder);
                MakeText(hCard, "按住拖动 / WASD 走位，招式自动放", 22, ColInk, TextAnchor.MiddleCenter);
                _hintLabel = hCard.gameObject;
            }
        }

        private void RebuildBattleOverlay(RunSimulation sim)
        {
            ClearChildren(_overlayRoot);
            ResetChestAnimState();
            if (sim.Phase == RunPhase.Active) return;

            var mask = MakeImage(_overlayRoot, "Mask", ColDarkMask);
            Stretch(mask.rectTransform);
            if (sim.Phase == RunPhase.Chest)
            {
                var skipBtn = mask.gameObject.AddComponent<Button>();
                skipBtn.transition = Selectable.Transition.None;
                skipBtn.onClick.AddListener(() => { if (_chestAnimActive && _chestAnimTimer < 1.35f) FastForwardChestAnim(); });
            }

            if (sim.Phase == RunPhase.Choice) BuildChoiceOverlay(sim);
            else if (sim.Phase == RunPhase.Chest) BuildChestOverlay(sim);
            else if (sim.Phase == RunPhase.Paused) BuildPauseOverlay(sim);
            else if (sim.Phase == RunPhase.DownPending) BuildDownPendingOverlay(sim);
            else if (sim.Phase == RunPhase.Ended) BuildSettlementOverlay(sim);
        }

        private void BuildChoiceOverlay(RunSimulation sim)
        {
            var title = MakeText(_overlayRoot, _banishMode ? "请走开：选一张本局不再出现" : $"升级啦！第 {sim.Level} 级 · 三选一", 32, ColGold, TextAnchor.MiddleCenter, bold: true);
            SetRect(title.rectTransform, new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -130f), new Vector2(640f, 60f));

            float startY = -260f;
            for (int i = 0; i < sim.CurrentChoices.Count; i++)
            {
                int idx = i;
                var opt = sim.CurrentChoices[i];
                Color border = opt.IsCurse ? ColRed : (opt.Kind == ChoiceCardKind.WeaponNew || opt.Kind == ChoiceCardKind.WeaponUpgrade ? ColGold : ColBorder);
                var card = MakeCard(_overlayRoot, $"Choice_{i}", new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, startY - i * 214f), new Vector2(640f, 192f), ColCard, border);

                var btn = card.gameObject.AddComponent<Button>();
                btn.onClick.AddListener(() =>
                {
                    if (_banishMode)
                    {
                        if (!opt.CanBanish) { EnqueueToast("这张练手/兜底牌不能请走哦"); return; }
                        _app.AudioEngine.PlayPageFlip();
                        if (sim.BanishChoice(idx)) _banishMode = false;
                        _lastOverlaySig = "";
                    }
                    else
                    {
                        _app.AudioEngine.PlaySealStamp();
                        sim.SelectChoice(idx);
                        _lastOverlaySig = "";
                    }
                });

                Sprite iconSpr = null;
                if (opt.Kind == ChoiceCardKind.WeaponNew || opt.Kind == ChoiceCardKind.WeaponUpgrade)
                    iconSpr = _app.WorldView.LoadWeaponSpriteFallback(opt.TargetId);
                else if (opt.Kind == ChoiceCardKind.PassiveNew || opt.Kind == ChoiceCardKind.PassiveUpgrade)
                    iconSpr = _app.WorldView.LoadSprite($"Art/Passives/{opt.TargetId}");
                else if (opt.Kind == ChoiceCardKind.Training)
                    iconSpr = _app.WorldView.LoadSprite($"Art/Trainings/{opt.TargetId}");
                else if (opt.Kind == ChoiceCardKind.FallbackHeal)
                    iconSpr = _app.WorldView.LoadSprite("Art/Items/ITEM03");
                else if (opt.Kind == ChoiceCardKind.FallbackFortune)
                    iconSpr = _app.WorldView.LoadSprite("Art/Items/REDPACKET");

                if (iconSpr != null)
                {
                    var halo = MakeImage(card, "IconHalo", new Color(1.00f, 0.94f, 0.78f, 0.78f));
                    halo.sprite = _app.WorldView.CircleSprite;
                    halo.raycastTarget = false;
                    SetRect(halo.rectTransform, new Vector2(0f, 0.5f), new Vector2(0f, 0.5f), new Vector2(76f, 0f), new Vector2(116f, 116f));

                    var ic = MakeImage(card, "Icon", Color.white);
                    ic.sprite = iconSpr; ic.preserveAspect = true;
                    ic.raycastTarget = false;
                    SetRect(ic.rectTransform, new Vector2(0f, 0.5f), new Vector2(0f, 0.5f), new Vector2(76f, 0f), new Vector2(104f, 104f));
                }

                string extra = string.IsNullOrEmpty(opt.EvolutionHint) ? "" : $"\n<color=#0C6B62>{opt.EvolutionHint}</color>";
                string curseWarn = opt.IsCurse ? "  <color=#C9342B>[风险]</color>" : "";
                var body = MakeText(card, $"<b>{opt.Title}</b>{curseWarn}   <color=#6B574B>{opt.Subtitle}</color>\n{opt.Description}{extra}", 21, ColInk, TextAnchor.MiddleLeft);
                SetRect(body.rectTransform, new Vector2(0f, 0.5f), new Vector2(1f, 0.5f), new Vector2(iconSpr != null ? 58f : 0f, 0f), new Vector2(iconSpr != null ? -174f : -48f, 150f));
            }

            // Bottom action buttons: 换一换 / 先跳过 / 请走开
            var bot = MakeRect(_overlayRoot, "ChoiceActions", new Vector2(0.5f, 0f), new Vector2(0.5f, 0f), new Vector2(0f, 120f), new Vector2(640f, 80f));
            if (_banishMode)
            {
                var cancel = MakeButton(bot, "先留着", 26, ColPanel, ColInk, () => { _banishMode = false; _lastOverlaySig = ""; });
                SetRect(cancel.GetComponent<RectTransform>(), new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), Vector2.zero, new Vector2(260f, 68f));
            }
            else
            {
                var reroll = MakeButton(bot, $"换一换 ({sim.RerollsLeft})", 22, sim.RerollsLeft > 0 && !sim.UsedRerollInChoice && !sim.UsedBanishInChoice ? ColPanel : ColBorder, ColInk, () =>
                {
                    if (sim.RerollChoice()) { _app.AudioEngine.PlayPageFlip(); _lastOverlaySig = ""; }
                });
                SetRect(reroll.GetComponent<RectTransform>(), new Vector2(0f, 0.5f), new Vector2(0f, 0.5f), new Vector2(105f, 0f), new Vector2(194f, 64f));

                var skip = MakeButton(bot, $"先跳过 ({sim.SkipsLeft})\n+25% 喜气", 19, sim.SkipsLeft > 0 && !sim.UsedSkipInChoice ? ColPanel : ColBorder, ColInk, () =>
                {
                    if (sim.SkipChoice()) { _app.AudioEngine.PlayUiTap(); _lastOverlaySig = ""; }
                });
                SetRect(skip.GetComponent<RectTransform>(), new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), Vector2.zero, new Vector2(194f, 64f));

                var ban = MakeButton(bot, $"请走开 ({sim.BanishesLeft})", 22, sim.BanishesLeft > 0 && !sim.UsedBanishInChoice ? ColPanel : ColBorder, ColInk, () =>
                {
                    if (sim.BanishesLeft > 0 && !sim.UsedBanishInChoice) { _banishMode = true; _lastOverlaySig = ""; }
                });
                SetRect(ban.GetComponent<RectTransform>(), new Vector2(1f, 0.5f), new Vector2(1f, 0.5f), new Vector2(-105f, 0f), new Vector2(194f, 64f));
            }
        }

        private void BuildChestOverlay(RunSimulation sim)
        {
            var r = sim.ActiveChestReveal;
            if (r == null) return;

            _chestHasEvolution = r.Items.Any(it => it.IsEvolution);
            string closedPath = r.ChestId == "CHEST02" ? "Art/Items/CHEST02_closed" : "Art/Items/CHEST01_closed";
            string openPath = r.ChestId == "CHEST02" ? "Art/Items/CHEST02_open" : "Art/Items/CHEST01_open";
            _chestOpenSprite = _app.WorldView.LoadSprite(openPath);

            var panel = MakeCard(_overlayRoot, "ChestPanel", new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), Vector2.zero, new Vector2(636f, 790f), ColCard, _chestHasEvolution ? ColRed : ColGold);
            var panelClick = panel.gameObject.AddComponent<Button>();
            panelClick.transition = Selectable.Transition.None;
            panelClick.onClick.AddListener(() => { if (_chestAnimActive && _chestAnimTimer < 1.35f) FastForwardChestAnim(); });

            var title = MakeText(panel, _chestHasEvolution ? "★ 亮灯进化 · " + r.Title + " ★" : r.Title, 34, ColRed, TextAnchor.UpperCenter, bold: true);
            SetRect(title.rectTransform, new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -44f), new Vector2(580f, 52f));

            // Animated chest stage with rotating golden sunburst rays
            var stageRt = MakeRect(panel, "ChestStage", new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -190f), new Vector2(360f, 240f));

            _chestRaysRt = MakeRect(stageRt, "SunRays", new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), Vector2.zero, new Vector2(280f, 280f));
            for (int i = 0; i < 6; i++)
            {
                var ray = MakeImage(_chestRaysRt, $"Ray_{i}", new Color(1.00f, 0.82f, 0.30f, _chestHasEvolution ? 0.34f : 0.24f));
                ray.raycastTarget = false;
                ray.rectTransform.sizeDelta = new Vector2(26f, 276f);
                ray.rectTransform.localRotation = Quaternion.Euler(0f, 0f, i * 30f);
            }

            _chestRaysInnerRt = MakeRect(stageRt, "GlowHalo", new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), Vector2.zero, new Vector2(198f, 198f));
            var glowImg = _chestRaysInnerRt.gameObject.AddComponent<Image>();
            glowImg.sprite = _app.WorldView.CircleSprite;
            glowImg.color = _chestHasEvolution ? new Color(1.00f, 0.58f, 0.24f, 0.34f) : new Color(1.00f, 0.86f, 0.40f, 0.34f);
            glowImg.raycastTarget = false;

            _chestIconImg = MakeImage(stageRt, "ChestImg", Color.white);
            _chestIconImg.sprite = _app.WorldView.LoadSprite(closedPath) ?? _chestOpenSprite;
            _chestIconImg.preserveAspect = true;
            _chestIconImg.raycastTarget = false;
            _chestIconRt = _chestIconImg.rectTransform;
            SetRect(_chestIconRt, new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), Vector2.zero, new Vector2(188f, 164f));

            _chestFlashImg = MakeImage(stageRt, "BurstFlash", new Color(1.00f, 0.96f, 0.78f, 0f));
            _chestFlashImg.sprite = _app.WorldView.CircleSprite;
            _chestFlashImg.raycastTarget = false;
            SetRect(_chestFlashImg.rectTransform, new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), Vector2.zero, new Vector2(290f, 290f));

            _chestConfettiRoot = MakeRect(stageRt, "ConfettiBurst", new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), Vector2.zero, new Vector2(10f, 10f));

            // Illustrated staggered reward cards
            int showCount = Mathf.Min(r.Items.Count, 3);
            float cardStartY = showCount == 1 ? -410f : (showCount == 2 ? -356f : -332f);
            float cardStep = showCount == 3 ? 104f : 114f;
            for (int i = 0; i < showCount; i++)
            {
                var it = r.Items[i];
                var card = MakeCard(panel, $"Reward_{i}", new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, cardStartY - i * cardStep), new Vector2(564f, 94f), it.IsEvolution ? Hex("#FFF3DC") : ColPanel, it.IsEvolution ? ColRed : ColGold);
                var cg = card.gameObject.AddComponent<CanvasGroup>();
                cg.alpha = 0f;
                card.localScale = Vector3.one * 0.6f;

                var icHalo = MakeImage(card, "IcHalo", new Color(1f, 0.97f, 0.88f, 0.92f));
                icHalo.sprite = _app.WorldView.CircleSprite;
                icHalo.raycastTarget = false;
                SetRect(icHalo.rectTransform, new Vector2(0f, 0.5f), new Vector2(0f, 0.5f), new Vector2(52f, 0f), new Vector2(72f, 72f));

                var ic = MakeImage(card, "Ic", Color.white);
                ic.sprite = LoadRewardItemSprite(it.VisualId);
                ic.preserveAspect = true;
                ic.raycastTarget = false;
                SetRect(ic.rectTransform, new Vector2(0f, 0.5f), new Vector2(0f, 0.5f), new Vector2(52f, 0f), new Vector2(64f, 64f));

                string titleText = it.IsEvolution ? $"<color=#C9342B><b>★ {it.Title}</b></color>" : $"<b>{it.Title}</b>";
                var txt = MakeText(card, $"{titleText}\n<color=#6B574B>{it.Detail}</color>", 21, ColInk, TextAnchor.MiddleLeft);
                SetRect(txt.rectTransform, new Vector2(0f, 0.5f), new Vector2(1f, 0.5f), new Vector2(36f, 0f), new Vector2(-128f, 76f));

                _chestCardRts.Add(card);
                _chestCardGroups.Add(cg);
            }

            var hintTxt = MakeText(panel, "点击画面可跳过动画", 16, ColMuted, TextAnchor.LowerCenter);
            SetRect(hintTxt.rectTransform, new Vector2(0.5f, 0f), new Vector2(0.5f, 0f), new Vector2(0f, 128f), new Vector2(360f, 28f));
            _chestHintGo = hintTxt.gameObject;

            var ok = MakeButton(panel, "收起报喜", 29, ColGold, ColInk, () =>
            {
                _app.AudioEngine.PlaySealStamp();
                sim.CloseChestReveal();
                _lastOverlaySig = "";
            });
            _chestOkBtnRt = ok.GetComponent<RectTransform>();
            SetRect(_chestOkBtnRt, new Vector2(0.5f, 0f), new Vector2(0.5f, 0f), new Vector2(0f, 62f), new Vector2(360f, 74f));
            _chestOkBtnRt.localScale = Vector3.zero;

            _chestAnimActive = true;
            _chestAnimTimer = 0f;
            _chestOpened = false;
        }

        private Sprite LoadRewardItemSprite(string visualId)
        {
            if (string.IsNullOrEmpty(visualId)) return _app.WorldView.LoadSprite("Art/Items/ITEM02");
            if (visualId.StartsWith("W")) return _app.WorldView.LoadWeaponSpriteFallback(visualId);
            if (visualId.StartsWith("P") || visualId.StartsWith("SI")) return _app.WorldView.LoadSprite($"Art/Passives/{visualId}");
            return _app.WorldView.LoadSprite($"Art/Items/{visualId}") ?? _app.WorldView.LoadSprite("Art/Items/ITEM02");
        }

        private void ResetChestAnimState()
        {
            _chestAnimActive = false;
            _chestAnimTimer = 0f;
            _chestOpened = false;
            _chestRaysRt = null;
            _chestRaysInnerRt = null;
            _chestIconRt = null;
            _chestIconImg = null;
            _chestFlashImg = null;
            _chestHintGo = null;
            _chestOkBtnRt = null;
            _chestConfettiRoot = null;
            _chestCardRts.Clear();
            _chestCardGroups.Clear();
            _chestConfetti.Clear();
        }

        private void FastForwardChestAnim()
        {
            if (!_chestAnimActive) return;
            if (!_chestOpened) TriggerChestOpenBurst();
            _chestAnimTimer = 2.0f;
            if (_chestIconRt != null)
            {
                _chestIconRt.localRotation = Quaternion.identity;
                _chestIconRt.localScale = Vector3.one;
            }
            if (_chestFlashImg != null)
            {
                Color fc = _chestFlashImg.color;
                fc.a = 0f;
                _chestFlashImg.color = fc;
            }
            for (int i = 0; i < _chestCardRts.Count; i++)
            {
                _chestCardRts[i].localScale = Vector3.one;
                _chestCardGroups[i].alpha = 1f;
            }
            if (_chestOkBtnRt != null) _chestOkBtnRt.localScale = Vector3.one;
            if (_chestHintGo != null) _chestHintGo.SetActive(false);
        }

        private void TriggerChestOpenBurst()
        {
            _chestOpened = true;
            if (_chestIconImg != null && _chestOpenSprite != null) _chestIconImg.sprite = _chestOpenSprite;
            if (_chestIconRt != null) _chestIconRt.localRotation = Quaternion.identity;
            if (_chestFlashImg != null)
            {
                Color fc = _chestFlashImg.color;
                fc.a = 0.85f;
                _chestFlashImg.color = fc;
            }
            if (_chestHintGo != null) _chestHintGo.SetActive(false);
            if (_chestHasEvolution) _app.AudioEngine.PlaySfx("evolve", 0.85f, 1f, 0.10f);
            else _app.AudioEngine.PlaySealStamp();

            if (_chestConfettiRoot == null) return;
            Color[] colors = { ColRed, ColGold, ColJade, Hex("#FFF6DF") };
            for (int i = 0; i < 26; i++)
            {
                var img = MakeImage(_chestConfettiRoot, $"Cf_{i}", colors[i % colors.Length]);
                img.raycastTarget = false;
                var rt = img.rectTransform;
                rt.anchoredPosition = new Vector2(UnityEngine.Random.Range(-22f, 22f), UnityEngine.Random.Range(0f, 28f));
                rt.sizeDelta = new Vector2(UnityEngine.Random.Range(10f, 18f), UnityEngine.Random.Range(6f, 11f));
                float ang = UnityEngine.Random.Range(32f, 148f) * Mathf.Deg2Rad;
                float spd = UnityEngine.Random.Range(240f, 520f);
                _chestConfetti.Add(new UiConfettiPiece
                {
                    Rt = rt,
                    Img = img,
                    Vel = new Vector2(Mathf.Cos(ang) * spd, Mathf.Sin(ang) * spd + 110f),
                    Spin = UnityEngine.Random.Range(-420f, 420f),
                    Life = UnityEngine.Random.Range(1.1f, 1.7f),
                    MaxLife = 1.7f
                });
            }
        }

        private void UpdateChestRevealAnim(float dt)
        {
            _chestAnimTimer += dt;
            float t = _chestAnimTimer;

            if (_chestRaysRt != null) _chestRaysRt.Rotate(0f, 0f, dt * 32f);
            if (_chestRaysInnerRt != null) _chestRaysInnerRt.Rotate(0f, 0f, -dt * 18f);

            const float openAt = 0.62f;
            if (t < openAt)
            {
                // Phase 1: accelerating suspense shake & squash-stretch
                float p = Mathf.Clamp01(t / openAt);
                float freq = 18f + 26f * p;
                float ampDeg = 5f + 11f * p;
                float wob = Mathf.Sin(t * freq);
                if (_chestIconRt != null)
                {
                    _chestIconRt.localRotation = Quaternion.Euler(0f, 0f, wob * ampDeg);
                    float sq = 0.09f * Mathf.Sin(t * freq * 1.4f);
                    _chestIconRt.localScale = new Vector3(1f + sq, 1f - sq, 1f);
                }
            }
            else
            {
                if (!_chestOpened) TriggerChestOpenBurst();

                // Phase 2: elastic pop-open bounce & flash fade
                float op = t - openAt;
                if (_chestIconRt != null)
                {
                    float sc;
                    if (op < 0.14f) sc = Mathf.Lerp(1.34f, 0.96f, op / 0.14f);
                    else if (op < 0.28f) sc = Mathf.Lerp(0.96f, 1.0f, (op - 0.14f) / 0.14f);
                    else sc = 1.0f + 0.025f * Mathf.Sin(op * 4.5f);
                    _chestIconRt.localScale = Vector3.one * sc;
                }
                if (_chestFlashImg != null && _chestFlashImg.color.a > 0f)
                {
                    Color fc = _chestFlashImg.color;
                    fc.a = Mathf.Max(0f, 0.85f * (1f - op / 0.34f));
                    _chestFlashImg.color = fc;
                }
            }

            // Phase 3: staggered elastic reveal of illustrated reward cards
            for (int i = 0; i < _chestCardRts.Count; i++)
            {
                float delay = 0.78f + i * 0.20f;
                float cp = (t - delay) / 0.26f;
                if (cp <= 0f)
                {
                    _chestCardGroups[i].alpha = 0f;
                    _chestCardRts[i].localScale = Vector3.one * 0.65f;
                }
                else if (cp < 1f)
                {
                    _chestCardGroups[i].alpha = Mathf.Clamp01(cp * 1.4f);
                    float sc = cp < 0.68f ? Mathf.Lerp(0.65f, 1.06f, cp / 0.68f) : Mathf.Lerp(1.06f, 1.0f, (cp - 0.68f) / 0.32f);
                    _chestCardRts[i].localScale = Vector3.one * sc;
                }
                else
                {
                    _chestCardGroups[i].alpha = 1f;
                    _chestCardRts[i].localScale = Vector3.one;
                }
            }

            // Phase 4: confirm button pops in
            if (_chestOkBtnRt != null)
            {
                float btnDelay = 0.85f + _chestCardRts.Count * 0.20f;
                float bp = (t - btnDelay) / 0.22f;
                if (bp <= 0f) _chestOkBtnRt.localScale = Vector3.zero;
                else if (bp < 1f)
                {
                    float sc = bp < 0.70f ? Mathf.Lerp(0f, 1.06f, bp / 0.70f) : Mathf.Lerp(1.06f, 1.0f, (bp - 0.70f) / 0.30f);
                    _chestOkBtnRt.localScale = Vector3.one * sc;
                }
                else _chestOkBtnRt.localScale = Vector3.one;
            }

            // Update festive UI confetti ribbons
            for (int i = _chestConfetti.Count - 1; i >= 0; i--)
            {
                var cf = _chestConfetti[i];
                cf.Life -= dt;
                if (cf.Life <= 0f || cf.Rt == null)
                {
                    if (cf.Rt != null) Destroy(cf.Rt.gameObject);
                    _chestConfetti.RemoveAt(i);
                    continue;
                }
                cf.Vel.y -= 780f * dt;
                cf.Rt.anchoredPosition += cf.Vel * dt;
                cf.Rt.Rotate(0f, 0f, cf.Spin * dt);
                Color col = cf.Img.color;
                col.a = Mathf.Clamp01(cf.Life / 0.45f);
                cf.Img.color = col;
                _chestConfetti[i] = cf;
            }
        }

        private void BuildPauseOverlay(RunSimulation sim)
        {
            var data = _app.Profile.Data;
            if (_showWithdrawConfirm)
            {
                var cPanel = MakeCard(_overlayRoot, "PauseConfirm", new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), Vector2.zero, new Vector2(580f, 420f), ColCard, ColRed);
                MakeText(cPanel, "确定收工回家吗？", 34, ColInk, TextAnchor.UpperCenter, bold: true).rectTransform.anchoredPosition = new Vector2(0f, -40f);
                var warn = MakeText(cPanel, "已捡到的福气已落袋，本局将按「提前收工」记入战绩帖。", 24, ColMuted, TextAnchor.MiddleCenter);
                SetRect(warn.rectTransform, new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(0f, 20f), new Vector2(490f, 110f));
                var yes = MakeButton(cPanel, "确定收工", 26, ColRed, Color.white, () =>
                {
                    _app.AudioEngine.PlaySealStamp();
                    sim.ConfirmWithdraw();
                    _app.SaveProfile();
                    _showWithdrawConfirm = false;
                    _lastOverlaySig = "";
                });
                SetRect(yes.GetComponent<RectTransform>(), new Vector2(0.5f, 0f), new Vector2(0.5f, 0f), new Vector2(-120f, 70f), new Vector2(210f, 66f));
                var no = MakeButton(cPanel, "再守一会", 26, ColGold, ColInk, () => { _showWithdrawConfirm = false; _lastOverlaySig = ""; });
                SetRect(no.GetComponent<RectTransform>(), new Vector2(0.5f, 0f), new Vector2(0.5f, 0f), new Vector2(120f, 70f), new Vector2(210f, 66f));
                return;
            }

            var panel = MakeCard(_overlayRoot, "PausePanel", new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), Vector2.zero, new Vector2(664f, 990f), ColBg, ColGold);
            var title = MakeText(panel, "暂歇一下 · 本局行囊", 32, ColRed, TextAnchor.UpperCenter, bold: true);
            SetRect(title.rectTransform, new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -38f), new Vector2(560f, 48f));

            // Compact stat pill bar
            var statsBox = MakeCard(panel, "StatsBox", new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -96f), new Vector2(616f, 52f), ColCard, ColBorder);
            MakeText(statsBox, $"时长 {StatCalculator.FormatDuration(sim.ElapsedSeconds)}  ·  Lv.{sim.Level}  ·  元气 {sim.PlayerHp}/{sim.PlayerMaxHp}  ·  驱散 {sim.KillsAll}  ·  福气 {sim.FortuneEarned}", 19, ColInk, TextAnchor.MiddleCenter, bold: true);

            // Scrollable equipped Weapons & Passives dossier
            var content = MakeScrollArea(panel, -132f, -218f);

            var wHeader = MakeVerticalCard(content, 40f, ColRed, ColRed);
            MakeText(wHeader, $"已装备武器  ({sim.Weapons.Count}/{GameCatalog.WeaponSlots})", 20, ColGold, TextAnchor.MiddleLeft, bold: true);

            float might = sim.ComputeMightMult();
            float cdRed = sim.ComputeCooldownReduction();
            float area = sim.ComputeAreaMult();
            float atkSpd = sim.ComputeAttackSpeedMult();

            foreach (var w in sim.Weapons)
            {
                var def = GameCatalog.Weapons[w.WeaponId];
                string dispName = GameCatalog.GetWeaponDisplayName(def, sim.Hero.Id, w.Evolved);
                float baseDmg = (w.Evolved ? def.EvolvedDamage : def.BaseDamage) * (w.Evolved ? 1f : (1f + 0.12f * (w.Level - 1))) * might;
                float localCd = def.IsGunTag ? sim.Hero.LocalGunCooldownMult : 1f;
                float effCd = StatCalculator.ComputeWeaponCooldown(w.Evolved ? def.EvolvedCooldown : def.BaseCooldown, cdRed, localCd, atkSpd);
                string rangeStr = (w.Evolved ? def.EvolvedRange : def.BaseRange) > 0f
                    ? $"范围 {StatCalculator.FormatMeters((w.Evolved ? def.EvolvedRange : def.BaseRange) * area)}"
                    : $"弹速 {StatCalculator.FormatMeters((w.Evolved ? def.EvolvedSpeed : def.BaseSpeed))}/s";
                string evoName = string.IsNullOrEmpty(def.PairedPassiveId) ? "任意专属" : GameCatalog.Passives[def.PairedPassiveId].Name;
                string badge = w.Evolved ? "<color=#C9342B><b>[已进化]</b></color>" : $"<color=#0C6B62><b>L{w.Level}/{GameCatalog.MaxWeaponLevel}</b></color>";
                string desc = w.Evolved ? def.EvolvedDescription : def.Description;

                var card = MakeVerticalCard(content, 114f, ColCard, w.Evolved ? ColRed : ColGold);
                var ic = MakeImage(card, "Ic", Color.white);
                ic.sprite = _app.WorldView.LoadWeaponSpriteFallback(w.Evolved ? def.EvolvedId : w.WeaponId);
                ic.preserveAspect = true;
                SetRect(ic.rectTransform, new Vector2(0f, 0.5f), new Vector2(0f, 0.5f), new Vector2(54f, 0f), new Vector2(78f, 78f));

                var body = MakeText(card, $"<b>{dispName}</b>  {badge}\n<color=#6B574B>伤害 {Mathf.RoundToInt(baseDmg)} · 冷却 {effCd:F2}s · {rangeStr}</color>\n{desc}  <color=#6B574B>(配:{evoName})</color>", 17, ColInk, TextAnchor.MiddleLeft);
                SetRect(body.rectTransform, new Vector2(0f, 0.5f), new Vector2(1f, 0.5f), new Vector2(46f, 0f), new Vector2(-118f, 98f));
            }

            var pHeader = MakeVerticalCard(content, 40f, ColJade, ColJade);
            MakeText(pHeader, $"已装备附属技能  ({sim.Passives.Count}/{GameCatalog.PassiveSlots})", 20, Color.white, TextAnchor.MiddleLeft, bold: true);

            if (sim.Passives.Count == 0)
            {
                var emptyP = MakeVerticalCard(content, 64f, ColPanel, ColBorder);
                MakeText(emptyP, "尚未拾取附属技能，升级三选一即可装配。", 18, ColMuted, TextAnchor.MiddleCenter);
            }
            else
            {
                foreach (var p in sim.Passives)
                {
                    var def = GameCatalog.Passives[p.PassiveId];
                    var card = MakeVerticalCard(content, 96f, ColCard, p.Level >= GameCatalog.MaxPassiveLevel ? ColGold : ColBorder);
                    var ic = MakeImage(card, "Ic", Color.white);
                    ic.sprite = _app.WorldView.LoadSprite($"Art/Passives/{p.PassiveId}");
                    ic.preserveAspect = true;
                    SetRect(ic.rectTransform, new Vector2(0f, 0.5f), new Vector2(0f, 0.5f), new Vector2(48f, 0f), new Vector2(66f, 66f));

                    var body = MakeText(card, $"<b>{def.Name}</b>  <color=#0C6B62><b>L{p.Level}/{GameCatalog.MaxPassiveLevel}</b></color>\n{def.Description}\n<color=#6B574B>{def.PairedWeaponsNote}</color>", 17, ColInk, TextAnchor.MiddleLeft);
                    SetRect(body.rectTransform, new Vector2(0f, 0.5f), new Vector2(1f, 0.5f), new Vector2(44f, 0f), new Vector2(-112f, 82f));
                }
            }

            // Bottom quick toggles + primary actions
            var t1 = MakeButton(panel, data.SfxEnabled ? "音效:开" : "音效:关", 19, ColPanel, ColInk, () => { data.SfxEnabled = !data.SfxEnabled; _app.ApplySettings(); _lastOverlaySig = ""; });
            SetRect(t1.GetComponent<RectTransform>(), new Vector2(0.5f, 0f), new Vector2(0.5f, 0f), new Vector2(-200f, 166f), new Vector2(180f, 48f));
            var t2 = MakeButton(panel, data.BgmEnabled ? "配乐:开" : "配乐:关", 19, ColPanel, ColInk, () => { data.BgmEnabled = !data.BgmEnabled; _app.ApplySettings(); _lastOverlaySig = ""; });
            SetRect(t2.GetComponent<RectTransform>(), new Vector2(0.5f, 0f), new Vector2(0.5f, 0f), new Vector2(0f, 166f), new Vector2(180f, 48f));
            var t3 = MakeButton(panel, data.ReducedMotion ? "减震:开" : "减震:关", 19, ColPanel, ColInk, () => { data.ReducedMotion = !data.ReducedMotion; _app.ApplySettings(); _lastOverlaySig = ""; });
            SetRect(t3.GetComponent<RectTransform>(), new Vector2(0.5f, 0f), new Vector2(0.5f, 0f), new Vector2(200f, 166f), new Vector2(180f, 48f));

            var resume = MakeButton(panel, "继续守岁", 28, ColGold, ColInk, () => { _app.AudioEngine.PlayUiTap(); sim.SetPaused(false); _lastOverlaySig = ""; });
            SetRect(resume.GetComponent<RectTransform>(), new Vector2(0.5f, 0f), new Vector2(0.5f, 0f), new Vector2(-106f, 76f), new Vector2(340f, 68f));
            var quit = MakeButton(panel, "收工回家", 24, ColCard, ColRed, () => { _showWithdrawConfirm = true; _lastOverlaySig = ""; });
            SetRect(quit.GetComponent<RectTransform>(), new Vector2(0.5f, 0f), new Vector2(0.5f, 0f), new Vector2(190f, 76f), new Vector2(210f, 68f));
        }

        private void BuildDownPendingOverlay(RunSimulation sim)
        {
            var panel = MakeCard(_overlayRoot, "DownPanel", new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), Vector2.zero, new Vector2(560f, 420f), ColCard, ColRed);
            MakeText(panel, "元气耗尽，先歇口气吧", 32, ColRed, TextAnchor.MiddleCenter, bold: true).rectTransform.anchoredPosition = new Vector2(0f, 70f);
            MakeText(panel, $"已坚持 {StatCalculator.FormatDuration(sim.ElapsedSeconds)} · 福气 {sim.FortuneEarned}", 24, ColMuted, TextAnchor.MiddleCenter).rectTransform.anchoredPosition = new Vector2(0f, 0f);
            var ok = MakeButton(panel, "确认结束本次守岁", 28, ColRed, Color.white, () =>
            {
                _app.AudioEngine.PlaySealStamp();
                sim.ConfirmDownEnd();
                _app.SaveProfile();
                _lastOverlaySig = "";
            });
            SetRect(ok.GetComponent<RectTransform>(), new Vector2(0.5f, 0f), new Vector2(0.5f, 0f), new Vector2(0f, 76f), new Vector2(380f, 76f));
        }

        private void BuildSettlementOverlay(RunSimulation sim)
        {
            var sum = sim.BuildCurrentSummary();
            string headline = sum.Outcome == RunOutcome.Victory ? "守岁成功！" : (sum.Outcome == RunOutcome.Withdrawn ? "提前收工" : "先歇歇再战");
            Color headCol = sum.Outcome == RunOutcome.Victory ? ColRed : ColInk;

            var panel = MakeCard(_overlayRoot, "SettlePanel", new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), Vector2.zero, new Vector2(620f, 760f), ColCard, sum.Outcome == RunOutcome.Victory ? ColGold : ColBorder);
            MakeText(panel, headline, 42, headCol, TextAnchor.UpperCenter, bold: true).rectTransform.anchoredPosition = new Vector2(0f, -44f);

            string stats = $"难度：{GameCatalog.GetDifficultyLabel(sum.Mode, sum.Difficulty)}\n" +
                           $"搭档：{GameCatalog.Heroes[sum.HeroId].Name}  ·  场景：{GameCatalog.Stages[sum.StageId].Name}\n" +
                           $"时长：{StatCalculator.FormatDuration(sum.ElapsedSeconds)}  |  等级：{sum.Level}\n" +
                           $"驱散：{sum.KillsAll}  |  落袋福气：{sum.FortuneEarned}\n" +
                           $"新解锁福印：{sum.NewAchievements.Count} 枚  |  新发现图鉴：{sum.NewDiscoveries.Count} 项";
            var stTxt = MakeText(panel, stats, 24, ColInk, TextAnchor.MiddleCenter);
            SetRect(stTxt.rectTransform, new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(0f, 50f), new Vector2(540f, 260f));

            var again = MakeButton(panel, "再守一程", 30, ColGold, ColInk, () =>
            {
                _app.AudioEngine.PlaySealStamp();
                _app.StartNewRun(sum.Mode, sum.HeroId, sum.StageId, sum.Difficulty);
            });
            SetRect(again.GetComponent<RectTransform>(), new Vector2(0.5f, 0f), new Vector2(0.5f, 0f), new Vector2(0f, 152f), new Vector2(400f, 78f));

            var home = MakeButton(panel, "回首页", 26, ColPanel, ColInk, () =>
            {
                _app.AudioEngine.PlayPageFlip();
                _app.ReturnHome();
            });
            SetRect(home.GetComponent<RectTransform>(), new Vector2(0.5f, 0f), new Vector2(0.5f, 0f), new Vector2(0f, 64f), new Vector2(320f, 64f));
        }

        private void BuildShop()
        {
            var data = _app.Profile.Data;
            MakeHeader(_screenRoot, "年货铺", () => ShowScreen(AppScreen.Home));

            int ownedSum = GameCatalog.UpgradeList.Sum(u => _app.Profile.GetUpgradeLevel(u.Id));
            int maxSum = GameCatalog.UpgradeList.Sum(u => u.MaxLevel);
            var banner = MakeCard(_screenRoot, "ShopBanner", new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -148f), new Vector2(676f, 84f), ColRed, ColGold);
            var bLeft = MakeText(banner, $"<size=17>当前可用福气</size>\n<size=28><b>{StatCalculator.FormatBigNumber(data.FortuneBalance)}</b></size>", 20, ColGold, TextAnchor.MiddleLeft);
            bLeft.rectTransform.offsetMin = new Vector2(26f, 6f);
            bLeft.rectTransform.offsetMax = new Vector2(-260f, -6f);
            var bRight = MakeText(banner, $"<size=17>年货强化总进度</size>\n<size=24><b>{ownedSum} / {maxSum}</b></size>", 18, Color.white, TextAnchor.MiddleRight);
            bRight.rectTransform.offsetMin = new Vector2(280f, 6f);
            bRight.rectTransform.offsetMax = new Vector2(-26f, -6f);

            var grid = MakeGridScrollArea(_screenRoot, -206f, -20f, new Vector2(212f, 266f), new Vector2(14f, 14f), 3, out _shopScrollRect);
            foreach (var u in GameCatalog.UpgradeList)
            {
                var captured = u;
                int lv = _app.Profile.GetUpgradeLevel(u.Id);
                bool enabled = _app.Profile.IsUpgradeEnabled(u.Id);
                bool maxed = lv >= u.MaxLevel;
                int cost = maxed ? 0 : StatCalculator.UpgradeCostForNextLevel(u, lv);
                Color accent = u.Attr == AttrId.MaxHp || u.Attr == AttrId.Recovery || u.Attr == AttrId.Armor ? ColJade :
                               (u.Attr == AttrId.Revival || u.Attr == AttrId.Amount ? ColRed : Hex("#D48817"));

                var card = MakeGridCard(grid, ColCard, lv > 0 && enabled ? ColGold : ColBorder);
                var bar = MakeImage(card, "TopAccent", accent);
                bar.rectTransform.anchorMin = new Vector2(0f, 1f); bar.rectTransform.anchorMax = new Vector2(1f, 1f);
                bar.rectTransform.offsetMin = new Vector2(3f, -11f); bar.rectTransform.offsetMax = new Vector2(-3f, -3f);
                bar.raycastTarget = false;

                // Centered illustrated Shop upgrade medallion icon
                var icHalo = MakeImage(card, "IconHalo", new Color(1.00f, 0.94f, 0.78f, 0.85f));
                icHalo.sprite = _app.WorldView.CircleSprite;
                icHalo.raycastTarget = false;
                SetRect(icHalo.rectTransform, new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -56f), new Vector2(78f, 78f));

                var icImg = MakeImage(card, "Icon", Color.white);
                icImg.sprite = _app.WorldView.LoadSprite($"Art/Upgrades/{u.Id}");
                icImg.preserveAspect = true;
                icImg.raycastTarget = false;
                SetRect(icImg.rectTransform, new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -56f), new Vector2(68f, 68f));

                var title = MakeText(card, $"<b>{u.Name}</b>", 19, ColInk, TextAnchor.UpperCenter, bold: true);
                title.rectTransform.offsetMin = new Vector2(8f, 140f); title.rectTransform.offsetMax = new Vector2(-8f, -98f);

                // Centered visual level pips
                var pipTxt = MakeText(card, BuildLevelPips(lv, u.MaxLevel), 14, ColRed, TextAnchor.UpperCenter);
                pipTxt.rectTransform.offsetMin = new Vector2(8f, 118f); pipTxt.rectTransform.offsetMax = new Vector2(-8f, -124f);

                var desc = MakeText(card, u.Description, 14, ColMuted, TextAnchor.MiddleCenter);
                desc.rectTransform.offsetMin = new Vector2(10f, 58f); desc.rectTransform.offsetMax = new Vector2(-10f, -148f);

                if (lv > 0)
                {
                    var tog = MakeButton(card, enabled ? "已开" : "已关", 14, enabled ? ColJade : ColBorder, enabled ? Color.white : ColInk, () =>
                    {
                        _app.Profile.SetUpgradeEnabled(captured.Id, !enabled);
                        _app.SaveProfile();
                        _app.AudioEngine.PlayUiTap();
                        ShowScreen(AppScreen.Shop);
                    });
                    SetRect(tog.GetComponent<RectTransform>(), new Vector2(0f, 0f), new Vector2(0f, 0f), new Vector2(42f, 28f), new Vector2(64f, 40f));
                }

                bool canBuy = !maxed && data.FortuneBalance >= cost;
                var buyBtn = MakeButton(card, maxed ? "已满级" : $"福气 {cost}", lv > 0 ? 15 : 16, maxed ? ColBorder : (canBuy ? ColGold : ColPanel), ColInk, () =>
                {
                    if (_app.Profile.TryBuyUpgrade(captured.Id, out string reason))
                    {
                        _app.SaveProfile();
                        _app.AudioEngine.PlaySealStamp();
                        ShowScreen(AppScreen.Shop);
                    }
                    else EnqueueToast(reason);
                });
                if (lv > 0)
                    SetRect(buyBtn.GetComponent<RectTransform>(), new Vector2(1f, 0f), new Vector2(1f, 0f), new Vector2(-70f, 28f), new Vector2(120f, 40f));
                else
                    SetRect(buyBtn.GetComponent<RectTransform>(), new Vector2(0.5f, 0f), new Vector2(0.5f, 0f), new Vector2(0f, 28f), new Vector2(190f, 40f));
            }

            Canvas.ForceUpdateCanvases();
            LayoutRebuilder.ForceRebuildLayoutImmediate(grid);
            if (_shopScrollRect != null)
                _shopScrollRect.verticalNormalizedPosition = Mathf.Clamp01(_savedShopScrollPos);
        }

        private static string BuildLevelPips(int lv, int max)
        {
            var sb = new System.Text.StringBuilder();
            for (int i = 0; i < max; i++) sb.Append(i < lv ? "■" : "□");
            return sb.ToString();
        }

        private void BuildAchievements()
        {
            int unlocked = _app.Profile.Data.UnlockedAchievements.Count;
            MakeHeader(_screenRoot, "福印册", () => ShowScreen(AppScreen.Home));

            // Stamp progress banner
            var banner = MakeCard(_screenRoot, "AchBanner", new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -142f), new Vector2(676f, 70f), ColPanel, ColGold);
            var progTxt = MakeText(banner, $"已集福印  <b><color=#C9342B>{unlocked} / 36</color></b>  （满 36 解锁万家灯火首页）", 19, ColInk, TextAnchor.UpperCenter);
            progTxt.rectTransform.offsetMin = new Vector2(16f, 28f); progTxt.rectTransform.offsetMax = new Vector2(-16f, -6f);
            var track = MakeImage(banner, "ProgTrack", new Color(0.24f, 0.14f, 0.10f, 0.18f));
            SetRect(track.rectTransform, new Vector2(0.5f, 0f), new Vector2(0.5f, 0f), new Vector2(0f, 16f), new Vector2(600f, 12f));
            var fill = MakeImage(track.rectTransform, "Fill", ColRed);
            SetBarRatio(fill, unlocked / 36f);

            // Filter row
            var filterRow = MakeRect(_screenRoot, "Filters", new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -214f), new Vector2(680f, 48f));
            string[] keys = { "all", "start", "challenge", "build", "exploration", "completion" };
            string[] labels = { "全部", "启程", "挑战", "构筑", "探索", "满印" };
            for (int i = 0; i < keys.Length; i++)
            {
                string k = keys[i];
                var b = MakeButton(filterRow, labels[i], 18, _achFilter == k ? ColRed : ColCard, _achFilter == k ? Color.white : ColInk, () => { _achFilter = k; ShowScreen(AppScreen.Achievements); });
                SetRect(b.GetComponent<RectTransform>(), new Vector2(0f, 0.5f), new Vector2(0f, 0.5f), new Vector2(56f + i * 112f, 0f), new Vector2(104f, 42f));
            }

            var grid = MakeGridScrollArea(_screenRoot, -248f, -20f, new Vector2(212f, 198f), new Vector2(14f, 14f), 3);
            foreach (var a in GameCatalog.AchievementList)
            {
                if (_achFilter != "all" && a.Category != _achFilter) continue;
                bool has = _app.Profile.HasAchievement(a.Id);
                bool hide = a.HiddenBeforeUnlock && !has;
                var card = MakeGridCard(grid, has ? ColPanel : ColCard, has ? ColRed : ColBorder);

                var seal = MakeImage(card, "Seal", has ? ColRed : new Color(0.65f, 0.58f, 0.52f, 0.35f));
                seal.sprite = _app.WorldView.CircleSprite;
                SetRect(seal.rectTransform, new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -34f), new Vector2(46f, 46f));
                MakeText(seal.transform, has ? "印" : "未", 20, has ? ColGold : ColMuted, TextAnchor.MiddleCenter, bold: true);

                var title = MakeText(card, hide ? "<b>？？？</b>" : $"<b>{a.Name}</b>", 17, has ? ColRed : ColInk, TextAnchor.UpperCenter, bold: true);
                title.rectTransform.offsetMin = new Vector2(8f, 108f); title.rectTransform.offsetMax = new Vector2(-8f, -62f);

                var cat = MakeText(card, hide ? "隐藏福印" : a.CategoryName, 12, ColMuted, TextAnchor.UpperCenter);
                cat.rectTransform.offsetMin = new Vector2(8f, 88f); cat.rectTransform.offsetMax = new Vector2(-8f, -90f);

                var desc = MakeText(card, hide ? "按自己的节奏守岁，自会揭晓" : a.Description, 14, has ? ColInk : ColMuted, TextAnchor.MiddleCenter);
                desc.rectTransform.offsetMin = new Vector2(10f, 10f); desc.rectTransform.offsetMax = new Vector2(-10f, -112f);
            }
        }

        private void BuildCodex()
        {
            var disc = _app.Profile.Data.DiscoveredCodexIds;
            MakeHeader(_screenRoot, "百宝图", () => ShowScreen(AppScreen.Home));

            int hCnt = GameCatalog.HeroList.Count;
            int wCnt = GameCatalog.WeaponList.Count(w => disc.Contains(w.Id) || disc.Contains(w.EvolvedId));
            int pCnt = GameCatalog.PassiveList.Count(p => disc.Contains(p.Id));
            int eCnt = GameCatalog.EnemyList.Count(e => disc.Contains(e.Id));

            var tabRow = MakeRect(_screenRoot, "Tabs", new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -132f), new Vector2(680f, 54f));
            string[] keys = { "heroes", "weapons", "passives", "enemies" };
            string[] labels = { $"搭档 {hCnt}/{hCnt}", $"招式 {wCnt}/{GameCatalog.WeaponList.Count}", $"被动 {pCnt}/{GameCatalog.PassiveList.Count}", $"小热闹 {eCnt}/{GameCatalog.EnemyList.Count}" };
            for (int i = 0; i < keys.Length; i++)
            {
                string k = keys[i];
                var b = MakeButton(tabRow, labels[i], 17, _codexTab == k ? ColRed : ColCard, _codexTab == k ? Color.white : ColInk, () => { _codexTab = k; ShowScreen(AppScreen.Codex); });
                SetRect(b.GetComponent<RectTransform>(), new Vector2(0f, 0.5f), new Vector2(0f, 0.5f), new Vector2(85f + i * 170f, 0f), new Vector2(160f, 46f));
            }

            var grid = MakeGridScrollArea(_screenRoot, -172f, -20f, new Vector2(210f, 224f), new Vector2(16f, 16f), 3);
            if (_codexTab == "heroes")
                foreach (var h in GameCatalog.HeroList)
                    AddCodexTile(grid, h.Name, h.TraitName, $"{h.TraitName} · {h.TraitSummary}\n\n{h.Description}\n\n{h.PoolSummary}", h.Id == "C01" ? "Art/Heroes/C01_idle" : $"Art/Heroes/{h.Id}", true);
            else if (_codexTab == "weapons")
                foreach (var w in GameCatalog.WeaponList)
                {
                    string pair = string.IsNullOrEmpty(w.PairedPassiveId) ? "任意剪春专属" : GameCatalog.Passives[w.PairedPassiveId].Name;
                    string detail = $"{w.Description}\n\n基础伤害 {w.BaseDamage} · 冷却 {w.BaseCooldown:F2}s\n进化形态：<b>{w.EvolvedName}</b>（配:{pair}）\n{w.EvolvedDescription}";
                    AddCodexTile(grid, w.Name, $"→ {w.EvolvedName}", detail, $"Art/Weapons/{w.Id}", disc.Contains(w.Id) || disc.Contains(w.EvolvedId));
                }
            else if (_codexTab == "passives")
                foreach (var p in GameCatalog.PassiveList)
                    AddCodexTile(grid, p.Name, p.IsExclusiveC05 ? "剪春专属" : "通用被动", $"{p.Description}\n\n{p.PairedWeaponsNote}", $"Art/Passives/{p.Id}", disc.Contains(p.Id));
            else
                foreach (var e in GameCatalog.EnemyList)
                    AddCodexTile(grid, e.Name, e.Group == 4 ? "压轴大咖" : (e.Group == 3 ? "精英" : "小热闹"), $"{e.Description}\n\n基础元气 {e.BaseHp} · 移速 {StatCalculator.FormatMeters(e.BaseSpeed)}/s", $"Art/Enemies/{e.Id}", disc.Contains(e.Id));
        }

        private void AddCodexTile(RectTransform grid, string title, string sub, string fullDetail, string artPath, bool discovered)
        {
            var card = MakeGridCard(grid, discovered ? ColCard : ColPanel, discovered ? ColBorder : ColMuted);
            var ped = MakeImage(card, "Ped", discovered ? new Color(1f, 0.94f, 0.78f, 0.75f) : new Color(0.5f, 0.45f, 0.4f, 0.16f));
            ped.sprite = _app.WorldView.CircleSprite;
            SetRect(ped.rectTransform, new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -78f), new Vector2(118f, 118f));

            var img = MakeImage(card, "Icon", discovered ? Color.white : new Color(0.25f, 0.20f, 0.18f, 0.35f));
            img.sprite = _app.WorldView.LoadSprite(artPath);
            img.preserveAspect = true;
            SetRect(img.rectTransform, new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -78f), new Vector2(106f, 106f));

            var t1 = MakeText(card, discovered ? $"<b>{title}</b>" : "<b>未相遇</b>", 19, discovered ? ColInk : ColMuted, TextAnchor.LowerCenter, bold: true);
            t1.rectTransform.offsetMin = new Vector2(6f, 40f); t1.rectTransform.offsetMax = new Vector2(-6f, -140f);
            var t2 = MakeText(card, discovered ? sub : "局内遇见解锁", 14, ColMuted, TextAnchor.LowerCenter);
            t2.rectTransform.offsetMin = new Vector2(6f, 16f); t2.rectTransform.offsetMax = new Vector2(-6f, -172f);

            if (discovered)
            {
                var btn = card.gameObject.AddComponent<Button>();
                btn.targetGraphic = card.GetComponent<Image>();
                btn.onClick.AddListener(() => { _app.AudioEngine.PlayUiTap(); ShowCodexDetailModal(title, fullDetail, artPath); });
            }
        }

        private void ShowCodexDetailModal(string title, string detail, string artPath)
        {
            ClearChildren(_codexModalRoot);
            var mask = MakeImage(_codexModalRoot, "Mask", ColDarkMask);
            Stretch(mask.rectTransform);
            var panel = MakeCard(_codexModalRoot, "DetailPanel", new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), Vector2.zero, new Vector2(560f, 620f), ColCard, ColGold);
            var ic = MakeImage(panel, "Icon", Color.white);
            ic.sprite = _app.WorldView.LoadSprite(artPath);
            ic.preserveAspect = true;
            SetRect(ic.rectTransform, new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -120f), new Vector2(160f, 160f));
            var h = MakeText(panel, title, 32, ColRed, TextAnchor.UpperCenter, bold: true);
            SetRect(h.rectTransform, new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -242f), new Vector2(480f, 52f));
            var b = MakeText(panel, detail, 21, ColInk, TextAnchor.MiddleCenter);
            SetRect(b.rectTransform, new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(0f, -68f), new Vector2(480f, 220f));
            var ok = MakeButton(panel, "收起", 26, ColGold, ColInk, () => { _app.AudioEngine.PlayUiTap(); ClearChildren(_codexModalRoot); });
            SetRect(ok.GetComponent<RectTransform>(), new Vector2(0.5f, 0f), new Vector2(0.5f, 0f), new Vector2(0f, 54f), new Vector2(280f, 62f));
        }

        private void BuildRecords()
        {
            var runs = _app.Profile.Data.RecentRuns;
            MakeHeader(_screenRoot, "战绩帖", () => ShowScreen(AppScreen.Home));

            // 2x2 Career Dashboard KPI tiles
            int totalRuns = runs.Count;
            float bestSec = runs.Count > 0 ? runs.Max(r => r.ElapsedSeconds) : 0f;
            long totalKills = runs.Sum(r => (long)r.Kills);
            long totalFortune = _app.Profile.Data.TotalFortuneEarned;

            string[] kpiLabels = { "累计场次", "最长守岁", "累计驱散", "累计福气" };
            string[] kpiVals = { $"{totalRuns} 局", StatCalculator.FormatDuration(bestSec), StatCalculator.FormatBigNumber(totalKills), StatCalculator.FormatBigNumber(totalFortune) };
            Color[] kpiCols = { ColRed, ColJade, Hex("#D48817"), Hex("#7B4B3A") };
            for (int i = 0; i < 4; i++)
            {
                int col = i % 2, row = i / 2;
                float x = col == 0 ? -170f : 170f;
                float y = -152f - row * 94f;
                var tile = MakeCard(_screenRoot, $"Kpi_{i}", new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(x, y), new Vector2(326f, 82f), ColCard, kpiCols[i]);
                var lb = MakeText(tile, kpiLabels[i], 16, ColMuted, TextAnchor.UpperLeft);
                lb.rectTransform.offsetMin = new Vector2(18f, 44f); lb.rectTransform.offsetMax = new Vector2(-18f, -10f);
                var vl = MakeText(tile, $"<b>{kpiVals[i]}</b>", 28, kpiCols[i], TextAnchor.LowerLeft, bold: true);
                vl.rectTransform.offsetMin = new Vector2(18f, 10f); vl.rectTransform.offsetMax = new Vector2(-18f, -32f);
            }

            var filterRow = MakeRect(_screenRoot, "RecFilters", new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -326f), new Vector2(640f, 48f));
            string[] keys = { "all", "std", "end" };
            string[] labels = { "全部", "守岁局", "无尽守岁" };
            for (int i = 0; i < 3; i++)
            {
                string k = keys[i];
                var b = MakeButton(filterRow, labels[i], 20, _recordFilter == k ? ColRed : ColCard, _recordFilter == k ? Color.white : ColInk, () => { _recordFilter = k; ShowScreen(AppScreen.Records); });
                SetRect(b.GetComponent<RectTransform>(), new Vector2(0f, 0.5f), new Vector2(0f, 0.5f), new Vector2(106f + i * 214f, 0f), new Vector2(198f, 42f));
            }

            var content = MakeScrollArea(_screenRoot, -358f, -20f);
            int shown = 0;
            foreach (var r in runs)
            {
                if (_recordFilter == "std" && r.Mode != 0) continue;
                if (_recordFilter == "end" && r.Mode != 1) continue;
                shown++;
                string modeName = GameCatalog.GetDifficultyLabel((GameMode)r.Mode, r.Difficulty > 0 ? r.Difficulty : 1);
                bool win = r.Outcome == (int)RunOutcome.Victory;
                bool wd = r.Outcome == (int)RunOutcome.Withdrawn;
                string sealTxt = win ? "胜" : (wd ? "收" : "败");
                Color sealCol = win ? ColGold : (wd ? ColJade : ColMuted);
                string hName = GameCatalog.Heroes.TryGetValue(r.HeroId, out var h) ? h.Name : r.HeroId;
                string sName = GameCatalog.Stages.TryGetValue(r.StageId, out var s) ? s.Name : r.StageId;

                var card = MakeVerticalCard(content, 102f, ColCard, win ? ColGold : ColBorder);
                var hIc = MakeImage(card, "HeroIc", Color.white);
                hIc.sprite = _app.WorldView.LoadSprite(r.HeroId == "C01" ? "Art/Heroes/C01_idle" : $"Art/Heroes/{r.HeroId}");
                hIc.preserveAspect = true;
                SetRect(hIc.rectTransform, new Vector2(0f, 0.5f), new Vector2(0f, 0.5f), new Vector2(52f, 0f), new Vector2(72f, 72f));

                var txt = MakeText(card, $"<b>{modeName} · {hName}</b>  <color=#6B574B>{sName}</color>\n时长 {StatCalculator.FormatDuration(r.ElapsedSeconds)}  ·  驱散 {r.Kills}  ·  福气 {r.Fortune}", 19, ColInk, TextAnchor.MiddleLeft);
                SetRect(txt.rectTransform, new Vector2(0f, 0.5f), new Vector2(1f, 0.5f), new Vector2(8f, 0f), new Vector2(-190f, 80f));

                var seal = MakeImage(card, "Seal", sealCol);
                seal.sprite = _app.WorldView.CircleSprite;
                SetRect(seal.rectTransform, new Vector2(1f, 0.5f), new Vector2(1f, 0.5f), new Vector2(-46f, 0f), new Vector2(52f, 52f));
                MakeText(seal.transform, sealTxt, 22, win ? ColRed : Color.white, TextAnchor.MiddleCenter, bold: true);
            }
            if (shown == 0)
            {
                var card = MakeVerticalCard(content, 110f, ColPanel, ColBorder);
                MakeText(card, "还没有战绩，快去守一局吧！", 23, ColMuted, TextAnchor.MiddleCenter);
            }
        }

        private void BuildSettings()
        {
            var data = _app.Profile.Data;
            MakeHeader(_screenRoot, "设置", () => ShowScreen(AppScreen.Home));
            var content = MakeScrollArea(_screenRoot, -110f, -20f);

            AddToggleRow(content, "音效", data.SfxEnabled, v => { data.SfxEnabled = v; _app.ApplySettings(); ShowScreen(AppScreen.Settings); });
            AddToggleRow(content, "配乐", data.BgmEnabled, v => { data.BgmEnabled = v; _app.ApplySettings(); ShowScreen(AppScreen.Settings); });
            AddToggleRow(content, "震动反馈", data.HapticsEnabled, v => { data.HapticsEnabled = v; _app.ApplySettings(); ShowScreen(AppScreen.Settings); });
            AddToggleRow(content, "减少晃动", data.ReducedMotion, v => { data.ReducedMotion = v; _app.ApplySettings(); ShowScreen(AppScreen.Settings); });

            string[] qNames = { "高", "中", "低" };
            var qc = MakeVerticalCard(content, 92f, ColCard, ColBorder);
            MakeText(qc, "画质档位", 24, ColInk, TextAnchor.MiddleLeft);
            var qb = MakeButton(qc, qNames[Mathf.Clamp(data.QualityTier, 0, 2)], 22, ColGold, ColInk, () =>
            {
                data.QualityTier = (data.QualityTier + 1) % 3;
                _app.ApplySettings();
                ShowScreen(AppScreen.Settings);
            });
            SetRect(qb.GetComponent<RectTransform>(), new Vector2(1f, 0.5f), new Vector2(1f, 0.5f), new Vector2(-100f, 0f), new Vector2(150f, 52f));

            var note = MakeVerticalCard(content, 110f, ColPanel, ColBorder);
            MakeText(note, "离线单机 · 无广告 · 进度保存在本机浏览器/设备。\n音效与配乐为本地实时合成。", 20, ColMuted, TextAnchor.MiddleCenter);
        }

        private void BuildHelp()
        {
            MakeHeader(_screenRoot, "玩法小抄", () => ShowScreen(AppScreen.Home));
            var content = MakeScrollArea(_screenRoot, -110f, -20f);
            string[] tips =
            {
                "1. 单指按住屏幕拖动走位（网页端也支持 WASD / 方向键），招式全自动释放。",
                "2. 「守岁局」坚持 15:00 即胜利；「无尽守岁」没有终点，尽情挑战极限！",
                "3. 拾取喜气升级三选一，可「换一换」「先跳过（返 25% 喜气）」「请走开」。",
                "4. 武器升到 6 级 + 对应被动 4 级，捡到「花灯宝匣」就会亮灯进化！",
                "5. 年货匣自动升一件已持有的装备，满编后自动补偿福气。",
                "6. 场外出现宝匣时，屏幕边缘会出现箭头和实时距离提示。",
                "7. 年货铺购买的永久强化可随时单项「启用 / 已关闭」，方便挑战纯手打！"
            };
            foreach (var tip in tips)
            {
                var card = MakeVerticalCard(content, 92f, ColCard, ColBorder);
                MakeText(card, tip, 21, ColInk, TextAnchor.MiddleLeft);
            }
        }

        #endregion

        #region Joystick & Helpers

        private void OnJoyDown(BaseEventData bed)
        {
            var ped = bed as PointerEventData;
            if (ped == null || _app.ActiveRun == null || _app.ActiveRun.Phase != RunPhase.Active) return;
            _joyDragging = true;
            RectTransformUtility.ScreenPointToLocalPointInRectangle(_screenRoot, ped.position, null, out _joyCenter);
            _joyCurrent = _joyCenter;
            _joyRingRt.anchoredPosition = _joyCenter;
            _joyDotRt.anchoredPosition = Vector2.zero;
            _joyRingRt.gameObject.SetActive(true);
            if (_hintLabel != null && !_app.Profile.Data.TutorialCompleted)
            {
                _app.Profile.Data.TutorialCompleted = true;
                _app.SaveProfile();
                _hintLabel.SetActive(false);
            }
        }

        private void OnJoyDrag(BaseEventData bed)
        {
            var ped = bed as PointerEventData;
            if (!_joyDragging || ped == null) return;
            RectTransformUtility.ScreenPointToLocalPointInRectangle(_screenRoot, ped.position, null, out _joyCurrent);
            Vector2 delta = _joyCurrent - _joyCenter;
            if (delta.magnitude > JoyMaxRadiusPx) delta = delta.normalized * JoyMaxRadiusPx;
            _joyDotRt.anchoredPosition = delta;
            if (_joyArrowRt != null)
            {
                bool show = delta.magnitude >= JoyDeadzonePx;
                _joyArrowRt.gameObject.SetActive(show);
                if (show)
                {
                    Vector2 dir = delta.normalized;
                    _joyArrowRt.anchoredPosition = dir * 68f;
                    float ang = Mathf.Atan2(dir.y, dir.x) * Mathf.Rad2Deg - 90f;
                    _joyArrowRt.localRotation = Quaternion.Euler(0f, 0f, ang + 45f);
                }
            }
        }

        private void OnJoyUp(BaseEventData bed)
        {
            _joyDragging = false;
            if (_joyRingRt != null) _joyRingRt.gameObject.SetActive(false);
            if (_joyArrowRt != null) _joyArrowRt.gameObject.SetActive(false);
        }

        private void ToggleDebugPanel()
        {
            _debugOpen = !_debugOpen;
            if (_debugOpen)
            {
                if (_debugTab < 0)
                    _debugTab = ActiveScreen == AppScreen.Battle ? 0 : 1;
                BuildDebugDrawer();
            }
            else ClearChildren(_debugRoot);
        }

        private void BuildDebugDrawer()
        {
            ClearChildren(_debugRoot);
            var cfg = _app.WorldView.DebugCfg;

            var drawer = MakeCard(_debugRoot, "DebugDrawer", new Vector2(1f, 0.5f), new Vector2(1f, 0.5f), new Vector2(-226f, -8f), new Vector2(436f, 780f), new Color(0.08f, 0.11f, 0.20f, 0.95f), ColGold);

            // Header
            var hdr = MakeText(drawer, "开发调试台  (F9)", 20, ColGold, TextAnchor.UpperLeft, bold: true);
            hdr.rectTransform.offsetMin = new Vector2(16f, 730f); hdr.rectTransform.offsetMax = new Vector2(-68f, -12f);

            var closeTop = MakeButton(drawer, "×", 24, ColRed, Color.white, () => ToggleDebugPanel());
            SetRect(closeTop.GetComponent<RectTransform>(), new Vector2(1f, 1f), new Vector2(1f, 1f), new Vector2(-32f, -28f), new Vector2(42f, 34f));

            // 3-Tab Bar
            string[] tabLabels = { "局内调试", "账号与图鉴", "镜头与参数" };
            for (int i = 0; i < 3; i++)
            {
                int cap = i;
                bool active = _debugTab == i;
                var tb = MakeButton(drawer, tabLabels[i], 15, active ? ColGold : new Color(0.16f, 0.20f, 0.30f, 1f), active ? ColInk : new Color(0.84f, 0.88f, 0.94f, 1f), () =>
                {
                    _app.AudioEngine.PlayUiTap();
                    _debugTab = cap;
                    BuildDebugDrawer();
                });
                SetRect(tb.GetComponent<RectTransform>(), new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(-134f + i * 134f, -74f), new Vector2(128f, 38f));
            }

            // Tab body container
            var body = MakeRect(drawer, "DebugBody", new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(0f, -46f), new Vector2(404f, 654f));
            _debugFortuneTxt = null;
            _debugJsonField = null;

            bool inActiveBattle = _app.ActiveRun != null && _app.ActiveRun.Phase == RunPhase.Active;

            if (_debugTab == 0)
            {
                // Status Banner
                string statusTxt = inActiveBattle
                    ? $"● 战斗进行中  ·  场上敌人 {_app.ActiveRun.Enemies.Count}/{GameCatalog.EnemyCap}"
                    : "○ 当前不在战斗局内（请先开始守岁局）";
                Color stCol = inActiveBattle ? new Color(0.12f, 0.28f, 0.24f, 0.95f) : new Color(0.18f, 0.20f, 0.26f, 0.95f);
                var statusBox = MakeCard(body, "StatusBanner", new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -30f), new Vector2(400f, 44f), stCol, inActiveBattle ? ColJade : ColBorder);
                var stTxt = MakeText(statusBox, statusTxt, 14, inActiveBattle ? new Color(0.72f, 1f, 0.88f, 1f) : new Color(0.80f, 0.82f, 0.88f, 1f), TextAnchor.MiddleCenter, bold: true);
                stTxt.rectTransform.offsetMin = new Vector2(8f, 4f); stTxt.rectTransform.offsetMax = new Vector2(-8f, -4f);

                // Section: Frame Control
                var ctrlCard = MakeCard(body, "FrameCtrlCard", new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -138f), new Vector2(400f, 142f), new Color(0.11f, 0.14f, 0.24f, 0.96f), ColBorder);
                var ctrlHdr = MakeText(ctrlCard, "画面控制", 16, ColGold, TextAnchor.UpperLeft, bold: true);
                ctrlHdr.rectTransform.offsetMin = new Vector2(14f, 102f); ctrlHdr.rectTransform.offsetMax = new Vector2(-14f, -10f);

                var freezeBtn = MakeButton(ctrlCard,
                    _app.DebugFreeze ? "▶ 恢复实时运行" : "⏸ 原地冻结画面",
                    17,
                    _app.DebugFreeze ? ColRed : ColJade,
                    Color.white,
                    () =>
                    {
                        _app.DebugFreeze = !_app.DebugFreeze;
                        _app.AudioEngine.PlayUiTap();
                        EnqueueToast(_app.DebugFreeze ? "已原地冻结画面，可切换「镜头与参数」微调视角" : "已恢复实时运行");
                        BuildDebugDrawer();
                    });
                SetRect(freezeBtn.GetComponent<RectTransform>(), new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -72f), new Vector2(368f, 46f));

                var hint = MakeText(ctrlCard, "冻结后不弹暂停框，可切至「镜头与参数」自由拖动视角并复制 JSON", 12, new Color(0.76f, 0.80f, 0.88f, 1f), TextAnchor.LowerCenter);
                hint.rectTransform.offsetMin = new Vector2(12f, 10f); hint.rectTransform.offsetMax = new Vector2(-12f, -102f);

                // Section: Battle Tests
                var testCard = MakeCard(body, "BattleTestCard", new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -296f), new Vector2(400f, 142f), new Color(0.11f, 0.14f, 0.24f, 0.96f), ColBorder);
                var tHdr = MakeText(testCard, "战斗测试", 16, ColGold, TextAnchor.UpperLeft, bold: true);
                tHdr.rectTransform.offsetMin = new Vector2(14f, 102f); tHdr.rectTransform.offsetMax = new Vector2(-14f, -10f);

                var spawnWaveBtn = MakeButton(testCard,
                    "招一大波怪 (+24)",
                    15,
                    inActiveBattle ? ColRed : new Color(0.28f, 0.31f, 0.38f, 1f),
                    inActiveBattle ? Color.white : new Color(0.72f, 0.74f, 0.78f, 1f),
                    () =>
                    {
                        if (_app.ActiveRun == null || _app.ActiveRun.Phase != RunPhase.Active)
                        {
                            EnqueueToast("请先进入战斗再召唤怪物");
                            return;
                        }
                        int spawned = _app.ActiveRun.TriggerDebugSpawnWave(24);
                        _app.AudioEngine.PlaySfx("warn", 0.55f, 1f, 0.15f);
                        EnqueueToast(spawned > 0 ? $"已召唤 +{spawned} 只怪物来袭！" : $"场上怪物已达上限 ({GameCatalog.EnemyCap})");
                        BuildDebugDrawer();
                    });
                SetRect(spawnWaveBtn.GetComponent<RectTransform>(), new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(-95f, -84f), new Vector2(178f, 50f));

                var testChestBtn = MakeButton(testCard,
                    "测试年货宝匣",
                    15,
                    inActiveBattle ? ColGold : new Color(0.28f, 0.31f, 0.38f, 1f),
                    inActiveBattle ? ColInk : new Color(0.72f, 0.74f, 0.78f, 1f),
                    () =>
                    {
                        if (_app.ActiveRun == null || _app.ActiveRun.Phase != RunPhase.Active)
                        {
                            EnqueueToast("请先进入战斗再测试开匣");
                            return;
                        }
                        _app.DebugFreeze = false;
                        _app.ActiveRun.TriggerDebugChest01();
                        _lastOverlaySig = "";
                        _debugOpen = false;
                        ClearChildren(_debugRoot);
                    });
                SetRect(testChestBtn.GetComponent<RectTransform>(), new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(95f, -84f), new Vector2(178f, 50f));

                // Quick link to VFX Gallery
                var linkCard = MakeCard(body, "VfxQuickCard", new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -430f), new Vector2(400f, 94f), new Color(0.14f, 0.12f, 0.10f, 0.94f), ColGold);
                var quickBtn = MakeButton(linkCard, "打开「特效图鉴」 →", 17, ColGold, ColInk, () =>
                {
                    _app.AudioEngine.PlayPageFlip();
                    _vfxReturnScreen = ActiveScreen == AppScreen.Battle ? AppScreen.Battle : ActiveScreen;
                    _debugOpen = false;
                    ClearChildren(_debugRoot);
                    ShowScreen(AppScreen.VfxGallery);
                });
                SetRect(quickBtn.GetComponent<RectTransform>(), new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), Vector2.zero, new Vector2(364f, 52f));
            }
            else if (_debugTab == 1)
            {
                // Section: VFX Gallery
                var vfxCard = MakeCard(body, "VfxCard", new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -80f), new Vector2(400f, 146f), new Color(0.14f, 0.12f, 0.10f, 0.94f), ColGold);
                var vHdr = MakeText(vfxCard, "特效与动画图鉴", 16, ColGold, TextAnchor.UpperLeft, bold: true);
                vHdr.rectTransform.offsetMin = new Vector2(14f, 108f); vHdr.rectTransform.offsetMax = new Vector2(-14f, -10f);

                var vfxBtn = MakeButton(vfxCard, "打开「特效图鉴」", 18, ColGold, ColInk, () =>
                {
                    _app.AudioEngine.PlayPageFlip();
                    _vfxReturnScreen = ActiveScreen == AppScreen.Battle ? AppScreen.Battle : ActiveScreen;
                    _debugOpen = false;
                    ClearChildren(_debugRoot);
                    ShowScreen(AppScreen.VfxGallery);
                });
                SetRect(vfxBtn.GetComponent<RectTransform>(), new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -74f), new Vector2(368f, 48f));

                var vSub = MakeText(vfxCard, "查看 6 搭档 / 14 小热闹 / 17 武器基础与进化特效", 12, new Color(0.92f, 0.88f, 0.76f, 1f), TextAnchor.LowerCenter);
                vSub.rectTransform.offsetMin = new Vector2(12f, 12f); vSub.rectTransform.offsetMax = new Vector2(-12f, -104f);

                // Section: Dev Gold / Fortune
                var goldBox = MakeCard(body, "GoldBox", new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -242f), new Vector2(400f, 136f), new Color(0.11f, 0.14f, 0.24f, 0.96f), ColBorder);
                var gHdr = MakeText(goldBox, "开发福气（金币）", 16, ColGold, TextAnchor.UpperLeft, bold: true);
                gHdr.rectTransform.offsetMin = new Vector2(14f, 96f); gHdr.rectTransform.offsetMax = new Vector2(-14f, -10f);

                _debugFortuneTxt = MakeText(goldBox, $"当前余额：{StatCalculator.FormatBigNumber(_app.Profile.Data.FortuneBalance)}", 15, new Color(1f, 0.92f, 0.68f, 1f), TextAnchor.MiddleLeft, bold: true);
                _debugFortuneTxt.rectTransform.offsetMin = new Vector2(14f, 56f); _debugFortuneTxt.rectTransform.offsetMax = new Vector2(-14f, -40f);

                int[] deltas = { 100, 1000, 10000, 0 };
                string[] dLabels = { "+100", "+1000", "+10000", "清零" };
                for (int i = 0; i < 4; i++)
                {
                    int d = deltas[i];
                    Color bCol = d == 0 ? ColRed : new Color(0.28f, 0.24f, 0.14f, 1f);
                    Color tCol = d == 0 ? Color.white : ColGold;
                    var gb = MakeButton(goldBox, dLabels[i], 14, bCol, tCol, () => ApplyDevFortune(d));
                    SetRect(gb.GetComponent<RectTransform>(), new Vector2(0f, 0f), new Vector2(0f, 0f), new Vector2(56f + i * 96f, 29f), new Vector2(86f, 34f));
                }

                // Section: Unlock Progression
                var progCard = MakeCard(body, "UnlockCard", new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -394f), new Vector2(400f, 130f), new Color(0.11f, 0.14f, 0.24f, 0.96f), ColBorder);
                var pHdr = MakeText(progCard, "全局进度解锁", 16, ColGold, TextAnchor.UpperLeft, bold: true);
                pHdr.rectTransform.offsetMin = new Vector2(14f, 90f); pHdr.rectTransform.offsetMax = new Vector2(-14f, -10f);

                var unlockAllBtn = MakeButton(progCard, "一键解锁全场景难度 I–V 与无尽模式", 15, ColJade, Color.white, () =>
                {
                    _app.Profile.UnlockAllStagesAndDifficultiesDev();
                    _app.SaveProfile();
                    _app.AudioEngine.PlaySealStamp();
                    EnqueueToast("已解锁全部场景难度 I–V 与无尽守岁！");
                    if (ActiveScreen == AppScreen.Prepare || ActiveScreen == AppScreen.Home)
                        ShowScreen(ActiveScreen);
                });
                SetRect(unlockAllBtn.GetComponent<RectTransform>(), new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -80f), new Vector2(368f, 48f));
            }
            else
            {
                // Tab 2: Camera & Diorama Sliders (Scrollable) + JSON Copy
                var topStrip = MakeRect(body, "CamTopStrip", new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -22f), new Vector2(400f, 36f));
                var qFreeze = MakeButton(topStrip, _app.DebugFreeze ? "▶ 恢复画面" : "⏸ 冻结画面", 14, _app.DebugFreeze ? ColRed : (inActiveBattle ? ColJade : new Color(0.28f, 0.31f, 0.38f, 1f)), Color.white, () =>
                {
                    _app.DebugFreeze = !_app.DebugFreeze;
                    _app.AudioEngine.PlayUiTap();
                    BuildDebugDrawer();
                });
                SetRect(qFreeze.GetComponent<RectTransform>(), new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(-102f, 0f), new Vector2(190f, 34f));

                var resetBtn = MakeButton(topStrip, "重置默认参数", 14, ColPanel, ColInk, () =>
                {
                    _app.WorldView.DebugCfg.ResetDefaults();
                    _app.WorldView.ApplyDebugConfig();
                    _app.AudioEngine.PlayUiTap();
                    BuildDebugDrawer();
                });
                SetRect(resetBtn.GetComponent<RectTransform>(), new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(102f, 0f), new Vector2(190f, 34f));

                // Scrollable slider area
                var svGo = new GameObject("CamScroll");
                svGo.transform.SetParent(body, false);
                var svRt = svGo.AddComponent<RectTransform>();
                svRt.anchorMin = new Vector2(0f, 0f);
                svRt.anchorMax = new Vector2(1f, 1f);
                svRt.offsetMin = new Vector2(2f, 186f);
                svRt.offsetMax = new Vector2(-2f, -48f);
                svGo.AddComponent<Image>().color = new Color(0.05f, 0.08f, 0.14f, 0.55f);
                var sr = svGo.AddComponent<ScrollRect>();
                sr.horizontal = false;
                sr.scrollSensitivity = 32f;

                var vpGo = new GameObject("Viewport");
                vpGo.transform.SetParent(svGo.transform, false);
                var vpRt = vpGo.AddComponent<RectTransform>();
                Stretch(vpRt);
                vpGo.AddComponent<RectMask2D>();
                sr.viewport = vpRt;

                var contentGo = new GameObject("Content");
                contentGo.transform.SetParent(vpGo.transform, false);
                var contentRt = contentGo.AddComponent<RectTransform>();
                contentRt.anchorMin = new Vector2(0f, 1f);
                contentRt.anchorMax = new Vector2(1f, 1f);
                contentRt.pivot = new Vector2(0.5f, 1f);
                contentRt.anchoredPosition = Vector2.zero;
                contentRt.sizeDelta = new Vector2(0f, 470f);
                sr.content = contentRt;

                float y = -18f;
                var grp1 = MakeText(contentRt, "— 镜头视角 —", 14, ColGold, TextAnchor.UpperLeft, bold: true);
                SetRect(grp1.rectTransform, new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, y), new Vector2(380f, 24f));
                y -= 30f;
                AddDebugRow(contentRt, "镜头俯角 °", cfg.cameraTiltDeg, 15f, 75f, 1f, "F0", ref y, v => cfg.cameraTiltDeg = v);
                AddDebugRow(contentRt, "相机距离 m", cfg.cameraDistanceM, 12f, 65f, 1f, "F1", ref y, v => cfg.cameraDistanceM = v);
                AddDebugRow(contentRt, "视野 FOV °", cfg.cameraFov, 18f, 55f, 1f, "F0", ref y, v => cfg.cameraFov = v);
                AddDebugRow(contentRt, "前后偏置 m", cfg.cameraOffsetZM, -4f, 4f, 0.2f, "F1", ref y, v => cfg.cameraOffsetZM = v);

                y -= 8f;
                var grp2 = MakeText(contentRt, "— 画面与缩放 —", 14, ColGold, TextAnchor.UpperLeft, bold: true);
                SetRect(grp2.rectTransform, new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, y), new Vector2(380f, 24f));
                y -= 30f;
                AddDebugRow(contentRt, "景深模糊", cfg.tiltShiftBlur, 0f, 0.020f, 0.001f, "F4", ref y, v => cfg.tiltShiftBlur = v);
                AddDebugRow(contentRt, "清晰带宽", cfg.tiltShiftFocusBand, 0.05f, 0.40f, 0.01f, "F2", ref y, v => cfg.tiltShiftFocusBand = v);
                AddDebugRow(contentRt, "人物缩放", cfg.heroScale, 0.5f, 1.6f, 0.05f, "F2", ref y, v => cfg.heroScale = v);
                AddDebugRow(contentRt, "怪物缩放", cfg.enemyScale, 0.5f, 1.6f, 0.05f, "F2", ref y, v => cfg.enemyScale = v);
                AddDebugRow(contentRt, "景物缩放", cfg.propScale, 0.5f, 1.6f, 0.05f, "F2", ref y, v => cfg.propScale = v);
                AddDebugRow(contentRt, "月光亮度", cfg.lightIntensity, 0.4f, 1.8f, 0.05f, "F2", ref y, v => cfg.lightIntensity = v);
                contentRt.sizeDelta = new Vector2(0f, Mathf.Abs(y) + 28f);

                // Bottom compact read-only JSON preview + Copy Button
                var jsonBg = MakeCard(body, "JsonBox", new Vector2(0.5f, 0f), new Vector2(0.5f, 0f), new Vector2(0f, 114f), new Vector2(400f, 118f), new Color(0.04f, 0.06f, 0.12f, 0.96f), ColBorder);
                var inp = jsonBg.gameObject.AddComponent<InputField>();
                var inpTxt = MakeText(jsonBg, cfg.ToJson(), 12, new Color(0.68f, 0.94f, 0.78f, 1f), TextAnchor.UpperLeft);
                inpTxt.rectTransform.offsetMin = new Vector2(8f, 6f); inpTxt.rectTransform.offsetMax = new Vector2(-8f, -6f);
                inp.textComponent = inpTxt;
                inp.lineType = InputField.LineType.MultiLineNewline;
                inp.readOnly = true;
                inp.text = cfg.ToJson();
                _debugJsonField = inp;

                var copyBtn = MakeButton(body, "复制镜头参数 JSON", 18, ColGold, ColInk, () =>
                {
                    string json = _app.WorldView.DebugCfg.ToJson();
                    GUIUtility.systemCopyBuffer = json;
#if UNITY_WEBGL && !UNITY_EDITOR
                    try { CopyTextToClipboard(json); } catch { }
#endif
                    _app.AudioEngine.PlaySealStamp();
                    EnqueueToast("已复制镜头参数 JSON 到剪贴板！");
                });
                SetRect(copyBtn.GetComponent<RectTransform>(), new Vector2(0.5f, 0f), new Vector2(0.5f, 0f), new Vector2(0f, 26f), new Vector2(400f, 44f));
            }
        }

        private void ApplyDevFortune(int delta)
        {
            if (delta == 0)
            {
                _app.Profile.SetFortuneBalanceDev(0);
                EnqueueToast("已将福气(金币)清零");
            }
            else
            {
                _app.Profile.CreditFortuneImmediate(delta);
                EnqueueToast($"开发调试：福气 +{delta}");
            }
            _app.SaveProfile();
            _app.AudioEngine.PlaySfx("fortune", 0.45f, 1f, 0.05f);
            if (_debugFortuneTxt != null)
                _debugFortuneTxt.text = $"当前余额：{StatCalculator.FormatBigNumber(_app.Profile.Data.FortuneBalance)}";
            if (ActiveScreen == AppScreen.Home || ActiveScreen == AppScreen.Shop)
                ShowScreen(ActiveScreen);
        }

        private void AddDebugRow(RectTransform parent, string label, float initialVal, float min, float max, float step, string fmt, ref float y, Action<float> setter)
        {
            var row = MakeRect(parent, $"Dbg_{label}", new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, y), new Vector2(394f, 40f));
            var lbl = MakeText(row, label, 15, new Color(0.90f, 0.93f, 0.98f, 1f), TextAnchor.MiddleLeft);
            lbl.rectTransform.offsetMin = new Vector2(4f, 0f); lbl.rectTransform.offsetMax = new Vector2(-254f, 0f);

            var valTxt = MakeText(row, initialVal.ToString(fmt), 14, ColGold, TextAnchor.MiddleRight, bold: true);
            valTxt.rectTransform.offsetMin = new Vector2(304f, 0f); valTxt.rectTransform.offsetMax = new Vector2(-4f, 0f);

            var slGo = new GameObject("Slider");
            slGo.transform.SetParent(row, false);
            var slRt = slGo.AddComponent<RectTransform>();
            SetRect(slRt, new Vector2(0f, 0.5f), new Vector2(0f, 0.5f), new Vector2(210f, 0f), new Vector2(142f, 20f));
            var bgImg = slGo.AddComponent<Image>();
            bgImg.color = new Color(0.24f, 0.30f, 0.44f, 0.95f);

            var handleGo = new GameObject("Handle");
            handleGo.transform.SetParent(slGo.transform, false);
            var hImg = handleGo.AddComponent<Image>();
            hImg.sprite = _app.WorldView.CircleSprite;
            hImg.color = ColGold;
            var hRt = hImg.rectTransform;
            hRt.sizeDelta = new Vector2(20f, 20f);

            var sl = slGo.AddComponent<Slider>();
            sl.minValue = min; sl.maxValue = max; sl.value = initialVal;
            sl.targetGraphic = hImg; sl.handleRect = hRt;

            Action<float> apply = v =>
            {
                float clamped = Mathf.Clamp(v, min, max);
                setter(clamped);
                _app.WorldView.ApplyDebugConfig();
                valTxt.text = clamped.ToString(fmt);
                if (_debugJsonField != null) _debugJsonField.text = _app.WorldView.DebugCfg.ToJson();
            };
            sl.onValueChanged.AddListener(v => apply(v));

            var minus = MakeButton(row, "-", 18, new Color(0.20f, 0.25f, 0.38f, 1f), Color.white, () => { sl.value = Mathf.Clamp(sl.value - step, min, max); });
            SetRect(minus.GetComponent<RectTransform>(), new Vector2(0f, 0.5f), new Vector2(0f, 0.5f), new Vector2(122f, 0f), new Vector2(26f, 24f));
            var plus = MakeButton(row, "+", 16, new Color(0.20f, 0.25f, 0.38f, 1f), Color.white, () => { sl.value = Mathf.Clamp(sl.value + step, min, max); });
            SetRect(plus.GetComponent<RectTransform>(), new Vector2(0f, 0.5f), new Vector2(0f, 0.5f), new Vector2(298f, 0f), new Vector2(26f, 24f));

            y -= 40f;
        }

        private void BuildPerfMonitor()
        {
            var badge = new GameObject("PerfBadge");
            badge.transform.SetParent(_perfRoot, false);
            _perfBadgeRt = badge.AddComponent<RectTransform>();
            _perfBadgeRt.anchorMin = new Vector2(1f, 1f);
            _perfBadgeRt.anchorMax = new Vector2(1f, 1f);
            _perfBadgeRt.pivot = new Vector2(1f, 1f);
            _perfBadgeRt.anchoredPosition = new Vector2(-10f, -148f);
            _perfBadgeRt.sizeDelta = new Vector2(208f, 68f);

            var borderImg = badge.AddComponent<Image>();
            borderImg.color = new Color(0.95f, 0.78f, 0.35f, 0.55f);

            var inner = MakeImage(_perfBadgeRt, "Inner", new Color(0.08f, 0.11f, 0.22f, 0.80f));
            Stretch(inner.rectTransform, 2f);
            inner.raycastTarget = false;

            var btn = badge.AddComponent<Button>();
            btn.targetGraphic = borderImg;
            btn.onClick.AddListener(() =>
            {
                var d = _app.Profile.Data;
                d.QualityTier = (d.QualityTier + 1) % 3;
                _app.ApplySettings();
                _perfRefreshTimer = 0f;
                UpdatePerfTextNow();
            });

            _perfText = MakeText(_perfBadgeRt, "FPS --", 13, new Color(0.50f, 0.94f, 0.72f, 1f), TextAnchor.MiddleLeft, bold: true);
            _perfText.rectTransform.offsetMin = new Vector2(8f, 3f);
            _perfText.rectTransform.offsetMax = new Vector2(-5f, -3f);
            _perfText.lineSpacing = 1.15f;
        }

        private void UpdatePerfMonitor(float dt)
        {
            if (_perfText == null) return;
            float sample = Mathf.Clamp(Time.unscaledDeltaTime, 0.0005f, 0.5f);
            _frameDts[_frameIdx] = sample;
            _frameIdx = (_frameIdx + 1) % _frameDts.Length;
            if (_frameCount < _frameDts.Length) _frameCount++;

            _perfRefreshTimer -= dt;
            if (_perfRefreshTimer <= 0f)
            {
                _perfRefreshTimer = 0.25f;
                UpdatePerfTextNow();
            }
        }

        private void UpdatePerfTextNow()
        {
            if (_perfText == null || _frameCount <= 0) return;
            float sum = 0f, maxDt = 0f;
            for (int i = 0; i < _frameCount; i++)
            {
                float d = _frameDts[i];
                sum += d;
                if (d > maxDt) maxDt = d;
            }
            float avgDt = sum / _frameCount;
            float avgFps = 1f / Mathf.Max(0.0005f, avgDt);
            float minFps = 1f / Mathf.Max(0.0005f, maxDt);
            float avgMs = avgDt * 1000f;

            string fpsHex = avgFps >= 50f ? "#7FF0B8" : (avgFps >= 30f ? "#FFD866" : "#FF6B6B");
            int memMb = (int)(System.GC.GetTotalMemory(false) / (1024L * 1024L));
            int tier = _app.Profile.Data.QualityTier;
            string tierName = tier == 0 ? "高" : (tier == 1 ? "中" : "低");
            int propCnt = _app.WorldView != null ? _app.WorldView.ActivePropCount : 0;

            string line2;
            var sim = _app.ActiveRun;
            if (ActiveScreen == AppScreen.Battle && sim != null)
                line2 = $"敌{sim.Enemies.Count} 弹{sim.Projectiles.Count} 拾{sim.Pickups.Count} 景{propCnt}";
            else
                line2 = $"大厅待机 | 景{propCnt}";

            _perfText.text =
                $"<color={fpsHex}>FPS {avgFps:F0} (低{minFps:F0})  {avgMs:F1}ms</color>\n" +
                $"<color=#E8EEF8>{line2}</color>\n" +
                $"<color=#FFD866>内存 {memMb}MB  画质:{tierName}[点切]</color>";
        }

        private void BuildToast()
        {
            var card = MakeCard(_toastRoot, "Toast", new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -110f), new Vector2(560f, 64f), ColInk, ColGold);
            _toastTxt = MakeText(card, "", 23, ColGold, TextAnchor.MiddleCenter, bold: true);
            _toastObj = card.gameObject;
            _toastObj.SetActive(false);
        }

        private void UpdateToast(float dt)
        {
            if (_toastTimer > 0f)
            {
                _toastTimer -= dt;
                if (_toastTimer <= 0f) _toastObj.SetActive(false);
                return;
            }
            if (_toastQueue.Count > 0)
            {
                _toastTxt.text = _toastQueue.Dequeue();
                _toastObj.SetActive(true);
                _toastTimer = 2.4f;
            }
        }

        private RectTransform BuildChestArrow(string name, Color col, out Text distTxt)
        {
            var card = MakeCard(_screenRoot, name, new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), Vector2.zero, new Vector2(96f, 48f), col, ColInk);
            distTxt = MakeText(card, "", 18, ColInk, TextAnchor.MiddleCenter, bold: true);
            card.gameObject.SetActive(false);
            return card;
        }

        private void UpdateChestArrow(RunSimulation sim, string chestId, RectTransform arrowRt, Text distTxt)
        {
            if (arrowRt == null) return;
            PickupState best = null;
            float bestSq = float.MaxValue;
            foreach (var p in sim.Pickups)
            {
                if (!p.Alive || p.ItemId != chestId) continue;
                float dx = p.X - sim.PlayerX, dy = p.Y - sim.PlayerY;
                float dsq = dx * dx + dy * dy;
                if (dsq < bestSq) { bestSq = dsq; best = p; }
            }
            if (best == null || bestSq < 260f * 260f)
            {
                arrowRt.gameObject.SetActive(false);
                return;
            }
            float distUnits = Mathf.Sqrt(bestSq);
            float dxn = (best.X - sim.PlayerX) / distUnits;
            float dyn = (best.Y - sim.PlayerY) / distUnits;
            arrowRt.gameObject.SetActive(true);
            arrowRt.anchoredPosition = new Vector2(dxn * 290f, dyn * 450f);
            distTxt.text = $"{(chestId == "CHEST02" ? "灯" : "匣")} {StatCalculator.FormatMeters(distUnits)}";
        }

        private bool CanEvoHint(RunSimulation sim, WeaponDef def)
        {
            if (string.IsNullOrEmpty(def.PairedPassiveId))
                return sim.Passives.Any(p => GameCatalog.Passives[p.PassiveId].IsExclusiveC05 && p.Level >= GameCatalog.MaxPassiveLevel);
            return sim.Passives.Any(p => p.PassiveId == def.PairedPassiveId && p.Level >= GameCatalog.MaxPassiveLevel);
        }

        private void BuildGearSlot(RectTransform parent, float x, float y, float size, out Image frame, out Image icon, out Text lvTxt)
        {
            var rt = MakeCard(parent, "Slot", new Vector2(0f, 1f), new Vector2(0f, 1f), new Vector2(x, y), new Vector2(size, size), ColCard, ColBorder);
            frame = rt.GetComponent<Image>();
            var ic = MakeImage(rt, "Ic", Color.white);
            Stretch(ic.rectTransform, 3f);
            ic.preserveAspect = true;
            ic.enabled = false;
            icon = ic;
            lvTxt = MakeText(rt, "", 13, ColInk, TextAnchor.LowerRight, bold: true);
            Stretch(lvTxt.rectTransform, 2f);
        }

        private void AddToggleRow(RectTransform content, string label, bool state, Action<bool> onToggle)
        {
            var card = MakeVerticalCard(content, 92f, ColCard, ColBorder);
            MakeText(card, label, 24, ColInk, TextAnchor.MiddleLeft);
            var btn = MakeButton(card, state ? "开" : "关", 22, state ? ColJade : ColBorder, state ? Color.white : ColInk, () =>
            {
                _app.AudioEngine.PlayUiTap();
                onToggle(!state);
            });
            SetRect(btn.GetComponent<RectTransform>(), new Vector2(1f, 0.5f), new Vector2(1f, 0.5f), new Vector2(-100f, 0f), new Vector2(150f, 52f));
        }

        private void MakeHeader(RectTransform parent, string title, Action onBack)
        {
            var bar = MakeImage(parent, "Header", ColPanel);
            bar.rectTransform.anchorMin = new Vector2(0f, 1f);
            bar.rectTransform.anchorMax = new Vector2(1f, 1f);
            bar.rectTransform.offsetMin = new Vector2(0f, -96f);
            bar.rectTransform.offsetMax = Vector2.zero;

            var back = MakeButton(bar.rectTransform, "< 返回", 23, ColCard, ColInk, () => { _app.AudioEngine.PlayPageFlip(); onBack?.Invoke(); });
            SetRect(back.GetComponent<RectTransform>(), new Vector2(0f, 0.5f), new Vector2(0f, 0.5f), new Vector2(72f, 0f), new Vector2(118f, 52f));

            var t = MakeText(bar.rectTransform, title, 30, ColInk, TextAnchor.MiddleCenter, bold: true);
            t.rectTransform.anchorMin = Vector2.zero;
            t.rectTransform.anchorMax = Vector2.one;
            t.rectTransform.offsetMin = new Vector2(138f, 6f);
            t.rectTransform.offsetMax = new Vector2(-138f, -6f);
        }

        private RectTransform MakeScrollArea(RectTransform parent, float topOffset, float bottomOffset)
        {
            var svGo = new GameObject("ScrollView");
            svGo.transform.SetParent(parent, false);
            var svRt = svGo.AddComponent<RectTransform>();
            svRt.anchorMin = Vector2.zero;
            svRt.anchorMax = Vector2.one;
            svRt.offsetMin = new Vector2(18f, -bottomOffset);
            svRt.offsetMax = new Vector2(-18f, topOffset);
            var svBg = svGo.AddComponent<Image>();
            svBg.color = new Color(0f, 0f, 0f, 0f);
            var sr = svGo.AddComponent<ScrollRect>();
            sr.horizontal = false;
            sr.scrollSensitivity = 36f;
            sr.movementType = ScrollRect.MovementType.Elastic;
            sr.elasticity = 0.08f;

            var vp = MakeFullRect(svGo.transform, "Viewport");
            vp.gameObject.AddComponent<RectMask2D>();
            sr.viewport = vp;

            var content = new GameObject("Content").AddComponent<RectTransform>();
            content.SetParent(vp, false);
            content.anchorMin = new Vector2(0f, 1f);
            content.anchorMax = new Vector2(1f, 1f);
            content.pivot = new Vector2(0.5f, 1f);
            content.sizeDelta = Vector2.zero;
            var vlg = content.gameObject.AddComponent<VerticalLayoutGroup>();
            vlg.spacing = 14f;
            vlg.padding = new RectOffset(8, 8, 12, 88);
            vlg.childControlWidth = true;
            vlg.childForceExpandWidth = true;
            vlg.childControlHeight = true;
            vlg.childForceExpandHeight = false;
            var csf = content.gameObject.AddComponent<ContentSizeFitter>();
            csf.verticalFit = ContentSizeFitter.FitMode.PreferredSize;
            sr.content = content;
            return content;
        }

        private RectTransform MakeGridScrollArea(RectTransform parent, float topOffset, float bottomOffset, Vector2 cellSize, Vector2 spacing, int cols)
        {
            return MakeGridScrollArea(parent, topOffset, bottomOffset, cellSize, spacing, cols, out _);
        }

        private RectTransform MakeGridScrollArea(RectTransform parent, float topOffset, float bottomOffset, Vector2 cellSize, Vector2 spacing, int cols, out ScrollRect scrollRect)
        {
            var svGo = new GameObject("GridScrollView");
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
            sr.movementType = ScrollRect.MovementType.Elastic;
            sr.elasticity = 0.08f;
            scrollRect = sr;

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
            glg.padding = new RectOffset(8, 8, 12, 92);
            glg.constraint = GridLayoutGroup.Constraint.FixedColumnCount;
            glg.constraintCount = cols;
            glg.childAlignment = TextAnchor.UpperCenter;
            var csf = content.gameObject.AddComponent<ContentSizeFitter>();
            csf.verticalFit = ContentSizeFitter.FitMode.PreferredSize;
            sr.content = content;
            return content;
        }

        private RectTransform MakeGridCard(RectTransform grid, Color fill, Color border)
        {
            var go = new GameObject("GridCard");
            go.transform.SetParent(grid, false);
            var rt = go.AddComponent<RectTransform>();
            go.AddComponent<Image>().color = border;
            var inner = MakeImage(rt, "Inner", fill);
            Stretch(inner.rectTransform, 3f);
            inner.raycastTarget = false;
            return rt;
        }

        private RectTransform MakeVerticalCard(RectTransform content, float height, Color fill, Color border)
        {
            var go = new GameObject("RowCard");
            go.transform.SetParent(content, false);
            var rt = go.AddComponent<RectTransform>();
            rt.sizeDelta = new Vector2(0f, height);
            var le = go.AddComponent<LayoutElement>();
            le.minHeight = height;
            le.preferredHeight = height;
            var img = go.AddComponent<Image>();
            img.color = border;
            var inner = MakeImage(rt, "Inner", fill);
            Stretch(inner.rectTransform, 3f);
            return inner.rectTransform;
        }

        private RectTransform MakeCard(Transform parent, string name, Vector2 aMin, Vector2 aMax, Vector2 pos, Vector2 size, Color fill, Color border)
        {
            var outer = new GameObject(name);
            outer.transform.SetParent(parent, false);
            var rt = outer.AddComponent<RectTransform>();
            rt.anchorMin = aMin; rt.anchorMax = aMax;
            rt.anchoredPosition = pos; rt.sizeDelta = size;
            var bImg = outer.AddComponent<Image>();
            bImg.color = border;

            var inner = MakeImage(rt, "Inner", fill);
            Stretch(inner.rectTransform, 3f);
            inner.raycastTarget = false;
            return rt;
        }

        private Image MakeBar(Transform parent, string name, Vector2 anchor, Vector2 pos, Vector2 size, Color fillCol, out Text valueTxt, int fontSize, Color txtCol)
        {
            var bg = MakeCard(parent, name, anchor, anchor, pos, size, new Color(0.20f, 0.12f, 0.10f, 0.55f), ColBorder);
            var track = MakeFullRect(bg, "Track");
            track.offsetMin = new Vector2(3f, 3f);
            track.offsetMax = new Vector2(-3f, -3f);

            var fill = MakeImage(track, "Fill", fillCol);
            fill.raycastTarget = false;
            SetBarRatio(fill, 1f);

            valueTxt = MakeText(bg, "", fontSize, txtCol, TextAnchor.MiddleCenter, bold: true);
            valueTxt.rectTransform.offsetMin = new Vector2(2f, 0f);
            valueTxt.rectTransform.offsetMax = new Vector2(-2f, 0f);
            return fill;
        }

        private static void SetBarRatio(Image fill, float ratio)
        {
            if (fill == null) return;
            var rt = fill.rectTransform;
            rt.anchorMin = Vector2.zero;
            rt.anchorMax = new Vector2(Mathf.Clamp01(ratio), 1f);
            rt.offsetMin = Vector2.zero;
            rt.offsetMax = Vector2.zero;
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
            Stretch(txt.rectTransform, 6f);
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
            Stretch(t.rectTransform, 10f);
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

        private static RectTransform MakeRect(Transform parent, string name, Vector2 aMin, Vector2 aMax, Vector2 pos, Vector2 size)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            var rt = go.AddComponent<RectTransform>();
            rt.anchorMin = aMin; rt.anchorMax = aMax;
            rt.anchoredPosition = pos; rt.sizeDelta = size;
            return rt;
        }

        private static RectTransform MakeFullRect(Transform parent, string name)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            var rt = go.AddComponent<RectTransform>();
            Stretch(rt);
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

        private static void AddTrigger(EventTrigger et, EventTriggerType type, Action<BaseEventData> cb)
        {
            var entry = new EventTrigger.Entry { eventID = type };
            entry.callback.AddListener(d => cb(d));
            et.triggers.Add(entry);
        }

        private static Font LoadChineseSafeFont()
        {
            var res = Resources.Load<Font>("Fonts/GameFont");
            if (res != null) return res;
#if !UNITY_WEBGL || UNITY_EDITOR
            try
            {
                var os = Font.CreateDynamicFontFromOSFont(new[] { "Microsoft YaHei", "PingFang SC", "SimHei" }, 24);
                if (os != null) return os;
            }
            catch { /* fall through */ }
#endif
            return Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");
        }

        private static Color Hex(string hex)
        {
            return ColorUtility.TryParseHtmlString(hex, out var c) ? c : Color.white;
        }

        #endregion
    }
}
