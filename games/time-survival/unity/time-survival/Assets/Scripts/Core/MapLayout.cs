using System;
using System.Collections.Generic;

namespace TimeSurvival.Core
{
    public sealed class MapRectCollider
    {
        public float MinX;
        public float MaxX;
        public float MinY;
        public float MaxY;
        public bool BlocksPlayer = true;
        public bool BlocksEnemies = true;
        public bool IsWater;
        public string Tag;
    }

    public sealed class MapWaterRect
    {
        public float MinX;
        public float MaxX;
        public float MinY;
        public float MaxY;
    }

    public sealed class MapBridgeDef
    {
        public float X;
        public float Y;
        public float Width;      // Walkway width across bridge
        public float Length;     // Span across water body
        public bool IsVertical;  // true = spans horizontal canal (walk North-South); false = spans vertical pond (walk East-West)
        public string SpritePath;
    }

    public sealed class MapPropDef
    {
        public string Id;
        public float X;
        public float Y;
        public float Scale;
        public float YawDeg;
        public string SpritePath;
        public bool IsSlottedCross;
        public bool FlipX;
        public int SortOrder = 8;
        public float GlowRadius;
    }

    /// <summary>
    /// Handcrafted finite 52m x 52m diorama stage layouts with deterministic AABB collision volumes,
    /// passable archway/moon-gate doorways (solid pillars + open center gap), and rivers/ponds with bridges.
    /// Zero UnityEngine dependencies for full headless EditMode verification.
    /// </summary>
    public sealed class MapLayout
    {
        public const float HalfWidth = 2600f;  // 26m half-width -> 52m total width
        public const float HalfHeight = 2600f; // 26m half-height -> 52m total height
        public const float InnerMargin = 140f;

        public readonly string StageId;
        public readonly List<MapRectCollider> Colliders = new List<MapRectCollider>();
        public readonly List<MapWaterRect> WaterRects = new List<MapWaterRect>();
        public readonly List<MapBridgeDef> Bridges = new List<MapBridgeDef>();
        public readonly List<MapPropDef> Props = new List<MapPropDef>();

        private int _nextPropId = 1;

        public MapLayout(string stageId)
        {
            StageId = string.IsNullOrEmpty(stageId) ? "M01" : stageId;
        }

        private string NextId(string prefix) => $"{prefix}_{_nextPropId++}";

        public void AddVisualProp(MapPropDef prop)
        {
            if (string.IsNullOrEmpty(prop.Id)) prop.Id = NextId("p");
            Props.Add(prop);
        }

        public void AddSolidProp(MapPropDef prop, float colHalfW, float colHalfH, string tag = "prop")
        {
            AddVisualProp(prop);
            Colliders.Add(new MapRectCollider
            {
                MinX = prop.X - colHalfW,
                MaxX = prop.X + colHalfW,
                MinY = prop.Y - colHalfH,
                MaxY = prop.Y + colHalfH,
                BlocksPlayer = true,
                BlocksEnemies = true,
                Tag = tag
            });
        }

        /// <summary>
        /// Places a visual archway/gate whose left & right pillars are solid while the center doorway remains passable.
        /// </summary>
        public void AddGateProp(MapPropDef prop, float totalHalfW, float doorHalfGap, float colHalfH, string tag = "gate")
        {
            AddVisualProp(prop);
            float wingW = Math.Max(40f, totalHalfW - doorHalfGap);
            Colliders.Add(new MapRectCollider
            {
                MinX = prop.X - totalHalfW,
                MaxX = prop.X - doorHalfGap,
                MinY = prop.Y - colHalfH,
                MaxY = prop.Y + colHalfH,
                BlocksPlayer = true,
                BlocksEnemies = true,
                Tag = tag + "_L"
            });
            Colliders.Add(new MapRectCollider
            {
                MinX = prop.X + doorHalfGap,
                MaxX = prop.X + totalHalfW,
                MinY = prop.Y - colHalfH,
                MaxY = prop.Y + colHalfH,
                BlocksPlayer = true,
                BlocksEnemies = true,
                Tag = tag + "_R"
            });
            // Keep unused warning-free reference
            _ = wingW;
        }

