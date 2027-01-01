using System;

namespace TimeSurvival.Core
{
    /// <summary>
    /// Fast zero-GC 44x44 weighted Dijkstra flow field (1.0m resolution across 44m x 44m arena).
    /// Bakes obstacle clearance once per map layout and recomputes only when the player enters
    /// a new grid cell (~2-3 times/sec, <0.05ms). Guides 450 enemies smoothly through Paifangs,
    /// Moon Gates, side doors, and across curved arched bridges with zero wall-hugging loops.
    /// </summary>
    public sealed class MapFlowField
    {
        public const int GridSize = 44;
        public const int CellCount = GridSize * GridSize;
        public const float CellSize = 100f; // 1.0m in sim units
        public const float OriginX = -MapLayout.HalfWidth;
        public const float OriginY = -MapLayout.HalfHeight;
        private const int Unreachable = 1_000_000_000;

        private static readonly int[] Dx = { 1, -1, 0, 0, 1, 1, -1, -1 };
        private static readonly int[] Dy = { 0, 0, 1, -1, 1, -1, 1, -1 };
        private static readonly int[] BaseCost = { 10, 10, 10, 10, 14, 14, 14, 14 };

        private readonly bool[] _walkable = new bool[CellCount];
        private readonly int[] _penalty = new int[CellCount];
        private readonly int[] _dist = new int[CellCount];
        private readonly float[] _flowX = new float[CellCount];
        private readonly float[] _flowY = new float[CellCount];
        private readonly float[] _smoothX = new float[CellCount];
        private readonly float[] _smoothY = new float[CellCount];

        // Preallocated binary min-heap (zero per-update GC)
        private readonly int[] _heapNode = new int[CellCount * 4];
        private readonly int[] _heapDist = new int[CellCount * 4];
        private int _heapCount;

        private int _lastTargetCell = -1;

        public MapFlowField(MapLayout map)
        {
            Bake(map);
        }

        private void Bake(MapLayout map)
        {
            // Sample each 1m cell center with slightly generous player-matching clearance (22u)
            for (int gy = 0; gy < GridSize; gy++)
            {
                float wy = OriginY + (gy + 0.5f) * CellSize;
                for (int gx = 0; gx < GridSize; gx++)
                {
                    float wx = OriginX + (gx + 0.5f) * CellSize;
                    int idx = gy * GridSize + gx;
                    _walkable[idx] = map.IsWalkable(wx, wy, 20f);
                }
            }

            // Add gentle wall-hug penalty so enemies naturally center through doorways & bridges
            for (int gy = 0; gy < GridSize; gy++)
            {
                for (int gx = 0; gx < GridSize; gx++)
                {
                    int idx = gy * GridSize + gx;
                    if (!_walkable[idx]) { _penalty[idx] = 0; continue; }
                    bool nearBlocked = false;
                    for (int d = 0; d < 4; d++)
                    {
                        int nx = gx + Dx[d], ny = gy + Dy[d];
                        if (nx < 0 || ny < 0 || nx >= GridSize || ny >= GridSize || !_walkable[ny * GridSize + nx])
                        {
                            nearBlocked = true;
                            break;
                        }
                    }
                    _penalty[idx] = nearBlocked ? 4 : 0;
                }
            }
        }

        private static int ClampGrid(float worldCoord, float origin)
        {
            int g = (int)Math.Floor((worldCoord - origin) / CellSize);
            if (g < 0) return 0;
            if (g >= GridSize) return GridSize - 1;
            return g;
        }

        private int FindNearestWalkableCell(int gx, int gy)
        {
            int start = gy * GridSize + gx;
            if (_walkable[start]) return start;
            for (int r = 1; r <= 5; r++)
            {
                int best = -1;
                int bestDsq = int.MaxValue;
                for (int oy = -r; oy <= r; oy++)
                {
                    int ny = gy + oy;
                    if (ny < 0 || ny >= GridSize) continue;
                    for (int ox = -r; ox <= r; ox++)
                    {
                        int nx = gx + ox;
                        if (nx < 0 || nx >= GridSize) continue;
                        int idx = ny * GridSize + nx;
                        if (!_walkable[idx]) continue;
                        int dsq = ox * ox + oy * oy;
                        if (dsq < bestDsq) { bestDsq = dsq; best = idx; }
                    }
                }
                if (best >= 0) return best;
            }
            return start;
        }

