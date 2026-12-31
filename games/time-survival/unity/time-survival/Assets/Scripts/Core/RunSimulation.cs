using System;
using System.Collections.Generic;
using System.Linq;

namespace TimeSurvival.Core
{
    /// <summary>
    /// Complete deterministic 60Hz simulation engine implementing docs/01, 02, 03, 04, 06, 07, 08.
    /// Zero UnityEngine dependencies for fast headless unit testing & WebGL determinism.
    /// </summary>
    public sealed class RunSimulation
    {
        public const float FixedDt = 1f / 60f;
        public const float PlayerRadius = 18f;
        public const float PickupCollectRadius = 30f;
        public const float ChestCollectRadius = 36f;
        public const float MagnetSpeed = 620f;
        public const float DespawnDist = 2800f;
        public const float SpawnRingMin = 840f;
        public const float SpawnRingMax = 1280f;

        public readonly string RunId;
        public readonly GameMode Mode;
        public readonly HeroDef Hero;
        public readonly StageDef Stage;
        public readonly DeterministicRng Rng;
        public readonly Dictionary<string, int> UpgradeSnapshot;

        public RunPhase Phase { get; private set; } = RunPhase.Active;
        public RunOutcome Outcome { get; private set; } = RunOutcome.None;
        public int TickCount { get; private set; }
        public float ElapsedSeconds => TickCount * FixedDt;

        // Player state
        public float PlayerX { get; private set; }
        public float PlayerY { get; private set; }
        public Vec2 LastMoveDir { get; private set; } = new Vec2(1f, 0f);
        public bool PlayerFacingLeft { get; private set; }
        public float PlayerMoveAnimTimer { get; private set; }
        public bool PlayerIsMoving { get; private set; }
        public float PlayerAttackAnimTimer { get; private set; }
        public float PlayerHitAnimTimer { get; private set; }
        public float PlayerInvulnTimer { get; private set; }
        public float PlayerSlowTimer { get; private set; }
        public int PlayerHp { get; private set; }
        public int PlayerMaxHp { get; private set; }
        public float RecoveryAccumulator { get; private set; }
        public int RevivalsLeft { get; private set; }
        public bool RevivalSpentAny { get; private set; }
        public bool U11Consumed { get; private set; }
        public bool TookEnemyDamage { get; private set; }

        // Level & Economy
        public int Level { get; private set; } = 1;
        public int CurrentXp { get; private set; }
        public int XpToNext { get; private set; } = 5;
        public int PendingLevelUps { get; private set; }
        public int FortuneEarned { get; private set; }
        public int RerollsLeft { get; private set; }
        public int SkipsLeft { get; private set; }
        public int BanishesLeft { get; private set; }
        public bool UsedRerollInChoice { get; private set; }
        public bool UsedSkipInChoice { get; private set; }
        public bool UsedBanishInChoice { get; private set; }
        public bool EverUsedReroll { get; private set; }
        public bool EverUsedSkip { get; private set; }
        public bool EverUsedBanish { get; private set; }
        public bool NoviceGuaranteeDone { get; private set; }

        // Inventory
        public readonly List<WeaponSlotState> Weapons = new List<WeaponSlotState>();
        public readonly List<PassiveSlotState> Passives = new List<PassiveSlotState>();
        public readonly Dictionary<AttrId, int> TrainingLayers = new Dictionary<AttrId, int>();
        public readonly HashSet<string> BanishedIds = new HashSet<string>();
        public readonly HashSet<string> ReachedMaxWeaponLines = new HashSet<string>();
        public readonly HashSet<string> EvolvedWeaponLines = new HashSet<string>();
        public readonly HashSet<string> AcquiredWeaponLines = new HashSet<string>();
        public readonly HashSet<string> RunDiscoveries = new HashSet<string>();

        // World entities
        public readonly List<EnemyState> Enemies = new List<EnemyState>();
        public readonly List<ProjectileState> Projectiles = new List<ProjectileState>();
        public readonly List<GroundZoneState> GroundZones = new List<GroundZoneState>();
        public readonly List<PickupState> Pickups = new List<PickupState>();

        // Choice & Chest queue
        public readonly List<ChoiceOption> CurrentChoices = new List<ChoiceOption>();
        public readonly Queue<ChestRevealState> PendingChestReveals = new Queue<ChestRevealState>();
        public ChestRevealState ActiveChestReveal { get; private set; }

        // Per-frame FX event buffer
        public readonly List<FxEvent> Events = new List<FxEvent>();

        // Stats & Achievement tracking
        public int KillsAll { get; private set; }
        public readonly HashSet<string> NativeKilledTypes = new HashSet<string>();
        public bool KilledNormalElite { get; private set; }
        public bool KilledEnhancedElite { get; private set; }
        public bool KilledBoss { get; private set; }
        public int Chest01Opened { get; private set; }
        public int Chest02Opened { get; private set; }
        public readonly HashSet<string> RunUnlockedAchievements = new HashSet<string>();
        public bool ReachedP6 { get; private set; }
        public bool ReachedHorizon { get; private set; }
        public bool ActiveWarningIsBoss { get; private set; }
        public string ActiveWarningText { get; private set; } = "";
        public float ActiveWarningTimer { get; private set; }

        // Internal schedulers
        private int _nextHandle = 1;
        private int _lastWaveWindow = -1;
        private int _lastScheduleChapter = -1;
        private readonly HashSet<string> _firedEvents = new HashSet<string>();
        private readonly HashSet<string> _firedWarnings = new HashSet<string>();
        private float _tangyuanCooldown = 0f;
        private readonly Queue<DelayedAction> _delayedActions = new Queue<DelayedAction>();
        private readonly HashSet<int> _bossSeenMilestones = new HashSet<int>();
        private readonly SaveProfileStore _profile;
        private RunPhase _phaseBeforePause = RunPhase.Active;

        private struct DelayedAction
        {
            public float Timer;
            public Action Callback;
        }

        public RunSimulation(
            GameMode mode,
            string heroId,
            string stageId,
            uint seed,
            Dictionary<string, int> activeUpgrades = null,
            SaveProfileStore profile = null)
        {
            RunId = $"run_{seed}_{DateTime.UtcNow.Ticks}";
            Mode = mode;
            Hero = GameCatalog.Heroes.TryGetValue(heroId ?? "C01", out var h) ? h : GameCatalog.Heroes["C01"];
            Stage = GameCatalog.Stages.TryGetValue(stageId ?? "M01", out var st) ? st : GameCatalog.Stages["M01"];
            Rng = new DeterministicRng(seed);
            UpgradeSnapshot = activeUpgrades != null ? new Dictionary<string, int>(activeUpgrades) : new Dictionary<string, int>();
            _profile = profile;

            foreach (AttrId a in Enum.GetValues(typeof(AttrId))) TrainingLayers[a] = 0;

            int u12 = GetUpgradeLv("U12");
            RerollsLeft = 2 + u12;
            SkipsLeft = 2 + u12;
            BanishesLeft = 2 + u12;

            bool hasU11 = GetUpgradeLv("U11") > 0;
            RevivalsLeft = hasU11 ? 1 : 0;

            PlayerMaxHp = ComputeMaxHp();
            PlayerHp = PlayerMaxHp;
            XpToNext = StatCalculator.XpNeedForLevel(1);

            // Grant starting weapon L1
            AddWeapon(Hero.StartWeaponId);
            MarkDiscovery(Hero.Id);
            MarkDiscovery(Stage.Id);
        }

        private int GetUpgradeLv(string id) => UpgradeSnapshot.TryGetValue(id, out int lv) ? lv : 0;

        private void MarkDiscovery(string id)
        {
            if (string.IsNullOrEmpty(id)) return;
            RunDiscoveries.Add(id);
            _profile?.DiscoverCodex(id);
        }

        private void UnlockAch(string id)
        {
            if (RunUnlockedAchievements.Contains(id)) return;
            if (_profile != null && _profile.HasAchievement(id)) return;
            RunUnlockedAchievements.Add(id);
            _profile?.UnlockAchievement(id);
            var def = GameCatalog.Achievements[id];
            Events.Add(new FxEvent { Type = FxEventType.AchievementUnlocked, Text = def.Name, VisualId = id });
        }

        #region Attributes

        public int ComputeMaxHp()
        {
            int hp = Hero.BaseHp + GetUpgradeLv("U01") * 20 + TrainingLayers[AttrId.MaxHp] * 20;
            return Math.Min(1200, Math.Max(1, hp));
        }

        public float ComputeRecovery()
        {
            float v = GetUpgradeLv("U02") * 0.2f + TrainingLayers[AttrId.Recovery] * 0.15f;
            return Math.Min(6.0f, v);
        }

        public int ComputeArmor()
        {
            int v = Hero.BonusArmor + GetUpgradeLv("U03") + TrainingLayers[AttrId.Armor];
            return Math.Min(15, v);
        }

        public float ComputeMoveSpeedMult()
        {
            float v = 1f + GetUpgradeLv("U04") * 0.03f + TrainingLayers[AttrId.MoveSpeed] * 0.03f;
            return Math.Min(1.65f, v);
        }

        public float ComputeMightMult()
        {
            float v = 1f + GetPassiveSum(AttrId.Might) + GetUpgradeLv("U05") * 0.05f + TrainingLayers[AttrId.Might] * 0.05f;
            return Math.Min(3.50f, v);
        }

        public float ComputeAreaMult()
        {
            float v = 1f + Hero.BonusArea + GetPassiveSum(AttrId.Area) + GetUpgradeLv("U06") * 0.05f + TrainingLayers[AttrId.Area] * 0.04f;
            return Math.Min(2.80f, v);
        }

        public float ComputeProjSpeedMult()
        {
            float v = 1f + GetPassiveSum(AttrId.ProjectileSpeed) + GetUpgradeLv("U07") * 0.05f + TrainingLayers[AttrId.ProjectileSpeed] * 0.04f;
            return Math.Min(2.30f, v);
        }

        public float ComputeDurationMult()
        {
            float v = 1f + Hero.BonusDuration + GetPassiveSum(AttrId.Duration) + TrainingLayers[AttrId.Duration] * 0.04f;
            return Math.Min(2.80f, v);
        }

        public int ComputeAmountBonus()
        {
            int p06 = 0;
            var ps = Passives.FirstOrDefault(p => p.PassiveId == "P06");
            if (ps != null) p06 = ps.Level >= 3 ? 2 : 1;
            return Math.Min(4, Hero.BonusAmount + p06 + TrainingLayers[AttrId.Amount]);
        }

        public float ComputeCooldownReduction()
        {
            float v = GetPassiveSum(AttrId.Cooldown) + GetUpgradeLv("U08") * 0.03f + TrainingLayers[AttrId.Cooldown] * 0.03f;
            return Math.Min(0.65f, v);
        }

        public float ComputeLuckMult()
        {
            float v = 1f + GetPassiveSum(AttrId.Luck) + GetUpgradeLv("U09") * 0.05f + TrainingLayers[AttrId.Luck] * 0.05f;
            return Math.Min(2.50f, v);
        }

        public float ComputeXpGainMult()
        {
            float v = 1f + Hero.BonusXpGain + GetUpgradeLv("U10") * 0.05f + TrainingLayers[AttrId.XpGain] * 0.05f;
            return Math.Min(4.00f, v);
        }

        public float ComputeGreedMult()
        {
            float v = 1f + GetPassiveSum(AttrId.Greed) + GetUpgradeLv("U10") * 0.05f + TrainingLayers[AttrId.Greed] * 0.05f;
            return Math.Min(4.00f, v);
        }

        public float ComputeCurseBonus()
        {
            return Math.Min(0.50f, TrainingLayers[AttrId.Curse] * 0.05f);
        }

        public float ComputePickupRadius()
        {
            float v = 190f + GetUpgradeLv("U09") * 10f + TrainingLayers[AttrId.PickupRadius] * 10f;
            return Math.Min(240f, v);
        }

        public float ComputeAttackRangeMult()
        {
            float v = 1f + TrainingLayers[AttrId.AttackRange] * 0.05f;
            return Math.Min(2.50f, v);
        }

        public float ComputeAttackSpeedMult()
        {
            float v = 1f + TrainingLayers[AttrId.AttackSpeed] * 0.04f;
            return Math.Min(2.20f, v);
        }

        public float GetAttrValue(AttrId id)
        {
            switch (id)
            {
                case AttrId.MaxHp: return ComputeMaxHp();
                case AttrId.Recovery: return ComputeRecovery();
                case AttrId.Armor: return ComputeArmor();
                case AttrId.MoveSpeed: return ComputeMoveSpeedMult();
                case AttrId.Might: return ComputeMightMult();
                case AttrId.Area: return ComputeAreaMult();
                case AttrId.ProjectileSpeed: return ComputeProjSpeedMult();
                case AttrId.Duration: return ComputeDurationMult();
                case AttrId.Amount: return ComputeAmountBonus();
                case AttrId.Cooldown: return ComputeCooldownReduction();
                case AttrId.Luck: return ComputeLuckMult();
                case AttrId.XpGain: return ComputeXpGainMult();
                case AttrId.Greed: return ComputeGreedMult();
                case AttrId.Curse: return 1f + ComputeCurseBonus();
                case AttrId.PickupRadius: return ComputePickupRadius();
                case AttrId.Revival: return RevivalsLeft;
                case AttrId.AttackRange: return ComputeAttackRangeMult();
                case AttrId.AttackSpeed: return ComputeAttackSpeedMult();
                default: return 0f;
            }
        }

        public bool IsAttrAtHardCap(AttrId id)
        {
            switch (id)
            {
                case AttrId.MaxHp: return ComputeMaxHp() >= 1200;
                case AttrId.Recovery: return ComputeRecovery() >= 6.0f - 1e-4f;
                case AttrId.Armor: return ComputeArmor() >= 15;
                case AttrId.MoveSpeed: return ComputeMoveSpeedMult() >= 1.65f - 1e-4f;
                case AttrId.Might: return ComputeMightMult() >= 3.50f - 1e-4f;
                case AttrId.Area: return ComputeAreaMult() >= 2.80f - 1e-4f;
                case AttrId.ProjectileSpeed: return ComputeProjSpeedMult() >= 2.30f - 1e-4f;
                case AttrId.Duration: return ComputeDurationMult() >= 2.80f - 1e-4f;
                case AttrId.Amount: return ComputeAmountBonus() >= 4;
                case AttrId.Cooldown: return ComputeCooldownReduction() >= 0.65f - 1e-4f;
                case AttrId.Luck: return ComputeLuckMult() >= 2.50f - 1e-4f;
                case AttrId.XpGain: return ComputeXpGainMult() >= 4.00f - 1e-4f;
                case AttrId.Greed: return ComputeGreedMult() >= 4.00f - 1e-4f;
                case AttrId.Curse: return ComputeCurseBonus() >= 0.50f - 1e-4f;
                case AttrId.PickupRadius: return ComputePickupRadius() >= 240f - 1e-2f;
                case AttrId.Revival: return RevivalsLeft >= 1 || U11Consumed || TrainingLayers[AttrId.Revival] >= 1;
                case AttrId.AttackRange: return ComputeAttackRangeMult() >= 2.50f - 1e-4f;
                case AttrId.AttackSpeed: return ComputeAttackSpeedMult() >= 2.20f - 1e-4f;
                default: return false;
            }
        }

