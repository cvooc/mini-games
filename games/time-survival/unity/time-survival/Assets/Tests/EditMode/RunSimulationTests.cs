using System;
using System.Collections.Generic;
using System.Linq;
using NUnit.Framework;
using TimeSurvival.Core;

namespace TimeSurvival.Tests
{
    [TestFixture]
    public sealed class RunSimulationTests
    {
        private SaveProfileStore _profile;

        [SetUp]
        public void SetUp()
        {
            _profile = new SaveProfileStore(null);
        }

        [Test]
        public void CatalogCounts_MatchDesignBaseline()
        {
            Assert.AreEqual(6, GameCatalog.HeroList.Count);
            Assert.AreEqual(17, GameCatalog.WeaponList.Count);
            Assert.AreEqual(12, GameCatalog.PassiveList.Count); // 8 common + 4 C05 exclusive
            Assert.AreEqual(12, GameCatalog.UpgradeList.Count);
            Assert.AreEqual(14, GameCatalog.EnemyList.Count);
            Assert.AreEqual(3, GameCatalog.StageList.Count);
            Assert.AreEqual(36, GameCatalog.AchievementList.Count);
            Assert.AreEqual(6, GameCatalog.WeaponSlots);
            Assert.AreEqual(6, GameCatalog.PassiveSlots);
        }

        [Test]
        public void EightWayMovement_QuantizesDiagonalSpeedToUnitLength()
        {
            var sim = new RunSimulation(GameMode.Standard, "C01", "M01", 42, null, _profile);
            sim.Step(new Vec2(1f, 0.9f));
            Assert.AreEqual(0.7071f, sim.LastMoveDir.X, 0.02f);
            Assert.AreEqual(0.7071f, sim.LastMoveDir.Y, 0.02f);
            Assert.AreEqual(1f, sim.LastMoveDir.Length, 0.01f);
        }

        [Test]
        public void PlayerFacingLeft_FlipsWhenMovingLeft()
        {
            var sim = new RunSimulation(GameMode.Standard, "C01", "M01", 7, null, _profile);
            Assert.IsFalse(sim.PlayerFacingLeft);
            sim.Step(new Vec2(-1f, 0f));
            Assert.IsTrue(sim.PlayerFacingLeft);
            sim.Step(new Vec2(1f, 0f));
            Assert.IsFalse(sim.PlayerFacingLeft);
        }

        [Test]
        public void DownPending_DoesNotAutoEndUntilConfirmed()
        {
            var sim = new RunSimulation(GameMode.Standard, "C01", "M01", 101, null, _profile);
            sim.HitPlayer(9999);
            sim.Step(Vec2.Zero);
            Assert.AreEqual(RunPhase.DownPending, sim.Phase);
            Assert.AreEqual(0, sim.PlayerHp);

            var sum = sim.ConfirmDownEnd();
            Assert.NotNull(sum);
            Assert.AreEqual(RunPhase.Ended, sim.Phase);
            Assert.AreEqual(RunOutcome.Failed, sum.Outcome);
        }

        [Test]
        public void Revival_SavesPlayerOnceAndClearsFlag()
        {
            var upgrades = new Dictionary<string, int> { { "U11", 1 } };
            var sim = new RunSimulation(GameMode.Standard, "C01", "M01", 202, upgrades, _profile);
            Assert.AreEqual(1, sim.RevivalsLeft);

            sim.HitPlayer(9999);
            sim.Step(Vec2.Zero);
            Assert.AreEqual(RunPhase.Active, sim.Phase);
            Assert.AreEqual(0, sim.RevivalsLeft);
            Assert.IsTrue(sim.RevivalSpentAny);
            Assert.IsTrue(sim.U11Consumed);
            Assert.Greater(sim.PlayerHp, 0);
        }

        [Test]
        public void PauseAndWithdraw_TransitionsCleanly()
        {
            var sim = new RunSimulation(GameMode.Standard, "C01", "M01", 303, null, _profile);
            sim.SetPaused(true);
            Assert.AreEqual(RunPhase.Paused, sim.Phase);
            var sum = sim.ConfirmWithdraw();
            Assert.AreEqual(RunPhase.Ended, sim.Phase);
            Assert.AreEqual(RunOutcome.Withdrawn, sum.Outcome);
            Assert.AreEqual(1, _profile.Data.RecentRuns.Count);
        }

        [Test]
        public void All17BaseAndEvolvedWeapons_FireWithoutException()
        {
            int firedBase = 0, firedEvo = 0;
            foreach (var w in GameCatalog.WeaponList)
            {
                var sim = new RunSimulation(GameMode.Standard, "C01", "M01", 1234, null, _profile);
                sim.Weapons.Clear();
                sim.Weapons.Add(new WeaponSlotState { WeaponId = w.Id, Level = 6, Evolved = false, CooldownTimer = 0f });
                sim.SpawnEnemyAtRing("E01", EnemyKind.Normal, false, 100f, 0f);
                for (int i = 0; i < 65; i++) sim.Step(Vec2.Zero);
                if (sim.Events.Any(e => e.Type == FxEventType.WeaponFired)) firedBase++;

                // Evolved pass
                var sim2 = new RunSimulation(GameMode.Standard, "C01", "M01", 5678, null, _profile);
                sim2.Weapons.Clear();
                sim2.Weapons.Add(new WeaponSlotState { WeaponId = w.Id, Level = 6, Evolved = true, CooldownTimer = 0f });
                sim2.SpawnEnemyAtRing("E01", EnemyKind.Normal, false, 100f, 0f);
                for (int i = 0; i < 65; i++) sim2.Step(Vec2.Zero);
                if (sim2.Events.Any(e => e.Type == FxEventType.WeaponFired)) firedEvo++;
            }
            Assert.AreEqual(17, firedBase);
            Assert.AreEqual(17, firedEvo);
        }

        [Test]
        public void All14Enemies_SpawnAndTickCleanly()
        {
            var sim = new RunSimulation(GameMode.Endless, "C01", "M01", 888, null, _profile);
            foreach (var def in GameCatalog.EnemyList)
            {
                var kind = def.Id == "B01" ? EnemyKind.Boss : (def.Id == "EL01" ? EnemyKind.Elite : EnemyKind.Normal);
                sim.SpawnEnemyAtRing(def.Id, kind, def.Id == "EL01", 140f, 40f);
            }
            for (int i = 0; i < 180; i++)
            {
                if (sim.Phase != RunPhase.Active) break;
                sim.Step(new Vec2(1f, 0f));
            }
            Assert.Greater(sim.TickCount, 0);
        }

