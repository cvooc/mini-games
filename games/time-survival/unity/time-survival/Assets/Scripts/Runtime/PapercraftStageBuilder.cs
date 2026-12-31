using System;
using System.Collections.Generic;
using TimeSurvival.Core;
using UnityEngine;
using UnityEngine.Rendering;

namespace TimeSurvival.Runtime
{
    /// <summary>
    /// Procedural 3D papercraft diorama geometry builder for all three scenes (M01, M02, M03):
    /// - Thick 3D origami walls with stone plinths, pitched overhanging tiled eaves, pillars & crenelations
    /// - 10-segment curved 3D arched bridges with flush ramps, side skirts, curved railings & glowing finials
    /// - Stylized dual-layer flowing water using TimeSurvival/StylizedWater with uv2 shore distance foam & shimmer
    /// - Floating bobbing river lanterns & grounded watercolor paving patches
    /// Zero GameObject.CreatePrimitive calls and zero physics colliders (100% WebGL stripped-physics safe).
    /// </summary>
    public sealed class PapercraftStageBuilder
    {
        private const float WorldScale = 1f / GameCatalog.SimUnitsPerMeter;

        private readonly Material _baseGroundMat;
        private readonly Material _unlitSpriteMat;
        private readonly Sprite _glowSprite;
        private readonly Sprite _circleSprite;

        private Material _waterMat;
        private Material _wallRedMat;
        private Material _wallWhiteMat;
        private Material _roofTileMat;
        private Material _plinthMat;
        private Material _timberMat;
        private Material _bridgeStoneDeckMat;
        private Material _bridgeWoodDeckMat;
        private Material _bridgeRedRailMat;
        private Material _bridgeStoneRailMat;
        private Material _lanternGlowMat;
        private Material _lanternBodyMat;
        private Material _shadowUnderBridgeMat;

        private readonly Dictionary<GroundPatchKind, Material> _patchMats = new Dictionary<GroundPatchKind, Material>();
        private readonly List<Texture2D> _ownedTextures = new List<Texture2D>();
        private readonly List<Material> _ownedMaterials = new List<Material>();
        private readonly List<Mesh> _ownedMeshes = new List<Mesh>();

        private struct FloatingLanternRef
        {
            public Transform Tr;
            public Vector3 BasePos;
            public float Phase;
        }

        private readonly List<FloatingLanternRef> _floatingLanterns = new List<FloatingLanternRef>();
        private Mesh _unitCubeMesh;
        private Mesh _lanternOrbMesh;
        private readonly List<Material> _stageWaterMats = new List<Material>();

        public PapercraftStageBuilder(Material baseGroundMat, Material unlitSpriteMat, Sprite glowSprite, Sprite circleSprite)
        {
            _baseGroundMat = baseGroundMat;
            _unlitSpriteMat = unlitSpriteMat;
            _glowSprite = glowSprite;
            _circleSprite = circleSprite;
            InitSharedAssets();
        }

        private void InitSharedAssets()
        {
            _unitCubeMesh = CreateUnitCubeMesh();
            _ownedMeshes.Add(_unitCubeMesh);
            _lanternOrbMesh = CreateOctaOrbMesh(0.14f);
            _ownedMeshes.Add(_lanternOrbMesh);

            Shader litShader = Shader.Find("Standard") ?? Shader.Find("Diffuse");
            Shader alphaCutShader = Shader.Find("Unlit/Transparent") ?? _unlitSpriteMat.shader;
            Shader alphaLitShader = Shader.Find("Standard") ?? litShader;

            // Load persisted StylizedWater material (ensures WebGL includes TimeSurvival/StylizedWater shader)
            var resWaterMat = Resources.Load<Material>("Materials/StylizedWater");
            if (resWaterMat != null)
            {
                _waterMat = new Material(resWaterMat);
            }
            else
            {
                var wsh = Shader.Find("TimeSurvival/StylizedWater") ?? Shader.Find("Unlit/Texture") ?? alphaCutShader;
                _waterMat = new Material(wsh);
                var wtex = Resources.Load<Texture2D>("Art/Stage/water_tile");
                if (wtex != null)
                {
                    wtex.wrapMode = TextureWrapMode.Repeat;
                    _waterMat.mainTexture = wtex;
                }
            }
            _ownedMaterials.Add(_waterMat);

            _wallRedMat = MakeMatteLitMaterial(litShader, MakeWallTexture(true), Color.white);
            _wallWhiteMat = MakeMatteLitMaterial(litShader, MakeWallTexture(false), Color.white);
            _roofTileMat = MakeMatteLitMaterial(litShader, MakeRoofTileTexture(), Color.white);
            _plinthMat = MakeMatteLitMaterial(litShader, MakeStoneTexture(new Color(0.46f, 0.45f, 0.43f), new Color(0.32f, 0.31f, 0.30f), 128, 64), Color.white);
            _timberMat = MakeMatteLitMaterial(litShader, MakeWoodTexture(new Color(0.48f, 0.29f, 0.17f), new Color(0.32f, 0.18f, 0.10f)), Color.white);
            _bridgeStoneDeckMat = MakeMatteLitMaterial(litShader, MakeFlagstoneTexture(new Color(0.68f, 0.65f, 0.59f), new Color(0.44f, 0.42f, 0.38f), 128, 256, 8, 3), Color.white);
            _bridgeWoodDeckMat = MakeMatteLitMaterial(litShader, MakeWoodTexture(new Color(0.62f, 0.34f, 0.19f), new Color(0.38f, 0.20f, 0.11f)), Color.white);
            _bridgeRedRailMat = MakeMatteLitMaterial(litShader, MakeWoodTexture(new Color(0.76f, 0.20f, 0.16f), new Color(0.50f, 0.11f, 0.09f)), Color.white);
            _bridgeStoneRailMat = MakeMatteLitMaterial(litShader, MakeStoneTexture(new Color(0.84f, 0.80f, 0.72f), new Color(0.58f, 0.55f, 0.49f), 128, 64), Color.white);

            Shader unlitCol = Shader.Find("Unlit/Color") ?? _unlitSpriteMat.shader;
            _lanternGlowMat = new Material(unlitCol) { color = new Color(1.00f, 0.82f, 0.38f, 1f) };
            _lanternBodyMat = new Material(unlitCol) { color = new Color(0.96f, 0.32f, 0.18f, 1f) };
            _shadowUnderBridgeMat = new Material(alphaCutShader) { color = new Color(0.03f, 0.07f, 0.14f, 0.48f) };
            _ownedMaterials.Add(_lanternGlowMat);
            _ownedMaterials.Add(_lanternBodyMat);
            _ownedMaterials.Add(_shadowUnderBridgeMat);

            // Ground paving patch materials
            _patchMats[GroundPatchKind.RoadStone] = MakeMatteLitMaterial(litShader, MakeFlagstoneTexture(new Color(0.54f, 0.56f, 0.60f), new Color(0.33f, 0.35f, 0.39f), 256, 256, 6, 4), Color.white);
            _patchMats[GroundPatchKind.CourtyardTile] = MakeMatteLitMaterial(litShader, MakeFlagstoneTexture(new Color(0.60f, 0.59f, 0.55f), new Color(0.38f, 0.37f, 0.35f), 256, 256, 8, 8), Color.white);
            _patchMats[GroundPatchKind.Foundation] = MakeMatteLitMaterial(litShader, MakeStoneTexture(new Color(0.66f, 0.63f, 0.57f), new Color(0.42f, 0.40f, 0.36f), 128, 128), Color.white);
            _patchMats[GroundPatchKind.FlowerBed] = MakeMatteLitMaterial(litShader, MakeFlowerBedTexture(), Color.white);
            _patchMats[GroundPatchKind.RiverBank] = MakeMatteLitMaterial(litShader, MakeRiverBankTexture(), Color.white);
            _patchMats[GroundPatchKind.PathPebble] = MakeTransparentTextureMaterial(alphaCutShader, MakePebblePathTexture());
            _patchMats[GroundPatchKind.PlazaMedallion] = MakeTransparentTextureMaterial(alphaCutShader, MakePlazaMedallionTexture());
            _ = alphaLitShader;
        }

