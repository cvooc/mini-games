using System;
using System.Collections.Generic;

namespace TimeSurvival.Core
{
    /// <summary>
    /// Single source of truth for all content definitions matching docs/02, 03, 04, 07, 08, 11, 12.
    /// </summary>
    public static class GameCatalog
    {
        public const float StandardDurationSec = 900f;
        public const float HorizonSec = 7200f;
        public const float SimUnitsPerMeter = 100f;
        public const int WeaponSlots = 6;
        public const int PassiveSlots = 6;
        public const int MaxWeaponLevel = 6;
        public const int MaxPassiveLevel = 4;

        public const int EnemyCap = 450;
        public const int PlayerProjectileCap = 420;
        public const int EnemyProjectileCap = 140;
        public const int GroundZoneCap = 36;
        public const int PickupCap = 240;
        public const int MaxOrbitCount = 16;
        public const int MaxZoneCount = 16;
        public const int MaxTurretCount = 4;
        public const int MaxDifficulty = 5;

        public static readonly string[] DifficultyRoman = { "I", "II", "III", "IV", "V" };
        public static readonly string[] DifficultyNames = { "初试守岁", "热闹升级", "年味正浓", "百妖贺岁", "守岁宗师" };
        public static readonly float[] DifficultyHpMult = { 1.00f, 1.30f, 1.70f, 2.20f, 2.85f };
        public static readonly float[] DifficultyDmgMult = { 1.00f, 1.15f, 1.32f, 1.52f, 1.75f };
        public static readonly float[] DifficultyDensityMult = { 1.00f, 1.12f, 1.25f, 1.40f, 1.55f };
        public static readonly float[] DifficultyFortuneMult = { 1.00f, 1.25f, 1.55f, 1.90f, 2.35f };

        public static readonly string[] CommonWeapons = { "W01", "W02", "W03", "W04", "W05", "W06", "W07", "W08", "W10" };
        public static readonly string[] GunWeapons = { "W10", "W11", "W12", "W13", "W14", "W15", "W16", "W17" };
        public static readonly string[] CommonPassives = { "P01", "P02", "P03", "P04", "P05", "P06", "P07", "P08" };
        public static readonly string[] ExclusivePassives = { "SI01", "SI02", "SI03", "SI04" };

        public static readonly Dictionary<string, HeroDef> Heroes = new Dictionary<string, HeroDef>();
        public static readonly List<HeroDef> HeroList = new List<HeroDef>();

        public static readonly Dictionary<string, WeaponDef> Weapons = new Dictionary<string, WeaponDef>();
        public static readonly List<WeaponDef> WeaponList = new List<WeaponDef>();

        public static readonly Dictionary<string, PassiveDef> Passives = new Dictionary<string, PassiveDef>();
        public static readonly List<PassiveDef> PassiveList = new List<PassiveDef>();

        public static readonly Dictionary<string, UpgradeDef> Upgrades = new Dictionary<string, UpgradeDef>();
        public static readonly List<UpgradeDef> UpgradeList = new List<UpgradeDef>();

        public static readonly Dictionary<AttrId, TrainingDef> Trainings = new Dictionary<AttrId, TrainingDef>();
        public static readonly List<TrainingDef> TrainingList = new List<TrainingDef>();

        public static readonly Dictionary<string, EnemyDef> Enemies = new Dictionary<string, EnemyDef>();
        public static readonly List<EnemyDef> EnemyList = new List<EnemyDef>();

        public static readonly Dictionary<string, StageDef> Stages = new Dictionary<string, StageDef>();
        public static readonly List<StageDef> StageList = new List<StageDef>();

        public static readonly Dictionary<string, AchievementDef> Achievements = new Dictionary<string, AchievementDef>();
        public static readonly List<AchievementDef> AchievementList = new List<AchievementDef>();

        public static readonly float[] ChapterHpGrowth = { 1.00f, 1.15f, 1.30f, 1.44f, 1.57f, 1.69f, 1.80f, 1.90f };
        public static readonly float[] ChapterDmgGrowth = { 1.00f, 1.04f, 1.08f, 1.12f, 1.16f, 1.20f, 1.24f, 1.28f };
        public static readonly float[] ChapterDensity = { 1.00f, 1.04f, 1.08f, 1.12f, 1.16f, 1.20f, 1.24f, 1.28f };

        public static readonly float[] R10PointsX = { 0, 60, 120, 180, 240, 300, 360, 420, 480, 540, 600, 660, 720, 780, 840, 900 };
        public static readonly float[] R10PointsY = { 14, 28, 36, 44, 52, 64, 70, 82, 94, 112, 130, 150, 175, 210, 240, 240 };

