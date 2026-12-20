// Narrow Windows bridge. Arguments identify a single consented HWND and process.
// No shell, clipboard, background listener or executable commands.
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Automation;

class CanvasDesktop {
    [StructLayout(LayoutKind.Sequential)] struct RECT { public int Left,Top,Right,Bottom; }
    [StructLayout(LayoutKind.Sequential)] struct POINT { public int X,Y; }
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h,out uint pid);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h,uint flags);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h,out RECT r);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h,int attribute,out RECT r,int size);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool SetCursorPos(int x,int y);
    [DllImport("user32.dll")] static extern bool GetCursorPos(out POINT p);
    [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(POINT p);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
    [DllImport("user32.dll")] static extern void mouse_event(uint flags,uint x,uint y,int data,UIntPtr info);
    [DllImport("user32.dll")] static extern void keybd_event(byte key,byte scan,uint flags,UIntPtr info);
    static IntPtr target;
    static RECT rect;
    static string identity;

    static void Check(bool ok,string reason) { if (!ok) throw new Exception(reason); }
    static string Validate() {
        uint pid;
        GetWindowThreadProcessId(target,out pid);
        Check(pid!=0 && GetAncestor(target,2)==target && IsWindowVisible(target) && !IsIconic(target),
            "Restore the selected window or select it again.");
        var key=pid+"-"+Process.GetProcessById((int)pid).StartTime.ToFileTimeUtc();
        Check(identity=="bind" || identity==key,"The selected application changed.");
        if(DwmGetWindowAttribute(target,9,out rect,16)!=0)
            Check(GetWindowRect(target,out rect),"Cannot measure this window.");
        Check(rect.Right>rect.Left && rect.Bottom>rect.Top,"Invalid window bounds.");
        return key;
    }

    static void Focused() {
        Validate();
        Check(GetForegroundWindow()==target,"Bring the selected window to the front and retry.");
        foreach(int k in new int[]{1,2,16,17,18,91,92}) Check(GetAsyncKeyState(k)>=0,"Release mouse buttons and modifiers first.");
    }

    static void Read() {
        var root=AutomationElement.FromHandle(target);
        var walker=TreeWalker.ControlViewWalker;
        var pending=new System.Collections.Generic.Queue<AutomationElement>();
        pending.Enqueue(root);
        int n=0, lines=0;
        var limit=Stopwatch.StartNew();
        while(pending.Count>0 && n<400 && lines<95 && limit.ElapsedMilliseconds<2500) {
            var parent=pending.Dequeue();
            try {
                for(var el=walker.GetFirstChild(parent);el!=null && n++<400 && lines<95;el=walker.GetNextSibling(el)) {
                    var v=el.Current;
                    if(v.IsPassword || v.IsOffscreen) continue;
                    pending.Enqueue(el);
                    var box=v.BoundingRectangle;
                    if(box.IsEmpty || box.Width<1 || box.Height<1) continue;
                    var x=(int)Math.Round((box.X+box.Width/2-rect.Left)*1000/(rect.Right-rect.Left));
                    var y=(int)Math.Round((box.Y+box.Height/2-rect.Top)*1000/(rect.Bottom-rect.Top));
                    if(x<0 || y<0 || x>999 || y>999) continue;
                    var name=(v.Name ?? "").Replace('\n',' ').Replace('\r',' ').Trim();
                    if(name.Length==0 && !v.IsKeyboardFocusable) continue;
                    Console.WriteLine("[{0},{1}] {2} {3}",x,y,v.ControlType.ProgrammaticName.Replace("ControlType.",""),name.Substring(0,Math.Min(110,name.Length)));
                    lines++;
                }
            } catch(ElementNotAvailableException) {}
        }
    }

    static void Input(string[] a) {
        SetForegroundWindow(target);
        Thread.Sleep(150);
        Focused();
        if(a[2]=="desktop_click" || a[2]=="desktop_scroll") {
            int x=int.Parse(a[3]),y=int.Parse(a[4]);
            Check(x>=0 && x<1000 && y>=0 && y<1000,"Invalid point.");
            int px=rect.Left+x*(rect.Right-rect.Left)/1000, py=rect.Top+y*(rect.Bottom-rect.Top)/1000;
            Check(SetCursorPos(px,py),"Pointer unavailable.");
            Thread.Sleep(70);
            POINT pt;
            Focused();
            Check(GetCursorPos(out pt) && pt.X==px && pt.Y==py && GetAncestor(WindowFromPoint(pt),2)==target,
                "Point is covered or outside the selected window.");
            if(a[2]=="desktop_click") {
                mouse_event(2,0,0,0,UIntPtr.Zero);
                mouse_event(4,0,0,0,UIntPtr.Zero);
            } else mouse_event(0x800,0,0,a[5]=="up"?360:-360,UIntPtr.Zero);
        } else if(a[2]=="desktop_key") {
            byte key=byte.Parse(a[3]);
            Check(key==9 || key==13 || key==27 || (key>=37 && key<=40),"Unsupported key.");
            Focused();
            keybd_event(key,0,0,UIntPtr.Zero);
            keybd_event(key,0,2,UIntPtr.Zero);
        } else if(a[2]=="desktop_fill") {
            var text=Console.In.ReadToEnd();
            Check(text.Length<=4000,"Text too long.");
            var field=AutomationElement.FocusedElement;
            Check(field!=null && field.Current.ControlType==ControlType.Edit && !field.Current.IsPassword &&
                field.Current.ProcessId==AutomationElement.FromHandle(target).Current.ProcessId,"Click a non-password edit field first.");
            object pattern;
            Check(field.TryGetCurrentPattern(ValuePattern.Pattern,out pattern),"This field does not support Windows text replacement.");
            Focused();
            Check(field.Current.HasKeyboardFocus,"Focus changed.");
            ((ValuePattern)pattern).SetValue(text);
        } else throw new Exception("Unknown input.");
    }

    [STAThread] static int Main(string[] a) {
        Console.OutputEncoding=new UTF8Encoding(false);
        Console.InputEncoding=new UTF8Encoding(false);
        try {
            SetProcessDpiAwarenessContext(new IntPtr(-4));
            target=new IntPtr(long.Parse(a[0]));
            identity=a[1];
            string key=Validate();
            if(identity=="bind") { Console.Write(key); return 0; }
            if(a[2]=="desktop_read") Read();
            else Input(a);
            return 0;
        } catch(Exception e) { Console.Error.Write(e.Message); return 1; }
    }
}
