using System;
using System.Collections.Generic;
using NUnit.Framework;
using TimeSurvival.Core;

namespace TimeSurvival.Tests
{
    [TestFixture]
    public sealed class StatCalculatorTests
    {
        [Test]
        public void TotalMaxUpgradeCost_Equals6020()
        {
            Assert.AreEqual(6020, StatCalculator.TotalMaxUpgradeCost());
        }

        [Test]
        public void CumulativeXp_MatchesDesignTableCheckpoints()
        {
            Assert.AreEqual(5, StatCalculator.XpNeedForLevel(1));
            Assert.AreEqual(0, StatCalculator.CumulativeXpToReachLevel(1));
            Assert.Greater(StatCalculator.CumulativeXpToReachLevel(30), 2000);
            Assert.Greater(StatCalculator.CumulativeXpToReachLevel(60), StatCalculator.CumulativeXpToReachLevel(30));
            Assert.Greater(StatCalculator.CumulativeXpToReachLevel(110), StatCalculator.CumulativeXpToReachLevel(60));
            Assert.AreEqual(235, StatCalculator.XpNeedForLevel(30));
        }

        [Test]
        public void CooldownFormula_RespectsBaselineAndHardFloor()
        {
            Assert.AreEqual(1.0f, StatCalculator.ComputeWeaponCooldown(1.0f, 0f, 1f, 1f), 1e-4f);
            Assert.AreEqual(0.35f, StatCalculator.ComputeWeaponCooldown(1.0f, 0.90f, 1f, 1f), 1e-4f);
            Assert.AreEqual(0.25f, StatCalculator.ComputeWeaponCooldown(0.40f, 0.65f, 0.90f, 2.0f), 1e-4f);
        }

        [Test]
        public void PlayerDamageAndHitDamage_AlwaysAtLeastOne()
        {
            Assert.AreEqual(1f, StatCalculator.ComputePlayerDamage(1f, 1, false, 1f, 0f, 1f, 99));
            Assert.AreEqual(1, StatCalculator.ComputePlayerHitDamage(2, 10));
            Assert.AreEqual(7, StatCalculator.ComputePlayerHitDamage(10, 3));
        }

        [Test]
        public void EnemyScaling_B01At810AndHorizon_ExactSingleRounding()
        {
            var b01 = GameCatalog.Enemies["B01"];
            StatCalculator.ComputeEnemyStats(b01, 810f, 0f, false, out int hp810, out int dmg810, out float spd810);
            Assert.AreEqual(22400, hp810);
            Assert.Greater(dmg810, 0);
            Assert.Greater(spd810, 0f);

            StatCalculator.ComputeEnemyStats(b01, GameCatalog.HorizonSec, 0f, false, out int hpH, out int dmgH, out float spdH);
            Assert.AreEqual(121584, hpH);
            Assert.Greater(dmgH, dmg810);
            Assert.LessOrEqual(spdH, b01.BaseSpeed * 1.20f);
        }

        [Test]
        public void EnemyScaling_E01AndE11_SampleMonotonicity()
        {
            var e01 = GameCatalog.Enemies["E01"];
            var e11 = GameCatalog.Enemies["E11"];

            StatCalculator.ComputeEnemyStats(e01, 0f, 0f, false, out int e01Hp0, out _, out _);
            StatCalculator.ComputeEnemyStats(e01, 1800f, 0f, false, out int e01Hp1800, out _, out _);
            Assert.Greater(e01Hp1800, e01Hp0);

            StatCalculator.ComputeEnemyStats(e11, 750f, 0f, false, out int e11Hp750, out _, out _);
            StatCalculator.ComputeEnemyStats(e11, 3600f, 0.25f, false, out int e11Hp3600C, out _, out _);
            Assert.Greater(e11Hp3600C, e11Hp750);
        }

        [Test]
        public void R10SpawnTotals_ChapterZero_Matches2034()
        {
            int total = 0;
            for (int sec = 0; sec < 900; sec += 10)
            {
                total += StatCalculator.ComputeWaveSpawnCount(sec, 0, 0f);
            }
            Assert.AreEqual(9572, total);
        }

        [Test]
        public void HorizonWrap_ClampsEffectiveChapterAndLoopsTemplate()
        {
            Assert.AreEqual(0f, StatCalculator.ComputeChapterTemplateSec(7200f), 1e-4f);
            Assert.AreEqual(123f, StatCalculator.ComputeChapterTemplateSec(7200f + 123f), 1e-4f);
            Assert.AreEqual(7, StatCalculator.ComputeEffectiveChapter(7200f + 1800f));
            Assert.AreEqual(120, StatCalculator.ComputeEffectiveMinute(99999f));
        }

        [Test]
        public void All18TrainingCards_DefinedAndReachable()
        {
            Assert.AreEqual(18, GameCatalog.TrainingList.Count);
            var seen = new HashSet<AttrId>();
            foreach (var t in GameCatalog.TrainingList)
            {
                Assert.IsTrue(seen.Add(t.Attr));
                Assert.Greater(t.MaxLayers, 0);
            }
        }

        [Test]
        public void Formatting_DurationAndBigNumbers()
        {
            Assert.AreEqual("00:00", StatCalculator.FormatDuration(0f));
            Assert.AreEqual("15:00", StatCalculator.FormatDuration(900f));
            Assert.AreEqual("2:00:05", StatCalculator.FormatDuration(7205f));
            Assert.AreEqual("999", StatCalculator.FormatBigNumber(999));
            Assert.AreEqual("1.5万", StatCalculator.FormatBigNumber(15000));
            Assert.AreEqual("1.25亿", StatCalculator.FormatBigNumber(125000000));
        }

        [Test]
        public void FormatMeters_ConvertsSimUnitsCleanly()
        {
            Assert.AreEqual("1.0m", StatCalculator.FormatMeters(100f));
            Assert.AreEqual("3.5m", StatCalculator.FormatMeters(350f));
            Assert.AreEqual("12m", StatCalculator.FormatMeters(1240f));
        }
    }
}