        /// <summary>
        /// 15-minute Vampire Survivors-inspired wave schedule (1 wave / minute).
        /// Combines Minimum Active Floor replenishment with timed Event Surges for dynamic pacing.
        /// </summary>
        public static readonly WaveDef[] Waves15 =
        {
            new WaveDef { Minute = 0,  MinActiveFloor = 14,  SpawnPer10Sec = 14,  HpMult = 1.00f, DmgMult = 1.00f, EnemyPoolIds = new[] { "E01", "E02" }, EnemyWeights = new[] { 65, 35 }, EventKind = WaveEventKind.None },
            new WaveDef { Minute = 1,  MinActiveFloor = 28,  SpawnPer10Sec = 28,  HpMult = 1.15f, DmgMult = 1.03f, EnemyPoolIds = new[] { "E01", "E02", "E03" }, EnemyWeights = new[] { 45, 35, 20 }, EventKind = WaveEventKind.None },
            new WaveDef { Minute = 2,  MinActiveFloor = 40,  SpawnPer10Sec = 36,  HpMult = 1.35f, DmgMult = 1.06f, EnemyPoolIds = new[] { "E01", "E02", "E03", "E04" }, EnemyWeights = new[] { 30, 35, 20, 15 }, EventKind = WaveEventKind.FastSwarm, EventCount = 24, EventEnemyId = "E02", EventBanner = "蹦蹦豆高速群来袭！" },
            new WaveDef { Minute = 3,  MinActiveFloor = 52,  SpawnPer10Sec = 44,  HpMult = 1.60f, DmgMult = 1.09f, EnemyPoolIds = new[] { "E01", "E02", "E03", "E04", "E06" }, EnemyWeights = new[] { 25, 20, 18, 17, 20 }, EventKind = WaveEventKind.None },
            new WaveDef { Minute = 4,  MinActiveFloor = 65,  SpawnPer10Sec = 52,  HpMult = 1.90f, DmgMult = 1.12f, EnemyPoolIds = new[] { "E02", "E03", "E05", "E06", "E07" }, EnemyWeights = new[] { 22, 16, 26, 16, 20 }, EventKind = WaveEventKind.None },
            new WaveDef { Minute = 5,  MinActiveFloor = 85,  SpawnPer10Sec = 64,  HpMult = 2.25f, DmgMult = 1.16f, EnemyPoolIds = new[] { "E01", "E02", "E05", "E06", "E07" }, EnemyWeights = new[] { 22, 22, 20, 16, 20 }, EventKind = WaveEventKind.FastSwarm, EventCount = 36, EventEnemyId = "E01", EventBanner = "花灯首轮大潮来啦！" },
            new WaveDef { Minute = 6,  MinActiveFloor = 95,  SpawnPer10Sec = 70,  HpMult = 2.65f, DmgMult = 1.20f, EnemyPoolIds = new[] { "E02", "E04", "E05", "E06", "E07", "E08" }, EnemyWeights = new[] { 18, 14, 18, 14, 14, 22 }, EventKind = WaveEventKind.None },
            new WaveDef { Minute = 7,  MinActiveFloor = 115, SpawnPer10Sec = 82,  HpMult = 3.10f, DmgMult = 1.24f, EnemyPoolIds = new[] { "E01", "E03", "E05", "E08", "E09", "E10" }, EnemyWeights = new[] { 20, 14, 16, 22, 16, 12 }, EventKind = WaveEventKind.RingEncircle, EventCount = 40, EventEnemyId = "E01", EventBanner = "四面八方围过来啦！" },
            new WaveDef { Minute = 8,  MinActiveFloor = 135, SpawnPer10Sec = 94,  HpMult = 3.60f, DmgMult = 1.28f, EnemyPoolIds = new[] { "E02", "E04", "E06", "E07", "E09", "E11" }, EnemyWeights = new[] { 16, 20, 14, 14, 16, 20 }, EventKind = WaveEventKind.ArmorWall, EventCount = 22, EventEnemyId = "E04", EventBanner = "大年糕重甲阵压境！" },
            new WaveDef { Minute = 9,  MinActiveFloor = 160, SpawnPer10Sec = 112, HpMult = 4.15f, DmgMult = 1.33f, EnemyPoolIds = new[] { "E02", "E05", "E07", "E08", "E09", "E10", "E11" }, EnemyWeights = new[] { 16, 16, 14, 16, 14, 14, 10 }, EventKind = WaveEventKind.None },
            new WaveDef { Minute = 10, MinActiveFloor = 190, SpawnPer10Sec = 130, HpMult = 4.75f, DmgMult = 1.38f, EnemyPoolIds = new[] { "E01", "E02", "E05", "E08", "E09", "E10", "E12" }, EnemyWeights = new[] { 18, 20, 14, 16, 12, 10, 10 }, EventKind = WaveEventKind.FastSwarm, EventCount = 55, EventEnemyId = "E08", EventBanner = "万妖贺岁 · 怪海开启！" },
            new WaveDef { Minute = 11, MinActiveFloor = 225, SpawnPer10Sec = 150, HpMult = 5.40f, DmgMult = 1.43f, EnemyPoolIds = new[] { "E02", "E03", "E05", "E06", "E09", "E11", "E12" }, EnemyWeights = new[] { 16, 12, 14, 12, 12, 14, 20 }, EventKind = WaveEventKind.FastSwarm, EventCount = 50, EventEnemyId = "E12", EventBanner = "闪纸鸢奇袭编队！" },
            new WaveDef { Minute = 12, MinActiveFloor = 265, SpawnPer10Sec = 175, HpMult = 6.15f, DmgMult = 1.48f, EnemyPoolIds = new[] { "E01", "E02", "E04", "E05", "E07", "E09", "E10", "E11" }, EnemyWeights = new[] { 15, 15, 12, 12, 10, 12, 10, 14 }, EventKind = WaveEventKind.RingEncircle, EventCount = 60, EventEnemyId = "E02", EventBanner = "密集围攻潮！" },
            new WaveDef { Minute = 13, MinActiveFloor = 310, SpawnPer10Sec = 210, HpMult = 7.00f, DmgMult = 1.54f, EnemyPoolIds = new[] { "E01", "E02", "E04", "E05", "E08", "E09", "E11", "E12" }, EnemyWeights = new[] { 16, 18, 10, 12, 14, 10, 10, 10 }, EventKind = WaveEventKind.EliteHorde, EventCount = 70, EventEnemyId = "E01", EventBanner = "压轴狂潮 · 迎接花灯大王！" },
            new WaveDef { Minute = 14, MinActiveFloor = 360, SpawnPer10Sec = 240, HpMult = 8.00f, DmgMult = 1.60f, EnemyPoolIds = new[] { "E01", "E02", "E03", "E04", "E05", "E08", "E11", "E12" }, EnemyWeights = new[] { 18, 20, 10, 10, 10, 12, 10, 10 }, EventKind = WaveEventKind.FinalTide, EventCount = 90, EventEnemyId = "E02", EventBanner = "终极守岁狂潮！冲破怪海迎零点！" },
        };

        public static readonly int[] Chest01FixedSec = { 90, 150, 270, 480, 630, 720 };
        public static readonly int[] Chest02FixedSec = { 300, 510, 660, 840 };
        public static readonly int[] EliteNormalSec = { 180, 360 };
        public static readonly int[] EliteEnhancedSec = { 540, 750 };
        public const int BossFixedSec = 810;

        public static readonly string[] NativeNormalEnemyIds =
        {
            "E01", "E02", "E03", "E04", "E05", "E06",
            "E07", "E08", "E09", "E10", "E11", "E12"
        };

        // [enemyIndex 0..11, phase 0..5]
        public static readonly int[,] PhaseWeights =
        {
            { 60, 30, 12,  8,  4,  4 }, // E01
            { 25, 20, 12,  8,  8,  8 }, // E02
            { 15, 15, 12, 10, 10,  8 }, // E03
            {  0, 12, 14, 12,  8,  6 }, // E04
            {  0, 13, 12, 10,  8,  8 }, // E05
            {  0, 10, 12, 12, 12, 10 }, // E06
            {  0,  0, 10, 12, 10,  8 }, // E07
            {  0,  0, 16,  8,  6,  6 }, // E08
            {  0,  0,  0,  8, 10, 12 }, // E09
            {  0,  0,  0, 12,  8,  8 }, // E10
            {  0,  0,  0,  0,  8, 12 }, // E11
            {  0,  0,  0,  0,  8, 10 }, // E12
        };

        static GameCatalog()
        {
            InitHeroes();
            InitWeapons();
            InitPassives();
            InitUpgrades();
            InitTrainings();
            InitEnemies();
            InitStages();
            InitAchievements();
        }

        private static void AddHero(HeroDef h) { Heroes[h.Id] = h; HeroList.Add(h); }
        private static void AddWeapon(WeaponDef w) { Weapons[w.Id] = w; WeaponList.Add(w); }
        private static void AddPassive(PassiveDef p) { Passives[p.Id] = p; PassiveList.Add(p); }
        private static void AddUpgrade(UpgradeDef u) { Upgrades[u.Id] = u; UpgradeList.Add(u); }
        private static void AddTraining(TrainingDef t) { Trainings[t.Attr] = t; TrainingList.Add(t); }
        private static void AddEnemy(EnemyDef e) { Enemies[e.Id] = e; EnemyList.Add(e); }
        private static void AddStage(StageDef s) { Stages[s.Id] = s; StageList.Add(s); }
        private static void AddAch(AchievementDef a) { Achievements[a.Id] = a; AchievementList.Add(a); }

