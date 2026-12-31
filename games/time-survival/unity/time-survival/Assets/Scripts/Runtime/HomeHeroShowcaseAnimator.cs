using System.Collections.Generic;
using TimeSurvival.Core;
using UnityEngine;
using UnityEngine.UI;

namespace TimeSurvival.Runtime
{
    /// <summary>
    /// Standalone Home Screen centerpiece showcase & ambient atmosphere animator.
    /// Drives organic multi-state paper-cut idle choreography (breathing sway, playful waddle
    /// with directional frame swapping when available, cheerful hop + attack pose flourish),
    /// orbiting signature weapon charm, rotating sunburst halo, stage-matched drifting ambient
    /// particles (lantern fireflies / market sparks / winter snow & plum petals), and interactive
    /// tap-to-cheer bounce + sparkle burst + festive speech bubble.
    /// </summary>
    public sealed class HomeHeroShowcaseAnimator : MonoBehaviour
    {
        private enum ShowcaseState
        {
            Breathe = 0,
            Waddle,
            HopFlourish,
            TapCheer
        }

        private static readonly string[] CheerLines =
        {
            "新年快乐，福气满满！",
            "招式都热好身啦！",
            "快带我去守岁呀！",
            "今年一定大丰收！",
            "灯亮起来，出发喽！"
        };

        private static readonly Color[] SparkColors =
        {
            new Color(1.00f, 0.84f, 0.34f, 1f),
            new Color(0.95f, 0.30f, 0.24f, 1f),
            new Color(0.18f, 0.72f, 0.64f, 1f),
            new Color(1.00f, 0.96f, 0.84f, 1f),
        };

        private struct AmbientMote
        {
            public RectTransform Rt;
            public Image Img;
            public float BaseX;
            public float Y;
            public float SpeedY;
            public float SwayAmp;
            public float SwayFreq;
            public float Phase;
            public float Spin;
            public float BaseAlpha;
        }

        private struct BurstSpark
        {
            public RectTransform Rt;
            public Image Img;
            public Vector2 Vel;
            public float Spin;
            public float Life;
            public float MaxLife;
        }

        private PopupBookWorldView _worldView;
        private ProceduralAudioEngine _audio;
        private string _stageId = "M01";
        private bool _reducedMotion;

        // Cached sprites (gracefully falls back to _idleSprite for single-sheet heroes)
        private Sprite _idleSprite;
        private Sprite _sideSprite;
        private Sprite _sideWalkSprite;
        private Sprite _attackSprite;

        // Scene refs
        private RectTransform _ambientLayer;
        private RectTransform _raysRt;
        private RectTransform _haloRt;
        private RectTransform _shadowRt;
        private RectTransform _heroRt;
        private Image _heroImg;
        private RectTransform _weaponCharmRt;
        private RectTransform _burstRoot;
        private RectTransform _speechRt;
        private Text _speechTxt;

        private Vector2 _heroBasePos;
        private Vector2 _shadowBaseSize;
        private Vector2 _charmBasePos;

        // State machine
        private ShowcaseState _state = ShowcaseState.Breathe;
        private float _stateTimer;
        private float _stateDuration = 2.8f;
        private float _globalTime;
        private int _cycleIdx;
        private int _cheerIdx;
        private float _speechTimer;
        private bool _hopSparkSpawned;

        private readonly List<AmbientMote> _motes = new List<AmbientMote>();
        private readonly List<BurstSpark> _sparks = new List<BurstSpark>();