        /// <summary>
        /// Adds a horizontal river/canal with North-South walkable bridges spanning cleanly across it.
        /// Water outside bridge spans blocks movement; thin bridge side railings guide entities cleanly over the deck.
        /// </summary>
        public void AddHorizontalWaterWithBridges(float minX, float maxX, float minY, float maxY, float[] bridgeXs, float bridgeWidth, string bridgeSprite)
        {
            WaterRects.Add(new MapWaterRect { MinX = minX, MaxX = maxX, MinY = minY, MaxY = maxY });

            var sorted = new List<float>(bridgeXs ?? Array.Empty<float>());
            sorted.Sort();

            float curX = minX;
            float halfW = bridgeWidth * 0.5f;
            float railThick = 24f;
            float spanLen = maxY - minY;
            float midY = (minY + maxY) * 0.5f;

            for (int i = 0; i < sorted.Count; i++)
            {
                float bx = sorted[i];
                float bLeft = bx - halfW;
                float bRight = bx + halfW;

                if (bLeft > curX + 10f)
                {
                    Colliders.Add(new MapRectCollider
                    {
                        MinX = curX, MaxX = bLeft, MinY = minY, MaxY = maxY,
                        BlocksPlayer = true, BlocksEnemies = true, IsWater = true, Tag = "water"
                    });
                }

                // Bridge visual + slim side-railing colliders (leaving center deck wide open!)
                Bridges.Add(new MapBridgeDef
                {
                    X = bx, Y = midY, Width = bridgeWidth, Length = spanLen + 80f,
                    IsVertical = true, SpritePath = bridgeSprite
                });
                Colliders.Add(new MapRectCollider
                {
                    MinX = bLeft, MaxX = bLeft + railThick, MinY = minY, MaxY = maxY,
                    BlocksPlayer = true, BlocksEnemies = true, Tag = "bridge_rail_L"
                });
                Colliders.Add(new MapRectCollider
                {
                    MinX = bRight - railThick, MaxX = bRight, MinY = minY, MaxY = maxY,
                    BlocksPlayer = true, BlocksEnemies = true, Tag = "bridge_rail_R"
                });

                curX = bRight;
            }

            if (curX < maxX - 10f)
            {
                Colliders.Add(new MapRectCollider
                {
                    MinX = curX, MaxX = maxX, MinY = minY, MaxY = maxY,
                    BlocksPlayer = true, BlocksEnemies = true, IsWater = true, Tag = "water"
                });
            }
        }

        /// <summary>
        /// Adds a vertical scenic pond crossed horizontally (East-West) by a bridge at bridgeY.
        /// </summary>
        public void AddVerticalPondWithBridge(float minX, float maxX, float minY, float maxY, float bridgeY, float bridgeWidth, string bridgeSprite)
        {
            WaterRects.Add(new MapWaterRect { MinX = minX, MaxX = maxX, MinY = minY, MaxY = maxY });

            float halfW = bridgeWidth * 0.5f;
            float bBot = bridgeY - halfW;
            float bTop = bridgeY + halfW;
            float railThick = 24f;
            float midX = (minX + maxX) * 0.5f;
            float spanLen = maxX - minX;

            if (bBot > minY + 10f)
            {
                Colliders.Add(new MapRectCollider
                {
                    MinX = minX, MaxX = maxX, MinY = minY, MaxY = bBot,
                    BlocksPlayer = true, BlocksEnemies = true, IsWater = true, Tag = "pond"
                });
            }
            if (bTop < maxY - 10f)
            {
                Colliders.Add(new MapRectCollider
                {
                    MinX = minX, MaxX = maxX, MinY = bTop, MaxY = maxY,
                    BlocksPlayer = true, BlocksEnemies = true, IsWater = true, Tag = "pond"
                });
            }

            Bridges.Add(new MapBridgeDef
            {
                X = midX, Y = bridgeY, Width = bridgeWidth, Length = spanLen + 80f,
                IsVertical = false, SpritePath = bridgeSprite
            });
            Colliders.Add(new MapRectCollider
            {
                MinX = minX, MaxX = maxX, MinY = bBot, MaxY = bBot + railThick,
                BlocksPlayer = true, BlocksEnemies = true, Tag = "pond_rail_B"
            });
            Colliders.Add(new MapRectCollider
            {
                MinX = minX, MaxX = maxX, MinY = bTop - railThick, MaxY = bTop,
                BlocksPlayer = true, BlocksEnemies = true, Tag = "pond_rail_T"
            });
        }