        private static void InitHeroes()
        {
            AddHero(new HeroDef {
                Id = "C01", Name = "福羊", TraitName = "会带路", TraitSummary = "喜气加成 +10%",
                Description = "卷角云毛的小领队，走一路，亮一路。", StartWeaponId = "W01",
                BaseHp = 100, BonusXpGain = 0.10f,
                WeaponPool = CommonWeapons, PassivePool = CommonPassives, PoolSummary = "通用池（红绸扇等 9 把 + 通用被动）"
            });
            AddHero(new HeroDef {
                Id = "C02", Name = "石墩墩", TraitName = "稳稳当当", TraitSummary = "元气 120、护甲 +1",
                Description = "稳稳当当的青石墩，往那儿一站，大家心里就踏实。", StartWeaponId = "W03",
                BaseHp = 120, BonusArmor = 1,
                WeaponPool = CommonWeapons, PassivePool = CommonPassives, PoolSummary = "通用池（小灯笼等 9 把 + 通用被动）"
            });
            AddHero(new HeroDef {
                Id = "C03", Name = "小春燕", TraitName = "春风铺得开", TraitSummary = "范围 +10%、留场 +10%",
                Description = "剪尾的小春燕衔着春天来，她飞过的地方，春风就铺开了。", StartWeaponId = "W05",
                BaseHp = 100, BonusArea = 0.10f, BonusDuration = 0.10f,
                WeaponPool = CommonWeapons, PassivePool = CommonPassives, PoolSummary = "通用池（糖霜雨等 9 把 + 通用被动）"
            });
            AddHero(new HeroDef {
                Id = "C04", Name = "年年", TraitName = "呼朋唤友", TraitSummary = "数量 +1（元气 90）",
                Description = "年画里蹦出来的小娃娃，抱着胖锦鲤来凑热闹。", StartWeaponId = "W06",
                BaseHp = 90, BonusAmount = 1,
                WeaponPool = CommonWeapons, PassivePool = CommonPassives, PoolSummary = "通用池（小鞭炮等 9 把 + 通用被动）"
            });
            AddHero(new HeroDef {
                Id = "C05", Name = "剪春", TraitName = "剪下生风", TraitSummary = "小剪刀线伤 ×1.15",
                Description = "剪纸小匠手真巧，剪刀一转，剪下满园春。", StartWeaponId = "W09",
                BaseHp = 95, LocalW09DamageMult = 1.15f,
                WeaponPool = new[] { "W09" }, PassivePool = ExclusivePassives, PoolSummary = "专线池（仅小剪刀 + 4 专属被动）"
            });
            AddHero(new HeroDef {
                Id = "C06", Name = "小掌柜", TraitName = "手脚麻利", TraitSummary = "炮仗类冷却 ×0.90",
                Description = "年货摊的小机灵，算盘一响，点子就来。", StartWeaponId = "W10",
                BaseHp = 110, LocalGunCooldownMult = 0.90f,
                WeaponPool = GunWeapons, PassivePool = CommonPassives, PoolSummary = "炮仗池（连珠炮等 8 把 + 通用被动）"
            });
        }