        private void HeapPush(int node, int cost)
        {
            if (_heapCount >= _heapNode.Length) return;
            int i = _heapCount++;
            _heapNode[i] = node;
            _heapDist[i] = cost;
            while (i > 0)
            {
                int p = (i - 1) >> 1;
                if (_heapDist[p] <= _heapDist[i]) break;
                int tn = _heapNode[p]; _heapNode[p] = _heapNode[i]; _heapNode[i] = tn;
                int tc = _heapDist[p]; _heapDist[p] = _heapDist[i]; _heapDist[i] = tc;
                i = p;
            }
        }

        private void HeapPop(out int node, out int cost)
        {
            node = _heapNode[0];
            cost = _heapDist[0];
            _heapCount--;
            if (_heapCount <= 0) return;
            _heapNode[0] = _heapNode[_heapCount];
            _heapDist[0] = _heapDist[_heapCount];
            int i = 0;
            while (true)
            {
                int l = (i << 1) + 1;
                int r = l + 1;
                int s = i;
                if (l < _heapCount && _heapDist[l] < _heapDist[s]) s = l;
                if (r < _heapCount && _heapDist[r] < _heapDist[s]) s = r;
                if (s == i) break;
                int tn = _heapNode[i]; _heapNode[i] = _heapNode[s]; _heapNode[s] = tn;
                int tc = _heapDist[i]; _heapDist[i] = _heapDist[s]; _heapDist[s] = tc;
                i = s;
            }
        }

        public void UpdateTarget(float targetX, float targetY, bool force = false)
        {
            int tgx = ClampGrid(targetX, OriginX);
            int tgy = ClampGrid(targetY, OriginY);
            int root = FindNearestWalkableCell(tgx, tgy);
            if (!force && root == _lastTargetCell) return;
            _lastTargetCell = root;

            for (int i = 0; i < CellCount; i++)
            {
                _dist[i] = Unreachable;
                _flowX[i] = 0f;
                _flowY[i] = 0f;
            }

            _heapCount = 0;
            _dist[root] = 0;
            HeapPush(root, 0);

            while (_heapCount > 0)
            {
                HeapPop(out int cur, out int curDist);
                if (curDist != _dist[cur]) continue;
                int cx = cur % GridSize;
                int cy = cur / GridSize;

                for (int d = 0; d < 8; d++)
                {
                    int ox = Dx[d], oy = Dy[d];
                    int nx = cx + ox, ny = cy + oy;
                    if (nx < 0 || ny < 0 || nx >= GridSize || ny >= GridSize) continue;
                    int nIdx = ny * GridSize + nx;
                    if (!_walkable[nIdx]) continue;

                    // Prevent diagonal corner cutting through solid wall junctions
                    if (d >= 4)
                    {
                        if (!_walkable[cy * GridSize + nx] || !_walkable[ny * GridSize + cx])
                            continue;
                    }

                    int newCost = curDist + BaseCost[d] + _penalty[nIdx];
                    if (newCost < _dist[nIdx])
                    {
                        _dist[nIdx] = newCost;
                        HeapPush(nIdx, newCost);
                    }
                }
            }

            // Compute steepest-descent vector at every reachable cell
            for (int gy = 0; gy < GridSize; gy++)
            {
                for (int gx = 0; gx < GridSize; gx++)
                {
                    int idx = gy * GridSize + gx;
                    if (_dist[idx] >= Unreachable || idx == root) continue;

                    int bestDist = _dist[idx];
                    int bdx = 0, bdy = 0;
                    for (int d = 0; d < 8; d++)
                    {
                        int ox = Dx[d], oy = Dy[d];
                        int nx = gx + ox, ny = gy + oy;
                        if (nx < 0 || ny < 0 || nx >= GridSize || ny >= GridSize) continue;
                        int nIdx = ny * GridSize + nx;
                        if (!_walkable[nIdx]) continue;
                        if (d >= 4 && (!_walkable[gy * GridSize + nx] || !_walkable[ny * GridSize + gx]))
                            continue;
                        if (_dist[nIdx] < bestDist)
                        {
                            bestDist = _dist[nIdx];
                            bdx = ox; bdy = oy;
                        }
                    }

                    if (bdx != 0 || bdy != 0)
                    {
                        float len = (float)Math.Sqrt(bdx * bdx + bdy * bdy);
                        _flowX[idx] = bdx / len;
                        _flowY[idx] = bdy / len;
                    }
                }
            }

            // Gentle smoothing across orthogonal walkable neighbors to eliminate jagged angles
            for (int gy = 0; gy < GridSize; gy++)
            {
                for (int gx = 0; gx < GridSize; gx++)
                {
                    int idx = gy * GridSize + gx;
                    float sx = _flowX[idx] * 2.2f;
                    float sy = _flowY[idx] * 2.2f;
                    if (sx == 0f && sy == 0f)
                    {
                        _smoothX[idx] = 0f; _smoothY[idx] = 0f;
                        continue;
                    }
                    for (int d = 0; d < 4; d++)
                    {
                        int nx = gx + Dx[d], ny = gy + Dy[d];
                        if (nx < 0 || ny < 0 || nx >= GridSize || ny >= GridSize) continue;
                        int nIdx = ny * GridSize + nx;
                        if (!_walkable[nIdx]) continue;
                        // Only blend neighbors going roughly the same direction so corners stay crisp
                        float dot = _flowX[nIdx] * _flowX[idx] + _flowY[nIdx] * _flowY[idx];
                        if (dot > -0.1f)
                        {
                            sx += _flowX[nIdx] * 0.45f;
                            sy += _flowY[nIdx] * 0.45f;
                        }
                    }
                    float len = (float)Math.Sqrt(sx * sx + sy * sy);
                    if (len > 1e-4f) { _smoothX[idx] = sx / len; _smoothY[idx] = sy / len; }
                    else { _smoothX[idx] = _flowX[idx]; _smoothY[idx] = _flowY[idx]; }
                }
            }
        }