        public void ResolveCircleMove(ref float x, ref float y, float radius, bool isPlayer)
        {
            float minBoundX = -HalfWidth + InnerMargin + radius;
            float maxBoundX = HalfWidth - InnerMargin - radius;
            float minBoundY = -HalfHeight + InnerMargin + radius;
            float maxBoundY = HalfHeight - InnerMargin - radius;

            if (x < minBoundX) x = minBoundX;
            if (x > maxBoundX) x = maxBoundX;
            if (y < minBoundY) y = minBoundY;
            if (y > maxBoundY) y = maxBoundY;

            // Two passes handle corner wedging cleanly without physics engine dependency
            for (int pass = 0; pass < 2; pass++)
            {
                for (int i = 0; i < Colliders.Count; i++)
                {
                    var c = Colliders[i];
                    if (isPlayer ? !c.BlocksPlayer : !c.BlocksEnemies) continue;

                    float closestX = x < c.MinX ? c.MinX : (x > c.MaxX ? c.MaxX : x);
                    float closestY = y < c.MinY ? c.MinY : (y > c.MaxY ? c.MaxY : y);
                    float dx = x - closestX;
                    float dy = y - closestY;
                    float dSq = dx * dx + dy * dy;

                    if (dSq >= radius * radius) continue;

                    if (dSq > 1e-4f)
                    {
                        float d = (float)Math.Sqrt(dSq);
                        float push = radius - d;
                        x += (dx / d) * push;
                        y += (dy / d) * push;
                    }
                    else
                    {
                        // Center is inside AABB: eject via minimum penetration axis
                        float leftPen = Math.Abs(x - c.MinX);
                        float rightPen = Math.Abs(c.MaxX - x);
                        float botPen = Math.Abs(y - c.MinY);
                        float topPen = Math.Abs(c.MaxY - y);
                        float minPen = Math.Min(Math.Min(leftPen, rightPen), Math.Min(botPen, topPen));
                        if (minPen == leftPen) x = c.MinX - radius;
                        else if (minPen == rightPen) x = c.MaxX + radius;
                        else if (minPen == botPen) y = c.MinY - radius;
                        else y = c.MaxY + radius;
                    }
                }

                if (x < minBoundX) x = minBoundX;
                if (x > maxBoundX) x = maxBoundX;
                if (y < minBoundY) y = minBoundY;
                if (y > maxBoundY) y = maxBoundY;
            }
        }

        public bool IsWalkable(float x, float y, float radius)
        {
            if (x < -HalfWidth + InnerMargin + radius || x > HalfWidth - InnerMargin - radius) return false;
            if (y < -HalfHeight + InnerMargin + radius || y > HalfHeight - InnerMargin - radius) return false;

            for (int i = 0; i < Colliders.Count; i++)
            {
                var c = Colliders[i];
                if (!c.BlocksPlayer && !c.BlocksEnemies) continue;
                float cx = x < c.MinX ? c.MinX : (x > c.MaxX ? c.MaxX : x);
                float cy = y < c.MinY ? c.MinY : (y > c.MaxY ? c.MaxY : y);
                float dx = x - cx, dy = y - cy;
                if (dx * dx + dy * dy < radius * radius) return false;
            }
            return true;
        }