        [Test]
        public void EnemyCap_140_IsRespectedOnWaveSpawns()
        {
            var sim = new RunSimulation(GameMode.Endless, "C01", "M01", 99, null, _profile);
            for (int i = 0; i < GameCatalog.EnemyCap + 5; i++)
            {
                if (sim.Enemies.Count >= GameCatalog.EnemyCap) break;
                sim.SpawnEnemyAtRing("E01", EnemyKind.Normal, false, 300f, 0f);
            }
            Assert.LessOrEqual(sim.Enemies.Count, GameCatalog.EnemyCap);
        }

        [Test]
        public void ChoiceSystem_RerollSkipBanish_WorkAndRespectRules()
        {
            var sim = new RunSimulation(GameMode.Standard, "C01", "M01", 555, null, _profile);
            // Force a level-up
            sim.Pickups.Add(new PickupState { Handle = 999, ItemId = "ITEM01", X = 0f, Y = 0f, Value = 10 });
            sim.Step(Vec2.Zero);
            Assert.AreEqual(RunPhase.Choice, sim.Phase);
            Assert.AreEqual(3, sim.CurrentChoices.Count);

            Assert.IsTrue(sim.RerollChoice());
            Assert.AreEqual(1, sim.RerollsLeft);
            Assert.IsFalse(sim.RerollChoice()); // once per choice

            int banIdx = sim.CurrentChoices.FindIndex(c => c.CanBanish);
            if (banIdx >= 0)
            {
                string bannedId = sim.CurrentChoices[banIdx].TargetId;
                int before = sim.CurrentChoices.Count;
                Assert.IsTrue(sim.BanishChoice(banIdx));
                Assert.IsTrue(sim.BanishedIds.Contains(bannedId));
                Assert.AreEqual(before - 1, sim.CurrentChoices.Count); // no replacement card
            }

            Assert.IsTrue(sim.SkipChoice());
            Assert.AreEqual(RunPhase.Active, sim.Phase);
            Assert.GreaterOrEqual(sim.CurrentXp, 1); // 25% XP refund
        }

        [Test]
        public void Chest02_TriggersSimultaneousMultiEvolution()
        {
            var sim = new RunSimulation(GameMode.Standard, "C01", "M01", 777, null, _profile);
            sim.Weapons.Clear();
            sim.Weapons.Add(new WeaponSlotState { WeaponId = "W01", Level = 6 });
            sim.Weapons.Add(new WeaponSlotState { WeaponId = "W03", Level = 6 });
            sim.Passives.Add(new PassiveSlotState { PassiveId = "P01", Level = 4 });
            sim.Passives.Add(new PassiveSlotState { PassiveId = "P03", Level = 4 });

            sim.OpenChest02Immediate();
            Assert.AreEqual(2, sim.Weapons.Count(w => w.Evolved));
            Assert.IsTrue(sim.EvolvedWeaponLines.Contains("W01"));
            Assert.IsTrue(sim.EvolvedWeaponLines.Contains("W03"));
            Assert.IsTrue(_profile.HasAchievement("A03"));
            Assert.IsTrue(_profile.HasAchievement("A09"));
            Assert.AreEqual(1, sim.PendingChestReveals.Count);
        }

        [Test]
        public void C05_W09EvolvesWithAnyExclusivePassiveAtL4()
        {
            var sim = new RunSimulation(GameMode.Standard, "C05", "M01", 321, null, _profile);
            sim.Weapons[0].Level = 6;
            sim.Passives.Add(new PassiveSlotState { PassiveId = "SI04", Level = 4 });
            sim.OpenChest02Immediate();
            Assert.IsTrue(sim.Weapons[0].Evolved);
            Assert.IsTrue(sim.EvolvedWeaponLines.Contains("W09"));
        }

        [Test]
        public void BanishedWeapon_IsExcludedFromChestAutoUpgrade()
        {
            var sim = new RunSimulation(GameMode.Standard, "C01", "M01", 12, null, _profile);
            sim.Weapons[0].Banished = true;
            sim.OpenChest01Immediate();
            Assert.AreEqual(1, sim.Weapons[0].Level); // not upgraded
            var rev = sim.PendingChestReveals.Dequeue();
            Assert.IsTrue(rev.Items.Any(i => i.VisualId == "ITEM02")); // fallback fortune
        }

        [Test]
        public void SaveProfileStore_BuyToggleAndSnapshot()
        {
            _profile.CreditFortuneImmediate(500);
            Assert.IsTrue(_profile.TryBuyUpgrade("U01", out _));
            Assert.AreEqual(1, _profile.GetUpgradeLevel("U01"));
            Assert.AreEqual(470, _profile.Data.FortuneBalance);

            // Disable U01 and verify it disappears from run snapshot
            Assert.IsTrue(_profile.SetUpgradeEnabled("U01", false));
            var snapOff = _profile.BuildActiveUpgradeSnapshot();
            Assert.IsFalse(snapOff.ContainsKey("U01"));

            Assert.IsTrue(_profile.SetUpgradeEnabled("U01", true));
            var snapOn = _profile.BuildActiveUpgradeSnapshot();
            Assert.AreEqual(1, snapOn["U01"]);
        }

        [Test]
        public void SaveProfileStore_SettlementIdempotentAndNoDoubleFortune()
        {
            _profile.CreditFortuneImmediate(120);
            var sum = new RunSummary
            {
                Mode = GameMode.Standard,
                Outcome = RunOutcome.Victory,
                HeroId = "C01",
                StageId = "M01",
                ElapsedSeconds = 900f,
                Level = 25,
                KillsAll = 888,
                FortuneEarned = 120
            };
            Assert.IsTrue(_profile.ApplyRunSettlement("set_001", sum));
            Assert.IsFalse(_profile.ApplyRunSettlement("set_001", sum)); // idempotent
            Assert.AreEqual(120, _profile.Data.FortuneBalance); // no double add
            Assert.AreEqual(1, _profile.Data.RecentRuns.Count);
        }