        public void Configure(
            PopupBookWorldView worldView,
            ProceduralAudioEngine audio,
            string heroId,
            string stageId,
            bool reducedMotion,
            RectTransform ambientLayer,
            RectTransform raysRt,
            RectTransform haloRt,
            RectTransform shadowRt,
            RectTransform heroRt,
            Image heroImg,
            RectTransform weaponCharmRt,
            RectTransform burstRoot,
            RectTransform speechRt,
            Text speechTxt)
        {
            _worldView = worldView;
            _audio = audio;
            _stageId = string.IsNullOrEmpty(stageId) ? "M01" : stageId;
            _reducedMotion = reducedMotion;

            _ambientLayer = ambientLayer;
            _raysRt = raysRt;
            _haloRt = haloRt;
            _shadowRt = shadowRt;
            _heroRt = heroRt;
            _heroImg = heroImg;
            _weaponCharmRt = weaponCharmRt;
            _burstRoot = burstRoot;
            _speechRt = speechRt;
            _speechTxt = speechTxt;

            if (_heroRt != null) _heroBasePos = _heroRt.anchoredPosition;
            if (_shadowRt != null) _shadowBaseSize = _shadowRt.sizeDelta;
            if (_weaponCharmRt != null) _charmBasePos = _weaponCharmRt.anchoredPosition;

            LoadHeroSprites(heroId);
            if (_heroImg != null && _idleSprite != null) _heroImg.sprite = _idleSprite;
            if (_speechRt != null) _speechRt.localScale = Vector3.zero;

            SpawnAmbientMotes();
        }

        private void LoadHeroSprites(string heroId)
        {
            if (_worldView == null) return;
            if (heroId == "C01")
            {
                _idleSprite = _worldView.LoadSprite("Art/Heroes/C01_front") ?? _worldView.LoadSprite("Art/Heroes/C01_idle");
                _sideSprite = _worldView.LoadSprite("Art/Heroes/C01_side");
                _sideWalkSprite = _worldView.LoadSprite("Art/Heroes/C01_side_walk");
                _attackSprite = _worldView.LoadSprite("Art/Heroes/C01_attack");
            }
            else
            {
                _idleSprite = _worldView.LoadSprite($"Art/Heroes/{heroId}");
                // Auto-discover multi-directional frames if added in the future!
                _sideSprite = _worldView.LoadSprite($"Art/Heroes/{heroId}_side");
                _sideWalkSprite = _worldView.LoadSprite($"Art/Heroes/{heroId}_side_walk");
                _attackSprite = _worldView.LoadSprite($"Art/Heroes/{heroId}_attack");
            }
        }

        public void TriggerTapCheer()
        {
            _state = ShowcaseState.TapCheer;
            _stateTimer = 0f;
            _stateDuration = 1.15f;
            _speechTimer = 2.15f;
            if (_speechTxt != null)
            {
                _speechTxt.text = CheerLines[_cheerIdx % CheerLines.Length];
                _cheerIdx++;
            }
            if (_audio != null) _audio.PlaySealStamp();
            SpawnBurst(12, 220f, 430f);
        }