        private float GetPassiveSum(AttrId attr)
        {
            float sum = 0f;
            foreach (var p in Passives)
            {
                var def = GameCatalog.Passives[p.PassiveId];
                if (def.IsExclusiveC05) continue;
                if (def.PrimaryAttr == attr) sum += def.PerLevelPrimary * p.Level;
            }
            return sum;
        }

        private int GetExclusivePassiveLv(string id)
        {
            var p = Passives.FirstOrDefault(x => x.PassiveId == id);
            return p != null ? p.Level : 0;
        }

        #endregion

        #region Fixed-Step Simulation

        public void Step(Vec2 moveInput)
        {
            if (Phase != RunPhase.Active) return;

            // 1. Freeze input & update timers
            Vec2 dir = QuantizeEightWay(moveInput);
            PlayerIsMoving = dir.LengthSq > 0.01f;
            if (PlayerIsMoving)
            {
                LastMoveDir = dir;
                if (Math.Abs(dir.X) > 0.05f) PlayerFacingLeft = dir.X < 0f;
                PlayerMoveAnimTimer += FixedDt;
            }
            else
            {
                PlayerMoveAnimTimer = 0f;
            }

            if (PlayerAttackAnimTimer > 0f) PlayerAttackAnimTimer -= FixedDt;
            if (PlayerHitAnimTimer > 0f) PlayerHitAnimTimer -= FixedDt;
            if (PlayerInvulnTimer > 0f) PlayerInvulnTimer -= FixedDt;
            if (PlayerSlowTimer > 0f) PlayerSlowTimer -= FixedDt;
            if (_tangyuanCooldown > 0f) _tangyuanCooldown -= FixedDt;
            if (ActiveWarningTimer > 0f)
            {
                ActiveWarningTimer -= FixedDt;
                if (ActiveWarningTimer <= 0f) ActiveWarningText = "";
            }

            // Process delayed secondary explosions
            int dc = _delayedActions.Count;
            for (int i = 0; i < dc; i++)
            {
                var da = _delayedActions.Dequeue();
                da.Timer -= FixedDt;
                if (da.Timer <= 0f) da.Callback?.Invoke();
                else _delayedActions.Enqueue(da);
            }

            // 2. Spawning & movement
            UpdateWavesAndEvents();
            float playerSpeed = 250f * ComputeMoveSpeedMult() * (PlayerSlowTimer > 0f ? 0.80f : 1f);
            PlayerX += dir.X * playerSpeed * FixedDt;
            PlayerY += dir.Y * playerSpeed * FixedDt;

            UpdateEnemies(FixedDt);

            // 3. Weapon cooldowns & fire
            UpdateWeapons(FixedDt);

            // 4. Projectiles, ground zones, hits & damage
            UpdateProjectiles(FixedDt);
            UpdateGroundZones(FixedDt);

            // 5. Player natural recovery
            float rec = ComputeRecovery();
            if (rec > 0f && PlayerHp > 0 && PlayerHp < PlayerMaxHp)
            {
                RecoveryAccumulator += rec * FixedDt;
                if (RecoveryAccumulator >= 1f)
                {
                    int heal = (int)Math.Floor(RecoveryAccumulator);
                    RecoveryAccumulator -= heal;
                    PlayerHp = Math.Min(PlayerMaxHp, PlayerHp + heal);
                }
            }

            // 6. Death & automatic revival check
            bool enterDownPending = false;
            if (PlayerHp <= 0)
            {
                if (RevivalsLeft > 0)
                {
                    RevivalsLeft--;
                    RevivalSpentAny = true;
                    if (GetUpgradeLv("U11") > 0) U11Consumed = true;
                    PlayerHp = Math.Max(1, PlayerMaxHp / 2);
                    RecoveryAccumulator = 0f;
                    PlayerInvulnTimer = 1.5f;
                    ClearEnemyProjectilesInRadius(250f);
                    Events.Add(new FxEvent { Type = FxEventType.PlayerRevived, X = PlayerX, Y = PlayerY });
                    Events.Add(new FxEvent { Type = FxEventType.ScreenShake, Value = 5f });
                }
                else
                {
                    PlayerHp = 0;
                    enterDownPending = true;
                }
            }

            // 7. Pickups & chest immediate settlement (skip if player is going down)
            if (!enterDownPending)
            {
                UpdatePickups(FixedDt);
            }

            // Advance integer tick count
            TickCount++;
            float elapsed = ElapsedSeconds;

            // Track milestones & achievements
            float chapSec = StatCalculator.ComputeChapterTemplateSec(elapsed);
            if (!ReachedP6 && chapSec >= 750f)
            {
                ReachedP6 = true;
                UnlockAch("A08");
            }
            if (Mode == GameMode.Endless && !ReachedHorizon && elapsed >= GameCatalog.HorizonSec)
            {
                ReachedHorizon = true;
                UnlockAch("A26");
                Events.Add(new FxEvent { Type = FxEventType.Milestone, Text = $"已守岁 {StatCalculator.FormatDuration(elapsed)}，年味正浓！" });
            }
            if (Mode == GameMode.Endless)
            {
                int chapIdx = (int)(elapsed / GameCatalog.StandardDurationSec);
                if (chapIdx > 0 && !_bossSeenMilestones.Contains(chapIdx))
                {
                    _bossSeenMilestones.Add(chapIdx);
                    Events.Add(new FxEvent { Type = FxEventType.Milestone, Text = $"已守岁 {StatCalculator.FormatDuration(elapsed)}，守得真红火！" });
                }
            }

            // 8 & 9. Mode end & UI overlay priority: Victory/DownPending > Chest > Choice
            if (enterDownPending)
            {
                Phase = RunPhase.DownPending;
                return;
            }

            if (Mode == GameMode.Standard && elapsed >= GameCatalog.StandardDurationSec - 1e-4f)
            {
                FinishRun(RunOutcome.Victory);
                return;
            }

            if (PendingChestReveals.Count > 0)
            {
                ActiveChestReveal = PendingChestReveals.Dequeue();
                Phase = RunPhase.Chest;
                return;
            }

            if (PendingLevelUps > 0)
            {
                OpenNextChoice();
            }
        }

        private static Vec2 QuantizeEightWay(Vec2 raw)
        {
            if (raw.LengthSq < 0.0001f) return Vec2.Zero;
            float angle = (float)Math.Atan2(raw.Y, raw.X);
            float sector = (float)(Math.Round(angle / (Math.PI / 4.0)) * (Math.PI / 4.0));
            return new Vec2((float)Math.Cos(sector), (float)Math.Sin(sector));
        }

        private void ClearEnemyProjectilesInRadius(float radius)
        {
            float rSq = radius * radius;
            for (int i = Projectiles.Count - 1; i >= 0; i--)
            {
                var p = Projectiles[i];
                if (p.IsPlayer) continue;
                float dx = p.X - PlayerX, dy = p.Y - PlayerY;
                if (dx * dx + dy * dy <= rSq) Projectiles.RemoveAt(i);
            }
        }

        #endregion

        #region Waves & Events

        private void UpdateWavesAndEvents()
        {
            float elapsed = ElapsedSeconds;
            int chapRaw = (int)(elapsed / GameCatalog.StandardDurationSec);
            if (chapRaw != _lastScheduleChapter)
            {
                _lastScheduleChapter = chapRaw;
                _firedEvents.Clear();
                _firedWarnings.Clear();
            }

            float chapSec = StatCalculator.ComputeChapterTemplateSec(elapsed);
            int kEff = StatCalculator.ComputeEffectiveChapter(elapsed);

            // 5s sub-wave spawn rhythm for brisk action from second 1
            int subWave = chapRaw * 180 + (int)(chapSec / 5f);
            if (subWave != _lastWaveWindow)
            {
                _lastWaveWindow = subWave;
                int waveCount = StatCalculator.ComputeWaveSpawnCount(chapSec, kEff, ComputeCurseBonus());
                int count = subWave == 0
                    ? 6
                    : (subWave % 2 == 0 ? Math.Max(2, (waveCount + 1) / 2) : Math.Max(2, waveCount / 2));
                int phaseIdx = StatCalculator.ComputePhaseIndex(chapSec);
                for (int i = 0; i < count; i++)
                {
                    if (Enemies.Count >= GameCatalog.EnemyCap) break;
                    string eid = PickEnemyForPhaseAndTide(phaseIdx, kEff);
                    SpawnEnemyAtRing(eid, EnemyKind.Normal, false);
                }
            }

            // Fixed Chest01
            foreach (int sec in GameCatalog.Chest01FixedSec)
            {
                string key = $"C1_{sec}";
                if (chapSec >= sec && !_firedEvents.Contains(key))
                {
                    _firedEvents.Add(key);
                    SpawnChestAtSafeRing("CHEST01");
                }
            }

            // Fixed Chest02
            foreach (int sec in GameCatalog.Chest02FixedSec)
            {
                string key = $"C2_{sec}";
                if (chapSec >= sec && !_firedEvents.Contains(key))
                {
                    _firedEvents.Add(key);
                    SpawnChestAtSafeRing("CHEST02");
                }
            }

            // Normal Elites (with 1.5s warning)
            foreach (int sec in GameCatalog.EliteNormalSec)
            {
                CheckEventWarning($"ENW_{sec}", chapSec, sec, false, "掌勺大厨要来啦！");
                string key = $"EN_{sec}";
                if (chapSec >= sec && !_firedEvents.Contains(key))
                {
                    _firedEvents.Add(key);
                    if (Enemies.Count < GameCatalog.EnemyCap)
                    {
                        SpawnEnemyAtRing("EL01", EnemyKind.Elite, false);
                        Events.Add(new FxEvent { Type = FxEventType.EliteWarning, Text = "掌勺大厨来了！" });
                    }
                }
            }

            // Enhanced Elites
            foreach (int sec in GameCatalog.EliteEnhancedSec)
            {
                CheckEventWarning($"EEW_{sec}", chapSec, sec, false, "亮灯精英要来啦！");
                string key = $"EE_{sec}";
                if (chapSec >= sec && !_firedEvents.Contains(key))
                {
                    _firedEvents.Add(key);
                    if (Enemies.Count < GameCatalog.EnemyCap)
                    {
                        SpawnEnemyAtRing("EL01", EnemyKind.Elite, true);
                        Events.Add(new FxEvent { Type = FxEventType.EliteWarning, Text = "亮灯掌勺大厨登场！" });
                    }
                }
            }

            // Optional Boss B01
            CheckEventWarning("BW_810", chapSec, GameCatalog.BossFixedSec, true, "压轴大咖 · 花灯大王要登场啦！");
            if (chapSec >= GameCatalog.BossFixedSec && !_firedEvents.Contains("B01_810"))
            {
                _firedEvents.Add("B01_810");
                bool bossAlive = Enemies.Any(e => e.Alive && e.DefId == "B01");
                if (!bossAlive && Enemies.Count < GameCatalog.EnemyCap)
                {
                    SpawnEnemyAtRing("B01", EnemyKind.Boss, false);
                    Events.Add(new FxEvent { Type = FxEventType.BossWarning, Text = "花灯大王登场，注意躲开环弹！" });
                }
            }
        }

        private void CheckEventWarning(string key, float chapSec, int dueSec, bool isBoss, string text)
        {
            if (chapSec >= dueSec - 1.5f && chapSec < dueSec && !_firedWarnings.Contains(key))
            {
                _firedWarnings.Add(key);
                ActiveWarningIsBoss = isBoss;
                ActiveWarningText = text;
                ActiveWarningTimer = 1.5f;
                Events.Add(new FxEvent { Type = isBoss ? FxEventType.BossWarning : FxEventType.EliteWarning, Text = text });
            }
        }

        private string PickEnemyForPhaseAndTide(int phaseIdx, int kEff)
        {
            int tide = kEff % 4; // 0 balanced, 1 fast, 2 armor, 3 siege
            int total = 0;
            int[] weights = new int[12];
            for (int i = 0; i < 12; i++)
            {
                int w = GameCatalog.PhaseWeights[i, phaseIdx];
                if (w > 0)
                {
                    string id = GameCatalog.NativeNormalEnemyIds[i];
                    bool boost = (tide == 1 && (id == "E02" || id == "E03" || id == "E08" || id == "E12")) ||
                                 (tide == 2 && (id == "E04" || id == "E09" || id == "E11")) ||
                                 (tide == 3 && (id == "E06" || id == "E07" || id == "E10"));
                    if (boost) w = (int)Math.Round(w * 1.5f);
                }
                weights[i] = w;
                total += w;
            }
            if (total <= 0) return "E01";
            int roll = Rng.Spawn.Range(total);
            int acc = 0;
            for (int i = 0; i < 12; i++)
            {
                acc += weights[i];
                if (roll < acc) return GameCatalog.NativeNormalEnemyIds[i];
            }
            return "E01";
        }