        public void Build(Transform root, MapLayout layout, string stageId, Color stageGlowColor)
        {
            ClearTransientMeshes();
            _floatingLanterns.Clear();
            _stageWaterMats.Clear();

            if (root == null || layout == null) return;

            BuildGroundPatches(root, layout, stageId);
            BuildStylizedWater(root, layout, stageId, stageGlowColor);
            Build3DArchedBridges(root, layout, stageGlowColor);
            Build3DWalls(root, layout);
        }

        public void UpdateDynamicElements(float simTime)
        {
            for (int i = 0; i < _floatingLanterns.Count; i++)
            {
                var fl = _floatingLanterns[i];
                if (fl.Tr == null) continue;
                float bob = Mathf.Sin(simTime * 1.85f + fl.Phase) * 0.032f;
                float driftX = Mathf.Sin(simTime * 0.62f + fl.Phase * 1.3f) * 0.07f;
                float driftZ = Mathf.Cos(simTime * 0.48f + fl.Phase * 0.9f) * 0.05f;
                fl.Tr.localPosition = new Vector3(fl.BasePos.x + driftX, fl.BasePos.y + bob, fl.BasePos.z + driftZ);
                fl.Tr.localRotation = Quaternion.Euler(Mathf.Sin(simTime * 1.4f + fl.Phase) * 4f, simTime * 12f + fl.Phase * 40f, 0f);
            }
        }

        public void ApplyWaterTheme(string stageId)
        {
            Color shallow, deep, foam, shimmer;
            if (stageId == "M02")
            {
                // Forest stream: clear warm jade-teal stream with golden woodland moonlight glints
                shallow = new Color(0.18f, 0.44f, 0.42f, 0.88f);
                deep = new Color(0.07f, 0.22f, 0.24f, 0.95f);
                foam = new Color(0.92f, 0.91f, 0.82f, 0.72f);
                shimmer = new Color(1.00f, 0.86f, 0.56f, 0.58f);
            }
            else if (stageId == "M03")
            {
                // Frosted courtyard moat: luminous pale jade-cyan winter pond
                shallow = new Color(0.20f, 0.50f, 0.56f, 0.88f);
                deep = new Color(0.07f, 0.25f, 0.34f, 0.96f);
                foam = new Color(0.90f, 0.96f, 0.98f, 0.80f);
                shimmer = new Color(0.94f, 0.98f, 1.00f, 0.62f);
            }
            else
            {
                // Moonlit ancient city canal: deep sapphire-teal reflecting warm red-gold lanterns
                shallow = new Color(0.15f, 0.39f, 0.54f, 0.90f);
                deep = new Color(0.05f, 0.16f, 0.32f, 0.97f);
                foam = new Color(0.84f, 0.92f, 0.98f, 0.76f);
                shimmer = new Color(1.00f, 0.82f, 0.44f, 0.68f);
            }

            if (_waterMat != null) ApplyWaterColors(_waterMat, shallow, deep, foam, shimmer);
            for (int i = 0; i < _stageWaterMats.Count; i++)
                if (_stageWaterMats[i] != null) ApplyWaterColors(_stageWaterMats[i], shallow, deep, foam, shimmer);

            // Slightly tint ground patch materials to harmonize with scene time-of-day mood
            Color roadTint = stageId == "M02" ? new Color(1.0f, 0.93f, 0.84f) : (stageId == "M03" ? new Color(0.92f, 0.98f, 0.98f) : new Color(0.90f, 0.94f, 1.00f));
            if (_patchMats.TryGetValue(GroundPatchKind.RoadStone, out var rMat)) rMat.color = roadTint;
            if (_patchMats.TryGetValue(GroundPatchKind.CourtyardTile, out var cMat)) cMat.color = roadTint;
            if (_patchMats.TryGetValue(GroundPatchKind.Foundation, out var fMat)) fMat.color = roadTint;
        }

        private static void ApplyWaterColors(Material mat, Color shallow, Color deep, Color foam, Color shimmer)
        {
            if (mat.HasProperty("_ShallowColor")) mat.SetColor("_ShallowColor", shallow);
            if (mat.HasProperty("_DeepColor")) mat.SetColor("_DeepColor", deep);
            if (mat.HasProperty("_FoamColor")) mat.SetColor("_FoamColor", foam);
            if (mat.HasProperty("_ShimmerColor")) mat.SetColor("_ShimmerColor", shimmer);
        }

        private void BuildGroundPatches(Transform root, MapLayout layout, string stageId)
        {
            var patchRoot = new GameObject("GroundPatches").transform;
            patchRoot.SetParent(root, false);

            for (int i = 0; i < layout.GroundPatches.Count; i++)
            {
                var p = layout.GroundPatches[i];
                float w = Mathf.Max(0.2f, p.Width * WorldScale);
                float l = Mathf.Max(0.2f, p.Length * WorldScale);
                float y = 0.014f + p.SortOrder * 0.005f;

                var go = new GameObject($"Patch_{p.Kind}_{i}");
                go.transform.SetParent(patchRoot, false);
                go.transform.position = new Vector3(p.X * WorldScale, y, p.Y * WorldScale);
                go.transform.rotation = Quaternion.Euler(0f, -p.RotationDeg, 0f);

                bool tileUv = p.Kind == GroundPatchKind.RoadStone || p.Kind == GroundPatchKind.CourtyardTile || p.Kind == GroundPatchKind.Foundation;
                float uScale = tileUv ? Mathf.Max(1f, w / 2.8f) : 1f;
                float vScale = tileUv ? Mathf.Max(1f, l / 2.8f) : 1f;

                var mesh = CreateFlatQuadMesh(w, l, uScale, vScale);
                _ownedMeshes.Add(mesh);
                var mf = go.AddComponent<MeshFilter>();
                mf.sharedMesh = mesh;
                var mr = go.AddComponent<MeshRenderer>();
                mr.sharedMaterial = _patchMats.TryGetValue(p.Kind, out var mat) ? mat : _baseGroundMat;
                mr.shadowCastingMode = ShadowCastingMode.Off;
                mr.receiveShadows = p.Kind != GroundPatchKind.PathPebble && p.Kind != GroundPatchKind.PlazaMedallion;
            }
        }

