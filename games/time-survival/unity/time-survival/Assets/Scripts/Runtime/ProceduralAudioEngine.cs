using System;
using System.Collections.Generic;
using UnityEngine;

namespace TimeSurvival.Runtime
{
    public enum BgmTrack
    {
        None = 0,
        Home = 1,
        Battle = 2,
        Boss = 3
    }

    /// <summary>
    /// WebGL-safe procedural PCM audio synthesizer.
    /// Does NOT use OnAudioFilterRead (unsupported in WebGL). All waveforms are pre-generated
    /// via AudioClip.Create + SetData at startup and played through a 16-voice AudioSource pool.
    /// </summary>
    public sealed class ProceduralAudioEngine : MonoBehaviour
    {
        private const int SampleRate = 22050;
        private const int SfxPoolSize = 16;

        public bool SfxEnabled { get; private set; } = true;
        public bool BgmEnabled { get; private set; } = true;

        private AudioSource _bgmSource;
        private readonly List<AudioSource> _sfxPool = new List<AudioSource>();
        private int _nextVoice;
        private bool _available;
        private bool _ducked;
        private bool _userGestureUnlocked;
        private BgmTrack _currentTrack = BgmTrack.None;

        private readonly Dictionary<string, AudioClip> _sfxClips = new Dictionary<string, AudioClip>();
        private readonly Dictionary<BgmTrack, AudioClip> _bgmClips = new Dictionary<BgmTrack, AudioClip>();
        private readonly Dictionary<string, float> _lastPlayedTime = new Dictionary<string, float>();
        private int _pickupCombo;
        private float _lastPickupTime = -10f;

        private static readonly float[] PentatonicHz = { 523.25f, 587.33f, 659.25f, 783.99f, 880.00f, 1046.50f };

        public void Initialize(bool sfxEnabled, bool bgmEnabled)
        {
            SfxEnabled = sfxEnabled;
            BgmEnabled = bgmEnabled;

            try
            {
                _bgmSource = gameObject.AddComponent<AudioSource>();
                _bgmSource.loop = true;
                _bgmSource.playOnAwake = false;
                _bgmSource.volume = BgmEnabled ? 0.34f : 0f;

                for (int i = 0; i < SfxPoolSize; i++)
                {
                    var src = gameObject.AddComponent<AudioSource>();
                    src.loop = false;
                    src.playOnAwake = false;
                    _sfxPool.Add(src);
                }

                BuildSfxClips();
                BuildBgmClips();
#if UNITY_WEBGL && !UNITY_EDITOR
                _userGestureUnlocked = false;
#else
                _userGestureUnlocked = true;
#endif
                _available = true;
            }
            catch (Exception ex)
            {
                Debug.LogWarning($"[Audio] Fallback silent mode: {ex.Message}");
                _available = false;
            }
        }

        private void Update()
        {
#if UNITY_WEBGL && !UNITY_EDITOR
            if (!_userGestureUnlocked && (Input.anyKeyDown || Input.GetMouseButtonDown(0) || Input.touchCount > 0))
            {
                _userGestureUnlocked = true;
                if (_available && BgmEnabled && _currentTrack != BgmTrack.None && !_bgmSource.isPlaying && _bgmSource.clip != null)
                {
                    UpdateBgmVolume();
                    _bgmSource.Play();
                }
            }
#endif
        }

        public void SetSettings(bool sfxEnabled, bool bgmEnabled)
        {
            SfxEnabled = sfxEnabled;
            BgmEnabled = bgmEnabled;
            if (!_available) return;

            UpdateBgmVolume();
            if (!BgmEnabled && _bgmSource.isPlaying)
                _bgmSource.Pause();
            else if (BgmEnabled && _currentTrack != BgmTrack.None && !_bgmSource.isPlaying)
                _bgmSource.UnPause();
        }

        public void SetDucked(bool ducked)
        {
            _ducked = ducked;
            UpdateBgmVolume();
        }

        private void UpdateBgmVolume()
        {
            if (_bgmSource == null) return;
            if (!BgmEnabled) { _bgmSource.volume = 0f; return; }
            _bgmSource.volume = _ducked ? 0.12f : 0.34f;
        }

