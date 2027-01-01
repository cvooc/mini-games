using System.IO;
using System.Linq;
using TimeSurvival.Runtime;
using UnityEditor;
using UnityEditor.Build.Reporting;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.SceneManagement;

namespace TimeSurvival.Editor
{
    public static class TimeSurvivalEditorTools
    {
        private const string MainScenePath = "Assets/Scenes/Main.scene";
        private const string ArtRoot = "Assets/Resources/Art";
        private const string WebGLOutputDir = "Builds/WebGL";
        private const string FontPath = "Assets/Resources/Fonts/GameFont.ttf";

        [MenuItem("守卫新年大作战/1. 批量设置素材为 Sprite")]
        public static void ConfigureArtSprites()
        {
            if (!Directory.Exists(ArtRoot))
            {
                string msg = $"未发现目录：{ArtRoot}\n请先运行素材生成与切图脚本。";
                if (Application.isBatchMode)
                    Debug.LogError($"[守卫新年大作战] {msg}");
                else
                    EditorUtility.DisplayDialog("未找到素材目录", msg, "知道了");
                return;
            }

            string[] files = Directory.GetFiles(ArtRoot, "*.*", SearchOption.AllDirectories)
                .Where(f => f.EndsWith(".png") || f.EndsWith(".jpg"))
                .ToArray();

            int count = 0;
            AssetDatabase.StartAssetEditing();
            try
            {
                foreach (string rawPath in files)
                {
                    string assetPath = rawPath.Replace("\\", "/");
                    var importer = AssetImporter.GetAtPath(assetPath) as TextureImporter;
                    if (importer == null) continue;

                    bool isFloor = assetPath.EndsWith("floor_m01.png") || assetPath.EndsWith("floor_m02.png") || assetPath.EndsWith("floor_m03.png") || assetPath.EndsWith("water_tile.png");
                    bool isHomeBg = assetPath.Contains("home_bg_");

                    importer.textureType = isFloor ? TextureImporterType.Default : TextureImporterType.Sprite;
                    if (!isFloor)
                    {
                        importer.spriteImportMode = SpriteImportMode.Single;
                        importer.spritePixelsPerUnit = 100f;
                    }
                    importer.alphaIsTransparency = assetPath.EndsWith(".png") && !isFloor;
                    importer.mipmapEnabled = isFloor;
                    importer.isReadable = false;
                    importer.filterMode = FilterMode.Bilinear;
                    importer.wrapMode = isFloor ? TextureWrapMode.Repeat : TextureWrapMode.Clamp;
                    importer.maxTextureSize = isHomeBg ? 1024 : 512;
                    importer.textureCompression = TextureImporterCompression.Compressed;
                    importer.SaveAndReimport();
                    count++;
                }
            }
            finally
            {
                AssetDatabase.StopAssetEditing();
            }

            AssetDatabase.Refresh();
            Debug.Log($"[守卫新年大作战] 已完成 {count} 张立体书剪纸素材的导入配置。");
        }

        [MenuItem("守卫新年大作战/2. 一键搭建 Main 场景")]
        public static void BuildMainScene()
        {
            EnsureFolder("Assets/Scenes");
            EnsureFolder("Assets/Resources/Materials");

            // Save persistent materials so Unity/WebGL always bundles PaperCutLit & Standard shadow variants
            const string paperMatPath = "Assets/Resources/Materials/PaperCutLit.mat";
            var paperShader = AssetDatabase.LoadAssetAtPath<Shader>("Assets/Resources/Shaders/PaperCutLit.shader")
                ?? Shader.Find("TimeSurvival/PaperCutLit");
            if (paperShader != null)
            {
                var paperMat = AssetDatabase.LoadAssetAtPath<Material>(paperMatPath);
                if (paperMat == null)
                {
                    paperMat = new Material(paperShader);
                    AssetDatabase.CreateAsset(paperMat, paperMatPath);
                }
                else paperMat.shader = paperShader;
                paperMat.SetColor("_ShadowLeak", new Color(0.17f, 0.24f, 0.48f, 1f)); // calm moonlit slate-indigo
                paperMat.SetFloat("_Wrap", 0.42f);
                EditorUtility.SetDirty(paperMat);
            }

            const string groundMatPath = "Assets/Resources/Materials/GroundLit.mat";
            var stdShader = Shader.Find("Standard");
            if (stdShader != null)
            {
                var groundMat = AssetDatabase.LoadAssetAtPath<Material>(groundMatPath);
                if (groundMat == null)
                {
                    groundMat = new Material(stdShader);
                    AssetDatabase.CreateAsset(groundMat, groundMatPath);
                }
                else groundMat.shader = stdShader;
                // Dead-matte calm watercolor paper ground (no harsh normal map!)
                groundMat.SetFloat("_Glossiness", 0.0f);
                groundMat.SetFloat("_Metallic", 0f);
                groundMat.SetTexture("_BumpMap", null);
                groundMat.DisableKeyword("_NORMALMAP");
                EditorUtility.SetDirty(groundMat);
            }

            const string waterMatPath = "Assets/Resources/Materials/StylizedWater.mat";
            var waterShader = AssetDatabase.LoadAssetAtPath<Shader>("Assets/Resources/Shaders/StylizedWater.shader")
                ?? Shader.Find("TimeSurvival/StylizedWater");
            if (waterShader != null)
            {
                var waterMat = AssetDatabase.LoadAssetAtPath<Material>(waterMatPath);
                if (waterMat == null)
                {
                    waterMat = new Material(waterShader);
                    AssetDatabase.CreateAsset(waterMat, waterMatPath);
                }
                else waterMat.shader = waterShader;
                var waterTex = AssetDatabase.LoadAssetAtPath<Texture2D>("Assets/Resources/Art/Stage/water_tile.png");
                if (waterTex != null)
                {
                    waterTex.wrapMode = TextureWrapMode.Repeat;
                    waterMat.SetTexture("_MainTex", waterTex);
                }
                waterMat.SetColor("_ShallowColor", new Color(0.18f, 0.44f, 0.56f, 0.88f));
                waterMat.SetColor("_DeepColor", new Color(0.06f, 0.19f, 0.34f, 0.96f));
                waterMat.SetColor("_FoamColor", new Color(0.86f, 0.93f, 0.96f, 0.78f));
                waterMat.SetColor("_ShimmerColor", new Color(1.00f, 0.86f, 0.56f, 0.65f));
                EditorUtility.SetDirty(waterMat);
            }

            const string decalMatPath = "Assets/Resources/Materials/GroundDecal.mat";
            var decalShader = AssetDatabase.LoadAssetAtPath<Shader>("Assets/Resources/Shaders/GroundDecal.shader")
                ?? Shader.Find("TimeSurvival/GroundDecal");
            if (decalShader != null)
            {
                var decalMat = AssetDatabase.LoadAssetAtPath<Material>(decalMatPath);
                if (decalMat == null)
                {
                    decalMat = new Material(decalShader);
                    AssetDatabase.CreateAsset(decalMat, decalMatPath);
                }
                else decalMat.shader = decalShader;
                EditorUtility.SetDirty(decalMat);
            }

            Scene scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);