        private void BuildStylizedWater(Transform root, MapLayout layout, string stageId, Color stageGlowColor)
        {
            var waterRoot = new GameObject("StylizedWater").transform;
            waterRoot.SetParent(root, false);

            for (int i = 0; i < layout.WaterRects.Count; i++)
            {
                var wr = layout.WaterRects[i];
                float wx0 = wr.MinX * WorldScale, wx1 = wr.MaxX * WorldScale;
                float wz0 = wr.MinY * WorldScale, wz1 = wr.MaxY * WorldScale;
                float ww = Mathf.Max(0.5f, wx1 - wx0);
                float wh = Mathf.Max(0.5f, wz1 - wz0);
                bool horizontal = ww >= wh;

                var instMat = new Material(_waterMat);
                if (instMat.HasProperty("_Flow")) instMat.SetVector("_Flow", new Vector4(wr.FlowX, wr.FlowY, 0f, 0f));
                _ownedMaterials.Add(instMat);
                _stageWaterMats.Add(instMat);

                var wGo = new GameObject($"Water_{i}");
                wGo.transform.SetParent(waterRoot, false);
                wGo.transform.position = new Vector3((wx0 + wx1) * 0.5f, 0.032f, (wz0 + wz1) * 0.5f);

                int segX = horizontal ? 16 : 6;
                int segZ = horizontal ? 6 : 16;
                var mesh = CreateWaterGridMesh(ww, wh, segX, segZ);
                _ownedMeshes.Add(mesh);
                var mf = wGo.AddComponent<MeshFilter>();
                mf.sharedMesh = mesh;
                var mr = wGo.AddComponent<MeshRenderer>();
                mr.sharedMaterial = instMat;
                mr.shadowCastingMode = ShadowCastingMode.Off;
                mr.receiveShadows = false;

                // Bank curbs / natural moss-pebble rims framing water rectangle
                float curbH = wr.NaturalBank ? 0.06f : 0.18f;
                float curbW = wr.NaturalBank ? 0.42f : 0.28f;
                Material bankMat = wr.NaturalBank ? _patchMats[GroundPatchKind.RiverBank] : _plinthMat;
                float cx = (wx0 + wx1) * 0.5f;
                float cz = (wz0 + wz1) * 0.5f;

                if (horizontal)
                {
                    AddBox(waterRoot, $"BankN_{i}", new Vector3(cx, curbH * 0.5f, wz1 + curbW * 0.45f), new Vector3(ww + 0.5f, curbH, curbW), bankMat, true, false);
                    AddBox(waterRoot, $"BankS_{i}", new Vector3(cx, curbH * 0.5f, wz0 - curbW * 0.45f), new Vector3(ww + 0.5f, curbH, curbW), bankMat, true, false);
                }
                else
                {
                    AddBox(waterRoot, $"BankW_{i}", new Vector3(wx0 - curbW * 0.45f, curbH * 0.5f, cz), new Vector3(curbW, curbH, wh + 0.5f), bankMat, true, false);
                    AddBox(waterRoot, $"BankE_{i}", new Vector3(wx1 + curbW * 0.45f, curbH * 0.5f, cz), new Vector3(curbW, curbH, wh + 0.5f), bankMat, true, false);
                }
            }

            // Floating glowing paper river lanterns
            for (int i = 0; i < layout.WaterLanterns.Count; i++)
            {
                var wl = layout.WaterLanterns[i];
                var lRoot = new GameObject($"RiverLantern_{i}").transform;
                lRoot.SetParent(waterRoot, false);
                Vector3 basePos = new Vector3(wl.X * WorldScale, 0.09f, wl.Y * WorldScale);
                lRoot.localPosition = basePos;

                // Soft glowing lotus halo resting on the water surface
                var halo = new GameObject("WaterGlow");
                halo.transform.SetParent(lRoot, false);
                halo.transform.localPosition = new Vector3(0f, -0.045f, 0f);
                halo.transform.localRotation = Quaternion.Euler(90f, 0f, 0f);
                halo.transform.localScale = new Vector3(1.15f * wl.Scale, 1.15f * wl.Scale, 1f);
                var hsr = halo.AddComponent<SpriteRenderer>();
                hsr.sharedMaterial = _unlitSpriteMat;
                hsr.sprite = _glowSprite != null ? _glowSprite : _circleSprite;
                hsr.color = new Color(1.00f, 0.72f, 0.28f, 0.50f);
                hsr.sortingOrder = 4;

                // Paper lotus petal base ring
                var baseRing = new GameObject("PetalBase");
                baseRing.transform.SetParent(lRoot, false);
                baseRing.transform.localPosition = new Vector3(0f, -0.01f, 0f);
                baseRing.transform.localRotation = Quaternion.Euler(90f, 0f, 0f);
                baseRing.transform.localScale = new Vector3(0.42f * wl.Scale, 0.42f * wl.Scale, 1f);
                var bsr = baseRing.AddComponent<SpriteRenderer>();
                bsr.sharedMaterial = _unlitSpriteMat;
                bsr.sprite = _circleSprite;
                bsr.color = new Color(0.96f, 0.62f, 0.68f, 0.92f);
                bsr.sortingOrder = 5;

                // Tiny 3D glowing candle orb
                var orb = new GameObject("Candle");
                orb.transform.SetParent(lRoot, false);
                orb.transform.localPosition = new Vector3(0f, 0.08f * wl.Scale, 0f);
                orb.transform.localScale = Vector3.one * (0.95f * wl.Scale);
                orb.AddComponent<MeshFilter>().sharedMesh = _lanternOrbMesh;
                var omr = orb.AddComponent<MeshRenderer>();
                omr.sharedMaterial = _lanternGlowMat;
                omr.shadowCastingMode = ShadowCastingMode.Off;

                _floatingLanterns.Add(new FloatingLanternRef { Tr = lRoot, BasePos = basePos, Phase = wl.Phase });
            }

            ApplyWaterTheme(stageId);
            _ = stageGlowColor;
        }