        public void FindNearestWalkable(ref float x, ref float y, float radius)
        {
            ResolveCircleMove(ref x, ref y, radius, true);
        }

        public static MapLayout CreateForStage(string stageId)
        {
            if (stageId == "M02") return BuildM02Market();
            if (stageId == "M03") return BuildM03Courtyard();
            return BuildM01LanternStreet();
        }

        private static void AddPerimeterWalls(MapLayout map, string spritePath, float wallSpacing, float scale)
        {
            for (float x = -2250f; x <= 2250f; x += wallSpacing)
            {
                map.AddVisualProp(new MapPropDef { X = x, Y = 2500f, Scale = scale, SpritePath = spritePath, SortOrder = 6 });
                map.AddVisualProp(new MapPropDef { X = x, Y = -2500f, Scale = scale, SpritePath = spritePath, SortOrder = 14 });
            }
            for (float y = -2250f; y <= 2250f; y += wallSpacing)
            {
                map.AddVisualProp(new MapPropDef { X = -2500f, Y = y, Scale = scale, YawDeg = 90f, SpritePath = spritePath, SortOrder = 7 });
                map.AddVisualProp(new MapPropDef { X = 2500f, Y = y, Scale = scale, YawDeg = 90f, SpritePath = spritePath, SortOrder = 7 });
            }
        }

