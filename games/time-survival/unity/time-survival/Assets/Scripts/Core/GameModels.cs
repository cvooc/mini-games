using System;
using System.Collections.Generic;

namespace TimeSurvival.Core
{
    public enum GameMode
    {
        Standard = 0, // 守岁局 900s
        Endless = 1   // 无尽守岁
    }

    public enum RunPhase
    {
        Active = 0,
        Paused = 1,
        Choice = 2,
        Chest = 3,
        DownPending = 4,
        Ended = 5
    }

    public enum RunOutcome
    {
        None = 0,
        Victory = 1,
        Failed = 2,
        Withdrawn = 3
    }

    public enum AttrId
    {
        MaxHp = 0,
        Recovery,
        Armor,
        MoveSpeed,
        Might,
        Area,
        ProjectileSpeed,
        Duration,
        Amount,
        Cooldown,
        Luck,
        XpGain,
        Greed,
        Curse,
        PickupRadius,
        Revival,
        AttackRange,
        AttackSpeed
    }

    public enum EnemyKind
    {
        Normal = 0,
        Elite = 1,
        Boss = 2,
        Summon = 3,
        Split = 4
    }

    public enum TargetingType
    {
        MoveDir = 0,
        Nearest = 1,
        Self = 2,
        RandomGround = 3,
        FixedRing = 4,
        Turret = 5
    }

    public enum ChoiceCardKind
    {
        WeaponNew = 0,
        WeaponUpgrade,
        PassiveNew,
        PassiveUpgrade,
        Training,
        FallbackHeal,
        FallbackFortune
    }

    public enum WaveEventKind
    {
        None = 0,
        FastSwarm = 1,
        RingEncircle = 2,
        ArmorWall = 3,
        EliteHorde = 4,
        FinalTide = 5
    }

    public sealed class WaveDef
    {
        public int Minute;
        public int MinActiveFloor;
        public int SpawnPer10Sec;
        public float HpMult;
        public float DmgMult;
        public string[] EnemyPoolIds;
        public int[] EnemyWeights;
        public WaveEventKind EventKind;
        public int EventCount;
        public string EventEnemyId;
        public string EventBanner;
    }

    public enum FxEventType
    {
        Hit = 0,
        EnemyDefeated,
        PlayerHit,
        PlayerRevived,
        WeaponFired,
        Explosion,
        PickupXp,
        PickupFortune,
        PickupHeal,
        ChestOpened,
        WeaponEvolved,
        LevelUp,
        BossWarning,
        EliteWarning,
        AchievementUnlocked,
        Milestone,
        ScreenShake,
        PickupMagnet,
        WaveEvent
    }

    [Serializable]
    public struct Vec2
    {
        public float X;
        public float Y;
        public Vec2(float x, float y) { X = x; Y = y; }
        public float LengthSq => X * X + Y * Y;
        public float Length => (float)Math.Sqrt(LengthSq);
        public static Vec2 Zero => new Vec2(0f, 0f);
        public Vec2 Normalized()
        {
            float len = Length;
            return len > 1e-5f ? new Vec2(X / len, Y / len) : Zero;
        }
        public static Vec2 operator +(Vec2 a, Vec2 b) => new Vec2(a.X + b.X, a.Y + b.Y);
        public static Vec2 operator -(Vec2 a, Vec2 b) => new Vec2(a.X - b.X, a.Y - b.Y);
        public static Vec2 operator *(Vec2 a, float s) => new Vec2(a.X * s, a.Y * s);
    }

    public sealed class HeroDef
    {
        public string Id;
        public string Name;
        public string TraitName;
        public string TraitSummary;
        public string Description;
        public string StartWeaponId;
        public int BaseHp;
        public int BonusArmor;
        public float BonusXpGain;
        public float BonusArea;
        public float BonusDuration;
        public int BonusAmount;
        public float LocalW09DamageMult = 1f;
        public float LocalGunCooldownMult = 1f;
        public string[] WeaponPool;
        public string[] PassivePool;
        public string PoolSummary;
    }

    public sealed class WeaponDef
    {
        public string Id;
        public string EvolvedId;
        public string Name;
        public string EvolvedName;
        public string AltName;        // W10 B skin
        public string AltEvolvedName; // WE10 B skin
        public string Description;
        public string EvolvedDescription;
        public string PairedPassiveId; // "" means any SI01-SI04 (for W09)
        public bool IsGunTag;
        public bool AffectedByAmount;
        public bool AffectedByDuration;
        public TargetingType Targeting;
        public float BaseDamage;
        public float BaseCooldown;
        public float EvolvedDamage;
        public float EvolvedCooldown;
        public float BaseRange;
        public float EvolvedRange;
        public float BaseSpeed;
        public float EvolvedSpeed;
        public float BaseDuration;
        public float EvolvedDuration;
        public int BaseCount;
        public int EvolvedCount;
        public int BasePierce;
        public int EvolvedPierce;
        public float BaseAngleDeg;
        public float EvolvedAngleDeg;
    }