        private void Build3DArchedBridges(Transform root, MapLayout layout, Color stageGlowColor)
        {
            var bridgeRoot = new GameObject("ArchedBridges3D").transform;
            bridgeRoot.SetParent(root, false);

            for (int i = 0; i < layout.Bridges.Count; i++)
            {
                var b = layout.Bridges[i];
                float bx = b.X * WorldScale, bz = b.Y * WorldScale;
                float bw = b.Width * WorldScale;
                float bl = b.Length * WorldScale;
                bool isWood = b.SpritePath != null && b.SpritePath.Contains("wood");

                Material deckMat = isWood ? _bridgeWoodDeckMat : _bridgeStoneDeckMat;
                Material railMat = isWood ? _bridgeRedRailMat : _bridgeStoneRailMat;
                Material skirtMat = isWood ? _timberMat : _plinthMat;
                const int segments = 10;
                const float archRise = 0.34f;
                const float deckThick = 0.14f;

                var bGo = new GameObject($"Bridge3D_{i}").transform;
                bGo.SetParent(bridgeRoot, false);
                bGo.position = new Vector3(bx, 0f, bz);
                bGo.rotation = b.IsVertical ? Quaternion.identity : Quaternion.Euler(0f, 90f, 0f);

                // Subtle soft arch shadow cast onto the water beneath the bridge
                var shadGo = new GameObject("WaterArchShadow");
                shadGo.transform.SetParent(bGo, false);
                shadGo.transform.localPosition = new Vector3(0f, 0.036f, 0f);
                var smesh = CreateFlatQuadMesh(bw * 1.06f, bl * 0.72f, 1f, 1f);
                _ownedMeshes.Add(smesh);
                shadGo.AddComponent<MeshFilter>().sharedMesh = smesh;
                var smr = shadGo.AddComponent<MeshRenderer>();
                smr.sharedMaterial = _shadowUnderBridgeMat;
                smr.shadowCastingMode = ShadowCastingMode.Off;

                // Build curved 10-segment arched deck mesh (local Z runs across water, local X is walkway width)
                var deckMesh = CreateArchedDeckMesh(bw, bl, archRise, deckThick, segments);
                _ownedMeshes.Add(deckMesh);
                var deckGo = new GameObject("ArchedDeck");
                deckGo.transform.SetParent(bGo, false);
                deckGo.AddComponent<MeshFilter>().sharedMesh = deckMesh;
                var dmr = deckGo.AddComponent<MeshRenderer>();
                dmr.sharedMaterial = deckMat;
                dmr.shadowCastingMode = ShadowCastingMode.On;
                dmr.receiveShadows = true;

                // Grounded stone/wood side abutment piers near both water banks
                float halfLen = bl * 0.5f;
                AddBox(bGo, "AbutmentN", new Vector3(0f, 0.06f, halfLen * 0.86f), new Vector3(bw + 0.14f, 0.22f, 0.52f), skirtMat, true, true);
                AddBox(bGo, "AbutmentS", new Vector3(0f, 0.06f, -halfLen * 0.86f), new Vector3(bw + 0.14f, 0.22f, 0.52f), skirtMat, true, true);

                // Curved carved side railings + balusters + glowing lantern bollards on left & right sides
                float railX = bw * 0.46f;
                for (int side = -1; side <= 1; side += 2)
                {
                    float xPos = side * railX;
                    for (int s = 0; s < segments; s++)
                    {
                        float t0 = s / (float)segments;
                        float t1 = (s + 1) / (float)segments;
                        float z0 = (t0 - 0.5f) * bl;
                        float z1 = (t1 - 0.5f) * bl;
                        float y0 = 0.03f + archRise * Mathf.Sin(t0 * Mathf.PI);
                        float y1 = 0.03f + archRise * Mathf.Sin(t1 * Mathf.PI);

                        float dz = z1 - z0;
                        float dy = y1 - y0;
                        float segLen = Mathf.Sqrt(dz * dz + dy * dy);
                        float pitch = -Mathf.Atan2(dy, dz) * Mathf.Rad2Deg;

                        // Top handrail beam
                        var rail = AddBox(bGo, $"Rail_{side}_{s}",
                            new Vector3(xPos, (y0 + y1) * 0.5f + 0.42f, (z0 + z1) * 0.5f),
                            new Vector3(0.14f, 0.11f, segLen + 0.04f), railMat, true, true);
                        rail.transform.localRotation = Quaternion.Euler(pitch, 0f, 0f);

                        // Lower side curb / fascia panel following the arch
                        var curb = AddBox(bGo, $"Curb_{side}_{s}",
                            new Vector3(xPos, (y0 + y1) * 0.5f + 0.08f, (z0 + z1) * 0.5f),
                            new Vector3(0.18f, 0.20f, segLen + 0.04f), railMat, true, true);
                        curb.transform.localRotation = Quaternion.Euler(pitch, 0f, 0f);

                        // Vertical baluster posts
                        if (s % 2 == 1)
                        {
                            AddBox(bGo, $"Baluster_{side}_{s}",
                                new Vector3(xPos, y0 + 0.22f, z0),
                                new Vector3(0.10f, 0.44f, 0.10f), railMat, true, true);
                        }
                    }

                    // 3 major lantern bollards along each railing (south end, crown center, north end)
                    float[] postTs = { 0.04f, 0.50f, 0.96f };
                    foreach (float pt in postTs)
                    {
                        float pz = (pt - 0.5f) * bl;
                        float py = 0.03f + archRise * Mathf.Sin(pt * Mathf.PI);
                        AddBox(bGo, $"Bollard_{side}", new Vector3(xPos, py + 0.34f, pz), new Vector3(0.22f, 0.72f, 0.22f), railMat, true, true);

                        var orb = new GameObject("FinialLantern");
                        orb.transform.SetParent(bGo, false);
                        orb.transform.localPosition = new Vector3(xPos, py + 0.78f, pz);
                        orb.transform.localScale = Vector3.one * (pt == 0.50f ? 1.15f : 0.95f);
                        orb.AddComponent<MeshFilter>().sharedMesh = _lanternOrbMesh;
                        var omr = orb.AddComponent<MeshRenderer>();
                        omr.sharedMaterial = pt == 0.50f ? _lanternBodyMat : _lanternGlowMat;
                        omr.shadowCastingMode = ShadowCastingMode.Off;

                        // Warm glow dot beside each glowing finial
                        var halo = new GameObject("FinialGlow");
                        halo.transform.SetParent(bGo, false);
                        halo.transform.localPosition = new Vector3(xPos, py + 0.78f, pz);
                        halo.transform.localRotation = Quaternion.Euler(90f, 0f, 0f);
                        halo.transform.localScale = Vector3.one * 0.95f;
                        var hsr = halo.AddComponent<SpriteRenderer>();
                        hsr.sharedMaterial = _unlitSpriteMat;
                        hsr.sprite = _glowSprite != null ? _glowSprite : _circleSprite;
                        hsr.color = new Color(1.00f, 0.76f, 0.34f, 0.36f);
                        hsr.sortingOrder = 6;
                    }
                }

                // Warm glow decal over the bridge crown
                var crownGlow = new GameObject("BridgeGlow");
                crownGlow.transform.SetParent(bGo, false);
                crownGlow.transform.localPosition = new Vector3(0f, archRise + 0.08f, 0f);
                crownGlow.transform.localRotation = Quaternion.Euler(90f, 0f, 0f);
                crownGlow.transform.localScale = new Vector3(bw * 1.45f, bw * 1.45f, 1f);
                var csr = crownGlow.AddComponent<SpriteRenderer>();
                csr.sharedMaterial = _unlitSpriteMat;
                csr.sprite = _glowSprite != null ? _glowSprite : _circleSprite;
                csr.color = new Color(stageGlowColor.r, stageGlowColor.g, stageGlowColor.b, 0.24f);
                csr.sortingOrder = 3;
            }
        }