        public void PlayBgm(BgmTrack track)
        {
            if (!_available || _currentTrack == track) return;
            _currentTrack = track;
            if (track == BgmTrack.None)
            {
                _bgmSource.Stop();
                return;
            }
            if (_bgmClips.TryGetValue(track, out var clip))
            {
                _bgmSource.clip = clip;
                UpdateBgmVolume();
                if (BgmEnabled && _userGestureUnlocked) _bgmSource.Play();
            }
        }

        public void PlaySfx(string key, float volume = 0.65f, float pitch = 1.0f, float cooldownSec = 0.045f)
        {
            if (!_available || !SfxEnabled) return;
            if (!_sfxClips.TryGetValue(key, out var clip)) return;

            float now = Time.unscaledTime;
            if (_lastPlayedTime.TryGetValue(key, out float last) && now - last < cooldownSec)
                return;
            _lastPlayedTime[key] = now;

            var src = _sfxPool[_nextVoice];
            _nextVoice = (_nextVoice + 1) % _sfxPool.Count;
            src.pitch = Mathf.Clamp(pitch, 0.6f, 1.8f);
            src.volume = Mathf.Clamp01(volume);
            src.PlayOneShot(clip);
        }

        public void PlayPickupXp()
        {
            float now = Time.unscaledTime;
            if (now - _lastPickupTime > 0.45f) _pickupCombo = 0;
            else _pickupCombo = Mathf.Min(_pickupCombo + 1, 5);
            _lastPickupTime = now;

            float pitch = PentatonicHz[_pickupCombo] / PentatonicHz[0];
            PlaySfx("pickup", 0.35f, pitch, 0.055f);
        }

        public void PlayUiTap() => PlaySfx("tap", 0.50f, 1.0f, 0.04f);
        public void PlaySealStamp() => PlaySfx("seal", 0.70f, 1.0f, 0.05f);
        public void PlayPageFlip() => PlaySfx("flip", 0.45f, 1.0f, 0.05f);

        private void BuildSfxClips()
        {
            _sfxClips["tap"] = MakeTone("tap", 0.055f, 680f, 440f, WaveKind.Triangle, 0.35f);
            _sfxClips["seal"] = MakeTone("seal", 0.14f, 190f, 72f, WaveKind.Sine, 0.65f, noiseMix: 0.18f);
            _sfxClips["flip"] = MakeNoiseBurst("flip", 0.09f, 0.28f, highPass: 0.5f);
            _sfxClips["slash"] = MakeNoiseBurst("slash", 0.11f, 0.30f, highPass: 0.35f);
            _sfxClips["shot"] = MakeTone("shot", 0.07f, 740f, 320f, WaveKind.Triangle, 0.28f);
            _sfxClips["hit"] = MakeNoiseBurst("hit", 0.055f, 0.24f, highPass: 0.6f);
            _sfxClips["defeat"] = MakeTone("defeat", 0.11f, 360f, 130f, WaveKind.Square, 0.20f, noiseMix: 0.20f);
            _sfxClips["explosion"] = MakeNoiseBurst("explosion", 0.26f, 0.45f, highPass: 0.08f);
            _sfxClips["pickup"] = MakeTone("pickup", 0.08f, 523.25f, 659.25f, WaveKind.Sine, 0.35f);
            _sfxClips["fortune"] = MakeArpeggio("fortune", new[] { 659.25f, 783.99f, 1046.5f }, 0.055f, 0.38f);
            _sfxClips["heal"] = MakeArpeggio("heal", new[] { 440f, 523.25f, 659.25f }, 0.08f, 0.40f);
            _sfxClips["levelup"] = MakeArpeggio("levelup", new[] { 523.25f, 659.25f, 783.99f, 1046.5f }, 0.075f, 0.45f);
            _sfxClips["chest"] = MakeArpeggio("chest", new[] { 523.25f, 659.25f, 783.99f, 880f, 1046.5f }, 0.085f, 0.50f);
            _sfxClips["evolve"] = MakeArpeggio("evolve", new[] { 523.25f, 659.25f, 783.99f, 1046.5f, 1318.5f }, 0.11f, 0.55f);
            _sfxClips["warn"] = MakeArpeggio("warn", new[] { 392f, 293.66f, 392f }, 0.11f, 0.45f);
            _sfxClips["player_hit"] = MakeTone("player_hit", 0.16f, 180f, 65f, WaveKind.Saw, 0.38f);
            _sfxClips["revive"] = MakeArpeggio("revive", new[] { 392f, 523.25f, 659.25f, 783.99f, 1046.5f }, 0.09f, 0.52f);
        }