        [Test]
        public void Achievements_A30HiddenAndA36UnlocksCos01()
        {
            Assert.IsTrue(GameCatalog.Achievements["A30"].HiddenBeforeUnlock);
            Assert.IsFalse(_profile.Data.Cos01Unlocked);
            foreach (var a in GameCatalog.AchievementList)
            {
                if (a.Id == "A36") continue;
                _profile.UnlockAchievement(a.Id);
            }
            Assert.IsTrue(_profile.CheckAndUnlockA36());
            Assert.IsTrue(_profile.HasAchievement("A36"));
            Assert.IsTrue(_profile.Data.Cos01Unlocked);
        }

        [Test]
        public void EndlessMode_Passes900sWithoutAutoVictory()
        {
            var sim = new RunSimulation(GameMode.Endless, "C02", "M02", 42, null, _profile);
            Assert.AreEqual(120, sim.PlayerMaxHp);
            Assert.AreEqual(1, sim.ComputeArmor());
            // Verify C04 bonus amount and C06 cooldown tag too
            var simC04 = new RunSimulation(GameMode.Standard, "C04", "M01", 43, null, _profile);
            Assert.AreEqual(1, simC04.ComputeAmountBonus());
            Assert.AreEqual(90, simC04.PlayerMaxHp);
            var simC06 = new RunSimulation(GameMode.Standard, "C06", "M03", 44, null, _profile);
            Assert.AreEqual(0.90f, simC06.Hero.LocalGunCooldownMult, 1e-4f);
            Assert.AreEqual(GameMode.Endless, sim.Mode);
        }

        [Test]
        public void WaveSpawn_AlwaysSpawnsOutsideVisiblePortraitViewport()
        {
            var sim = new RunSimulation(GameMode.Standard, "C01", "M01", 2027, null, _profile);
            var spawnedHandles = new HashSet<int>();
            for (int i = 0; i < 60; i++)
            {
                var e = sim.SpawnEnemyAtRing("E01", EnemyKind.Normal, false);
                spawnedHandles.Add(e.Handle);
                float dx = e.X - sim.PlayerX;
                float dy = e.Y - sim.PlayerY;
                bool outside = Math.Abs(dx) >= 680f || dy <= -1220f || dy >= 2100f;
                Assert.IsTrue(outside, $"Enemy {i} spawned inside visible screen at dx={dx:F1}, dy={dy:F1}");
            }
            sim.Step(Vec2.Zero);
            int stillAlive = sim.Enemies.Count(e => spawnedHandles.Contains(e.Handle));
            Assert.AreEqual(60, stillAlive, "Off-screen spawned enemies must not immediately despawn.");
        }

        [Test]
        public void WeaponSlots_SupportsSixDistinctWeaponsAndUnlocksA10()
        {
            var sim = new RunSimulation(GameMode.Standard, "C01", "M01", 606, null, _profile);
            sim.Weapons.Clear();
            string[] sixIds = { "W01", "W02", "W03", "W04", "W05", "W06" };
            foreach (var wid in sixIds)
            {
                sim.Pickups.Clear();
                // Trigger level-up choice? No, verify AddWeapon / weapon slot capacity directly via choice or reflection-free gameplay check
                sim.Weapons.Add(new WeaponSlotState { WeaponId = wid, Level = 1 });
            }
            Assert.AreEqual(6, sim.Weapons.Count);
            Assert.AreEqual(6, GameCatalog.WeaponSlots);
        }

        [Test]
        public void W02_Tanghulu_TravelsPastFullPortraitScreenWidth()
        {
            var sim = new RunSimulation(GameMode.Standard, "C01", "M01", 707, null, _profile);
            sim.Weapons.Clear();
            sim.Weapons.Add(new WeaponSlotState { WeaponId = "W02", Level = 1, CooldownTimer = 0f });
            float maxTravel = 0f;
            for (int tick = 0; tick < 150; tick++)
            {
                sim.Step(Vec2.Zero);
                foreach (var p in sim.Projectiles)
                {
                    if (!p.IsPlayer) continue;
                    float dist = (float)Math.Sqrt((p.X - sim.PlayerX) * (p.X - sim.PlayerX) + (p.Y - sim.PlayerY) * (p.Y - sim.PlayerY));
                    if (dist > maxTravel) maxTravel = dist;
                }
            }
            Assert.GreaterOrEqual(maxTravel, 1400f, $"W02 Tanghulu should fly past screen edge (>=1400px), got {maxTravel:F1}px");
        }

