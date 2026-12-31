Shader "Hidden/TimeSurvival/TiltShiftMiniature"
{
    Properties
    {
        _MainTex ("Texture", 2D) = "white" {}
        _FocusY ("Focus Center Y", Range(0, 1)) = 0.48
        _FocusBand ("Sharp Focus Band", Range(0.05, 0.45)) = 0.17
        _BlurRadius ("Blur Radius", Range(0, 0.025)) = 0.0085
        _Saturation ("Miniature Vibrancy", Range(0.8, 1.5)) = 1.12
        _Contrast ("Miniature Contrast", Range(0.9, 1.3)) = 1.04
        _Vignette ("Night Vignette", Range(0, 0.8)) = 0.26
        _TapCount ("Bokeh Taps", Float) = 8
    }

    SubShader
    {
        Cull Off ZWrite Off ZTest Always

        Pass
        {
            CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment frag
            #pragma target 3.0
            #include "UnityCG.cginc"

            sampler2D _MainTex;
            float4 _MainTex_TexelSize;
            float _FocusY;
            float _FocusBand;
            float _BlurRadius;
            float _Saturation;
            float _Contrast;
            float _Vignette;
            float _TapCount;

            fixed4 frag(v2f_img i) : SV_Target
            {
                float2 uv = i.uv;
                fixed4 center = tex2Dlod(_MainTex, float4(uv, 0, 0));

                // Smooth vertical tilt-shift miniature depth-of-field distance
                float dist = saturate((abs(uv.y - _FocusY) - _FocusBand) / max(0.001, 0.5 - _FocusBand));
                float blur = dist * dist * _BlurRadius;

                float aspect = _MainTex_TexelSize.z / max(1.0, _MainTex_TexelSize.w);
                float2 scale = float2(blur / max(0.25, aspect), blur);

                fixed3 col = center.rgb;
                if (_TapCount >= 15.0 && blur > 0.00015)
                {
                    // 16-tap 2-ring bokeh with subtle warm highlight bloom for glowing night lanterns
                    static const float2 taps16[16] = {
                        float2( 0.45,  0.00),
                        float2( 0.22,  0.39),
                        float2(-0.22,  0.39),
                        float2(-0.45,  0.00),
                        float2(-0.22, -0.39),
                        float2( 0.22, -0.39),
                        float2( 0.98,  0.00),
                        float2( 0.79,  0.58),
                        float2( 0.30,  0.93),
                        float2(-0.30,  0.93),
                        float2(-0.79,  0.58),
                        float2(-0.98,  0.00),
                        float2(-0.79, -0.58),
                        float2(-0.30, -0.93),
                        float2( 0.30, -0.93),
                        float2( 0.79, -0.58)
                    };
                    fixed3 sum = center.rgb;
                    fixed3 wSum = fixed3(1, 1, 1);
                    [unroll]
                    for (int k = 0; k < 16; k++)
                    {
                        float2 suv = clamp(uv + taps16[k] * scale, 0.001, 0.999);
                        fixed3 s = tex2Dlod(_MainTex, float4(suv, 0, 0)).rgb;
                        float hi = smoothstep(0.68, 1.0, max(s.r, max(s.g, s.b)));
                        float w = 1.0 + hi * 1.1; // cozy lantern bokeh emphasis
                        sum += s * w;
                        wSum += w;
                    }
                    col = sum / wSum;
                }
                else if (_TapCount >= 7.0 && blur > 0.00015)
                {
                    static const float2 taps8[8] = {
                        float2( 0.85,  0.00),
                        float2( 0.60,  0.60),
                        float2( 0.00,  0.85),
                        float2(-0.60,  0.60),
                        float2(-0.85,  0.00),
                        float2(-0.60, -0.60),
                        float2( 0.00, -0.85),
                        float2( 0.60, -0.60)
                    };
                    fixed3 sum = center.rgb;
                    [unroll]
                    for (int k = 0; k < 8; k++)
                    {
                        float2 suv = clamp(uv + taps8[k] * scale, 0.001, 0.999);
                        sum += tex2Dlod(_MainTex, float4(suv, 0, 0)).rgb;
                    }
                    col = sum / 9.0;
                }
                else if (_TapCount >= 3.5 && blur > 0.00015)
                {
                    static const float2 taps4[4] = {
                        float2( 0.71,  0.71),
                        float2(-0.71,  0.71),
                        float2(-0.71, -0.71),
                        float2( 0.71, -0.71)
                    };
                    fixed3 sum = center.rgb;
                    [unroll]
                    for (int k = 0; k < 4; k++)
                    {
                        float2 suv = clamp(uv + taps4[k] * scale, 0.001, 0.999);
                        sum += tex2Dlod(_MainTex, float4(suv, 0, 0)).rgb;
                    }
                    col = sum / 5.0;
                }

                // Miniature contrast S-curve + vibrant festive hues
                col = saturate((col - 0.5) * _Contrast + 0.5);
                float luma = dot(col, float3(0.299, 0.587, 0.114));
                col = lerp(float3(luma, luma, luma), col, _Saturation);

                // Midnight indigo vignette (#0E183D) matching Lunar New Year night haze
                float2 dv = (uv - 0.5) * float2(1.06, 1.16);
                float vig = saturate(1.0 - dot(dv, dv) * _Vignette * 1.38);
                fixed3 vigCol = fixed3(0.055, 0.095, 0.24);
                col = lerp(vigCol, col, vig);

                return fixed4(col, center.a);
            }
            ENDCG
        }
    }
    Fallback Off
}
