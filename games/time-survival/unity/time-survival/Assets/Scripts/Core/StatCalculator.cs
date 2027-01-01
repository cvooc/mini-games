using System;

namespace TimeSurvival.Core
{
    /// <summary>
    /// Exact numeric formulas matching docs/02-属性与数值设计.md.
    /// </summary>
    public static class StatCalculator
    {
        public static int XpNeedForLevel(int level)
        {
            // Smooth 4-segment Vampire Survivors-inspired progression (Lv 55-83 achievable in 15 min)
            if (level <= 1) return 5;
            if (level <= 15) return 5 + 6 * (level - 1);
            if (level <= 35) return 95 + 10 * (level - 16);
            if (level <= 55) return 295 + 14 * (level - 36);
            int k = level - 56;
            return 575 + 18 * k + (k * k) / 8;
        }

        public static int CumulativeXpToReachLevel(int targetLevel)
        {
            int sum = 0;
            for (int l = 1; l < targetLevel; l++) sum += XpNeedForLevel(l);
            return sum;
        }

        public static int UpgradeCostForNextLevel(UpgradeDef u, int currentLevel)
        {
            int n = currentLevel + 1;
            return u.BaseCost * n;
        }

        public static int TotalMaxUpgradeCost()
        {
            int total = 0;
            foreach (var u in GameCatalog.UpgradeList)
            {
                for (int l = 0; l < u.MaxLevel; l++) total += UpgradeCostForNextLevel(u, l);
            }
            return total;
        }

        public static float ComputePlayerDamage(
            float baseDamage,
            int level,
            bool evolved,
            float mightMult,
            float targetVulnSum,
            float localDamageMult,
            int targetArmor)
        {
            float d = baseDamage;
            if (!evolved) d *= 1f + 0.12f * (level - 1);
            d *= mightMult;
            float vuln = Math.Min(0.40f, Math.Max(0f, targetVulnSum));
            d *= 1f + vuln;
            d *= localDamageMult;
            return Math.Max(1f, (float)Math.Floor(d - targetArmor));
        }

        public static float ComputeWeaponCooldown(
            float baseCooldownSec,
            float cooldownReductionSum,
            float localCooldownMult,
            float attackSpeedMult)
        {
            float cdCoef = Math.Max(0.35f, 1f - Math.Max(0f, cooldownReductionSum));
            float atkSpd = Math.Max(0.25f, attackSpeedMult);
            return Math.Max(0.25f, baseCooldownSec * cdCoef * localCooldownMult / atkSpd);
        }

        public static int ComputePlayerHitDamage(int enemyDamage, int playerArmor)
        {
            return Math.Max(1, enemyDamage - playerArmor);
        }

        public static int ComputeEffectiveMinute(float elapsedSec)
        {
            double clamped = Math.Min(Math.Max(0.0, elapsedSec), GameCatalog.HorizonSec);
            return (int)Math.Floor(clamped / 60.0);
        }

        public static int ComputeEffectiveChapter(float elapsedSec)
        {
            double s = Math.Max(0.0, elapsedSec);
            return Math.Min((int)Math.Floor(s / GameCatalog.StandardDurationSec), 7);
        }

        public static float ComputeChapterTemplateSec(float elapsedSec)
        {
            if (elapsedSec < GameCatalog.HorizonSec)
            {
                return elapsedSec % GameCatalog.StandardDurationSec;
            }
            double offset = (elapsedSec - GameCatalog.HorizonSec) % GameCatalog.StandardDurationSec;
            return (float)offset;
        }

        public static int ComputePhaseIndex(float chapterSec)
        {
            if (chapterSec < 120f) return 0; // P1
            if (chapterSec < 240f) return 1; // P2
            if (chapterSec < 420f) return 2; // P3
            if (chapterSec < 600f) return 3; // P4
            if (chapterSec < 750f) return 4; // P5
            return 5;                        // P6
        }

        public static WaveDef GetWaveDef(float chapterSec)
        {
            int idx = Math.Max(0, Math.Min(GameCatalog.Waves15.Length - 1, (int)Math.Floor(Math.Max(0f, chapterSec) / 60f)));
            return GameCatalog.Waves15[idx];
        }

        public static float Hpm(int effectiveMinute)
        {
            int m = Math.Max(0, Math.Min(120, effectiveMinute));
            if (m < GameCatalog.Waves15.Length) return GameCatalog.Waves15[m].HpMult;
            int dm = m - 14;
            return 4.80f + (float)Math.Floor(14.5 * dm / (55.0 + dm) * 1000.0) / 1000f;
        }

        public static float Dgm(int effectiveMinute)
        {
            int m = Math.Max(0, Math.Min(120, effectiveMinute));
            if (m < GameCatalog.Waves15.Length) return GameCatalog.Waves15[m].DmgMult;
            return 1.60f + 0.032f * (m - 14);
        }

        public static float Spdm(int effectiveMinute)
        {
            int m = Math.Max(0, Math.Min(120, effectiveMinute));
            return Math.Min(1.20f, 1f + 0.002f * m);
        }

        public static float GroupMult(int group, int effectiveChapter)
        {
            int k = Math.Max(0, Math.Min(7, effectiveChapter));
            if (group == 0) return Math.Max(0.50f, 1f - 0.06f * k);
            if (group == 1) return 1f + 0.09f * k;
            if (group == 2) return 1f + 0.15f * k;
            return 1f;
        }