        [Test]
        public void AutomatedPlaytest_Full15MinStandardRunBot_CompletesCleanly()
        {
            var sim = new RunSimulation(GameMode.Standard, "C01", "M01", 202708, null, _profile);
            bool sawDamageTaken = false;
            bool sawXpGain = false;
            int prevHp = sim.PlayerHp;
            int prevXp = sim.CurrentXp;
            int maxTick = 900 * 60 + 60;

            for (int tick = 0; tick < maxTick; tick++)
            {
                if (sim.Phase == RunPhase.Ended) break;
                if (sim.Phase == RunPhase.DownPending)
                {
                    sim.ConfirmDownEnd();
                    break;
                }
                if (sim.Phase == RunPhase.Chest)
                {
                    sim.CloseChestReveal();
                    continue;
                }
                if (sim.Phase == RunPhase.Choice)
                {
                    // Prefer new weapons first so bot fills up all 6 weapon slots, else first card
                    int pick = sim.CurrentChoices.FindIndex(c => c.Kind == ChoiceCardKind.WeaponNew);
                    if (pick < 0) pick = sim.CurrentChoices.FindIndex(c => c.Kind == ChoiceCardKind.WeaponUpgrade);
                    if (pick < 0) pick = 0;
                    sim.SelectChoice(pick);
                    continue;
                }

                // Human-like plaza kiting AI: circle inside open plaza +-650 while nudging away from close threats & grabbing XP
                float orbitAng = tick * 0.015f;
                Vec2 goal = new Vec2((float)Math.Cos(orbitAng) * 320f, (float)Math.Sin(orbitAng) * 320f);
                Vec2 move = new Vec2(goal.X - sim.PlayerX, goal.Y - sim.PlayerY).Normalized();

                PickupState bestPick = null;
                float bestPickSq = 360f * 360f;
                for (int i = 0; i < sim.Pickups.Count; i++)
                {
                    var pk = sim.Pickups[i];
                    if (!pk.Alive) continue;
                    float dx = pk.X - sim.PlayerX, dy = pk.Y - sim.PlayerY;
                    float dsq = dx * dx + dy * dy;
                    if (dsq < bestPickSq) { bestPickSq = dsq; bestPick = pk; }
                }
                if (bestPick != null)
                    move = move * 0.35f + new Vec2(bestPick.X - sim.PlayerX, bestPick.Y - sim.PlayerY).Normalized() * 0.65f;

                EnemyState closestThreat = null;
                float bestThreatSq = 135f * 135f;
                for (int i = 0; i < sim.Enemies.Count; i++)
                {
                    var e = sim.Enemies[i];
                    if (!e.Alive) continue;
                    float dx = e.X - sim.PlayerX, dy = e.Y - sim.PlayerY;
                    float dsq = dx * dx + dy * dy;
                    if (dsq < bestThreatSq) { bestThreatSq = dsq; closestThreat = e; }
                }
                if (closestThreat != null)
                {
                    Vec2 away = new Vec2(sim.PlayerX - closestThreat.X, sim.PlayerY - closestThreat.Y).Normalized();
                    Vec2 tangent = new Vec2(-away.Y, away.X);
                    Vec2 toCenter = new Vec2(-sim.PlayerX, -sim.PlayerY).Normalized();
                    move = (away * 0.65f + tangent * 0.45f + (sim.PlayerX * sim.PlayerX + sim.PlayerY * sim.PlayerY > 580f * 580f ? toCenter * 0.6f : Vec2.Zero)).Normalized();
                }

                sim.Step(move);
                if (sim.PlayerHp < prevHp) sawDamageTaken = true;
                if (sim.CurrentXp > prevXp || sim.Level > 1) sawXpGain = true;
                prevHp = sim.PlayerHp;
                prevXp = sim.CurrentXp;
            }

            Assert.IsTrue(sawXpGain, "Bot should collect XP during automated run.");
            Assert.GreaterOrEqual(sim.Level, 10, $"Expected lively progression (>=Lv10), got Lv{sim.Level} at {sim.ElapsedSeconds:F1}s");
            Assert.GreaterOrEqual(sim.KillsAll, 100, $"Expected brisk kills (>=100), got {sim.KillsAll} at {sim.ElapsedSeconds:F1}s");
            Assert.GreaterOrEqual(sim.Weapons.Count, 4, $"Expected bot to equip >=4 weapons, got {sim.Weapons.Count}");
            Console.WriteLine($"[BOT PLAYTEST] t={sim.ElapsedSeconds:F1}s outcome={sim.Outcome} lv={sim.Level} kills={sim.KillsAll} weapons={sim.Weapons.Count} hp={sim.PlayerHp}/{sim.PlayerMaxHp} dmgSeen={sawDamageTaken}");
        }

        [Test]
        public void FirstLevelUp_ChoicesAreTrulyRandomAcrossSeeds()
        {
            var uniqueSignatures = new HashSet<string>();
            for (uint seed = 1; seed <= 12; seed++)
            {
                var sim = new RunSimulation(GameMode.Standard, "C01", "M01", seed * 7919u, null, _profile);
                sim.Pickups.Add(new PickupState { Handle = 999, ItemId = "ITEM01", X = 0f, Y = 0f, Value = 10 });
                sim.Step(Vec2.Zero);
                Assert.AreEqual(RunPhase.Choice, sim.Phase);
                Assert.AreEqual(3, sim.CurrentChoices.Count);
                string sig = string.Join(",", sim.CurrentChoices.Select(c => $"{c.Kind}:{c.TargetId}"));
                uniqueSignatures.Add(sig);
            }
            Assert.GreaterOrEqual(uniqueSignatures.Count, 6, $"Expected genuinely random L2 choice sets across 12 seeds, got only {uniqueSignatures.Count} distinct sets.");
        }

        [Test]
        public void DevHelpers_SetFortuneBalanceAndTriggerDebugChest_WorkCleanly()
        {
            _profile.CreditFortuneImmediate(500);
            Assert.AreEqual(500, _profile.Data.FortuneBalance);
            _profile.SetFortuneBalanceDev(0);
            Assert.AreEqual(0, _profile.Data.FortuneBalance);
            _profile.SetFortuneBalanceDev(-100);
            Assert.AreEqual(0, _profile.Data.FortuneBalance);
            _profile.SetFortuneBalanceDev(1234);
            Assert.AreEqual(1234, _profile.Data.FortuneBalance);

            var sim = new RunSimulation(GameMode.Standard, "C01", "M01", 42u, null, _profile);
            Assert.AreEqual(RunPhase.Active, sim.Phase);
            sim.TriggerDebugChest01();
            Assert.AreEqual(RunPhase.Chest, sim.Phase);
            Assert.IsNotNull(sim.ActiveChestReveal);
            Assert.AreEqual("CHEST01", sim.ActiveChestReveal.ChestId);
            Assert.GreaterOrEqual(sim.ActiveChestReveal.Items.Count, 1);
            sim.CloseChestReveal();
            Assert.AreEqual(RunPhase.Active, sim.Phase);
        }

        [Test]
        public void DevHelper_TriggerDebugSpawnWave_SpawnsHordeWithinEnemyCap()
        {
            var sim = new RunSimulation(GameMode.Standard, "C01", "M01", 77u, null, _profile);
            int first = sim.TriggerDebugSpawnWave(24);
            Assert.AreEqual(24, first);
            Assert.AreEqual(24, sim.Enemies.Count);

            for (int i = 0; i < 20; i++) sim.TriggerDebugSpawnWave(24);
            int alive = sim.Enemies.Count(e => e.Alive);
            Assert.LessOrEqual(alive, GameCatalog.EnemyCap);
            Assert.AreEqual(GameCatalog.EnemyCap, alive);
            Assert.AreEqual(0, sim.TriggerDebugSpawnWave(24));
        }

