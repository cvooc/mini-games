using System;
using System.Collections.Generic;

namespace TimeSurvival.Core
{
    /// <summary>
    /// Pure C# offline profile store: fortune balance, U01-U12 purchase & per-item toggle,
    /// 36 achievements, COS01, codex discoveries, latest 50 run records, and idempotent settlement.
    /// </summary>
    public sealed class SaveProfileStore
    {
        public const int MaxRecentRuns = 50;
        public SaveProfileData Data { get; private set; }

        public SaveProfileStore(SaveProfileData initial = null)
        {
            Data = initial ?? CreateDefault();
            EnsureDefaults();
        }

        public static SaveProfileData CreateDefault()
        {
            var d = new SaveProfileData();
            // Heroes and stages start discovered per docs/13 UX-14
            foreach (var h in GameCatalog.HeroList) d.DiscoveredCodexIds.Add(h.Id);
            foreach (var s in GameCatalog.StageList) d.DiscoveredCodexIds.Add(s.Id);
            return d;
        }

        private void EnsureDefaults()
        {
            if (Data.UpgradeIds == null) Data.UpgradeIds = new List<string>();
            if (Data.UpgradeLevels == null) Data.UpgradeLevels = new List<int>();
            if (Data.UpgradeEnabled == null) Data.UpgradeEnabled = new List<bool>();
            if (Data.UnlockedAchievements == null) Data.UnlockedAchievements = new List<string>();
            if (Data.StandardVictoryHeroes == null) Data.StandardVictoryHeroes = new List<string>();
            if (Data.DiscoveredCodexIds == null) Data.DiscoveredCodexIds = new List<string>();
            if (Data.AppliedSettlementIds == null) Data.AppliedSettlementIds = new List<string>();
            if (Data.StageProgressIds == null) Data.StageProgressIds = new List<string>();
            if (Data.StageHighestCleared == null) Data.StageHighestCleared = new List<int>();
            if (Data.RecentRuns == null) Data.RecentRuns = new List<RunRecord>();

            foreach (var h in GameCatalog.HeroList)
                if (!Data.DiscoveredCodexIds.Contains(h.Id)) Data.DiscoveredCodexIds.Add(h.Id);
            foreach (var s in GameCatalog.StageList)
            {
                if (!Data.DiscoveredCodexIds.Contains(s.Id)) Data.DiscoveredCodexIds.Add(s.Id);
                if (!Data.StageProgressIds.Contains(s.Id))
                {
                    Data.StageProgressIds.Add(s.Id);
                    Data.StageHighestCleared.Add(0);
                }
            }
            while (Data.StageHighestCleared.Count < Data.StageProgressIds.Count)
                Data.StageHighestCleared.Add(0);

            Data.LastDifficulty = GameCatalog.ClampDifficulty(Data.LastDifficulty);

            if (string.IsNullOrEmpty(Data.LastHeroId) || !GameCatalog.Heroes.ContainsKey(Data.LastHeroId))
                Data.LastHeroId = "C01";
            if (string.IsNullOrEmpty(Data.LastStageId) || !GameCatalog.Stages.ContainsKey(Data.LastStageId))
                Data.LastStageId = "M01";
        }

        public int GetStageHighestCleared(string stageId)
        {
            if (string.IsNullOrEmpty(stageId)) return 0;
            int idx = Data.StageProgressIds.IndexOf(stageId);
            if (idx < 0 || idx >= Data.StageHighestCleared.Count) return 0;
            return Math.Max(0, Math.Min(GameCatalog.MaxDifficulty, Data.StageHighestCleared[idx]));
        }

        public int GetMaxUnlockedDifficulty(string stageId)
        {
            return Math.Min(GameCatalog.MaxDifficulty, GetStageHighestCleared(stageId) + 1);
        }

        public bool IsDifficultyUnlocked(string stageId, int difficulty)
        {
            int d = GameCatalog.ClampDifficulty(difficulty);
            return d <= GetMaxUnlockedDifficulty(stageId);
        }