        public EnemyState SpawnEnemyAtRing(string defId, EnemyKind kind, bool isEnhanced, float? overrideX = null, float? overrideY = null)
        {
            var def = GameCatalog.Enemies[defId];
            float dx, dy;
            if (overrideX.HasValue && overrideY.HasValue)
            {
                dx = overrideX.Value - PlayerX;
                dy = overrideY.Value - PlayerY;
            }
            else
            {
                // Spawn strictly outside the 45-degree portrait camera frustum around the player (tight margin for snappy walk-in)
                float sideRoll = Rng.Spawn.NextFloat();
                if (sideRoll < 0.75f)
                {
                    // Left / right off-screen flanks for brisk 2-3s walk-in
                    dy = Rng.Spawn.Range(-820f, 1050f);
                    float minX = 680f + Math.Max(0f, dy) * 0.14f;
                    dx = (Rng.Spawn.NextFloat() < 0.5f ? -1f : 1f) * (minX + Rng.Spawn.Range(30f, 130f));
                }
                else if (sideRoll < 0.90f)
                {
                    // Bottom off-screen edge
                    dx = Rng.Spawn.Range(-660f, 660f);
                    dy = -(1220f + Rng.Spawn.Range(40f, 160f));
                }
                else
                {
                    // Top off-screen far horizon
                    dx = Rng.Spawn.Range(-820f, 820f);
                    dy = 2100f + Rng.Spawn.Range(40f, 160f);
                }
            }
            float sx = overrideX ?? (PlayerX + dx);
            float sy = overrideY ?? (PlayerY + dy);

            StatCalculator.ComputeEnemyStats(def, ElapsedSeconds, ComputeCurseBonus(), isEnhanced, out int hp, out int dmg, out float spd);
            bool noDrop = kind == EnemyKind.Summon || kind == EnemyKind.Split;
            var e = new EnemyState
            {
                Handle = _nextHandle++,
                DefId = defId,
                Kind = kind,
                IsEnhanced = isEnhanced,
                X = sx,
                Y = sy,
                Hp = hp,
                MaxHp = hp,
                Damage = dmg,
                BaseSpeed = spd,
                Armor = def.Armor,
                Xp = kind == EnemyKind.Split ? 1 : def.Xp,
                FortuneChance = noDrop ? 0f : def.FortuneChance,
                FortuneAmount = noDrop ? 0 : (isEnhanced ? 45 : def.FortuneAmount),
                Radius = kind == EnemyKind.Split ? def.Radius * 0.72f : def.Radius,
                ActionTimer = defId == "E06" ? 3f : defId == "E07" ? 6f : defId == "E09" ? 8f : defId == "E10" ? 2f : defId == "E12" ? 4f : defId == "EL01" ? 6f : defId == "B01" ? 4f : 0f,
                SecondaryTimer = defId == "EL01" ? 12f : defId == "B01" ? 10f : 0f
            };
            Enemies.Add(e);
            MarkDiscovery(defId);
            return e;
        }

        private void SpawnChestAtSafeRing(string chestId)
        {
            // Enforce max 2 of same chest type on field
            var existing = Pickups.Where(p => p.Alive && p.ItemId == chestId).OrderByDescending(p => p.Age).ToList();
            if (existing.Count >= 2)
            {
                existing[0].Alive = false;
                Pickups.Remove(existing[0]);
            }

            float angle = Rng.Chests.Range(0f, (float)(Math.PI * 2.0));
            float dist = Rng.Chests.Range(240f, 320f);
            SpawnPickup(chestId, PlayerX + (float)Math.Cos(angle) * dist, PlayerY + (float)Math.Sin(angle) * dist, 1);
            MarkDiscovery(chestId);
        }

        private void SpawnPickup(string itemId, float x, float y, int value)
        {
            if (itemId == "ITEM01" || itemId == "ITEM02")
            {
                int nonChest = Pickups.Count(p => p.Alive && (p.ItemId == "ITEM01" || p.ItemId == "ITEM02" || p.ItemId == "ITEM03"));
                if (nonChest >= GameCatalog.PickupCap)
                {
                    PickupState nearest = null;
                    float bestSq = float.MaxValue;
                    foreach (var p in Pickups)
                    {
                        if (!p.Alive || p.ItemId != itemId) continue;
                        float dx = p.X - x, dy = p.Y - y;
                        float dsq = dx * dx + dy * dy;
                        if (dsq < bestSq) { bestSq = dsq; nearest = p; }
                    }
                    if (nearest != null) { nearest.Value += value; return; }
                }
            }
            Pickups.Add(new PickupState { Handle = _nextHandle++, ItemId = itemId, X = x, Y = y, Value = value });
        }

        #endregion

        #region Enemies AI

        private void UpdateEnemies(float dt)
        {
            for (int i = Enemies.Count - 1; i >= 0; i--)
            {
                var e = Enemies[i];
                if (!e.Alive) { Enemies.RemoveAt(i); continue; }

                if (e.HitFlashTimer > 0f) e.HitFlashTimer -= dt;
                if (e.HitReactionTimer > 0f) e.HitReactionTimer -= dt;
                if (e.ContactTimer > 0f) e.ContactTimer -= dt;
                if (e.SlowTimer > 0f) { e.SlowTimer -= dt; if (e.SlowTimer <= 0f) e.SlowPct = 0f; }
                if (e.StunTimer > 0f) e.StunTimer -= dt;
                if (e.StunImmunityTimer > 0f) e.StunImmunityTimer -= dt;
                if (e.VulnTimer > 0f) { e.VulnTimer -= dt; if (e.VulnTimer <= 0f) e.VulnBonus = 0f; }
                if (e.HasteTimer > 0f) e.HasteTimer -= dt;

                float dx = PlayerX - e.X;
                float dy = PlayerY - e.Y;
                float dist = (float)Math.Sqrt(dx * dx + dy * dy);
                float nx = dist > 1e-4f ? dx / dist : 1f;
                float ny = dist > 1e-4f ? dy / dist : 0f;

                // Despawn far normal enemies
                if (e.Kind == EnemyKind.Normal && dist > DespawnDist)
                {
                    Enemies.RemoveAt(i);
                    continue;
                }

                // Active pull displacement (W15/WE15)
                if (e.PullTimer > 0f)
                {
                    e.PullTimer -= dt;
                    float pullStep = 420f * dt;
                    float pdx = e.PullTargetX - e.X, pdy = e.PullTargetY - e.Y;
                    float pd = (float)Math.Sqrt(pdx * pdx + pdy * pdy);
                    if (pd > 2f)
                    {
                        float step = Math.Min(pullStep, pd);
                        e.X += (pdx / pd) * step;
                        e.Y += (pdy / pd) * step;
                    }
                    // Path collision dmg against nearby enemies (index loop safe against E05 split!)
                    int otherCount = Enemies.Count;
                    for (int oi = 0; oi < otherCount; oi++)
                    {
                        var other = Enemies[oi];
                        if (!other.Alive || other.Handle == e.Handle) continue;
                        float ox = other.X - e.X, oy = other.Y - e.Y;
                        float r = e.Radius + other.Radius;
                        if (ox * ox + oy * oy <= r * r && e.PullCollisionDmg > 0f)
                        {
                            DamageEnemy(other, e.PullCollisionDmg, 0f, 0f, 0f, 0f);
                        }
                    }
                    continue;
                }

                if (e.StunTimer > 0f) continue;

                float moveMult = (1f - Math.Min(0.60f, e.SlowPct)) * (e.HasteTimer > 0f ? 1.20f : 1f);
                float spd = e.BaseSpeed * 1.45f * moveMult;
                e.MoveDirX = nx;
                e.MoveDirY = ny;

                // Special behaviors
                if (e.DefId == "E03") // Charger
                {
                    if (e.DashTimer > 0f)
                    {
                        e.DashTimer -= dt;
                        e.MoveDirX = e.DashDirX;
                        e.MoveDirY = e.DashDirY;
                        e.X += e.DashDirX * 340f * dt;
                        e.Y += e.DashDirY * 340f * dt;
                    }
                    else if (e.TelegraphTimer > 0f)
                    {
                        e.TelegraphTimer -= dt;
                        if (e.TelegraphTimer <= 0f) { e.DashTimer = 0.4f; e.ActionTimer = 3.0f; }
                    }
                    else
                    {
                        e.ActionTimer -= dt;
                        e.X += nx * spd * dt; e.Y += ny * spd * dt;
                        if (e.ActionTimer <= 0f && dist <= 320f)
                        {
                            e.DashDirX = nx; e.DashDirY = ny;
                            e.TelegraphTimer = 0.6f;
                            GroundZones.Add(new GroundZoneState { Handle = _nextHandle++, IsPlayer = false, Kind = "dash_warn", X = e.X, Y = e.Y, Angle = (float)Math.Atan2(ny, nx), Length = 120f, Width = 28f, Life = 0.6f, MaxLife = 0.6f });
                        }
                    }
                }
                else if (e.DefId == "E06") // Ranged slingshot
                {
                    float moveDir = dist < 240f ? -0.6f : dist > 340f ? 1f : 0f;
                    e.X += nx * spd * moveDir * dt; e.Y += ny * spd * moveDir * dt;
                    e.ActionTimer -= dt;
                    if (e.ActionTimer <= 0f && dist <= 450f)
                    {
                        e.ActionTimer = 3.0f;
                        SpawnEnemyProjectile(e.X, e.Y, nx * 260f, ny * 260f, e.Damage, 3.0f, 10f);
                    }
                }
                else if (e.DefId == "E07") // Hotpot hazard
                {
                    e.X += nx * spd * dt; e.Y += ny * spd * dt;
                    e.ActionTimer -= dt;
                    if (e.ActionTimer <= 0f)
                    {
                        e.ActionTimer = 6.0f;
                        AddEnemyHeatZone(e.X, e.Y, e.Damage * 0.5f);
                    }
                }
                else if (e.DefId == "E08") // Pinwheel curve
                {
                    float tx = -ny * 0.45f, ty = nx * 0.45f;
                    var d = new Vec2(nx + tx, ny + ty).Normalized();
                    e.X += d.X * spd * dt; e.Y += d.Y * spd * dt;
                }
                else if (e.DefId == "E09") // Suona haste aura
                {
                    e.X += nx * spd * dt; e.Y += ny * spd * dt;
                    e.ActionTimer -= dt;
                    if (e.ActionTimer <= 0f)
                    {
                        e.ActionTimer = 8.0f;
                        foreach (var other in Enemies)
                        {
                            if (!other.Alive || other.Handle == e.Handle) continue;
                            if (other.Kind == EnemyKind.Summon || other.Kind == EnemyKind.Split) continue;
                            float odx = other.X - e.X, ody = other.Y - e.Y;
                            if (odx * odx + ody * ody <= 250f * 250f) other.HasteTimer = 3.0f;
                        }
                    }
                }
                else if (e.DefId == "E10") // Sticky sugar trail (slows player only)
                {
                    e.X += nx * spd * dt; e.Y += ny * spd * dt;
                    e.ActionTimer -= dt;
                    if (e.ActionTimer <= 0f)
                    {
                        e.ActionTimer = 2.0f;
                        GroundZones.Add(new GroundZoneState { Handle = _nextHandle++, IsPlayer = false, Kind = "e10_glue", X = e.X, Y = e.Y, Width = 70f, Length = 120f, Radius = 45f, Angle = (float)Math.Atan2(ny, nx), Life = 2.0f, MaxLife = 2.0f, SlowPct = 0.20f });
                    }
                }
                else if (e.DefId == "E12") // Kite blink
                {
                    if (e.TelegraphTimer > 0f)
                    {
                        e.TelegraphTimer -= dt;
                        if (e.TelegraphTimer <= 0f)
                        {
                            e.X = e.BlinkTargetX; e.Y = e.BlinkTargetY;
                            e.ActionTimer = 4.0f;
                        }
                    }
                    else
                    {
                        e.X += nx * spd * dt; e.Y += ny * spd * dt;
                        e.ActionTimer -= dt;
                        if (e.ActionTimer <= 0f && dist > 150f)
                        {
                            float step = Math.Min(180f, Math.Max(0f, dist - 120f));
                            e.BlinkTargetX = e.X + nx * step;
                            e.BlinkTargetY = e.Y + ny * step;
                            e.TelegraphTimer = 0.6f;
                            GroundZones.Add(new GroundZoneState { Handle = _nextHandle++, IsPlayer = false, Kind = "blink_warn", X = e.BlinkTargetX, Y = e.BlinkTargetY, Radius = 24f, Life = 0.6f, MaxLife = 0.6f });
                        }
                    }
                }
                else if (e.DefId == "EL01") // Chef elite
                {
                    e.X += nx * spd * dt; e.Y += ny * spd * dt;
                    e.ActionTimer -= dt;
                    if (e.ActionTimer <= 0f && dist <= 260f)
                    {
                        e.ActionTimer = 6.0f;
                        GroundZones.Add(new GroundZoneState { Handle = _nextHandle++, IsPlayer = false, Kind = "slam_warn", X = PlayerX, Y = PlayerY, Radius = 100f, Windup = 0.8f, Life = 1.0f, MaxLife = 1.0f, TickInterval = 0.5f, Damage = e.Damage });
                    }
                    e.SecondaryTimer -= dt;
                    if (e.SecondaryTimer <= 0f)
                    {
                        e.SecondaryTimer = 12.0f;
                        for (int s = 0; s < 3 && Enemies.Count < GameCatalog.EnemyCap; s++)
                        {
                            float a = s * 2.094f;
                            SpawnEnemyAtRing("E02", EnemyKind.Summon, false, e.X + (float)Math.Cos(a) * 65f, e.Y + (float)Math.Sin(a) * 65f);
                        }
                    }
                }
                else if (e.DefId == "B01") // Boss Lantern King
                {
                    e.X += nx * spd * dt; e.Y += ny * spd * dt;
                    e.ActionTimer -= dt;
                    if (e.ActionTimer <= 0f)
                    {
                        e.ActionTimer = 4.0f;
                        for (int b = 0; b < 8; b++)
                        {
                            float a = b * (float)(Math.PI * 2.0 / 8.0);
                            SpawnEnemyProjectile(e.X, e.Y, (float)Math.Cos(a) * 160f, (float)Math.Sin(a) * 160f, Math.Max(1, e.Damage / 2), 4.0f, 13f);
                        }
                    }
                    e.SecondaryTimer -= dt;
                    if (e.SecondaryTimer <= 0f)
                    {
                        e.SecondaryTimer = 10.0f;
                        for (int s = 0; s < 4 && Enemies.Count < GameCatalog.EnemyCap; s++)
                        {
                            float a = s * (float)(Math.PI * 0.5);
                            SpawnEnemyAtRing("E02", EnemyKind.Summon, false, e.X + (float)Math.Cos(a) * 80f, e.Y + (float)Math.Sin(a) * 80f);
                        }
                    }
                    if (dist > 500f)
                    {
                        e.FarAwayTimer += dt;
                        if (e.FarAwayTimer >= 3.0f)
                        {
                            e.FarAwayTimer = 0f;
                            e.X += nx * 240f; e.Y += ny * 240f;
                        }
                    }
                    else e.FarAwayTimer = 0f;
                }
                else
                {
                    e.X += nx * spd * dt; e.Y += ny * spd * dt;
                }

                if (Math.Abs(nx) > 0.05f) e.FacingLeft = nx < 0f;

                // Soft enemy contact hit on player
                float hitR = e.Radius + PlayerRadius;
                if (dist <= hitR && e.ContactTimer <= 0f)
                {
                    e.ContactTimer = 0.8f;
                    HitPlayer(e.Damage);
                }
            }
        }

