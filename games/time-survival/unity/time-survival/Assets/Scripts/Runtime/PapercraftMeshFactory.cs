using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

namespace TimeSurvival.Runtime
{
    /// <summary>
    /// Procedural 3D pop-up papercraft geometry factory inspired by xikhar/papercraft structures.md:
    /// - Folded volume houses (gable box fold, two-tier pagoda prism, paifang arch, night market stall)
    /// - Cardstock base stand tab (half-cross buttress) grounding standees at y = 0
    /// - 8-sided miniature Chinese paper lantern mesh
    /// - 3D pleated red-gold paper fan sweep arc for W01/WE01
    /// Zero colliders anywhere (WebGL Physics-stripped safe).
    /// </summary>
    public static class PapercraftMeshFactory
    {
        public static Mesh CreateBoxMesh(Vector3 size, Vector3 center)
        {
            float hx = size.x * 0.5f, hy = size.y * 0.5f, hz = size.z * 0.5f;
            var verts = new Vector3[]
            {
                // Front (-Z)
                center + new Vector3(-hx, -hy, -hz), center + new Vector3(-hx,  hy, -hz), center + new Vector3( hx,  hy, -hz), center + new Vector3( hx, -hy, -hz),
                // Back (+Z)
                center + new Vector3( hx, -hy,  hz), center + new Vector3( hx,  hy,  hz), center + new Vector3(-hx,  hy,  hz), center + new Vector3(-hx, -hy,  hz),
                // Left (-X)
                center + new Vector3(-hx, -hy,  hz), center + new Vector3(-hx,  hy,  hz), center + new Vector3(-hx,  hy, -hz), center + new Vector3(-hx, -hy, -hz),
                // Right (+X)
                center + new Vector3( hx, -hy, -hz), center + new Vector3( hx,  hy, -hz), center + new Vector3( hx,  hy,  hz), center + new Vector3( hx, -hy,  hz),
                // Top (+Y)
                center + new Vector3(-hx,  hy, -hz), center + new Vector3(-hx,  hy,  hz), center + new Vector3( hx,  hy,  hz), center + new Vector3( hx,  hy, -hz),
            };
            var tris = new[]
            {
                0,1,2, 0,2,3,
                4,5,6, 4,6,7,
                8,9,10, 8,10,11,
                12,13,14, 12,14,15,
                16,17,18, 16,18,19
            };
            var mesh = new Mesh { name = "FoldedBox", vertices = verts, triangles = tris };
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            return mesh;
        }

        public static Mesh CreateGableRoofMesh(float w, float d, float roofH, float overhang)
        {
            float hw = w * 0.5f + overhang;
            float hd = d * 0.5f + overhang;
            float ridgeH = roofH;

            var verts = new Vector3[]
            {
                // Front slope (-Z facing camera)
                new Vector3(-hw, 0f, -hd), new Vector3(-hw, ridgeH, 0f), new Vector3( hw, ridgeH, 0f), new Vector3( hw, 0f, -hd),
                // Back slope (+Z)
                new Vector3( hw, 0f,  hd), new Vector3( hw, ridgeH, 0f), new Vector3(-hw, ridgeH, 0f), new Vector3(-hw, 0f,  hd),
                // Left gable triangle
                new Vector3(-hw, 0f,  hd), new Vector3(-hw, ridgeH, 0f), new Vector3(-hw, 0f, -hd),
                // Right gable triangle
                new Vector3( hw, 0f, -hd), new Vector3( hw, ridgeH, 0f), new Vector3( hw, 0f,  hd),
                // Bottom overhang soffit
                new Vector3(-hw, 0f,  hd), new Vector3(-hw, 0f, -hd), new Vector3( hw, 0f, -hd), new Vector3( hw, 0f,  hd),
            };
            var tris = new[]
            {
                0,1,2, 0,2,3,
                4,5,6, 4,6,7,
                8,9,10,
                11,12,13,
                14,15,16, 14,16,17
            };
            var mesh = new Mesh { name = "GableRoof", vertices = verts, triangles = tris };
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            return mesh;
        }