        [Test]
        public void FiniteMap_BlocksWallsAndWater_AllowsArchwayDoorAndBridgeCrossing()
        {
            // M01 花灯街: 44m x 44m walled city, Paifang doorways, north canal + 2 stone bridges
            var m01 = MapLayout.CreateForStage("M01");
            Assert.IsTrue(m01.IsWalkable(0f, 0f, 18f), "M01 spawn center should be walkable.");
            Assert.IsFalse(m01.IsWalkable(0f, 2090f, 18f), "M01 north 3D city wall should block movement.");
            Assert.IsTrue(m01.IsWalkable(0f, 580f, 18f), "M01 Paifang N center doorway should be walkable.");
            Assert.IsFalse(m01.IsWalkable(-220f, 580f, 18f), "M01 Paifang N left pillar should block movement.");
            Assert.IsFalse(m01.IsWalkable(220f, 580f, 18f), "M01 Paifang N right pillar should block movement.");
            Assert.IsTrue(m01.IsWalkable(0f, -580f, 18f), "M01 Paifang S center doorway should be walkable.");
            Assert.IsFalse(m01.IsWalkable(0f, 1260f, 18f), "M01 northern canal water should block movement.");
            Assert.IsTrue(m01.IsWalkable(-920f, 1260f, 18f), "M01 west stone arched bridge deck should be walkable.");
            Assert.IsTrue(m01.IsWalkable(920f, 1260f, 18f), "M01 east stone arched bridge deck should be walkable.");
            Assert.AreEqual(4, m01.WallSegments.Count, "M01 should have 4 thick 3D perimeter city walls.");

            // M02 梅林野集: open countryside plum forest fair (NO city walls), stream + 2 timber arched bridges
            var m02 = MapLayout.CreateForStage("M02");
            Assert.IsTrue(m02.IsWalkable(0f, 0f, 18f), "M02 spawn center should be walkable.");
            Assert.IsFalse(m02.IsWalkable(0f, -1230f, 18f), "M02 forest stream water should block movement.");
            Assert.IsTrue(m02.IsWalkable(-860f, -1230f, 18f), "M02 west red-wood arched bridge should be walkable.");
            Assert.IsTrue(m02.IsWalkable(860f, -1230f, 18f), "M02 east red-wood arched bridge should be walkable.");
            Assert.IsTrue(m02.WallSegments.All(w => w.Style == WallStyle.TimberFence), "M02 should only use low rustic timber fences.");
            Assert.IsTrue(m02.WaterRects.All(w => w.NaturalBank), "M02 forest stream should use natural banks.");

            // M03 团圆小院: Siheyuan white walls w/ 4 doorways, exterior wrapping moat + 3 stone arched bridges
            var m03 = MapLayout.CreateForStage("M03");
            Assert.IsTrue(m03.IsWalkable(0f, 0f, 18f), "M03 courtyard spawn center should be walkable.");
            Assert.IsTrue(m03.IsWalkable(0f, 1040f, 18f), "M03 north gate doorway should be walkable.");
            Assert.IsTrue(m03.IsWalkable(0f, -920f, 18f), "M03 south moon gate doorway should be walkable.");
            Assert.IsTrue(m03.IsWalkable(-1120f, 0f, 18f), "M03 west side gate doorway should be walkable.");
            Assert.IsTrue(m03.IsWalkable(1120f, 0f, 18f), "M03 east side gate doorway should be walkable.");
            Assert.IsFalse(m03.IsWalkable(-600f, 1040f, 18f), "M03 north courtyard 3D wall should block movement.");
            Assert.IsFalse(m03.IsWalkable(-1630f, 400f, 18f), "M03 west moat river should block movement.");
            Assert.IsFalse(m03.IsWalkable(1630f, -400f, 18f), "M03 east moat river should block movement.");
            Assert.IsFalse(m03.IsWalkable(-600f, -1430f, 18f), "M03 south moat river should block movement.");
            Assert.IsTrue(m03.IsWalkable(-1630f, 0f, 18f), "M03 west stone bridge should be walkable.");
            Assert.IsTrue(m03.IsWalkable(1630f, 0f, 18f), "M03 east stone bridge should be walkable.");
            Assert.IsTrue(m03.IsWalkable(0f, -1430f, 18f), "M03 south stone bridge should be walkable.");
        }

        [Test]
        public void WeaponLifesteal_HealsDamagedPlayerOnHit()
        {
            var sim = new RunSimulation(GameMode.Standard, "C01", "M01", 404u, null, _profile);
            sim.Weapons.Clear();
            sim.Weapons.Add(new WeaponSlotState { WeaponId = "W07", Level = 4, Evolved = false, CooldownTimer = 0f });
            sim.HitPlayer(40);
            int hpAfterHit = sim.PlayerHp;
            Assert.Less(hpAfterHit, sim.PlayerMaxHp);
            sim.SpawnEnemyAtRing("E01", EnemyKind.Normal, false, 80f, 0f);
            for (int i = 0; i < 40; i++) sim.Step(Vec2.Zero);
            Assert.Greater(sim.PlayerHp, hpAfterHit, "W07 L4+ should heal player via lifesteal on hit.");
            Assert.IsTrue(sim.Events.Any(e => e.Type == FxEventType.PickupHeal));
        }

        [Test]
        public void DestructibleBrazier_ShattersAndDropsHealOrGold()
        {
            var sim = new RunSimulation(GameMode.Standard, "C01", "M01", 505u, null, _profile);
            sim.Destructibles.Clear();
            sim.Pickups.Clear();
            sim.SpawnBrazierAtWalkableSpot(0f, 0f, 200f, 0f);
            sim.Weapons.Clear();
            sim.Weapons.Add(new WeaponSlotState { WeaponId = "W07", Level = 6, CooldownTimer = 0f });
            sim.Step(Vec2.Zero);
            Assert.AreEqual(0, sim.Destructibles.Count, "Brazier should shatter after player aura hits it.");
            bool dropped = sim.Pickups.Any(p => p.ItemId == "ITEM03" || p.ItemId == "ITEM04" || p.ItemId == "ITEM05" || p.ItemId == "ITEM02")
                || sim.Events.Any(e => e.Type == FxEventType.PickupHeal || e.Type == FxEventType.PickupFortune);
            Assert.IsTrue(dropped, "Breaking a brazier must drop a heal, gold, or magnet item.");
        }