        private void AddEnemyHeatZone(float x, float y, float dmg)
        {
            if (GroundZones.Count >= GameCatalog.GroundZoneCap) return;
            GroundZones.Add(new GroundZoneState
            {
                Handle = _nextHandle++,
                IsPlayer = false,
                Kind = "e07_heat",
                X = x,
                Y = y,
                Radius = 90f,
                Windup = 0.7f,
                Life = 3.7f,
                MaxLife = 3.7f,
                TickInterval = 0.5f,
                TickTimer = 0f,
                Damage = Math.Max(1f, (float)Math.Floor(dmg))
            });
        }

        private void SpawnEnemyProjectile(float x, float y, float vx, float vy, float dmg, float life, float radius)
        {
            if (Projectiles.Count(p => !p.IsPlayer) >= GameCatalog.EnemyProjectileCap) return;
            Projectiles.Add(new ProjectileState
            {
                Handle = _nextHandle++,
                IsPlayer = false,
                VisualId = "enemy_orb",
                X = x,
                Y = y,
                Vx = vx,
                Vy = vy,
                Damage = Math.Max(1f, dmg),
                Life = life,
                MaxLife = life,
                Radius = radius
            });
        }

        public void HitPlayer(int rawEnemyDamage)
        {
            if (PlayerInvulnTimer > 0f || Phase != RunPhase.Active) return;
            int dmg = StatCalculator.ComputePlayerHitDamage(rawEnemyDamage, ComputeArmor());
            PlayerHp = Math.Max(0, PlayerHp - dmg);
            TookEnemyDamage = true;
            PlayerInvulnTimer = 0.5f;
            PlayerHitAnimTimer = 0.25f;
            Events.Add(new FxEvent { Type = FxEventType.PlayerHit, X = PlayerX, Y = PlayerY, Value = dmg });
            Events.Add(new FxEvent { Type = FxEventType.ScreenShake, Value = 4f });
        }

        #endregion

        #region Weapons & Combat

        private void UpdateWeapons(float dt)
        {
            float cdRed = ComputeCooldownReduction();
            float atkSpd = ComputeAttackSpeedMult();

            foreach (var slot in Weapons)
            {
                var def = GameCatalog.Weapons[slot.WeaponId];
                if (slot.IsCharging)
                {
                    slot.ChargeTimer -= dt;
                    if (slot.ChargeTimer <= 0f)
                    {
                        slot.IsCharging = false;
                        FireWeapon(slot, def);
                    }
                    continue;
                }

                slot.CooldownTimer -= dt;
                if (slot.CooldownTimer > 0f) continue;

                // Nearest-targeting weapons retry every 0.2s if no target exists
                if ((def.Targeting == TargetingType.Nearest) && Enemies.Count == 0)
                {
                    slot.CooldownTimer = 0.2f;
                    continue;
                }

                float localCd = def.IsGunTag ? Hero.LocalGunCooldownMult : 1f;
                if (def.Id == "W09") localCd *= Math.Max(0.35f, 1f - 0.06f * GetExclusivePassiveLv("SI04"));
                float baseCd = slot.Evolved ? def.EvolvedCooldown : def.BaseCooldown;
                slot.CooldownTimer = StatCalculator.ComputeWeaponCooldown(baseCd, cdRed, localCd, atkSpd);

                if (def.Id == "W12")
                {
                    slot.IsCharging = true;
                    slot.ChargeTimer = slot.Evolved ? 0.60f : (slot.Level >= 2 ? 0.70f : 0.80f);
                }
                else
                {
                    FireWeapon(slot, def);
                }
            }
        }

        private EnemyState FindNearestEnemy(float maxRange, HashSet<int> exclude = null)
        {
            EnemyState best = null;
            float bestSq = maxRange * maxRange;
            foreach (var e in Enemies)
            {
                if (!e.Alive) continue;
                if (exclude != null && exclude.Contains(e.Handle)) continue;
                float dx = e.X - PlayerX, dy = e.Y - PlayerY;
                float dsq = dx * dx + dy * dy;
                if (dsq <= bestSq) { bestSq = dsq; best = e; }
            }
            return best;
        }

        private float GetWeaponLocalDmgMult(WeaponDef def)
        {
            float m = 1f;
            if (def.Id == "W09")
            {
                m *= Hero.LocalW09DamageMult;
                m *= 1f + 0.10f * GetExclusivePassiveLv("SI01");
            }
            return m;
        }