    public sealed class PassiveDef
    {
        public string Id;
        public string Name;
        public string Description;
        public bool IsExclusiveC05;
        public AttrId PrimaryAttr;
        public float PerLevelPrimary;
        public bool HasSecondary;
        public AttrId SecondaryAttr;
        public float PerLevelSecondary;
        public string PairedWeaponsNote;
    }

    public sealed class UpgradeDef
    {
        public string Id;
        public string Name;
        public string Description;
        public int MaxLevel;
        public int BaseCost;
        public AttrId Attr;
        public float PerLevel;
        public bool HasSecondary;
        public AttrId SecondaryAttr;
        public float SecondaryPerLevel;
    }

    public sealed class TrainingDef
    {
        public AttrId Attr;
        public string Name;
        public string Description;
        public float PerLayer;
        public int MaxLayers;
        public bool IsPercent;
    }

    public sealed class EnemyDef
    {
        public string Id;
        public string Name;
        public string Description;
        public int BaseHp;
        public int BaseDamage;
        public float BaseSpeed;
        public int Armor;
        public int Xp;
        public float FortuneChance;
        public int FortuneAmount;
        public int Group; // 0=A, 1=B, 2=C, 3=Elite, 4=Boss
        public float Radius;
        public float TelegraphSec;
    }

    public sealed class StageDef
    {
        public string Id;
        public string Name;
        public string Description;
        public string ColorSummary;
    }

    public sealed class AchievementDef
    {
        public string Id;
        public string Category; // start, challenge, build, exploration, completion
        public string CategoryName;
        public string Name;
        public string Title;
        public string Description;
        public bool HiddenBeforeUnlock;
    }

    public sealed class WeaponSlotState
    {
        public string WeaponId;
        public int Level; // 1..6
        public bool Evolved;
        public bool Banished;
        public float CooldownTimer;
        public float ChargeTimer;
        public bool IsCharging;
        public int ShotCounter;
    }

    public sealed class PassiveSlotState
    {
        public string PassiveId;
        public int Level; // 1..4
        public bool Banished;
    }

    public sealed class EnemyState
    {
        public int Handle;
        public string DefId;
        public EnemyKind Kind;
        public bool IsEnhanced;
        public float X;
        public float Y;
        public int Hp;
        public int MaxHp;
        public int Damage;
        public float BaseSpeed;
        public int Armor;
        public int Xp;
        public float FortuneChance;
        public int FortuneAmount;
        public float Radius;
        public float ContactTimer;
        public float HitFlashTimer;
        public float HitReactionTimer;
        public float SlowPct;
        public float SlowTimer;
        public float StunTimer;
        public float StunImmunityTimer;
        public float VulnTimer;
        public float VulnBonus;
        public float HasteTimer;
        public float ActionTimer;
        public float SecondaryTimer;
        public float TelegraphTimer;
        public float DashTimer;
        public float DashDirX;
        public float DashDirY;
        public float BlinkTargetX;
        public float BlinkTargetY;
        public float FarAwayTimer;
        public float PullTimer;
        public float PullTargetX;
        public float PullTargetY;
        public float PullCollisionDmg;
        public float MoveDirX;
        public float MoveDirY;
        public bool FacingLeft;
        public float LastCheckX;
        public float LastCheckY;
        public float StuckCheckTimer;
        public float StuckBoostTimer;
        public bool Alive = true;
    }

    public sealed class ProjectileState
    {
        public int Handle;
        public bool IsPlayer;
        public string VisualId;
        public float X;
        public float Y;
        public float Vx;
        public float Vy;
        public float Radius;
        public float Damage;
        public float Life;
        public float MaxLife;
        public int Pierce;
        public int BouncesLeft;
        public float KnockbackPx;
        public float VulnerableSec;
        public float VulnerablePct;
        public float StunSec;
        public float SlowPct;
        public bool Returning;
        public bool IsOrbit;
        public float OrbitAngle;
        public float OrbitRadius;
        public float OrbitSpeed;
        public bool Homing;
        public bool ExplodeOnEnd;
        public float ExplodeRadius;
        public bool SpawnFireZone;
        public bool SecondaryEcho;
        public bool SplitOnKill;
        public bool IsBeam;
        public float BeamAngle;
        public float BeamLength;
        public float BeamWidth;
        public bool FollowPlayer;
        public float BeamAngularSpeed;
        public bool IsTurret;
        public float FireTimer;
        public int FiredRounds;
        public bool EvolvedTurret;
        public HashSet<int> HitHandles = new HashSet<int>();
        public bool Alive = true;
    }