        public bool IsEndlessUnlocked(string stageId)
        {
            return GetStageHighestCleared(stageId) >= GameCatalog.MaxDifficulty;
        }

        public void SetStageHighestCleared(string stageId, int clearedDifficulty)
        {
            if (string.IsNullOrEmpty(stageId) || !GameCatalog.Stages.ContainsKey(stageId)) return;
            int clamped = Math.Max(0, Math.Min(GameCatalog.MaxDifficulty, clearedDifficulty));
            int idx = Data.StageProgressIds.IndexOf(stageId);
            if (idx < 0)
            {
                Data.StageProgressIds.Add(stageId);
                Data.StageHighestCleared.Add(clamped);
            }
            else if (clamped > Data.StageHighestCleared[idx])
            {
                Data.StageHighestCleared[idx] = clamped;
            }
        }

        public void UnlockAllStagesAndDifficultiesDev()
        {
            foreach (var s in GameCatalog.StageList)
                SetStageHighestCleared(s.Id, GameCatalog.MaxDifficulty);
        }

        public int GetUpgradeLevel(string id)
        {
            int idx = Data.UpgradeIds.IndexOf(id);
            return idx >= 0 && idx < Data.UpgradeLevels.Count ? Data.UpgradeLevels[idx] : 0;
        }

        public bool IsUpgradeEnabled(string id)
        {
            int idx = Data.UpgradeIds.IndexOf(id);
            if (idx < 0 || idx >= Data.UpgradeEnabled.Count) return true;
            return Data.UpgradeEnabled[idx];
        }

        public bool TryBuyUpgrade(string id, out string reason)
        {
            reason = "";
            if (!GameCatalog.Upgrades.TryGetValue(id, out var def)) { reason = "未知强化"; return false; }
            int cur = GetUpgradeLevel(id);
            if (cur >= def.MaxLevel) { reason = "已满级"; return false; }
            int cost = StatCalculator.UpgradeCostForNextLevel(def, cur);
            if (Data.FortuneBalance < cost) { reason = $"还差 {cost - Data.FortuneBalance} 福气"; return false; }

            Data.FortuneBalance -= cost;
            int idx = Data.UpgradeIds.IndexOf(id);
            if (idx < 0)
            {
                Data.UpgradeIds.Add(id);
                Data.UpgradeLevels.Add(1);
                Data.UpgradeEnabled.Add(true);
            }
            else
            {
                Data.UpgradeLevels[idx] = cur + 1;
                Data.UpgradeEnabled[idx] = true;
            }
            return true;
        }

        public bool SetUpgradeEnabled(string id, bool enabled)
        {
            int idx = Data.UpgradeIds.IndexOf(id);
            if (idx < 0 || Data.UpgradeLevels[idx] <= 0) return false;
            Data.UpgradeEnabled[idx] = enabled;
            return true;
        }

        public Dictionary<string, int> BuildActiveUpgradeSnapshot()
        {
            var snap = new Dictionary<string, int>();
            for (int i = 0; i < Data.UpgradeIds.Count; i++)
            {
                if (i < Data.UpgradeLevels.Count && Data.UpgradeLevels[i] > 0 &&
                    (i >= Data.UpgradeEnabled.Count || Data.UpgradeEnabled[i]))
                {
                    snap[Data.UpgradeIds[i]] = Data.UpgradeLevels[i];
                }
            }
            return snap;
        }

        public void CreditFortuneImmediate(int amount)
        {
            if (amount <= 0) return;
            Data.FortuneBalance += amount;
            Data.TotalFortuneEarned += amount;
        }

        public void SetFortuneBalanceDev(int amount)
        {
            int clamped = Math.Max(0, amount);
            int delta = clamped - Data.FortuneBalance;
            Data.FortuneBalance = clamped;
            if (delta > 0) Data.TotalFortuneEarned += delta;
        }