        private static void InitWeapons()
        {
            AddWeapon(new WeaponDef { Id = "W01", EvolvedId = "WE01", Name = "红绸扇", EvolvedName = "满堂红", Description = "沿移动方向扇形近战扫击。", EvolvedDescription = "360° 全周红绸扫场，命中附带吸血回元气。", PairedPassiveId = "P01", Targeting = TargetingType.MoveDir, BaseDamage = 15, BaseCooldown = 0.88f, EvolvedDamage = 26, EvolvedCooldown = 0.76f, BaseRange = 215, EvolvedRange = 270, BaseAngleDeg = 135, EvolvedAngleDeg = 360, BaseDuration = 0.25f, EvolvedDuration = 0.30f });
            AddWeapon(new WeaponDef { Id = "W02", EvolvedId = "WE02", Name = "糖葫芦", EvolvedName = "欢喜串", Description = "沿移动方向射出直线穿透串。", EvolvedDescription = "扇形 5 枚穿透并弹射。", PairedPassiveId = "P02", AffectedByAmount = true, Targeting = TargetingType.MoveDir, BaseDamage = 9, BaseCooldown = 0.68f, EvolvedDamage = 16, EvolvedCooldown = 0.52f, BaseSpeed = 840, EvolvedSpeed = 960, BaseDuration = 1.95f, EvolvedDuration = 2.20f, BaseCount = 1, EvolvedCount = 5, BasePierce = 3, EvolvedPierce = 6, BaseAngleDeg = 30, EvolvedAngleDeg = 40 });
            AddWeapon(new WeaponDef { Id = "W03", EvolvedId = "WE03", Name = "小灯笼", EvolvedName = "花灯阵", Description = "绕身环绕暖光护体。", EvolvedDescription = "更多灯笼并附短定身。", PairedPassiveId = "P03", AffectedByAmount = true, AffectedByDuration = true, Targeting = TargetingType.Self, BaseDamage = 14, BaseCooldown = 2.20f, EvolvedDamage = 22, EvolvedCooldown = 1.90f, BaseRange = 145, EvolvedRange = 185, BaseSpeed = 240, EvolvedSpeed = 280, BaseDuration = 4.2f, EvolvedDuration = 5.5f, BaseCount = 2, EvolvedCount = 4 });
            AddWeapon(new WeaponDef { Id = "W04", EvolvedId = "WE04", Name = "拜年帖", EvolvedName = "双福帖", Description = "去回都命中的往返红帖。", EvolvedDescription = "正反双镖并附易伤 +15%。", PairedPassiveId = "P04", AffectedByAmount = true, Targeting = TargetingType.MoveDir, BaseDamage = 16, BaseCooldown = 1.80f, EvolvedDamage = 30, EvolvedCooldown = 1.35f, BaseRange = 760, EvolvedRange = 920, BaseSpeed = 700, EvolvedSpeed = 780, BaseDuration = 2.30f, EvolvedDuration = 2.60f, BaseCount = 1, EvolvedCount = 2, BasePierce = 5, EvolvedPierce = 8 });
            AddWeapon(new WeaponDef { Id = "W05", EvolvedId = "WE05", Name = "糖霜雨", EvolvedName = "蜜糖阵", Description = "在周边落下甜香持续区域。", EvolvedDescription = "更多持久区域，附减速与命中回气。", PairedPassiveId = "P05", AffectedByAmount = true, AffectedByDuration = true, Targeting = TargetingType.RandomGround, BaseDamage = 10, BaseCooldown = 2.50f, EvolvedDamage = 16, EvolvedCooldown = 2.10f, BaseRange = 125, EvolvedRange = 165, BaseDuration = 3.60f, EvolvedDuration = 4.80f, BaseCount = 2, EvolvedCount = 3 });
            AddWeapon(new WeaponDef { Id = "W06", EvolvedId = "WE06", Name = "小鞭炮", EvolvedName = "报春炮", Description = "绕身重击，满级退场爆炸。", EvolvedDescription = "主动追踪最近敌并爆炸。", PairedPassiveId = "P06", AffectedByAmount = true, AffectedByDuration = true, Targeting = TargetingType.Self, BaseDamage = 14, BaseCooldown = 2.50f, EvolvedDamage = 24, EvolvedCooldown = 2.10f, BaseRange = 220, EvolvedRange = 145, BaseSpeed = 340, EvolvedSpeed = 480, BaseDuration = 4.5f, EvolvedDuration = 5.5f, BaseCount = 1, EvolvedCount = 3 });
            AddWeapon(new WeaponDef { Id = "W07", EvolvedId = "WE07", Name = "暖手炉", EvolvedName = "围炉暖", Description = "随身暖光环，L4 起命中暖意回气。", EvolvedDescription = "大范围强减速、易伤并持续吸血回气。", PairedPassiveId = "P07", Targeting = TargetingType.Self, BaseDamage = 9, BaseCooldown = 0.55f, EvolvedDamage = 15, EvolvedCooldown = 0.45f, BaseRange = 165, EvolvedRange = 235 });
            AddWeapon(new WeaponDef { Id = "W08", EvolvedId = "WE08", Name = "大爆竹", EvolvedName = "满堂彩", Description = "抛出延时爆弹，满级留火地。", EvolvedDescription = "前方两响即爆并留大片火地。", PairedPassiveId = "P08", AffectedByAmount = true, Targeting = TargetingType.MoveDir, BaseDamage = 24, BaseCooldown = 1.85f, EvolvedDamage = 38, EvolvedCooldown = 1.45f, BaseRange = 155, EvolvedRange = 200, BaseSpeed = 540, EvolvedSpeed = 0, BaseDuration = 1.15f, EvolvedDuration = 2.50f, BaseCount = 1, EvolvedCount = 2 });
            AddWeapon(new WeaponDef { Id = "W09", EvolvedId = "WE09", Name = "小剪刀", EvolvedName = "万剪春", Description = "锁定中距离弹射，越弹越快。", EvolvedDescription = "八方齐射，大小交替疾速弹射。", PairedPassiveId = "", AffectedByAmount = true, Targeting = TargetingType.Nearest, BaseDamage = 13, BaseCooldown = 1.10f, EvolvedDamage = 15, EvolvedCooldown = 0.85f, BaseRange = 680, EvolvedRange = 480, BaseSpeed = 620, EvolvedSpeed = 680, BaseDuration = 3.20f, EvolvedDuration = 3.80f, BaseCount = 1, EvolvedCount = 8, BasePierce = 4, EvolvedPierce = 6 });
            AddWeapon(new WeaponDef { Id = "W10", EvolvedId = "WE10", Name = "连珠炮", EvolvedName = "万花筒", AltName = "糖豆机", AltEvolvedName = "糖豆连珠", Description = "逐发追踪最近目标连射。", EvolvedDescription = "8 发穿透追踪弹链。", PairedPassiveId = "P01", IsGunTag = true, AffectedByAmount = true, Targeting = TargetingType.Nearest, BaseDamage = 7, BaseCooldown = 0.86f, EvolvedDamage = 12, EvolvedCooldown = 0.62f, BaseRange = 680, EvolvedRange = 760, BaseSpeed = 880, EvolvedSpeed = 960, BaseDuration = 1.45f, EvolvedDuration = 1.65f, BaseCount = 3, EvolvedCount = 8, BasePierce = 1, EvolvedPierce = 3 });
            AddWeapon(new WeaponDef { Id = "W11", EvolvedId = "WE11", Name = "鸡毛掸子", EvolvedName = "掸尘花", Description = "扇射并击退贴脸小热闹。", EvolvedDescription = "宽扇面齐射，击杀分裂子花弹。", PairedPassiveId = "P02", IsGunTag = true, AffectedByAmount = true, Targeting = TargetingType.Nearest, BaseDamage = 8, BaseCooldown = 1.08f, EvolvedDamage = 14, EvolvedCooldown = 0.80f, BaseRange = 520, EvolvedRange = 620, BaseSpeed = 780, EvolvedSpeed = 880, BaseDuration = 1.00f, EvolvedDuration = 1.15f, BaseCount = 5, EvolvedCount = 12, BaseAngleDeg = 50, EvolvedAngleDeg = 90, BasePierce = 1, EvolvedPierce = 2 });
            AddWeapon(new WeaponDef { Id = "W12", EvolvedId = "WE12", Name = "春联笔", EvolvedName = "三笔春", Description = "蓄力挥出贯穿金墨射线。", EvolvedDescription = "主笔加两侧 45° 贯穿副笔。", PairedPassiveId = "P03", IsGunTag = true, Targeting = TargetingType.Nearest, BaseDamage = 34, BaseCooldown = 1.65f, EvolvedDamage = 60, EvolvedCooldown = 1.40f, BaseRange = 960, EvolvedRange = 1150, BaseDuration = 0.80f, EvolvedDuration = 0.60f, BaseCount = 1, EvolvedCount = 1 });
            AddWeapon(new WeaponDef { Id = "W13", EvolvedId = "WE13", Name = "跳跳糖", EvolvedName = "回响糖", Description = "抛物弹跳爆弹，逐跳略衰。", EvolvedDescription = "更多弹跳并附原地二次爆。", PairedPassiveId = "P04", IsGunTag = true, AffectedByAmount = true, Targeting = TargetingType.Nearest, BaseDamage = 32, BaseCooldown = 1.90f, EvolvedDamage = 44, EvolvedCooldown = 1.55f, BaseRange = 145, EvolvedRange = 185, BaseCount = 1, EvolvedCount = 1, BasePierce = 2, EvolvedPierce = 5 });
            AddWeapon(new WeaponDef { Id = "W14", EvolvedId = "WE14", Name = "仙女棒", EvolvedName = "双旋花", Description = "锁定最近目标持续星束。", EvolvedDescription = "反向双束旋转 360° 扫场。", PairedPassiveId = "P05", IsGunTag = true, AffectedByDuration = true, Targeting = TargetingType.Nearest, BaseDamage = 7, BaseCooldown = 2.05f, EvolvedDamage = 10, EvolvedCooldown = 1.80f, BaseRange = 680, EvolvedRange = 840, BaseDuration = 2.00f, EvolvedDuration = 2.40f, BaseCount = 1, EvolvedCount = 2 });
            AddWeapon(new WeaponDef { Id = "W15", EvolvedId = "WE15", Name = "团圆勺", EvolvedName = "大团圆", Description = "钩索牵引并碰撞周边，L3 起牵引回气。", EvolvedDescription = "3 条连锁牵引、定身并强力吸血。", PairedPassiveId = "P06", IsGunTag = true, AffectedByAmount = true, Targeting = TargetingType.Nearest, BaseDamage = 14, BaseCooldown = 1.60f, EvolvedDamage = 22, EvolvedCooldown = 1.35f, BaseRange = 580, EvolvedRange = 680, BaseSpeed = 820, EvolvedSpeed = 900, BaseDuration = 0.35f, EvolvedDuration = 0.40f, BaseCount = 1, EvolvedCount = 3 });
            AddWeapon(new WeaponDef { Id = "W16", EvolvedId = "WE16", Name = "小门神", EvolvedName = "双门神", Description = "脚下部署自动射击炮台。", EvolvedDescription = "双管炮台，到期喜庆爆开。", PairedPassiveId = "P07", IsGunTag = true, AffectedByAmount = true, AffectedByDuration = true, Targeting = TargetingType.Turret, BaseDamage = 10, BaseCooldown = 3.80f, EvolvedDamage = 15, EvolvedCooldown = 3.20f, BaseRange = 560, EvolvedRange = 640, BaseSpeed = 840, EvolvedSpeed = 920, BaseDuration = 10.5f, EvolvedDuration = 13.0f, BaseCount = 1, EvolvedCount = 2 });
            AddWeapon(new WeaponDef { Id = "W17", EvolvedId = "WE17", Name = "许愿灯", EvolvedName = "满天愿", Description = "外散追踪导弹分锁小热闹。", EvolvedDescription = "更多天灯，首爆后再落一波。", PairedPassiveId = "P08", IsGunTag = true, AffectedByAmount = true, Targeting = TargetingType.Nearest, BaseDamage = 18, BaseCooldown = 1.90f, EvolvedDamage = 26, EvolvedCooldown = 1.60f, BaseRange = 125, EvolvedRange = 150, BaseSpeed = 540, EvolvedSpeed = 620, BaseDuration = 3.2f, EvolvedDuration = 3.8f, BaseCount = 3, EvolvedCount = 5 });
        }