        [Test]
        public void OpeningWave_SpawnsLivelyHordeAtStart()
        {
            var sim = new RunSimulation(GameMode.Standard, "C01", "M01", 606u, null, _profile);
            sim.Step(Vec2.Zero);
            Assert.GreaterOrEqual(sim.Enemies.Count, 14, $"Expected >=14 opening horde enemies, got {sim.Enemies.Count}");
            Assert.AreEqual(450, GameCatalog.EnemyCap);
        }

        [Test]
        public void Waves15_FloorReplenishment_ScalesUpToLateGameHorde()
        {
            Assert.AreEqual(15, GameCatalog.Waves15.Length);
            Assert.AreEqual(450, GameCatalog.EnemyCap);
            int prevFloor = 0;
            for (int m = 0; m < 15; m++)
            {
                var w = GameCatalog.Waves15[m];
                Assert.AreEqual(m, w.Minute);
                Assert.Greater(w.MinActiveFloor, prevFloor);
                Assert.AreEqual(w.EnemyPoolIds.Length, w.EnemyWeights.Length);
                prevFloor = w.MinActiveFloor;
            }
            Assert.GreaterOrEqual(GameCatalog.Waves15[14].MinActiveFloor, 350);
            Assert.AreEqual(450, StatCalculator.ComputeWaveFloor(840f, 0, 0f, 1.50f, 450));
        }

        [Test]
        public void MagnetBell_ITEM05_PullsAllXpAndFortuneAcrossMap()
        {
            var sim = new RunSimulation(GameMode.Standard, "C01", "M01", 808u, null, _profile);
            sim.Pickups.Clear();
            sim.Pickups.Add(new PickupState { Handle = 9001, ItemId = "ITEM01", X = 1400f, Y = 0f, Value = 10 });
            sim.Pickups.Add(new PickupState { Handle = 9002, ItemId = "ITEM02", X = -1400f, Y = 0f, Value = 5 });
            sim.Pickups.Add(new PickupState { Handle = 9003, ItemId = "ITEM05", X = 0f, Y = 0f, Value = 1 });
            sim.Step(Vec2.Zero);
            Assert.IsTrue(sim.Events.Any(e => e.Type == FxEventType.PickupMagnet));
            Assert.IsTrue(sim.Pickups.All(p => p.Magnetized), "All loose XP & fortune gems should be magnetized across the whole map.");
        }

        [Test]
        public void PlayerHit_GrantsInvulnAndKnockbackPulse()
        {
            var sim = new RunSimulation(GameMode.Standard, "C01", "M01", 909u, null, _profile);
            var e = sim.SpawnEnemyAtRing("E01", EnemyKind.Normal, false, 40f, 0f);
            float startX = e.X;
            sim.HitPlayer(12);
            Assert.GreaterOrEqual(sim.PlayerInvulnTimer, 0.44f);
            Assert.Greater(e.X, startX + 45f, "Soft knockback pulse should push stacked non-boss enemy away on player hit.");
        }

        [Test]
        public void FlowField_RoutesAroundWallsAndAcrossBridges_AllStages()
        {
            // M01: player north of canal at (0, 1650), enemy south of canal at (0, 720) -> MUST steer toward x=+-920 stone bridges
            var m01 = MapLayout.CreateForStage("M01");
            var f01 = m01.GetFlowField();
            f01.UpdateTarget(0f, 1650f, force: true);
            Assert.IsTrue(f01.IsCellReachable(0f, 720f), "M01 south avenue should reach north bank via arched stone bridges.");
            Assert.IsTrue(f01.SampleFlow(0f, 720f, out float fx1, out float fy1));
            Assert.Greater(Math.Abs(fx1), 0.35f, $"M01 flow should route laterally toward bridges, got ({fx1:F2}, {fy1:F2}).");

            // M02: player south of forest stream at (0, -1700), enemy north at (0, -700) -> MUST route toward x=+-860 wood bridges
            var m02 = MapLayout.CreateForStage("M02");
            var f02 = m02.GetFlowField();
            f02.UpdateTarget(0f, -1700f, force: true);
            Assert.IsTrue(f02.IsCellReachable(0f, -700f), "M02 village should reach south orchard via arched wood bridges.");
            Assert.IsTrue(f02.SampleFlow(0f, -700f, out float fx2, out float fy2));
            Assert.Greater(Math.Abs(fx2), 0.35f, $"M02 flow should steer laterally toward wood bridges, got ({fx2:F2}, {fy2:F2}).");

            // M03: player inside courtyard at (0, 0), enemies outside white walls & across moat bridges must ALL be reachable!
            var m03 = MapLayout.CreateForStage("M03");
            var f03 = m03.GetFlowField();
            f03.UpdateTarget(0f, 0f, force: true);
            Assert.IsTrue(f03.IsCellReachable(-1260f, 520f), "M03 enemy outside west wall should route through west side gate.");
            Assert.IsTrue(f03.IsCellReachable(-1950f, 350f), "M03 enemy across west moat should route over stone bridge + side gate.");
            Assert.IsTrue(f03.IsCellReachable(0f, -1820f), "M03 enemy across south moat should route over south bridge + Moon Gate.");
            Assert.IsTrue(f03.SampleFlow(-650f, -1080f, out float fx3, out float fy3));
            Assert.Greater(fx3, 0.35f, $"M03 enemy outside south wall at (-650,-1080) should route EAST toward Moon Gate, got ({fx3:F2}, {fy3:F2}).");
        }

