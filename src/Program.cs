// relic-forge 入口
using System.Text.Json;

namespace RelicForge;

static class Program
{
    [STAThread]
    static int Main(string[] args)
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.SetHighDpiMode(HighDpiMode.PerMonitorV2);

        var opt = new AppOptions();
        for (int i = 0; i < args.Length; i++)
        {
            switch (args[i].ToLowerInvariant())
            {
                case "--dev": opt.Dev = true; break;
                case "--dark": opt.Dark = true; break;
                case "--light": opt.Dark = false; break;
                case "--demo": opt.Demo = true; break;
                case "--ui": opt.UiDir = Next(args, ref i); break;
                case "--uid": opt.Uid = Next(args, ref i); break;
                case "--scene": opt.Scene = Next(args, ref i); break;
                case "--screenshot": opt.ShotPath = Next(args, ref i); break;
                case "--width": opt.Width = ParseInt(Next(args, ref i), 1180); break;
                case "--height": opt.Height = ParseInt(Next(args, ref i), 840); break;
                case "--help":
                case "-h":
                    MessageBox.Show(
                        "圣遗物工坊 relic-forge\n\n" +
                        "  relic-forge.exe                        正常启动\n" +
                        "  relic-forge.exe --demo                启动并加载内置示例\n" +
                        "  relic-forge.exe --dark                以深色主题启动\n" +
                        "  relic-forge.exe --ui <目录>           指定 UI 目录（开发用）\n" +
                        "  relic-forge.exe --screenshot <png>    渲染后截图并退出（QA 用）\n" +
                        "  relic-forge.exe --scene <名称>        截图场景：data/dust/synth/rank/settings\n\n" +
                        "环境变量：RELICFORGE_DEVTOOLS=1 打开开发者工具；RELICFORGE_UI_DIR 指定 UI 目录",
                        "圣遗物工坊", MessageBoxButtons.OK, MessageBoxIcon.Information);
                    return 0;
                default:
                    if (args[i].StartsWith("-")) { Console.Error.WriteLine("未知参数：" + args[i]); return 2; }
                    break;
            }
        }

        try
        {
            Application.Run(new AppWindow(opt));
            return 0;
        }
        catch (Exception ex)
        {
            MessageBox.Show("启动失败：" + ex.Message, "圣遗物工坊", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }

    static string Next(string[] args, ref int i)
        => i + 1 < args.Length ? args[++i] : throw new ArgumentException($"参数 {args[i]} 缺少值");

    static int ParseInt(string s, int def)
        => int.TryParse(s, out var v) && v > 0 ? v : def;
}

sealed class AppOptions
{
    public bool Dev;
    public bool Dark;
    public bool Demo;
    public string UiDir;
    public string Uid;
    public string Scene;
    public string ShotPath;
    public int Width = 1180;
    public int Height = 840;
    public bool ShotMode => !string.IsNullOrEmpty(ShotPath);
}