        private static void InitPassives()
        {
            AddPassive(new PassiveDef { Id = "P01", Name = "红火苗", Description = "全局劲头 +10%/级。", PrimaryAttr = AttrId.Might, PerLevelPrimary = 0.10f, PairedWeaponsNote = "配对：红绸扇 / 连珠炮" });
            AddPassive(new PassiveDef { Id = "P02", Name = "春风哨", Description = "飞行速度 +10%/级。", PrimaryAttr = AttrId.ProjectileSpeed, PerLevelPrimary = 0.10f, PairedWeaponsNote = "配对：糖葫芦 / 鸡毛掸子" });
            AddPassive(new PassiveDef { Id = "P03", Name = "大花伞", Description = "攻击范围 +10%/级。", PrimaryAttr = AttrId.Area, PerLevelPrimary = 0.10f, PairedWeaponsNote = "配对：小灯笼 / 春联笔" });
            AddPassive(new PassiveDef { Id = "P04", Name = "灶糖", Description = "手气 +10%/级。", PrimaryAttr = AttrId.Luck, PerLevelPrimary = 0.10f, PairedWeaponsNote = "配对：拜年帖 / 跳跳糖" });
            AddPassive(new PassiveDef { Id = "P05", Name = "小砂锅", Description = "留场时间 +10%/级。", PrimaryAttr = AttrId.Duration, PerLevelPrimary = 0.10f, PairedWeaponsNote = "配对：糖霜雨 / 仙女棒" });
            AddPassive(new PassiveDef { Id = "P06", Name = "鞭炮引", Description = "留场 +10%/级；数量 L1/L3 各 +1。", PrimaryAttr = AttrId.Duration, PerLevelPrimary = 0.10f, HasSecondary = true, SecondaryAttr = AttrId.Amount, PerLevelSecondary = 0.5f, PairedWeaponsNote = "配对：小鞭炮 / 团圆勺" });
            AddPassive(new PassiveDef { Id = "P07", Name = "拨浪鼓", Description = "冷却缩减 +6%/级。", PrimaryAttr = AttrId.Cooldown, PerLevelPrimary = 0.06f, PairedWeaponsNote = "配对：暖手炉 / 小门神" });
            AddPassive(new PassiveDef { Id = "P08", Name = "聚福袋", Description = "福气加成 +10%/级（不改喜气）。", PrimaryAttr = AttrId.Greed, PerLevelPrimary = 0.10f, PairedWeaponsNote = "配对：大爆竹 / 许愿灯" });
            AddPassive(new PassiveDef { Id = "SI01", Name = "巧手", Description = "仅小剪刀：局部伤害 +10%/级。", IsExclusiveC05 = true, PrimaryAttr = AttrId.Might, PerLevelPrimary = 0.10f, PairedWeaponsNote = "仅剪春 · 小剪刀进化配对" });
            AddPassive(new PassiveDef { Id = "SI02", Name = "花边", Description = "仅小剪刀：局部范围 +10%/级。", IsExclusiveC05 = true, PrimaryAttr = AttrId.Area, PerLevelPrimary = 0.10f, PairedWeaponsNote = "仅剪春 · 小剪刀进化配对" });
            AddPassive(new PassiveDef { Id = "SI03", Name = "快剪", Description = "仅小剪刀：局部弹速 +10%/级。", IsExclusiveC05 = true, PrimaryAttr = AttrId.ProjectileSpeed, PerLevelPrimary = 0.10f, PairedWeaponsNote = "仅剪春 · 小剪刀进化配对" });
            AddPassive(new PassiveDef { Id = "SI04", Name = "回锋", Description = "仅小剪刀：局部冷却 -6%/级。", IsExclusiveC05 = true, PrimaryAttr = AttrId.Cooldown, PerLevelPrimary = 0.06f, PairedWeaponsNote = "仅剪春 · 小剪刀进化配对" });
        }