        public static Mesh CreatePyramidRoofMesh(float w, float d, float roofH, float overhang)
        {
            float hw = w * 0.5f + overhang;
            float hd = d * 0.5f + overhang;
            var apex = new Vector3(0f, roofH, 0f);
            var fl = new Vector3(-hw, 0f, -hd);
            var fr = new Vector3( hw, 0f, -hd);
            var br = new Vector3( hw, 0f,  hd);
            var bl = new Vector3(-hw, 0f,  hd);

            var verts = new[]
            {
                fl, apex, fr,
                fr, apex, br,
                br, apex, bl,
                bl, apex, fl,
                bl, fl, fr, br
            };
            var tris = new[]
            {
                0,1,2, 3,4,5, 6,7,8, 9,10,11,
                12,13,14, 12,14,15
            };
            var mesh = new Mesh { name = "PyramidRoof", vertices = verts, triangles = tris };
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            return mesh;
        }

        public static Mesh CreateCardstockBaseTabMesh()
        {
            // Small folded triangular paper foot buttress behind/under standee base at y = 0
            var verts = new[]
            {
                new Vector3(-0.34f, 0.01f,  0.00f),
                new Vector3( 0.34f, 0.01f,  0.00f),
                new Vector3( 0.00f, 0.01f,  0.40f),
                new Vector3( 0.00f, 0.24f,  0.00f),
            };
            var tris = new[]
            {
                0,2,1,
                0,3,2,
                2,3,1,
                1,3,0
            };
            var mesh = new Mesh { name = "PaperBaseTab", vertices = verts, triangles = tris };
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            return mesh;
        }

        public static Mesh CreateMiniLanternMesh()
        {
            // 8-sided faceted Chinese paper lantern with top/bottom taper
            const int segs = 8;
            var verts = new List<Vector3>();
            var tris = new List<int>();
            float[] ys = { -0.45f, -0.22f, 0.22f, 0.45f };
            float[] rs = { 0.16f, 0.44f, 0.44f, 0.16f };

            for (int r = 0; r < ys.Length; r++)
            {
                for (int s = 0; s < segs; s++)
                {
                    float a = s * Mathf.PI * 2f / segs;
                    verts.Add(new Vector3(Mathf.Cos(a) * rs[r], ys[r], Mathf.Sin(a) * rs[r]));
                }
            }
            for (int r = 0; r < ys.Length - 1; r++)
            {
                for (int s = 0; s < segs; s++)
                {
                    int sn = (s + 1) % segs;
                    int a = r * segs + s;
                    int b = r * segs + sn;
                    int c = (r + 1) * segs + sn;
                    int d = (r + 1) * segs + s;
                    tris.Add(a); tris.Add(c); tris.Add(b);
                    tris.Add(a); tris.Add(d); tris.Add(c);
                }
            }
            // Caps
            int botCenter = verts.Count; verts.Add(new Vector3(0f, -0.48f, 0f));
            int topCenter = verts.Count; verts.Add(new Vector3(0f,  0.48f, 0f));
            for (int s = 0; s < segs; s++)
            {
                int sn = (s + 1) % segs;
                tris.Add(botCenter); tris.Add(s); tris.Add(sn);
                int tr = (ys.Length - 1) * segs;
                tris.Add(topCenter); tris.Add(tr + sn); tris.Add(tr + s);
            }

            var mesh = new Mesh { name = "MiniLantern8", vertices = verts.ToArray(), triangles = tris.ToArray() };
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            return mesh;
        }

        public static Mesh CreatePleatedFanArcMesh(int pleats = 9, float innerR = 0.25f, float outerR = 1.45f, float arcDeg = 104f)
        {
            var verts = new List<Vector3>();
            var tris = new List<int>();
            float startRad = -arcDeg * 0.5f * Mathf.Deg2Rad;
            float step = arcDeg * Mathf.Deg2Rad / pleats;

            for (int i = 0; i <= pleats; i++)
            {
                float a = startRad + i * step;
                float zFold = (i % 2 == 0) ? 0.06f : -0.06f; // real zig-zag pleated paper thickness!
                verts.Add(new Vector3(Mathf.Cos(a) * innerR, zFold * 0.3f, Mathf.Sin(a) * innerR));
                verts.Add(new Vector3(Mathf.Cos(a) * outerR, zFold, Mathf.Sin(a) * outerR));
            }
            for (int i = 0; i < pleats; i++)
            {
                int v0 = i * 2;
                int v1 = v0 + 1;
                int v2 = v0 + 2;
                int v3 = v0 + 3;
                tris.Add(v0); tris.Add(v1); tris.Add(v3);
                tris.Add(v0); tris.Add(v3); tris.Add(v2);
                // Back face
                tris.Add(v0); tris.Add(v3); tris.Add(v1);
                tris.Add(v0); tris.Add(v2); tris.Add(v3);
            }

            var mesh = new Mesh { name = "PleatedFanArc", vertices = verts.ToArray(), triangles = tris.ToArray() };
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            return mesh;
        }