            // Wide high 45-degree 3D Pop-up Book telephoto miniature camera
            var camGo = new GameObject("Main Camera");
            camGo.tag = "MainCamera";
            var cam = camGo.AddComponent<Camera>();
            cam.clearFlags = CameraClearFlags.SolidColor;
            cam.backgroundColor = new Color(0.075f, 0.125f, 0.259f, 1.0f); // #132042 calm night sky
            cam.fieldOfView = 32f;
            cam.nearClipPlane = 4.0f;
            cam.farClipPlane = 115f;
            camGo.transform.position = new Vector3(0f, 26f, -26f);
            camGo.transform.rotation = Quaternion.Euler(45f, 0f, 0f);
            camGo.AddComponent<AudioListener>();

            var tiltFx = camGo.AddComponent<TiltShiftMiniatureEffect>();
            tiltFx.EffectShader = AssetDatabase.LoadAssetAtPath<Shader>("Assets/Resources/Shaders/TiltShiftMiniature.shader")
                ?? Shader.Find("Hidden/TimeSurvival/TiltShiftMiniature");

            // Soft moonlit directional key light (single shadow pass for crisp 60 FPS WebGL)
            var lightGo = new GameObject("Directional Light");
            var light = lightGo.AddComponent<Light>();
            light.type = LightType.Directional;
            light.color = new Color(0.824f, 0.878f, 1.0f, 1.0f); // #D2E0FF
            light.intensity = 0.96f;
            light.shadows = LightShadows.Soft;
            light.shadowStrength = 0.44f;
            light.shadowBias = 0.03f;
            light.shadowNormalBias = 0.18f;
            lightGo.transform.rotation = Quaternion.Euler(42f, -38f, 0f);

            // EventSystem for UGUI & pointer joystick
            var esGo = new GameObject("EventSystem");
            esGo.AddComponent<EventSystem>();
            esGo.AddComponent<StandaloneInputModule>();

            // GameRoot with all runtime controllers
            var rootGo = new GameObject("GameRoot");
            var world = rootGo.AddComponent<PopupBookWorldView>();
            var audio = rootGo.AddComponent<ProceduralAudioEngine>();
            var ui = rootGo.AddComponent<PortraitUIController>();
            var app = rootGo.AddComponent<GameApp>();
            app.WorldView = world;
            app.AudioEngine = audio;
            app.UiController = ui;

            EditorSceneManager.SaveScene(scene, MainScenePath);

            // Register as build scene #0
            EditorBuildSettings.scenes = new[]
            {
                new EditorBuildSettingsScene(MainScenePath, true)
            };

            // Configure sensible portrait defaults
            PlayerSettings.productName = "守卫新年大作战";
            PlayerSettings.companyName = "MiniGames";
            PlayerSettings.defaultInterfaceOrientation = UIOrientation.Portrait;
            PlayerSettings.allowedAutorotateToPortrait = true;
            PlayerSettings.allowedAutorotateToPortraitUpsideDown = false;
            PlayerSettings.allowedAutorotateToLandscapeLeft = false;
            PlayerSettings.allowedAutorotateToLandscapeRight = false;
            PlayerSettings.defaultScreenWidth = 720;
            PlayerSettings.defaultScreenHeight = 1280;
            PlayerSettings.defaultWebScreenWidth = 540;
            PlayerSettings.defaultWebScreenHeight = 960;

