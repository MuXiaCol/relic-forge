// 主窗口：无边框 WebView2 + 桥接（Enka 代理 / 文件 / 状态持久化 / 截图）
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace RelicForge;

sealed class AppWindow : Form
{
    const int WM_NCHITTEST = 0x0084;
    const int WM_NCLBUTTONDOWN = 0x00A1;
    const int HTCAPTION = 2;
    const int HTCLIENT = 1;
    const int HTLEFT = 10, HTRIGHT = 11, HTTOP = 12, HTTOPLEFT = 13, HTTOPRIGHT = 14;
    const int HTBOTTOM = 15, HTBOTTOMLEFT = 16, HTBOTTOMRIGHT = 17;
    const int RESIZE_BORDER = 7;

    [DllImport("user32.dll")] static extern bool ReleaseCapture();
    [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr hWnd, int msg, IntPtr wParam, IntPtr lParam);
    [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int value, int size);

    readonly AppOptions _opt;
    readonly EnkaClient _enka = new();
    readonly string _uiRoot;
    readonly WindowPrefs _prefs;
    WebView2 _web;
    System.Windows.Forms.Timer _saveTimer;
    System.Windows.Forms.Timer _shotFallbackTimer;
    CancellationTokenSource _enkaCts;
    string _pendingState;
    bool _dark;
    bool _webReady;
    bool _revealed;
    bool _initSent;
    bool _readyFromUi;
    bool _closingForShot;
    int _baseW = 1180;
    int _baseH = 840;
    double _scale = 1.0;

    public AppWindow(AppOptions opt)
    {
        _opt = opt;
        _prefs = WindowPrefs.Load();
        _dark = opt.Dark || _prefs.Dark;
        _uiRoot = UiAssets.Resolve(opt.UiDir, opt.Dev);
        AppPaths.Log($"启动：ui={_uiRoot} dark={_dark} shot={opt.ShotMode} scene={opt.Scene}");

        Text = "圣遗物工坊";
        StartPosition = FormStartPosition.CenterScreen;
        FormBorderStyle = FormBorderStyle.None;
        MaximizeBox = false;
        MinimizeBox = true;
        ShowInTaskbar = true;
        KeyPreview = true;
        AutoScaleMode = AutoScaleMode.None;
        BackColor = Backdrop();
        Opacity = 0.005; // 首帧就绪后再显形，消除白屏闪烁

        if (opt.ShotMode)
        {
            // QA 截图：尺寸以命令行为准（base 单位 = CSS 像素）
            _baseW = Math.Clamp(opt.Width, 800, 3000);
            _baseH = Math.Clamp(opt.Height, 600, 2000);
        }
        else
        {
            _baseW = Math.Clamp(_prefs.W, 1024, 3000);
            _baseH = Math.Clamp(_prefs.H, 700, 2000);
        }

        _web = new WebView2
        {
            Dock = DockStyle.Fill,
            DefaultBackgroundColor = Backdrop(),
        };
        Controls.Add(_web);

        ApplyScale(DeviceDpi);
        RestoreWindowPosition();

        Load += (_, _) => InitWebViewAsync();
        FormClosing += OnFormClosing;
        FormClosed += (_, _) => AppPaths.Log("窗口已关闭");
    }

    Color Backdrop()
        => _dark ? Color.FromArgb(0x12, 0x13, 0x16) : Color.FromArgb(0xF4, 0xF5, 0xF8);

    protected override CreateParams CreateParams
    {
        get
        {
            var cp = base.CreateParams;
            cp.Style |= 0x00020000 /* WS_MINIMIZEBOX */ | 0x00080000 /* WS_SYSMENU */;
            return cp;
        }
    }

    // ---------------------------------------------------------------- 窗口尺寸 / 位置