        public bool HasAchievement(string achId) => Data.UnlockedAchievements.Contains(achId);

        public bool UnlockAchievement(string achId)
        {
            if (!GameCatalog.Achievements.ContainsKey(achId)) return false;
            if (Data.UnlockedAchievements.Contains(achId)) return false;
            Data.UnlockedAchievements.Add(achId);
            if (achId == "A36") Data.Cos01Unlocked = true;
            return true;
        }

        public bool CheckAndUnlockA36()
        {
            if (HasAchievement("A36")) return false;
            foreach (var a in GameCatalog.AchievementList)
            {
                if (a.Id == "A36") continue;
                if (!HasAchievement(a.Id)) return false;
            }
            return UnlockAchievement("A36");
        }

        public bool DiscoverCodex(string id)
        {
            if (string.IsNullOrEmpty(id)) return false;
            if (Data.DiscoveredCodexIds.Contains(id)) return false;
            Data.DiscoveredCodexIds.Add(id);
            return true;
        }

        /// <summary>
        /// Idempotently applies end-of-run summary (fortune was already credited 1:1 during gameplay,
        /// so fortune is NOT double-added here).
        /// </summary>
        public bool ApplyRunSettlement(string settlementId, RunSummary summary)
        {
            if (string.IsNullOrEmpty(settlementId) || summary == null) return false;
            if (Data.AppliedSettlementIds.Contains(settlementId)) return false;
            Data.AppliedSettlementIds.Add(settlementId);
            if (Data.AppliedSettlementIds.Count > 200)
                Data.AppliedSettlementIds.RemoveRange(0, Data.AppliedSettlementIds.Count - 200);

            if (summary.Mode == GameMode.Standard)
            {
                if (summary.ElapsedSeconds > Data.BestStandardSeconds)
                {
                    Data.BestStandardSeconds = summary.ElapsedSeconds;
                    summary.IsNewBestTime = true;
                }
                if (summary.Outcome == RunOutcome.Victory)
                {
                    if (!Data.StandardVictoryHeroes.Contains(summary.HeroId))
                        Data.StandardVictoryHeroes.Add(summary.HeroId);
                    SetStageHighestCleared(summary.StageId, GameCatalog.ClampDifficulty(summary.Difficulty));
                }
            }
            else
            {
                if (summary.ElapsedSeconds > Data.BestEndlessSeconds)
                {
                    Data.BestEndlessSeconds = summary.ElapsedSeconds;
                    summary.IsNewBestTime = true;
                }
            }

            foreach (var aid in summary.NewAchievements) UnlockAchievement(aid);
            if (Data.TotalFortuneEarned >= 6000 && UnlockAchievement("A33"))
                summary.NewAchievements.Add("A33");
            if (Data.StandardVictoryHeroes.Count >= GameCatalog.HeroList.Count && UnlockAchievement("A04"))
                summary.NewAchievements.Add("A04");
            if (CheckAndUnlockA36())
                summary.NewAchievements.Add("A36");

            Data.RecentRuns.Insert(0, new RunRecord
            {
                RunId = settlementId,
                Mode = (int)summary.Mode,
                Difficulty = summary.Mode == GameMode.Endless ? 0 : GameCatalog.ClampDifficulty(summary.Difficulty),
                Outcome = (int)summary.Outcome,
                HeroId = summary.HeroId,
                StageId = summary.StageId,
                ElapsedSeconds = summary.ElapsedSeconds,
                Kills = summary.KillsAll,
                Fortune = summary.FortuneEarned,
                FinishedUtcTicks = DateTime.UtcNow.Ticks
            });
            if (Data.RecentRuns.Count > MaxRecentRuns)
                Data.RecentRuns.RemoveRange(MaxRecentRuns, Data.RecentRuns.Count - MaxRecentRuns);

            return true;
        }
    }
}