        private void Update()
        {
            float dt = Mathf.Min(Time.unscaledDeltaTime, 0.05f);
            _globalTime += dt;

            UpdateBackdropAndHalo(dt);
            UpdateAmbientMotes(dt);
            UpdateBurstSparks(dt);
            UpdateSpeechBubble(dt);

            if (_heroRt == null || _heroImg == null) return;

            if (_reducedMotion)
            {
                float breath = Mathf.Sin(_globalTime * 1.8f) * 0.015f;
                _heroRt.localScale = new Vector3(1f + breath, 1f - breath, 1f);
                _heroRt.localRotation = Quaternion.identity;
                _heroRt.anchoredPosition = _heroBasePos;
                return;
            }

            _stateTimer += dt;
            if (_stateTimer >= _stateDuration)
            {
                AdvanceIdleState();
            }

            float hopY = 0f;
            float tiltZ = 0f;
            float scaleX = 1f;
            float scaleY = 1f;
            Sprite activeSpr = _idleSprite;

            switch (_state)
            {
                case ShowcaseState.Breathe:
                {
                    float b = Mathf.Sin(_globalTime * 2.7f);
                    scaleX = 1f + 0.032f * b;
                    scaleY = 1f - 0.032f * b;
                    tiltZ = Mathf.Sin(_globalTime * 1.6f) * 3.2f;
                    hopY = Mathf.Max(0f, Mathf.Sin(_globalTime * 1.35f)) * 4f;
                    break;
                }
                case ShowcaseState.Waddle:
                {
                    float p = Mathf.Clamp01(_stateTimer / _stateDuration);
                    // Smooth left-right playful glance + 2 cute waddle bounces
                    float dirSign = p < 0.5f ? 1f : -1f;
                    float localP = p < 0.5f ? (p * 2f) : ((p - 0.5f) * 2f);
                    float stride = Mathf.Sin(localP * Mathf.PI * 2f);
                    hopY = Mathf.Abs(stride) * 14f;
                    tiltZ = stride * 6.5f;
                    float squash = Mathf.Cos(localP * Mathf.PI * 2f) * 0.03f;
                    scaleX = dirSign * (1f + squash);
                    scaleY = 1f - squash;
                    if (_sideSprite != null)
                    {
                        bool stepB = (Mathf.FloorToInt(_stateTimer * 7f) % 2) == 1;
                        activeSpr = (stepB && _sideWalkSprite != null) ? _sideWalkSprite : _sideSprite;
                    }
                    break;
                }
                case ShowcaseState.HopFlourish:
                {
                    float p = Mathf.Clamp01(_stateTimer / _stateDuration);
                    if (p < 0.16f)
                    {
                        // Anticipation crouch
                        float u = p / 0.16f;
                        scaleX = Mathf.Lerp(1f, 1.12f, u);
                        scaleY = Mathf.Lerp(1f, 0.86f, u);
                        hopY = -6f * u;
                    }
                    else if (p < 0.72f)
                    {
                        // Cheerful parabolic jump + flourish pose
                        float u = (p - 0.16f) / 0.56f;
                        float arc = Mathf.Sin(u * Mathf.PI);
                        hopY = arc * 36f;
                        tiltZ = Mathf.Sin(u * Mathf.PI * 2f) * 5.5f;
                        scaleX = Mathf.Lerp(0.92f, 1.04f, 1f - arc);
                        scaleY = Mathf.Lerp(1.10f, 0.98f, 1f - arc);
                        if (_attackSprite != null) activeSpr = _attackSprite;
                        if (!_hopSparkSpawned && u > 0.35f)
                        {
                            _hopSparkSpawned = true;
                            SpawnBurst(5, 110f, 220f);
                        }
                    }
                    else
                    {
                        // Soft landing cushion
                        float u = (p - 0.72f) / 0.28f;
                        float bounce = Mathf.Sin(u * Mathf.PI);
                        scaleX = 1f + 0.09f * bounce;
                        scaleY = 1f - 0.08f * bounce;
                    }
                    break;
                }
                case ShowcaseState.TapCheer:
                {
                    float p = Mathf.Clamp01(_stateTimer / _stateDuration);
                    float wave = Mathf.Abs(Mathf.Sin(p * Mathf.PI * 2f));
                    hopY = wave * 44f * (1f - p * 0.35f);
                    tiltZ = Mathf.Sin(p * Mathf.PI * 4f) * 8.5f * (1f - p * 0.5f);
                    float elastic = 0.08f * Mathf.Sin(p * Mathf.PI * 5f) * (1f - p);
                    scaleX = 1f + elastic;
                    scaleY = 1f - elastic;
                    if (_attackSprite != null) activeSpr = _attackSprite;
                    break;
                }
            }

            if (activeSpr != null && _heroImg.sprite != activeSpr) _heroImg.sprite = activeSpr;
            _heroRt.anchoredPosition = _heroBasePos + new Vector2(0f, hopY);
            _heroRt.localRotation = Quaternion.Euler(0f, 0f, tiltZ);
            _heroRt.localScale = new Vector3(scaleX, scaleY, 1f);

            // Dynamic grounded pedestal shadow scales inversely with hop height
            if (_shadowRt != null)
            {
                float sFactor = Mathf.Clamp(1f - hopY / 135f, 0.70f, 1.06f);
                _shadowRt.sizeDelta = new Vector2(_shadowBaseSize.x * sFactor, _shadowBaseSize.y * sFactor);
            }
        }

        private void AdvanceIdleState()
        {
            _stateTimer = 0f;
            _hopSparkSpawned = false;
            _cycleIdx = (_cycleIdx + 1) % 3;
            switch (_cycleIdx)
            {
                case 0:
                    _state = ShowcaseState.Breathe;
                    _stateDuration = 2.6f;
                    break;
                case 1:
                    _state = ShowcaseState.Waddle;
                    _stateDuration = 1.55f;
                    break;
                default:
                    _state = ShowcaseState.HopFlourish;
                    _stateDuration = 0.96f;
                    break;
            }
        }