        private void BuildBgmClips()
        {
            // Load freshly synthesized Public Domain Chinese New Year orchestral arrangements:
            //   bgm_home   -> 《彩云追月》 (Ren Guang 1935, d. 1941)
            //   bgm_battle -> 《金蛇狂舞》 (Nie Er 1934, d. 1935; from 《倒八板》)
            //   bgm_boss   -> 《金蛇狂舞·急板鼓乐》
            // Fall back to lightweight procedural loops only if Resources/Audio is absent.
            var homeClip = Resources.Load<AudioClip>("Audio/bgm_home");
            var battleClip = Resources.Load<AudioClip>("Audio/bgm_battle");
            var bossClip = Resources.Load<AudioClip>("Audio/bgm_boss");

            _bgmClips[BgmTrack.Home] = homeClip != null ? homeClip : MakeMelodyLoop("bgm_home", 96f,
                new[] { 523.25f, 587.33f, 659.25f, 523.25f, 783.99f, 659.25f, 587.33f, 0f,
                        440.00f, 523.25f, 587.33f, 440.00f, 659.25f, 587.33f, 523.25f, 0f },
                new[] { 130.81f, 196.00f, 130.81f, 196.00f, 164.81f, 196.00f, 130.81f, 196.00f },
                0.18f, soft: true);

            _bgmClips[BgmTrack.Battle] = battleClip != null ? battleClip : MakeMelodyLoop("bgm_battle", 118f,
                new[] { 523.25f, 659.25f, 783.99f, 659.25f, 880.00f, 783.99f, 659.25f, 587.33f,
                        523.25f, 587.33f, 659.25f, 783.99f, 659.25f, 523.25f, 440.00f, 523.25f,
                        783.99f, 880.00f, 1046.5f, 880.00f, 783.99f, 659.25f, 783.99f, 659.25f,
                        587.33f, 659.25f, 523.25f, 440.00f, 523.25f, 587.33f, 659.25f, 523.25f },
                new[] { 130.81f, 130.81f, 196.00f, 196.00f, 146.83f, 146.83f, 196.00f, 196.00f },
                0.20f, soft: false);

            _bgmClips[BgmTrack.Boss] = bossClip != null ? bossClip : MakeMelodyLoop("bgm_boss", 132f,
                new[] { 587.33f, 659.25f, 783.99f, 880.00f, 783.99f, 659.25f, 587.33f, 523.25f,
                        587.33f, 783.99f, 880.00f, 1046.5f, 880.00f, 783.99f, 659.25f, 587.33f },
                new[] { 146.83f, 220.00f, 146.83f, 220.00f, 174.61f, 220.00f, 196.00f, 146.83f },
                0.23f, soft: false);
        }

        private enum WaveKind { Sine, Triangle, Square, Saw }

        private static float SampleWave(WaveKind kind, float phase)
        {
            float s = phase - Mathf.Floor(phase);
            switch (kind)
            {
                case WaveKind.Sine: return Mathf.Sin(s * Mathf.PI * 2f);
                case WaveKind.Triangle: return 1f - 4f * Mathf.Abs(s - 0.5f);
                case WaveKind.Square: return s < 0.5f ? 0.8f : -0.8f;
                case WaveKind.Saw: return 2f * s - 1f;
                default: return 0f;
            }
        }

        private static AudioClip MakeTone(string name, float dur, float startHz, float endHz, WaveKind kind, float amp, float noiseMix = 0f)
        {
            int samples = Mathf.Max(128, (int)(SampleRate * dur));
            var data = new float[samples];
            float phase = 0f;
            var rng = new System.Random(name.GetHashCode());
            for (int i = 0; i < samples; i++)
            {
                float t = (float)i / samples;
                float hz = Mathf.Lerp(startHz, endHz, t);
                phase += hz / SampleRate;
                float env = Mathf.Sin(Mathf.Min(1f, t * 14f) * Mathf.PI * 0.5f) * (1f - t) * (1f - t);
                float w = SampleWave(kind, phase);
                if (noiseMix > 0f) w = w * (1f - noiseMix) + ((float)rng.NextDouble() * 2f - 1f) * noiseMix;
                data[i] = Mathf.Clamp(w * env * amp, -1f, 1f);
            }
            var clip = AudioClip.Create(name, samples, 1, SampleRate, false);
            clip.SetData(data, 0);
            return clip;
        }