    void ApplyScale(int dpi)
    {
        // 截图模式固定 1:1，保证输出分辨率等于 --width/--height
        _scale = _opt.ShotMode ? 1.0 : Math.Max(dpi, 96) / 96.0;
        int targetW = (int)Math.Round(_baseW * _scale);
        int targetH = (int)Math.Round(_baseH * _scale);
        try
        {
            var wa = Screen.FromControl(this).WorkingArea;
            if (wa.Height > 0) targetH = Math.Min(targetH, wa.Height - (int)(24 * _scale));
            if (wa.Width > 0) targetW = Math.Min(targetW, wa.Width - (int)(24 * _scale));
        }
        catch { }

        ClientSize = new Size(targetW, targetH);
        MinimumSize = _opt.ShotMode
            ? new Size(320, 240)
            : new Size(
                (int)Math.Round(1024 * _scale),
                (int)Math.Round(680 * _scale));
        AppPaths.Log($"窗口尺寸 base={_baseW}x{_baseH} dpi={dpi} scale={_scale:F3} client={targetW}x{targetH}");
    }

    protected override void OnDpiChanged(DpiChangedEventArgs e)
    {
        base.OnDpiChanged(e);
        try { ApplyScale(e.DeviceDpiNew); } catch { }
    }

    void RestoreWindowPosition()
    {
        try
        {
            if (_prefs.X == int.MinValue) return;
            var vs = SystemInformation.VirtualScreen;
            if (_prefs.X + 160 > vs.Left && _prefs.X < vs.Right &&
                _prefs.Y + 120 > vs.Top && _prefs.Y < vs.Bottom)
            {
                StartPosition = FormStartPosition.Manual;
                Location = new Point(_prefs.X, _prefs.Y);
            }
        }
        catch { }
    }

    void SaveWindowPrefs()
    {
        if (_opt.ShotMode) return; // 截图模式不覆盖用户窗口记忆
        try
        {
            var bounds = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
            _prefs.X = bounds.X;
            _prefs.Y = bounds.Y;
            _prefs.W = (int)Math.Round(ClientSize.Width / _scale);
            _prefs.H = (int)Math.Round(ClientSize.Height / _scale);
            _prefs.Dark = _dark;
            _prefs.Save();
        }
        catch { }
    }

    void OnFormClosing(object sender, FormClosingEventArgs e)
    {
        FlushStateSave();
        SaveWindowPrefs();
    }

    // ---------------------------------------------------------------- 无边框窗口交互

    protected override void WndProc(ref Message m)
    {
        if (m.Msg == WM_NCHITTEST && WindowState == FormWindowState.Normal && !_opt.ShotMode)
        {
            base.WndProc(ref m);
            if ((int)m.Result == HTCLIENT)
            {
                int sx = (short)((long)m.LParam & 0xFFFF);
                int sy = (short)(((long)m.LParam >> 16) & 0xFFFF);
                Point p = PointToClient(new Point(sx, sy));
                var s = Size;
                int b = (int)Math.Round(RESIZE_BORDER * _scale);
                bool left = p.X <= b, right = p.X >= s.Width - b;
                bool top = p.Y <= b, bottom = p.Y >= s.Height - b;
                int hit = top && left ? HTTOPLEFT
                        : top && right ? HTTOPRIGHT
                        : bottom && left ? HTBOTTOMLEFT
                        : bottom && right ? HTBOTTOMRIGHT
                        : left ? HTLEFT
                        : right ? HTRIGHT
                        : top ? HTTOP
                        : bottom ? HTBOTTOM
                        : HTCLIENT;
                if (hit != HTCLIENT) m.Result = (IntPtr)hit;
            }
            return;
        }
        base.WndProc(ref m);
    }

    void ApplyChrome()
    {
        BackColor = Backdrop();
        if (_web != null) _web.DefaultBackgroundColor = Backdrop();
        try
        {
            if (Environment.OSVersion.Version.Build < 22000) return;
            int darkMode = _dark ? 1 : 0;
            DwmSetWindowAttribute(Handle, 20, ref darkMode, 4);
            int corner = 2; // DWMWCP_ROUND
            DwmSetWindowAttribute(Handle, 33, ref corner, 4);
            int border = _dark ? 0x002E2B29 : 0x00E5E0DC;
            DwmSetWindowAttribute(Handle, 34, ref border, 4);
        }
        catch { }
    }

