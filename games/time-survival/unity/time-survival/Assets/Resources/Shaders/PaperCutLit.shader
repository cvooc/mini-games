Shader "TimeSurvival/PaperCutLit"
{
    Properties
    {
        [PerRendererData] _MainTex ("Sprite Texture", 2D) = "white" {}
        _Color ("Tint", Color) = (1,1,1,1)
        _ShadowLeak ("Shadow Leak Color", Color) = (0.17, 0.24, 0.48, 1) // calm moonlit slate-indigo
        _Cutoff ("Alpha Cutoff", Range(0, 1)) = 0.45
        _Wrap ("Paper Light Wrap", Range(0, 1)) = 0.42
    }

    SubShader
    {
        Tags
        {
            "Queue"="AlphaTest"
            "RenderType"="TransparentCutout"
            "IgnoreProjector"="True"
            "PreviewType"="Plane"
            "CanUseSpriteAtlas"="True"
        }

        Cull Off
        Lighting On
        ZWrite On

        CGPROGRAM
        #pragma surface surf PaperCut alphatest:_Cutoff addshadow fullforwardshadows vertex:vert nofog
        #pragma target 3.0

        sampler2D _MainTex;
        fixed4 _Color;
        fixed4 _ShadowLeak;
        half _Wrap;

        struct Input
        {
            float2 uv_MainTex;
            fixed4 color;
        };

        void vert(inout appdata_full v, out Input o)
        {
            UNITY_INITIALIZE_OUTPUT(Input, o);
            o.color = v.color * _Color;
        }

        inline fixed4 LightingPaperCut(SurfaceOutput s, half3 lightDir, half atten)
        {
            // Dead-matte double-sided wrap diffuse (zero specular, per xikhar/papercraft)
            half ndotl = abs(dot(s.Normal, lightDir));
            half front = saturate((ndotl + _Wrap) / (1.0 + _Wrap));
#ifdef UNITY_PASS_FORWARDADD
            // Point lights (golden lanterns) fall off cleanly to zero outside range
            fixed3 lit = s.Albedo * _LightColor0.rgb * (front * atten);
#else
            // Main moonlight leaks luminous navy (#26368A) into shadows instead of grey/black
            fixed3 shadowed = lerp(_ShadowLeak.rgb, fixed3(1.0, 1.0, 1.0), atten);
            fixed3 lit = s.Albedo * _LightColor0.rgb * front * shadowed;
#endif
            return fixed4(lit, s.Alpha);
        }

        void surf(Input IN, inout SurfaceOutput o)
        {
            fixed4 c = tex2D(_MainTex, IN.uv_MainTex) * IN.color;
            o.Albedo = c.rgb;
            o.Alpha = c.a;
        }
        ENDCG
    }

    Fallback "Transparent/Cutout/Diffuse"
}