        private static MapLayout BuildM01LanternStreet()
        {
            var m = new MapLayout("M01");
            AddPerimeterWalls(m, "Art/Stage/wall_red", 500f, 1.05f);

            // Northern Moonlit Canal with 2 carved stone bridges
            m.AddHorizontalWaterWithBridges(-2560f, 2560f, 1200f, 1560f, new[] { -1050f, 1050f }, 400f, "Art/Stage/bridge_stone");

            // 4 Passable Paifang Archways framing the open central lantern plaza (doorway gap 2.8m wide!)
            m.AddGateProp(new MapPropDef { X = 0f, Y = 650f, Scale = 1.18f, SpritePath = "Art/Stage/prop_03", SortOrder = 11, GlowRadius = 4.6f }, 265f, 140f, 44f, "paifang_N");
            m.AddGateProp(new MapPropDef { X = 0f, Y = -650f, Scale = 1.18f, SpritePath = "Art/Stage/prop_03", SortOrder = 11, GlowRadius = 4.6f }, 265f, 140f, 44f, "paifang_S");
            m.AddGateProp(new MapPropDef { X = -1350f, Y = 0f, Scale = 1.06f, YawDeg = 16f, SpritePath = "Art/Stage/prop_03", SortOrder = 10, GlowRadius = 4.2f }, 230f, 140f, 44f, "paifang_W");
            m.AddGateProp(new MapPropDef { X = 1350f, Y = 0f, Scale = 1.06f, YawDeg = -16f, SpritePath = "Art/Stage/prop_03", SortOrder = 10, GlowRadius = 4.2f }, 230f, 140f, 44f, "paifang_E");

            // Flanking Pagoda Pavilions & Courtyard Houses along the main avenue
            float[] houseXs = { -1950f, -680f, 680f, 1950f };
            for (int i = 0; i < houseXs.Length; i++)
            {
                bool isPagoda = (i == 1 || i == 2);
                string bSpr = isPagoda ? "Art/Stage/prop_02" : "Art/Stage/prop_01";
                m.AddSolidProp(new MapPropDef { X = houseXs[i], Y = 2060f, Scale = isPagoda ? 1.12f : 1.04f, SpritePath = bSpr, SortOrder = 7, GlowRadius = 4.0f }, 145f, 90f, "north_bldg");
                m.AddSolidProp(new MapPropDef { X = houseXs[i], Y = -1880f, Scale = isPagoda ? 1.08f : 1.02f, SpritePath = bSpr, SortOrder = 8, GlowRadius = 4.0f }, 145f, 90f, "south_bldg");
            }

            // Mid-plaza corner pavilions (wide lanes around central 0,0 arena)
            m.AddSolidProp(new MapPropDef { X = -1950f, Y = 680f, Scale = 1.04f, SpritePath = "Art/Stage/prop_01", SortOrder = 8, GlowRadius = 3.8f }, 135f, 85f, "mid_bldg");
            m.AddSolidProp(new MapPropDef { X = 1950f, Y = 680f, Scale = 1.04f, SpritePath = "Art/Stage/prop_01", SortOrder = 8, GlowRadius = 3.8f, FlipX = true }, 135f, 85f, "mid_bldg");
            m.AddSolidProp(new MapPropDef { X = -1950f, Y = -720f, Scale = 1.02f, SpritePath = "Art/Stage/prop_01", SortOrder = 8, GlowRadius = 3.8f }, 135f, 85f, "mid_bldg");
            m.AddSolidProp(new MapPropDef { X = 1950f, Y = -720f, Scale = 1.02f, SpritePath = "Art/Stage/prop_01", SortOrder = 8, GlowRadius = 3.8f, FlipX = true }, 135f, 85f, "mid_bldg");

            // Symmetrical glowing red street lantern posts lining the central promenade
            float[] lanYs = { -1150f, -400f, 400f, 1020f };
            foreach (float ly in lanYs)
            {
                m.AddSolidProp(new MapPropDef { X = -420f, Y = ly, Scale = 0.78f, SpritePath = "Art/Stage/nature_03", SortOrder = 10, GlowRadius = 3.2f }, 28f, 28f, "lantern");
                m.AddSolidProp(new MapPropDef { X = 420f, Y = ly, Scale = 0.78f, SpritePath = "Art/Stage/nature_03", SortOrder = 10, GlowRadius = 3.2f, FlipX = true }, 28f, 28f, "lantern");
            }

            // Pine trees framing corners & riverbank (clear sightline straight onto both stone bridges!)
            float[,] pines = {
                { -1550f, 1850f }, { 0f, 2080f }, { 1550f, 1850f },
                { -1520f, 960f }, { 1520f, 960f },
                { -900f, -1250f }, { 900f, -1250f },
                { -1520f, -1580f }, { 1520f, -1580f },
            };
            for (int i = 0; i < pines.GetLength(0); i++)
            {
                string tr = i % 3 == 0 ? "Art/Stage/nature_02" : "Art/Stage/nature_01";
                m.AddSolidProp(new MapPropDef { X = pines[i, 0], Y = pines[i, 1], Scale = 1.02f, YawDeg = (i % 2 == 0 ? 18f : -18f), SpritePath = tr, IsSlottedCross = true, SortOrder = 9 }, 46f, 46f, "tree");
            }

            // Decorative non-blocking corner bushes
            float[,] bushes = { { -620f, 250f }, { 620f, 250f }, { -620f, -250f }, { 620f, -250f }, { -1620f, 1020f }, { 1620f, 1020f } };
            for (int i = 0; i < bushes.GetLength(0); i++)
                m.AddVisualProp(new MapPropDef { X = bushes[i, 0], Y = bushes[i, 1], Scale = 0.54f, SpritePath = "Art/Stage/nature_04", SortOrder = 7, FlipX = i % 2 == 1 });

            return m;
        }