    // ---------------------------------------------------------------- WebView2 初始化

    async void InitWebViewAsync()
    {
        try
        {
            var envOpts = new CoreWebView2EnvironmentOptions(
                "--disable-features=CalculateNativeWinOcclusion --disable-backgrounding-occluded-windows --disable-renderer-backgrounding"
                + (_opt.ShotMode ? " --force-device-scale-factor=1" : ""));
            var env = await CoreWebView2Environment.CreateAsync(null, AppPaths.WebViewUdf, envOpts);
            await _web.EnsureCoreWebView2Async(env);
            if (IsDisposed) return;

            var s = _web.CoreWebView2.Settings;
            s.AreDefaultContextMenusEnabled = false;
            s.IsStatusBarEnabled = false;
            s.IsZoomControlEnabled = false;
            s.AreBrowserAcceleratorKeysEnabled = false;
            s.IsGeneralAutofillEnabled = false;
            s.IsPasswordAutosaveEnabled = false;
            s.AreDevToolsEnabled = _opt.Dev || Environment.GetEnvironmentVariable("RELICFORGE_DEVTOOLS") == "1";

            _web.CoreWebView2.WebMessageReceived += OnWebMessage;
            _web.CoreWebView2.NavigationCompleted += OnNavigationCompleted;
            _web.CoreWebView2.ProcessFailed += (_, e) =>
            {
                AppPaths.Log("WebView 进程异常：" + e.ProcessFailedKind);
                if (!_opt.ShotMode) BeginInvoke(() =>
                {
                    MessageBox.Show(this, "界面进程异常退出：" + e.ProcessFailedKind, "圣遗物工坊",
                        MessageBoxButtons.OK, MessageBoxIcon.Warning);
                });
            };

            _web.CoreWebView2.SetVirtualHostNameToFolderMapping(
                "relic.local", _uiRoot, CoreWebView2HostResourceAccessKind.Allow);

            ApplyChrome();
            _web.CoreWebView2.Navigate(BuildUrl());

            if (_opt.ShotMode)
            {
                _shotFallbackTimer = new System.Windows.Forms.Timer { Interval = 20000 };
                _shotFallbackTimer.Tick += (_, _) =>
                {
                    _shotFallbackTimer.Stop();
                    CaptureShot("timeout");
                };
                _shotFallbackTimer.Start();
            }
        }
        catch (Exception ex)
        {
            AppPaths.Log("WebView2 初始化失败：" + ex);
            RevealWindow();
            if (!_opt.ShotMode)
                MessageBox.Show(this, "WebView2 初始化失败：" + ex.Message, "圣遗物工坊",
                    MessageBoxButtons.OK, MessageBoxIcon.Error);
            Close();
        }
    }

    string BuildUrl()
    {
        var q = new Dictionary<string, string>();
        if (_dark) q["dark"] = "1";
        if (_opt.Demo) q["demo"] = "1";
        if (!string.IsNullOrEmpty(_opt.Scene)) q["scene"] = _opt.Scene;
        if (_opt.ShotMode) q["shot"] = "1";
        if (!string.IsNullOrEmpty(_opt.Uid)) q["uid"] = _opt.Uid;
        string query = string.Join("&", q.Select(kv =>
            Uri.EscapeDataString(kv.Key) + "=" + Uri.EscapeDataString(kv.Value)));
        return "https://relic.local/index.html" + (query.Length > 0 ? "?" + query : "");
    }

    void OnNavigationCompleted(object sender, CoreWebView2NavigationCompletedEventArgs e)
    {
        if (!e.IsSuccess)
        {
            AppPaths.Log("导航失败：" + e.WebErrorStatus);
            if (!_opt.ShotMode)
                MessageBox.Show(this, "界面加载失败：" + e.WebErrorStatus, "圣遗物工坊",
                    MessageBoxButtons.OK, MessageBoxIcon.Error);
            return;
        }
        _webReady = true;
        ScheduleReveal();
        if (_readyFromUi && !_initSent) SendInit();
    }

