// Enka.Network API 客户端：自定义 UA、TTL 缓存、错误码映射
using System.Net;
using System.Text;
using System.Text.Json;

namespace RelicForge;

sealed class EnkaFetchResult
{
    public bool Ok;
    public string Uid;
    public string RawJson;
    public int Ttl;
    public long FetchedAt;
    public bool Cached;
    public bool Stale;
    public string StaleReason;
    public string ErrorCode;
    public string ErrorMessage;
    public int RetryAfter;
}

sealed class EnkaClient
{
    const string UserAgent = "relic-forge/1.0 (+local desktop app; Enka API docs compliant)";
    static readonly TimeSpan RequestTimeout = TimeSpan.FromSeconds(25);

    readonly HttpClient _http;

    public EnkaClient()
    {
        var handler = new HttpClientHandler
        {
            AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate | DecompressionMethods.Brotli,
        };
        _http = new HttpClient(handler) { Timeout = RequestTimeout };
        _http.DefaultRequestHeaders.TryAddWithoutValidation("User-Agent", UserAgent);
        _http.DefaultRequestHeaders.TryAddWithoutValidation("Accept", "application/json");
    }

    static bool IsValidUid(string uid)
        => !string.IsNullOrEmpty(uid) && uid.Length >= 9 && uid.Length <= 10 && uid.All(char.IsDigit);

    static string CacheFile(string uid) => Path.Combine(AppPaths.CacheDir, $"enka-{uid}.json");

    public async Task<EnkaFetchResult> FetchAsync(string uid, bool force, CancellationToken ct)
    {
        uid = (uid ?? "").Trim();
        var res = new EnkaFetchResult { Uid = uid };

        if (!IsValidUid(uid))
        {
            res.ErrorCode = "invalid_uid";
            res.ErrorMessage = "UID 需要是 9~10 位纯数字";
            return res;
        }

        var staleCache = TryReadCache(uid);

        // ---- 磁盘缓存：严格按接口 ttl ----
        if (!force && staleCache != null)
        {
            long now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            if (now < staleCache.Value.FetchedAt + (long)staleCache.Value.Ttl * 1000)
            {
                res.Ok = true;
                res.RawJson = staleCache.Value.Raw;
                res.Ttl = staleCache.Value.Ttl;
                res.FetchedAt = staleCache.Value.FetchedAt;
                res.Cached = true;
                return res;
            }
        }

        try
        {
            using var req = new HttpRequestMessage(HttpMethod.Get, $"https://enka.network/api/uid/{uid}/");
            using var resp = await _http.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, ct);
            string body = await resp.Content.ReadAsStringAsync(ct);

            if (resp.StatusCode == HttpStatusCode.OK)
            {
                int ttl = 60;
                string realUid = uid;
                try
                {
                    using var doc = JsonDocument.Parse(body);
                    if (doc.RootElement.TryGetProperty("ttl", out var t) && t.TryGetInt32(out var tv)) ttl = Math.Max(0, tv);
                    if (doc.RootElement.TryGetProperty("uid", out var u) && u.ValueKind == JsonValueKind.String)
                        realUid = u.GetString() ?? uid;
                }
                catch
                {
                    res.ErrorCode = "bad_response";
                    res.ErrorMessage = "Enka 返回的数据不是合法 JSON";
                    return res;
                }

                long now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
                res.Ok = true;
                res.Uid = realUid;
                res.RawJson = body;
                res.Ttl = ttl;
                res.FetchedAt = now;
                res.Cached = false;
                WriteCache(realUid, now, ttl, body);
                return res;
            }

            res.ErrorCode = resp.StatusCode switch
            {
                HttpStatusCode.BadRequest => "invalid_uid",
                HttpStatusCode.NotFound => body.Contains("profile_unavailable") ? "profile_unavailable" : "not_found",
                HttpStatusCode.TooManyRequests => "rate_limited",
                >= HttpStatusCode.InternalServerError => "server",
                _ => "server",
            };
            res.ErrorMessage = resp.StatusCode switch
            {
                HttpStatusCode.BadRequest => "UID 格式不合法（需要 9~10 位数字）",
                HttpStatusCode.NotFound => body.Contains("profile_unavailable")
                    ? "该玩家的角色展柜未公开（游戏内 设置 → 隐私 → 展示柜 需要打开）"
                    : "没有找到这个 UID，或玩家未公开角色展柜",
                HttpStatusCode.TooManyRequests => "Enka 请求过于频繁，请稍后再试",
                >= HttpStatusCode.InternalServerError => "Enka 服务器暂时不可用，请稍后再试",
                _ => $"Enka 返回了异常状态码 {(int)resp.StatusCode}",
            };
            if (resp.StatusCode == HttpStatusCode.TooManyRequests && resp.Headers.RetryAfter?.Delta is TimeSpan ra)
                res.RetryAfter = (int)ra.TotalSeconds;
            return FallbackOrError(res, staleCache);
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            res.ErrorCode = "cancelled";
            res.ErrorMessage = "请求已取消";
            return res;
        }
        catch (TaskCanceledException)
        {
            res.ErrorCode = "timeout";
            res.ErrorMessage = "连接 Enka 超时，请检查网络后重试";
            return FallbackOrError(res, staleCache);
        }
        catch (HttpRequestException ex)
        {
            res.ErrorCode = "network";
            res.ErrorMessage = "无法连接 Enka.Network：" + ex.Message;
            return FallbackOrError(res, staleCache);
        }
        catch (Exception ex)
        {
            res.ErrorCode = "network";
            res.ErrorMessage = "请求失败：" + ex.Message;
            return FallbackOrError(res, staleCache);
        }
    }

    static EnkaFetchResult FallbackOrError(EnkaFetchResult res, CacheEntry? staleCache)
    {
        if (staleCache != null && res.ErrorCode is "timeout" or "network" or "rate_limited" or "server")
        {
            return new EnkaFetchResult
            {
                Ok = true,
                Uid = res.Uid,
                RawJson = staleCache.Value.Raw,
                Ttl = staleCache.Value.Ttl,
                FetchedAt = staleCache.Value.FetchedAt,
                Cached = true,
                Stale = true,
                StaleReason = res.ErrorMessage,
            };
        }
        return res;
    }

    readonly record struct CacheEntry(string Raw, int Ttl, long FetchedAt);

    static CacheEntry? TryReadCache(string uid)
    {
        try
        {
            string f = CacheFile(uid);
            if (!File.Exists(f)) return null;
            string text = File.ReadAllText(f, Encoding.UTF8);
            using var doc = JsonDocument.Parse(text);
            var root = doc.RootElement;
            if (!root.TryGetProperty("fetchedAt", out var fa) || !fa.TryGetInt64(out long fetchedAt)) return null;
            if (!root.TryGetProperty("ttl", out var tv) || !tv.TryGetInt32(out int ttl)) return null;
            if (!root.TryGetProperty("raw", out var raw)) return null;
            string rawJson = raw.GetRawText();
            if (string.IsNullOrEmpty(rawJson) || rawJson.Length < 10) return null;
            return new CacheEntry(rawJson, ttl, fetchedAt);
        }
        catch { return null; }
    }

    static void WriteCache(string uid, long fetchedAt, int ttl, string rawJson)
    {
        try
        {
            string text = $"{{\"fetchedAt\":{fetchedAt},\"ttl\":{ttl},\"raw\":{rawJson}}}";
            File.WriteAllText(CacheFile(uid), text, Encoding.UTF8);
        }
        catch (Exception ex) { AppPaths.Log("写缓存失败：" + ex.Message); }
    }
}