        private void Build3DWalls(Transform root, MapLayout layout)
        {
            var wallRoot = new GameObject("OrigamiWalls3D").transform;
            wallRoot.SetParent(root, false);

            for (int i = 0; i < layout.WallSegments.Count; i++)
            {
                var ws = layout.WallSegments[i];
                Vector3 p1 = new Vector3(ws.X1 * WorldScale, 0f, ws.Y1 * WorldScale);
                Vector3 p2 = new Vector3(ws.X2 * WorldScale, 0f, ws.Y2 * WorldScale);
                Vector3 diff = p2 - p1;
                float len = diff.magnitude;
                if (len < 0.05f) continue;

                float h = ws.Height * WorldScale;
                float t = ws.Thickness * WorldScale;
                Vector3 center = (p1 + p2) * 0.5f;
                float yaw = Mathf.Atan2(diff.x, diff.z) * Mathf.Rad2Deg;

                var segGo = new GameObject($"Wall3D_{ws.Style}_{i}").transform;
                segGo.SetParent(wallRoot, false);
                segGo.position = center;
                segGo.rotation = Quaternion.Euler(0f, yaw, 0f);

                if (ws.Style == WallStyle.TimberFence)
                {
                    BuildTimberFenceSegment(segGo, len, h, t, ws.HasPillarsStart, ws.HasPillarsEnd);
                    continue;
                }

                Material bodyMat = ws.Style == WallStyle.CityRedWall ? _wallRedMat : _wallWhiteMat;
                float plinthH = ws.Style == WallStyle.CityRedWall ? 0.56f : 0.34f;

                // Grounded stone plinth base
                AddBox(segGo, "Plinth", new Vector3(0f, plinthH * 0.5f, 0f), new Vector3(t + 0.14f, plinthH, len + 0.08f), _plinthMat, true, true);
                // Thick upright wall body
                AddBox(segGo, "Body", new Vector3(0f, h * 0.5f, 0f), new Vector3(t, h, len), bodyMat, true, true);

                // Pitched dark-slate tiled overhanging gable eave roof capping the entire wall!
                float eaveOverhang = ws.Style == WallStyle.CityRedWall ? 0.28f : 0.26f;
                float roofHalfW = t * 0.5f + eaveOverhang;
                float roofPeakH = ws.Style == WallStyle.CityRedWall ? 0.32f : 0.36f;
                float roofBaseY = h - 0.02f;
                var roofMesh = CreatePitchedRoofMesh(roofHalfW, roofPeakH, len + 0.18f);
                _ownedMeshes.Add(roofMesh);
                var roofGo = new GameObject("TiledEaves");
                roofGo.transform.SetParent(segGo, false);
                roofGo.transform.localPosition = new Vector3(0f, roofBaseY, 0f);
                roofGo.AddComponent<MeshFilter>().sharedMesh = roofMesh;
                var rmr = roofGo.AddComponent<MeshRenderer>();
                rmr.sharedMaterial = _roofTileMat;
                rmr.shadowCastingMode = ShadowCastingMode.On;
                rmr.receiveShadows = true;

                // Ridge cap beam
                AddBox(segGo, "Ridge", new Vector3(0f, roofBaseY + roofPeakH + 0.03f, 0f), new Vector3(0.14f, 0.10f, len + 0.24f), _plinthMat, true, true);

                // City wall crenelated merlons along the top crest
                if (ws.Style == WallStyle.CityRedWall && len >= 3.0f)
                {
                    int merlons = Mathf.Max(2, Mathf.FloorToInt(len / 1.45f));
                    for (int m = 0; m < merlons; m++)
                    {
                        float zOff = ((m + 0.5f) / merlons - 0.5f) * (len - 0.6f);
                        AddBox(segGo, $"Merlon_{m}", new Vector3(0f, roofBaseY + roofPeakH + 0.18f, zOff), new Vector3(t * 0.72f, 0.28f, 0.52f), _plinthMat, true, true);
                    }
                }

                // End/Corner pillars with little finial caps
                float pSize = t + 0.26f;
                float pHeight = h + 0.22f;
                if (ws.HasPillarsStart)
                {
                    AddBox(segGo, "PillarStart", new Vector3(0f, pHeight * 0.5f, -len * 0.5f), new Vector3(pSize, pHeight, pSize), bodyMat, true, true);
                    AddBox(segGo, "CapStart", new Vector3(0f, pHeight + 0.08f, -len * 0.5f), new Vector3(pSize + 0.22f, 0.16f, pSize + 0.22f), _roofTileMat, true, true);
                }
                if (ws.HasPillarsEnd)
                {
                    AddBox(segGo, "PillarEnd", new Vector3(0f, pHeight * 0.5f, len * 0.5f), new Vector3(pSize, pHeight, pSize), bodyMat, true, true);
                    AddBox(segGo, "CapEnd", new Vector3(0f, pHeight + 0.08f, len * 0.5f), new Vector3(pSize + 0.22f, 0.16f, pSize + 0.22f), _roofTileMat, true, true);
                }
            }
        }

        private void BuildTimberFenceSegment(Transform segGo, float len, float h, float t, bool startP, bool endP)
        {
            float railT = Mathf.Max(0.08f, t * 0.45f);
            AddBox(segGo, "TopRail", new Vector3(0f, h * 0.80f, 0f), new Vector3(railT, 0.10f, len), _timberMat, true, true);
            AddBox(segGo, "MidRail", new Vector3(0f, h * 0.42f, 0f), new Vector3(railT, 0.10f, len), _timberMat, true, true);
            int posts = Mathf.Max(2, Mathf.RoundToInt(len / 1.4f) + 1);
            for (int p = 0; p < posts; p++)
            {
                float zOff = (p / (float)(posts - 1) - 0.5f) * len;
                bool isEnd = (p == 0 && startP) || (p == posts - 1 && endP);
                float pw = isEnd ? 0.22f : 0.14f;
                float ph = isEnd ? h + 0.14f : h;
                AddBox(segGo, $"Post_{p}", new Vector3(0f, ph * 0.5f, zOff), new Vector3(pw, ph, pw), _timberMat, true, true);
            }
        }

        private GameObject AddBox(Transform parent, string name, Vector3 localPos, Vector3 localScale, Material mat, bool castShadow, bool receiveShadow)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            go.transform.localPosition = localPos;
            go.transform.localScale = localScale;
            go.AddComponent<MeshFilter>().sharedMesh = _unitCubeMesh;
            var mr = go.AddComponent<MeshRenderer>();
            mr.sharedMaterial = mat;
            mr.shadowCastingMode = castShadow ? ShadowCastingMode.On : ShadowCastingMode.Off;
            mr.receiveShadows = receiveShadow;
            return go;
        }

        private void ClearTransientMeshes()
        {
            // Keep shared base meshes (_unitCubeMesh, _lanternOrbMesh); destroy per-build dynamic meshes/water instances
            for (int i = _ownedMeshes.Count - 1; i >= 0; i--)
            {
                var m = _ownedMeshes[i];
                if (m != null && m != _unitCubeMesh && m != _lanternOrbMesh)
                {
                    UnityEngine.Object.Destroy(m);
                    _ownedMeshes.RemoveAt(i);
                }
            }
            for (int i = _stageWaterMats.Count - 1; i >= 0; i--)
            {
                var mat = _stageWaterMats[i];
                if (mat != null)
                {
                    _ownedMaterials.Remove(mat);
                    UnityEngine.Object.Destroy(mat);
                }
            }
            _stageWaterMats.Clear();
        }

        public void Dispose()
        {
            ClearTransientMeshes();
            for (int i = 0; i < _ownedMeshes.Count; i++)
                if (_ownedMeshes[i] != null) UnityEngine.Object.Destroy(_ownedMeshes[i]);
            _ownedMeshes.Clear();

            for (int i = 0; i < _ownedMaterials.Count; i++)
                if (_ownedMaterials[i] != null) UnityEngine.Object.Destroy(_ownedMaterials[i]);
            _ownedMaterials.Clear();

            for (int i = 0; i < _ownedTextures.Count; i++)
                if (_ownedTextures[i] != null) UnityEngine.Object.Destroy(_ownedTextures[i]);
            _ownedTextures.Clear();
        }

        // =========================================================================
        // Procedural Geometry Builders (Zero Physics / Zero CreatePrimitive!)
        // =========================================================================

