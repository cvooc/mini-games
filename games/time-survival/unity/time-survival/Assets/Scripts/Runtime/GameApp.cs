using System;
using System.Linq;
using TimeSurvival.Core;
using UnityEngine;

namespace TimeSurvival.Runtime
{
    /// <summary>
    /// Root application coordinator connecting SaveProfileStore (PlayerPrefs + JsonUtility),
    /// fixed 60Hz RunSimulation loop, PopupBookWorldView, ProceduralAudioEngine, and PortraitUIController.
    /// </summary>
    public sealed class GameApp : MonoBehaviour
    {
        private const string SaveKey = "time_survival_profile_v1";
        private const float MaxFrameSec = 0.100f;
        private const int MaxStepsPerFrame = 6;

        public PopupBookWorldView WorldView;
        public ProceduralAudioEngine AudioEngine;
        public PortraitUIController UiController;

        public SaveProfileStore Profile { get; private set; }
        public RunSimulation ActiveRun { get; private set; }
        public bool DebugFreeze { get; set; }

        private float _accumulator;
        private bool _bossBgmActive;

        private void Awake()
        {
            Application.targetFrameRate = 60;
#if !UNITY_WEBGL
            Screen.orientation = ScreenOrientation.Portrait;
#endif

            Profile = LoadProfile();

            if (WorldView == null) WorldView = GetComponent<PopupBookWorldView>() ?? gameObject.AddComponent<PopupBookWorldView>();
            if (AudioEngine == null) AudioEngine = GetComponent<ProceduralAudioEngine>() ?? gameObject.AddComponent<ProceduralAudioEngine>();
            if (UiController == null) UiController = GetComponent<PortraitUIController>() ?? gameObject.AddComponent<PortraitUIController>();

            WorldView.Initialize();
            AudioEngine.Initialize(Profile.Data.SfxEnabled, Profile.Data.BgmEnabled);
            ApplySettings();
            UiController.Initialize(this);

            AudioEngine.PlayBgm(BgmTrack.Home);
        }

        public void ApplySettings()
        {
            var d = Profile.Data;
            AudioEngine.SetSettings(d.SfxEnabled, d.BgmEnabled);
            WorldView.SetSettings(d.ReducedMotion, d.QualityTier);
            if (Camera.main != null)
            {
                var tilt = Camera.main.GetComponent<TiltShiftMiniatureEffect>();
                if (tilt != null) tilt.ApplyQuality(d.QualityTier, d.ReducedMotion);
            }
            if (ActiveRun != null)
                ActiveRun.DynamicEnemyCap = d.QualityTier == 0 ? GameCatalog.EnemyCap : (d.QualityTier == 1 ? 350 : 260);
            SaveProfile();
        }

        public void StartNewRun(GameMode mode, string heroId, string stageId, int difficulty = 1)
        {
            int diff = GameCatalog.ClampDifficulty(difficulty);
            uint seed = (uint)(DateTime.UtcNow.Ticks ^ Environment.TickCount);
            var snapshot = Profile.BuildActiveUpgradeSnapshot();
            Profile.Data.LastMode = (int)mode;
            Profile.Data.LastDifficulty = diff;
            Profile.Data.LastHeroId = heroId;
            Profile.Data.LastStageId = stageId;
            SaveProfile();

            ActiveRun = new RunSimulation(mode, heroId, stageId, seed, snapshot, Profile, diff);
            ActiveRun.DynamicEnemyCap = Profile.Data.QualityTier == 0 ? GameCatalog.EnemyCap : (Profile.Data.QualityTier == 1 ? 350 : 260);
            DebugFreeze = false;
            _accumulator = 0f;
            _bossBgmActive = false;

            WorldView.ResetWorld();
            WorldView.ApplyStageTheme(stageId);
            AudioEngine.SetDucked(false);
            AudioEngine.PlayBgm(BgmTrack.Battle);
            UiController.ShowScreen(AppScreen.Battle);
        }

        public void ReturnHome()
        {
            ActiveRun = null;
            DebugFreeze = false;
            _bossBgmActive = false;
            WorldView.ResetWorld();
            AudioEngine.SetDucked(false);
            AudioEngine.PlayBgm(BgmTrack.Home);
            SaveProfile();
            UiController.ShowScreen(AppScreen.Home);
        }

        private void Update()
        {
            float dt = Mathf.Min(Time.unscaledDeltaTime, MaxFrameSec);

            if (ActiveRun != null)
            {
                bool active = ActiveRun.Phase == RunPhase.Active && !DebugFreeze && UiController.ActiveScreen == AppScreen.Battle;
                AudioEngine.SetDucked(ActiveRun.Phase != RunPhase.Active);

                if (active)
                {
                    Vector2 raw = UiController.ReadMoveInput();
                    var move = new Vec2(raw.x, raw.y);

                    _accumulator += dt;
                    int steps = 0;
                    while (_accumulator >= RunSimulation.FixedDt && steps < MaxStepsPerFrame)
                    {
                        ActiveRun.Step(move);
                        _accumulator -= RunSimulation.FixedDt;
                        steps++;
                        if (ActiveRun.Phase != RunPhase.Active) { _accumulator = 0f; break; }
                    }
                }

                // Drain FX events -> world, audio, toasts
                if (ActiveRun.Events.Count > 0)
                {
                    for (int i = 0; i < ActiveRun.Events.Count; i++) RouteFxEvent(ActiveRun.Events[i]);
                    ActiveRun.Events.Clear();
                }

                // Auto switch Battle/Boss BGM
                bool hasBoss = ActiveRun.Enemies.Any(e => e.Alive && e.DefId == "B01");
                if (hasBoss && !_bossBgmActive)
                {
                    _bossBgmActive = true;
                    AudioEngine.PlayBgm(BgmTrack.Boss);
                }
                else if (!hasBoss && _bossBgmActive)
                {
                    _bossBgmActive = false;
                    AudioEngine.PlayBgm(BgmTrack.Battle);
                }

                WorldView.Sync(ActiveRun, DebugFreeze ? 0f : dt);
            }

            UiController.UpdateHudAndOverlays(dt);
        }