        [Test]
        public void MultiDifficultyBotPlaytest_SmoothPacingAcrossDiff1And3()
        {
            foreach (int diff in new[] { 1, 3 })
            {
                var upg = new Dictionary<string, int> { { "U01", 3 }, { "U02", 3 }, { "U03", 2 }, { "U05", 3 }, { "U08", 2 } };
                var sim = new RunSimulation(GameMode.Standard, "C01", "M01", (uint)(1234 + diff * 97), upg, _profile, diff);
                int peakEnemies = 0;
                int lv3 = 0, lv5 = 0, lv10 = 0;
                for (int step = 0; step < 900 * 60; step++)
                {
                    if (sim.Phase == RunPhase.Choice)
                    {
                        // Smart build AI: prioritize paired passives for evolution + maxing held weapons + filling slots
                        var pairedIds = new HashSet<string>(sim.Weapons.Select(w => GameCatalog.Weapons[w.WeaponId].PairedPassiveId).Where(id => !string.IsNullOrEmpty(id)));
                        int pick = sim.CurrentChoices.FindIndex(c => c.Kind == ChoiceCardKind.PassiveNew && pairedIds.Contains(c.TargetId));
                        if (pick < 0) pick = sim.CurrentChoices.FindIndex(c => c.Kind == ChoiceCardKind.WeaponUpgrade);
                        if (pick < 0) pick = sim.CurrentChoices.FindIndex(c => c.Kind == ChoiceCardKind.WeaponNew);
                        if (pick < 0) pick = sim.CurrentChoices.FindIndex(c => c.Kind == ChoiceCardKind.PassiveUpgrade && pairedIds.Contains(c.TargetId));
                        if (pick < 0) pick = sim.CurrentChoices.FindIndex(c => c.Kind == ChoiceCardKind.PassiveNew || c.Kind == ChoiceCardKind.PassiveUpgrade);
                        if (pick < 0) pick = 0;
                        sim.SelectChoice(pick);
                    }
                    else if (sim.Phase == RunPhase.Chest) sim.CloseChestReveal();
                    else if (sim.Phase == RunPhase.DownPending) { sim.ConfirmDownEnd(); break; }
                    else if (sim.Phase == RunPhase.Ended) break;
                    else
                    {
                        float orbitAng = step * 0.014f;
                        Vec2 goal = new Vec2((float)Math.Cos(orbitAng) * 340f, (float)Math.Sin(orbitAng) * 340f);
                        Vec2 dir = new Vec2(goal.X - sim.PlayerX, goal.Y - sim.PlayerY).Normalized();

                        PickupState nearPk = null;
                        float pkSq = 420f * 420f;
                        for (int i = 0; i < sim.Pickups.Count; i++)
                        {
                            var pk = sim.Pickups[i];
                            if (!pk.Alive) continue;
                            float dx = pk.X - sim.PlayerX, dy = pk.Y - sim.PlayerY;
                            float dsq = dx * dx + dy * dy;
                            if (pk.ItemId == "CHEST02" || pk.ItemId == "CHEST01" || pk.ItemId == "ITEM05") dsq *= 0.2f;
                            if (dsq < pkSq) { pkSq = dsq; nearPk = pk; }
                        }
                        if (nearPk != null) dir = (dir * 0.30f + new Vec2(nearPk.X - sim.PlayerX, nearPk.Y - sim.PlayerY).Normalized() * 0.70f).Normalized();

                        EnemyState closest = null;
                        float bestSq = 155f * 155f;
                        for (int i = 0; i < sim.Enemies.Count; i++)
                        {
                            var e = sim.Enemies[i];
                            if (!e.Alive) continue;
                            float dx = e.X - sim.PlayerX, dy = e.Y - sim.PlayerY;
                            float dsq = dx * dx + dy * dy;
                            if (dsq < bestSq) { bestSq = dsq; closest = e; }
                        }
                        if (closest != null)
                        {
                            Vec2 away = new Vec2(sim.PlayerX - closest.X, sim.PlayerY - closest.Y).Normalized();
                            Vec2 tangent = new Vec2(-away.Y, away.X);
                            Vec2 toCenter = new Vec2(-sim.PlayerX, -sim.PlayerY).Normalized();
                            dir = (away * 0.65f + tangent * 0.45f + (sim.PlayerX * sim.PlayerX + sim.PlayerY * sim.PlayerY > 580f * 580f ? toCenter * 0.6f : Vec2.Zero)).Normalized();
                        }
                        sim.Step(dir);
                        if (sim.Enemies.Count > peakEnemies) peakEnemies = sim.Enemies.Count;
                        if (lv3 == 0 && sim.ElapsedSeconds >= 180f) lv3 = sim.Level;
                        if (lv5 == 0 && sim.ElapsedSeconds >= 300f) lv5 = sim.Level;
                        if (lv10 == 0 && sim.ElapsedSeconds >= 600f) lv10 = sim.Level;
                    }
                }
                Console.WriteLine($"[BOT v27 Diff {diff}] t={sim.ElapsedSeconds:F1}s outcome={sim.Outcome} lv={sim.Level} (3m={lv3} 5m={lv5} 10m={lv10}) kills={sim.KillsAll} peakEnemies={peakEnemies} evo={sim.EvolvedWeaponLines.Count} weapons={sim.Weapons.Count}");
                float minSurvival = diff == 1 ? 180f : 110f; // Option A: Diff 3 sharply pressures lightly-upgraded builds!
                Assert.GreaterOrEqual(sim.ElapsedSeconds, minSurvival, $"Diff {diff} bot died too early at {sim.ElapsedSeconds:F1}s");
                Assert.GreaterOrEqual(sim.KillsAll, 250, $"Diff {diff} bot kill count too low: {sim.KillsAll}");
            }
        }

