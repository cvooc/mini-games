using System;

namespace TimeSurvival.Core
{
    /// <summary>
    /// Deterministic XorShift32 PRNG stream.
    /// </summary>
    public sealed class RngStream
    {
        private uint _state;

        public RngStream(uint seed)
        {
            _state = seed == 0u ? 0x6D2B79F5u : seed;
        }

        public uint NextUInt()
        {
            uint x = _state;
            x ^= x << 13;
            x ^= x >> 17;
            x ^= x << 5;
            _state = x == 0u ? 0xA3C59AC3u : x;
            return _state;
        }

        /// <summary>Returns integer in [0, maxExclusive).</summary>
        public int Range(int maxExclusive)
        {
            if (maxExclusive <= 1) return 0;
            return (int)(NextUInt() % (uint)maxExclusive);
        }

        /// <summary>Returns integer in [minInclusive, maxExclusive).</summary>
        public int Range(int minInclusive, int maxExclusive)
        {
            if (maxExclusive <= minInclusive) return minInclusive;
            return minInclusive + Range(maxExclusive - minInclusive);
        }

        /// <summary>Returns float in [0, 1).</summary>
        public float NextFloat()
        {
            return (NextUInt() & 0x00FFFFFFu) / 16777216.0f;
        }

        public float Range(float minInclusive, float maxInclusive)
        {
            return minInclusive + NextFloat() * (maxInclusive - minInclusive);
        }

        public bool Chance(float probability)
        {
            if (probability <= 0f) return false;
            if (probability >= 1f) return true;
            return NextFloat() < probability;
        }
    }

    /// <summary>
    /// Four isolated deterministic substreams matching docs/02 §0: Spawn, Cards, Chests, Drops.
    /// </summary>
    public sealed class DeterministicRng
    {
        public RngStream Spawn { get; }
        public RngStream Cards { get; }
        public RngStream Chests { get; }
        public RngStream Drops { get; }

        public DeterministicRng(uint seed)
        {
            Spawn = new RngStream(seed ^ 0x9E3779B9u);
            Cards = new RngStream(seed ^ 0x85EBCA6Bu);
            Chests = new RngStream(seed ^ 0xC2B2AE35u);
            Drops = new RngStream(seed ^ 0x27D4EB2Fu);
        }
    }
}