        private void FireWeapon(WeaponSlotState slot, WeaponDef def)
        {
            PlayerAttackAnimTimer = 0.20f;
            bool evo = slot.Evolved;
            float baseDmg = evo ? def.EvolvedDamage : def.BaseDamage;
            float might = ComputeMightMult();
            float area = ComputeAreaMult() * (def.Id == "W09" ? (1f + 0.10f * GetExclusivePassiveLv("SI02")) : 1f);
            float pspd = ComputeProjSpeedMult() * (def.Id == "W09" ? (1f + 0.10f * GetExclusivePassiveLv("SI03")) : 1f);
            float dur = ComputeDurationMult();
            float rng = ComputeAttackRangeMult();
            int amt = def.AffectedByAmount ? ComputeAmountBonus() : 0;
            float localDmg = GetWeaponLocalDmgMult(def);
            float dmgForHit = baseDmg * (evo ? 1f : (1f + 0.12f * (slot.Level - 1))) * might * localDmg;

            string vis = evo ? def.EvolvedId : def.Id;
            float baseAngle = (float)Math.Atan2(LastMoveDir.Y, LastMoveDir.X);
            var firedEv = new FxEvent { Type = FxEventType.WeaponFired, X = PlayerX, Y = PlayerY, VisualId = vis };
            Events.Add(firedEv);

            switch (def.Id)
            {
                case "W01": // Fan slash / full circle
                {
                    float range = (evo ? 270f : (slot.Level >= 4 ? 245f : 220f)) * area;
                    float arc = evo ? 360f : (slot.Level >= 2 ? 145f : 135f);
                    firedEv.Value = range;
                    ApplyArcDamage(baseAngle, range, arc, dmgForHit, def);
                    if (!evo && slot.Level >= 6)
                        ApplyArcDamage(baseAngle + (float)Math.PI, range, arc, dmgForHit * 0.6f, def);
                    break;
                }
                case "W02": // Tanghulu linear pierce (flies well past viewport edges!)
                {
                    int cnt = (evo ? 5 : (slot.Level >= 6 ? 3 : slot.Level >= 2 ? 2 : 1)) + amt;
                    int pierce = evo ? 6 : (slot.Level >= 4 ? 4 : 3);
                    float spread = evo ? 40f : (slot.Level >= 6 ? 30f : 14f);
                    for (int i = 0; i < cnt; i++)
                    {
                        float a = baseAngle + SpreadOffset(i, cnt, spread);
                        SpawnPlayerProj(vis, PlayerX, PlayerY, a, (evo ? 960f : 840f) * pspd, evo ? 2.20f : 1.95f, 20f * area, dmgForHit, pierce, bounces: evo ? 1 : 0);
                    }
                    break;
                }
                case "W03": // Orbit lanterns
                {
                    int existing = Projectiles.Count(p => p.IsPlayer && p.IsOrbit && (p.VisualId == "W03" || p.VisualId == "WE03"));
                    int cnt = Math.Min(GameCatalog.MaxOrbitCount - existing, (evo ? 4 : (slot.Level >= 6 ? 4 : slot.Level >= 2 ? 3 : 2)) + amt);
                    float rad = (evo ? 185f : (slot.Level >= 4 ? 165f : 145f)) * area;
                    float ospd = (evo ? 280f : (slot.Level >= 6 ? 260f : 240f)) * pspd;
                    for (int i = 0; i < cnt; i++)
                    {
                        float ang = i * (float)(Math.PI * 2.0 / Math.Max(1, cnt));
                        Projectiles.Add(new ProjectileState { Handle = _nextHandle++, IsPlayer = true, VisualId = vis, X = PlayerX, Y = PlayerY, Radius = 26f * area, Damage = dmgForHit, Life = (evo ? 5.5f : 4.2f) * dur, MaxLife = (evo ? 5.5f : 4.2f) * dur, Pierce = 999, IsOrbit = true, OrbitAngle = ang, OrbitRadius = rad, OrbitSpeed = ospd / Math.Max(20f, rad), StunSec = evo ? 0.25f : 0f });
                    }
                    break;
                }
                case "W04": // Boomerang greeting card
                {
                    int cnt = (evo ? 2 : (slot.Level >= 6 ? 2 : 1)) + amt;
                    int pierce = evo ? 8 : (slot.Level >= 2 ? 6 : 5);
                    for (int i = 0; i < cnt; i++)
                    {
                        float a = baseAngle + (i % 2 == 1 ? (float)Math.PI : 0f);
                        Projectiles.Add(new ProjectileState { Handle = _nextHandle++, IsPlayer = true, VisualId = vis, X = PlayerX, Y = PlayerY, Vx = (float)Math.Cos(a) * (evo ? 780f : 700f) * pspd, Vy = (float)Math.Sin(a) * (evo ? 780f : 700f) * pspd, Radius = 24f * area, Damage = dmgForHit, Life = evo ? 2.60f : 2.30f, MaxLife = evo ? 2.60f : 2.30f, Pierce = pierce, Returning = true, VulnerableSec = evo ? 2.0f : 0f, VulnerablePct = evo ? 0.15f : 0f });
                    }
                    break;
                }
                case "W05": // Sugar frost ground zones
                {
                    int cnt = (evo ? 3 : (slot.Level >= 2 ? 3 : 2)) + amt;
                    int activeZones = GroundZones.Count(z => z.IsPlayer && z.Kind == "sugar");
                    cnt = Math.Min(cnt, Math.Max(0, GameCatalog.MaxZoneCount - activeZones));
                    float rad = (evo ? 165f : (slot.Level >= 4 ? 145f : 125f)) * area;
                    float life = (evo ? 4.8f : (slot.Level >= 6 ? 4.2f : 3.6f)) * dur;
                    for (int i = 0; i < cnt; i++)
                    {
                        var tgt = FindNearestEnemy(580f * rng);
                        float zx = tgt != null ? tgt.X + Rng.Spawn.Range(-70f, 70f) : PlayerX + Rng.Spawn.Range(-340f, 340f);
                        float zy = tgt != null ? tgt.Y + Rng.Spawn.Range(-70f, 70f) : PlayerY + Rng.Spawn.Range(-340f, 340f);
                        GroundZones.Add(new GroundZoneState { Handle = _nextHandle++, IsPlayer = true, Kind = "sugar", X = zx, Y = zy, Radius = rad, Life = life, MaxLife = life, TickInterval = 0.5f, Damage = dmgForHit, SlowPct = evo ? 0.20f : 0f });
                    }
                    break;
                }
                case "W06": // Firecracker orbit / homing bomb
                {
                    int cnt = (evo ? 3 : (slot.Level >= 2 ? 2 : 1)) + amt;
                    for (int i = 0; i < cnt; i++)
                    {
                        if (evo)
                        {
                            float a = baseAngle + SpreadOffset(i, cnt, 40f);
                            var p = SpawnPlayerProj(vis, PlayerX, PlayerY, a, 480f * pspd, 5.5f * dur, 26f * area, dmgForHit, 0);
                            p.Homing = true; p.ExplodeOnEnd = true; p.ExplodeRadius = 145f * area;
                        }
                        else
                        {
                            float ang = i * (float)(Math.PI * 2.0 / Math.Max(1, cnt));
                            float rad = (slot.Level >= 4 ? 255f : 220f) * area;
                            Projectiles.Add(new ProjectileState { Handle = _nextHandle++, IsPlayer = true, VisualId = vis, X = PlayerX, Y = PlayerY, Radius = 24f * area, Damage = dmgForHit, Life = 4.5f * dur, MaxLife = 4.5f * dur, Pierce = 999, IsOrbit = true, OrbitAngle = ang, OrbitRadius = rad, OrbitSpeed = (340f * pspd) / Math.Max(20f, rad), ExplodeOnEnd = slot.Level >= 6, ExplodeRadius = 145f * area });
                        }
                    }
                    break;
                }
                case "W07": // Hand warmer aura
                {
                    float rad = (evo ? 235f : (slot.Level >= 2 ? 195f : 165f)) * area;
                    firedEv.Value = rad;
                    float slow = evo ? 0.35f : (slot.Level >= 4 ? 0.30f : 0.20f);
                    float vuln = evo ? 0.15f : (slot.Level >= 6 ? 0.10f : 0f);
                    ApplyRadialDamage(PlayerX, PlayerY, rad, dmgForHit, slowPct: slow, slowSec: 0.9f, vulnPct: vuln, vulnSec: 0.9f);
                    break;
                }
                case "W08": // Giant firecracker
                {
                    int cnt = (evo ? 2 : (slot.Level >= 4 ? 2 : 1)) + amt;
                    float rad = (evo ? 200f : (slot.Level >= 2 ? 175f : 155f)) * area;
                    if (evo)
                    {
                        for (int i = 0; i < cnt; i++)
                        {
                            float d = 200f + 160f * i;
                            float bx = PlayerX + (float)Math.Cos(baseAngle) * d;
                            float by = PlayerY + (float)Math.Sin(baseAngle) * d;
                            ExplodeAt(bx, by, rad, dmgForHit);
                            GroundZones.Add(new GroundZoneState { Handle = _nextHandle++, IsPlayer = true, Kind = "fire", X = bx, Y = by, Radius = 135f * area, Life = 2.5f * dur, MaxLife = 2.5f * dur, TickInterval = 0.5f, Damage = 12f * might });
                        }
                    }
                    else
                    {
                        for (int i = 0; i < cnt; i++)
                        {
                            float a = baseAngle + SpreadOffset(i, cnt, 20f);
                            var p = SpawnPlayerProj(vis, PlayerX, PlayerY, a, 540f * pspd, 1.15f, 24f * area, dmgForHit, 0);
                            p.ExplodeOnEnd = true; p.ExplodeRadius = rad; p.SpawnFireZone = slot.Level >= 6;
                        }
                    }
                    break;
                }
                case "W09": // Scissors ricochet
                {
                    int cnt = (evo ? 8 : (slot.Level >= 6 ? 3 : 1)) + amt;
                    int bounces = evo ? 6 : (slot.Level >= 2 ? 4 : 3);
                    var tgt = FindNearestEnemy(680f * rng);
                    float ang = tgt != null ? (float)Math.Atan2(tgt.Y - PlayerY, tgt.X - PlayerX) : baseAngle;
                    for (int i = 0; i < cnt; i++)
                    {
                        float a = evo ? (i * (float)(Math.PI * 2.0 / cnt)) : (ang + SpreadOffset(i, cnt, 40f));
                        float r = (slot.Level >= 4 || evo) ? (i % 2 == 0 ? 48f : 26f) : 32f;
                        float sp = (evo ? 680f : 620f) * pspd * ((slot.Level >= 4 || evo) ? (i % 2 == 0 ? 0.85f : 1.35f) : 1f);
                        SpawnPlayerProj(vis, PlayerX, PlayerY, a, sp, evo ? 3.8f : 3.2f, r * area, dmgForHit, bounces, bounces: bounces);
                    }
                    break;
                }
                case "W10": // Salvo cannon / jelly bean shooter
                {
                    int shots = (evo ? 8 : (slot.Level >= 2 ? 4 : 3)) + amt;
                    int pierce = evo ? 3 : (slot.Level >= 4 ? 2 : 1);
                    float interval = evo ? 0.08f : 0.075f;
                    for (int i = 0; i < shots; i++)
                    {
                        int idx = i;
                        _delayedActions.Enqueue(new DelayedAction
                        {
                            Timer = idx * interval,
                            Callback = () =>
                            {
                                var t = FindNearestEnemy((evo ? 760f : 680f) * rng);
                                float a = t != null ? (float)Math.Atan2(t.Y - PlayerY, t.X - PlayerX) : baseAngle;
                                SpawnPlayerProj(vis, PlayerX, PlayerY, a, (evo ? 960f : 880f) * pspd, evo ? 1.65f : 1.45f, 16f * area, dmgForHit, pierce);
                            }
                        });
                    }
                    break;
                }
                case "W11": // Feather duster knockback fan
                {
                    var tgt = FindNearestEnemy(520f * rng);
                    float ang = tgt != null ? (float)Math.Atan2(tgt.Y - PlayerY, tgt.X - PlayerX) : baseAngle;
                    int cnt = (evo ? 12 : (slot.Level >= 2 ? 7 : 5)) + amt;
                    float arc = evo ? 95f : (slot.Level >= 4 ? 75f : 55f);
                    float kb = evo ? 85f : 65f;
                    int pierce = evo ? 2 : 1;
                    for (int i = 0; i < cnt; i++)
                    {
                        float a = ang + SpreadOffset(i, cnt, arc);
                        var p = SpawnPlayerProj(vis, PlayerX, PlayerY, a, (evo ? 880f : 780f) * pspd, evo ? 1.15f : 1.00f, 18f * area, dmgForHit, pierce);
                        p.KnockbackPx = kb; p.SplitOnKill = evo;
                    }
                    break;
                }
                case "W12": // Couplet brush piercing beam
                {
                    var tgt = FindNearestEnemy((evo ? 1150f : 960f) * rng);
                    if (tgt == null) return;
                    float ang = (float)Math.Atan2(tgt.Y - PlayerY, tgt.X - PlayerX);
                    float len = (evo ? 1150f : 960f) * rng;
                    float wid = (evo ? 52f : (slot.Level >= 4 ? 46f : 38f)) * area;
                    ApplyBeamDamage(PlayerX, PlayerY, ang, len, wid, dmgForHit);
                    Projectiles.Add(new ProjectileState { Handle = _nextHandle++, IsPlayer = true, VisualId = vis, X = PlayerX, Y = PlayerY, IsBeam = true, BeamAngle = ang, BeamLength = len, BeamWidth = wid, Life = 0.25f, MaxLife = 0.25f });
                    if (evo || slot.Level >= 6)
                    {
                        float subLen = evo ? 640f : 360f;
                        float subPct = evo ? 0.70f : 0.45f;
                        ApplyBeamDamage(tgt.X, tgt.Y, ang + 0.785f, subLen, 28f * area, dmgForHit * subPct);
                        ApplyBeamDamage(tgt.X, tgt.Y, ang - 0.785f, subLen, 28f * area, dmgForHit * subPct);
                    }
                    break;
                }
                case "W13": // Popping candy bounce bomb
                {
                    var tgt = FindNearestEnemy(620f * rng);
                    float tx = tgt != null ? tgt.X : PlayerX + (float)Math.Cos(baseAngle) * 260f;
                    float ty = tgt != null ? tgt.Y : PlayerY + (float)Math.Sin(baseAngle) * 260f;
                    float rad = (evo ? 185f : (slot.Level >= 4 ? 165f : 145f)) * area;
                    int bounces = evo ? 5 : (slot.Level >= 6 ? 4 : slot.Level >= 2 ? 3 : 2);
                    int cnt = 1 + amt;
                    for (int i = 0; i < cnt; i++)
                    {
                        float ox = tx + Rng.Spawn.Range(-40f, 40f);
                        float oy = ty + Rng.Spawn.Range(-40f, 40f);
                        ExplodeAt(ox, oy, rad, dmgForHit);
                        if (evo) _delayedActions.Enqueue(new DelayedAction { Timer = 0.40f, Callback = () => ExplodeAt(ox, oy, rad * 0.7f, dmgForHit * 0.5f) });
                        float curDmg = dmgForHit, curRad = rad, cx = ox, cy = oy;
                        float decay = (evo || slot.Level >= 6) ? 0.85f : 0.80f;
                        for (int b = 1; b <= bounces; b++)
                        {
                            curDmg *= decay; curRad *= decay;
                            float bd = curDmg, br = curRad;
                            float bx = cx + Rng.Spawn.Range(-180f, 180f), by = cy + Rng.Spawn.Range(-180f, 180f);
                            _delayedActions.Enqueue(new DelayedAction { Timer = 0.35f * b, Callback = () => ExplodeAt(bx, by, br, bd) });
                            cx = bx; cy = by;
                        }
                    }
                    break;
                }
                case "W14": // Sparkler laser beam
                {
                    var tgt = FindNearestEnemy((evo ? 840f : 680f) * rng);
                    float ang = tgt != null ? (float)Math.Atan2(tgt.Y - PlayerY, tgt.X - PlayerX) : baseAngle;
                    float len = (evo ? 840f : 680f) * rng;
                    float wid = (evo ? 36f : (slot.Level >= 4 ? 32f : 26f)) * area;
                    float life = (evo ? 2.4f : (slot.Level >= 2 ? 2.2f : 2.0f)) * dur;
                    ApplyBeamDamage(PlayerX, PlayerY, ang, len, wid, dmgForHit * (life / 0.1f) * 0.35f);
                    Projectiles.Add(new ProjectileState { Handle = _nextHandle++, IsPlayer = true, VisualId = vis, X = PlayerX, Y = PlayerY, IsBeam = true, BeamAngle = ang, BeamLength = len, BeamWidth = wid, Life = 0.45f, MaxLife = 0.45f });
                    if (evo)
                    {
                        ApplyBeamDamage(PlayerX, PlayerY, ang + (float)Math.PI, len, wid, dmgForHit * (life / 0.1f) * 0.35f);
                        Projectiles.Add(new ProjectileState { Handle = _nextHandle++, IsPlayer = true, VisualId = vis, X = PlayerX, Y = PlayerY, IsBeam = true, BeamAngle = ang + (float)Math.PI, BeamLength = len, BeamWidth = wid, Life = 0.45f, MaxLife = 0.45f });
                    }
                    break;
                }
                case "W15": // Reunion ladle hook pull
                {
                    int cnt = (evo ? 3 : 1) + amt;
                    var exclude = new HashSet<int>();
                    for (int i = 0; i < cnt; i++)
                    {
                        var tgt = FindNearestEnemy((evo ? 680f : 580f) * rng, exclude);
                        if (tgt == null) break;
                        exclude.Add(tgt.Handle);
                        float colDmg = dmgForHit * ((evo || slot.Level >= 4) ? 0.75f : 0.50f);
                        DamageEnemy(tgt, dmgForHit, 0f, 0f, (evo || slot.Level >= 6) ? 0.50f : 0f, 0f);
                        if (tgt.DefId != "B01")
                        {
                            float res = tgt.DefId == "E04" || tgt.DefId == "EL01" ? 0.5f : 1f;
                            float pull = (evo ? 260f : 210f) * res;
                            float d = (float)Math.Sqrt((tgt.X - PlayerX) * (tgt.X - PlayerX) + (tgt.Y - PlayerY) * (tgt.Y - PlayerY));
                            if (d > 20f)
                            {
                                float nx = (PlayerX - tgt.X) / d, ny = (PlayerY - tgt.Y) / d;
                                tgt.PullTargetX = tgt.X + nx * Math.Min(pull, d - 18f);
                                tgt.PullTargetY = tgt.Y + ny * Math.Min(pull, d - 18f);
                                tgt.PullTimer = evo ? 0.40f : 0.35f;
                                tgt.PullCollisionDmg = colDmg;
                            }
                        }
                    }
                    break;
                }
                case "W16": // Door god turret
                {
                    var turrets = Projectiles.Where(p => p.IsPlayer && p.IsTurret).ToList();
                    if (turrets.Count >= GameCatalog.MaxTurretCount)
                    {
                        var oldest = turrets.OrderBy(t => t.Life).First();
                        if (oldest.EvolvedTurret) ExplodeAt(oldest.X, oldest.Y, 155f * area, 40f * might);
                        oldest.Life = (evo ? 13f : 10.5f) * dur;
                        oldest.MaxLife = oldest.Life;
                    }
                    else
                    {
                        Projectiles.Add(new ProjectileState { Handle = _nextHandle++, IsPlayer = true, VisualId = vis, X = PlayerX, Y = PlayerY, Radius = 28f, Damage = dmgForHit, Life = (evo ? 13f : 10.5f) * dur, MaxLife = (evo ? 13f : 10.5f) * dur, IsTurret = true, FireTimer = 0.1f, EvolvedTurret = evo, ExplodeOnEnd = evo, ExplodeRadius = 155f * area });
                    }
                    break;
                }
                case "W17": // Wishing lantern missiles
                {
                    int cnt = (evo ? 5 : (slot.Level >= 2 ? 4 : 3)) + amt;
                    for (int i = 0; i < cnt; i++)
                    {
                        bool heavy = !evo && slot.Level >= 6 && i == cnt - 1;
                        float a = i * (float)(Math.PI * 2.0 / Math.Max(1, cnt));
                        var p = SpawnPlayerProj(vis, PlayerX, PlayerY, a, (evo ? 620f : 540f) * pspd, evo ? 3.8f : 3.2f, 22f * area, dmgForHit * (heavy ? 1.5f : 1f), 0);
                        p.Homing = true; p.ExplodeOnEnd = true; p.ExplodeRadius = (evo ? 150f : 125f) * area * (heavy ? 1.3f : 1f); p.SecondaryEcho = evo;
                    }
                    break;
                }
            }
        }

        private ProjectileState SpawnPlayerProj(string vis, float x, float y, float angle, float speed, float life, float radius, float dmg, int pierce, int bounces = 0)
        {
            if (Projectiles.Count(p => p.IsPlayer) >= GameCatalog.PlayerProjectileCap)
            {
                var oldest = Projectiles.FirstOrDefault(p => p.IsPlayer && !p.IsOrbit && !p.IsTurret);
                if (oldest != null) Projectiles.Remove(oldest);
            }
            var pr = new ProjectileState
            {
                Handle = _nextHandle++,
                IsPlayer = true,
                VisualId = vis,
                X = x,
                Y = y,
                Vx = (float)Math.Cos(angle) * speed,
                Vy = (float)Math.Sin(angle) * speed,
                Radius = radius,
                Damage = dmg,
                Life = life,
                MaxLife = life,
                Pierce = pierce,
                BouncesLeft = bounces
            };
            Projectiles.Add(pr);
            return pr;
        }

