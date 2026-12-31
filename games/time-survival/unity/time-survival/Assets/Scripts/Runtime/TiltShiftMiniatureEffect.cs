using UnityEngine;

namespace TimeSurvival.Runtime
{
    /// <summary>
    /// 45-degree tilt-shift miniature photography post-process effect tuned for
    /// Lunar New Year Night dioramas (midnight indigo vignette + lantern bokeh).
    /// </summary>
    [RequireComponent(typeof(Camera))]
    public sealed class TiltShiftMiniatureEffect : MonoBehaviour
    {
        public Shader EffectShader;

        [Range(0f, 1f)] public float FocusY = 0.48f;
        [Range(0.05f, 0.45f)] public float FocusBand = 0.17f;
        [Range(0f, 0.025f)] public float BlurRadius = 0.0085f;
        [Range(0.8f, 1.5f)] public float Saturation = 1.12f;
        [Range(0.9f, 1.3f)] public float Contrast = 1.04f;
        [Range(0f, 0.8f)] public float Vignette = 0.26f;

        private Material _mat;
        private int _tapCount = 8;

        public void ApplyQuality(int qualityTier, bool reducedMotion)
        {
            if (reducedMotion || qualityTier >= 2)
            {
                _tapCount = 0;
                BlurRadius = 0f;
                Vignette = 0.16f;
                Saturation = 1.06f;
                Contrast = 1.02f;
            }
            else if (qualityTier == 1)
            {
                _tapCount = 4;
                BlurRadius = 0.0062f;
                Vignette = 0.22f;
                Saturation = 1.08f;
                Contrast = 1.02f;
            }
            else
            {
                _tapCount = 8;
                BlurRadius = 0.0085f;
                Vignette = 0.26f;
                Saturation = 1.12f;
                Contrast = 1.04f;
            }
        }

        private bool EnsureMaterial()
        {
            if (_mat != null) return true;
            var sh = EffectShader != null ? EffectShader : Resources.Load<Shader>("Shaders/TiltShiftMiniature");
            if (sh == null) sh = Shader.Find("Hidden/TimeSurvival/TiltShiftMiniature");
            if (sh == null || !sh.isSupported) return false;
            _mat = new Material(sh) { hideFlags = HideFlags.HideAndDontSave };
            return true;
        }

        private void OnRenderImage(RenderTexture src, RenderTexture dest)
        {
            if (!EnsureMaterial())
            {
                Graphics.Blit(src, dest);
                return;
            }

            _mat.SetFloat("_FocusY", FocusY);
            _mat.SetFloat("_FocusBand", FocusBand);
            _mat.SetFloat("_BlurRadius", BlurRadius);
            _mat.SetFloat("_Saturation", Saturation);
            _mat.SetFloat("_Contrast", Contrast);
            _mat.SetFloat("_Vignette", Vignette);
            _mat.SetFloat("_TapCount", _tapCount);

            Graphics.Blit(src, dest, _mat);
        }

        private void OnDestroy()
        {
            if (_mat != null)
            {
                Destroy(_mat);
                _mat = null;
            }
        }
    }
}
