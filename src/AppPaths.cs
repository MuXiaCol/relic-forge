// 路径、轻量状态文件与日志
using System.Text;

namespace RelicForge;

static class AppPaths
{
    public static string DataDir
    {
        get
        {
            string dir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "relic-forge");
            Directory.CreateDirectory(dir);
            return dir;
        }
    }

    public static string StateFile => Path.Combine(DataDir, "state.json");
    public static string WindowFile => Path.Combine(DataDir, "window.json");
    public static string LogFile => Path.Combine(DataDir, "app.log");
    public static string CacheDir
    {
        get
        {
            string dir = Path.Combine(DataDir, "cache");
            Directory.CreateDirectory(dir);
            return dir;
        }
    }

    public static string WebViewUdf
    {
        get
        {
            string dir = Path.Combine(DataDir, "WebView2");
            Directory.CreateDirectory(dir);
            return dir;
        }
    }

    public static void Log(string message)
    {
        try
        {
            string line = $"{DateTime.Now:yyyy-MM-dd HH:mm:ss.fff}  {message}{Environment.NewLine}";
            // 日志超过 2MB 时从头截断（不删除文件，保持可追踪）
            var fi = new FileInfo(LogFile);
            if (fi.Exists && fi.Length > 2 * 1024 * 1024)
            {
                var tail = File.ReadAllText(LogFile, Encoding.UTF8);
                int cut = Math.Max(0, tail.Length - 1024 * 1024);
                File.WriteAllText(LogFile, tail[cut..], Encoding.UTF8);
            }
            File.AppendAllText(LogFile, line, Encoding.UTF8);
        }
        catch { }
    }
}

sealed class WindowPrefs
{
    public int X { get; set; } = int.MinValue;
    public int Y { get; set; } = int.MinValue;
    public int W { get; set; } = 1180;
    public int H { get; set; } = 840;
    public bool Dark { get; set; }

    public static WindowPrefs Load()
    {
        try
        {
            if (!File.Exists(AppPaths.WindowFile)) return new WindowPrefs();
            return System.Text.Json.JsonSerializer.Deserialize<WindowPrefs>(
                       File.ReadAllText(AppPaths.WindowFile, Encoding.UTF8)) ?? new WindowPrefs();
        }
        catch { return new WindowPrefs(); }
    }

    public void Save()
    {
        try
        {
            File.WriteAllText(AppPaths.WindowFile,
                System.Text.Json.JsonSerializer.Serialize(this), Encoding.UTF8);
        }
        catch { }
    }
}

static class StateStore
{
    public static string Load()
    {
        try
        {
            if (!File.Exists(AppPaths.StateFile)) return null;
            return File.ReadAllText(AppPaths.StateFile, Encoding.UTF8);
        }
        catch { return null; }
    }

    public static void Save(string json)
    {
        try
        {
            if (string.IsNullOrWhiteSpace(json)) return;
            // 防呆：只接受 JSON 对象，且限制 8MB
            if (json.Length > 8 * 1024 * 1024) return;
            using var doc = System.Text.Json.JsonDocument.Parse(json);
            if (doc.RootElement.ValueKind != System.Text.Json.JsonValueKind.Object) return;
            File.WriteAllText(AppPaths.StateFile, json, Encoding.UTF8);
        }
        catch { }
    }

    public static void ClearCache()
    {
        try
        {
            foreach (var f in Directory.GetFiles(AppPaths.CacheDir, "*.json"))
            {
                try { File.WriteAllText(f, "{}", Encoding.UTF8); } catch { }
            }
        }
        catch { }
    }
}