        private void UpdateProjectiles(float dt)
        {
            for (int i = Projectiles.Count - 1; i >= 0; i--)
            {
                var p = Projectiles[i];
                if (!p.Alive) { Projectiles.RemoveAt(i); continue; }

                p.Life -= dt;
                if (p.Life <= 0f)
                {
                    if (p.ExplodeOnEnd)
                    {
                        float eDmg = p.VisualId == "W06" ? p.Damage * 0.5f : (p.EvolvedTurret ? 30f * ComputeMightMult() : p.Damage);
                        ExplodeAt(p.X, p.Y, p.ExplodeRadius, eDmg);
                        if (p.SpawnFireZone)
                            GroundZones.Add(new GroundZoneState { Handle = _nextHandle++, IsPlayer = true, Kind = "fire", X = p.X, Y = p.Y, Radius = 60f * ComputeAreaMult(), Life = 1.5f, MaxLife = 1.5f, TickInterval = 0.5f, Damage = p.Damage * 0.3f });
                    }
                    Projectiles.RemoveAt(i);
                    continue;
                }

                if (p.IsBeam) continue;

                if (p.IsTurret)
                {
                    p.FireTimer -= dt;
                    if (p.FireTimer <= 0f)
                    {
                        p.FireTimer = p.EvolvedTurret ? 0.50f : 0.48f;
                        p.FiredRounds++;
                        var tgt = FindNearestEnemy((p.EvolvedTurret ? 640f : 560f) * ComputeAttackRangeMult());
                        if (tgt != null)
                        {
                            float a = (float)Math.Atan2(tgt.Y - p.Y, tgt.X - p.X);
                            bool boost = p.FiredRounds % 4 == 0;
                            int shots = p.EvolvedTurret ? 2 : 1;
                            for (int s = 0; s < shots; s++)
                            {
                                SpawnPlayerProj("W16", p.X, p.Y, a + (shots == 2 ? (s == 0 ? -0.08f : 0.08f) : 0f), (p.EvolvedTurret ? 920f : 860f) * ComputeProjSpeedMult(), 1.50f, 15f, p.Damage * (boost ? 1.5f : 1f), boost ? 2 : 1);
                            }
                        }
                    }
                    continue;
                }

                if (p.IsOrbit)
                {
                    p.OrbitAngle += p.OrbitSpeed * dt;
                    p.X = PlayerX + (float)Math.Cos(p.OrbitAngle) * p.OrbitRadius;
                    p.Y = PlayerY + (float)Math.Sin(p.OrbitAngle) * p.OrbitRadius;
                    if (p.HitHandles.Count > 0 && ((int)(p.Life * 60f) % 30 == 0)) p.HitHandles.Clear();
                }
                else
                {
                    if (p.Returning && p.Life < p.MaxLife * 0.5f)
                    {
                        float dx = PlayerX - p.X, dy = PlayerY - p.Y;
                        float d = (float)Math.Sqrt(dx * dx + dy * dy);
                        float sp = (float)Math.Sqrt(p.Vx * p.Vx + p.Vy * p.Vy);
                        if (d > 10f) { p.Vx = dx / d * sp; p.Vy = dy / d * sp; }
                    }
                    if (p.Homing && p.Life < p.MaxLife - 0.15f)
                    {
                        var tgt = FindNearestEnemy(850f);
                        if (tgt != null)
                        {
                            float dx = tgt.X - p.X, dy = tgt.Y - p.Y;
                            float d = (float)Math.Sqrt(dx * dx + dy * dy);
                            float sp = (float)Math.Sqrt(p.Vx * p.Vx + p.Vy * p.Vy);
                            if (d > 5f) { p.Vx = dx / d * sp; p.Vy = dy / d * sp; }
                        }
                    }
                    p.X += p.Vx * dt;
                    p.Y += p.Vy * dt;
                }

                if (!p.IsPlayer)
                {
                    float dx = p.X - PlayerX, dy = p.Y - PlayerY;
                    float r = p.Radius + PlayerRadius;
                    if (dx * dx + dy * dy <= r * r)
                    {
                        HitPlayer((int)p.Damage);
                        Projectiles.RemoveAt(i);
                    }
                    continue;
                }

                // Player projectile hit checks (index loop safe against E05 split!)
                int enemyCount = Enemies.Count;
                for (int ei = 0; ei < enemyCount; ei++)
                {
                    var e = Enemies[ei];
                    if (!e.Alive || p.HitHandles.Contains(e.Handle)) continue;
                    float dx = e.X - p.X, dy = e.Y - p.Y;
                    float r = p.Radius + e.Radius;
                    if (dx * dx + dy * dy > r * r) continue;

                    p.HitHandles.Add(e.Handle);
                    bool killed = DamageEnemy(e, p.Damage, p.KnockbackPx, p.SlowPct, p.StunSec, p.VulnerablePct, p.VulnerableSec);
                    if (p.SplitOnKill && killed)
                    {
                        float a = (float)Math.Atan2(p.Vy, p.Vx);
                        SpawnPlayerProj("WE11", e.X, e.Y, a - 0.4f, 650f, 0.25f, 8f, p.Damage * 0.5f, 0);
                        SpawnPlayerProj("WE11", e.X, e.Y, a + 0.4f, 650f, 0.25f, 8f, p.Damage * 0.5f, 0);
                    }
                    if (p.ExplodeOnEnd && !p.IsOrbit)
                    {
                        ExplodeAt(p.X, p.Y, p.ExplodeRadius, p.Damage);
                        if (p.SecondaryEcho)
                        {
                            float ex = p.X, ey = p.Y, er = p.ExplodeRadius * 0.7f, ed = p.Damage * 0.7f;
                            _delayedActions.Enqueue(new DelayedAction { Timer = 0.60f, Callback = () => ExplodeAt(ex, ey, er, ed) });
                        }
                        if (p.SpawnFireZone)
                            GroundZones.Add(new GroundZoneState { Handle = _nextHandle++, IsPlayer = true, Kind = "fire", X = p.X, Y = p.Y, Radius = 60f * ComputeAreaMult(), Life = 1.5f, MaxLife = 1.5f, TickInterval = 0.5f, Damage = p.Damage * 0.3f });
                        p.Alive = false;
                        break;
                    }
                    if (p.BouncesLeft > 0)
                    {
                        p.BouncesLeft--;
                        var next = FindNearestEnemy(440f, p.HitHandles);
                        if (next != null)
                        {
                            float sp = (float)Math.Sqrt(p.Vx * p.Vx + p.Vy * p.Vy) * (p.VisualId == "W09" || p.VisualId == "WE09" ? 1.15f : 1f);
                            float a = (float)Math.Atan2(next.Y - p.Y, next.X - p.X);
                            p.Vx = (float)Math.Cos(a) * sp; p.Vy = (float)Math.Sin(a) * sp;
                        }
                    }
                    else if (!p.IsOrbit)
                    {
                        if (p.Pierce <= 0) { p.Alive = false; break; }
                        p.Pierce--;
                    }
                }
            }
        }

        private void UpdateGroundZones(float dt)
        {
            for (int i = GroundZones.Count - 1; i >= 0; i--)
            {
                var z = GroundZones[i];
                if (!z.Alive) { GroundZones.RemoveAt(i); continue; }
                z.Life -= dt;
                if (z.Life <= 0f) { GroundZones.RemoveAt(i); continue; }
                if (z.Kind == "dash_warn" || z.Kind == "blink_warn") continue;

                if (z.Windup > 0f) { z.Windup -= dt; continue; }

                float dx = PlayerX - z.X, dy = PlayerY - z.Y;
                if (!z.IsPlayer)
                {
                    if (z.Kind == "e10_glue")
                    {
                        if (dx * dx + dy * dy <= z.Radius * z.Radius) PlayerSlowTimer = 0.35f;
                        continue;
                    }
                    z.TickTimer -= dt;
                    if (z.TickTimer <= 0f)
                    {
                        z.TickTimer = z.TickInterval;
                        if (dx * dx + dy * dy <= (z.Radius + PlayerRadius) * (z.Radius + PlayerRadius))
                            HitPlayer((int)z.Damage);
                    }
                    continue;
                }

                // Player damage zone
                z.TickTimer -= dt;
                if (z.TickTimer <= 0f)
                {
                    z.TickTimer = z.TickInterval;
                    ApplyRadialDamage(z.X, z.Y, z.Radius, z.Damage, z.SlowPct, 0.7f, z.VulnPct, 0.7f);
                }
            }
        }

        private void ApplyArcDamage(float centerAngle, float range, float arcDeg, float rawDmg, WeaponDef def)
        {
            float halfRad = arcDeg * 0.5f * (float)(Math.PI / 180.0);
            float rSq = range * range;
            bool hitAny = false;
            int enemyCount = Enemies.Count;
            for (int ei = 0; ei < enemyCount; ei++)
            {
                var e = Enemies[ei];
                if (!e.Alive) continue;
                float dx = e.X - PlayerX, dy = e.Y - PlayerY;
                if (dx * dx + dy * dy > rSq + e.Radius * e.Radius) continue;
                if (arcDeg < 359f)
                {
                    float ang = (float)Math.Atan2(dy, dx);
                    float diff = Math.Abs(NormalizeAngle(ang - centerAngle));
                    if (diff > halfRad) continue;
                }
                DamageEnemy(e, rawDmg, 42f, 0f, 0f, 0f);
                hitAny = true;
            }
            if (hitAny)
            {
                Events.Add(new FxEvent { Type = FxEventType.ScreenShake, Value = 1.6f });
            }
        }

        private void ApplyBeamDamage(float ox, float oy, float angle, float length, float width, float rawDmg)
        {
            float cx = (float)Math.Cos(angle), cy = (float)Math.Sin(angle);
            float halfW = width * 0.5f;
            int enemyCount = Enemies.Count;
            for (int ei = 0; ei < enemyCount; ei++)
            {
                var e = Enemies[ei];
                if (!e.Alive) continue;
                float rx = e.X - ox, ry = e.Y - oy;
                float proj = rx * cx + ry * cy;
                if (proj < -e.Radius || proj > length + e.Radius) continue;
                float perp = Math.Abs(-rx * cy + ry * cx);
                if (perp <= halfW + e.Radius) DamageEnemy(e, rawDmg, 0f, 0f, 0f, 0f);
            }
        }

        private void ExplodeAt(float x, float y, float radius, float rawDmg)
        {
            Events.Add(new FxEvent { Type = FxEventType.Explosion, X = x, Y = y, Value = radius });
            Events.Add(new FxEvent { Type = FxEventType.ScreenShake, Value = 3f });
            ApplyRadialDamage(x, y, radius, rawDmg);
        }

        private void ApplyRadialDamage(float x, float y, float radius, float rawDmg, float slowPct = 0f, float slowSec = 0f, float vulnPct = 0f, float vulnSec = 0f)
        {
            int enemyCount = Enemies.Count;
            for (int ei = 0; ei < enemyCount; ei++)
            {
                var e = Enemies[ei];
                if (!e.Alive) continue;
                float dx = e.X - x, dy = e.Y - y;
                float r = radius + e.Radius;
                if (dx * dx + dy * dy <= r * r) DamageEnemy(e, rawDmg, 0f, slowPct, 0f, vulnPct, vulnSec, slowSec);
            }
        }

        private bool DamageEnemy(EnemyState e, float rawDmg, float knockbackPx, float slowPct, float stunSec, float vulnPct, float vulnSec = 2.0f, float slowSec = 0.7f)
        {
            if (!e.Alive) return false;
            float vuln = Math.Min(0.40f, e.VulnBonus);
            int finalDmg = Math.Max(1, (int)Math.Floor(rawDmg * (1f + vuln) - e.Armor));
            e.Hp -= finalDmg;
            e.HitFlashTimer = 0.08f;
            e.HitReactionTimer = 0.16f;
            if (e.DefId == "E08") e.HasteTimer = 1.0f;

            // Control effects with resistances
            float res = (e.DefId == "E04" || e.DefId == "EL01") ? 0.5f : 1f;
            bool boss = e.DefId == "B01";
            if (slowPct > 0f)
            {
                float effSlow = boss ? Math.Min(0.20f, slowPct) : slowPct * res;
                if (effSlow >= e.SlowPct) { e.SlowPct = effSlow; e.SlowTimer = slowSec; }
            }
            if (stunSec > 0f && !boss && e.StunImmunityTimer <= 0f)
            {
                float dur = Math.Min(1.0f, stunSec * res);
                e.StunTimer = Math.Max(e.StunTimer, dur);
                e.StunImmunityTimer = 1.0f;
            }
            if (vulnPct > 0f)
            {
                e.VulnBonus = Math.Min(0.40f, Math.Max(e.VulnBonus, vulnPct));
                e.VulnTimer = Math.Max(e.VulnTimer, vulnSec);
            }
            if (knockbackPx > 0f && !boss)
            {
                float dx = e.X - PlayerX, dy = e.Y - PlayerY;
                float d = (float)Math.Sqrt(dx * dx + dy * dy);
                if (d > 1e-3f)
                {
                    float push = Math.Min(150f, knockbackPx * res);
                    e.X += (dx / d) * push; e.Y += (dy / d) * push;
                }
            }

            Events.Add(new FxEvent { Type = FxEventType.Hit, X = e.X, Y = e.Y, Value = finalDmg });

            if (e.Hp <= 0)
            {
                KillEnemy(e);
                return true;
            }
            return false;
        }

        private void KillEnemy(EnemyState e)
        {
            if (!e.Alive) return;
            e.Alive = false;
            KillsAll++;
            Events.Add(new FxEvent { Type = FxEventType.EnemyDefeated, X = e.X, Y = e.Y, VisualId = e.DefId });

            if (e.Kind == EnemyKind.Normal) NativeKilledTypes.Add(e.DefId);
            if (e.DefId == "E05" && e.Kind == EnemyKind.Normal)
            {
                for (int s = 0; s < 2 && Enemies.Count < GameCatalog.EnemyCap; s++)
                {
                    var child = SpawnEnemyAtRing("E05", EnemyKind.Split, false, e.X + (s == 0 ? -18f : 18f), e.Y);
                    child.MaxHp = child.Hp = Math.Max(1, child.MaxHp / 2);
                    child.BaseSpeed = 90f;
                }
            }
            if (e.DefId == "E07") AddEnemyHeatZone(e.X, e.Y, e.Damage * 0.5f);

            // XP drop
            int xpAmt = StatCalculator.ComputeXpDrop(e.Xp, ComputeXpGainMult(), ComputeCurseBonus());
            SpawnPickup("ITEM01", e.X, e.Y, xpAmt);

            // Fortune drop (instant for elite/boss, ground drop for normal)
            if (e.Kind == EnemyKind.Elite)
            {
                int fg = StatCalculator.ComputeFortuneDrop(e.FortuneAmount, ComputeGreedMult(), ComputeCurseBonus());
                AddFortuneImmediate(fg);
                if (e.IsEnhanced)
                {
                    KilledEnhancedElite = true;
                    UnlockAch("A29");
                    if (!RevivalSpentAny) UnlockAch("A20");
                    SpawnPickup("CHEST01", e.X - 24f, e.Y, 1);
                    SpawnPickup("CHEST01", e.X + 24f, e.Y, 1);
                }
                else
                {
                    KilledNormalElite = true;
                    SpawnPickup("CHEST01", e.X, e.Y, 1);
                }
                if (KilledNormalElite && KilledEnhancedElite) UnlockAch("A06");
            }
            else if (e.Kind == EnemyKind.Boss)
            {
                KilledBoss = true;
                int fg = StatCalculator.ComputeFortuneDrop(e.FortuneAmount, ComputeGreedMult(), ComputeCurseBonus());
                AddFortuneImmediate(fg);
                SpawnPickup("CHEST02", e.X, e.Y, 1);
                UnlockAch("A02");
                if (!RevivalSpentAny) UnlockAch("A13");
                if (!TookEnemyDamage) UnlockAch("A14");
            }
            else if (e.FortuneChance > 0f)
            {
                float chance = Math.Min(1f, e.FortuneChance * ComputeLuckMult());
                if (Rng.Drops.Chance(chance))
                {
                    int fg = StatCalculator.ComputeFortuneDrop(e.FortuneAmount, ComputeGreedMult(), ComputeCurseBonus());
                    SpawnPickup("ITEM02", e.X + 10f, e.Y, fg);
                }
            }

            // Low-HP Tangyuan mercy drop (HP <= 35%, 5%, 25s cooldown)
            if (PlayerHp <= PlayerMaxHp * 0.35f && _tangyuanCooldown <= 0f && Rng.Drops.Chance(0.05f))
            {
                _tangyuanCooldown = 25f;
                SpawnPickup("ITEM03", e.X - 10f, e.Y, 30);
            }

            // Kill achievements
            if (KillsAll >= 1000) UnlockAch("A27");
            if (NativeKilledTypes.Count >= 12) UnlockAch("A35");
        }