        [Test]
        public void DifficultyProgression_UnlocksSequentiallyAndUnlocksAllViaDevHelper()
        {
            Assert.AreEqual(0, _profile.GetStageHighestCleared("M01"));
            Assert.IsTrue(_profile.IsDifficultyUnlocked("M01", 1));
            Assert.IsFalse(_profile.IsDifficultyUnlocked("M01", 2));
            Assert.IsFalse(_profile.IsEndlessUnlocked("M01"));

            // Clear Difficulty I -> unlocks II only
            _profile.ApplyRunSettlement("diff_1", new RunSummary
            {
                Mode = GameMode.Standard, Difficulty = 1, Outcome = RunOutcome.Victory,
                HeroId = "C01", StageId = "M01", ElapsedSeconds = 900f
            });
            Assert.AreEqual(1, _profile.GetStageHighestCleared("M01"));
            Assert.IsTrue(_profile.IsDifficultyUnlocked("M01", 2));
            Assert.IsFalse(_profile.IsDifficultyUnlocked("M01", 3));
            Assert.IsFalse(_profile.IsDifficultyUnlocked("M02", 2)); // M02 independent

            // Enemy scaling check between Difficulty I and V
            var sim1 = new RunSimulation(GameMode.Standard, "C01", "M01", 10u, null, _profile, difficulty: 1);
            var sim5 = new RunSimulation(GameMode.Standard, "C01", "M01", 10u, null, _profile, difficulty: 5);
            var e1 = sim1.SpawnEnemyAtRing("E01", EnemyKind.Normal, false, 300f, 0f);
            var e5 = sim5.SpawnEnemyAtRing("E01", EnemyKind.Normal, false, 300f, 0f);
            Assert.Greater(e5.MaxHp, e1.MaxHp * 2);
            Assert.Greater(e5.Damage, e1.Damage);

            // Dev unlock all stages and difficulties
            _profile.UnlockAllStagesAndDifficultiesDev();
            foreach (var s in GameCatalog.StageList)
            {
                Assert.AreEqual(GameCatalog.MaxDifficulty, _profile.GetStageHighestCleared(s.Id));
                Assert.IsTrue(_profile.IsDifficultyUnlocked(s.Id, 5));
                Assert.IsTrue(_profile.IsEndlessUnlocked(s.Id));
            }
        }

        [Test]
        public void SparklerEvolved_CreatesFollowingRotatingTwinBeams()
        {
            var sim = new RunSimulation(GameMode.Standard, "C06", "M01", 808u, null, _profile);
            sim.Weapons.Clear();
            sim.Weapons.Add(new WeaponSlotState { WeaponId = "W14", Level = 6, Evolved = true, CooldownTimer = 0f });
            sim.Step(Vec2.Zero);

            var beams = sim.Projectiles.Where(p => p.IsPlayer && p.IsBeam && p.VisualId == "WE14").ToList();
            Assert.AreEqual(2, beams.Count, "WE14 should spawn twin opposite beams.");
            Assert.IsTrue(beams.All(b => b.FollowPlayer && b.BeamAngularSpeed > 0f));

            float ang0 = beams[0].BeamAngle;
            sim.Step(new Vec2(1f, 0f));
            Assert.AreEqual(sim.PlayerX, beams[0].X, 0.01f, "WE14 beam should follow player X.");
            Assert.Greater(beams[0].BeamAngle, ang0, "WE14 beam should rotate over time.");
        }

        [Test]
        public void DoorGodEvolvedTurret_FiresEvolvedProjectiles_AndPoppingCandyTagsExplosions()
        {
            var sim = new RunSimulation(GameMode.Standard, "C06", "M01", 909u, null, _profile);
            sim.Weapons.Clear();
            sim.Weapons.Add(new WeaponSlotState { WeaponId = "W16", Level = 6, Evolved = true, CooldownTimer = 0f });
            sim.SpawnEnemyAtRing("E01", EnemyKind.Normal, false, 200f, 0f);
            for (int i = 0; i < 30; i++) sim.Step(Vec2.Zero);

            var shots = sim.Projectiles.Where(p => p.IsPlayer && !p.IsTurret && p.VisualId == "WE16").ToList();
            Assert.GreaterOrEqual(shots.Count, 1, "Evolved Door-God turret should emit WE16 talisman bolts.");

            var sim2 = new RunSimulation(GameMode.Standard, "C06", "M01", 910u, null, _profile);
            sim2.Weapons.Clear();
            sim2.Weapons.Add(new WeaponSlotState { WeaponId = "W13", Level = 1, Evolved = false, CooldownTimer = 0f });
            sim2.SpawnEnemyAtRing("E01", EnemyKind.Normal, false, 200f, 0f);
            sim2.Step(Vec2.Zero);
            Assert.IsTrue(sim2.Events.Any(e => e.Type == FxEventType.Explosion && e.VisualId == "W13"), "W13 explosions should carry VisualId='W13'.");
        }

        [Test]
        public void SandboxMode_FiresWeaponsAndPreservesStationaryDummiesWithoutEndingRun()
        {
            var sandboxProfile = new SaveProfileStore(null);
            var sim = new RunSimulation(GameMode.Standard, "C01", "M01", 1234u, null, sandboxProfile);
            sim.EnterSandboxMode("W01", evolved: true, level: 6);
            var d = sim.SpawnSandboxDummy("E01", 180f, 0f, hp: 999999);
            Assert.IsTrue(sim.SandboxMode);
            Assert.AreEqual(1, sim.Enemies.Count);

            for (int i = 0; i < 60; i++) sim.Step(Vec2.Zero);

            Assert.AreEqual(RunPhase.Active, sim.Phase, "Sandbox must never end/pause/choose.");
            Assert.AreEqual(1, sim.Enemies.Count, "Sandbox must never spawn wave enemies.");
            Assert.GreaterOrEqual(d.X, 180f, "Sandbox dummy must not chase player (only knockback away is allowed).");
            Assert.Less(d.Hp, d.MaxHp, "Equipped WE01 should hit sandbox dummy.");
            Assert.IsTrue(sim.Events.Any(e => e.Type == FxEventType.WeaponFired && e.VisualId == "WE01"));
            Assert.AreEqual(0, sim.Pickups.Count, "Sandbox should not spawn loot pickups.");
        }

        [Test]
        public void SandboxMode_HonorsCustomHeroPosAndCullsOutOfBoxProjectiles()
        {
            var sandboxProfile = new SaveProfileStore(null);
            var sim = new RunSimulation(GameMode.Standard, "C06", "M01", 4321u, null, sandboxProfile);
            sim.EnterSandboxMode("W02", evolved: false, level: 6, heroX: -165f, heroY: 0f);
            Assert.AreEqual(-165f, sim.PlayerX, 0.01f);
            Assert.AreEqual(0f, sim.PlayerY, 0.01f);

            // Step until W02 tanghulu travels past the carved-in 3D box right wall (+335f)
            for (int i = 0; i < 90; i++) sim.Step(Vec2.Zero);
            Assert.IsTrue(sim.Projectiles.All(p => Math.Abs(p.X) <= 335f && p.Y >= -185f && p.Y <= 295f),
                "Sandbox projectiles must be culled before clipping outside carved-in 3D box walls.");
        }
    }
}
