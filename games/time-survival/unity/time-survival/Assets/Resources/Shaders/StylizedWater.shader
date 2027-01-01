Shader "TimeSurvival/StylizedWater"
{
    Properties
    {
        _MainTex ("Water Texture", 2D) = "white" {}
        _ShallowColor ("Shallow Color", Color) = (0.18, 0.44, 0.56, 0.88)
        _DeepColor ("Deep Color", Color) = (0.06, 0.19, 0.34, 0.96)
        _FoamColor ("Shore Foam Color", Color) = (0.86, 0.93, 0.96, 0.78)
        _ShimmerColor ("Specular Shimmer Color", Color) = (1.00, 0.86, 0.56, 0.65)
        _Flow ("Flow Speed (XY)", Vector) = (0.045, 0.012, 0.0, 0.0)
        _FoamWidth ("Foam Band Width", Range(0.05, 0.6)) = 0.28
        _ShimmerStrength ("Shimmer Strength", Range(0, 1)) = 0.55
    }

    SubShader
    {
        Tags
        {
            "Queue"="Geometry+50"
            "RenderType"="Transparent"
            "IgnoreProjector"="True"
        }

        Cull Back
        ZWrite Off
        ZTest LEqual
        Offset -2, -2
        Blend SrcAlpha OneMinusSrcAlpha

        Pass
        {
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma target 3.0

            #include "UnityCG.cginc"

            sampler2D _MainTex;
            float4 _MainTex_ST;
            fixed4 _ShallowColor;
            fixed4 _DeepColor;
            fixed4 _FoamColor;
            fixed4 _ShimmerColor;
            float4 _Flow;
            float _FoamWidth;
            float _ShimmerStrength;

            struct appdata
            {
                float4 vertex : POSITION;
                float2 uv : TEXCOORD0;
                float2 uv2 : TEXCOORD1; // uv2.x = normalized shoreDist (0=bank, 1=deep), uv2.y = world edge soft flag
            };

            struct v2f
            {
                float4 pos : SV_POSITION;
                float2 uv : TEXCOORD0;
                float2 shore : TEXCOORD1;
                float3 worldPos : TEXCOORD2;
            };

            v2f vert(appdata v)
            {
                v2f o;
                float4 wp = mul(unity_ObjectToWorld, v.vertex);
                o.pos = mul(UNITY_MATRIX_VP, wp);
                o.uv = TRANSFORM_TEX(v.uv, _MainTex);
                o.shore = v.uv2;
                o.worldPos = wp.xyz;
                return o;
            }

            fixed4 frag(v2f i) : SV_Target
            {
                float t = _Time.y;
                float2 flow = _Flow.xy;

                // Dual-layer cross-flowing watercolor wave sampling with gentle sinusoidal wobble
                float wobbleA = sin(i.worldPos.x * 1.15 + i.worldPos.z * 0.65 + t * 1.35) * 0.025;
                float wobbleB = cos(i.worldPos.z * 1.35 - i.worldPos.x * 0.55 + t * 1.05) * 0.022;

                float2 uvA = i.uv + flow * t + float2(wobbleA, wobbleB * 0.7);
                float2 uvB = i.uv * 1.37 - float2(flow.y * 0.85, -flow.x * 0.65) * t * 0.75 + float2(wobbleB, -wobbleA * 0.8);

                fixed3 texA = tex2D(_MainTex, uvA).rgb;
                fixed3 texB = tex2D(_MainTex, uvB).rgb;
                fixed3 rippleTex = texA * 0.62 + texB * 0.38;

                float shoreDist = saturate(i.shore.x);
                fixed3 waterBase = lerp(_ShallowColor.rgb, _DeepColor.rgb, pow(shoreDist, 0.72));

                // Blend hand-painted watercolor ripple texture without losing calm night value contrast
                float lum = dot(rippleTex, float3(0.299, 0.587, 0.114));
                fixed3 col = waterBase * lerp(0.76, 1.24, lum);
                col = lerp(col, col * rippleTex * 1.35, 0.32);

                // Animated watercolor foam ribbon hugging the shoreline
                float foamWave = sin(i.worldPos.x * 2.2 + i.worldPos.z * 2.0 - t * 2.1) * 0.055
                               + sin(i.worldPos.x * 4.3 - i.worldPos.z * 3.7 + t * 1.6) * 0.028;
                float foamEdge = 1.0 - smoothstep(0.02, _FoamWidth, shoreDist + foamWave);
                float innerRipple = smoothstep(0.32, 0.55, sin(shoreDist * 26.0 - t * 2.6 + foamWave * 8.0)) * (1.0 - smoothstep(0.08, 0.62, shoreDist));
                float foamMask = saturate(foamEdge * 0.82 + innerRipple * 0.35);
                col = lerp(col, _FoamColor.rgb, foamMask * _FoamColor.a);

                // Subtle moonlight & warm lantern specular shimmer glints on ripple crests
                float g1 = sin(i.worldPos.x * 3.1 + i.worldPos.z * 2.4 + t * 1.9 + lum * 4.2);
                float g2 = cos(i.worldPos.x * 2.7 - i.worldPos.z * 3.3 - t * 1.45 + rippleTex.b * 3.5);
                float glint = pow(saturate(g1 * g2), 5.0);
                // Slight extra ripple sheen near water center
                float crestBoost = smoothstep(0.50, 0.82, lum);
                col += _ShimmerColor.rgb * (glint * 0.72 + crestBoost * 0.16) * _ShimmerStrength * smoothstep(0.02, 0.20, shoreDist);

                // Soft feathered edge alpha at immediate shoreline so banks blend naturally into ground
                float alpha = lerp(_ShallowColor.a, _DeepColor.a, shoreDist);
                alpha = max(alpha, foamMask * 0.90);
                alpha *= smoothstep(0.0, 0.09, shoreDist + 0.02);

                return fixed4(col, saturate(alpha));
            }
            ENDCG
        }
    }

    Fallback "Unlit/Texture"
}
