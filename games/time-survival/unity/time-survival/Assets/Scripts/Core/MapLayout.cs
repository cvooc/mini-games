using System;
using System.Collections.Generic;

namespace TimeSurvival.Core
{
    public enum GroundPatchKind
    {
        RoadStone,
        PathPebble,
        CourtyardTile,
        PlazaMedallion,
        Foundation,
        FlowerBed,
        RiverBank
    }

    public enum WallStyle
    {
        CityRedWall,
        CourtyardWhiteWall,
        TimberFence
    }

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
        public float FlowX = 0.045f;
        public float FlowY = 0.010f;
        public bool NaturalBank;
    }

    public sealed class MapWaterLantern
    {
        public float X;
        public float Y;
        public float Phase;
        public float Scale = 1f;
    }

    public sealed class MapGroundPatch
    {
        public float X;
        public float Y;
        public float Width;
        public float Length;
        public GroundPatchKind Kind;
        public float RotationDeg;
        public int SortOrder = 1;
    }

    public sealed class MapWallSegment
    {
        public float X1;
        public float Y1;
        public float X2;
        public float Y2;
        public float Height;
        public float Thickness;
        public WallStyle Style;
        public bool HasPillarsStart;
        public bool HasPillarsEnd;
    }

    public sealed class MapBridgeDef
    {
        public float X;
        public float Y;
        public float Width;      // Walkway width across bridge
        public float Length;     // Span across water body (includes bank approach ramps)
        public bool IsVertical;  // true = spans horizontal canal (walk North-South); false = spans vertical river (walk East-West)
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
    /// Handcrafted finite 44m x 44m diorama stage layouts with thick 3D origami walls,
    /// curved 3D arched bridges, flowing stylized rivers/streams, ground paving patches,
    /// passable archway/moon-gate doorways, and authentic themed landmarks.
    /// Zero UnityEngine dependencies for full headless EditMode verification.
    /// </summary>
    public sealed class MapLayout
    {
        public const float HalfWidth = 2200f;  // 22m half-width -> 44m total width
        public const float HalfHeight = 2200f; // 22m half-height -> 44m total height
        public const float InnerMargin = 120f;

        public readonly string StageId;
        public readonly List<MapRectCollider> Colliders = new List<MapRectCollider>();
        public readonly List<MapWaterRect> WaterRects = new List<MapWaterRect>();
        public readonly List<MapWaterLantern> WaterLanterns = new List<MapWaterLantern>();
        public readonly List<MapGroundPatch> GroundPatches = new List<MapGroundPatch>();
        public readonly List<MapWallSegment> WallSegments = new List<MapWallSegment>();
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

        public void AddGroundPatch(float x, float y, float width, float length, GroundPatchKind kind, float rotationDeg = 0f, int sortOrder = 1)
        {
            GroundPatches.Add(new MapGroundPatch
            {
                X = x, Y = y, Width = width, Length = length,
                Kind = kind, RotationDeg = rotationDeg, SortOrder = sortOrder
            });
        }

        public void AddWaterLantern(float x, float y, float phase, float scale = 1f)
        {
            WaterLanterns.Add(new MapWaterLantern { X = x, Y = y, Phase = phase, Scale = scale });
        }

        /// <summary>
        /// Adds a thick 3D wall segment and automatically registers its matching AABB collider.
        /// Supports axis-aligned segments cleanly for deterministic collision.
        /// </summary>
        public void AddWallSegment(float x1, float y1, float x2, float y2, float height, float thickness, WallStyle style,
            bool pillarsStart = true, bool pillarsEnd = true, string tag = "wall3d")
        {
            WallSegments.Add(new MapWallSegment
            {
                X1 = x1, Y1 = y1, X2 = x2, Y2 = y2,
                Height = height, Thickness = thickness, Style = style,
                HasPillarsStart = pillarsStart, HasPillarsEnd = pillarsEnd
            });

            float minX = Math.Min(x1, x2);
            float maxX = Math.Max(x1, x2);
            float minY = Math.Min(y1, y2);
            float maxY = Math.Max(y1, y2);
            float halfT = thickness * 0.5f;

            if (Math.Abs(maxX - minX) >= Math.Abs(maxY - minY))
            {
                Colliders.Add(new MapRectCollider
                {
                    MinX = minX - halfT * 0.3f, MaxX = maxX + halfT * 0.3f,
                    MinY = minY - halfT, MaxY = maxY + halfT,
                    BlocksPlayer = true, BlocksEnemies = true, Tag = tag
                });
            }
            else
            {
                Colliders.Add(new MapRectCollider
                {
                    MinX = minX - halfT, MaxX = maxX + halfT,
                    MinY = minY - halfT * 0.3f, MaxY = maxY + halfT * 0.3f,
                    BlocksPlayer = true, BlocksEnemies = true, Tag = tag
                });
            }
        }

        /// <summary>
        /// Splits an axis-aligned 3D wall around an open center doorway so entities walk cleanly through.
        /// </summary>
        public void AddWallWithDoorway(float x1, float y1, float x2, float y2, float doorCenter, float doorWidth,
            float height, float thickness, WallStyle style, string tag = "wall_door")
        {
            bool horizontal = Math.Abs(x2 - x1) >= Math.Abs(y2 - y1);
            float halfGap = doorWidth * 0.5f;
            if (horizontal)
            {
                float lo = Math.Min(x1, x2), hi = Math.Max(x1, x2);
                float gapL = doorCenter - halfGap, gapR = doorCenter + halfGap;
                if (gapL > lo + 20f)
                    AddWallSegment(lo, y1, gapL, y1, height, thickness, style, true, true, tag + "_L");
                if (hi > gapR + 20f)
                    AddWallSegment(gapR, y1, hi, y1, height, thickness, style, true, true, tag + "_R");
            }
            else
            {
                float lo = Math.Min(y1, y2), hi = Math.Max(y1, y2);
                float gapB = doorCenter - halfGap, gapT = doorCenter + halfGap;
                if (gapB > lo + 20f)
                    AddWallSegment(x1, lo, x1, gapB, height, thickness, style, true, true, tag + "_B");
                if (hi > gapT + 20f)
                    AddWallSegment(x1, gapT, x1, hi, height, thickness, style, true, true, tag + "_T");
            }
        }

        /// <summary>
        /// Places a visual archway/gate whose left & right pillars are solid while the center doorway remains passable.
        /// </summary>
        public void AddGateProp(MapPropDef prop, float totalHalfW, float doorHalfGap, float colHalfH, string tag = "gate")
        {
            AddVisualProp(prop);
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
        }

        /// <summary>
        /// Adds a horizontal river/canal with North-South walkable 3D arched bridges spanning cleanly across it.
        /// </summary>
        public void AddHorizontalWaterWithBridges(float minX, float maxX, float minY, float maxY, float[] bridgeXs,
            float bridgeWidth, string bridgeSprite, bool naturalBank = false, float flowX = 0.050f, float flowY = 0.008f)
        {
            WaterRects.Add(new MapWaterRect
            {
                MinX = minX, MaxX = maxX, MinY = minY, MaxY = maxY,
                NaturalBank = naturalBank, FlowX = flowX, FlowY = flowY
            });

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

                Bridges.Add(new MapBridgeDef
                {
                    X = bx, Y = midY, Width = bridgeWidth, Length = spanLen + 110f,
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
        /// Adds a vertical river/canal crossed horizontally (East-West) by a 3D arched bridge at bridgeY.
        /// </summary>
        public void AddVerticalWaterWithBridge(float minX, float maxX, float minY, float maxY, float bridgeY,
            float bridgeWidth, string bridgeSprite, bool naturalBank = false, float flowX = 0.010f, float flowY = -0.050f)
        {
            WaterRects.Add(new MapWaterRect
            {
                MinX = minX, MaxX = maxX, MinY = minY, MaxY = maxY,
                NaturalBank = naturalBank, FlowX = flowX, FlowY = flowY
            });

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
                    BlocksPlayer = true, BlocksEnemies = true, IsWater = true, Tag = "river_v"
                });
            }
            if (bTop < maxY - 10f)
            {
                Colliders.Add(new MapRectCollider
                {
                    MinX = minX, MaxX = maxX, MinY = bTop, MaxY = maxY,
                    BlocksPlayer = true, BlocksEnemies = true, IsWater = true, Tag = "river_v"
                });
            }

            Bridges.Add(new MapBridgeDef
            {
                X = midX, Y = bridgeY, Width = bridgeWidth, Length = spanLen + 110f,
                IsVertical = false, SpritePath = bridgeSprite
            });
            Colliders.Add(new MapRectCollider
            {
                MinX = minX, MaxX = maxX, MinY = bBot, MaxY = bBot + railThick,
                BlocksPlayer = true, BlocksEnemies = true, Tag = "bridge_rail_B"
            });
            Colliders.Add(new MapRectCollider
            {
                MinX = minX, MaxX = maxX, MinY = bTop - railThick, MaxY = bTop,
                BlocksPlayer = true, BlocksEnemies = true, Tag = "bridge_rail_T"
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
            if (stageId == "M02") return BuildM02PlumForestFair();
            if (stageId == "M03") return BuildM03Courtyard();
            return BuildM01LanternStreet();
        }

        // =========================================================================
        // M01: 花灯街 — Moonlit Ancient City with 3D Brick Walls, Watchtowers,
        //           Stone Arched Canal Bridges, Tavern Streetfronts & Paifangs
        // =========================================================================
        private static MapLayout BuildM01LanternStreet()
        {
            var m = new MapLayout("M01");

            // 1. Thick 3D city perimeter walls (44m square diorama enclosed by vermilion-brick battlements)
            m.AddWallSegment(-2100f, 2100f, 2100f, 2100f, 245f, 95f, WallStyle.CityRedWall, true, true, "city_wall_N");
            m.AddWallSegment(-2100f, -2100f, 2100f, -2100f, 245f, 95f, WallStyle.CityRedWall, true, true, "city_wall_S");
            m.AddWallSegment(-2100f, -2060f, -2100f, 2060f, 245f, 95f, WallStyle.CityRedWall, false, false, "city_wall_W");
            m.AddWallSegment(2100f, -2060f, 2100f, 2060f, 245f, 95f, WallStyle.CityRedWall, false, false, "city_wall_E");

            // 4 corner city watchtowers anchoring the walls
            m.AddSolidProp(new MapPropDef { X = -1940f, Y = 1940f, Scale = 1.06f, SpritePath = "Art/Stage/city_watchtower", SortOrder = 7, GlowRadius = 4.6f }, 125f, 105f, "tower_NW");
            m.AddSolidProp(new MapPropDef { X = 1940f, Y = 1940f, Scale = 1.06f, FlipX = true, SpritePath = "Art/Stage/city_watchtower", SortOrder = 7, GlowRadius = 4.6f }, 125f, 105f, "tower_NE");
            m.AddSolidProp(new MapPropDef { X = -1940f, Y = -1920f, Scale = 1.02f, SpritePath = "Art/Stage/city_watchtower", SortOrder = 9, GlowRadius = 4.4f }, 125f, 105f, "tower_SW");
            m.AddSolidProp(new MapPropDef { X = 1940f, Y = -1920f, Scale = 1.02f, FlipX = true, SpritePath = "Art/Stage/city_watchtower", SortOrder = 9, GlowRadius = 4.4f }, 125f, 105f, "tower_SE");

            // 2. Ground Paving: Cross avenues, plaza medallion, bridge approaches & flowerbeds
            m.AddGroundPatch(0f, -490f, 380f, 3060f, GroundPatchKind.RoadStone);
            m.AddGroundPatch(0f, 1750f, 380f, 580f, GroundPatchKind.RoadStone);
            m.AddGroundPatch(0f, 0f, 4080f, 360f, GroundPatchKind.RoadStone);
            m.AddGroundPatch(-920f, 760f, 320f, 640f, GroundPatchKind.RoadStone);
            m.AddGroundPatch(920f, 760f, 320f, 640f, GroundPatchKind.RoadStone);
            m.AddGroundPatch(-920f, 1740f, 320f, 560f, GroundPatchKind.RoadStone);
            m.AddGroundPatch(920f, 1740f, 320f, 560f, GroundPatchKind.RoadStone);
            m.AddGroundPatch(0f, -1120f, 3600f, 270f, GroundPatchKind.RoadStone);
            m.AddGroundPatch(0f, 1740f, 3400f, 250f, GroundPatchKind.RoadStone);
            m.AddGroundPatch(0f, 0f, 760f, 760f, GroundPatchKind.PlazaMedallion, 0f, 2);

            // Stone foundations under major halls & taverns
            m.AddGroundPatch(0f, 1800f, 480f, 280f, GroundPatchKind.Foundation, 0f, 1);
            m.AddGroundPatch(-1500f, 1770f, 440f, 260f, GroundPatchKind.Foundation, 0f, 1);
            m.AddGroundPatch(1500f, 1770f, 440f, 260f, GroundPatchKind.Foundation, 0f, 1);
            m.AddGroundPatch(-1600f, 600f, 440f, 260f, GroundPatchKind.Foundation, 0f, 1);
            m.AddGroundPatch(1600f, 600f, 440f, 260f, GroundPatchKind.Foundation, 0f, 1);
            m.AddGroundPatch(-1540f, -1580f, 440f, 260f, GroundPatchKind.Foundation, 0f, 1);
            m.AddGroundPatch(1540f, -1580f, 440f, 260f, GroundPatchKind.Foundation, 0f, 1);

            // Corner flowerbeds around the central plaza
            m.AddGroundPatch(-460f, 340f, 210f, 130f, GroundPatchKind.FlowerBed, 0f, 2);
            m.AddGroundPatch(460f, 340f, 210f, 130f, GroundPatchKind.FlowerBed, 0f, 2);
            m.AddGroundPatch(-460f, -340f, 210f, 130f, GroundPatchKind.FlowerBed, 0f, 2);
            m.AddGroundPatch(460f, -340f, 210f, 130f, GroundPatchKind.FlowerBed, 0f, 2);

            // 3. Northern Moonlit Canal + 2 x 3D Stone Arched Bridges
            m.AddHorizontalWaterWithBridges(-2050f, 2050f, 1060f, 1460f, new[] { -920f, 920f }, 380f, "Art/Stage/bridge_stone", false, 0.055f, 0.006f);
            float[] lotusXs = { -1740f, -1420f, -380f, 40f, 390f, 1460f, 1760f };
            for (int i = 0; i < lotusXs.Length; i++)
                m.AddVisualProp(new MapPropDef { X = lotusXs[i], Y = 1240f + (i % 2 == 0 ? 55f : -55f), Scale = 0.56f, SpritePath = "Art/Stage/lotus_cluster", SortOrder = 3 });
            float[] riverLans = { -1560f, -440f, 20f, 480f, 1580f };
            for (int i = 0; i < riverLans.Length; i++)
                m.AddWaterLantern(riverLans[i], 1260f + (i % 2 == 0 ? -70f : 70f), i * 1.3f, 1.0f);

            // 4. Passable Paifang Archways + Stone Guardian Lions + Lantern Arches
            m.AddGateProp(new MapPropDef { X = 0f, Y = 580f, Scale = 1.18f, SpritePath = "Art/Stage/prop_03", SortOrder = 11, GlowRadius = 4.6f }, 280f, 155f, 42f, "paifang_N");
            m.AddGateProp(new MapPropDef { X = 0f, Y = -580f, Scale = 1.18f, SpritePath = "Art/Stage/prop_03", SortOrder = 11, GlowRadius = 4.6f }, 280f, 155f, 42f, "paifang_S");
            m.AddGateProp(new MapPropDef { X = -920f, Y = 870f, Scale = 1.02f, SpritePath = "Art/Stage/prop_03", SortOrder = 10, GlowRadius = 4.0f }, 240f, 145f, 38f, "bridge_gate_W");
            m.AddGateProp(new MapPropDef { X = 920f, Y = 870f, Scale = 1.02f, SpritePath = "Art/Stage/prop_03", SortOrder = 10, GlowRadius = 4.0f }, 240f, 145f, 38f, "bridge_gate_E");

            // Guardian lions flanking the two main street Paifangs
            m.AddSolidProp(new MapPropDef { X = -310f, Y = 515f, Scale = 0.62f, SpritePath = "Art/Stage/city_stone_lion", SortOrder = 10 }, 36f, 30f, "lion");
            m.AddSolidProp(new MapPropDef { X = 310f, Y = 515f, Scale = 0.62f, FlipX = true, SpritePath = "Art/Stage/city_stone_lion", SortOrder = 10 }, 36f, 30f, "lion");
            m.AddSolidProp(new MapPropDef { X = -310f, Y = -515f, Scale = 0.62f, SpritePath = "Art/Stage/city_stone_lion", SortOrder = 10 }, 36f, 30f, "lion");
            m.AddSolidProp(new MapPropDef { X = 310f, Y = -515f, Scale = 0.62f, FlipX = true, SpritePath = "Art/Stage/city_stone_lion", SortOrder = 10 }, 36f, 30f, "lion");

            // Ornate glowing lantern arches flanking the east/west plazas
            m.AddSolidProp(new MapPropDef { X = -580f, Y = 330f, Scale = 0.68f, SpritePath = "Art/Stage/city_lantern_arch", SortOrder = 10, GlowRadius = 4.2f }, 48f, 28f, "lantern_arch");
            m.AddSolidProp(new MapPropDef { X = 580f, Y = 330f, Scale = 0.68f, FlipX = true, SpritePath = "Art/Stage/city_lantern_arch", SortOrder = 10, GlowRadius = 4.2f }, 48f, 28f, "lantern_arch");
            m.AddSolidProp(new MapPropDef { X = -580f, Y = -330f, Scale = 0.68f, SpritePath = "Art/Stage/city_lantern_arch", SortOrder = 10, GlowRadius = 4.2f }, 48f, 28f, "lantern_arch");
            m.AddSolidProp(new MapPropDef { X = 580f, Y = -330f, Scale = 0.68f, FlipX = true, SpritePath = "Art/Stage/city_lantern_arch", SortOrder = 10, GlowRadius = 4.2f }, 48f, 28f, "lantern_arch");

            // 5. Authentic Streetfront Architecture: Taverns, Pagoda, Drum Pavilion, Houses & Stalls
            m.AddSolidProp(new MapPropDef { X = 0f, Y = 1790f, Scale = 1.06f, SpritePath = "Art/Stage/prop_02", SortOrder = 7, GlowRadius = 4.6f }, 140f, 88f, "north_pagoda");
            m.AddSolidProp(new MapPropDef { X = -1500f, Y = 1760f, Scale = 0.94f, SpritePath = "Art/Stage/city_shop_tavern", SortOrder = 7, GlowRadius = 4.2f }, 135f, 85f, "tavern_NW");
            m.AddSolidProp(new MapPropDef { X = 1500f, Y = 1760f, Scale = 0.94f, FlipX = true, SpritePath = "Art/Stage/city_shop_tavern", SortOrder = 7, GlowRadius = 4.2f }, 135f, 85f, "tavern_NE");
            m.AddSolidProp(new MapPropDef { X = -470f, Y = 1760f, Scale = 0.90f, SpritePath = "Art/Stage/drum_pavilion", SortOrder = 7, GlowRadius = 4.0f }, 105f, 72f, "drum_N");
            m.AddSolidProp(new MapPropDef { X = 470f, Y = 1750f, Scale = 0.90f, SpritePath = "Art/Stage/prop_04", SortOrder = 7, GlowRadius = 3.8f }, 110f, 65f, "stall_N");

            // Mid-city East/West shopfronts framing the E-W avenue
            m.AddSolidProp(new MapPropDef { X = -1600f, Y = 590f, Scale = 0.94f, SpritePath = "Art/Stage/city_shop_tavern", SortOrder = 8, GlowRadius = 4.2f }, 135f, 82f, "tavern_W");
            m.AddSolidProp(new MapPropDef { X = 1600f, Y = 590f, Scale = 0.94f, FlipX = true, SpritePath = "Art/Stage/city_shop_tavern", SortOrder = 8, GlowRadius = 4.2f }, 135f, 82f, "tavern_E");
            m.AddSolidProp(new MapPropDef { X = -1600f, Y = -620f, Scale = 0.94f, SpritePath = "Art/Stage/prop_01", SortOrder = 8, GlowRadius = 3.8f }, 130f, 80f, "house_W");
            m.AddSolidProp(new MapPropDef { X = 1600f, Y = -620f, Scale = 0.94f, FlipX = true, SpritePath = "Art/Stage/prop_01", SortOrder = 8, GlowRadius = 3.8f }, 130f, 80f, "house_E");

            // Southern Lantern Avenue Taverns & Stalls
            m.AddSolidProp(new MapPropDef { X = -1540f, Y = -1580f, Scale = 0.92f, SpritePath = "Art/Stage/city_shop_tavern", SortOrder = 8, GlowRadius = 4.2f }, 135f, 82f, "tavern_SW");
            m.AddSolidProp(new MapPropDef { X = 1540f, Y = -1580f, Scale = 0.92f, FlipX = true, SpritePath = "Art/Stage/city_shop_tavern", SortOrder = 8, GlowRadius = 4.2f }, 135f, 82f, "tavern_SE");
            m.AddSolidProp(new MapPropDef { X = -760f, Y = -1580f, Scale = 1.04f, SpritePath = "Art/Stage/prop_02", SortOrder = 8, GlowRadius = 4.2f }, 130f, 82f, "pagoda_SW");
            m.AddSolidProp(new MapPropDef { X = 760f, Y = -1580f, Scale = 0.98f, SpritePath = "Art/Stage/drum_pavilion", SortOrder = 8, GlowRadius = 4.0f }, 110f, 74f, "drum_SE");
            m.AddSolidProp(new MapPropDef { X = -470f, Y = -1560f, Scale = 0.94f, SpritePath = "Art/Stage/prop_04", SortOrder = 8, GlowRadius = 3.6f }, 105f, 62f, "stall_S1");
            m.AddSolidProp(new MapPropDef { X = 470f, Y = -1560f, Scale = 0.94f, FlipX = true, SpritePath = "Art/Stage/prop_04", SortOrder = 8, GlowRadius = 3.6f }, 105f, 62f, "stall_S2");

            // Street Lanterns lining the central promenade & canal quay
            foreach (float ly in new[] { -1280f, -860f, -310f, 310f, 860f })
            {
                m.AddSolidProp(new MapPropDef { X = -290f, Y = ly, Scale = 0.76f, SpritePath = "Art/Stage/nature_03", SortOrder = 10, GlowRadius = 3.0f }, 24f, 24f, "lantern");
                m.AddSolidProp(new MapPropDef { X = 290f, Y = ly, Scale = 0.76f, FlipX = true, SpritePath = "Art/Stage/nature_03", SortOrder = 10, GlowRadius = 3.0f }, 24f, 24f, "lantern");
            }
            // Side market lamps
            foreach (float lx in new[] { -1350f, -920f, 920f, 1350f })
            {
                m.AddSolidProp(new MapPropDef { X = lx, Y = -290f, Scale = 0.72f, SpritePath = "Art/Stage/nature_03", SortOrder = 9, GlowRadius = 2.8f }, 24f, 24f, "side_lamp");
                m.AddSolidProp(new MapPropDef { X = lx, Y = 290f, Scale = 0.72f, FlipX = true, SpritePath = "Art/Stage/nature_03", SortOrder = 9, GlowRadius = 2.8f }, 24f, 24f, "side_lamp");
            }

            // Ornamental trees, bushes & flowerpots softening urban stone
            float[,] trees = {
                { -1520f, 920f }, { -420f, 920f }, { 420f, 920f }, { 1520f, 920f },
                { -1040f, -580f }, { 1040f, -580f }, { -1140f, -1580f }, { 1140f, -1580f },
                { -1160f, 1740f }, { 1160f, 1740f },
            };
            for (int i = 0; i < trees.GetLength(0); i++)
            {
                string tr = i % 2 == 0 ? "Art/Stage/nature_02" : "Art/Stage/nature_01";
                m.AddSolidProp(new MapPropDef { X = trees[i, 0], Y = trees[i, 1], Scale = 0.96f, YawDeg = (i % 2 == 0 ? 16f : -16f), SpritePath = tr, IsSlottedCross = true, SortOrder = 9 }, 42f, 42f, "tree");
            }

            float[,] shrubs = {
                { -460f, 340f }, { 460f, 340f }, { -460f, -340f }, { 460f, -340f },
                { -1290f, 520f }, { 1290f, 520f }, { -1290f, -520f }, { 1290f, -520f },
            };
            for (int i = 0; i < shrubs.GetLength(0); i++)
                m.AddVisualProp(new MapPropDef { X = shrubs[i, 0], Y = shrubs[i, 1], Scale = 0.56f, SpritePath = i < 4 ? "Art/Stage/courtyard_flowerpot" : "Art/Stage/nature_04", SortOrder = 8, FlipX = i % 2 == 1 });

            return m;
        }

        // =========================================================================
        // M02: 梅林野集 — Countryside Plum-Forest Fair (Plan A: NO city walls!)
        //           Thatched Cottages, Winding Pebble Paths, Pine/Bamboo Groves,
        //           Mossy Rock Mounds, Forest Stream & Red-Timber Arched Bridges
        // =========================================================================
        private static MapLayout BuildM02PlumForestFair()
        {
            var m = new MapLayout("M02");

            // 1. Soft rustic low timber fences (intermittent, NOT rigid brick city walls!)
            m.AddWallSegment(-1900f, 1980f, -860f, 1980f, 82f, 34f, WallStyle.TimberFence, true, true, "fence_NW");
            m.AddWallSegment(860f, 1980f, 1900f, 1980f, 82f, 34f, WallStyle.TimberFence, true, true, "fence_NE");
            m.AddWallSegment(-1980f, -920f, -1980f, 820f, 82f, 34f, WallStyle.TimberFence, true, true, "fence_W");
            m.AddWallSegment(1980f, -920f, 1980f, 820f, 82f, 34f, WallStyle.TimberFence, true, true, "fence_E");

            // 2. Winding Cobblestone Pebble Paths linking cottages, central fair, drum pavilion & bridges
            m.AddGroundPatch(0f, 760f, 260f, 1620f, GroundPatchKind.PathPebble);
            m.AddGroundPatch(0f, 0f, 680f, 620f, GroundPatchKind.PathPebble, 0f, 1);
            m.AddGroundPatch(-680f, 440f, 920f, 210f, GroundPatchKind.PathPebble, -24f, 1);
            m.AddGroundPatch(680f, 440f, 920f, 210f, GroundPatchKind.PathPebble, 24f, 1);
            m.AddGroundPatch(-920f, -120f, 1180f, 210f, GroundPatchKind.PathPebble, 10f, 1);
            m.AddGroundPatch(920f, -120f, 1180f, 210f, GroundPatchKind.PathPebble, -10f, 1);
            m.AddGroundPatch(-460f, -520f, 240f, 1100f, GroundPatchKind.PathPebble, -34f, 1);
            m.AddGroundPatch(460f, -520f, 240f, 1100f, GroundPatchKind.PathPebble, 34f, 1);
            m.AddGroundPatch(-860f, -1620f, 250f, 460f, GroundPatchKind.PathPebble, 0f, 1);
            m.AddGroundPatch(860f, -1620f, 250f, 460f, GroundPatchKind.PathPebble, 0f, 1);
            m.AddGroundPatch(0f, -1720f, 1980f, 240f, GroundPatchKind.PathPebble, 0f, 1);
            m.AddGroundPatch(0f, 1620f, 440f, 300f, GroundPatchKind.Foundation, 0f, 2);

            // Natural mossy dirt/pebble patches around cottages
            m.AddGroundPatch(-1200f, 940f, 520f, 360f, GroundPatchKind.PathPebble, 0f, 1);
            m.AddGroundPatch(1200f, 940f, 520f, 360f, GroundPatchKind.PathPebble, 0f, 1);
            m.AddGroundPatch(-1460f, -240f, 460f, 320f, GroundPatchKind.PathPebble, 0f, 1);
            m.AddGroundPatch(1460f, -240f, 460f, 320f, GroundPatchKind.PathPebble, 0f, 1);

            // 3. Natural Winding Forest Stream (South) with 2 x 3D Red-Timber Arched Bridges
            m.AddHorizontalWaterWithBridges(-2120f, 2120f, -1420f, -1040f, new[] { -860f, 860f }, 360f, "Art/Stage/bridge_wood", true, -0.048f, 0.010f);
            float[] streamLotus = { -1640f, -1340f, -380f, 60f, 420f, 1360f, 1680f };
            for (int i = 0; i < streamLotus.Length; i++)
                m.AddVisualProp(new MapPropDef { X = streamLotus[i], Y = -1230f + (i % 2 == 0 ? 50f : -50f), Scale = 0.56f, SpritePath = "Art/Stage/lotus_cluster", SortOrder = 3 });
            for (int i = 0; i < 6; i++)
                m.AddWaterLantern(-1500f + i * 600f, -1230f + (i % 2 == 0 ? -65f : 65f), i * 1.1f, 0.96f);

            // 4. North Clearing Focal Point: Festive Drum Pavilion & Village Fair Stalls
            m.AddSolidProp(new MapPropDef { X = 0f, Y = 1620f, Scale = 1.12f, SpritePath = "Art/Stage/drum_pavilion", SortOrder = 7, GlowRadius = 4.6f }, 120f, 82f, "drum_pavilion");

            // Cozy village market stalls tucked around the pebble fairground (spacious center combat arena)
            m.AddSolidProp(new MapPropDef { X = -640f, Y = 360f, Scale = 0.98f, SpritePath = "Art/Stage/prop_04", SortOrder = 8, GlowRadius = 3.8f }, 105f, 65f, "stall_1");
            m.AddSolidProp(new MapPropDef { X = 640f, Y = 360f, Scale = 0.98f, FlipX = true, SpritePath = "Art/Stage/prop_04", SortOrder = 8, GlowRadius = 3.8f }, 105f, 65f, "stall_2");
            m.AddSolidProp(new MapPropDef { X = -720f, Y = -560f, Scale = 0.98f, SpritePath = "Art/Stage/prop_04", SortOrder = 8, GlowRadius = 3.8f }, 105f, 65f, "stall_3");
            m.AddSolidProp(new MapPropDef { X = 720f, Y = -560f, Scale = 0.98f, FlipX = true, SpritePath = "Art/Stage/prop_04", SortOrder = 8, GlowRadius = 3.8f }, 105f, 65f, "stall_4");

            // 5. Four Authentic Thatched Cottages + Yard Props (Carts, Rocks, Mushrooms, Stone Lanterns)
            m.AddSolidProp(new MapPropDef { X = -1180f, Y = 940f, Scale = 0.88f, SpritePath = "Art/Stage/wild_thatched_hut", SortOrder = 7, GlowRadius = 4.2f }, 125f, 85f, "hut_NW");
            m.AddSolidProp(new MapPropDef { X = -1540f, Y = 760f, Scale = 0.72f, SpritePath = "Art/Stage/wild_woodpile_cart", SortOrder = 8 }, 54f, 40f, "cart_NW");
            m.AddSolidProp(new MapPropDef { X = 1180f, Y = 940f, Scale = 0.88f, FlipX = true, SpritePath = "Art/Stage/wild_thatched_hut", SortOrder = 7, GlowRadius = 4.2f }, 125f, 85f, "hut_NE");
            m.AddSolidProp(new MapPropDef { X = 1540f, Y = 760f, Scale = 0.72f, FlipX = true, SpritePath = "Art/Stage/wild_woodpile_cart", SortOrder = 8 }, 54f, 40f, "cart_NE");
            m.AddSolidProp(new MapPropDef { X = -1460f, Y = -240f, Scale = 0.84f, SpritePath = "Art/Stage/wild_thatched_hut", SortOrder = 8, GlowRadius = 4.0f }, 120f, 82f, "hut_W");
            m.AddSolidProp(new MapPropDef { X = 1460f, Y = -240f, Scale = 0.84f, FlipX = true, SpritePath = "Art/Stage/wild_thatched_hut", SortOrder = 8, GlowRadius = 4.0f }, 120f, 82f, "hut_E");
            m.AddSolidProp(new MapPropDef { X = 1780f, Y = -460f, Scale = 0.70f, SpritePath = "Art/Stage/wild_woodpile_cart", SortOrder = 8 }, 52f, 38f, "cart_E");

            // Rustic wooden yard fences beside huts
            m.AddSolidProp(new MapPropDef { X = -1020f, Y = 680f, Scale = 0.74f, SpritePath = "Art/Stage/prop_06", SortOrder = 8 }, 78f, 22f, "yard_fence");
            m.AddSolidProp(new MapPropDef { X = 1020f, Y = 680f, Scale = 0.74f, FlipX = true, SpritePath = "Art/Stage/prop_06", SortOrder = 8 }, 78f, 22f, "yard_fence");

            // South side tea stall overlooking the plum orchard
            m.AddSolidProp(new MapPropDef { X = 0f, Y = -1720f, Scale = 1.04f, SpritePath = "Art/Stage/prop_04", SortOrder = 8, GlowRadius = 4.2f }, 110f, 65f, "south_tea_stall");

            // 6. Lush Pine / Plum / Bamboo Forest Backdrop & Stream Banks
            float[,] woodland = {
                // North rim behind drum pavilion & cottages
                { -1720f, 1620f }, { -1260f, 1680f }, { -680f, 1740f }, { 680f, 1740f }, { 1260f, 1680f }, { 1720f, 1620f },
                // Mid woodland framing cottage yards
                { -1780f, 1220f }, { -1800f, 360f }, { -1800f, -660f }, { 1780f, 1220f }, { 1800f, 360f }, { 1800f, -660f },
                // Central plum accents (wide combat lane clearance)
                { -540f, 980f }, { 540f, 980f }, { -1160f, -720f }, { 1160f, -720f }, { -220f, -860f }, { 220f, -860f },
                // Southern plum orchard across the wooden bridges
                { -1680f, -1760f }, { -1260f, -1780f }, { -460f, -1760f }, { 460f, -1760f }, { 1260f, -1780f }, { 1680f, -1760f },
            };
            for (int i = 0; i < woodland.GetLength(0); i++)
            {
                string spr;
                bool slotted = true;
                if (i % 3 == 0) spr = "Art/Stage/nature_02"; // red plum blossom
                else if (i % 3 == 1) spr = "Art/Stage/nature_01"; // pine
                else { spr = "Art/Stage/wild_bamboo_grove"; slotted = false; } // bamboo cluster
                m.AddSolidProp(new MapPropDef
                {
                    X = woodland[i, 0], Y = woodland[i, 1],
                    Scale = spr.Contains("bamboo") ? 0.94f : 1.02f,
                    YawDeg = (i % 2 == 0 ? 14f : -14f),
                    SpritePath = spr, IsSlottedCross = slotted, FlipX = i % 2 == 1, SortOrder = 8
                }, 44f, 44f, "forest");
            }

            // Mossy Taihu boulder clusters along natural stream banks & woods
            float[,] rocks = {
                { -1560f, -940f }, { -160f, -960f }, { 260f, -940f }, { 1540f, -960f },
                { -1660f, -1520f }, { 1660f, -1520f }, { -1720f, 180f }, { 1720f, 180f },
            };
            for (int i = 0; i < rocks.GetLength(0); i++)
                m.AddSolidProp(new MapPropDef { X = rocks[i, 0], Y = rocks[i, 1], Scale = 0.68f, FlipX = i % 2 == 1, SpritePath = "Art/Stage/wild_rock_mound", SortOrder = 8 }, 46f, 36f, "rock");

            // Wild mushrooms & shrubs + glowing stone lanterns guiding visitors along pebble paths
            float[,] shrooms = { { -860f, 740f }, { 860f, 740f }, { -1340f, -440f }, { 1340f, -440f }, { -1140f, -1560f }, { 1140f, -1560f }, { -340f, 1460f }, { 340f, 1460f } };
            for (int i = 0; i < shrooms.GetLength(0); i++)
                m.AddVisualProp(new MapPropDef { X = shrooms[i, 0], Y = shrooms[i, 1], Scale = 0.48f, SpritePath = i % 2 == 0 ? "Art/Stage/nature_05" : "Art/Stage/nature_04", SortOrder = 7, FlipX = i % 2 == 1 });

            float[,] lanterns = {
                { -230f, 1260f }, { 230f, 1260f }, { -260f, 240f }, { 260f, 240f },
                { -600f, -880f }, { 600f, -880f }, { -1080f, -880f }, { 1080f, -880f },
                { -600f, -1540f }, { 600f, -1540f },
            };
            for (int i = 0; i < lanterns.GetLength(0); i++)
                m.AddSolidProp(new MapPropDef { X = lanterns[i, 0], Y = lanterns[i, 1], Scale = 0.56f, SpritePath = "Art/Stage/nature_06", SortOrder = 9, GlowRadius = 3.2f }, 22f, 22f, "stone_lantern");

            return m;
        }

        // =========================================================================
        // M03: 团圆小院 — Authentic Siheyuan Courtyard with 3D White-Plaster Walls,
        //           Reunion Feast Table, Well, Spirit Screen, Kumquat Planters,
        //           Wrapped by Flowing Exterior Moat River & 3 x 3D Stone Bridges
        // =========================================================================
        private static MapLayout BuildM03Courtyard()
        {
            var m = new MapLayout("M03");

            // 1. Courtyard Paving & Cross Flagstone Walkways
            m.AddGroundPatch(0f, 60f, 2220f, 1940f, GroundPatchKind.CourtyardTile, 0f, 1);
            m.AddGroundPatch(0f, 60f, 300f, 1920f, GroundPatchKind.RoadStone, 0f, 2);
            m.AddGroundPatch(0f, 0f, 2200f, 280f, GroundPatchKind.RoadStone, 0f, 2);
            // Exterior bridgehead approaches & north garden plaza
            m.AddGroundPatch(0f, -1100f, 320f, 360f, GroundPatchKind.RoadStone, 0f, 1);
            m.AddGroundPatch(0f, -1820f, 320f, 440f, GroundPatchKind.RoadStone, 0f, 1);
            m.AddGroundPatch(-1280f, 0f, 340f, 300f, GroundPatchKind.RoadStone, 0f, 1);
            m.AddGroundPatch(1280f, 0f, 340f, 300f, GroundPatchKind.RoadStone, 0f, 1);
            m.AddGroundPatch(-1980f, 0f, 340f, 300f, GroundPatchKind.RoadStone, 0f, 1);
            m.AddGroundPatch(1980f, 0f, 340f, 300f, GroundPatchKind.RoadStone, 0f, 1);
            m.AddGroundPatch(0f, 1380f, 320f, 760f, GroundPatchKind.RoadStone, 0f, 1);
            m.AddGroundPatch(0f, 1680f, 480f, 340f, GroundPatchKind.Foundation, 0f, 2);
            m.AddGroundPatch(0f, 740f, 480f, 280f, GroundPatchKind.Foundation, 0f, 2);
            m.AddGroundPatch(-760f, 430f, 360f, 240f, GroundPatchKind.Foundation, 0f, 2);
            m.AddGroundPatch(760f, 430f, 360f, 240f, GroundPatchKind.Foundation, 0f, 2);

            // 2. Enclosed 3D Siheyuan White-Plaster Walls with 4 Passable Gate Doorways
            m.AddWallWithDoorway(-1120f, 1040f, 1120f, 1040f, 0f, 350f, 195f, 65f, WallStyle.CourtyardWhiteWall, "cy_wall_N");
            m.AddWallWithDoorway(-1120f, -920f, 1120f, -920f, 0f, 350f, 195f, 65f, WallStyle.CourtyardWhiteWall, "cy_wall_S");
            m.AddWallWithDoorway(-1120f, -920f, -1120f, 1040f, 0f, 330f, 195f, 65f, WallStyle.CourtyardWhiteWall, "cy_wall_W");
            m.AddWallWithDoorway(1120f, -920f, 1120f, 1040f, 0f, 330f, 195f, 65f, WallStyle.CourtyardWhiteWall, "cy_wall_E");

            // Moon Gate Arch Standees crowning South & North courtyard portals
            m.AddGateProp(new MapPropDef { X = 0f, Y = 1040f, Scale = 1.08f, SpritePath = "Art/Stage/prop_05", SortOrder = 10, GlowRadius = 3.8f }, 260f, 165f, 34f, "moongate_N");
            m.AddGateProp(new MapPropDef { X = 0f, Y = -920f, Scale = 1.08f, SpritePath = "Art/Stage/prop_05", SortOrder = 11, GlowRadius = 4.0f }, 260f, 165f, 34f, "moongate_S");

            // 3. Exterior Wrapping Moat River + 3 x 3D Stone Arched Bridges
            m.AddVerticalWaterWithBridge(-1820f, -1440f, -1620f, 1680f, 0f, 360f, "Art/Stage/bridge_stone", false, 0.008f, -0.052f);
            m.AddVerticalWaterWithBridge(1440f, 1820f, -1620f, 1680f, 0f, 360f, "Art/Stage/bridge_stone", false, -0.008f, -0.052f);
            m.AddHorizontalWaterWithBridges(-1440f, 1440f, -1620f, -1240f, new[] { 0f }, 360f, "Art/Stage/bridge_stone", false, 0.052f, 0.006f);

            // Lotus clusters & floating river lanterns decorating the moat on all 3 sides
            foreach (float ly in new[] { -1020f, -520f, 560f, 1140f })
            {
                m.AddVisualProp(new MapPropDef { X = -1630f, Y = ly, Scale = 0.54f, SpritePath = "Art/Stage/lotus_cluster", SortOrder = 3 });
                m.AddVisualProp(new MapPropDef { X = 1630f, Y = ly, Scale = 0.54f, FlipX = true, SpritePath = "Art/Stage/lotus_cluster", SortOrder = 3 });
            }
            foreach (float lx in new[] { -980f, -480f, 480f, 980f })
                m.AddVisualProp(new MapPropDef { X = lx, Y = -1430f, Scale = 0.54f, SpritePath = "Art/Stage/lotus_cluster", SortOrder = 3 });
            m.AddWaterLantern(-1630f, -760f, 0.3f, 0.96f);
            m.AddWaterLantern(-1630f, 820f, 1.7f, 0.96f);
            m.AddWaterLantern(1630f, -760f, 2.5f, 0.96f);
            m.AddWaterLantern(1630f, 820f, 3.8f, 0.96f);
            m.AddWaterLantern(-720f, -1430f, 1.1f, 1.0f);
            m.AddWaterLantern(720f, -1430f, 4.4f, 1.0f);

            // 4. Inner Courtyard Heart: Main Hall, Wings, Reunion Hotpot Table, Well, Spirit Screen & Kumquats
            m.AddSolidProp(new MapPropDef { X = 0f, Y = 740f, Scale = 1.08f, SpritePath = "Art/Stage/prop_02", SortOrder = 7, GlowRadius = 4.6f }, 135f, 82f, "main_hall");
            m.AddSolidProp(new MapPropDef { X = -760f, Y = 430f, Scale = 1.00f, SpritePath = "Art/Stage/prop_01", SortOrder = 8, GlowRadius = 3.8f }, 120f, 75f, "west_wing");
            m.AddSolidProp(new MapPropDef { X = 760f, Y = 430f, Scale = 1.00f, FlipX = true, SpritePath = "Art/Stage/prop_01", SortOrder = 8, GlowRadius = 3.8f }, 120f, 75f, "east_wing");

            // Centerpiece round red reunion feast table (leaves player spawn (0,0) spacious & inviting!)
            m.AddSolidProp(new MapPropDef { X = 0f, Y = 290f, Scale = 0.44f, SpritePath = "Art/Stage/courtyard_table", SortOrder = 9, GlowRadius = 4.2f }, 78f, 62f, "feast_table");
            // Traditional Spirit Screen Wall inside the South Moon Gate
            m.AddSolidProp(new MapPropDef { X = 0f, Y = -610f, Scale = 0.56f, SpritePath = "Art/Stage/courtyard_screen", SortOrder = 10, GlowRadius = 3.4f }, 105f, 36f, "spirit_screen");
            // Courtyard grey-brick water well
            m.AddSolidProp(new MapPropDef { X = -580f, Y = -280f, Scale = 0.48f, SpritePath = "Art/Stage/courtyard_well", SortOrder = 9 }, 66f, 52f, "well");
            // Blue-and-white porcelain golden kumquat planters flanking Main Hall & South Gate
            m.AddSolidProp(new MapPropDef { X = -330f, Y = 580f, Scale = 0.62f, SpritePath = "Art/Stage/courtyard_flowerpot", SortOrder = 9 }, 30f, 26f, "kumquat");
            m.AddSolidProp(new MapPropDef { X = 330f, Y = 580f, Scale = 0.62f, FlipX = true, SpritePath = "Art/Stage/courtyard_flowerpot", SortOrder = 9 }, 30f, 26f, "kumquat");
            m.AddSolidProp(new MapPropDef { X = 560f, Y = -280f, Scale = 0.66f, SpritePath = "Art/Stage/courtyard_flowerpot", SortOrder = 9 }, 32f, 28f, "kumquat");
            m.AddSolidProp(new MapPropDef { X = -310f, Y = -730f, Scale = 0.56f, SpritePath = "Art/Stage/courtyard_flowerpot", SortOrder = 9 }, 28f, 24f, "kumquat");
            m.AddSolidProp(new MapPropDef { X = 310f, Y = -730f, Scale = 0.56f, FlipX = true, SpritePath = "Art/Stage/courtyard_flowerpot", SortOrder = 9 }, 28f, 24f, "kumquat");

            // Red plum blossom trees inside courtyard corners
            m.AddSolidProp(new MapPropDef { X = -840f, Y = -580f, Scale = 0.96f, YawDeg = 14f, SpritePath = "Art/Stage/nature_02", IsSlottedCross = true, SortOrder = 9 }, 42f, 42f, "plum_SW");
            m.AddSolidProp(new MapPropDef { X = 840f, Y = -580f, Scale = 0.96f, YawDeg = -14f, SpritePath = "Art/Stage/nature_02", IsSlottedCross = true, SortOrder = 9 }, 42f, 42f, "plum_SE");
            m.AddSolidProp(new MapPropDef { X = -860f, Y = 820f, Scale = 0.92f, YawDeg = 12f, SpritePath = "Art/Stage/nature_02", IsSlottedCross = true, SortOrder = 8 }, 40f, 40f, "plum_NW");
            m.AddSolidProp(new MapPropDef { X = 860f, Y = 820f, Scale = 0.92f, YawDeg = -12f, SpritePath = "Art/Stage/nature_02", IsSlottedCross = true, SortOrder = 8 }, 40f, 40f, "plum_NE");

            // 5. Outer Garden: North Drum Pavilion, Plum/Bamboo Groves & Riverside Lanterns
            m.AddSolidProp(new MapPropDef { X = 0f, Y = 1680f, Scale = 1.12f, SpritePath = "Art/Stage/drum_pavilion", SortOrder = 7, GlowRadius = 4.6f }, 120f, 82f, "north_garden_pavilion");

            float[,] outerTrees = {
                { -1040f, 1620f }, { -560f, 1740f }, { 560f, 1740f }, { 1040f, 1620f },
                { -1980f, 1200f }, { -1980f, 560f }, { -1980f, -640f }, { -1980f, -1380f },
                { 1980f, 1200f }, { 1980f, 560f }, { 1980f, -640f }, { 1980f, -1380f },
                { -960f, -1860f }, { -480f, -1860f }, { 480f, -1860f }, { 960f, -1860f },
            };
            for (int i = 0; i < outerTrees.GetLength(0); i++)
            {
                bool bamboo = (i % 3 == 1);
                string spr = bamboo ? "Art/Stage/wild_bamboo_grove" : (i % 2 == 0 ? "Art/Stage/nature_02" : "Art/Stage/nature_01");
                m.AddSolidProp(new MapPropDef { X = outerTrees[i, 0], Y = outerTrees[i, 1], Scale = bamboo ? 0.92f : 0.96f, YawDeg = (i % 2 == 0 ? 14f : -14f), SpritePath = spr, IsSlottedCross = !bamboo, SortOrder = 8 }, 42f, 42f, "outer_tree");
            }

            // Warm stone lanterns guiding courtyard paths and exterior bridgeheads
            float[,] stoneLanterns = {
                { -260f, 180f }, { 260f, 180f }, { -260f, -340f }, { 260f, -340f },
                { -260f, -1120f }, { 260f, -1120f }, { -260f, -1720f }, { 260f, -1720f },
                { -1280f, 220f }, { -1280f, -220f }, { 1280f, 220f }, { 1280f, -220f },
                { -260f, 1280f }, { 260f, 1280f },
            };
            for (int i = 0; i < stoneLanterns.GetLength(0); i++)
                m.AddSolidProp(new MapPropDef { X = stoneLanterns[i, 0], Y = stoneLanterns[i, 1], Scale = 0.56f, SpritePath = "Art/Stage/nature_06", SortOrder = 9, GlowRadius = 3.2f }, 22f, 22f, "stone_lantern");

            return m;
        }
    }
}