            AssetDatabase.SaveAssets();
            Debug.Log($"[守卫新年大作战] 已自动生成并注册主场景：{MainScenePath}");
        }

        [MenuItem("守卫新年大作战/3. 导出 WebGL 网页测试包")]
        public static void BuildWebGL()
        {
            if (!File.Exists(MainScenePath))
            {
                BuildMainScene();
            }

            if (!File.Exists(FontPath))
            {
                Debug.LogWarning(
                    $"[守卫新年大作战] 提示：未检测到 {FontPath}。WebGL 沙箱无法读取系统字体，如需浏览器中文无方块显示，请放入一份开源中文字体（如思源黑体）命名为 GameFont.ttf。");
            }

            if (EditorUserBuildSettings.activeBuildTarget != BuildTarget.WebGL)
            {
                Debug.Log("[守卫新年大作战] 正在将当前激活平台切换至 WebGL...");
                bool switched = EditorUserBuildSettings.SwitchActiveBuildTarget(BuildTargetGroup.WebGL, BuildTarget.WebGL);
                if (!switched)
                {
                    Debug.LogError("[守卫新年大作战] 切换平台到 WebGL 失败，请确认已在团结 Hub 安装 WebGL Build Support。");
                    if (Application.isBatchMode) EditorApplication.Exit(1);
                    return;
                }
            }

            Directory.CreateDirectory(WebGLOutputDir);

            PlayerSettings.WebGL.template = "PROJECT:PortraitPaper";
            PlayerSettings.WebGL.compressionFormat = WebGLCompressionFormat.Disabled;
            PlayerSettings.WebGL.decompressionFallback = false;
            PlayerSettings.WebGL.dataCaching = false; // avoids IndexedDB DOMException in local/ephemeral browsers
            PlayerSettings.WebGL.exceptionSupport = WebGLExceptionSupport.ExplicitlyThrownExceptionsOnly;

            var options = new BuildPlayerOptions
            {
                scenes = new[] { MainScenePath },
                locationPathName = WebGLOutputDir,
                target = BuildTarget.WebGL,
                options = BuildOptions.None
            };

            BuildReport report = BuildPipeline.BuildPlayer(options);
            if (report.summary.result == BuildResult.Succeeded)
            {
                Debug.Log($"[守卫新年大作战] WebGL 导出成功！输出目录：{Path.GetFullPath(WebGLOutputDir)}\n请运行 unity/serve-webgl.ps1 并在浏览器打开 http://localhost:8080 试玩。");
            }
            else
            {
                Debug.LogError($"[守卫新年大作战] WebGL 导出失败：{report.summary.result}，错误数：{report.summary.totalErrors}");
                if (Application.isBatchMode) EditorApplication.Exit(1);
            }
        }

        public static void ConfigureAudioClips()
        {
            const string audioRoot = "Assets/Resources/Audio";
            if (!Directory.Exists(audioRoot)) return;
            string[] files = Directory.GetFiles(audioRoot, "*.*", SearchOption.AllDirectories)
                .Where(f => f.EndsWith(".wav") || f.EndsWith(".ogg") || f.EndsWith(".mp3"))
                .ToArray();
            int count = 0;
            AssetDatabase.StartAssetEditing();
            try
            {
                foreach (string rawPath in files)
                {
                    string assetPath = rawPath.Replace("\\", "/");
                    var importer = AssetImporter.GetAtPath(assetPath) as AudioImporter;
                    if (importer == null) continue;
                    importer.forceToMono = false;
                    importer.loadInBackground = false;
                    var s = importer.defaultSampleSettings;
                    s.loadType = AudioClipLoadType.CompressedInMemory;
                    s.compressionFormat = AudioCompressionFormat.Vorbis;
                    s.quality = 0.55f;
                    s.sampleRateSetting = AudioSampleRateSetting.PreserveSampleRate;
                    importer.defaultSampleSettings = s;
                    importer.SaveAndReimport();
                    count++;
                }
            }
            finally
            {
                AssetDatabase.StopAssetEditing();
            }
            if (count > 0) Debug.Log($"[守卫新年大作战] 已配置 {count} 个背景音乐的 Vorbis 压缩导入设置。");
        }

        [MenuItem("守卫新年大作战/4. 一键全部执行（素材+场景+WebGL）")]
        public static void BuildAll()
        {
            ConfigureArtSprites();
            ConfigureAudioClips();
            BuildMainScene();
            BuildWebGL();
        }

        private static void EnsureFolder(string path)
        {
            if (AssetDatabase.IsValidFolder(path)) return;
            string parent = Path.GetDirectoryName(path)?.Replace("\\", "/") ?? "Assets";
            string name = Path.GetFileName(path);
            if (!AssetDatabase.IsValidFolder(parent)) EnsureFolder(parent);
            AssetDatabase.CreateFolder(parent, name);
        }
    }
}