        private static void InitUpgrades()
        {
            AddUpgrade(new UpgradeDef { Id = "U01", Name = "新棉袄", Description = "元气上限 +20/级", MaxLevel = 5, BaseCost = 30, Attr = AttrId.MaxHp, PerLevel = 20f });
            AddUpgrade(new UpgradeDef { Id = "U02", Name = "热汤小灶", Description = "元气回复 +0.2/秒/级", MaxLevel = 5, BaseCost = 40, Attr = AttrId.Recovery, PerLevel = 0.2f });
            AddUpgrade(new UpgradeDef { Id = "U03", Name = "平安结", Description = "护甲 +1/级", MaxLevel = 3, BaseCost = 80, Attr = AttrId.Armor, PerLevel = 1f });
            AddUpgrade(new UpgradeDef { Id = "U04", Name = "踏春靴", Description = "脚程 +3%/级", MaxLevel = 4, BaseCost = 50, Attr = AttrId.MoveSpeed, PerLevel = 0.03f });
            AddUpgrade(new UpgradeDef { Id = "U05", Name = "旺火把", Description = "劲头 +5%/级", MaxLevel = 5, BaseCost = 60, Attr = AttrId.Might, PerLevel = 0.05f });
            AddUpgrade(new UpgradeDef { Id = "U06", Name = "大圆桌", Description = "范围 +5%/级", MaxLevel = 4, BaseCost = 60, Attr = AttrId.Area, PerLevel = 0.05f });
            AddUpgrade(new UpgradeDef { Id = "U07", Name = "顺风燕", Description = "飞行速度 +5%/级", MaxLevel = 3, BaseCost = 40, Attr = AttrId.ProjectileSpeed, PerLevel = 0.05f });
            AddUpgrade(new UpgradeDef { Id = "U08", Name = "快板儿", Description = "冷却缩减 +3%/级", MaxLevel = 4, BaseCost = 70, Attr = AttrId.Cooldown, PerLevel = 0.03f });
            AddUpgrade(new UpgradeDef { Id = "U09", Name = "聚宝盆", Description = "手气 +5%、拾福范围 +0.1m/级", MaxLevel = 3, BaseCost = 50, Attr = AttrId.Luck, PerLevel = 0.05f, HasSecondary = true, SecondaryAttr = AttrId.PickupRadius, SecondaryPerLevel = 10f });
            AddUpgrade(new UpgradeDef { Id = "U10", Name = "红账本", Description = "喜气 +5%、福气 +5%/级", MaxLevel = 3, BaseCost = 50, Attr = AttrId.XpGain, PerLevel = 0.05f, HasSecondary = true, SecondaryAttr = AttrId.Greed, SecondaryPerLevel = 0.05f });
            AddUpgrade(new UpgradeDef { Id = "U11", Name = "续灯火", Description = "自动复活再出发 +1 次", MaxLevel = 1, BaseCost = 500, Attr = AttrId.Revival, PerLevel = 1f });
            AddUpgrade(new UpgradeDef { Id = "U12", Name = "大场面", Description = "换一换 / 先跳过 / 请走开各 +1", MaxLevel = 2, BaseCost = 150, Attr = AttrId.Amount, PerLevel = 0f });
        }

        private static void InitTrainings()
        {
            AddTraining(new TrainingDef { Attr = AttrId.MaxHp, Name = "元气满满", Description = "元气上限 +20，当前元气同步 +20。", PerLayer = 20f, MaxLayers = 50 });
            AddTraining(new TrainingDef { Attr = AttrId.Recovery, Name = "回气有方", Description = "每秒自然回复 +0.15。", PerLayer = 0.15f, MaxLayers = 40 });
            AddTraining(new TrainingDef { Attr = AttrId.Armor, Name = "护身有招", Description = "护甲 +1，少掉点元气。", PerLayer = 1f, MaxLayers = 15 });
            AddTraining(new TrainingDef { Attr = AttrId.MoveSpeed, Name = "脚下生风", Description = "脚程 +3%。", PerLayer = 0.03f, MaxLayers = 20, IsPercent = true });
            AddTraining(new TrainingDef { Attr = AttrId.Might, Name = "手上有劲", Description = "全局劲头 +5%。", PerLayer = 0.05f, MaxLayers = 40, IsPercent = true });
            AddTraining(new TrainingDef { Attr = AttrId.Area, Name = "大开大合", Description = "范围 +4%。", PerLayer = 0.04f, MaxLayers = 35, IsPercent = true });
            AddTraining(new TrainingDef { Attr = AttrId.ProjectileSpeed, Name = "飞得欢快", Description = "飞行速度 +4%。", PerLayer = 0.04f, MaxLayers = 25, IsPercent = true });
            AddTraining(new TrainingDef { Attr = AttrId.Duration, Name = "多待一会儿", Description = "留场时间 +4%。", PerLayer = 0.04f, MaxLayers = 35, IsPercent = true });
            AddTraining(new TrainingDef { Attr = AttrId.Amount, Name = "多多益善", Description = "数量 +1。", PerLayer = 1f, MaxLayers = 4 });
            AddTraining(new TrainingDef { Attr = AttrId.Cooldown, Name = "眼疾手快", Description = "冷却缩减 +3%。", PerLayer = 0.03f, MaxLayers = 15, IsPercent = true });
            AddTraining(new TrainingDef { Attr = AttrId.Luck, Name = "手气正旺", Description = "手气 +5%。", PerLayer = 0.05f, MaxLayers = 20, IsPercent = true });
            AddTraining(new TrainingDef { Attr = AttrId.XpGain, Name = "喜气盈门", Description = "喜气加成 +5%。", PerLayer = 0.05f, MaxLayers = 50, IsPercent = true });
            AddTraining(new TrainingDef { Attr = AttrId.Greed, Name = "福气满兜", Description = "福气加成 +5%。", PerLayer = 0.05f, MaxLayers = 50, IsPercent = true });
            AddTraining(new TrainingDef { Attr = AttrId.Curse, Name = "热热闹闹", Description = "小热闹生命+5%/数+2.5%/速+1.25%；喜气福气+5%。", PerLayer = 0.05f, MaxLayers = 10, IsPercent = true });
            AddTraining(new TrainingDef { Attr = AttrId.PickupRadius, Name = "手到福来", Description = "拾福范围 +0.1m。", PerLayer = 10f, MaxLayers = 8 });
            AddTraining(new TrainingDef { Attr = AttrId.Revival, Name = "再来一程", Description = "元气见底自动复活 +1 次。", PerLayer = 1f, MaxLayers = 1 });
            AddTraining(new TrainingDef { Attr = AttrId.AttackRange, Name = "手到擒来", Description = "出手距离 +5%。", PerLayer = 0.05f, MaxLayers = 30, IsPercent = true });
            AddTraining(new TrainingDef { Attr = AttrId.AttackSpeed, Name = "出手如风", Description = "出手速度 +4%。", PerLayer = 0.04f, MaxLayers = 30, IsPercent = true });
        }