        private void AddFortuneImmediate(int amount)
        {
            if (amount <= 0) return;
            FortuneEarned += amount;
            _profile?.CreditFortuneImmediate(amount);
            if (_profile != null && _profile.Data.TotalFortuneEarned >= 6000) UnlockAch("A33");
        }

        #endregion

        #region Pickups, Choices & Chests

        private void UpdatePickups(float dt)
        {
            float magRad = ComputePickupRadius();
            float magSq = magRad * magRad;

            for (int i = Pickups.Count - 1; i >= 0; i--)
            {
                var p = Pickups[i];
                if (!p.Alive) { Pickups.RemoveAt(i); continue; }
                p.Age += dt;

                bool isChest = p.ItemId == "CHEST01" || p.ItemId == "CHEST02";
                if (isChest && p.Age >= 180f)
                {
                    Pickups.RemoveAt(i);
                    continue;
                }

                float dx = PlayerX - p.X, dy = PlayerY - p.Y;
                float dsq = dx * dx + dy * dy;

                if (!isChest && (p.Magnetized || dsq <= magSq))
                {
                    p.Magnetized = true;
                    float d = (float)Math.Sqrt(dsq);
                    if (d > 2f)
                    {
                        float step = Math.Min(d, MagnetSpeed * dt);
                        p.X += (dx / d) * step;
                        p.Y += (dy / d) * step;
                        dx = PlayerX - p.X; dy = PlayerY - p.Y; dsq = dx * dx + dy * dy;
                    }
                }

                float collectR = isChest ? ChestCollectRadius : PickupCollectRadius;
                if (dsq <= collectR * collectR)
                {
                    CollectPickup(p);
                    Pickups.RemoveAt(i);
                }
            }
        }

        private void CollectPickup(PickupState p)
        {
            MarkDiscovery(p.ItemId);
            if (p.ItemId == "ITEM01")
            {
                CurrentXp += p.Value;
                Events.Add(new FxEvent { Type = FxEventType.PickupXp, X = p.X, Y = p.Y, Value = p.Value });
                while (CurrentXp >= XpToNext)
                {
                    CurrentXp -= XpToNext;
                    Level++;
                    PendingLevelUps++;
                    XpToNext = StatCalculator.XpNeedForLevel(Level);
                    Events.Add(new FxEvent { Type = FxEventType.LevelUp, X = PlayerX, Y = PlayerY, Value = Level });
                }
            }
            else if (p.ItemId == "ITEM02")
            {
                AddFortuneImmediate(p.Value);
                Events.Add(new FxEvent { Type = FxEventType.PickupFortune, X = p.X, Y = p.Y, Value = p.Value });
            }
            else if (p.ItemId == "ITEM03")
            {
                PlayerHp = Math.Min(PlayerMaxHp, PlayerHp + p.Value);
                Events.Add(new FxEvent { Type = FxEventType.PickupHeal, X = p.X, Y = p.Y, Value = p.Value });
            }
            else if (p.ItemId == "CHEST01")
            {
                OpenChest01Immediate();
            }
            else if (p.ItemId == "CHEST02")
            {
                OpenChest02Immediate();
            }
        }

        public void OpenChest01Immediate()
        {
            Chest01Opened++;
            if (Chest01Opened >= 8) UnlockAch("A31");
            if (Chest01Opened >= 30) UnlockAch("A28");

            int extra = Math.Min(2, (int)Math.Floor((ComputeLuckMult() - 1f) / 0.5f));
            int rolls = 1 + extra;
            var reveal = new ChestRevealState { ChestId = "CHEST01", Title = "年货匣开匣" };
            int m = StatCalculator.ComputeEffectiveMinute(ElapsedSeconds);

            for (int r = 0; r < rolls; r++)
            {
                if (!TryAutoUpgradeOne(reveal))
                {
                    int fg = StatCalculator.ComputeChest01FallbackFortune(m);
                    AddFortuneImmediate(fg);
                    reveal.Items.Add(new ChestRewardItem { VisualId = "ITEM02", Title = "福气补偿", Detail = $"+{fg} 福气" });
                }
            }
            PendingChestReveals.Enqueue(reveal);
            Events.Add(new FxEvent { Type = FxEventType.ChestOpened, X = PlayerX, Y = PlayerY, VisualId = "CHEST01" });
        }

        public void TriggerDebugChest01()
        {
            OpenChest01Immediate();
            if (Phase == RunPhase.Active && PendingChestReveals.Count > 0)
            {
                ActiveChestReveal = PendingChestReveals.Dequeue();
                Phase = RunPhase.Chest;
            }
        }

        public int TriggerDebugSpawnWave(int count = 24)
        {
            int aliveCount = 0;
            for (int i = 0; i < Enemies.Count; i++)
                if (Enemies[i].Alive) aliveCount++;
            int room = Math.Max(0, GameCatalog.EnemyCap - aliveCount);
            int toSpawn = Math.Min(count, room);
            if (toSpawn <= 0) return 0;

            int effMin = StatCalculator.ComputeEffectiveMinute(ElapsedSeconds);
            int phaseIdx = Math.Min(4, effMin / 3);
            int kEff = effMin / 15;
            string[] fallbackPool = { "E01", "E02", "E03", "E04" };
            for (int i = 0; i < toSpawn; i++)
            {
                float angle = (float)(Math.PI * 2.0 * i / toSpawn) + Rng.Spawn.Range(-0.14f, 0.14f);
                float dist = Rng.Spawn.Range(340f, 560f);
                float sx = PlayerX + (float)Math.Cos(angle) * dist;
                float sy = PlayerY + (float)Math.Sin(angle) * dist;
                string defId = (i % 3 == 0) ? PickEnemyForPhaseAndTide(phaseIdx, kEff) : fallbackPool[i % fallbackPool.Length];
                bool enhanced = (i == 0);
                SpawnEnemyAtRing(defId, EnemyKind.Normal, enhanced, sx, sy);
            }

            ActiveWarningText = $"调试召怪 · 一大波小热闹来袭 (+{toSpawn})！";
            ActiveWarningTimer = 2.0f;
            Events.Add(new FxEvent { Type = FxEventType.EliteWarning, X = PlayerX, Y = PlayerY, Value = toSpawn });
            return toSpawn;
        }

        public void OpenChest02Immediate()
        {
            Chest02Opened++;
            if (Chest02Opened >= 4) UnlockAch("A32");

            var reveal = new ChestRevealState { ChestId = "CHEST02", Title = "花灯宝匣开匣" };
            var evolvedAny = false;

            foreach (var w in Weapons)
            {
                if (w.Evolved || w.Banished || w.Level < GameCatalog.MaxWeaponLevel) continue;
                var def = GameCatalog.Weapons[w.WeaponId];
                if (!CanWeaponEvolve(def)) continue;

                w.Evolved = true;
                w.CooldownTimer = 0f;
                w.IsCharging = false;
                // Clear old projectiles of this weapon
                for (int i = Projectiles.Count - 1; i >= 0; i--)
                    if (Projectiles[i].IsPlayer && Projectiles[i].VisualId == w.WeaponId) Projectiles.RemoveAt(i);

                EvolvedWeaponLines.Add(w.WeaponId);
                MarkDiscovery(def.EvolvedId);
                evolvedAny = true;

                string oldName = GameCatalog.GetWeaponDisplayName(def, Hero.Id, false);
                string newName = GameCatalog.GetWeaponDisplayName(def, Hero.Id, true);
                reveal.Items.Add(new ChestRewardItem { VisualId = def.EvolvedId, Title = newName, Detail = $"{oldName} → {newName}（亮灯进化！）", IsEvolution = true });
                Events.Add(new FxEvent { Type = FxEventType.WeaponEvolved, X = PlayerX, Y = PlayerY, VisualId = def.EvolvedId, Text = newName });
            }

            if (evolvedAny)
            {
                UnlockAch("A03");
                if (EvolvedWeaponLines.Count >= 2) UnlockAch("A09");
                if (Weapons.Count(x => x.Evolved) >= 3) UnlockAch("A23");
                if (Weapons.Count >= GameCatalog.WeaponSlots && Weapons.All(x => x.Evolved)) UnlockAch("A19");
            }
            else
            {
                int m = StatCalculator.ComputeEffectiveMinute(ElapsedSeconds);
                for (int r = 0; r < 2; r++)
                {
                    if (!TryAutoUpgradeOne(reveal))
                    {
                        int fg = StatCalculator.ComputeChest02FallbackFortune(m);
                        AddFortuneImmediate(fg);
                        reveal.Items.Add(new ChestRewardItem { VisualId = "ITEM02", Title = "福气补偿", Detail = $"+{fg} 福气" });
                    }
                }
            }

            PendingChestReveals.Enqueue(reveal);
            Events.Add(new FxEvent { Type = FxEventType.ChestOpened, X = PlayerX, Y = PlayerY, VisualId = "CHEST02" });
        }

        private bool CanWeaponEvolve(WeaponDef def)
        {
            if (string.IsNullOrEmpty(def.PairedPassiveId))
            {
                // W09 pairs with any SI01-SI04 at L4
                return Passives.Any(p => GameCatalog.Passives[p.PassiveId].IsExclusiveC05 && p.Level >= GameCatalog.MaxPassiveLevel);
            }
            return Passives.Any(p => p.PassiveId == def.PairedPassiveId && p.Level >= GameCatalog.MaxPassiveLevel);
        }

        private bool TryAutoUpgradeOne(ChestRevealState reveal)
        {
            var candidates = new List<(bool isWeapon, string id)>();
            foreach (var w in Weapons)
                if (!w.Evolved && !w.Banished && w.Level < GameCatalog.MaxWeaponLevel) candidates.Add((true, w.WeaponId));
            foreach (var p in Passives)
                if (!p.Banished && p.Level < GameCatalog.MaxPassiveLevel) candidates.Add((false, p.PassiveId));
            if (candidates.Count == 0) return false;

            var pick = candidates[Rng.Chests.Range(candidates.Count)];
            if (pick.isWeapon)
            {
                var ws = Weapons.First(x => x.WeaponId == pick.id);
                ws.Level++;
                if (ws.Level >= GameCatalog.MaxWeaponLevel) MarkWeaponMaxLine(ws.WeaponId);
                var def = GameCatalog.Weapons[pick.id];
                reveal.Items.Add(new ChestRewardItem { VisualId = pick.id, Title = GameCatalog.GetWeaponDisplayName(def, Hero.Id, false), Detail = $"升至 {ws.Level} 级" });
            }
            else
            {
                var ps = Passives.First(x => x.PassiveId == pick.id);
                ps.Level++;
                CheckPassiveAchievements();
                var def = GameCatalog.Passives[pick.id];
                reveal.Items.Add(new ChestRewardItem { VisualId = pick.id, Title = def.Name, Detail = $"升至 {ps.Level} 级" });
            }
            return true;
        }

        public void CloseChestReveal()
        {
            if (Phase != RunPhase.Chest) return;
            ActiveChestReveal = null;
            if (PendingChestReveals.Count > 0)
            {
                ActiveChestReveal = PendingChestReveals.Dequeue();
                Phase = RunPhase.Chest;
            }
            else if (PendingLevelUps > 0)
            {
                OpenNextChoice();
            }
            else
            {
                Phase = RunPhase.Active;
            }
        }

        public void OpenNextChoice()
        {
            if (PendingLevelUps <= 0) { Phase = RunPhase.Active; return; }
            UsedRerollInChoice = false;
            UsedSkipInChoice = false;
            UsedBanishInChoice = false;
            GenerateChoices(null);
            Phase = RunPhase.Choice;
        }