        private static MapLayout BuildM02Market()
        {
            var m = new MapLayout("M02");
            AddPerimeterWalls(m, "Art/Stage/wall_red", 500f, 1.00f);

            // Southern Market Stream with 2 festive red timber footbridges
            m.AddHorizontalWaterWithBridges(-2560f, 2560f, -1580f, -1220f, new[] { -1050f, 1050f }, 400f, "Art/Stage/bridge_wood");

            // 2 Market Paifang Archways (wide passable center doorways)
            m.AddGateProp(new MapPropDef { X = 0f, Y = 720f, Scale = 1.16f, SpritePath = "Art/Stage/prop_03", SortOrder = 11, GlowRadius = 4.6f }, 260f, 140f, 44f, "market_gate_N");
            m.AddGateProp(new MapPropDef { X = 0f, Y = -620f, Scale = 1.16f, SpritePath = "Art/Stage/prop_03", SortOrder = 11, GlowRadius = 4.6f }, 260f, 140f, 44f, "market_gate_S");

            // Bustling symmetrical Night Market Stalls lining wide 5m+ bazaar aisles
            float[] stallXs = { -1620f, -920f, 920f, 1620f };
            float[] stallYs = { 1680f, 1060f, 280f, -380f };
            for (int r = 0; r < stallYs.Length; r++)
            {
                for (int c = 0; c < stallXs.Length; c++)
                {
                    if (r == 2 && (c == 1 || c == 2)) continue; // keep central spawn plaza generous
                    m.AddSolidProp(new MapPropDef
                    {
                        X = stallXs[c], Y = stallYs[r], Scale = 1.06f,
                        SpritePath = "Art/Stage/prop_04", SortOrder = 8, GlowRadius = 4.1f, FlipX = c >= 2
                    }, 125f, 75f, "stall");
                }
            }

            // Northern Bazaar Anchor Pagoda & Houses
            m.AddSolidProp(new MapPropDef { X = 0f, Y = 2050f, Scale = 1.16f, SpritePath = "Art/Stage/prop_02", SortOrder = 7, GlowRadius = 4.4f }, 155f, 95f, "pagoda");
            m.AddSolidProp(new MapPropDef { X = -1950f, Y = 2050f, Scale = 1.02f, SpritePath = "Art/Stage/prop_01", SortOrder = 7, GlowRadius = 3.8f }, 135f, 85f, "house");
            m.AddSolidProp(new MapPropDef { X = 1950f, Y = 2050f, Scale = 1.02f, SpritePath = "Art/Stage/prop_01", SortOrder = 7, GlowRadius = 3.8f, FlipX = true }, 135f, 85f, "house");

            // Southern Lantern Orchard Bazaar (south of wooden footbridges)
            float[] southXs = { -1800f, -600f, 600f, 1800f };
            for (int i = 0; i < southXs.Length; i++)
            {
                m.AddSolidProp(new MapPropDef { X = southXs[i], Y = -2020f, Scale = 1.02f, SpritePath = i % 2 == 0 ? "Art/Stage/prop_04" : "Art/Stage/nature_02", IsSlottedCross = i % 2 != 0, SortOrder = 8, GlowRadius = i % 2 == 0 ? 4.0f : 0f }, 80f, 65f, "south_fair");
            }

            // Street Lantern Posts
            foreach (float ly in new[] { -980f, -200f, 450f, 1380f })
            {
                m.AddSolidProp(new MapPropDef { X = -440f, Y = ly, Scale = 0.78f, SpritePath = "Art/Stage/nature_03", SortOrder = 10, GlowRadius = 3.2f }, 28f, 28f, "lantern");
                m.AddSolidProp(new MapPropDef { X = 440f, Y = ly, Scale = 0.78f, SpritePath = "Art/Stage/nature_03", SortOrder = 10, GlowRadius = 3.2f, FlipX = true }, 28f, 28f, "lantern");
            }

            return m;
        }

