// UI 资源定位：优先开发目录，其次 exe 同级 ui/，最后从嵌入的 ui.zip 解包
using System.IO.Compression;
using System.Reflection;
using System.Security.Cryptography;

namespace RelicForge;

static class UiAssets
{
    public static string Resolve(string explicitDir, bool dev)
    {
        // 1) 命令行 --ui
        if (!string.IsNullOrWhiteSpace(explicitDir))
        {
            string full = Path.GetFullPath(explicitDir);
            if (File.Exists(Path.Combine(full, "index.html"))) return full;
            throw new InvalidOperationException("--ui 指定的目录里没有 index.html：" + full);
        }

        // 2) 环境变量（开发热更新）
        string env = Environment.GetEnvironmentVariable("RELICFORGE_UI_DIR");
        if (!string.IsNullOrWhiteSpace(env))
        {
            string full = Path.GetFullPath(env);
            if (File.Exists(Path.Combine(full, "index.html"))) return full;
        }

        // 3) exe 同级 ui/（便携目录模式）
        string exeDir = AppContext.BaseDirectory;
        string side = Path.Combine(exeDir, "ui");
        if (File.Exists(Path.Combine(side, "index.html"))) return side;

        // 4) 嵌入的 ui.zip
        var asm = Assembly.GetExecutingAssembly();
        using var stream = asm.GetManifestResourceStream("ui.zip")
            ?? throw new InvalidOperationException(
                "UI 资源缺失：请用 build.ps1 构建，或用 --ui 指定 ui 目录，或设置 RELICFORGE_UI_DIR。");

        using var ms = new MemoryStream();
        stream.CopyTo(ms);
        byte[] zipBytes = ms.ToArray();
        string hash;
        using (var sha = SHA256.Create())
            hash = Convert.ToHexString(sha.ComputeHash(zipBytes)).Substring(0, 12).ToLowerInvariant();

        string target = Path.Combine(AppPaths.DataDir, "ui", hash);
        string marker = Path.Combine(target, "index.html");
        if (File.Exists(marker)) return target;

        Directory.CreateDirectory(target);
        using var zip = new ZipArchive(new MemoryStream(zipBytes), ZipArchiveMode.Read);
        foreach (var entry in zip.Entries)
        {
            if (entry.FullName.EndsWith("/")) continue;
            string rel = entry.FullName.Replace('/', Path.DirectorySeparatorChar);
            string dest = Path.GetFullPath(Path.Combine(target, rel));
            if (!dest.StartsWith(Path.GetFullPath(target) + Path.DirectorySeparatorChar,
                    StringComparison.OrdinalIgnoreCase))
                continue; // 防 zip slip
            Directory.CreateDirectory(Path.GetDirectoryName(dest)!);
            entry.ExtractToFile(dest, overwrite: true);
        }
        if (!File.Exists(marker)) throw new InvalidOperationException("UI 解包失败：缺少 index.html");
        return target;
    }
}