        private static void InitEnemies()
        {
            AddEnemy(new EnemyDef { Id = "E01", Name = "糯米团", Description = "软糯滚来的直线小淘气。", BaseHp = 22, BaseDamage = 7, BaseSpeed = 55, Armor = 0, Xp = 2, FortuneChance = 0.12f, FortuneAmount = 1, Group = 0, Radius = 17 });
            AddEnemy(new EnemyDef { Id = "E02", Name = "蹦蹦豆", Description = "成群蹦跳的小快腿。", BaseHp = 14, BaseDamage = 5, BaseSpeed = 106, Armor = 0, Xp = 2, FortuneChance = 0.10f, FortuneAmount = 1, Group = 0, Radius = 15 });
            AddEnemy(new EnemyDef { Id = "E03", Name = "小陀螺", Description = "预警后笔直冲刺一截。", BaseHp = 36, BaseDamage = 13, BaseSpeed = 70, Armor = 0, Xp = 3, FortuneChance = 0.10f, FortuneAmount = 1, Group = 0, Radius = 18, TelegraphSec = 0.6f });
            AddEnemy(new EnemyDef { Id = "E04", Name = "大年糕", Description = "慢速耐拍，抗控减半。", BaseHp = 105, BaseDamage = 16, BaseSpeed = 36, Armor = 2, Xp = 6, FortuneChance = 0.16f, FortuneAmount = 2, Group = 0, Radius = 25 });
            AddEnemy(new EnemyDef { Id = "E05", Name = "金桔瓣", Description = "散开后会分裂 2 颗小桔瓣。", BaseHp = 44, BaseDamage = 11, BaseSpeed = 60, Armor = 0, Xp = 4, FortuneChance = 0.10f, FortuneAmount = 1, Group = 0, Radius = 18 });
            AddEnemy(new EnemyDef { Id = "E06", Name = "纸弹弓", Description = "中距离发纸团。", BaseHp = 38, BaseDamage = 12, BaseSpeed = 60, Armor = 0, Xp = 4, FortuneChance = 0.12f, FortuneAmount = 1, Group = 0, Radius = 18 });
            AddEnemy(new EnemyDef { Id = "E07", Name = "咕嘟锅", Description = "预警后留热圈，击败也留。", BaseHp = 58, BaseDamage = 12, BaseSpeed = 24, Armor = 0, Xp = 5, FortuneChance = 0.11f, FortuneAmount = 1, Group = 1, Radius = 24, TelegraphSec = 0.7f });
            AddEnemy(new EnemyDef { Id = "E08", Name = "小风车", Description = "弧线绕行，受击加速。", BaseHp = 30, BaseDamage = 10, BaseSpeed = 80, Armor = 0, Xp = 3, FortuneChance = 0.09f, FortuneAmount = 1, Group = 1, Radius = 18 });
            AddEnemy(new EnemyDef { Id = "E09", Name = "小唢呐", Description = "为周围小热闹鼓劲加速。", BaseHp = 68, BaseDamage = 10, BaseSpeed = 50, Armor = 1, Xp = 6, FortuneChance = 0.14f, FortuneAmount = 2, Group = 1, Radius = 23, TelegraphSec = 0.5f });
            AddEnemy(new EnemyDef { Id = "E10", Name = "黏黏糖", Description = "留下让玩家慢半拍的糖带。", BaseHp = 62, BaseDamage = 11, BaseSpeed = 65, Armor = 0, Xp = 5, FortuneChance = 0.12f, FortuneAmount = 1, Group = 1, Radius = 20 });
            AddEnemy(new EnemyDef { Id = "E11", Name = "大铜鼓", Description = "重甲慢坦，考验单发。", BaseHp = 145, BaseDamage = 20, BaseSpeed = 40, Armor = 4, Xp = 9, FortuneChance = 0.20f, FortuneAmount = 3, Group = 2, Radius = 28 });
            AddEnemy(new EnemyDef { Id = "E12", Name = "闪纸鸢", Description = "预警后朝前闪现一截。", BaseHp = 36, BaseDamage = 15, BaseSpeed = 70, Armor = 0, Xp = 5, FortuneChance = 0.11f, FortuneAmount = 1, Group = 2, Radius = 19, TelegraphSec = 0.6f });
            AddEnemy(new EnemyDef { Id = "EL01", Name = "掌勺大厨", Description = "大圈锅铲砸击并摇来蹦蹦豆。", BaseHp = 320, BaseDamage = 18, BaseSpeed = 60, Armor = 2, Xp = 45, FortuneChance = 1f, FortuneAmount = 35, Group = 3, Radius = 34, TelegraphSec = 0.8f });
            AddEnemy(new EnemyDef { Id = "B01", Name = "花灯大王", Description = "压轴大咖！环弹、召唤与远距逼近。", BaseHp = 3200, BaseDamage = 24, BaseSpeed = 45, Armor = 3, Xp = 250, FortuneChance = 1f, FortuneAmount = 180, Group = 4, Radius = 48, TelegraphSec = 0.7f });
        }

        private static void InitStages()
        {
            AddStage(new StageDef { Id = "M01", Name = "花灯街", Description = "朱红城墙环抱的月夜古街，花灯映水，石桥横波，楼阁连巷。", ColorSummary = "月夜蓝青 · 朱红城垣 · 暖金灯影" });
            AddStage(new StageDef { Id = "M02", Name = "梅林野集", Description = "茅舍竹篱、红梅松涛间的乡野小集，溪水蜿蜒，木桥通幽。", ColorSummary = "暖珀暮林 · 青翠竹梅 · 红木小桥" });
            AddStage(new StageDef { Id = "M03", Name = "团圆小院", Description = "白墙黛瓦的四合庭院，护院河水环绕，圆桌暖锅灯影相迎。", ColorSummary = "雪霁松石 · 红梅庭院 · 暖炉烛光" });
        }

