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
    const int WM_GETMINMAXINFO = 0x0024;
    const int WM_NCHITTEST = 0x0084;
    const int WM_NCLBUTTONDOWN = 0x00A1;
    const int WM_DPICHANGED = 0x02E0;
    const int MONITOR_DEFAULTTONEAREST = 2;
    const int HTCAPTION = 2;
    const int HTCLIENT = 1;
    const int HTLEFT = 10, HTRIGHT = 11, HTTOP = 12, HTTOPLEFT = 13, HTTOPRIGHT = 14;
    const int HTBOTTOM = 15, HTBOTTOMLEFT = 16, HTBOTTOMRIGHT = 17;
    const int RESIZE_BORDER = 7;
    const uint SWP_NOSIZE = 0x0001;
    const uint SWP_NOZORDER = 0x0004;
    const uint SWP_NOACTIVATE = 0x0010;
    const int MIN_BASE_W = 520;
    const int MIN_BASE_H = 480;
    const int MAX_BASE_W = 3000;
    const int MAX_BASE_H = 2000;

    [StructLayout(LayoutKind.Sequential)] struct POINT { public int x, y; }
    [StructLayout(LayoutKind.Sequential)] struct RECT { public int left, top, right, bottom; }
    [StructLayout(LayoutKind.Sequential)]
    struct MINMAXINFO
    {
        public POINT ptReserved;
        public POINT ptMaxSize;
        public POINT ptMaxPosition;
        public POINT ptMinTrackSize;
        public POINT ptMaxTrackSize;
    }
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Auto)]
    struct MONITORINFO
    {
        public int cbSize;
        public RECT rcMonitor;
        public RECT rcWork;
        public int dwFlags;
    }

    [DllImport("user32.dll")] static extern bool ReleaseCapture();
    [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr hWnd, int msg, IntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr hWnd);
    [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr hwnd, int dwFlags);
    [DllImport("user32.dll", CharSet = CharSet.Auto)] static extern bool GetMonitorInfo(IntPtr hMonitor, ref MONITORINFO lpmi);
    [DllImport("user32.dll", SetLastError = true)]
    static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);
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
    bool _applyingScale;
    bool _lastMaximized;
    bool _windowOpActive;
    string _windowOpMode = "";
    string _windowOpEdge = "";
    Rectangle _windowOpStartBounds;
    double _windowOpStartScale = 1.0;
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
        MaximizeBox = !opt.ShotMode;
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
            _baseW = Math.Clamp(_prefs.W, MIN_BASE_W, MAX_BASE_W);
            _baseH = Math.Clamp(_prefs.H, MIN_BASE_H, MAX_BASE_H);
        }

        _web = new WebView2
        {
            Dock = DockStyle.Fill,
            DefaultBackgroundColor = Backdrop(),
        };
        Controls.Add(_web);

        // 先按上次位置落到目标显示器，再按该窗口的**实际 DPI** 计算尺寸。
        // （仅用 DeviceDpi 在未创建句柄时可能取到启动线程/光标的 DPI，跨屏启动会错一档。）
        RestoreWindowPosition();
        ApplyScale(CurrentWindowDpi());

        Load += (_, _) => InitWebViewAsync();
        ResizeEnd += (_, _) => SyncBaseSizeFromClient();
        SizeChanged += (_, _) => OnWindowSizeChanged();
        Deactivate += (_, _) => EndWindowOp();
        FormClosing += OnFormClosing;
        FormClosed += (_, _) => AppPaths.Log("窗口已关闭");
    }

    void OnWindowSizeChanged()
    {
        bool maximized = WindowState == FormWindowState.Maximized;
        if (maximized == _lastMaximized) return;
        _lastMaximized = maximized;
        ApplyChrome();
        SyncWebViewBounds();
        SendWindowState();
    }

    /// 当前窗口所在显示器的实际 DPI（句柄未创建时回退 DeviceDpi）。
    int CurrentWindowDpi()
    {
        try
        {
            _ = Handle;
            uint dpi = GetDpiForWindow(Handle);
            if (dpi >= 96 && dpi <= 480) return (int)dpi;
        }
        catch { }
        return DeviceDpi;
    }

    Color Backdrop()
        => _dark ? Color.FromArgb(0x12, 0x13, 0x16) : Color.FromArgb(0xF4, 0xF5, 0xF8);

    protected override CreateParams CreateParams
    {
        get
        {
            var cp = base.CreateParams;
            cp.Style |= 0x00020000 /* WS_MINIMIZEBOX */ | 0x00010000 /* WS_MAXIMIZEBOX */ | 0x00080000 /* WS_SYSMENU */;
            return cp;
        }
    }

    // ---------------------------------------------------------------- 窗口尺寸 / 位置

    void ApplyScale(int dpi)
    {
        _applyingScale = true;
        try
        {
            // 截图模式固定 1:1，保证输出分辨率等于 --width/--height
            _scale = _opt.ShotMode ? 1.0 : Math.Max(dpi, 96) / 96.0;
            int targetW = (int)Math.Round(_baseW * _scale);
            int targetH = (int)Math.Round(_baseH * _scale);
            try
            {
                // 用窗口将要落位的矩形判断目标屏，避免在句柄创建前用 FromControl 拿到错的显示器
                var wa = Screen.FromRectangle(new Rectangle(Left, Top, Math.Max(targetW, 1), Math.Max(targetH, 1)))
                    .WorkingArea;
                if (wa.Height > 0) targetH = Math.Min(targetH, wa.Height - (int)(24 * _scale));
                if (wa.Width > 0) targetW = Math.Min(targetW, wa.Width - (int)(24 * _scale));
            }
            catch { }

            ClientSize = new Size(targetW, targetH);
            MinimumSize = _opt.ShotMode
                ? new Size(320, 240)
                : new Size(
                    (int)Math.Round(MIN_BASE_W * _scale),
                    (int)Math.Round(MIN_BASE_H * _scale));
            // 上次关窗的位置可能已经越界（换过分辨率/缩放/拔插显示器），落位后拉回工作区
            if (!(_windowOpActive && _windowOpMode == "move"))
                ClampIntoWorkingArea();
        }
        finally { _applyingScale = false; }

        AppPaths.Log($"窗口尺寸 base={_baseW}x{_baseH} dpi={dpi} scale={_scale:F3} " +
                     $"client={ClientSize.Width}x{ClientSize.Height} " +
                     $"bounds={Bounds.X},{Bounds.Y},{Bounds.Width},{Bounds.Height}");
        if (Environment.GetEnvironmentVariable("RELICFORGE_DIAG") == "1")
        {
            LogViewport($"apply dpi={dpi}");
            LogViewportLater(150, $"apply+150ms dpi={dpi}");
            LogViewportLater(800, $"apply+800ms dpi={dpi}");
            LogViewportLater(2200, $"apply+2.2s dpi={dpi}");
        }
    }

    /// 用户拖拽改变窗口大小后，把「base DIP 尺寸」更新掉，后续跨屏 DPI 变化按新尺寸缩放。
    void SyncBaseSizeFromClient()
    {
        if (_applyingScale || _opt.ShotMode || WindowState != FormWindowState.Normal) return;
        if (_scale <= 0) return;
        _baseW = Math.Clamp((int)Math.Round(ClientSize.Width / _scale), MIN_BASE_W, MAX_BASE_W);
        _baseH = Math.Clamp((int)Math.Round(ClientSize.Height / _scale), MIN_BASE_H, MAX_BASE_H);
    }

    /// 诊断：延迟到 UI 线程再取一次视口（仅 RELICFORGE_DIAG=1）
    void LogViewportLater(int delayMs, string tag)
    {
        _ = Task.Delay(delayMs).ContinueWith(_ =>
        {
            try
            {
                if (!IsDisposed && IsHandleCreated) BeginInvoke(() => LogViewport(tag));
            }
            catch { }
        });
    }

    protected override void OnDpiChanged(DpiChangedEventArgs e)
    {
        AppPaths.Log($"OnDpiChanged old={e.DeviceDpiOld} new={e.DeviceDpiNew} " +
                     $"suggested={e.SuggestedRectangle.X},{e.SuggestedRectangle.Y},{e.SuggestedRectangle.Width},{e.SuggestedRectangle.Height}");
        base.OnDpiChanged(e);
        // 尺寸统一在 WndProc(WM_DPICHANGED) 里按 base DIP × 新 DPI 重新落，避免双写互相覆盖。
    }

    /// 诊断：把 WebView 的 CSS 视口 / devicePixelRatio 写进日志（仅 RELICFORGE_DIAG=1）
    void LogViewport(string tag)
    {
        if (_web?.CoreWebView2 == null) return;
        try
        {
            _web.CoreWebView2.ExecuteScriptAsync(
                "JSON.stringify({iw:innerWidth,ih:innerHeight,dpr:devicePixelRatio," +
                "sw:document.documentElement.scrollWidth,clientW:document.body.clientWidth})")
                .ContinueWith(t =>
                {
                    if (t.Status == TaskStatus.RanToCompletion)
                        AppPaths.Log($"viewport[{tag}] {t.Result}");
                });
        }
        catch (Exception ex) { AppPaths.Log("LogViewport 失败：" + ex.Message); }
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
        // 跨屏拖动 / 每显示器 DPI 变化：WinForms 的默认处理会把窗口重置成系统建议的
        // suggestedRect（物理尺寸不变），和我们「保持 base DIP 尺寸 × 新 DPI」的策略打架，
        // 导致窗口/WebView 尺寸与 DPI 比例错位（媒体查询误判成窄屏并卡住）。
        // 这里让 base 先完成 DPI 记账，再强制按 base×新DPI 落一次尺寸（并延迟再落一次，防止被覆盖）。
        if (m.Msg == WM_DPICHANGED)
        {
            int newDpi = (int)((long)m.WParam & 0xFFFF);
            base.WndProc(ref m);
            ApplyScale(newDpi);
            if (_windowOpActive)
            {
                _windowOpStartBounds = Bounds;
                _windowOpStartScale = _scale > 0 ? _scale : 1.0;
            }
            try
            {
                BeginInvoke(() =>
                {
                    if (IsDisposed) return;
                    ApplyScale(newDpi);
                    if (!(_windowOpActive && _windowOpMode == "move"))
                        ClampIntoWorkingArea();
                    SyncWebViewBounds();
                    if (_windowOpActive)
                    {
                        _windowOpStartBounds = Bounds;
                        _windowOpStartScale = _scale > 0 ? _scale : 1.0;
                    }
                });
            }
            catch { }
            return;
        }

        if (m.Msg == WM_GETMINMAXINFO)
        {
            base.WndProc(ref m);
            try
            {
                IntPtr mon = MonitorFromWindow(Handle, MONITOR_DEFAULTTONEAREST);
                if (mon != IntPtr.Zero)
                {
                    var mi = new MONITORINFO { cbSize = Marshal.SizeOf<MONITORINFO>() };
                    if (GetMonitorInfo(mon, ref mi))
                    {
                        var mmi = Marshal.PtrToStructure<MINMAXINFO>(m.LParam);
                        mmi.ptMaxPosition.x = Math.Abs(mi.rcWork.left - mi.rcMonitor.left);
                        mmi.ptMaxPosition.y = Math.Abs(mi.rcWork.top - mi.rcMonitor.top);
                        mmi.ptMaxSize.x = Math.Abs(mi.rcWork.right - mi.rcWork.left);
                        mmi.ptMaxSize.y = Math.Abs(mi.rcWork.bottom - mi.rcWork.top);
                        Marshal.StructureToPtr(mmi, m.LParam, true);
                    }
                }
            }
            catch { }
            return;
        }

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

    /// 调整尺寸后把窗口拉回当前屏幕工作区，避免跨屏后部分内容悬在屏幕外。
    void ClampIntoWorkingArea()
    {
        try
        {
            if (WindowState != FormWindowState.Normal) return;
            var wa = Screen.FromRectangle(Bounds).WorkingArea;
            if (wa.Width <= 0 || wa.Height <= 0) return;
            int nx = Math.Min(Math.Max(Left, wa.Left), Math.Max(wa.Left, wa.Right - Width));
            int ny = Math.Min(Math.Max(Top, wa.Top), Math.Max(wa.Top, wa.Bottom - Height));
            if (nx != Left || ny != Top) Location = new Point(nx, ny);
        }
        catch { }
    }

    /// DPI 切换时 WinForms/WebView 的 Dock 布局偶尔滞后，显式再同步一次子控件尺寸。
    void SyncWebViewBounds()
    {
        if (_web == null || _web.IsDisposed) return;
        try
        {
            var target = ClientRectangle;
            if (_web.Bounds != target)
            {
                _web.Dock = DockStyle.None;
                _web.Bounds = target;
                _web.Dock = DockStyle.Fill;
            }
            _web.PerformLayout();
        }
        catch { }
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
            int corner = WindowState == FormWindowState.Maximized ? 1 : 2; // DWMWCP_DONOTROUND / DWMWCP_ROUND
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
                + (_opt.ShotMode ? " --force-device-scale-factor=1" : "")
                + (string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("RELICFORGE_DEBUG_PORT"))
                    ? ""
                    : $" --remote-debugging-port={Environment.GetEnvironmentVariable("RELICFORGE_DEBUG_PORT")}"));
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
        bool maximized = WindowState == FormWindowState.Maximized;
        _lastMaximized = maximized;
        string payload =
            "{\"type\":\"init\",\"dark\":" + (_dark ? "true" : "false") +
            ",\"version\":" + JsonSerializer.Serialize(VersionString()) +
            ",\"shotMode\":" + (_opt.ShotMode ? "true" : "false") +
            ",\"maximized\":" + (maximized ? "true" : "false") +
            ",\"state\":" + statePart + "}";
        SendRawDeferred(payload);
        AppPaths.Log("已下发 init");
    }

    void SendWindowState()
    {
        if (!_webReady || IsDisposed) return;
        bool maximized = WindowState == FormWindowState.Maximized;
        SendRawDeferred(JsonSerializer.Serialize(new { type = "windowState", maximized }));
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
                ",\"stale\":" + (r.Stale ? "true" : "false") +
                ",\"staleReason\":" + JsonSerializer.Serialize(r.StaleReason ?? "") +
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

                case "windowOpStart":
                {
                    string mode = root.TryGetProperty("mode", out var mv) && mv.ValueKind == JsonValueKind.String
                        ? mv.GetString() ?? "" : "";
                    string edge = root.TryGetProperty("edge", out var ev) && ev.ValueKind == JsonValueKind.String
                        ? ev.GetString() ?? "" : "";
                    StartWindowOp(mode, edge);
                    break;
                }

                case "windowOpRebase":
                    RebaseWindowOp();
                    break;

                case "windowOpMove":
                    if (root.TryGetProperty("dx", out var dxv) && dxv.ValueKind == JsonValueKind.Number &&
                        root.TryGetProperty("dy", out var dyv) && dyv.ValueKind == JsonValueKind.Number)
                    {
                        double dx = dxv.GetDouble();
                        double dy = dyv.GetDouble();
                        if (double.IsFinite(dx) && double.IsFinite(dy))
                            MoveWindowOp(dx, dy);
                    }
                    break;

                case "windowOpEnd":
                    EndWindowOp();
                    break;

                case "minimize":
                    WindowState = FormWindowState.Minimized;
                    break;

                case "toggleMaximize":
                    if (!_opt.ShotMode)
                    {
                        EndWindowOp();
                        WindowState = WindowState == FormWindowState.Maximized
                            ? FormWindowState.Normal
                            : FormWindowState.Maximized;
                    }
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

    static bool IsValidResizeEdge(string edge) => edge is "n" or "s" or "e" or "w" or "nw" or "ne" or "sw" or "se";

    void StartWindowOp(string mode, string edge)
    {
        if (_opt.ShotMode || WindowState != FormWindowState.Normal) return;
        if (mode != "move" && mode != "resize") return;
        if (mode == "resize" && !IsValidResizeEdge(edge)) return;

        _windowOpActive = true;
        _windowOpMode = mode;
        _windowOpEdge = mode == "resize" ? edge : "";
        _windowOpStartBounds = Bounds;
        _windowOpStartScale = _scale > 0 ? _scale : 1.0;
    }

    void RebaseWindowOp()
    {
        if (!_windowOpActive || _opt.ShotMode || WindowState != FormWindowState.Normal) return;
        _windowOpStartBounds = Bounds;
        _windowOpStartScale = _scale > 0 ? _scale : 1.0;
    }

    void MoveWindowOp(double dx, double dy)
    {
        if (!_windowOpActive || _opt.ShotMode || WindowState != FormWindowState.Normal) return;
        double s = _windowOpStartScale > 0 ? _windowOpStartScale : 1.0;
        int dxPx = (int)Math.Round(dx * s);
        int dyPx = (int)Math.Round(dy * s);
        var vs = SystemInformation.VirtualScreen;

        if (_windowOpMode == "move")
        {
            int nx = _windowOpStartBounds.X + dxPx;
            int ny = _windowOpStartBounds.Y + dyPx;
            if (vs.Width > 0 && vs.Height > 0)
            {
                int minVisibleX = Math.Min(120, Math.Max(48, Width / 3));
                nx = Math.Clamp(nx, vs.Left - Width + minVisibleX, vs.Right - minVisibleX);
                ny = Math.Clamp(ny, vs.Top, Math.Max(vs.Top, vs.Bottom - 48));
            }
            SetWindowPos(Handle, IntPtr.Zero, nx, ny, 0, 0, SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE);
            return;
        }

        if (_windowOpMode == "resize")
        {
            double curScale = _scale > 0 ? _scale : 1.0;
            int minW = Math.Max(MinimumSize.Width, (int)Math.Round(MIN_BASE_W * curScale));
            int minH = Math.Max(MinimumSize.Height, (int)Math.Round(MIN_BASE_H * curScale));
            int maxW = Math.Max(minW, (int)Math.Round(MAX_BASE_W * curScale));
            int maxH = Math.Max(minH, (int)Math.Round(MAX_BASE_H * curScale));
            var r = ComputeResizedBounds(_windowOpStartBounds, _windowOpEdge, dxPx, dyPx, minW, maxW, minH, maxH, vs);
            SetWindowPos(Handle, IntPtr.Zero, r.X, r.Y, r.Width, r.Height, SWP_NOZORDER | SWP_NOACTIVATE);
        }
    }

    void EndWindowOp()
    {
        if (!_windowOpActive) return;
        bool wasResize = _windowOpMode == "resize";
        _windowOpActive = false;
        _windowOpMode = "";
        _windowOpEdge = "";
        if (wasResize)
        {
            SyncBaseSizeFromClient();
            SyncWebViewBounds();
        }
        SaveWindowPrefs();
    }

    static Rectangle ComputeResizedBounds(
        Rectangle start, string edge, int dxPx, int dyPx,
        int minW, int maxW, int minH, int maxH, Rectangle virtualScreen)
    {
        int left = start.Left;
        int top = start.Top;
        int right = start.Right;
        int bottom = start.Bottom;

        if (edge.Contains('w'))
        {
            int newW = Math.Clamp(start.Width - dxPx, minW, maxW);
            left = right - newW;
        }
        else if (edge.Contains('e'))
        {
            int newW = Math.Clamp(start.Width + dxPx, minW, maxW);
            right = left + newW;
        }

        if (edge.Contains('n'))
        {
            int newH = Math.Clamp(start.Height - dyPx, minH, maxH);
            top = bottom - newH;
            if (virtualScreen.Height > 0 && top < virtualScreen.Top)
            {
                top = virtualScreen.Top;
                newH = Math.Clamp(bottom - top, minH, maxH);
                top = bottom - newH;
            }
        }
        else if (edge.Contains('s'))
        {
            int newH = Math.Clamp(start.Height + dyPx, minH, maxH);
            bottom = top + newH;
        }

        return Rectangle.FromLTRB(left, top, right, bottom);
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




