using System;
using UnityEngine;

namespace TimeSurvival.Runtime
{
    /// <summary>
    /// Live-tunable camera, tilt-shift, scale (meters), and lighting settings exposed
    /// by the in-game debug panel with one-click JSON export for exact handoff.
    /// </summary>
    [Serializable]
    public sealed class DioramaDebugConfig
    {
        public float cameraTiltDeg = 45f;
        public float cameraDistanceM = 36.8f;
        public float cameraFov = 32f;
        public float cameraOffsetZM = 0f;
        public float tiltShiftBlur = 0.0085f;
        public float tiltShiftFocusBand = 0.17f;
        public float heroScale = 1.0f;
        public float enemyScale = 1.0f;
        public float propScale = 1.0f;
        public float lightIntensity = 0.96f;

        public string ToJson() => JsonUtility.ToJson(this, true);

        public void ResetDefaults()
        {
            cameraTiltDeg = 45f;
            cameraDistanceM = 36.8f;
            cameraFov = 32f;
            cameraOffsetZM = 0f;
            tiltShiftBlur = 0.0085f;
            tiltShiftFocusBand = 0.17f;
            heroScale = 1.0f;
            enemyScale = 1.0f;
            propScale = 1.0f;
            lightIntensity = 0.96f;
        }
    }
}