        public static void ComputeEnemyStats(
            EnemyDef def,
            float elapsedSec,
            float curseBonus,
            bool isEnhanced,
            out int hp,
            out int dmg,
            out float speed)
        {
            int m = ComputeEffectiveMinute(elapsedSec);
            int k = ComputeEffectiveChapter(elapsedSec);
            float c = Math.Max(0f, Math.Min(0.50f, curseBonus));
            float hpm = Hpm(m);
            float dgm = Dgm(m);
            float spdm = Spdm(m);

            if (def.Id == "B01")
            {
                hp = (int)Math.Ceiling(def.BaseHp * (double)hpm * (1.0 + 0.15 * k) * (1.0 + c));
                dmg = Math.Max(1, (int)Math.Floor(def.BaseDamage * (double)dgm * (1.0 + 0.03 * k)));
            }
            else if (def.Id == "EL01")
            {
                double typeHp = isEnhanced ? 1.3 : 1.0;
                double typeDmg = isEnhanced ? 1.2 : 1.0;
                double g = GameCatalog.ChapterHpGrowth[k];
                double dg = GameCatalog.ChapterDmgGrowth[k];
                hp = (int)Math.Ceiling(def.BaseHp * (double)hpm * g * (1.0 + 0.05 * k) * (1.0 + c) * typeHp);
                dmg = Math.Max(1, (int)Math.Floor(def.BaseDamage * (double)dgm * dg * (1.0 + 0.05 * k) * typeDmg));
            }
            else
            {
                double g = GameCatalog.ChapterHpGrowth[k];
                double dg = GameCatalog.ChapterDmgGrowth[k];
                double wg = GroupMult(def.Group, k);
                hp = (int)Math.Ceiling(def.BaseHp * (double)hpm * g * wg * (1.0 + c));
                dmg = Math.Max(1, (int)Math.Floor(def.BaseDamage * (double)dgm * dg * wg));
            }

            speed = (float)Math.Floor(def.BaseSpeed * (double)spdm * (1.0 + c * 0.25));
        }

        public static float InterpolateR10(float chapterSec)
        {
            float s = Math.Max(0f, Math.Min(900f, chapterSec));
            var xs = GameCatalog.R10PointsX;
            var ys = GameCatalog.R10PointsY;
            for (int i = 0; i < xs.Length - 1; i++)
            {
                if (s >= xs[i] && s <= xs[i + 1])
                {
                    float t = (s - xs[i]) / (xs[i + 1] - xs[i]);
                    return ys[i] + (ys[i + 1] - ys[i]) * t;
                }
            }
            return ys[ys.Length - 1];
        }

        public static int ComputeWaveSpawnCount(float chapterSec, int effectiveChapter, float curseBonus)
        {
            float r10 = InterpolateR10(chapterSec);
            int k = Math.Max(0, Math.Min(7, effectiveChapter));
            float dens = GameCatalog.ChapterDensity[k];
            float c = Math.Max(0f, Math.Min(0.50f, curseBonus));
            return Math.Max(1, (int)Math.Floor(r10 * dens * (1f + c * 0.5f) + 0.5f));
        }

        public static int ComputeWaveFloor(float chapterSec, int effectiveChapter, float curseBonus, float diffDensityMult, int activeCap)
        {
            var wave = GetWaveDef(chapterSec);
            int k = Math.Max(0, Math.Min(7, effectiveChapter));
            float dens = GameCatalog.ChapterDensity[k];
            float c = Math.Max(0f, Math.Min(0.50f, curseBonus));
            int floor = (int)Math.Round(wave.MinActiveFloor * dens * (1f + c * 0.4f) * diffDensityMult);
            return Math.Max(10, Math.Min(activeCap, floor));
        }

        public static int ComputeXpDrop(int baseXp, float xpGainMult, float curseBonus)
        {
            return Math.Max(1, (int)Math.Floor(baseXp * xpGainMult * (1f + curseBonus)));
        }

        public static int ComputeFortuneDrop(int baseAmount, float greedMult, float curseBonus)
        {
            return Math.Max(1, (int)Math.Floor(baseAmount * greedMult * (1f + curseBonus)));
        }

        public static int ComputeFallbackFortune(int effectiveMinute) => 30 + 6 * Math.Min(120, Math.Max(0, effectiveMinute));
        public static int ComputeChest01FallbackFortune(int effectiveMinute) => 40 + 6 * Math.Min(120, Math.Max(0, effectiveMinute));
        public static int ComputeChest02FallbackFortune(int effectiveMinute) => 60 + 10 * Math.Min(120, Math.Max(0, effectiveMinute));

        public static string FormatDuration(float seconds)
        {
            int total = Math.Max(0, (int)Math.Floor(seconds));
            int h = total / 3600;
            int m = (total % 3600) / 60;
            int s = total % 60;
            return h > 0 ? $"{h}:{m:00}:{s:00}" : $"{m:00}:{s:00}";
        }

        public static string FormatBigNumber(long value)
        {
            if (value < 10000L) return value.ToString();
            if (value < 100000000L) return (value / 10000.0).ToString("0.0") + "万";
            return (value / 100000000.0).ToString("0.00") + "亿";
        }

        public static string FormatMeters(float simUnits)
        {
            float m = Math.Max(0f, simUnits / GameCatalog.SimUnitsPerMeter);
            return m < 10f ? $"{m:F1}m" : $"{Math.Round(m)}m";
        }
    }
}
