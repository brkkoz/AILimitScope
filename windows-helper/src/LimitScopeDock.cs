// AI LimitScope Dock 1.0 — a small badge that sits on top of the ChatGPT desktop app
// window and shows the 5-hour and weekly limits read by the AI LimitScope Chrome extension.
//
// How it works
//  * Chrome starts this program through Native Messaging when the extension's
//    "Dock on the ChatGPT app" switch is on. Messages arrive on stdin as
//    4-byte length + UTF-8 JSON, replies go to stdout the same way.
//  * The badge follows the ChatGPT window (position, minimise, virtual desktops) by
//    polling its window rectangle. It never reads, injects into or changes the ChatGPT
//    app; it only looks at where its window is.
//  * No network access, no files except its own position file in %LOCALAPPDATA%\AILimitScope.
//  * When Chrome closes the connection the program exits.
//
// Build: build.cmd (uses the C# compiler that ships with Windows / .NET Framework 4.x).

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Text;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: System.Reflection.AssemblyTitle("AI LimitScope Dock")]
[assembly: System.Reflection.AssemblyProduct("AI LimitScope")]
[assembly: System.Reflection.AssemblyVersion("1.2.0.0")]
[assembly: System.Reflection.AssemblyFileVersion("1.2.0.0")]

namespace AILimitScope
{
    // ---------------------------------------------------------------- state
    class LimitState
    {
        public double Five = double.NaN, Week = double.NaN;
        public double FiveResetAt = double.NaN, WeekResetAt = double.NaN, UpdatedAt = double.NaN;
        public string BandFive = "unknown", BandWeek = "unknown";
        public bool Fresh, Running, Paused;
        public string Pace = "", PaceTone = "", Message = "";

        static double Num(Dictionary<string, object> d, string k)
        {
            object v;
            if (d == null || !d.TryGetValue(k, out v) || v == null) return double.NaN;
            try { return Convert.ToDouble(v, System.Globalization.CultureInfo.InvariantCulture); }
            catch { return double.NaN; }
        }
        static string Str(Dictionary<string, object> d, string k, string fallback)
        {
            object v;
            if (d == null || !d.TryGetValue(k, out v) || v == null) return fallback;
            string s = v.ToString();
            return s.Length > 120 ? s.Substring(0, 120) : s;
        }
        static bool Bool(Dictionary<string, object> d, string k)
        {
            object v;
            return d != null && d.TryGetValue(k, out v) && v is bool && (bool)v;
        }
        static string Band(string b)
        {
            return b == "normal" || b == "ok" || b == "warning" || b == "critical" ? b : "unknown";
        }

        public static LimitState From(Dictionary<string, object> d)
        {
            var s = new LimitState();
            s.Five = Num(d, "five"); s.Week = Num(d, "week");
            s.FiveResetAt = Num(d, "fiveResetAt"); s.WeekResetAt = Num(d, "weekResetAt");
            s.UpdatedAt = Num(d, "updatedAt");
            s.BandFive = Band(Str(d, "bandFive", "unknown")); s.BandWeek = Band(Str(d, "bandWeek", "unknown"));
            s.Fresh = Bool(d, "fresh"); s.Running = Bool(d, "running"); s.Paused = Bool(d, "paused");
            s.Pace = Str(d, "pace", ""); s.PaceTone = Str(d, "paceTone", ""); s.Message = Str(d, "message", "");
            return s;
        }

        public static LimitState Sample()
        {
            double now = Util.NowMs();
            var s = new LimitState();
            s.Five = 23; s.Week = 64; s.BandFive = "warning"; s.BandWeek = "normal";
            s.FiveResetAt = now + (2 * 60 + 19) * 60000.0; s.WeekResetAt = now + (5 * 24 + 14) * 3600000.0;
            s.UpdatedAt = now; s.Fresh = true; s.Running = true;
            s.Pace = "Today 9% of 14% · on track"; s.PaceTone = "ok";
            return s;
        }
    }