        private static MapLayout BuildM03Courtyard()
        {
            var m = new MapLayout("M03");
            AddPerimeterWalls(m, "Art/Stage/wall_courtyard", 500f, 1.05f);

            // Twin Scenic Lotus Ponds on West & East, each crossed horizontally by a stone garden bridge at y = 0
            m.AddVerticalPondWithBridge(-2160f, -1360f, -600f, 600f, 0f, 380f, "Art/Stage/bridge_stone");
            m.AddVerticalPondWithBridge(1360f, 2160f, -600f, 600f, 0f, 380f, "Art/Stage/bridge_stone");

            // Inner Courtyard Walls at y = +-780 featuring 2 PASSABLE Moon Gate Walls (round 2.8m doorway!)
            m.AddGateProp(new MapPropDef { X = 0f, Y = 780f, Scale = 1.18f, SpritePath = "Art/Stage/prop_05", SortOrder = 11, GlowRadius = 4.0f }, 300f, 140f, 42f, "moongate_N");
            m.AddGateProp(new MapPropDef { X = 0f, Y = -780f, Scale = 1.18f, SpritePath = "Art/Stage/prop_05", SortOrder = 11, GlowRadius = 4.0f }, 300f, 140f, 42f, "moongate_S");

            // Flanking courtyard garden wall wings connecting seamlessly into each Moon Gate
            foreach (float wy in new[] { 780f, -780f })
            {
                foreach (float wx in new[] { -510f, -950f, 510f, 950f })
                {
                    m.AddSolidProp(new MapPropDef { X = wx, Y = wy, Scale = 0.90f, SpritePath = "Art/Stage/wall_courtyard", SortOrder = 9 }, 220f, 40f, "inner_wall");
                }
            }

            // Family Courtyard Homes & Pagoda Pavilions
            m.AddSolidProp(new MapPropDef { X = 0f, Y = 2000f, Scale = 1.16f, SpritePath = "Art/Stage/prop_02", SortOrder = 7, GlowRadius = 4.2f }, 155f, 95f, "main_hall");
            m.AddSolidProp(new MapPropDef { X = -1050f, Y = 1780f, Scale = 1.04f, SpritePath = "Art/Stage/prop_01", SortOrder = 7, GlowRadius = 3.8f }, 135f, 85f, "west_wing");
            m.AddSolidProp(new MapPropDef { X = 1050f, Y = 1780f, Scale = 1.04f, SpritePath = "Art/Stage/prop_01", SortOrder = 7, GlowRadius = 3.8f, FlipX = true }, 135f, 85f, "east_wing");
            m.AddSolidProp(new MapPropDef { X = -1050f, Y = -1820f, Scale = 1.02f, SpritePath = "Art/Stage/prop_01", SortOrder = 8, GlowRadius = 3.8f }, 135f, 85f, "sw_wing");
            m.AddSolidProp(new MapPropDef { X = 1050f, Y = -1820f, Scale = 1.02f, SpritePath = "Art/Stage/prop_01", SortOrder = 8, GlowRadius = 3.8f, FlipX = true }, 135f, 85f, "se_wing");

            // Red Plum Blossom Trees around ponds & courtyard corners
            float[,] plums = {
                { -960f, 380f }, { 960f, 380f }, { -960f, -380f }, { 960f, -380f },
                { -1850f, 1520f }, { 1850f, 1520f }, { -1850f, -1520f }, { 1850f, -1520f },
            };
            for (int i = 0; i < plums.GetLength(0); i++)
            {
                m.AddSolidProp(new MapPropDef { X = plums[i, 0], Y = plums[i, 1], Scale = 1.04f, YawDeg = (i % 2 == 0 ? 15f : -15f), SpritePath = "Art/Stage/nature_02", IsSlottedCross = true, SortOrder = 9 }, 46f, 46f, "plum");
            }

            // Warm stone lanterns flanking moon gates & pond bridges
            float[,] stones = { { -320f, 520f }, { 320f, 520f }, { -320f, -520f }, { 320f, -520f }, { -1160f, 220f }, { 1160f, 220f } };
            for (int i = 0; i < stones.GetLength(0); i++)
            {
                m.AddSolidProp(new MapPropDef { X = stones[i, 0], Y = stones[i, 1], Scale = 0.56f, SpritePath = "Art/Stage/nature_06", SortOrder = 9, GlowRadius = 3.0f }, 26f, 26f, "stone_lantern");
            }

            return m;
        }
    }
}