    public sealed class GroundZoneState
    {
        public int Handle;
        public bool IsPlayer;
        public string Kind; // sugar, fire, aura, e07_heat, e10_glue, slam_warn
        public float X;
        public float Y;
        public float Radius;
        public float Width;
        public float Length;
        public float Angle;
        public float Life;
        public float MaxLife;
        public float Windup;
        public float TickInterval;
        public float TickTimer;
        public float Damage;
        public float SlowPct;
        public float VulnPct;
        public bool LifestealOnHit;
        public bool Alive = true;
    }

    public sealed class DestructibleState
    {
        public int Handle;
        public string DefId = "BRAZIER01";
        public float X;
        public float Y;
        public float Radius = 26f;
        public bool Alive = true;
    }

    public sealed class PickupState
    {
        public int Handle;
        public string ItemId; // ITEM01, ITEM02, ITEM03, CHEST01, CHEST02
        public float X;
        public float Y;
        public int Value;
        public float Age;
        public bool Magnetized;
        public bool Alive = true;
    }

    public sealed class ChoiceOption
    {
        public int Index;
        public ChoiceCardKind Kind;
        public string TargetId; // weapon/passive id or AttrId name
        public string Title;
        public string Subtitle;
        public string Description;
        public string Tag;
        public string EvolutionHint;
        public bool CanBanish;
        public bool IsCurse;
    }

    public sealed class ChestRewardItem
    {
        public string VisualId;
        public string Title;
        public string Detail;
        public bool IsEvolution;
    }

    public sealed class ChestRevealState
    {
        public string ChestId; // CHEST01 / CHEST02
        public string Title;
        public List<ChestRewardItem> Items = new List<ChestRewardItem>();
    }

    public sealed class FxEvent
    {
        public FxEventType Type;
        public float X;
        public float Y;
        public float Value;
        public string Text;
        public string VisualId;
        public bool Critical;
    }

    public sealed class RunSummary
    {
        public GameMode Mode;
        public int Difficulty = 1;
        public RunOutcome Outcome;
        public string HeroId;
        public string StageId;
        public float ElapsedSeconds;
        public int Level;
        public int KillsAll;
        public int FortuneEarned;
        public bool IsNewBestTime;
        public List<string> NewAchievements = new List<string>();
        public List<string> NewDiscoveries = new List<string>();
    }

    [Serializable]
    public sealed class RunRecord
    {
        public string RunId;
        public int Mode;
        public int Difficulty = 1;
        public int Outcome;
        public string HeroId;
        public string StageId;
        public float ElapsedSeconds;
        public int Kills;
        public int Fortune;
        public long FinishedUtcTicks;
    }

    [Serializable]
    public sealed class SaveProfileData
    {
        public int SchemaVersion = 1;
        public int FortuneBalance = 0;
        public int TotalFortuneEarned = 0;
        public int LastMode = 0;
        public int LastDifficulty = 1;
        public string LastHeroId = "C01";
        public string LastStageId = "M01";
        public bool TutorialCompleted = false;
        public bool Cos01Unlocked = false;
        public bool Cos01Enabled = true;
        public float BestStandardSeconds = 0f;
        public float BestEndlessSeconds = 0f;

        // Settings defaults per docs/13
        public bool SfxEnabled = true;
        public bool BgmEnabled = true;
        public bool HapticsEnabled = true;
        public bool ReducedMotion = false;
        public int QualityTier = 0; // 0=High, 1=Medium, 2=Low

        public List<string> UpgradeIds = new List<string>();
        public List<int> UpgradeLevels = new List<int>();
        public List<bool> UpgradeEnabled = new List<bool>();
        public List<string> UnlockedAchievements = new List<string>();
        public List<string> StandardVictoryHeroes = new List<string>();
        public List<string> DiscoveredCodexIds = new List<string>();
        public List<string> AppliedSettlementIds = new List<string>();
        public List<string> StageProgressIds = new List<string>();
        public List<int> StageHighestCleared = new List<int>();
        public List<RunRecord> RecentRuns = new List<RunRecord>();
    }
}