        private static Mesh CreateUnitCubeMesh()
        {
            var m = new Mesh { name = "PapercraftUnitCube" };
            Vector3[] v =
            {
                // Front (+Z)
                new Vector3(-0.5f, -0.5f,  0.5f), new Vector3( 0.5f, -0.5f,  0.5f), new Vector3( 0.5f,  0.5f,  0.5f), new Vector3(-0.5f,  0.5f,  0.5f),
                // Back (-Z)
                new Vector3( 0.5f, -0.5f, -0.5f), new Vector3(-0.5f, -0.5f, -0.5f), new Vector3(-0.5f,  0.5f, -0.5f), new Vector3( 0.5f,  0.5f, -0.5f),
                // Left (-X)
                new Vector3(-0.5f, -0.5f, -0.5f), new Vector3(-0.5f, -0.5f,  0.5f), new Vector3(-0.5f,  0.5f,  0.5f), new Vector3(-0.5f,  0.5f, -0.5f),
                // Right (+X)
                new Vector3( 0.5f, -0.5f,  0.5f), new Vector3( 0.5f, -0.5f, -0.5f), new Vector3( 0.5f,  0.5f, -0.5f), new Vector3( 0.5f,  0.5f,  0.5f),
                // Top (+Y)
                new Vector3(-0.5f,  0.5f,  0.5f), new Vector3( 0.5f,  0.5f,  0.5f), new Vector3( 0.5f,  0.5f, -0.5f), new Vector3(-0.5f,  0.5f, -0.5f),
                // Bottom (-Y)
                new Vector3(-0.5f, -0.5f, -0.5f), new Vector3( 0.5f, -0.5f, -0.5f), new Vector3( 0.5f, -0.5f,  0.5f), new Vector3(-0.5f, -0.5f,  0.5f),
            };
            Vector2[] uv = new Vector2[24];
            int[] t = new int[36];
            for (int f = 0; f < 6; f++)
            {
                int b = f * 4;
                uv[b] = new Vector2(0, 0); uv[b + 1] = new Vector2(1, 0); uv[b + 2] = new Vector2(1, 1); uv[b + 3] = new Vector2(0, 1);
                int ti = f * 6;
                t[ti] = b; t[ti + 1] = b + 2; t[ti + 2] = b + 1;
                t[ti + 3] = b; t[ti + 4] = b + 3; t[ti + 5] = b + 2;
            }
            m.vertices = v; m.uv = uv; m.triangles = t;
            m.RecalculateNormals();
            m.RecalculateBounds();
            return m;
        }

        private static Mesh CreateOctaOrbMesh(float r)
        {
            var m = new Mesh { name = "LanternOrb" };
            Vector3[] verts =
            {
                new Vector3(0, r, 0), new Vector3(0, -r, 0),
                new Vector3(r, 0, 0), new Vector3(-r, 0, 0),
                new Vector3(0, 0, r), new Vector3(0, 0, -r)
            };
            int[] tris =
            {
                0, 4, 2,  0, 2, 5,  0, 5, 3,  0, 3, 4,
                1, 2, 4,  1, 5, 2,  1, 3, 5,  1, 4, 3
            };
            m.vertices = verts; m.triangles = tris;
            m.RecalculateNormals(); m.RecalculateBounds();
            return m;
        }

        private static Mesh CreateFlatQuadMesh(float width, float length, float uScale, float vScale)
        {
            float hw = width * 0.5f, hl = length * 0.5f;
            var m = new Mesh
            {
                vertices = new[] { new Vector3(-hw, 0f, -hl), new Vector3(hw, 0f, -hl), new Vector3(-hw, 0f, hl), new Vector3(hw, 0f, hl) },
                normals = new[] { Vector3.up, Vector3.up, Vector3.up, Vector3.up },
                uv = new[] { new Vector2(0, 0), new Vector2(uScale, 0), new Vector2(0, vScale), new Vector2(uScale, vScale) },
                triangles = new[] { 0, 2, 1, 2, 3, 1 }
            };
            m.RecalculateBounds();
            return m;
        }

        private static Mesh CreateWaterGridMesh(float width, float length, int segX, int segZ)
        {
            int cols = segX + 1, rows = segZ + 1;
            var verts = new Vector3[cols * rows];
            var norms = new Vector3[cols * rows];
            var uv = new Vector2[cols * rows];
            var uv2 = new Vector2[cols * rows];
            var tris = new int[segX * segZ * 6];
            bool horizontal = width >= length;

            for (int r = 0; r < rows; r++)
            {
                float tz = r / (float)segZ;
                float z = (tz - 0.5f) * length;
                float distZ = Mathf.Min(tz, 1f - tz) * 2f; // 0 at edge, 1 at centerline
                for (int c = 0; c < cols; c++)
                {
                    float tx = c / (float)segX;
                    float x = (tx - 0.5f) * width;
                    float distX = Mathf.Min(tx, 1f - tx) * 2f;
                    int idx = r * cols + c;
                    verts[idx] = new Vector3(x, 0f, z);
                    norms[idx] = Vector3.up;
                    uv[idx] = new Vector2((x + width * 0.5f) / 3.8f, (z + length * 0.5f) / 3.8f);
                    // Primary shore distance is cross-river axis so foam ribbons hug both riverbanks cleanly!
                    float shoreDist = horizontal ? distZ : distX;
                    // Gentle pinch near far ends too
                    float endDist = horizontal ? Mathf.Clamp01(distX * 3.5f) : Mathf.Clamp01(distZ * 3.5f);
                    uv2[idx] = new Vector2(Mathf.Min(shoreDist, Mathf.Lerp(0.15f, 1f, endDist)), 1f);
                }
            }

            int ti = 0;
            for (int r = 0; r < segZ; r++)
            {
                for (int c = 0; c < segX; c++)
                {
                    int i0 = r * cols + c;
                    int i1 = i0 + 1;
                    int i2 = i0 + cols;
                    int i3 = i2 + 1;
                    tris[ti++] = i0; tris[ti++] = i2; tris[ti++] = i1;
                    tris[ti++] = i2; tris[ti++] = i3; tris[ti++] = i1;
                }
            }

            var m = new Mesh { name = "StylizedWaterGrid", vertices = verts, normals = norms, uv = uv, uv2 = uv2, triangles = tris };
            m.RecalculateBounds();
            return m;
        }

        private static Mesh CreateArchedDeckMesh(float width, float length, float archRise, float thickness, int segments)
        {
            float hw = width * 0.5f;
            var verts = new List<Vector3>();
            var uvs = new List<Vector2>();
            var tris = new List<int>();

            void AddQuad(Vector3 a, Vector3 b, Vector3 c, Vector3 d, float u0, float v0, float u1, float v1)
            {
                int idx = verts.Count;
                verts.Add(a); verts.Add(b); verts.Add(c); verts.Add(d);
                uvs.Add(new Vector2(u0, v0)); uvs.Add(new Vector2(u1, v0)); uvs.Add(new Vector2(u0, v1)); uvs.Add(new Vector2(u1, v1));
                tris.Add(idx); tris.Add(idx + 2); tris.Add(idx + 1);
                tris.Add(idx + 2); tris.Add(idx + 3); tris.Add(idx + 1);
            }

            for (int s = 0; s < segments; s++)
            {
                float t0 = s / (float)segments;
                float t1 = (s + 1) / (float)segments;
                float z0 = (t0 - 0.5f) * length;
                float z1 = (t1 - 0.5f) * length;
                float y0 = 0.03f + archRise * Mathf.Sin(t0 * Mathf.PI);
                float y1 = 0.03f + archRise * Mathf.Sin(t1 * Mathf.PI);
                float b0 = Mathf.Max(-0.08f, y0 - thickness);
                float b1 = Mathf.Max(-0.08f, y1 - thickness);

                // Top walkway face
                AddQuad(new Vector3(-hw, y0, z0), new Vector3(hw, y0, z0), new Vector3(-hw, y1, z1), new Vector3(hw, y1, z1), 0f, t0 * 2f, 1f, t1 * 2f);
                // Left side skirt
                AddQuad(new Vector3(-hw, b0, z0), new Vector3(-hw, y0, z0), new Vector3(-hw, b1, z1), new Vector3(-hw, y1, z1), 0f, t0, 1f, t1);
                // Right side skirt
                AddQuad(new Vector3(hw, y0, z0), new Vector3(hw, b0, z0), new Vector3(hw, y1, z1), new Vector3(hw, b1, z1), 0f, t0, 1f, t1);
            }

            var m = new Mesh { name = "ArchedBridgeDeck", vertices = verts.ToArray(), uv = uvs.ToArray(), triangles = tris.ToArray() };
            m.RecalculateNormals();
            m.RecalculateBounds();
            return m;
        }