    void ScheduleReveal()
    {
        if (_revealed || IsDisposed) return;
        _revealed = true;
        // 给前端首帧渲染留一点时间，避免闪白（最多 400ms）
        var t = new System.Windows.Forms.Timer { Interval = 160 };
        t.Tick += (_, _) =>
        {
            t.Stop();
            t.Dispose();
            if (IsDisposed) return;
            Opacity = 1;
            Activate();
        };
        t.Start();
    }

    void RevealWindow()
    {
        if (IsDisposed) return;
        _revealed = true;
        Opacity = 1;
    }

    // ---------------------------------------------------------------- 桥接：C# -> UI

    void SendRaw(string json)
    {
        if (!_webReady || IsDisposed || _web?.CoreWebView2 == null) return;
        if (json.Length > 12 * 1024 * 1024)
        {
            AppPaths.Log("待发送消息过大，已丢弃：" + json.Length);
            return;
        }
        try { _web.CoreWebView2.PostWebMessageAsJson(json); }
        catch (Exception ex) { AppPaths.Log("发送消息失败：" + ex.Message); }
    }

    /// 在 WebMessageReceived 处理期间直接回发会丢消息（时序问题），
    /// 统一延迟到当前事件循环之后再发；界面尚未就绪时等它就绪再发。
    void SendRawDeferred(string json)
    {
        try
        {
            BeginInvoke(() =>
            {
                if (IsDisposed) return;
                if (!_webReady) { RetrySend(json, 40); return; }
                SendRaw(json);
            });
        }
        catch (Exception ex) { AppPaths.Log("延迟发送失败：" + ex.Message); }
    }

    void RetrySend(string json, int triesLeft)
    {
        if (IsDisposed) return;
        if (_webReady) { SendRaw(json); return; }
        if (triesLeft <= 0)
        {
            AppPaths.Log("放弃发送（界面未就绪）：" + json.Substring(0, Math.Min(80, json.Length)));
            return;
        }
        var t = new System.Windows.Forms.Timer { Interval = 120 };
        t.Tick += (_, _) =>
        {
            t.Stop();
            t.Dispose();
            RetrySend(json, triesLeft - 1);
        };
        t.Start();
    }

    void SendToastDeferred(string text, string level = "info")
        => SendRawDeferred(JsonSerializer.Serialize(new { type = "toast", text, level }));

    void SendToast(string text, string level = "info")
    {
        SendRaw(JsonSerializer.Serialize(new { type = "toast", text, level }));
    }

    void SendInit()
    {
        _initSent = true;
        string state = StateStore.Load();
        string statePart = "null";
        if (!string.IsNullOrWhiteSpace(state))
        {
            try
            {
                using var doc = JsonDocument.Parse(state);
                if (doc.RootElement.ValueKind == JsonValueKind.Object)
                    statePart = doc.RootElement.GetRawText();
            }
            catch { statePart = "null"; }
        }
        string payload =
            "{\"type\":\"init\",\"dark\":" + (_dark ? "true" : "false") +
            ",\"version\":" + JsonSerializer.Serialize(VersionString()) +
            ",\"shotMode\":" + (_opt.ShotMode ? "true" : "false") +
            ",\"state\":" + statePart + "}";
        SendRawDeferred(payload);
        AppPaths.Log("已下发 init");
    }

    static string VersionString()
    {
        try
        {
            var v = typeof(AppWindow).Assembly.GetName().Version;
            return v == null ? "1.0.0" : $"{v.Major}.{v.Minor}.{v.Build}";
        }
        catch { return "1.0.0"; }
    }

    void SendEnkaResult(EnkaFetchResult r)
    {
        if (r.Ok)
        {
            string payload =
                "{\"type\":\"enkaResult\",\"ok\":true,\"uid\":" + JsonSerializer.Serialize(r.Uid) +
                ",\"cached\":" + (r.Cached ? "true" : "false") +
                ",\"ttl\":" + r.Ttl +
                ",\"fetchedAt\":" + r.FetchedAt +
                ",\"data\":" + r.RawJson + "}";
            SendRaw(payload);
            return;
        }
        var err = new
        {
            type = "enkaResult",
            ok = false,
            uid = r.Uid,
            cached = false,
            ttl = 0,
            fetchedAt = 0,
            error = new { code = r.ErrorCode ?? "unknown", message = r.ErrorMessage ?? "未知错误", retryAfter = r.RetryAfter },
        };
        SendRaw(JsonSerializer.Serialize(err));
    }