        private void UpdateBackdropAndHalo(float dt)
        {
            if (_raysRt != null && !_reducedMotion)
                _raysRt.Rotate(0f, 0f, -dt * 14f);

            if (_haloRt != null)
            {
                float hs = 1f + 0.055f * Mathf.Sin(_globalTime * 2.1f);
                _haloRt.localScale = new Vector3(hs, hs, 1f);
            }

            if (_weaponCharmRt != null && !_reducedMotion)
            {
                float fx = Mathf.Sin(_globalTime * 1.45f) * 14f;
                float fy = Mathf.Sin(_globalTime * 2.90f) * 11f;
                _weaponCharmRt.anchoredPosition = _charmBasePos + new Vector2(fx, fy);
                _weaponCharmRt.localRotation = Quaternion.Euler(0f, 0f, Mathf.Sin(_globalTime * 2.1f) * 10f);
            }
        }

        private void UpdateSpeechBubble(float dt)
        {
            if (_speechRt == null) return;
            if (_speechTimer > 0f)
            {
                _speechTimer -= dt;
                float targetScale = _speechTimer < 0.25f ? Mathf.Clamp01(_speechTimer / 0.25f) : 1f;
                float cur = _speechRt.localScale.x;
                float next = Mathf.Lerp(cur, targetScale, Mathf.Clamp01(dt * 14f));
                _speechRt.localScale = Vector3.one * next;
            }
            else if (_speechRt.localScale.x > 0.01f)
            {
                _speechRt.localScale = Vector3.zero;
            }
        }

        private void SpawnAmbientMotes()
        {
            if (_ambientLayer == null || _worldView == null) return;
            int count = 16;
            for (int i = 0; i < count; i++)
            {
                var go = new GameObject($"Ambient_{i}");
                go.transform.SetParent(_ambientLayer, false);
                var img = go.AddComponent<Image>();
                img.raycastTarget = false;
                var rt = img.rectTransform;

                float bx = UnityEngine.Random.Range(-335f, 335f);
                float y = UnityEngine.Random.Range(-610f, 610f);
                float speedY;
                float baseAlpha;
                float spin = 0f;

                if (_stageId == "M02")
                {
                    // Warm rising market sparks & tiny festive confetti bits
                    img.sprite = i % 3 == 0 ? null : _worldView.CircleSprite;
                    img.color = i % 2 == 0
                        ? new Color(1.00f, 0.72f, 0.28f, 0.75f)
                        : new Color(1.00f, 0.42f, 0.24f, 0.72f);
                    rt.sizeDelta = i % 3 == 0 ? new Vector2(10f, 6f) : Vector2.one * UnityEngine.Random.Range(7f, 12f);
                    speedY = UnityEngine.Random.Range(28f, 58f);
                    spin = i % 3 == 0 ? UnityEngine.Random.Range(-90f, 90f) : 0f;
                    baseAlpha = 0.74f;
                }
                else if (_stageId == "M03")
                {
                    // Drifting winter snowflakes & crimson plum blossom petals
                    bool isPetal = (i % 4 == 0);
                    img.sprite = _worldView.CircleSprite;
                    img.color = isPetal
                        ? new Color(0.92f, 0.34f, 0.36f, 0.80f)
                        : new Color(0.94f, 0.99f, 1.00f, 0.72f);
                    rt.sizeDelta = isPetal ? new Vector2(11f, 7f) : Vector2.one * UnityEngine.Random.Range(6f, 11f);
                    speedY = -UnityEngine.Random.Range(24f, 48f);
                    spin = isPetal ? UnityEngine.Random.Range(-110f, 110f) : 0f;
                    baseAlpha = isPetal ? 0.80f : 0.68f;
                }
                else
                {
                    // M01 花灯街: soft golden glowing lantern fireflies floating upward
                    img.sprite = _worldView.CircleSprite;
                    img.color = i % 3 == 0
                        ? new Color(1.00f, 0.94f, 0.70f, 0.78f)
                        : new Color(1.00f, 0.78f, 0.30f, 0.70f);
                    rt.sizeDelta = Vector2.one * UnityEngine.Random.Range(8f, 15f);
                    speedY = UnityEngine.Random.Range(18f, 42f);
                    baseAlpha = 0.72f;
                }

                rt.anchoredPosition = new Vector2(bx, y);
                _motes.Add(new AmbientMote
                {
                    Rt = rt,
                    Img = img,
                    BaseX = bx,
                    Y = y,
                    SpeedY = speedY,
                    SwayAmp = UnityEngine.Random.Range(14f, 34f),
                    SwayFreq = UnityEngine.Random.Range(0.7f, 1.5f),
                    Phase = UnityEngine.Random.Range(0f, Mathf.PI * 2f),
                    Spin = spin,
                    BaseAlpha = baseAlpha
                });
            }
        }