        private static Mesh CreatePitchedRoofMesh(float halfW, float peakH, float length)
        {
            float hl = length * 0.5f;
            float uLen = Mathf.Max(1f, length / 1.4f);
            var verts = new Vector3[]
            {
                // Left slope
                new Vector3(-halfW, 0f, -hl), new Vector3(0f, peakH, -hl), new Vector3(-halfW, 0f, hl), new Vector3(0f, peakH, hl),
                // Right slope
                new Vector3(0f, peakH, -hl), new Vector3(halfW, 0f, -hl), new Vector3(0f, peakH, hl), new Vector3(halfW, 0f, hl),
                // South gable triangle
                new Vector3(-halfW, 0f, -hl), new Vector3(halfW, 0f, -hl), new Vector3(0f, peakH, -hl),
                // North gable triangle
                new Vector3(halfW, 0f, hl), new Vector3(-halfW, 0f, hl), new Vector3(0f, peakH, hl),
            };
            var uvs = new Vector2[]
            {
                new Vector2(0, 0), new Vector2(0, 1), new Vector2(uLen, 0), new Vector2(uLen, 1),
                new Vector2(0, 1), new Vector2(0, 0), new Vector2(uLen, 1), new Vector2(uLen, 0),
                new Vector2(0, 0), new Vector2(1, 0), new Vector2(0.5f, 1),
                new Vector2(0, 0), new Vector2(1, 0), new Vector2(0.5f, 1),
            };
            var tris = new[]
            {
                0, 2, 1, 2, 3, 1,
                4, 6, 5, 6, 7, 5,
                8, 10, 9,
                11, 13, 12
            };
            var m = new Mesh { name = "OrigamiPitchedRoof", vertices = verts, uv = uvs, triangles = tris };
            m.RecalculateNormals();
            m.RecalculateBounds();
            return m;
        }

        // =========================================================================
        // Procedural Watercolor Paper Texture Generators
        // =========================================================================

        private Material MakeMatteLitMaterial(Shader sh, Texture2D tex, Color tint)
        {
            var mat = new Material(sh);
            mat.mainTexture = tex;
            mat.color = tint;
            if (mat.HasProperty("_Glossiness")) mat.SetFloat("_Glossiness", 0f);
            if (mat.HasProperty("_Metallic")) mat.SetFloat("_Metallic", 0f);
            mat.DisableKeyword("_NORMALMAP");
            _ownedMaterials.Add(mat);
            return mat;
        }

        private Material MakeTransparentTextureMaterial(Shader sh, Texture2D tex)
        {
            var mat = new Material(sh);
            mat.mainTexture = tex;
            mat.color = Color.white;
            _ownedMaterials.Add(mat);
            return mat;
        }

        private static float Hash(int x, int y)
        {
            int n = x * 374761393 + y * 668265263;
            n = (n ^ (n >> 13)) * 1274126177;
            return ((n ^ (n >> 16)) & 0x7FFFFFFF) / (float)0x7FFFFFFF;
        }

        private Texture2D RegisterTex(Texture2D t, TextureWrapMode wrap)
        {
            t.wrapMode = wrap;
            t.filterMode = FilterMode.Bilinear;
            t.Apply();
            _ownedTextures.Add(t);
            return t;
        }

        private Texture2D MakeWallTexture(bool isRedCity)
        {
            const int w = 256, h = 128;
            var t = new Texture2D(w, h, TextureFormat.RGBA32, true);
            Color baseCol = isRedCity ? new Color(0.62f, 0.21f, 0.17f) : new Color(0.88f, 0.85f, 0.78f);
            Color plinthCol = isRedCity ? new Color(0.42f, 0.41f, 0.43f) : new Color(0.50f, 0.50f, 0.52f);
            Color lineCol = isRedCity ? new Color(0.28f, 0.12f, 0.10f) : new Color(0.62f, 0.60f, 0.56f);

            for (int y = 0; y < h; y++)
            {
                float fy = y / (float)h;
                for (int x = 0; x < w; x++)
                {
                    float n = (Hash(x / 2, y / 2) - 0.5f) * 0.08f;
                    Color c;
                    if (fy < 0.28f)
                    {
                        c = plinthCol;
                        int row = y / 12;
                        int brickX = (x + (row % 2) * 16) % 32;
                        if (y % 12 == 0 || brickX == 0) c = Color.Lerp(c, Color.black, 0.28f);
                    }
                    else
                    {
                        c = baseCol;
                        if (fy > 0.90f) c = Color.Lerp(c, lineCol, 0.35f);
                        if (fy < 0.32f) c = Color.Lerp(c, lineCol, 0.22f);
                        if (isRedCity && y > 36 && y % 18 == 0) c = Color.Lerp(c, lineCol, 0.18f);
                        if (isRedCity && (x + (y / 18) * 20) % 44 == 0) c = Color.Lerp(c, lineCol, 0.15f);
                    }
                    c.r = Mathf.Clamp01(c.r + n); c.g = Mathf.Clamp01(c.g + n); c.b = Mathf.Clamp01(c.b + n);
                    t.SetPixel(x, y, c);
                }
            }
            return RegisterTex(t, TextureWrapMode.Repeat);
        }

        private Texture2D MakeRoofTileTexture()
        {
            const int w = 128, h = 128;
            var t = new Texture2D(w, h, TextureFormat.RGBA32, true);
            Color baseTile = new Color(0.24f, 0.29f, 0.35f);
            Color lightRidge = new Color(0.38f, 0.44f, 0.52f);
            for (int y = 0; y < h; y++)
            {
                for (int x = 0; x < w; x++)
                {
                    float flute = Mathf.Abs(Mathf.Sin(x / 128f * Mathf.PI * 10f));
                    float course = (y % 16 < 2) ? 0.65f : 1.0f;
                    float n = (Hash(x, y) - 0.5f) * 0.05f;
                    Color c = Color.Lerp(baseTile * 0.72f, lightRidge, flute) * course;
                    c.r = Mathf.Clamp01(c.r + n); c.g = Mathf.Clamp01(c.g + n); c.b = Mathf.Clamp01(c.b + n); c.a = 1f;
                    t.SetPixel(x, y, c);
                }
            }
            return RegisterTex(t, TextureWrapMode.Repeat);
        }

        private Texture2D MakeWoodTexture(Color baseCol, Color darkCol)
        {
            const int w = 128, h = 64;
            var t = new Texture2D(w, h, TextureFormat.RGBA32, true);
            for (int y = 0; y < h; y++)
            {
                for (int x = 0; x < w; x++)
                {
                    float grain = Mathf.Sin(y * 0.55f + Mathf.Sin(x * 0.12f) * 1.4f) * 0.5f + 0.5f;
                    Color c = Color.Lerp(darkCol, baseCol, grain * 0.85f + 0.15f);
                    if (y % 16 == 0) c = Color.Lerp(c, Color.black, 0.22f);
                    t.SetPixel(x, y, c);
                }
            }
            return RegisterTex(t, TextureWrapMode.Repeat);
        }

        private Texture2D MakeStoneTexture(Color baseCol, Color seamCol, int w, int h)
        {
            var t = new Texture2D(w, h, TextureFormat.RGBA32, true);
            for (int y = 0; y < h; y++)
            {
                int row = y / 16;
                for (int x = 0; x < w; x++)
                {
                    int bx = (x + (row % 2) * 16) % 32;
                    float n = (Hash(x / 2, y / 2) - 0.5f) * 0.08f;
                    Color c = (y % 16 == 0 || bx == 0) ? seamCol : baseCol;
                    c.r = Mathf.Clamp01(c.r + n); c.g = Mathf.Clamp01(c.g + n); c.b = Mathf.Clamp01(c.b + n); c.a = 1f;
                    t.SetPixel(x, y, c);
                }
            }
            return RegisterTex(t, TextureWrapMode.Repeat);
        }