        private static void InitAchievements()
        {
            AddAch(new AchievementDef { Id = "A01", Category = "start", CategoryName = "启程篇", Name = "开门见喜", Title = "开门见喜", Description = "守岁局一次稳稳通关！" });
            AddAch(new AchievementDef { Id = "A02", Category = "start", CategoryName = "启程篇", Name = "灯王点赞", Title = "灯王点赞", Description = "任意一局击败花灯大王至少一次。" });
            AddAch(new AchievementDef { Id = "A03", Category = "start", CategoryName = "启程篇", Name = "花样翻新", Title = "花样翻新", Description = "首次完成任一基础武器进化。" });
            AddAch(new AchievementDef { Id = "A04", Category = "start", CategoryName = "启程篇", Name = "越守越亮", Title = "越守越亮", Description = "六位同行伙伴各自标准通关一次。" });
            AddAch(new AchievementDef { Id = "A05", Category = "start", CategoryName = "启程篇", Name = "滴水不沾", Title = "滴水不沾", Description = "守岁局通关且未受敌方伤害。" });
            AddAch(new AchievementDef { Id = "A06", Category = "start", CategoryName = "启程篇", Name = "好事成双", Title = "好事成双", Description = "同局击败普通与强化掌勺大厨。" });
            AddAch(new AchievementDef { Id = "A07", Category = "start", CategoryName = "启程篇", Name = "一灯到底", Title = "一灯到底", Description = "守岁局通关且未消耗再出发。" });
            AddAch(new AchievementDef { Id = "A08", Category = "start", CategoryName = "启程篇", Name = "临近零点", Title = "临近零点", Description = "进入 P6 收束阶段（第 12 分半起）。" });
            AddAch(new AchievementDef { Id = "A09", Category = "start", CategoryName = "启程篇", Name = "双喜临门", Title = "双喜临门", Description = "同局进化 2 条不同基础武器线。" });
            AddAch(new AchievementDef { Id = "A10", Category = "start", CategoryName = "启程篇", Name = "六宝到手", Title = "六宝到手", Description = "同局 6 个武器槽全部装满。" });

            AddAch(new AchievementDef { Id = "A11", Category = "challenge", CategoryName = "拿手篇", Name = "险中守岁", Title = "险中守岁", Description = "守岁局通关当刻元气 ≤ 上限 20%。" });
            AddAch(new AchievementDef { Id = "A12", Category = "challenge", CategoryName = "拿手篇", Name = "灯又亮了", Title = "灯又亮了", Description = "触发至少一次再出发并标准通关。" });
            AddAch(new AchievementDef { Id = "A13", Category = "challenge", CategoryName = "拿手篇", Name = "单程镇灯王", Title = "单程镇灯王", Description = "击败花灯大王且未消耗再出发。" });
            AddAch(new AchievementDef { Id = "A14", Category = "challenge", CategoryName = "拿手篇", Name = "无伤镇灯王", Title = "无伤镇灯王", Description = "击败花灯大王且未受敌方伤害。" });
            AddAch(new AchievementDef { Id = "A15", Category = "challenge", CategoryName = "拿手篇", Name = "素手守岁", Title = "素手守岁", Description = "守岁局通关且未拾取任何宝匣。" });
            AddAch(new AchievementDef { Id = "A16", Category = "challenge", CategoryName = "拿手篇", Name = "顺其自然", Title = "顺其自然", Description = "守岁局通关且未用换一换/先跳过/请走开。" });
            AddAch(new AchievementDef { Id = "A17", Category = "challenge", CategoryName = "拿手篇", Name = "一器守岁", Title = "一器守岁", Description = "守岁局通关且仅使用初始武器线。" });
            AddAch(new AchievementDef { Id = "A18", Category = "challenge", CategoryName = "拿手篇", Name = "四样拿手", Title = "四样拿手", Description = "同局同时拥有 4 张 4 级被动牌。" });
            AddAch(new AchievementDef { Id = "A19", Category = "challenge", CategoryName = "拿手篇", Name = "六器全亮", Title = "六器全亮", Description = "同局 6 个武器槽全部为进化形态。" });
            AddAch(new AchievementDef { Id = "A20", Category = "challenge", CategoryName = "拿手篇", Name = "单程破大厨", Title = "单程破大厨", Description = "击败强化掌勺大厨且未消耗再出发。" });

            AddAch(new AchievementDef { Id = "A21", Category = "build", CategoryName = "巧手篇", Name = "一把玩到家", Title = "一把玩到家", Description = "任一基础武器线升至 6 级。" });
            AddAch(new AchievementDef { Id = "A22", Category = "build", CategoryName = "巧手篇", Name = "练到极致", Title = "练到极致", Description = "任一非再出发练手满层或属性达上限。" });
            AddAch(new AchievementDef { Id = "A23", Category = "build", CategoryName = "巧手篇", Name = "三宝焕新", Title = "三宝焕新", Description = "同局同时持有 3 把进化武器。" });
            AddAch(new AchievementDef { Id = "A24", Category = "build", CategoryName = "巧手篇", Name = "三招全用", Title = "三招全用", Description = "同局换一换/先跳过/请走开各用 ≥1 次。" });
            AddAch(new AchievementDef { Id = "A25", Category = "build", CategoryName = "巧手篇", Name = "三把都到家", Title = "三把都到家", Description = "同局 3 条不同基础武器线升至 6 级。" });
            AddAch(new AchievementDef { Id = "A26", Category = "build", CategoryName = "巧手篇", Name = "长明两时辰", Title = "长明两时辰", Description = "无尽守岁单局存活满 2 小时。" });

            AddAch(new AchievementDef { Id = "A27", Category = "exploration", CategoryName = "寻福篇", Name = "千喜满街", Title = "千喜满街", Description = "同局哄好 1,000 个小热闹（含召唤/分裂）。" });
            AddAch(new AchievementDef { Id = "A28", Category = "exploration", CategoryName = "寻福篇", Name = "三十开匣", Title = "三十开匣", Description = "同局开启 30 个年货匣。" });
            AddAch(new AchievementDef { Id = "A29", Category = "exploration", CategoryName = "寻福篇", Name = "破大厨", Title = "破大厨", Description = "击败强化掌勺大厨至少一次。" });
            AddAch(new AchievementDef { Id = "A30", Category = "exploration", CategoryName = "寻福篇", Name = "静守团圆", Title = "守岁清风", Description = "守岁局通关且整局未击败花灯大王。", HiddenBeforeUnlock = true });
            AddAch(new AchievementDef { Id = "A31", Category = "exploration", CategoryName = "寻福篇", Name = "连连开匣", Title = "连连开匣", Description = "同局开启 8 个年货匣。" });
            AddAch(new AchievementDef { Id = "A32", Category = "exploration", CategoryName = "寻福篇", Name = "花样再翻新", Title = "花样再翻新", Description = "同局开启 4 个花灯宝匣。" });
            AddAch(new AchievementDef { Id = "A33", Category = "exploration", CategoryName = "寻福篇", Name = "福气兜里满", Title = "福气兜里满", Description = "累计实际入账福气达到 6,000。" });
            AddAch(new AchievementDef { Id = "A34", Category = "exploration", CategoryName = "寻福篇", Name = "六把都到家", Title = "六把都到家", Description = "同局 6 条不同基础武器线升至 6 级。" });
            AddAch(new AchievementDef { Id = "A35", Category = "exploration", CategoryName = "寻福篇", Name = "十二小热闹全见", Title = "十二小热闹全见", Description = "同局直接哄好全部 12 种原生普通小热闹。" });

            AddAch(new AchievementDef { Id = "A36", Category = "completion", CategoryName = "团圆篇", Name = "岁岁皆团圆", Title = "守岁大满贯", Description = "解锁其余 35 枚福印，点亮「万家灯火」。" });
        }

        public static string GetWeaponDisplayName(WeaponDef w, string heroId, bool evolved)
        {
            bool useAlt = w.Id == "W10" && heroId != "C06";
            if (evolved) return useAlt ? w.AltEvolvedName : w.EvolvedName;
            return useAlt ? w.AltName : w.Name;
        }

        public static int ClampDifficulty(int difficulty)
        {
            if (difficulty < 1) return 1;
            if (difficulty > MaxDifficulty) return MaxDifficulty;
            return difficulty;
        }

        public static string GetDifficultyLabel(GameMode mode, int difficulty)
        {
            if (mode == GameMode.Endless) return "无尽守岁";
            int idx = ClampDifficulty(difficulty) - 1;
            return $"难度 {DifficultyRoman[idx]} · {DifficultyNames[idx]}";
        }
    }
}