        private void RouteFxEvent(FxEvent ev)
        {
            WorldView.HandleFxEvent(ev);
            switch (ev.Type)
            {
                case FxEventType.Hit:
                    AudioEngine.PlaySfx("hit", 0.22f, 1f + UnityEngine.Random.Range(-0.08f, 0.12f), 0.06f);
                    break;
                case FxEventType.EnemyDefeated:
                    AudioEngine.PlaySfx("defeat", 0.30f, 1f + UnityEngine.Random.Range(-0.1f, 0.1f), 0.06f);
                    break;
                case FxEventType.PlayerHit:
                    AudioEngine.PlaySfx("player_hit", 0.65f, 1f, 0.08f);
                    break;
                case FxEventType.PlayerRevived:
                    AudioEngine.PlaySfx("revive", 0.80f, 1f, 0.2f);
                    UiController.EnqueueToast("福灯续命，元气恢复一半！");
                    break;
                case FxEventType.WeaponFired:
                    if (ev.VisualId == "W01" || ev.VisualId == "WE01")
                        AudioEngine.PlaySfx("slash", 0.28f, 1f, 0.08f);
                    else
                        AudioEngine.PlaySfx("shot", 0.22f, 1f + UnityEngine.Random.Range(-0.06f, 0.08f), 0.08f);
                    break;
                case FxEventType.Explosion:
                    AudioEngine.PlaySfx("explosion", 0.48f, 1f, 0.08f);
                    break;
                case FxEventType.PickupXp:
                    AudioEngine.PlayPickupXp();
                    break;
                case FxEventType.PickupFortune:
                    AudioEngine.PlaySfx("fortune", 0.50f, 1f, 0.06f);
                    break;
                case FxEventType.PickupHeal:
                    AudioEngine.PlaySfx("heal", 0.55f, 1f, 0.08f);
                    break;
                case FxEventType.PickupMagnet:
                    AudioEngine.PlaySfx("chest", 0.72f, 1.15f, 0.15f);
                    UiController.EnqueueToast("聚福铃响 · 全场福星汇聚！");
                    break;
                case FxEventType.WaveEvent:
                    AudioEngine.PlaySfx("warn", 0.52f, 1.05f, 0.45f);
                    if (!string.IsNullOrEmpty(ev.Text)) UiController.EnqueueToast(ev.Text);
                    break;
                case FxEventType.ChestOpened:
                    AudioEngine.PlaySfx("chest", 0.72f, 1f, 0.15f);
                    break;
                case FxEventType.WeaponEvolved:
                    AudioEngine.PlaySfx("evolve", 0.85f, 1f, 0.20f);
                    UiController.EnqueueToast($"亮灯进化：{ev.Text}！");
                    break;
                case FxEventType.LevelUp:
                    AudioEngine.PlaySfx("levelup", 0.65f, 1f, 0.10f);
                    break;
                case FxEventType.BossWarning:
                case FxEventType.EliteWarning:
                    AudioEngine.PlaySfx("warn", 0.65f, 1f, 0.40f);
                    break;
                case FxEventType.AchievementUnlocked:
                    UiController.EnqueueToast($"解锁福印 · {ev.Text}");
                    SaveProfile();
                    break;
                case FxEventType.Milestone:
                    UiController.EnqueueToast(ev.Text);
                    break;
            }
        }

        private void OnApplicationPause(bool pauseStatus)
        {
            if (pauseStatus)
            {
                if (ActiveRun != null && ActiveRun.Phase == RunPhase.Active) ActiveRun.SetPaused(true);
                SaveProfile();
            }
        }

        private void OnApplicationFocus(bool hasFocus)
        {
            if (!hasFocus && ActiveRun != null && ActiveRun.Phase == RunPhase.Active)
            {
                ActiveRun.SetPaused(true);
                SaveProfile();
            }
        }

        public void SaveProfile()
        {
            if (Profile == null) return;
            try
            {
                string json = JsonUtility.ToJson(Profile.Data);
                PlayerPrefs.SetString(SaveKey, json);
                PlayerPrefs.Save();
            }
            catch (Exception ex)
            {
                Debug.LogWarning($"[Save] Failed to persist profile: {ex.Message}");
            }
        }

        private static SaveProfileStore LoadProfile()
        {
            try
            {
                if (PlayerPrefs.HasKey(SaveKey))
                {
                    string json = PlayerPrefs.GetString(SaveKey, "");
                    if (!string.IsNullOrEmpty(json))
                    {
                        var data = JsonUtility.FromJson<SaveProfileData>(json);
                        if (data != null) return new SaveProfileStore(data);
                    }
                }
            }
            catch (Exception ex)
            {
                Debug.LogWarning($"[Save] Resetting corrupted profile: {ex.Message}");
            }
            return new SaveProfileStore(null);
        }
    }
}