        private static AudioClip MakeNoiseBurst(string name, float dur, float amp, float highPass)
        {
            int samples = Mathf.Max(128, (int)(SampleRate * dur));
            var data = new float[samples];
            var rng = new System.Random(name.GetHashCode() + 37);
            float prev = 0f;
            for (int i = 0; i < samples; i++)
            {
                float t = (float)i / samples;
                float n = (float)rng.NextDouble() * 2f - 1f;
                float filtered = Mathf.Lerp(prev * 0.85f + n * 0.15f, n - prev * 0.65f, highPass);
                prev = n;
                float env = Mathf.Min(1f, t * 18f) * Mathf.Pow(1f - t, 1.5f);
                data[i] = Mathf.Clamp(filtered * env * amp, -1f, 1f);
            }
            var clip = AudioClip.Create(name, samples, 1, SampleRate, false);
            clip.SetData(data, 0);
            return clip;
        }

        private static AudioClip MakeArpeggio(string name, float[] notes, float noteDur, float amp)
        {
            int noteSamples = Mathf.Max(64, (int)(SampleRate * noteDur));
            int total = noteSamples * notes.Length;
            var data = new float[total];
            float phase = 0f;
            for (int n = 0; n < notes.Length; n++)
            {
                float hz = notes[n];
                for (int i = 0; i < noteSamples; i++)
                {
                    float t = (float)i / noteSamples;
                    phase += hz / SampleRate;
                    float env = Mathf.Min(1f, t * 12f) * Mathf.Pow(1f - t, 0.9f);
                    float w = SampleWave(WaveKind.Triangle, phase) * 0.7f + SampleWave(WaveKind.Sine, phase * 2f) * 0.3f;
                    data[n * noteSamples + i] = Mathf.Clamp(w * env * amp, -1f, 1f);
                }
            }
            var clip = AudioClip.Create(name, total, 1, SampleRate, false);
            clip.SetData(data, 0);
            return clip;
        }

        private static AudioClip MakeMelodyLoop(string name, float bpm, float[] melody, float[] bass, float amp, bool soft)
        {
            float stepSec = 60f / bpm * 0.5f; // eighth note
            int stepSamples = Mathf.Max(64, (int)(SampleRate * stepSec));
            int total = stepSamples * melody.Length;
            var data = new float[total];
            float mPhase = 0f, bPhase = 0f;

            for (int s = 0; s < melody.Length; s++)
            {
                float mHz = melody[s];
                float bHz = bass[(s / 2) % bass.Length];
                bool drum = !soft && (s % 4 == 0);
                for (int i = 0; i < stepSamples; i++)
                {
                    float t = (float)i / stepSamples;
                    float sample = 0f;
                    if (mHz > 1f)
                    {
                        mPhase += mHz / SampleRate;
                        float env = Mathf.Min(1f, t * 16f) * Mathf.Pow(1f - t, soft ? 1.2f : 1.0f);
                        float wave = soft
                            ? SampleWave(WaveKind.Sine, mPhase) * 0.75f + SampleWave(WaveKind.Triangle, mPhase) * 0.25f
                            : SampleWave(WaveKind.Triangle, mPhase) * 0.65f + SampleWave(WaveKind.Sine, mPhase * 2f) * 0.25f;
                        sample += wave * env * 0.65f;
                    }
                    bPhase += bHz / SampleRate;
                    float bEnv = (s % 2 == 0) ? (1f - t * 0.5f) : (0.5f - t * 0.4f);
                    sample += SampleWave(WaveKind.Sine, bPhase) * Mathf.Max(0f, bEnv) * 0.35f;

                    if (drum && t < 0.22f)
                    {
                        float dt = t / 0.22f;
                        sample += Mathf.Sin(dt * dt * 28f * Mathf.PI) * (1f - dt) * 0.32f;
                    }

                    data[s * stepSamples + i] = Mathf.Clamp(sample * amp, -1f, 1f);
                }
            }

            var clip = AudioClip.Create(name, total, 1, SampleRate, false);
            clip.SetData(data, 0);
            return clip;
        }
    }
}