        private Texture2D MakeFlagstoneTexture(Color slabCol, Color seamCol, int w, int h, int rows, int cols)
        {
            var t = new Texture2D(w, h, TextureFormat.RGBA32, true);
            int rh = Mathf.Max(4, h / rows);
            int cw = Mathf.Max(4, w / cols);
            for (int y = 0; y < h; y++)
            {
                int r = y / rh;
                for (int x = 0; x < w; x++)
                {
                    int sx = x + (r % 2) * (cw / 2);
                    int cIdx = sx / cw;
                    int lx = sx % cw;
                    int ly = y % rh;
                    bool seam = lx < 2 || ly < 2;
                    float tileTone = (Hash(cIdx, r) - 0.5f) * 0.12f;
                    float grain = (Hash(x, y) - 0.5f) * 0.04f;
                    Color col = seam ? seamCol : new Color(
                        Mathf.Clamp01(slabCol.r + tileTone + grain),
                        Mathf.Clamp01(slabCol.g + tileTone + grain),
                        Mathf.Clamp01(slabCol.b + tileTone + grain), 1f);
                    t.SetPixel(x, y, col);
                }
            }
            return RegisterTex(t, TextureWrapMode.Repeat);
        }

        private Texture2D MakePebblePathTexture()
        {
            const int w = 256, h = 256;
            var t = new Texture2D(w, h, TextureFormat.RGBA32, false);
            var clear = new Color(0f, 0f, 0f, 0f);
            for (int y = 0; y < h; y++)
            {
                float fy = Mathf.Min(y, h - 1 - y) / (h * 0.16f);
                for (int x = 0; x < w; x++)
                {
                    float fx = Mathf.Min(x, w - 1 - x) / (w * 0.18f);
                    float edge = Mathf.Clamp01(Mathf.Min(fx, fy));
                    float n = (Hash(x / 3, y / 3) - 0.5f) * 0.08f;
                    float wobble = Mathf.Sin(y * 0.08f) * 0.12f + Mathf.Cos(x * 0.09f) * 0.12f;
                    float alpha = Mathf.SmoothStep(0f, 1f, Mathf.Clamp01(edge + wobble * 0.35f)) * 0.90f;
                    if (alpha < 0.02f) { t.SetPixel(x, y, clear); continue; }
                    // Warm compacted dirt path base
                    Color dirt = new Color(0.56f + n, 0.45f + n, 0.34f + n, alpha);
                    t.SetPixel(x, y, dirt);
                }
            }
            // Stamp scattered rounded cobblestones along the path
            for (int i = 0; i < 62; i++)
            {
                float cx = 42f + Hash(i, 11) * (w - 84f);
                float cy = 22f + Hash(i, 29) * (h - 44f);
                float rx = 7f + Hash(i, 41) * 9f;
                float ry = 5f + Hash(i, 53) * 7f;
                float shade = 0.60f + Hash(i, 71) * 0.20f;
                Color stone = new Color(shade, shade * 0.96f, shade * 0.88f, 0.95f);
                for (int y = Mathf.Max(0, (int)(cy - ry - 2)); y < Mathf.Min(h, (int)(cy + ry + 2)); y++)
                {
                    for (int x = Mathf.Max(0, (int)(cx - rx - 2)); x < Mathf.Min(w, (int)(cx + rx + 2)); x++)
                    {
                        float dx = (x - cx) / rx, dy = (y - cy) / ry;
                        float d = dx * dx + dy * dy;
                        if (d < 1.0f)
                        {
                            Color rim = d > 0.72f ? Color.Lerp(stone, new Color(0.32f, 0.26f, 0.20f, 0.9f), 0.55f) : stone;
                            t.SetPixel(x, y, rim);
                        }
                    }
                }
            }
            return RegisterTex(t, TextureWrapMode.Clamp);
        }

        private Texture2D MakePlazaMedallionTexture()
        {
            const int sz = 256;
            var t = new Texture2D(sz, sz, TextureFormat.RGBA32, false);
            float c = sz * 0.5f;
            for (int y = 0; y < sz; y++)
            {
                for (int x = 0; x < sz; x++)
                {
                    float dx = (x - c) / c, dy = (y - c) / c;
                    float r = Mathf.Sqrt(dx * dx + dy * dy);
                    if (r > 0.96f) { t.SetPixel(x, y, new Color(0, 0, 0, 0)); continue; }
                    float ang = Mathf.Atan2(dy, dx);
                    float petal = Mathf.Abs(Mathf.Sin(ang * 4f));
                    Color col = new Color(0.56f, 0.55f, 0.52f, 0.95f);
                    if (r > 0.84f || (r > 0.58f && r < 0.64f)) col = new Color(0.82f, 0.66f, 0.32f, 0.96f); // gold trim rings
                    else if (r > 0.30f && r < 0.56f && petal > 0.55f) col = new Color(0.72f, 0.30f, 0.24f, 0.94f); // subtle crimson auspicious petals
                    else if (r < 0.24f) col = new Color(0.76f, 0.26f, 0.22f, 0.96f); // warm red medallion core
                    else if (Mathf.Abs(r - 0.74f) < 0.02f) col = new Color(0.36f, 0.34f, 0.32f, 0.96f);
                    float alpha = Mathf.SmoothStep(0.96f, 0.90f, r);
                    col.a *= alpha;
                    t.SetPixel(x, y, col);
                }
            }
            return RegisterTex(t, TextureWrapMode.Clamp);
        }

        private Texture2D MakeFlowerBedTexture()
        {
            const int w = 128, h = 96;
            var t = new Texture2D(w, h, TextureFormat.RGBA32, false);
            for (int y = 0; y < h; y++)
            {
                for (int x = 0; x < w; x++)
                {
                    bool border = x < 8 || x >= w - 8 || y < 8 || y >= h - 8;
                    float n = (Hash(x, y) - 0.5f) * 0.08f;
                    Color c = border
                        ? new Color(0.62f + n, 0.60f + n, 0.56f + n, 1f)
                        : new Color(0.24f + n, 0.36f + n, 0.22f + n, 1f);
                    if (!border && Hash(x / 3, y / 3) > 0.93f)
                        c = (Hash(x, y) > 0.5f) ? new Color(0.90f, 0.34f, 0.36f, 1f) : new Color(0.96f, 0.78f, 0.32f, 1f);
                    t.SetPixel(x, y, c);
                }
            }
            return RegisterTex(t, TextureWrapMode.Clamp);
        }

        private Texture2D MakeRiverBankTexture()
        {
            const int w = 128, h = 64;
            var t = new Texture2D(w, h, TextureFormat.RGBA32, true);
            for (int y = 0; y < h; y++)
            {
                for (int x = 0; x < w; x++)
                {
                    float n = (Hash(x / 2, y / 2) - 0.5f) * 0.14f;
                    bool moss = Hash(x / 6, y / 6) > 0.55f;
                    Color c = moss
                        ? new Color(0.28f + n, 0.38f + n, 0.24f + n, 1f)
                        : new Color(0.46f + n, 0.41f + n, 0.35f + n, 1f);
                    t.SetPixel(x, y, c);
                }
            }
            return RegisterTex(t, TextureWrapMode.Repeat);
        }
    }
}