        public bool SampleFlow(float worldX, float worldY, out float fx, out float fy)
        {
            int gx = ClampGrid(worldX, OriginX);
            int gy = ClampGrid(worldY, OriginY);
            int idx = gy * GridSize + gx;

            if (_dist[idx] < Unreachable && (_smoothX[idx] != 0f || _smoothY[idx] != 0f))
            {
                fx = _smoothX[idx];
                fy = _smoothY[idx];
                return true;
            }

            // If enemy got nudged into a blocked border cell, pull it smoothly toward the nearest reachable neighbor
            int bestIdx = -1;
            int bestDist = Unreachable;
            for (int r = 1; r <= 3 && bestIdx < 0; r++)
            {
                for (int oy = -r; oy <= r; oy++)
                {
                    int ny = gy + oy;
                    if (ny < 0 || ny >= GridSize) continue;
                    for (int ox = -r; ox <= r; ox++)
                    {
                        int nx = gx + ox;
                        if (nx < 0 || nx >= GridSize) continue;
                        int nIdx = ny * GridSize + nx;
                        if (_dist[nIdx] < bestDist)
                        {
                            bestDist = _dist[nIdx];
                            bestIdx = nIdx;
                        }
                    }
                }
            }

            if (bestIdx >= 0)
            {
                int bx = bestIdx % GridSize;
                int by = bestIdx / GridSize;
                float tx = OriginX + (bx + 0.5f) * CellSize;
                float ty = OriginY + (by + 0.5f) * CellSize;
                float dx = tx - worldX;
                float dy = ty - worldY;
                float len = (float)Math.Sqrt(dx * dx + dy * dy);
                if (len > 1f)
                {
                    fx = dx / len;
                    fy = dy / len;
                    return true;
                }
                fx = _smoothX[bestIdx];
                fy = _smoothY[bestIdx];
                return true;
            }

            fx = 0f;
            fy = 0f;
            return false;
        }

        public bool HasClearLine(float x0, float y0, float x1, float y1)
        {
            float dx = x1 - x0;
            float dy = y1 - y0;
            float dist = (float)Math.Sqrt(dx * dx + dy * dy);
            if (dist < 40f) return true;
            int steps = Math.Max(2, (int)Math.Ceiling(dist / 65f));
            for (int i = 1; i < steps; i++)
            {
                float t = i / (float)steps;
                int gx = ClampGrid(x0 + dx * t, OriginX);
                int gy = ClampGrid(y0 + dy * t, OriginY);
                if (!_walkable[gy * GridSize + gx]) return false;
            }
            return true;
        }

        public bool IsCellReachable(float worldX, float worldY)
        {
            int gx = ClampGrid(worldX, OriginX);
            int gy = ClampGrid(worldY, OriginY);
            return _dist[gy * GridSize + gx] < Unreachable;
        }
    }
}