        private void UpdateAmbientMotes(float dt)
        {
            for (int i = 0; i < _motes.Count; i++)
            {
                var m = _motes[i];
                if (m.Rt == null) continue;
                m.Y += m.SpeedY * dt;
                if (m.SpeedY > 0f && m.Y > 640f) m.Y = -640f;
                else if (m.SpeedY < 0f && m.Y < -640f) m.Y = 640f;

                float x = m.BaseX + Mathf.Sin(_globalTime * m.SwayFreq + m.Phase) * m.SwayAmp;
                m.Rt.anchoredPosition = new Vector2(x, m.Y);
                if (Mathf.Abs(m.Spin) > 0.1f) m.Rt.Rotate(0f, 0f, m.Spin * dt);

                Color c = m.Img.color;
                c.a = m.BaseAlpha * (0.55f + 0.45f * Mathf.Sin(_globalTime * 2.4f + m.Phase));
                m.Img.color = c;
                _motes[i] = m;
            }
        }

        private void SpawnBurst(int count, float minSpd, float maxSpd)
        {
            if (_burstRoot == null) return;
            for (int i = 0; i < count; i++)
            {
                var go = new GameObject($"Spark_{i}");
                go.transform.SetParent(_burstRoot, false);
                var img = go.AddComponent<Image>();
                img.raycastTarget = false;
                img.color = SparkColors[i % SparkColors.Length];
                if (i % 2 == 0 && _worldView != null) img.sprite = _worldView.CircleSprite;

                var rt = img.rectTransform;
                rt.anchoredPosition = new Vector2(UnityEngine.Random.Range(-28f, 28f), UnityEngine.Random.Range(0f, 40f));
                rt.sizeDelta = i % 2 == 0 ? Vector2.one * UnityEngine.Random.Range(10f, 16f) : new Vector2(14f, 8f);
                float ang = UnityEngine.Random.Range(25f, 155f) * Mathf.Deg2Rad;
                float spd = UnityEngine.Random.Range(minSpd, maxSpd);
                _sparks.Add(new BurstSpark
                {
                    Rt = rt,
                    Img = img,
                    Vel = new Vector2(Mathf.Cos(ang) * spd, Mathf.Sin(ang) * spd + 60f),
                    Spin = UnityEngine.Random.Range(-360f, 360f),
                    Life = UnityEngine.Random.Range(0.65f, 1.05f),
                    MaxLife = 1.05f
                });
            }
        }

        private void UpdateBurstSparks(float dt)
        {
            for (int i = _sparks.Count - 1; i >= 0; i--)
            {
                var sp = _sparks[i];
                sp.Life -= dt;
                if (sp.Life <= 0f || sp.Rt == null)
                {
                    if (sp.Rt != null) Destroy(sp.Rt.gameObject);
                    _sparks.RemoveAt(i);
                    continue;
                }
                sp.Vel.y -= 520f * dt;
                sp.Rt.anchoredPosition += sp.Vel * dt;
                sp.Rt.Rotate(0f, 0f, sp.Spin * dt);
                Color c = sp.Img.color;
                c.a = Mathf.Clamp01(sp.Life / 0.35f);
                sp.Img.color = c;
                _sparks[i] = sp;
            }
        }
    }
}