        private void GenerateChoices(HashSet<string> excludeIds)
        {
            CurrentChoices.Clear();
            var pool = new List<(ChoiceOption opt, int weight)>();

            // Weapons
            foreach (var wid in Hero.WeaponPool)
            {
                if (BanishedIds.Contains(wid)) continue;
                var held = Weapons.FirstOrDefault(w => w.WeaponId == wid);
                var def = GameCatalog.Weapons[wid];
                if (held != null)
                {
                    if (held.Evolved || held.Level >= GameCatalog.MaxWeaponLevel) continue;
                    if (excludeIds != null && excludeIds.Contains($"WU:{wid}")) continue;
                    pool.Add((new ChoiceOption
                    {
                        Kind = ChoiceCardKind.WeaponUpgrade, TargetId = wid,
                        Title = GameCatalog.GetWeaponDisplayName(def, Hero.Id, false),
                        Subtitle = $"升至 {held.Level + 1} 级",
                        Description = held.Level + 1 == 6 ? $"{def.Description} 满级后可配对进化！" : $"{def.Description} 伤害 +12%。",
                        Tag = "武器升级", CanBanish = true,
                        EvolutionHint = GetEvoHintForWeapon(def, held.Level + 1)
                    }, 120));
                }
                else if (Weapons.Count < GameCatalog.WeaponSlots)
                {
                    if (excludeIds != null && excludeIds.Contains($"WN:{wid}")) continue;
                    pool.Add((new ChoiceOption
                    {
                        Kind = ChoiceCardKind.WeaponNew, TargetId = wid,
                        Title = GameCatalog.GetWeaponDisplayName(def, Hero.Id, false),
                        Subtitle = "新武器 · 1 级",
                        Description = def.Description,
                        Tag = "新武器", CanBanish = true,
                        EvolutionHint = GetEvoHintForWeapon(def, 1)
                    }, 100));
                }
            }

            // Passives
            foreach (var pid in Hero.PassivePool)
            {
                if (BanishedIds.Contains(pid)) continue;
                var held = Passives.FirstOrDefault(p => p.PassiveId == pid);
                var def = GameCatalog.Passives[pid];
                if (held != null)
                {
                    if (held.Level >= GameCatalog.MaxPassiveLevel) continue;
                    if (excludeIds != null && excludeIds.Contains($"PU:{pid}")) continue;
                    pool.Add((new ChoiceOption
                    {
                        Kind = ChoiceCardKind.PassiveUpgrade, TargetId = pid,
                        Title = def.Name, Subtitle = $"升至 {held.Level + 1} 级",
                        Description = def.Description, Tag = "被动升级",
                        CanBanish = true, EvolutionHint = def.PairedWeaponsNote
                    }, 120));
                }
                else if (Passives.Count < GameCatalog.PassiveSlots)
                {
                    if (excludeIds != null && excludeIds.Contains($"PN:{pid}")) continue;
                    pool.Add((new ChoiceOption
                    {
                        Kind = ChoiceCardKind.PassiveNew, TargetId = pid,
                        Title = def.Name, Subtitle = "新被动 · 1 级",
                        Description = def.Description, Tag = "新被动",
                        CanBanish = true, EvolutionHint = def.PairedWeaponsNote
                    }, 100));
                }
            }

            // 18 Shared Training cards
            foreach (var t in GameCatalog.TrainingList)
            {
                int cur = TrainingLayers[t.Attr];
                if (cur >= t.MaxLayers || IsAttrAtHardCap(t.Attr)) continue;
                string key = $"TR:{t.Attr}";
                if (excludeIds != null && excludeIds.Contains(key)) continue;
                pool.Add((new ChoiceOption
                {
                    Kind = ChoiceCardKind.Training, TargetId = t.Attr.ToString(),
                    Title = $"练手 · {t.Name}",
                    Subtitle = $"已练 {cur} 回（上限 {t.MaxLayers}）",
                    Description = t.Description,
                    Tag = "练手",
                    CanBanish = false,
                    IsCurse = t.Attr == AttrId.Curse
                }, 40));
            }

            // Weighted sample without replacement across ALL eligible weapons, passives & trainings (truly random!)
            while (CurrentChoices.Count < 3 && pool.Count > 0)
            {
                int total = pool.Sum(x => x.weight);
                int roll = Rng.Cards.Range(total);
                int acc = 0;
                for (int i = 0; i < pool.Count; i++)
                {
                    acc += pool[i].weight;
                    if (roll < acc)
                    {
                        CurrentChoices.Add(pool[i].opt);
                        pool.RemoveAt(i);
                        break;
                    }
                }
            }

            // Soft novice guarantee for L2: only intervene if NONE of the 3 random cards is a weapon/passive
            if (!NoviceGuaranteeDone && Level == 2 && excludeIds == null)
            {
                NoviceGuaranteeDone = true;
                bool hasGear = CurrentChoices.Any(c =>
                    c.Kind == ChoiceCardKind.WeaponNew || c.Kind == ChoiceCardKind.WeaponUpgrade ||
                    c.Kind == ChoiceCardKind.PassiveNew || c.Kind == ChoiceCardKind.PassiveUpgrade);
                if (!hasGear)
                {
                    var gearPool = pool.Where(x =>
                        x.opt.Kind == ChoiceCardKind.WeaponNew || x.opt.Kind == ChoiceCardKind.WeaponUpgrade ||
                        x.opt.Kind == ChoiceCardKind.PassiveNew || x.opt.Kind == ChoiceCardKind.PassiveUpgrade).ToList();
                    if (gearPool.Count > 0 && CurrentChoices.Count > 0)
                    {
                        var pickGear = gearPool[Rng.Cards.Range(gearPool.Count)];
                        int replaceIdx = Rng.Cards.Range(CurrentChoices.Count);
                        CurrentChoices[replaceIdx] = pickGear.opt;
                        pool.Remove(pickGear);
                    }
                }
            }

            // Fisher-Yates shuffle so slot order is completely randomized
            for (int i = CurrentChoices.Count - 1; i > 0; i--)
            {
                int j = Rng.Cards.Range(i + 1);
                var tmp = CurrentChoices[i];
                CurrentChoices[i] = CurrentChoices[j];
                CurrentChoices[j] = tmp;
            }

            // Fallback cards (Tangyuan -> Red Packet)
            int m = StatCalculator.ComputeEffectiveMinute(ElapsedSeconds);
            bool flipHeal = true;
            while (CurrentChoices.Count < 3)
            {
                if (flipHeal)
                {
                    int heal = Math.Max(20, (int)Math.Floor(PlayerMaxHp * 0.15f));
                    CurrentChoices.Add(new ChoiceOption { Kind = ChoiceCardKind.FallbackHeal, TargetId = "ITEM03", Title = "热汤圆", Subtitle = "补给兜底", Description = $"立即回复 {heal} 点元气。", Tag = "兜底", CanBanish = false });
                }
                else
                {
                    int fg = StatCalculator.ComputeFallbackFortune(m);
                    CurrentChoices.Add(new ChoiceOption { Kind = ChoiceCardKind.FallbackFortune, TargetId = "REDPACKET", Title = "小红包", Subtitle = "补给兜底", Description = $"立即获得 {fg} 福气。", Tag = "兜底", CanBanish = false });
                }
                flipHeal = !flipHeal;
            }

            for (int i = 0; i < CurrentChoices.Count; i++) CurrentChoices[i].Index = i;
        }

        private string GetEvoHintForWeapon(WeaponDef def, int nextLevel)
        {
            if (string.IsNullOrEmpty(def.PairedPassiveId)) return "搭配：任意剪春专属被动 4 级 → 万剪春";
            var p = GameCatalog.Passives[def.PairedPassiveId];
            var heldP = Passives.FirstOrDefault(x => x.PassiveId == def.PairedPassiveId);
            string st = heldP != null ? $"已持 {heldP.Level}/4 级" : "未持有";
            return $"进化配对：{p.Name}（{st}）→ {def.EvolvedName}";
        }

        public bool SelectChoice(int optionIndex)
        {
            if (Phase != RunPhase.Choice || optionIndex < 0 || optionIndex >= CurrentChoices.Count) return false;
            var opt = CurrentChoices[optionIndex];

            switch (opt.Kind)
            {
                case ChoiceCardKind.WeaponNew:
                    AddWeapon(opt.TargetId);
                    break;
                case ChoiceCardKind.WeaponUpgrade:
                    var ws = Weapons.First(x => x.WeaponId == opt.TargetId);
                    ws.Level++;
                    if (ws.Level >= GameCatalog.MaxWeaponLevel) MarkWeaponMaxLine(ws.WeaponId);
                    break;
                case ChoiceCardKind.PassiveNew:
                    Passives.Add(new PassiveSlotState { PassiveId = opt.TargetId, Level = 1 });
                    MarkDiscovery(opt.TargetId);
                    CheckPassiveAchievements();
                    break;
                case ChoiceCardKind.PassiveUpgrade:
                    var ps = Passives.First(x => x.PassiveId == opt.TargetId);
                    ps.Level++;
                    CheckPassiveAchievements();
                    break;
                case ChoiceCardKind.Training:
                    var attr = (AttrId)Enum.Parse(typeof(AttrId), opt.TargetId);
                    TrainingLayers[attr]++;
                    if (attr == AttrId.MaxHp)
                    {
                        PlayerMaxHp = ComputeMaxHp();
                        PlayerHp = Math.Min(PlayerMaxHp, PlayerHp + 20);
                    }
                    else if (attr == AttrId.Revival)
                    {
                        RevivalsLeft = Math.Min(1, RevivalsLeft + 1);
                    }
                    if (attr != AttrId.Revival)
                    {
                        var td = GameCatalog.Trainings[attr];
                        if (TrainingLayers[attr] >= td.MaxLayers || IsAttrAtHardCap(attr)) UnlockAch("A22");
                    }
                    break;
                case ChoiceCardKind.FallbackHeal:
                    int heal = Math.Max(20, (int)Math.Floor(PlayerMaxHp * 0.15f));
                    PlayerHp = Math.Min(PlayerMaxHp, PlayerHp + heal);
                    break;
                case ChoiceCardKind.FallbackFortune:
                    AddFortuneImmediate(StatCalculator.ComputeFallbackFortune(StatCalculator.ComputeEffectiveMinute(ElapsedSeconds)));
                    break;
            }

            PendingLevelUps = Math.Max(0, PendingLevelUps - 1);
            if (PendingLevelUps > 0) OpenNextChoice();
            else Phase = RunPhase.Active;
            return true;
        }

        public bool RerollChoice()
        {
            if (Phase != RunPhase.Choice || RerollsLeft <= 0 || UsedRerollInChoice || UsedBanishInChoice) return false;
            RerollsLeft--;
            UsedRerollInChoice = true;
            EverUsedReroll = true;
            CheckA24();
            var exclude = new HashSet<string>();
            foreach (var c in CurrentChoices)
            {
                string prefix = c.Kind == ChoiceCardKind.WeaponNew ? "WN:" : c.Kind == ChoiceCardKind.WeaponUpgrade ? "WU:" : c.Kind == ChoiceCardKind.PassiveNew ? "PN:" : c.Kind == ChoiceCardKind.PassiveUpgrade ? "PU:" : "TR:";
                exclude.Add(prefix + c.TargetId);
            }
            GenerateChoices(exclude);
            return true;
        }

        public bool SkipChoice()
        {
            if (Phase != RunPhase.Choice || SkipsLeft <= 0 || UsedSkipInChoice) return false;
            SkipsLeft--;
            UsedSkipInChoice = true;
            EverUsedSkip = true;
            CheckA24();
            int refund = (int)Math.Floor(StatCalculator.XpNeedForLevel(Level) * 0.25f);
            CurrentXp += refund;
            while (CurrentXp >= XpToNext)
            {
                CurrentXp -= XpToNext;
                Level++;
                PendingLevelUps++;
                XpToNext = StatCalculator.XpNeedForLevel(Level);
            }
            PendingLevelUps = Math.Max(0, PendingLevelUps - 1);
            if (PendingLevelUps > 0) OpenNextChoice();
            else Phase = RunPhase.Active;
            return true;
        }

        public bool BanishChoice(int optionIndex)
        {
            if (Phase != RunPhase.Choice || BanishesLeft <= 0 || UsedBanishInChoice) return false;
            if (optionIndex < 0 || optionIndex >= CurrentChoices.Count) return false;
            var opt = CurrentChoices[optionIndex];
            if (!opt.CanBanish) return false;

            BanishesLeft--;
            UsedBanishInChoice = true;
            EverUsedBanish = true;
            BanishedIds.Add(opt.TargetId);
            var w = Weapons.FirstOrDefault(x => x.WeaponId == opt.TargetId);
            if (w != null) w.Banished = true;
            var p = Passives.FirstOrDefault(x => x.PassiveId == opt.TargetId);
            if (p != null) p.Banished = true;

            CheckA24();
            // Do NOT draw a replacement card per docs/02 & 07
            CurrentChoices.RemoveAt(optionIndex);
            for (int i = 0; i < CurrentChoices.Count; i++) CurrentChoices[i].Index = i;
            return true;
        }

        private void AddWeapon(string wid)
        {
            if (Weapons.Any(w => w.WeaponId == wid)) return;
            Weapons.Add(new WeaponSlotState { WeaponId = wid, Level = 1 });
            AcquiredWeaponLines.Add(wid);
            MarkDiscovery(wid);
            if (Weapons.Count >= GameCatalog.WeaponSlots) UnlockAch("A10");
        }

        private void MarkWeaponMaxLine(string wid)
        {
            ReachedMaxWeaponLines.Add(wid);
            UnlockAch("A21");
            if (ReachedMaxWeaponLines.Count >= 3) UnlockAch("A25");
            if (ReachedMaxWeaponLines.Count >= GameCatalog.WeaponSlots) UnlockAch("A34");
        }

        private void CheckPassiveAchievements()
        {
            if (Passives.Count(p => p.Level >= GameCatalog.MaxPassiveLevel) >= 4) UnlockAch("A18");
        }

        private void CheckA24()
        {
            if (EverUsedReroll && EverUsedSkip && EverUsedBanish) UnlockAch("A24");
        }

        #endregion

        #region Lifecycle & End

        public void SetPaused(bool paused)
        {
            if (Phase == RunPhase.DownPending || Phase == RunPhase.Ended) return;
            if (paused && Phase != RunPhase.Paused)
            {
                _phaseBeforePause = Phase;
                Phase = RunPhase.Paused;
            }
            else if (!paused && Phase == RunPhase.Paused)
            {
                Phase = _phaseBeforePause;
            }
        }

        public RunSummary ConfirmWithdraw()
        {
            if (Phase != RunPhase.Paused) return null;
            return FinishRun(RunOutcome.Withdrawn);
        }

        public RunSummary ConfirmDownEnd()
        {
            if (Phase != RunPhase.DownPending) return null;
            return FinishRun(RunOutcome.Failed);
        }

        public RunSummary BuildCurrentSummary()
        {
            return new RunSummary
            {
                Mode = Mode,
                Outcome = Outcome,
                HeroId = Hero.Id,
                StageId = Stage.Id,
                ElapsedSeconds = ElapsedSeconds,
                Level = Level,
                KillsAll = KillsAll,
                FortuneEarned = FortuneEarned,
                NewAchievements = new List<string>(RunUnlockedAchievements),
                NewDiscoveries = new List<string>(RunDiscoveries)
            };
        }

        private RunSummary FinishRun(RunOutcome outcome)
        {
            Outcome = outcome;
            Phase = RunPhase.Ended;

            if (outcome == RunOutcome.Victory && Mode == GameMode.Standard)
            {
                UnlockAch("A01");
                if (!TookEnemyDamage) UnlockAch("A05");
                if (!RevivalSpentAny) UnlockAch("A07");
                if (PlayerHp * 5 <= PlayerMaxHp) UnlockAch("A11");
                if (RevivalSpentAny) UnlockAch("A12");
                if (Chest01Opened == 0 && Chest02Opened == 0) UnlockAch("A15");
                if (!EverUsedReroll && !EverUsedSkip && !EverUsedBanish) UnlockAch("A16");
                if (AcquiredWeaponLines.Count == 1 && AcquiredWeaponLines.Contains(Hero.StartWeaponId)) UnlockAch("A17");
                if (!KilledBoss) UnlockAch("A30");
            }

            var summary = BuildCurrentSummary();
            _profile?.ApplyRunSettlement(RunId, summary);
            return summary;
        }

        private static float SpreadOffset(int index, int count, float totalDeg)
        {
            if (count <= 1) return 0f;
            float totalRad = totalDeg * (float)(Math.PI / 180.0);
            float t = (float)index / (count - 1) - 0.5f;
            return t * totalRad;
        }

        private static float NormalizeAngle(float a)
        {
            while (a > Math.PI) a -= (float)(2.0 * Math.PI);
            while (a < -Math.PI) a += (float)(2.0 * Math.PI);
            return a;
        }

        #endregion
    }
}