    // ---------------------------------------------------------------- 桥接：UI -> C#

    void OnWebMessage(object sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        JsonDocument doc = null;
        try
        {
            JsonElement root;
            try
            {
                root = JsonDocument.Parse(e.WebMessageAsJson).RootElement;
                if (root.ValueKind == JsonValueKind.String)
                {
                    doc = JsonDocument.Parse(root.GetString() ?? "{}");
                    root = doc.RootElement;
                }
            }
            catch (Exception ex)
            {
                AppPaths.Log("消息解析失败：" + ex.Message);
                return;
            }

            string cmd = root.TryGetProperty("cmd", out var cv) && cv.ValueKind == JsonValueKind.String
                ? cv.GetString() ?? "" : "";

            switch (cmd)
            {
                case "ready":
                    _readyFromUi = true;
                    if (!_initSent) SendInit();
                    break;

                case "enkaFetch":
                {
                    string uid = root.TryGetProperty("uid", out var uv) && uv.ValueKind == JsonValueKind.String
                        ? uv.GetString() ?? "" : "";
                    bool force = root.TryGetProperty("force", out var fv) && fv.ValueKind == JsonValueKind.True;
                    _ = HandleEnkaFetch(uid, force);
                    break;
                }

                case "enkaCancel":
                    try { _enkaCts?.Cancel(); } catch { }
                    break;

                case "openFile":
                {
                    string kind = root.TryGetProperty("kind", out var kv) && kv.ValueKind == JsonValueKind.String
                        ? kv.GetString() : "snapshot";
                    HandleOpenFile(kind);
                    break;
                }

                case "saveState":
                    if (root.TryGetProperty("data", out var sd) && sd.ValueKind == JsonValueKind.Object)
                        ScheduleStateSave(sd.GetRawText());
                    break;

                case "clearCache":
                    StateStore.ClearCache();
                    SendToastDeferred("本地 Enka 缓存已清理", "ok");
                    break;

                case "setTheme":
                {
                    bool dark = root.TryGetProperty("dark", out var dv) && dv.ValueKind == JsonValueKind.True;
                    _dark = dark;
                    ApplyChrome();
                    SaveWindowPrefs();
                    break;
                }

                case "drag":
                    ReleaseCapture();
                    SendMessage(Handle, WM_NCLBUTTONDOWN, (IntPtr)HTCAPTION, IntPtr.Zero);
                    break;

                case "minimize":
                    WindowState = FormWindowState.Minimized;
                    break;

                case "close":
                    Close();
                    break;

                case "openUrl":
                {
                    string url = root.TryGetProperty("url", out var ov) && ov.ValueKind == JsonValueKind.String
                        ? ov.GetString() ?? "" : "";
                    if (url.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
                        Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
                    break;
                }

                case "log":
                {
                    string text = root.TryGetProperty("text", out var tv) && tv.ValueKind == JsonValueKind.String
                        ? tv.GetString() ?? "" : "";
                    string level = root.TryGetProperty("level", out var lv) && lv.ValueKind == JsonValueKind.String
                        ? lv.GetString() : "info";
                    AppPaths.Log($"UI[{level}] {text}");
                    break;
                }

                case "screenshotReady":
                    if (_opt.ShotMode) CaptureShot("ready");
                    break;

                case "reload":
                    _web.CoreWebView2?.Reload();
                    break;

                default:
                    AppPaths.Log("未处理命令：" + cmd);
                    break;
            }
        }
        catch (Exception ex)
        {
            AppPaths.Log("处理消息异常：" + ex);
        }
        finally
        {
            doc?.Dispose();
        }
    }

    async Task HandleEnkaFetch(string uid, bool force)
    {
        try { _enkaCts?.Cancel(); } catch { }
        var cts = new CancellationTokenSource();
        _enkaCts = cts;
        try
        {
            var r = await _enka.FetchAsync(uid, force, cts.Token);
            if (IsDisposed) return;
            AppPaths.Log($"Enka {(r.Ok ? "成功" : "失败:" + r.ErrorCode)} uid={uid} cached={r.Cached} ttl={r.Ttl}");
            BeginInvoke(() =>
            {
                if (!IsDisposed) SendEnkaResult(r);
            });
        }
        catch (Exception ex)
        {
            AppPaths.Log("Enka 请求异常：" + ex);
            BeginInvoke(() =>
            {
                if (IsDisposed) return;
                SendEnkaResult(new EnkaFetchResult
                {
                    Uid = uid,
                    ErrorCode = "network",
                    ErrorMessage = "请求异常：" + ex.Message,
                });
            });
        }
        finally
        {
            if (ReferenceEquals(_enkaCts, cts)) _enkaCts = null;
            cts.Dispose();
        }
    }

    void HandleOpenFile(string kind)
    {
        using var dlg = new OpenFileDialog
        {
            Title = kind == "state" ? "导入状态文件" : "导入 Enka / 快照 JSON",
            Filter = kind == "state" ? "JSON 文件 (*.json)|*.json|所有文件 (*.*)|*.*"
                                    : "JSON 文件 (*.json)|*.json|所有文件 (*.*)|*.*",
            CheckFileExists = true,
        };
        if (dlg.ShowDialog(this) != DialogResult.OK)
        {
            SendRawDeferred(JsonSerializer.Serialize(new { type = "fileResult", ok = false, error = "已取消" }));
            return;
        }
        try
        {
            var fi = new FileInfo(dlg.FileName);
            if (fi.Length > 24 * 1024 * 1024)
            {
                SendRawDeferred(JsonSerializer.Serialize(new { type = "fileResult", ok = false, error = "文件超过 24MB，无法导入" }));
                return;
            }
            string content = File.ReadAllText(dlg.FileName, Encoding.UTF8);
            SendRawDeferred(JsonSerializer.Serialize(new
            {
                type = "fileResult",
                ok = true,
                name = Path.GetFileName(dlg.FileName),
                content,
            }));
        }
        catch (Exception ex)
        {
            SendRawDeferred(JsonSerializer.Serialize(new { type = "fileResult", ok = false, error = "读取失败：" + ex.Message }));
        }
    }

    // ---------------------------------------------------------------- 状态保存（防抖）

    void ScheduleStateSave(string json)
    {
        _pendingState = json;
        if (_saveTimer == null)
        {
            _saveTimer = new System.Windows.Forms.Timer { Interval = 450 };
            _saveTimer.Tick += (_, _) =>
            {
                _saveTimer.Stop();
                FlushStateSave();
            };
        }
        _saveTimer.Stop();
        _saveTimer.Start();
    }

    void FlushStateSave()
    {
        if (_pendingState == null) return;
        string json = _pendingState;
        _pendingState = null;
        StateStore.Save(json);
    }

    // ---------------------------------------------------------------- 截图（QA）

    async void CaptureShot(string reason)
    {
        if (_closingForShot || IsDisposed) return;
        _closingForShot = true;
        try
        {
            await Task.Delay(150);
            if (IsDisposed || _web?.CoreWebView2 == null) return;
            using var ms = new MemoryStream();
            await _web.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, ms);
            string path = Path.GetFullPath(_opt.ShotPath);
            string dir = Path.GetDirectoryName(path);
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
            File.WriteAllBytes(path, ms.ToArray());
            AppPaths.Log($"截图完成（{reason}）：{path} {ms.Length} bytes");
        }
        catch (Exception ex)
        {
            AppPaths.Log("截图失败：" + ex);
        }
        finally
        {
            try { Application.ExitThread(); } catch { }
            try { Close(); } catch { }
        }
    }
}