    static class Util
    {
        static readonly DateTime Epoch = new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc);
        public static double NowMs() { return (DateTime.UtcNow - Epoch).TotalMilliseconds; }
        public static bool IsPct(double v) { return !double.IsNaN(v) && v >= 0 && v <= 100; }
        public static string Pct(double v) { return IsPct(v) ? Math.Round(v).ToString("0") + "%" : "—"; }
        public static string Countdown(double at)
        {
            if (double.IsNaN(at)) return "";
            double ms = at - NowMs();
            if (ms <= 0) return "now";
            long min = (long)Math.Ceiling(ms / 60000.0);
            long d = min / 1440, h = (min % 1440) / 60, m = min % 60;
            if (d > 0) return d + "d " + h + "h";
            if (h > 0) return h + "h " + m + "m";
            return m + "m";
        }
        public static string Clock(double at)
        {
            if (double.IsNaN(at)) return "";
            return Epoch.AddMilliseconds(at).ToLocalTime().ToString("HH:mm");
        }
        public static Color BandColor(string band)
        {
            switch (band)
            {
                case "critical": return Color.FromArgb(239, 102, 115);
                case "warning": return Color.FromArgb(237, 168, 78);
                case "normal":
                case "ok": return Color.FromArgb(105, 207, 161);
                default: return Color.FromArgb(110, 120, 138);
            }
        }
        public static string DataDir()
        {
            string dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "AILimitScope");
            try { Directory.CreateDirectory(dir); } catch { }
            return dir;
        }
    }

    // ---------------------------------------------------------------- native messaging
    class NativeIo
    {
        readonly Stream input = Console.OpenStandardInput();
        readonly Stream output = Console.OpenStandardOutput();
        readonly object gate = new object();
        readonly JavaScriptSerializer json = new JavaScriptSerializer();
        public event Action<Dictionary<string, object>> Message;
        public event Action Closed;

        public void Start()
        {
            var t = new Thread(ReadLoop);
            t.IsBackground = true;
            t.Start();
        }

        byte[] ReadExact(int n)
        {
            var buf = new byte[n];
            int got = 0;
            while (got < n)
            {
                int r = input.Read(buf, got, n - got);
                if (r <= 0) return null;
                got += r;
            }
            return buf;
        }

        void ReadLoop()
        {
            try
            {
                while (true)
                {
                    byte[] head = ReadExact(4);
                    if (head == null) break;
                    int len = BitConverter.ToInt32(head, 0);
                    if (len <= 0 || len > 1024 * 1024) break;
                    byte[] body = ReadExact(len);
                    if (body == null) break;
                    Dictionary<string, object> msg = null;
                    try { msg = json.DeserializeObject(Encoding.UTF8.GetString(body)) as Dictionary<string, object>; }
                    catch { }
                    if (msg != null && Message != null) Message(msg);
                }
            }
            catch { }
            if (Closed != null) Closed();
        }

        public void Send(object payload)
        {
            try
            {
                byte[] body = Encoding.UTF8.GetBytes(json.Serialize(payload));
                lock (gate)
                {
                    output.Write(BitConverter.GetBytes(body.Length), 0, 4);
                    output.Write(body, 0, body.Length);
                    output.Flush();
                }
            }
            catch { }
        }
    }

    // ---------------------------------------------------------------- Win32
    static class Native
    {
        [StructLayout(LayoutKind.Sequential)]
        public struct RECT { public int Left, Top, Right, Bottom; }
        public delegate bool EnumProc(IntPtr hwnd, IntPtr lParam);
        public delegate void WinEventProc(IntPtr hook, uint ev, IntPtr hwnd, int idObject, int idChild, uint thread, uint time);
        [DllImport("user32.dll")] public static extern IntPtr SetWinEventHook(uint min, uint max, IntPtr hmod, WinEventProc proc, uint pid, uint tid, uint flags);
        [DllImport("user32.dll")] public static extern bool UnhookWinEvent(IntPtr hook);
        public const uint WINEVENT_OUTOFCONTEXT = 0, WINEVENT_SKIPOWNPROCESS = 2;
        public const uint EVENT_SYSTEM_FOREGROUND = 0x3, EVENT_SYSTEM_MINIMIZESTART = 0x16, EVENT_SYSTEM_MINIMIZEEND = 0x17;
        public const uint EVENT_OBJECT_SHOW = 0x8002, EVENT_OBJECT_HIDE = 0x8003, EVENT_OBJECT_LOCATIONCHANGE = 0x800B;
        public const uint EVENT_OBJECT_CLOAKED = 0x8017, EVENT_OBJECT_UNCLOAKED = 0x8018;

        [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr lParam);
        [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
        [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
        [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
        [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr h, uint cmd);
        [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr h);
        [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
        [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
        [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")] static extern IntPtr GetWindowLongPtr64(IntPtr h, int i);
        [DllImport("user32.dll", EntryPoint = "GetWindowLongW")] static extern IntPtr GetWindowLong32(IntPtr h, int i);
        [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
        [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
        [DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr h);
        [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr ctx);
        [DllImport("user32.dll")] public static extern bool DestroyIcon(IntPtr h);
        [DllImport("user32.dll")] public static extern bool AllowSetForegroundWindow(int pid);
        [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int attr, out RECT r, int size);
        [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int attr, out int v, int size);
        [DllImport("dwmapi.dll")] public static extern int DwmSetWindowAttribute(IntPtr h, int attr, ref int v, int size);

        public const uint GW_OWNER = 4, GW_HWNDPREV = 3;
        public const int GWL_EXSTYLE = -20;
        public const int WS_EX_TOPMOST = 0x8, WS_EX_TOOLWINDOW = 0x80, WS_EX_NOACTIVATE = 0x08000000;
        public const uint SWP_NOSIZE = 0x1, SWP_NOMOVE = 0x2, SWP_NOZORDER = 0x4, SWP_NOACTIVATE = 0x10, SWP_NOOWNERZORDER = 0x200;
        public const int SW_HIDE = 0, SW_SHOWNOACTIVATE = 4;
        public const int DWMWA_EXTENDED_FRAME_BOUNDS = 9, DWMWA_CLOAKED = 14, DWMWA_WINDOW_CORNER_PREFERENCE = 33;
        public static readonly IntPtr HWND_TOP = IntPtr.Zero;

        public static long ExStyle(IntPtr h)
        {
            return (IntPtr.Size == 8 ? GetWindowLongPtr64(h, GWL_EXSTYLE) : GetWindowLong32(h, GWL_EXSTYLE)).ToInt64();
        }
        public static RECT Bounds(IntPtr h)
        {
            RECT r;
            if (DwmGetWindowAttribute(h, DWMWA_EXTENDED_FRAME_BOUNDS, out r, Marshal.SizeOf(typeof(RECT))) != 0)
                GetWindowRect(h, out r);
            return r;
        }
        public static bool Cloaked(IntPtr h)
        {
            int v;
            return DwmGetWindowAttribute(h, DWMWA_CLOAKED, out v, 4) == 0 && v != 0;
        }
    }

    // ---------------------------------------------------------------- finds the ChatGPT window
    class TargetFinder
    {
        readonly string[] names;
        readonly Dictionary<uint, string> procNames = new Dictionary<uint, string>();
        DateTime procCacheAt = DateTime.MinValue;
        IntPtr cached = IntPtr.Zero;
        DateTime lastScan = DateTime.MinValue;
        readonly IntPtr self;

        public TargetFinder(string[] names, IntPtr self) { this.names = names; this.self = self; }

        string ProcessName(uint pid)
        {
            if (DateTime.UtcNow - procCacheAt > TimeSpan.FromSeconds(30)) { procNames.Clear(); procCacheAt = DateTime.UtcNow; }
            string n;
            if (procNames.TryGetValue(pid, out n)) return n;
            try { using (var p = Process.GetProcessById((int)pid)) n = p.ProcessName; }
            catch { n = ""; }
            procNames[pid] = n;
            return n;
        }

        bool Matches(IntPtr h)
        {
            if (h == self || !Native.IsWindowVisible(h)) return false;
            if (Native.GetWindow(h, Native.GW_OWNER) != IntPtr.Zero) return false;
            if ((Native.ExStyle(h) & Native.WS_EX_TOOLWINDOW) != 0) return false;
            if (Native.GetWindowTextLength(h) == 0) return false;
            uint pid;
            Native.GetWindowThreadProcessId(h, out pid);
            string n = ProcessName(pid);
            foreach (string want in names)
                if (string.Equals(n, want, StringComparison.OrdinalIgnoreCase)) return true;
            return false;
        }

        // Largest matching window, so the small Alt+Space companion bar is ignored.
        public IntPtr Find()
        {
            if (cached != IntPtr.Zero && Native.IsWindow(cached) && (Native.IsIconic(cached) || Matches(cached))) return cached;
            if (DateTime.UtcNow - lastScan < TimeSpan.FromMilliseconds(1500)) return IntPtr.Zero;
            lastScan = DateTime.UtcNow;
            IntPtr best = IntPtr.Zero;
            long bestArea = 0;
            Native.EnumWindows(delegate(IntPtr h, IntPtr l)
            {
                if (!Matches(h)) return true;
                Native.RECT r = Native.Bounds(h);
                long w = r.Right - r.Left, ht = r.Bottom - r.Top;
                if (w < 320 || ht < 240) return true;
                if (w * ht > bestArea) { bestArea = w * ht; best = h; }
                return true;
            }, IntPtr.Zero);
            cached = best;
            return best;
        }
    }

    // ---------------------------------------------------------------- saved position
    class DockPrefs
    {
        public double OffsetX = 0;   // from the window's horizontal centre, in 96-dpi pixels
        public double OffsetY = 7;   // from the window's top edge, in 96-dpi pixels
        public bool Badge = true;
        static string FilePath() { return Path.Combine(Util.DataDir(), "dock.json"); }

        public static DockPrefs Load()
        {
            var p = new DockPrefs();
            try
            {
                var d = new JavaScriptSerializer().DeserializeObject(File.ReadAllText(FilePath())) as Dictionary<string, object>;
                if (d != null)
                {
                    object v;
                    if (d.TryGetValue("offsetX", out v)) p.OffsetX = Convert.ToDouble(v);
                    if (d.TryGetValue("offsetY", out v)) p.OffsetY = Convert.ToDouble(v);
                    if (d.TryGetValue("badge", out v) && v is bool) p.Badge = (bool)v;
                }
            }
            catch { }
            return p;
        }
        public void Save()
        {
            try
            {
                var d = new Dictionary<string, object>();
                d["offsetX"] = Math.Round(OffsetX, 1); d["offsetY"] = Math.Round(OffsetY, 1); d["badge"] = Badge;
                File.WriteAllText(FilePath(), new JavaScriptSerializer().Serialize(d));
            }
            catch { }
        }
    }

    // ---------------------------------------------------------------- the badge
    class DockForm : Form
    {
        public LimitState State;
        public float UiScale = 1f;
        readonly DockPrefs prefs = DockPrefs.Load();
        readonly ToolTip tip = new ToolTip();
        readonly NotifyIcon tray = new NotifyIcon();
        readonly ContextMenuStrip menu = new ContextMenuStrip();
        readonly ToolStripMenuItem badgeItem;
        readonly System.Windows.Forms.Timer tracker = new System.Windows.Forms.Timer();
        readonly System.Windows.Forms.Timer clock = new System.Windows.Forms.Timer();
        TargetFinder finder;
        readonly string[] targets;
        IntPtr target = IntPtr.Zero;
        bool attachedReported;
        bool dragging; Point dragStart; Point formStart;
        IntPtr trayIconHandle = IntPtr.Zero;
        public event Action<string> Command;   // "refresh", "disable"
        public event Action<bool> AttachedChanged;

        public DockForm(string[] targets)
        {
            this.targets = targets;
            Text = "AI LimitScope dock" + Program.TestSuffix;
            FormBorderStyle = FormBorderStyle.None;
            ShowInTaskbar = false;
            StartPosition = FormStartPosition.Manual;
            BackColor = Color.FromArgb(19, 24, 35);
            DoubleBuffered = true;
            Size = new Size(240, 26);
            Location = new Point(-32000, -32000);

            menu.Items.Add("Open AI LimitScope", null, delegate { OpenPanel(); });
            menu.Items.Add("Refresh now", null, delegate { Raise("refresh"); });
            menu.Items.Add("Reset position", null, delegate { prefs.OffsetX = 0; prefs.OffsetY = 7; prefs.Save(); Track(); });
            badgeItem = new ToolStripMenuItem("Show badge on the ChatGPT app", null, delegate
            {
                prefs.Badge = !prefs.Badge; prefs.Save(); badgeItem.Checked = prefs.Badge; Track();
            });
            badgeItem.Checked = prefs.Badge;
            menu.Items.Add(badgeItem);
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add("Hide badge (show again in AI LimitScope \u2192 Settings)", null, delegate { Raise("disable"); });
            menu.Items.Add("Uninstall helper\u2026", null, delegate
            {
                if (MessageBox.Show("Remove the AI LimitScope helper from this PC?", "AI LimitScope helper", MessageBoxButtons.OKCancel, MessageBoxIcon.Question) != DialogResult.OK) return;
                Installer.Uninstall();
                Raise("disable");
            });
            ContextMenuStrip = menu;

            tip.ShowAlways = true; tip.InitialDelay = 350; tip.AutoPopDelay = 15000;

            tray.ContextMenuStrip = menu;
            tray.Text = "AI LimitScope";
            tray.MouseClick += delegate(object o, MouseEventArgs e) { if (e.Button == MouseButtons.Left) OpenPanel(); };

            // Windows tells us when the ChatGPT window moves, hides or loses focus (see Hook);
            // this slow timer only finds the window and catches anything missed.
            tracker.Interval = 1000; tracker.Tick += delegate { Track(); };
            clock.Interval = 20000; clock.Tick += delegate { Relayout(); };
        }

        void Raise(string cmd) { if (Command != null) Command(cmd); }

        // Where to open the panel window: just below the badge, in Chrome's (96-dpi) coordinates.
        public Dictionary<string, object> PanelAnchor()
        {
            var d = new Dictionary<string, object>();
            d["left"] = (int)Math.Round(Left / UiScale); d["top"] = (int)Math.Round(Bottom / UiScale + 6);
            d["centerX"] = (int)Math.Round((Left + Width / 2.0) / UiScale);
            return d;
        }
        void OpenPanel()
        {
            // We just received the click, so we may hand the foreground to Chrome's new window.
            Native.AllowSetForegroundWindow(-1);
            Raise("open-panel");
        }

        protected override bool ShowWithoutActivation { get { return true; } }
        protected override CreateParams CreateParams
        {
            get
            {
                var cp = base.CreateParams;
                cp.ExStyle |= Native.WS_EX_TOOLWINDOW | Native.WS_EX_NOACTIVATE;
                return cp;
            }
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            finder = new TargetFinder(targets, Handle);
            int round = 2; // DWMWCP_ROUND (Windows 11); ignored on Windows 10
            Native.DwmSetWindowAttribute(Handle, Native.DWMWA_WINDOW_CORNER_PREFERENCE, ref round, 4);
        }

        public void Begin()
        {
            CreateControl();
            var h = Handle; // force the handle
            tray.Visible = true;
            winProc = OnWinEvent;
            IntPtr fg = Native.SetWinEventHook(Native.EVENT_SYSTEM_FOREGROUND, Native.EVENT_SYSTEM_FOREGROUND, IntPtr.Zero, winProc, 0, 0, Native.WINEVENT_OUTOFCONTEXT | Native.WINEVENT_SKIPOWNPROCESS);
            if (fg != IntPtr.Zero) globalHooks.Add(fg);
            Relayout();
            tracker.Start(); clock.Start();
        }

        public void Apply(LimitState s) { State = s; Relayout(); Track(); }

        // ---------- layout & paint
        Font labelFont, valueFont;
        void EnsureFonts()
        {
            float px = 11.5f * UiScale;
            if (valueFont != null && Math.Abs(valueFont.Size - px) < 0.01) return;
            if (labelFont != null) labelFont.Dispose();
            if (valueFont != null) valueFont.Dispose();
            labelFont = new Font("Segoe UI", px, FontStyle.Regular, GraphicsUnit.Pixel);
            valueFont = new Font("Segoe UI Semibold", px, FontStyle.Regular, GraphicsUnit.Pixel);
        }

        struct Part { public string Text; public Font Font; public Color Color; public int Kind; public double Value; public string Band; }
        // Kind: 0 text, 1 bar, 2 dot, 3 gap
        List<Part> Parts()
        {
            var s = State ?? new LimitState();
            var list = new List<Part>();
            Color muted = Color.FromArgb(149, 163, 183), text = Color.FromArgb(232, 238, 248);
            string dotBand = s.Paused ? "unknown" : s.Fresh ? (s.Running ? "running" : "normal") : "unknown";
            list.Add(new Part { Kind = 2, Band = dotBand });
            list.Add(new Part { Kind = 0, Text = "5h", Font = labelFont, Color = muted });
            list.Add(new Part { Kind = 1, Value = s.Fresh ? s.Five : double.NaN, Band = s.Fresh ? s.BandFive : "unknown" });
            list.Add(new Part { Kind = 0, Text = Util.Pct(s.Five), Font = valueFont, Color = s.Fresh ? text : muted });
            string cd = s.Fresh ? Util.Countdown(s.FiveResetAt) : "";
            if (cd.Length > 0) list.Add(new Part { Kind = 0, Text = "↻" + cd, Font = labelFont, Color = muted });
            list.Add(new Part { Kind = 3 });
            list.Add(new Part { Kind = 0, Text = "7d", Font = labelFont, Color = muted });
            list.Add(new Part { Kind = 1, Value = s.Fresh ? s.Week : double.NaN, Band = s.Fresh ? s.BandWeek : "unknown" });
            list.Add(new Part { Kind = 0, Text = Util.Pct(s.Week), Font = valueFont, Color = s.Fresh ? text : muted });
            return list;
        }

        int PartWidth(Graphics g, Part p)
        {
            switch (p.Kind)
            {
                case 0: return TextRenderer.MeasureText(g, p.Text, p.Font, Size.Empty, TextFormatFlags.NoPadding).Width;
                case 1: return (int)Math.Round(34 * UiScale);
                case 2: return (int)Math.Round(7 * UiScale);
                default: return (int)Math.Round(6 * UiScale);
            }
        }

        public void Relayout()
        {
            EnsureFonts();
            using (var bmp = new Bitmap(1, 1))
            using (var g = Graphics.FromImage(bmp))
            {
                int pad = (int)Math.Round(10 * UiScale), gap = (int)Math.Round(5 * UiScale);
                int w = pad * 2;
                var parts = Parts();
                for (int i = 0; i < parts.Count; i++) w += PartWidth(g, parts[i]) + (i > 0 ? gap : 0);
                var size = new Size(w, (int)Math.Round(26 * UiScale));
                if (Size != size) Size = size;
            }
            UpdateTexts();
            Invalidate();
        }

        public void PaintBadge(Graphics g, Rectangle bounds)
        {
            EnsureFonts();
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.TextRenderingHint = TextRenderingHint.ClearTypeGridFit;
            using (var bg = new SolidBrush(Color.FromArgb(19, 24, 35))) g.FillRectangle(bg, bounds);
            using (var pen = new Pen(Color.FromArgb(48, 58, 77), Math.Max(1f, UiScale)))
            using (var path = Rounded(new RectangleF(bounds.X + 0.5f, bounds.Y + 0.5f, bounds.Width - 1, bounds.Height - 1), 8 * UiScale))
                g.DrawPath(pen, path);

            int pad = (int)Math.Round(10 * UiScale), gap = (int)Math.Round(5 * UiScale);
            int x = bounds.X + pad, mid = bounds.Y + bounds.Height / 2;
            var parts = Parts();
            for (int i = 0; i < parts.Count; i++)
            {
                if (i > 0) x += gap;
                var p = parts[i];
                int w = PartWidth(g, p);
                if (p.Kind == 0)
                {
                    var r = new Rectangle(x, bounds.Y, w + 2, bounds.Height);
                    TextRenderer.DrawText(g, p.Text, p.Font, r, p.Color, Color.FromArgb(19, 24, 35),
                        TextFormatFlags.NoPadding | TextFormatFlags.VerticalCenter | TextFormatFlags.Left | TextFormatFlags.SingleLine);
                }
                else if (p.Kind == 1)
                {
                    float h = 5 * UiScale, top = mid - h / 2;
                    using (var track = new SolidBrush(Color.FromArgb(48, 58, 77)))
                    using (var tp = Rounded(new RectangleF(x, top, w, h), h / 2)) g.FillPath(track, tp);
                    if (Util.IsPct(p.Value) && p.Value > 0)
                    {
                        float fw = Math.Max(h, (float)(w * p.Value / 100.0));
                        using (var fill = new SolidBrush(Util.BandColor(p.Band)))
                        using (var fp = Rounded(new RectangleF(x, top, fw, h), h / 2)) g.FillPath(fill, fp);
                    }
                }
                else if (p.Kind == 2)
                {
                    Color c = p.Band == "running" ? Color.FromArgb(170, 154, 250) : Util.BandColor(p.Band);
                    using (var b = new SolidBrush(c)) g.FillEllipse(b, x, mid - w / 2f, w, w);
                }
                else
                {
                    using (var sep = new SolidBrush(Color.FromArgb(70, 82, 104)))
                        g.FillEllipse(sep, x + w / 2f - 1.2f * UiScale, mid - 1.2f * UiScale, 2.4f * UiScale, 2.4f * UiScale);
                }
                x += w;
            }
        }

        static GraphicsPath Rounded(RectangleF r, float radius)
        {
            float d = Math.Min(radius * 2, Math.Min(r.Width, r.Height));
            var p = new GraphicsPath();
            if (d <= 0.5f) { p.AddRectangle(r); return p; }
            p.AddArc(r.X, r.Y, d, d, 180, 90);
            p.AddArc(r.Right - d, r.Y, d, d, 270, 90);
            p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
            p.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
            p.CloseFigure();
            return p;
        }

        protected override void OnPaint(PaintEventArgs e) { PaintBadge(e.Graphics, ClientRectangle); }
        protected override void OnPaintBackground(PaintEventArgs e) { }

        // ---------- tooltip & tray
        void UpdateTexts()
        {
            var s = State ?? new LimitState();
            var sb = new StringBuilder();
            if (!s.Fresh && !string.IsNullOrEmpty(s.Message)) sb.AppendLine(s.Message);
            sb.Append("5-hour: ").Append(Util.Pct(s.Five)).Append(" left");
            if (s.Fresh && !double.IsNaN(s.FiveResetAt)) sb.Append(" · resets in ").Append(Util.Countdown(s.FiveResetAt));
            sb.AppendLine();
            sb.Append("Weekly: ").Append(Util.Pct(s.Week)).Append(" left");
            if (s.Fresh && !double.IsNaN(s.WeekResetAt)) sb.Append(" · resets in ").Append(Util.Countdown(s.WeekResetAt));
            sb.AppendLine();
            if (!string.IsNullOrEmpty(s.Pace)) sb.AppendLine(s.Pace);
            if (s.Running) sb.AppendLine("● A task is running");
            sb.Append(double.IsNaN(s.UpdatedAt) ? "Waiting for AI LimitScope" : "Updated " + Util.Clock(s.UpdatedAt));
            sb.Append(" · click to open \u00b7 drag to move");
            tip.SetToolTip(this, sb.ToString());

            string t = "AI LimitScope · 5h " + Util.Pct(s.Five) + " · 7d " + Util.Pct(s.Week);
            tray.Text = t.Length > 63 ? t.Substring(0, 63) : t;
            SetTrayIcon(s);
        }

        void SetTrayIcon(LimitState s)
        {
            Size sz = SystemInformation.SmallIconSize;
            using (var bmp = RenderTrayIcon(s, sz.Width))
            {
                IntPtr h = bmp.GetHicon();
                var old = trayIconHandle;
                tray.Icon = Icon.FromHandle(h);
                trayIconHandle = h;
                if (old != IntPtr.Zero) Native.DestroyIcon(old);
            }
        }

        // The tray shows the tighter of the two limits as a number on a band-coloured tile.
        public static Bitmap RenderTrayIcon(LimitState s, int size)
        {
            var bmp = new Bitmap(size, size);
            using (var g = Graphics.FromImage(bmp))
            {
                g.SmoothingMode = SmoothingMode.AntiAlias;
                g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
                g.Clear(Color.Transparent);
                double v = double.NaN; string band = "unknown";
                if (s != null && s.Fresh)
                {
                    bool fiveTighter = Util.IsPct(s.Five) && (!Util.IsPct(s.Week) || s.Five <= s.Week);
                    v = fiveTighter ? s.Five : s.Week;
                    band = fiveTighter ? s.BandFive : s.BandWeek;
                }
                using (var b = new SolidBrush(Util.BandColor(band)))
                using (var p = Rounded(new RectangleF(0, 0, size, size), size * 0.22f)) g.FillPath(b, p);
                string text = Util.IsPct(v) ? Math.Round(v).ToString("0") : "—";
                float fs = size * (text.Length >= 3 ? 0.50f : 0.66f);
                using (var f = new Font("Segoe UI", fs, FontStyle.Bold, GraphicsUnit.Pixel))
                using (var tb = new SolidBrush(Color.FromArgb(16, 20, 30)))
                using (var sf = new StringFormat { Alignment = StringAlignment.Center, LineAlignment = StringAlignment.Center })
                    g.DrawString(text, f, tb, new RectangleF(-1, 0, size + 2, size + 1), sf);
            }
            return bmp;
        }

        // ---------- following the ChatGPT window
        void Hide2() { if (Visible) Native.ShowWindow(Handle, Native.SW_HIDE); Visible = false; }

        static readonly string LogPath = Environment.GetEnvironmentVariable("LIMITSCOPE_DOCK_LOG");
        string lastLog = "";
        void Log(string line)
        {
            if (string.IsNullOrEmpty(LogPath) || line == lastLog) return;
            lastLog = line;
            try { File.AppendAllText(LogPath, DateTime.Now.ToString("HH:mm:ss.fff ") + line + Environment.NewLine); } catch { }
        }

        // ---------- event hooks (out-of-context: nothing is loaded into the ChatGPT app)
        Native.WinEventProc winProc;
        readonly List<IntPtr> globalHooks = new List<IntPtr>(), targetHooks = new List<IntPtr>();
        IntPtr hookedTarget = IntPtr.Zero;
        public int EventCount;

        void HookTarget(IntPtr h)
        {
            if (h == hookedTarget) return;
            foreach (var x in targetHooks) Native.UnhookWinEvent(x);
            targetHooks.Clear();
            hookedTarget = h;
            if (h == IntPtr.Zero) return;
            uint pid;
            Native.GetWindowThreadProcessId(h, out pid);
            uint[,] ranges = {
                { Native.EVENT_OBJECT_LOCATIONCHANGE, Native.EVENT_OBJECT_LOCATIONCHANGE },
                { Native.EVENT_OBJECT_SHOW, Native.EVENT_OBJECT_HIDE },
                { Native.EVENT_OBJECT_CLOAKED, Native.EVENT_OBJECT_UNCLOAKED },
                { Native.EVENT_SYSTEM_MINIMIZESTART, Native.EVENT_SYSTEM_MINIMIZEEND } };
            for (int i = 0; i < ranges.GetLength(0); i++)
            {
                IntPtr hook = Native.SetWinEventHook(ranges[i, 0], ranges[i, 1], IntPtr.Zero, winProc, pid, 0, Native.WINEVENT_OUTOFCONTEXT);
                if (hook != IntPtr.Zero) targetHooks.Add(hook);
            }
        }

        void OnWinEvent(IntPtr hook, uint ev, IntPtr hwnd, int idObject, int idChild, uint thread, uint time)
        {
            // Only whole-window events of the ChatGPT window (not carets, menus or controls), plus focus changes.
            if (ev == Native.EVENT_SYSTEM_FOREGROUND || (hwnd == hookedTarget && idObject == 0)) { EventCount++; Track(); }
        }

        public void Track()
        {
            if (finder == null) { Log("no finder"); return; }
            target = finder.Find();
            bool found = target != IntPtr.Zero && Native.IsWindow(target);
            HookTarget(found ? target : IntPtr.Zero);
            if (found != attachedReported) { attachedReported = found; if (AttachedChanged != null) AttachedChanged(found); }
            bool show = found && prefs.Badge && State != null && Native.IsWindowVisible(target) && !Native.IsIconic(target) && !Native.Cloaked(target);
            if (!show) { Log("hide found=" + found + " state=" + (State != null)); Hide2(); return; }
            if (dragging) return;

            uint dpi = 96;
            try { dpi = Native.GetDpiForWindow(target); } catch { }
            float scale = Math.Max(1f, dpi / 96f);
            if (Math.Abs(scale - UiScale) > 0.01f) { UiScale = scale; Relayout(); }

            Native.RECT r = Native.Bounds(target);
            int x = (r.Left + r.Right) / 2 + (int)Math.Round(prefs.OffsetX * UiScale) - Width / 2;
            int y = r.Top + (int)Math.Round(prefs.OffsetY * UiScale);
            x = Math.Max(r.Left + 2, Math.Min(x, r.Right - Width - 2));
            y = Math.Max(r.Top, Math.Min(y, r.Bottom - Height - 2));

            Log("target=" + target + " frame=" + r.Left + "," + r.Top + "," + r.Right + "," + r.Bottom + " scale=" + UiScale + " -> " + x + "," + y + " size=" + Width + "x" + Height);
            if (!Visible) { Visible = true; Native.ShowWindow(Handle, Native.SW_SHOWNOACTIVATE); }

            // Keep the badge directly above the ChatGPT window in the z-order: other apps
            // that cover the ChatGPT window cover the badge too; it is not "always on top".
            IntPtr prev = Native.GetWindow(target, Native.GW_HWNDPREV);
            if (prev != Handle)
            {
                IntPtr after = (prev == IntPtr.Zero || (Native.ExStyle(prev) & Native.WS_EX_TOPMOST) != 0) ? Native.HWND_TOP : prev;
                Native.SetWindowPos(Handle, after, x, y, 0, 0, Native.SWP_NOSIZE | Native.SWP_NOACTIVATE | Native.SWP_NOOWNERZORDER);
            }
            else if (Left != x || Top != y)
            {
                Native.SetWindowPos(Handle, IntPtr.Zero, x, y, 0, 0, Native.SWP_NOSIZE | Native.SWP_NOZORDER | Native.SWP_NOACTIVATE);
            }
        }

        // ---------- dragging (horizontal and vertical offset is remembered relative to the window)
        protected override void OnMouseDown(MouseEventArgs e)
        {
            base.OnMouseDown(e);
            if (e.Button != MouseButtons.Left) return;
            dragging = true; dragStart = Cursor.Position; formStart = Location; Capture = true;
        }
        protected override void OnMouseMove(MouseEventArgs e)
        {
            base.OnMouseMove(e);
            if (!dragging) return;
            Point c = Cursor.Position;
            Native.SetWindowPos(Handle, IntPtr.Zero, formStart.X + c.X - dragStart.X, formStart.Y + c.Y - dragStart.Y, 0, 0,
                Native.SWP_NOSIZE | Native.SWP_NOZORDER | Native.SWP_NOACTIVATE);
        }
        protected override void OnMouseUp(MouseEventArgs e)
        {
            base.OnMouseUp(e);
            if (!dragging) return;
            dragging = false; Capture = false;
            Point up = Cursor.Position;
            if (Math.Abs(up.X - dragStart.X) < 4 && Math.Abs(up.Y - dragStart.Y) < 4)
            {
                // A click, not a drag: open the full AI LimitScope panel.
                Native.SetWindowPos(Handle, IntPtr.Zero, formStart.X, formStart.Y, 0, 0, Native.SWP_NOSIZE | Native.SWP_NOZORDER | Native.SWP_NOACTIVATE);
                OpenPanel();
                return;
            }
            if (target != IntPtr.Zero)
            {
                Native.RECT r = Native.Bounds(target);
                prefs.OffsetX = ((Left + Width / 2.0) - (r.Left + r.Right) / 2.0) / UiScale;
                prefs.OffsetY = (Top - r.Top) / UiScale;
                prefs.Save();
            }
            Track();
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                tracker.Stop(); clock.Stop();
                foreach (var x in globalHooks) Native.UnhookWinEvent(x);
                HookTarget(IntPtr.Zero);
                tray.Visible = false; tray.Dispose();
                if (trayIconHandle != IntPtr.Zero) Native.DestroyIcon(trayIconHandle);
            }
            base.Dispose(disposing);
        }
    }


    // ---------------------------------------------------------------- confirmation that closes by itself
    static class Toast
    {
        public static void Show(string title, string text)
        {
            var f = new Form
            {
                FormBorderStyle = FormBorderStyle.None, ShowInTaskbar = false, TopMost = true,
                StartPosition = FormStartPosition.Manual, BackColor = Color.FromArgb(19, 24, 35), Size = new Size(340, 74)
            };
            var wa = Screen.PrimaryScreen.WorkingArea;
            f.Location = new Point(wa.Right - f.Width - 16, wa.Bottom - f.Height - 16);
            f.Controls.Add(new Label { Text = title, ForeColor = Color.FromArgb(105, 207, 161), Font = new Font("Segoe UI Semibold", 11f), AutoSize = false, Bounds = new Rectangle(16, 12, 310, 24) });
            f.Controls.Add(new Label { Text = text, ForeColor = Color.FromArgb(200, 210, 225), Font = new Font("Segoe UI", 9f), AutoSize = false, Bounds = new Rectangle(16, 38, 310, 24) });
            var t = new System.Windows.Forms.Timer { Interval = 3500 };
            t.Tick += delegate { t.Stop(); f.Close(); };
            f.Shown += delegate { t.Start(); };
            f.Click += delegate { f.Close(); };
            Application.Run(f);
        }
    }

    // ---------------------------------------------------------------- self-install
    // Double-clicking the downloaded file installs it for the current user (no admin):
    // copies itself to %LOCALAPPDATA%\AILimitScope, finds the AI LimitScope extension ID
    // in the local Chrome/Edge/Brave profiles, and registers the Native Messaging host.
    static class Installer
    {
        public const string HostName = "com.ailimitscope.dock";
        public const string ExeName = "LimitScopeDock.exe";
        static readonly string[] RegRoots = {
            @"Software\Google\Chrome\NativeMessagingHosts\",
            @"Software\Microsoft\Edge\NativeMessagingHosts\",
            @"Software\BraveSoftware\Brave-Browser\NativeMessagingHosts\" };
        static readonly string[] ProfileRoots = {
            @"Google\Chrome\User Data", @"Google\Chrome Beta\User Data", @"Google\Chrome Dev\User Data",
            @"Microsoft\Edge\User Data", @"BraveSoftware\Brave-Browser\User Data" };

        public static string Dest = Util.DataDir();
        public static bool UseRegistry = true;
        public static string PrefsBase = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);

        public static string InstalledExe() { return Path.Combine(Dest, ExeName); }
        public static string ManifestPath() { return Path.Combine(Dest, HostName + ".json"); }

        public static bool IsInstalled()
        {
            if (!File.Exists(InstalledExe()) || !File.Exists(ManifestPath())) return false;
            if (!UseRegistry) return true;
            using (var k = Registry.CurrentUser.OpenSubKey(RegRoots[0] + HostName)) return k != null;
        }

        static JavaScriptSerializer Json() { var j = new JavaScriptSerializer(); j.MaxJsonLength = int.MaxValue; return j; }
        static string ReadShared(string path)
        {
            using (var fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
            using (var r = new StreamReader(fs, Encoding.UTF8)) return r.ReadToEnd();
        }
        static bool NameMatches(Dictionary<string, object> manifest)
        {
            if (manifest == null) return false;
            foreach (string k in new[] { "name", "short_name" })
            {
                object v;
                if (manifest.TryGetValue(k, out v) && v is string && ((string)v).IndexOf("AI LimitScope", StringComparison.OrdinalIgnoreCase) >= 0) return true;
            }
            return false;
        }
        static bool IsLimitScope(Dictionary<string, object> entry, string profileDir)
        {
            if (entry == null) return false;
            object v;
            if (entry.TryGetValue("manifest", out v) && NameMatches(v as Dictionary<string, object>)) return true;
            if (!entry.TryGetValue("path", out v) || !(v is string)) return false;
            string p = (string)v;
            try
            {
                string dir = Path.IsPathRooted(p) ? p : Path.Combine(profileDir, "Extensions", p);
                string mf = Path.Combine(dir, "manifest.json");
                if (!File.Exists(mf)) return false;
                return NameMatches(Json().DeserializeObject(ReadShared(mf)) as Dictionary<string, object>);
            }
            catch { return false; }
        }

        // Every profile that has AI LimitScope installed (from the store or unpacked) contributes its ID.
        public static List<string> FindExtensionIds()
        {
            var ids = new List<string>();
            var idPattern = new System.Text.RegularExpressions.Regex("^[a-p]{32}$");
            foreach (string root in ProfileRoots)
            {
                string dir = Path.Combine(PrefsBase, root);
                if (!Directory.Exists(dir)) continue;
                string[] profiles;
                try { profiles = Directory.GetDirectories(dir); } catch { continue; }
                foreach (string profile in profiles)
                    foreach (string file in new[] { "Secure Preferences", "Preferences" })
                    {
                        string path = Path.Combine(profile, file);
                        if (!File.Exists(path)) continue;
                        try
                        {
                            var d = Json().DeserializeObject(ReadShared(path)) as Dictionary<string, object>;
                            object ext, settings;
                            if (d == null || !d.TryGetValue("extensions", out ext) || !(ext is Dictionary<string, object>)) continue;
                            if (!((Dictionary<string, object>)ext).TryGetValue("settings", out settings)) continue;
                            var all = settings as Dictionary<string, object>;
                            if (all == null) continue;
                            foreach (var kv in all)
                                if (idPattern.IsMatch(kv.Key) && !ids.Contains(kv.Key) && IsLimitScope(kv.Value as Dictionary<string, object>, profile))
                                    ids.Add(kv.Key);
                        }
                        catch { }
                    }
            }
            return ids;
        }

        public static void StopOtherCopies()
        {
            int me = Process.GetCurrentProcess().Id;
            string self = Path.GetFileNameWithoutExtension(Application.ExecutablePath);
            foreach (string name in new[] { "LimitScopeDock", self })
                foreach (var p in Process.GetProcessesByName(name))
                    using (p)
                    {
                        if (p.Id == me) continue;
                        try { p.Kill(); p.WaitForExit(2000); } catch { }
                    }
        }

        public static void Install(List<string> ids)
        {
            Directory.CreateDirectory(Dest);
            StopOtherCopies();
            string self = Path.GetFullPath(Application.ExecutablePath);
            string target = Path.GetFullPath(InstalledExe());
            if (!string.Equals(self, target, StringComparison.OrdinalIgnoreCase))
            {
                for (int i = 0; ; i++)
                {
                    try { File.Copy(self, target, true); break; }
                    catch (IOException) { if (i >= 10) throw; Thread.Sleep(300); }
                }
            }
            var origins = new List<string>();
            foreach (string id in ids) origins.Add("chrome-extension://" + id + "/");
            var manifest = new Dictionary<string, object>();
            manifest["name"] = HostName;
            manifest["description"] = "AI LimitScope badge for the ChatGPT desktop app";
            manifest["path"] = target;
            manifest["type"] = "stdio";
            manifest["allowed_origins"] = origins;
            File.WriteAllText(ManifestPath(), Json().Serialize(manifest), new UTF8Encoding(false));
            if (UseRegistry)
                foreach (string root in RegRoots)
                    using (var k = Registry.CurrentUser.CreateSubKey(root + HostName)) k.SetValue("", ManifestPath());
        }

        public static void Uninstall()
        {
            if (UseRegistry)
                foreach (string root in RegRoots)
                    try { Registry.CurrentUser.DeleteSubKeyTree(root + HostName, false); } catch { }
            try { File.Delete(ManifestPath()); } catch { }
            try { File.Delete(Path.Combine(Dest, "dock.json")); } catch { }
            // A running program cannot delete its own file; a hidden cmd removes the folder a moment later.
            try { Process.Start(new ProcessStartInfo("cmd.exe", "/c ping -n 3 127.0.0.1 >nul & rmdir /s /q \"" + Dest + "\"") { CreateNoWindow = true, UseShellExecute = false, WindowStyle = ProcessWindowStyle.Hidden }); } catch { }
        }

        const string Title = "AI LimitScope helper";

        // Double-click flow. Returns the process exit code.
        public static int Interactive(bool quiet)
        {
            bool newer = false;
            if (IsInstalled())
            {
                try { newer = new Version(Program.Version) > new Version(FileVersionInfo.GetVersionInfo(InstalledExe()).FileVersion); } catch { newer = true; }
            }
            if (IsInstalled() && !quiet && !newer)
            {
                var r = MessageBox.Show("The AI LimitScope helper is already installed.\n\nYes — update / repair it\nNo — uninstall it",
                    Title, MessageBoxButtons.YesNoCancel, MessageBoxIcon.Question);
                if (r == DialogResult.Cancel) return 0;
                if (r == DialogResult.No)
                {
                    StopOtherCopies(); Uninstall();
                    MessageBox.Show("Uninstalled. The badge is gone; AI LimitScope keeps working in Chrome.", Title, MessageBoxButtons.OK, MessageBoxIcon.Information);
                    return 0;
                }
            }
            var ids = FindExtensionIds();
            if (ids.Count == 0)
            {
                if (!quiet) MessageBox.Show("AI LimitScope wasn't found in Chrome or Edge.\n\nAdd the extension to Chrome first, then run this file again.",
                    Title, MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return 3;
            }
            try { Install(ids); }
            catch (Exception e)
            {
                if (!quiet) MessageBox.Show("Setup could not finish: " + e.Message, Title, MessageBoxButtons.OK, MessageBoxIcon.Error);
                return 4;
            }
            if (!quiet) Toast.Show(newer ? "AI LimitScope helper updated \u2713" : "AI LimitScope helper installed \u2713",
                "The badge appears on the ChatGPT app in a few seconds.");
            return 0;
        }
    }

    // ---------------------------------------------------------------- entry point
    static class Program
    {
        public const string Version = "1.2.0";
        // Lets tests run a second copy next to an installed one without touching it.
        public static readonly string TestSuffix = Environment.GetEnvironmentVariable("LIMITSCOPE_DOCK_TEST") ?? "";

        [STAThread]
        static int Main(string[] args)
        {
            try { Native.SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch { } // per-monitor v2

            var targets = new List<string> { "ChatGPT" };
            bool demo = false, fromBrowser = false, install = false, quiet = false; string render = null;
            foreach (string a in args)
            {
                if (a.StartsWith("--target=")) { targets = new List<string>(a.Substring(9).Split(',')); }
                else if (a == "--demo") demo = true;
                else if (a.StartsWith("--render=")) render = a.Substring(9);
                else if (a.StartsWith("chrome-extension://")) fromBrowser = true;   // Chrome passes the caller's origin
                else if (a == "--install") install = true;                          // test hooks for the installer
                else if (a == "--quiet") quiet = true;
                else if (a == "--no-registry") Installer.UseRegistry = false;
                else if (a.StartsWith("--dest=")) Installer.Dest = a.Substring(7);
                else if (a.StartsWith("--prefs-base=")) Installer.PrefsBase = a.Substring(13);
            }
            // Started by double-click (not by the browser): install, update or uninstall.
            if (install || (!fromBrowser && !demo && render == null))
            {
                Application.EnableVisualStyles();
                return Installer.Interactive(quiet);
            }

            // One badge per user session.
            bool fresh;
            using (var mutex = new Mutex(true, "AILimitScopeDock-" + Environment.UserName + TestSuffix, out fresh))
            {
                if (!fresh && render == null)
                {
                    // An older copy is still shutting down; wait briefly for it.
                    try { if (!mutex.WaitOne(3000)) return 2; } catch (AbandonedMutexException) { }
                }

                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                var form = new DockForm(targets.ToArray());

                if (render != null) return RenderSamples(form, render);

                NativeIo io = null;
                form.Command += delegate(string cmd)
                {
                    var msg = cmd == "open-panel" ? form.PanelAnchor() : new Dictionary<string, object>();
                    msg["type"] = cmd;
                    if (io != null) io.Send(msg);
                    if (cmd == "disable") Application.Exit();
                };
                form.AttachedChanged += delegate(bool attached)
                {
                    if (io != null) io.Send(new Dictionary<string, object> { { "type", "status" }, { "attached", attached } });
                };
                form.Begin();

                if (demo) form.Apply(LimitState.Sample());
                else
                {
                    io = new NativeIo();
                    io.Message += delegate(Dictionary<string, object> m)
                    {
                        object type;
                        m.TryGetValue("type", out type);
                        if ("state".Equals(type))
                        {
                            var s = LimitState.From(m);
                            try { form.BeginInvoke((Action)delegate { form.Apply(s); }); } catch { }
                        }
                        else if ("quit".Equals(type))
                        {
                            try { form.BeginInvoke((Action)Application.Exit); } catch { }
                        }
                    };
                    io.Closed += delegate { try { form.BeginInvoke((Action)Application.Exit); } catch { Environment.Exit(0); } };
                    io.Start();
                    io.Send(new Dictionary<string, object> { { "type", "hello" }, { "version", Version } });
                }

                Application.Run(new ApplicationContext());
                form.Dispose();
                try { mutex.ReleaseMutex(); } catch { }
            }
            return 0;
        }

        // Test helper: draws the badge and tray icon to PNG files without showing a window.
        static int RenderSamples(DockForm form, string path)
        {
            var states = new[] { LimitState.Sample(), new LimitState { Message = "Waiting for data" } };
            states[1].UpdatedAt = double.NaN;
            float[] scales = { 1f, 1.5f };
            int y = 0, width = 0, height = 0;
            var tiles = new List<Bitmap>();
            foreach (var st in states)
                foreach (float sc in scales)
                {
                    form.State = st; form.UiScale = sc; form.Relayout();
                    var bmp = new Bitmap(form.Width, form.Height);
                    using (var g = Graphics.FromImage(bmp)) form.PaintBadge(g, new Rectangle(0, 0, bmp.Width, bmp.Height));
                    tiles.Add(bmp); width = Math.Max(width, bmp.Width); height += bmp.Height + 8;
                }
            var crit = LimitState.Sample(); crit.Five = 4; crit.BandFive = "critical";
            var icons = new[] { DockForm.RenderTrayIcon(LimitState.Sample(), 32), DockForm.RenderTrayIcon(crit, 32), DockForm.RenderTrayIcon(null, 32) };
            height += 40;
            using (var sheet = new Bitmap(width + 16, height + 8))
            using (var g = Graphics.FromImage(sheet))
            {
                g.Clear(Color.FromArgb(230, 232, 236));
                y = 8;
                foreach (var t in tiles) { g.DrawImage(t, 8, y); y += t.Height + 8; t.Dispose(); }
                int x = 8;
                foreach (var ic in icons) { g.DrawImage(ic, x, y); x += 40; ic.Dispose(); }
                sheet.Save(path, System.Drawing.Imaging.ImageFormat.Png);
            }
            return 0;
        }
    }
}