        public static GameObject CreateFoldedBuilding(
            string name,
            int variant,
            Material wallMat,
            Material redRoofMat,
            Material jadeRoofMat,
            Material woodMat,
            Material goldMat,
            Material windowGlowMat,
            Material lanternGlowMat,
            Mesh lanternMesh,
            out Vector3 lanternWorldLocalPos)
        {
            var root = new GameObject(name);
            lanternWorldLocalPos = new Vector3(0f, 2.2f, -1.35f);

            int v = Mathf.Abs(variant) % 4;
            if (v == 0)
            {
                // Variant 0: Red-Eave Courtyard Shop (BoxFold + gable roof + glowing paper windows)
                AddPart(root, "Walls", CreateBoxMesh(new Vector3(2.4f, 1.9f, 1.9f), new Vector3(0f, 0.95f, 0f)), wallMat);
                AddPart(root, "Roof", CreateGableRoofMesh(2.4f, 1.9f, 1.15f, 0.38f), redRoofMat, new Vector3(0f, 1.9f, 0f));
                AddPart(root, "Ridge", CreateBoxMesh(new Vector3(3.2f, 0.14f, 0.18f), new Vector3(0f, 3.05f, 0f)), goldMat);
                AddPart(root, "Awning", CreateBoxMesh(new Vector3(2.2f, 0.10f, 0.55f), new Vector3(0f, 1.25f, -1.12f)), woodMat);
                // Glowing warm yellow windows
                AddPart(root, "WinL", CreateBoxMesh(new Vector3(0.55f, 0.55f, 0.08f), new Vector3(-0.62f, 0.85f, -0.96f)), windowGlowMat, castShadows: false);
                AddPart(root, "WinR", CreateBoxMesh(new Vector3(0.55f, 0.55f, 0.08f), new Vector3( 0.62f, 0.85f, -0.96f)), windowGlowMat, castShadows: false);
                AddPart(root, "WinTop", CreateBoxMesh(new Vector3(0.50f, 0.38f, 0.08f), new Vector3(0f, 1.56f, -0.96f)), windowGlowMat, castShadows: false);
                AddPart(root, "Lantern", lanternMesh, lanternGlowMat, new Vector3(-0.98f, 1.38f, -1.32f), new Vector3(0.42f, 0.50f, 0.42f), castShadows: false);
                lanternWorldLocalPos = new Vector3(-0.98f, 1.45f, -1.55f);
            }
            else if (v == 1)
            {
                // Variant 1: Two-Tier Pagoda Pavilion (Stacked Prisms + jade/red roofs + finial)
                AddPart(root, "BaseWall", CreateBoxMesh(new Vector3(2.3f, 1.5f, 2.3f), new Vector3(0f, 0.75f, 0f)), wallMat);
                AddPart(root, "LowerRoof", CreatePyramidRoofMesh(2.3f, 2.3f, 0.72f, 0.45f), jadeRoofMat, new Vector3(0f, 1.5f, 0f));
                AddPart(root, "UpperWall", CreateBoxMesh(new Vector3(1.55f, 1.05f, 1.55f), new Vector3(0f, 2.35f, 0f)), wallMat);
                AddPart(root, "UpperRoof", CreatePyramidRoofMesh(1.55f, 1.55f, 0.92f, 0.42f), redRoofMat, new Vector3(0f, 2.86f, 0f));
                AddPart(root, "Finial", CreateBoxMesh(new Vector3(0.22f, 0.48f, 0.22f), new Vector3(0f, 3.92f, 0f)), goldMat);
                // Glowing window bands on both tiers
                AddPart(root, "Win1", CreateBoxMesh(new Vector3(1.4f, 0.48f, 0.08f), new Vector3(0f, 0.78f, -1.16f)), windowGlowMat, castShadows: false);
                AddPart(root, "Win2", CreateBoxMesh(new Vector3(0.9f, 0.44f, 0.08f), new Vector3(0f, 2.36f, -0.79f)), windowGlowMat, castShadows: false);
                AddPart(root, "Lantern", lanternMesh, lanternGlowMat, new Vector3(0.96f, 1.28f, -1.36f), new Vector3(0.42f, 0.50f, 0.42f), castShadows: false);
                lanternWorldLocalPos = new Vector3(0.96f, 1.35f, -1.6f);
            }
            else if (v == 2)
            {
                // Variant 2: Festival Paifang Arch (2 folded piers + plaque + roof + hanging lantern)
                AddPart(root, "PillarL", CreateBoxMesh(new Vector3(0.42f, 2.55f, 0.42f), new Vector3(-0.98f, 1.28f, 0f)), redRoofMat);
                AddPart(root, "PillarR", CreateBoxMesh(new Vector3(0.42f, 2.55f, 0.42f), new Vector3( 0.98f, 1.28f, 0f)), redRoofMat);
                AddPart(root, "BaseL", CreateBoxMesh(new Vector3(0.62f, 0.32f, 0.62f), new Vector3(-0.98f, 0.16f, 0f)), wallMat);
                AddPart(root, "BaseR", CreateBoxMesh(new Vector3(0.62f, 0.32f, 0.62f), new Vector3( 0.98f, 0.16f, 0f)), wallMat);
                AddPart(root, "Beam", CreateBoxMesh(new Vector3(2.65f, 0.44f, 0.48f), new Vector3(0f, 2.42f, 0f)), goldMat);
                AddPart(root, "Plaque", CreateBoxMesh(new Vector3(0.92f, 0.34f, 0.54f), new Vector3(0f, 2.42f, 0f)), windowGlowMat, castShadows: false);
                AddPart(root, "Roof", CreateGableRoofMesh(2.7f, 0.62f, 0.72f, 0.36f), redRoofMat, new Vector3(0f, 2.64f, 0f));
                AddPart(root, "Lantern", lanternMesh, lanternGlowMat, new Vector3(0f, 1.88f, -0.05f), new Vector3(0.48f, 0.56f, 0.48f), castShadows: false);
                lanternWorldLocalPos = new Vector3(0f, 1.88f, -0.4f);
            }
            else
            {
                // Variant 3: Night Market Stall (wooden counter + warm orange roof + glowing lamp)
                AddPart(root, "Counter", CreateBoxMesh(new Vector3(2.2f, 0.92f, 1.35f), new Vector3(0f, 0.46f, 0f)), woodMat);
                AddPart(root, "PostL", CreateBoxMesh(new Vector3(0.16f, 1.95f, 0.16f), new Vector3(-0.98f, 0.98f, -0.56f)), redRoofMat);
                AddPart(root, "PostR", CreateBoxMesh(new Vector3(0.16f, 1.95f, 0.16f), new Vector3( 0.98f, 0.98f, -0.56f)), redRoofMat);
                AddPart(root, "PostBL", CreateBoxMesh(new Vector3(0.16f, 1.95f, 0.16f), new Vector3(-0.98f, 0.98f,  0.56f)), redRoofMat);
                AddPart(root, "PostBR", CreateBoxMesh(new Vector3(0.16f, 1.95f, 0.16f), new Vector3( 0.98f, 0.98f,  0.56f)), redRoofMat);
                AddPart(root, "Roof", CreateGableRoofMesh(2.2f, 1.45f, 0.68f, 0.36f), goldMat, new Vector3(0f, 1.92f, 0f));
                AddPart(root, "Goods", CreateBoxMesh(new Vector3(1.55f, 0.24f, 0.65f), new Vector3(0f, 1.02f, -0.10f)), wallMat);
                AddPart(root, "Lantern", lanternMesh, lanternGlowMat, new Vector3(0f, 1.62f, -0.68f), new Vector3(0.46f, 0.54f, 0.46f), castShadows: false);
                lanternWorldLocalPos = new Vector3(0f, 1.65f, -0.95f);
            }

            return root;
        }

        private static GameObject AddPart(
            GameObject parent,
            string name,
            Mesh mesh,
            Material mat,
            Vector3 localPos = default,
            Vector3? localScale = null,
            bool castShadows = true)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent.transform, false);
            go.transform.localPosition = localPos;
            go.transform.localScale = localScale ?? Vector3.one;
            var mf = go.AddComponent<MeshFilter>();
            mf.sharedMesh = mesh;
            var mr = go.AddComponent<MeshRenderer>();
            mr.sharedMaterial = mat;
            mr.shadowCastingMode = castShadows ? ShadowCastingMode.On : ShadowCastingMode.Off;
            mr.receiveShadows = castShadows;
            return go;
        }
    }
}
