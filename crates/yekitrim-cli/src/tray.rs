//! `yekitrim-tray`：Windows 托盘 **薄启动器** —— 双击即后台起 `yekitrim server`，并打开界面。
//!
//! ## 它为什么必须"薄"
//!
//! 这里**刻意不 `use` 任何 `yekitrim_*` crate**（连 `yekitrim-core::path` 都不碰）。
//! 原因：`yekitrim-core` → `sherpa-onnx`（静态链接的 C++ ASR 引擎）**是整条依赖图的根**，
//! 只要引用 core 的任何一个符号，链接器就会把 ASR 一起拉进来 —— 最重的一坨（`libsherpa_onnx_sys`
//! 的 rlib 单个 **869 MB**，最终 exe 里几十 MB）。上一版就是这样：托盘 57 MB，和主程序一样重。
//!
//! 所以本文件只用 **std + windows-sys**，并把"真正干活"整个交给同目录的 `yekitrim.exe`：
//!
//! ```text
//! 双击 yekitrim-tray.exe
//!  ① 生成关停令牌（只在内存与子进程 env 里）→ spawn `yekitrim.exe server --local-no-auth --open`
//!       · CREATE_NO_WINDOW：它是 console 子系统，不这样会闪一个黑框
//!       · stdout/stderr 都接管道：stdout 用来抓"实际监听地址"，两个都必须**持续排空**
//!  ② 从子进程 stdout 抓 `WebUI: http://…` → 记下来（托盘菜单要用）
//!       子进程很快退出且码 0、又没抓到地址 ⇒ "端口上已经有一个 YekiTrim，已帮你打开"
//!       （这条是 `server` 自己处理的：`--open` + 对端是 YekiTrim ⇒ 开它的页面并 Ok 返回）
//!  ③ 托盘循环：左键开网页 / 右键 · 打开网页 · 退出
//!  ④ 退出 = 摘图标（立刻有反馈）→ POST `/api/shutdown` 带令牌 → 等子进程收尾 → 超时则 taskkill
//! ```
//!
//! ## 两条跨进程契约（本文件与 `yekitrim-server` 各写一份，**改一处必须改两处**）
//!
//! 1. 关停令牌走 **环境变量**（`SHUTDOWN_TOKEN_ENV`）：本仓有现成的不变式"秘密不进进程列表"
//!    （`--admin-password-file` 就是为它存在的），所以不用命令行参数。
//! 2. 实际监听地址从子进程 stdout 的 **`WebUI: http://…`** 那行抓。
//!
//! ⚠️ 这两条本可以靠链接 `yekitrim-server` 共享常量来保证，但那样就把 ASR 拉回来了 ——
//! 这个"抄一份"是**刻意换体积**的取舍；改了名字的表现是托盘退不掉（降级成 taskkill），不会崩。
//!
//! ## 已知取舍
//!
//! · 两个进程：托盘（几 MB）+ 真正干活的 `yekitrim.exe`。任务管理器里干活的是后者。
//! · 托盘被**强杀**（任务管理器"结束任务"）：服务**不会**变成孤儿 —— 子进程被放进了一个
//!   `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` 的 Job，父进程一死系统就把它一起收走。
//!   代价是那一刀是 `TerminateProcess`，锁会残留（下次启动看到"pid 不存在"会自动接管）。
//!   见 `make_kill_on_close_job`。

#![cfg_attr(windows, windows_subsystem = "windows")]

fn main() {
    #[cfg(windows)]
    win::main_impl();
    #[cfg(target_os = "linux")]
    linux::main_impl();
    #[cfg(not(any(windows, target_os = "linux")))]
    {
        eprintln!("yekitrim-tray 只有 Windows 与 Linux 版；其它平台请直接用 `yekitrim server`。");
        std::process::exit(1);
    }
}

#[cfg(windows)]
mod win {
    use std::ffi::c_void;
    use std::io::{BufRead, BufReader, Read, Write};
    use std::net::TcpStream;
    use std::os::windows::io::AsRawHandle;
    use std::os::windows::process::CommandExt;
    use std::path::PathBuf;
    use std::process::{Child, Command, Stdio};
    use std::sync::{Arc, Mutex};
    use std::time::{Duration, Instant};

    use windows_sys::Win32::Foundation::{CloseHandle, HWND, LPARAM, LRESULT, POINT, WPARAM};
    use windows_sys::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
        SetInformationJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
        JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    };
    use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows_sys::Win32::UI::Shell::{
        Shell_NotifyIconW, NIF_ICON, NIF_MESSAGE, NIF_TIP, NIM_ADD, NIM_DELETE, NOTIFYICONDATAW,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        AppendMenuW, CreatePopupMenu, CreateWindowExW, DefWindowProcW, DestroyMenu, DestroyWindow,
        DispatchMessageW, GetCursorPos, GetMessageW, GetWindowLongPtrW, LoadCursorW, LoadIconW,
        LoadImageW, PostMessageW, PostQuitMessage, RegisterClassW, SetForegroundWindow,
        SetWindowLongPtrW, TrackPopupMenu, TranslateMessage, CREATESTRUCTW, CW_USEDEFAULT,
        GWLP_USERDATA, IDC_ARROW, IDI_APPLICATION, IMAGE_ICON, MF_GRAYED, MF_SEPARATOR, MF_STRING,
        MSG, TPM_RETURNCMD, TPM_RIGHTBUTTON, WM_APP, WM_CLOSE, WM_COMMAND, WM_CONTEXTMENU,
        WM_CREATE, WM_DESTROY, WM_LBUTTONUP, WM_RBUTTONUP, WNDCLASSW, WS_EX_NOACTIVATE,
        WS_OVERLAPPED,
    };

    // ---------------------------------------------------------------- 跨进程契约
    /// ⚠️ 必须与 `yekitrim-server` 的 `auth::SHUTDOWN_TOKEN_ENV` **逐字一致**（见文件头"两条契约"）。
    const SHUTDOWN_TOKEN_ENV: &str = "YEKITRIM_SHUTDOWN_TOKEN";
    /// ⚠️ 必须与 `yekitrim-server` 的 `auth::SHUTDOWN_TOKEN_HEADER` 逐字一致。
    const SHUTDOWN_TOKEN_HEADER: &str = "x-yekitrim-shutdown-token";
    /// 子进程启动时打的那行（`WebUI: http://…`）—— 契约之二。
    const URL_MARKER: &str = "WebUI: http://";
    /// "已经有一个在跑"时 `server` 打的那句（用于把"已开好页面"与"启动失败"区分开）。
    const ALREADY_RUNNING_MARKER: &str = "已有一个 YekiTrim";

    const WM_TRAY: u32 = WM_APP + 1;
    const ID_OPEN: usize = 1;
    const ID_QUIT: usize = 2;
    const TRAY_UID: u32 = 1;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    /// 等子进程把监听地址打出来的上限（慢盘上首次建库+装字体可能要十几秒，给宽一点）
    const READY_TIMEOUT: Duration = Duration::from_secs(45);
    /// 发出关停请求后，等子进程自己收尾的上限（server 侧还有 3 秒的优雅关停时限）
    const EXIT_TIMEOUT: Duration = Duration::from_secs(10);

    /// 挂在窗口 `GWLP_USERDATA` 上的共享状态
    struct Shared {
        /// 子进程 stdout 里抓到的**实际**地址（端口被占时 server 会自己换一个）
        url: Mutex<Option<String>>,
        child: Mutex<Option<Child>>,
        token: String,
        stopping: Mutex<bool>,
        hwnd: Mutex<isize>,
        /// "父死子死" Job 的句柄。**故意不显式关**（进程退出时由系统关掉，
        /// 于是 `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` 生效、子进程被一起收走）。
        job: Mutex<isize>,
    }

    impl Shared {
        fn open(&self) {
            match self.url.lock().unwrap().clone() {
                Some(u) => open_url(&u),
                None => message_box(
                    "YekiTrim",
                    "服务还在启动中（或启动失败）。\n详情见数据目录 logs/ 下的日志。",
                ),
            }
        }

        fn quit(&self) {
            let mut stopping = self.stopping.lock().unwrap();
            if *stopping {
                return;
            }
            *stopping = true;
            // ① 先摘图标：server 侧还要等 SSE 收尾（最多 3 秒 + 我们这里最多 10 秒），
            //    图标还杵着的话用户看到的就是"点了退出没反应"。
            let hwnd = *self.hwnd.lock().unwrap();
            if hwnd != 0 {
                tray_icon(hwnd, 0, "", false);
            }
            // ② 请 server 优雅关停（等价 Ctrl+C：锁会被写成 pid=0）
            let mut child = self.child.lock().unwrap().take();
            if let (Some(url), Some(ch)) = (self.url.lock().unwrap().clone(), child.as_mut()) {
                let sent = post_shutdown(&url, &self.token);
                log(format!("关停请求已发出={sent}（{url}）"));
                // ③ 等它自己收尾
                if wait_exit(ch, EXIT_TIMEOUT) {
                    log("子进程已正常退出");
                    self.close_window();
                    return;
                }
                log("等超时，强制结束子进程");
            }
            if let Some(mut ch) = child {
                kill_tree(ch.id());
                let _ = ch.wait();
            }
            self.close_window();
        }

        /// 打破消息循环（`WM_CLOSE` → `WM_DESTROY` → `PostQuitMessage`）。
        ///
        /// ⚠️ 这里**必须自己发**：旧（同进程）设计里是 server 线程在收尾后 `PostMessageW(WM_CLOSE)`，
        /// 现在托盘进程里根本没有 server 线程。而"看门狗"那条腿也指望不上 —— `quit()` 已经把
        /// child 从 `Shared` 里 `take()` 走了，看门狗再 `try_wait` 只会看到 `None`。
        /// 漏了这句的表现是：**子进程已经优雅退出、锁也干净了，托盘进程却一直挂着**（实测踩到）。
        fn close_window(&self) {
            let hwnd = *self.hwnd.lock().unwrap();
            if hwnd != 0 {
                unsafe { PostMessageW(hwnd, WM_CLOSE, 0, 0) };
            }
        }
    }

    /// 建一个 **`JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`** 的 Job，并把子进程放进去。
    ///
    /// 这是"托盘无论怎么死，服务都不会变成孤儿"的正解：任务管理器**结束任务**是
    /// `TerminateProcess`，父进程没有任何机会收尾（连 Drop 都不跑），只能靠系统 ——
    /// 而 job 句柄一关，系统就会把 job 里的进程全杀掉。
    ///
    /// ⚠️ 句柄**故意不显式关**（存成 `isize`，没有 Drop）：进程退出时系统关它，
    /// 那一刻才触发 KILL_ON_JOB_CLOSE。正常退出时子进程早已收尾，所以这一刀砍不到东西。
    /// ⚠️ 放进 job 也意味着**它拉起的孙进程**（ffmpeg / 底座 / taskkill…）都在同一个 job 里 ——
    /// 这正是我们要的（别留孤儿 ffmpeg）。
    /// ⚠️ 失败（例如外层已有不允许 breakaway 的 job）**只记日志、不拦启动**：
    /// 退化成"托盘被杀后服务会留着"，而不是托拉起不来。
    fn make_kill_on_close_job(child: &Child) -> isize {
        unsafe {
            let job = CreateJobObjectW(std::ptr::null(), std::ptr::null());
            if job == 0 {
                log(format!(
                    "CreateJobObjectW 失败（{}），托盘被杀时子进程会留下",
                    std::io::Error::last_os_error()
                ));
                return 0;
            }
            let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
            info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            if SetInformationJobObject(
                job,
                JobObjectExtendedLimitInformation,
                &info as *const _ as *const std::ffi::c_void,
                std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
            ) == 0
            {
                log("SetInformationJobObject 失败，放弃 job".to_string());
                CloseHandle(job);
                return 0;
            }
            if AssignProcessToJobObject(job, child.as_raw_handle() as isize) == 0 {
                log(format!(
                    "AssignProcessToJobObject 失败（{}）：托盘被杀时子进程会留下",
                    std::io::Error::last_os_error()
                ));
                CloseHandle(job);
                return 0;
            }
            log("已把子进程放进 Job：托盘一死，它会被系统一起收走");
            job
        }
    }

    /// 等子进程退出；`true` = 在时限内退出了。
    fn wait_exit(ch: &mut Child, timeout: Duration) -> bool {
        let deadline = Instant::now() + timeout;
        while Instant::now() < deadline {
            match ch.try_wait() {
                Ok(Some(_)) => return true,
                Ok(None) => std::thread::sleep(Duration::from_millis(150)),
                Err(_) => return false,
            }
        }
        false
    }

    fn kill_tree(pid: u32) {
        let _ = Command::new("taskkill")
            .args(["/PID", &pid.to_string(), "/T", "/F"])
            .creation_flags(CREATE_NO_WINDOW)
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
    }

    // ---------------------------------------------------------------- 小工具
    fn crate_dir() -> Option<PathBuf> {
        std::env::current_exe()
            .ok()
            .and_then(|p| p.parent().map(|d| d.to_path_buf()))
    }

    /// 工作区里**最新的**源码修改时间（`crates/*/src/**` + 各 `Cargo.toml` + `Cargo.lock`）。
    ///
    /// 只用来判"`yekitrim.exe` 是不是旧了"。见 [`ensure_server_binary`] 里那段说明：
    /// 只看 `main.rs` 会漏掉"改了别的 crate"的情况。
    ///
    /// 只看 `crates/` 与那三样清单文件 —— 不扫 `webui/`（它是 `include_bytes!` 进来的**编译期输入**，
    /// 真变了会让 cargo 自己重编，用不着这里判）与 `docs/`、`target/`。
    fn newest_source_mtime(root: &std::path::Path) -> Option<std::time::SystemTime> {
        let mut newest: Option<std::time::SystemTime> = None;
        let mut bump = |p: &std::path::Path| {
            // ⚠️ 不用 let-chain：本 crate 是 edition 2021（let-chain 要 2024）
            if let Some(t) = std::fs::metadata(p).ok().and_then(|m| m.modified().ok()) {
                if newest.map_or(true, |cur| t > cur) {
                    newest = Some(t);
                }
            }
        };
        for f in ["Cargo.toml", "Cargo.lock"] {
            bump(&root.join(f));
        }
        let crates = root.join("crates");
        let Ok(rd) = std::fs::read_dir(&crates) else { return newest };
        for entry in rd.flatten() {
            let cdir = entry.path();
            if !cdir.is_dir() {
                continue;
            }
            bump(&cdir.join("Cargo.toml"));
            // 递归扫 `src/`（深度有限：本仓 crate 内部不再嵌套 crate）
            let mut stack = vec![cdir.join("src")];
            while let Some(d) = stack.pop() {
                let Ok(rd) = std::fs::read_dir(&d) else { continue };
                for e in rd.flatten() {
                    let p = e.path();
                    if p.is_dir() {
                        stack.push(p);
                    } else {
                        bump(&p);
                    }
                }
            }
        }
        newest
    }

    /// 数据目录。
    ///
    /// ⚠️ 这里是 `yekitrim_core::path::data_dir()` 规则的**第二份实现**
    /// （`YEKITRIM_DATA_DIR` ?? `<exe>/data`）—— 链接 core 只为拿这个路径会把 ASR 拉回来，
    /// 所以刻意抄。改动请一起改（规则正文在 `docs/file-layout.md`）。
    /// 本文件只拿它来放托盘自己的日志；真正的目录迁移由服务端启动时做。
    fn data_dir() -> PathBuf {
        std::env::var_os("YEKITRIM_DATA_DIR")
            .map(PathBuf::from)
            .filter(|p| !p.as_os_str().is_empty())
            .or_else(|| crate_dir().map(|d| d.join("data")))
            .unwrap_or_else(|| PathBuf::from("."))
    }

    fn log(msg: impl AsRef<str>) {
        let dir = data_dir().join("logs");
        let _ = std::fs::create_dir_all(&dir);
        if let Ok(mut f) = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(dir.join("tray.log"))
        {
            let ts = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_secs())
                .unwrap_or(0);
            let _ = writeln!(f, "[{ts}] {}", msg.as_ref());
        }
    }

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    /// 开浏览器。
    ///
    /// ⚠️ 用 `ShellExecuteW`，**不要退回 `cmd /c start`**：本进程是无控制台子系统，
    /// 起 `cmd.exe` 会**闪一个黑框**（实测：启动自动开页闪一次、右键「打开网页」又闪一次）。
    fn open_url(url: &str) {
        use windows_sys::Win32::UI::Shell::ShellExecuteW;
        use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
        let op = wide("open");
        let u = wide(url);
        let r = unsafe {
            ShellExecuteW(
                0,
                op.as_ptr(),
                u.as_ptr(),
                std::ptr::null(),
                std::ptr::null(),
                SW_SHOWNORMAL,
            )
        };
        if r <= 32 {
            log(format!("ShellExecuteW 打开 {url} 失败（返回值 {r}）"));
        }
    }

    fn message_box(title: &str, body: &str) {
        use windows_sys::Win32::UI::WindowsAndMessaging::{MessageBoxW, MB_ICONINFORMATION, MB_OK};
        unsafe {
            MessageBoxW(
                0,
                wide(body).as_ptr(),
                wide(title).as_ptr(),
                MB_OK | MB_ICONINFORMATION,
            );
        }
    }

    /// 建/删托盘图标（`tip` 上限 128 个 u16，故截断）。
    fn tray_icon(hwnd: HWND, icon: isize, tip: &str, add: bool) {
        let mut nid: NOTIFYICONDATAW = unsafe { std::mem::zeroed() };
        nid.cbSize = std::mem::size_of::<NOTIFYICONDATAW>() as u32;
        nid.hWnd = hwnd;
        nid.uID = TRAY_UID;
        nid.uFlags = NIF_MESSAGE | NIF_ICON | NIF_TIP;
        nid.uCallbackMessage = WM_TRAY;
        nid.hIcon = icon;
        let t = wide(tip);
        let n = t.len().min(nid.szTip.len());
        nid.szTip[..n].copy_from_slice(&t[..n]);
        let ok = unsafe { Shell_NotifyIconW(if add { NIM_ADD } else { NIM_DELETE }, &nid) };
        if add && ok == 0 {
            // 静默失败最坑：进程活着、菜单也能弹，就是通知区里没有它
            log("Shell_NotifyIconW(NIM_ADD) 失败：通知区不会有图标");
        }
    }

    // ---------------------------------------------------------------- 保证子进程是最新的

    /// **让同目录的 `yekitrim.exe` 追上源码**（开发时用；发行包里天然 no-op）。
    ///
    /// ## 为什么需要它
    ///
    /// `cargo run --bin yekitrim-tray` **只构建 tray 这一个 bin**。而托盘真正干活的
    /// 是**同目录的 `yekitrim.exe`** —— 它属于同一个 crate 的另一个 bin，**不会被连带构建**。
    /// 于是改了 `main.rs` / 任何被 `yekitrim` 用到的代码之后，托盘起来的仍是**旧二进制**
    /// （实测：`yekitrim-tray.exe` 18:52:40 重建、`yekitrim.exe` 停在 18:52:30，
    /// 而源码 19:15 才改）。表现就是"改了半天没反应"，且**不报错**。
    ///
    /// ## 判据：只认"像源码目录"的地方
    ///
    /// 判据是 `crates/yekitrim-cli/src/main.rs` **存不存在** —— 发行包/安装目录里没有
    /// `crates/`，于是天然 no-op（用户那里绝不会突然调 cargo）。
    ///
    /// ⚠️ **不是"永远重编"**：每次双击都 `cargo build` 会让正常启动白等十几秒。
    /// 只有**真的旧了**（源码比 exe 新）或 **exe 不在** 时才编。
    ///
    /// ⚠️ 判据只看 `main.rs` 的时间戳，所以"**只改了别的 crate**、`main.rs` 没动"
    /// 这种情况这里看不出来 —— 那种情况下 exe 本来就该重编，但本函数会跳过。
    /// 这是**有意的保守取舍**：宁可偶尔漏编一次（表现为改动没生效，可再跑一次），
    /// 也不要每次启动都白等（那是**每次**都付代价）。
    fn ensure_server_binary() {
        let Some(dir) = crate_dir() else { return };
        let exe = dir.join("yekitrim.exe");
        // ⚠️ **`crate_dir()` 是 `target/debug`**（exe 所在目录），而源码在**仓库根**下，
        // 也就是 `target/debug` 往上**两级**。第一版直接拿 `dir.join("crates/…")`
        // ⇒ 找的是 `target/debug/crates/…`（不存在）⇒ **静默 return、永远不编**
        // （实测：托盘起来了、`yekitrim.exe` 时间戳一点没动，日志里也没有那句提示）。
        let Some(root) = dir.parent().and_then(|p| p.parent()) else {
            return; // 不在 target/<profile>/ 下（发行包/安装目录）⇒ 什么都不做
        };
        // 源码目录的判据：`crates/yekitrim-cli/src/main.rs` 在不在。
        // ⚠️ 这个文件**只用来判"这里是不是源码目录"**，不再当作过期判据的唯一输入（见下）。
        let src = root
            .join("crates")
            .join("yekitrim-cli")
            .join("src")
            .join("main.rs");
        if !src.is_file() {
            return; // 不是源码目录 ⇒ 什么都不做（发行包里绝不会突然调 cargo）
        }
        // ⚠️⚠️ **过期判据必须扫全部工作区源码，不能只看 `main.rs`**（2026-10-11 实测踩到）：
        // 上一版只看 `main.rs` 的时间戳，于是"改了 `yekitrim-server`/`polish`/`core` 而 `main.rs`
        // 没动"时它判定"不过期"、**静默跳过编译** ⇒ 用户重启托盘多少次都是**旧二进制**。
        // 实测现场：`yekitrim.exe` 20:35、`main.rs` 19:15（比 exe 旧 ⇒ 判"不过期"）、
        // 而真正改过的 `crates/yekitrim-server/src/api/polish.rs` 是 00:57 —— **早该重编**。
        // 表现是"改了半天没反应、且不报错"，与上一版 `crate_dir()` 找错目录那个坑同一类。
        //
        // 取舍：扫一遍 `crates/*/src` + `Cargo.toml` 的 `max(mtime)` 只是几百次 `metadata`，
        // 比"静默跑旧二进制"便宜得多；**仍然不是"永远重编"**（没改就还是跳过）。
        let stale = match std::fs::metadata(&exe) {
            Ok(m) => match m.modified().ok() {
                Some(exe_t) => newest_source_mtime(&root).is_none_or(|src_t| src_t > exe_t),
                None => false,
            },
            Err(_) => true, // exe 根本不在 ⇒ 必须编
        };
        if !stale {
            return;
        }

        log("检测到 yekitrim.exe 过期，正在编译…");
        // ⚠️ **不能 `Command::new("cargo")` 直接起**：Windows 上 cargo 是 shim，
        // `CreateProcess` 不查 PATHEXT，找不到它。交给 `cmd /c` 解析。
        // 工作目录 = 上面算好的仓库根（`target/debug` 往上两级）——
        // 不在仓库根跑，`--bin yekitrim` 会找不到包。
        let mut cmd = Command::new("cmd");
        cmd.args(["/c", "cargo", "build", "--bin", "yekitrim"])
            .current_dir(&root)
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .creation_flags(CREATE_NO_WINDOW);
        match cmd.status() {
            Ok(st) if st.success() => log("yekitrim.exe 已重编"),
            // 编失败**不拦**：可能离线/锁冲突/磁盘满。用旧的先跑，问题留给用户可见的地方。
            Ok(st) => log(&format!("编译 yekitrim.exe 失败（{st}），将用现有二进制启动")),
            Err(e) => log(&format!("无法调用 cargo 编译 yekitrim.exe：{e}，将用现有二进制启动")),
        }
    }

    // ---------------------------------------------------------------- 起子进程
    fn spawn_server(token: &str) -> std::io::Result<Child> {
        let exe = crate_dir()
            .map(|d| d.join("yekitrim.exe"))
            .filter(|p| p.is_file())
            .ok_or_else(|| {
                std::io::Error::new(std::io::ErrorKind::NotFound, "同目录找不到 yekitrim.exe")
            })?;
        let mut cmd = Command::new(exe);
        cmd.arg("server")
            // 桌面单机形态：免登录（服务端另有两道闸，见 server 侧 api 卡）
            .arg("--local-no-auth");
        // 端口覆盖：`YEKITRIM_PORT` 是唯一的口子（开发时想跟已在跑的实例并存、自动化测试要用）。
        // ⚠️ 不设就**不传 `--port`**，让 server 用自己那份唯一权威常量 —— 托盘里不出现端口字面量。
        if let Ok(p) = std::env::var("YEKITRIM_PORT") {
            if !p.trim().is_empty() {
                cmd.arg("--port").arg(p.trim());
            }
        }
        cmd
            // ⭐ 让 **server 自己**按**实际**地址开浏览器 —— 这样端口被占导致它换了端口也开得对，
            //   还顺带处理了"已经有一个在跑"（它会去开那个实例的页面然后 Ok 返回）。
            .arg("--open")
            // 关停令牌：env 而不是命令行参数（不进进程列表）
            .env(SHUTDOWN_TOKEN_ENV, token)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        cmd.creation_flags(CREATE_NO_WINDOW);
        cmd.spawn()
    }

    /// 持续读一个子进程输出流，逐行交给 `on_line`。
    ///
    /// ⚠️ **必须一直读到 EOF**：管道容量有限，父进程不读，子进程写满就**卡死**。
    fn pump<R: Read + Send + 'static>(r: R, on_line: Arc<dyn Fn(&str) + Send + Sync>) {
        std::thread::spawn(move || {
            for line in BufReader::new(r).lines().map_while(Result::ok) {
                on_line(&line);
            }
        });
    }

    // ---------------------------------------------------------------- 关停请求
    /// 往控制端点发一次 `POST /api/shutdown`（手写 HTTP —— 本进程不链接任何 HTTP 栈）。
    fn post_shutdown(url: &str, token: &str) -> bool {
        let Some(rest) = url.strip_prefix("http://") else {
            return false;
        };
        let hostport = rest.split('/').next().unwrap_or(rest);
        let addr = if hostport.contains(':') {
            hostport.to_string()
        } else {
            format!("{hostport}:80")
        };
        let Ok(sa) = addr.parse() else { return false };
        let Ok(mut s) = TcpStream::connect_timeout(&sa, Duration::from_secs(3)) else {
            return false;
        };
        let _ = s.set_read_timeout(Some(Duration::from_secs(5)));
        // 用 HTTP/1.0：服务端会把连接关掉，于是 read_to_string 会自然结束
        let req = format!(
            "POST /api/shutdown HTTP/1.0\r\nHost: {hostport}\r\n{SHUTDOWN_TOKEN_HEADER}: {token}\r\nContent-Length: 0\r\n\r\n"
        );
        if s.write_all(req.as_bytes()).is_err() {
            return false;
        }
        let mut resp = String::new();
        let _ = s.read_to_string(&mut resp);
        // 看一眼状态行就够（不解析 body）
        resp.lines()
            .next()
            .map(|l| l.contains(" 200"))
            .unwrap_or(false)
    }

    // ---------------------------------------------------------------- 托盘窗口
    unsafe extern "system" fn wndproc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        if msg == WM_CREATE {
            let cs = lparam as *const CREATESTRUCTW;
            let shared = unsafe { (*cs).lpCreateParams } as *mut Shared;
            unsafe { SetWindowLongPtrW(hwnd, GWLP_USERDATA, shared as isize) };
            return 0;
        }
        let ptr = unsafe { GetWindowLongPtrW(hwnd, GWLP_USERDATA) } as *mut Shared;
        if ptr.is_null() {
            return unsafe { DefWindowProcW(hwnd, msg, wparam, lparam) };
        }
        let shared = unsafe { &*ptr };
        match msg {
            WM_TRAY => match lparam as u32 {
                WM_LBUTTONUP => {
                    shared.open();
                    0
                }
                WM_RBUTTONUP | WM_CONTEXTMENU => {
                    unsafe {
                        let menu = CreatePopupMenu();
                        if menu == 0 {
                            return 0;
                        }
                        let addr = shared
                            .url
                            .lock()
                            .unwrap()
                            .clone()
                            .unwrap_or_else(|| "启动中…".to_string());
                        AppendMenuW(menu, MF_STRING | MF_GRAYED, 0, wide(&addr).as_ptr());
                        AppendMenuW(menu, MF_SEPARATOR, 0, std::ptr::null());
                        AppendMenuW(menu, MF_STRING, ID_OPEN, wide("打开网页").as_ptr());
                        AppendMenuW(menu, MF_SEPARATOR, 0, std::ptr::null());
                        AppendMenuW(menu, MF_STRING, ID_QUIT, wide("退出").as_ptr());
                        let mut pt = POINT { x: 0, y: 0 };
                        GetCursorPos(&mut pt);
                        // ⚠️ 必须先 SetForegroundWindow，否则点到菜单外面它不消失（托盘菜单的经典坑）
                        SetForegroundWindow(hwnd);
                        let cmd = TrackPopupMenu(
                            menu,
                            TPM_RETURNCMD | TPM_RIGHTBUTTON,
                            pt.x,
                            pt.y,
                            0,
                            hwnd,
                            std::ptr::null(),
                        ) as usize;
                        DestroyMenu(menu);
                        match cmd {
                            ID_OPEN => shared.open(),
                            ID_QUIT => shared.quit(),
                            _ => {}
                        }
                    }
                    0
                }
                _ => 0,
            },
            WM_COMMAND => {
                match wparam & 0xffff {
                    ID_OPEN => shared.open(),
                    ID_QUIT => shared.quit(),
                    _ => {}
                }
                0
            }
            WM_DESTROY => {
                unsafe { PostQuitMessage(0) };
                0
            }
            _ => unsafe { DefWindowProcW(hwnd, msg, wparam, lparam) },
        }
    }

    /// 托盘图标：**exe 自带资源** → 内嵌 .ico → exe 同级 `yekitrim.ico` → 系统默认。
    ///
    /// ⚠️ 别退回"运行时只读 exe 同级那个 .ico"：开发时 exe 在 `target/release/`、那里没有它，
    /// 而**没图标是静默的**（`NIM_ADD` 照样返回成功，只是通知区空一块）。实测就这么踩过。
    fn load_icon(hinst: isize) -> isize {
        use windows_sys::Win32::UI::WindowsAndMessaging::{
            CreateIconFromResourceEx, GetSystemMetrics, LR_DEFAULTCOLOR, LR_LOADFROMFILE,
            SM_CXSMICON, SM_CYSMICON,
        };
        let (cx, cy) = unsafe { (GetSystemMetrics(SM_CXSMICON), GetSystemMetrics(SM_CYSMICON)) };
        // ① exe 资源（`build.rs` 把 assets/yekitrim.rc 编了进去，ID = 1）
        let h = unsafe { LoadIconW(hinst, 1 as *const u16) };
        if h != 0 {
            return h;
        }
        // ② 内嵌字节
        if let Some((off, size)) = pick_ico_image(cx.max(16) as u16) {
            let h = unsafe {
                CreateIconFromResourceEx(
                    ICON_ICO[off..].as_ptr(),
                    size as u32,
                    1,
                    0x0003_0000,
                    cx,
                    cy,
                    LR_DEFAULTCOLOR,
                )
            };
            if h != 0 {
                return h;
            }
        }
        // ③ exe 同级文件
        if let Some(dir) = crate_dir() {
            let ico = dir.join("yekitrim.ico");
            if ico.is_file() {
                let path = wide(&ico.to_string_lossy());
                let h = unsafe {
                    LoadImageW(hinst, path.as_ptr(), IMAGE_ICON, cx, cy, LR_LOADFROMFILE)
                };
                if h != 0 {
                    return h;
                }
            }
        }
        log("托盘图标：退回系统默认图标");
        unsafe { LoadIconW(0, IDI_APPLICATION) }
    }

    const ICON_ICO: &[u8] = include_bytes!("../assets/yekitrim.ico");

    /// 从 `.ico` 目录里挑一张最接近 `want` 的图，返回 (偏移, 长度)。
    ///
    /// ⚠️ `CreateIconFromResourceEx` 要的是**单张图**，**不是整个 .ico 文件**
    /// （外面还套着 6 字节 ICONDIR + 每张 16 字节的目录项）。
    fn pick_ico_image(want: u16) -> Option<(usize, usize)> {
        let b = ICON_ICO;
        if b.len() < 6 || b[0] != 0 || b[1] != 0 || b[2] != 1 || b[3] != 0 {
            return None;
        }
        let count = u16::from_le_bytes([b[4], b[5]]) as usize;
        let rd16 = |o: usize| u16::from_le_bytes([b[o], b[o + 1]]) as usize;
        let rd32 = |o: usize| u32::from_le_bytes([b[o], b[o + 1], b[o + 2], b[o + 3]]) as usize;
        let mut best: Option<(usize, usize, usize)> = None;
        for i in 0..count {
            let e = 6 + i * 16;
            if e + 16 > b.len() {
                break;
            }
            let w = match rd16(e) {
                0 => 256usize,
                v => v,
            };
            let size = rd32(e + 8);
            let off = rd32(e + 12);
            if off + size > b.len() {
                continue;
            }
            let d = w.abs_diff(want as usize);
            if best.map(|(bd, _, _)| d < bd).unwrap_or(true) {
                best = Some((d, off, size));
            }
        }
        best.map(|(_, off, size)| (off, size))
    }

    // ---------------------------------------------------------------- 主流程
    pub fn main_impl() {
        // 令牌：只在内存、只通过 env 给子进程（32 字节十六进制，避免额外的随机源依赖）
        let token = new_token();

        let tail: Arc<Mutex<Vec<String>>> = Arc::new(Mutex::new(Vec::new()));
        let shared = Arc::new(Shared {
            url: Mutex::new(None),
            child: Mutex::new(None),
            token: token.clone(),
            stopping: Mutex::new(false),
            hwnd: Mutex::new(0),
            job: Mutex::new(0),
        });

        // ⚠️ **起子进程之前，先把 `yekitrim.exe` 追到最新**（见 `ensure_server_binary`）。
        // 背景：`cargo run --bin yekitrim-tray` **只编 tray 这一个 bin** —— Cargo 的行为，
        // 不是 bug。而托盘拉起的是**同目录的 `yekitrim.exe`**，它没被重编，于是你看到的
        // 是旧界面/旧逻辑，却以为改动没生效（这个坑真实踩过）。
        // 失败**只警告不拦**：编不出来（没装 cargo、离线、只读目录）时，用一个旧但能跑的
        // 二进制，也比"点了没反应"强；真正起不来后面 `spawn_server` 还会报。
        ensure_server_binary();

        let mut child = match spawn_server(&token) {
            Ok(c) => c,
            Err(e) => {
                message_box(
                    "YekiTrim 启动失败",
                    &format!("无法启动同目录的 yekitrim.exe：{e}\n\n托盘需要和 yekitrim.exe 放在同一个目录里。"),
                );
                return;
            }
        };
        log(format!("已起子进程 pid={}", child.id()));
        let job = make_kill_on_close_job(&child);
        *shared.job.lock().unwrap() = job;

        // stdout：抓实际地址；两个流都**必须**持续排空（管道满了子进程会卡死）
        if let Some(out) = child.stdout.take() {
            let sh = Arc::clone(&shared);
            let tl = Arc::clone(&tail);
            pump(
                out,
                Arc::new(move |line: &str| {
                    if let Some(i) = line.find(URL_MARKER) {
                        let addr = line[i + URL_MARKER.len()..]
                            .split_whitespace()
                            .next()
                            .unwrap_or("")
                            .trim_end_matches('/');
                        if !addr.is_empty() {
                            let url = format!("http://{addr}");
                            if sh.url.lock().unwrap().is_none() {
                                log(format!("实际地址 = {url}"));
                            }
                            *sh.url.lock().unwrap() = Some(url);
                        }
                    }
                    keep_tail(&tl, line);
                }),
            );
        }
        if let Some(err) = child.stderr.take() {
            let tl = Arc::clone(&tail);
            pump(
                err,
                Arc::new(move |line: &str| {
                    keep_tail(&tl, line);
                }),
            );
        }
        *shared.child.lock().unwrap() = Some(child);

        // 等"就绪 / 已在运行 / 失败"三者之一
        let deadline = Instant::now() + READY_TIMEOUT;
        loop {
            if shared.url.lock().unwrap().is_some() {
                break; // 就绪（子进程已自己开好浏览器）
            }
            let exited = {
                let mut g = shared.child.lock().unwrap();
                match g.as_mut().map(|c| c.try_wait()) {
                    Some(Ok(Some(st))) => Some(st.code()),
                    Some(Err(_)) => Some(None),
                    _ => None,
                }
            };
            if let Some(code) = exited {
                let out = tail_text(&tail);
                if code == Some(0) && out.contains(ALREADY_RUNNING_MARKER) {
                    // 端口上已经有一个在跑：server 已经开好它的页面并 Ok 返回 —— 静默收工
                    log("已有实例在跑，已打开它的页面，托盘退出");
                    return;
                }
                message_box(
                    "YekiTrim 启动失败",
                    &format!(
                        "子进程退出（code={code:?}）。\n\n最近输出：\n{}",
                        short_tail(&out)
                    ),
                );
                return;
            }
            if Instant::now() >= deadline {
                log("等待就绪超时");
                if let Some(mut c) = shared.child.lock().unwrap().take() {
                    kill_tree(c.id());
                    let _ = c.wait();
                }
                message_box(
                    "YekiTrim 启动超时",
                    &format!(
                        "等了 {} 秒还没看到服务就绪。\n\n最近输出：\n{}",
                        READY_TIMEOUT.as_secs(),
                        short_tail(&tail_text(&tail))
                    ),
                );
                return;
            }
            std::thread::sleep(Duration::from_millis(200));
        }

        // ---- 建隐藏窗口承载托盘回调 ----
        unsafe {
            let hinst = GetModuleHandleW(std::ptr::null());
            let cls = wide("YekiTrimTrayWnd");
            let mut wc: WNDCLASSW = std::mem::zeroed();
            wc.lpfnWndProc = Some(wndproc);
            wc.hInstance = hinst;
            wc.lpszClassName = cls.as_ptr();
            wc.hCursor = LoadCursorW(0, IDC_ARROW);
            RegisterClassW(&wc);

            let hwnd = CreateWindowExW(
                WS_EX_NOACTIVATE,
                cls.as_ptr(),
                wide("YekiTrim").as_ptr(),
                WS_OVERLAPPED,
                CW_USEDEFAULT,
                CW_USEDEFAULT,
                0,
                0,
                0,
                0,
                hinst,
                Arc::as_ptr(&shared) as *mut c_void,
            );
            if hwnd == 0 {
                message_box("YekiTrim 启动失败", "无法创建托盘窗口。");
                shared.quit();
                return;
            }
            *shared.hwnd.lock().unwrap() = hwnd;

            let icon = load_icon(hinst);
            tray_icon(
                hwnd,
                icon,
                "YekiTrim · 切片工作台（左键开网页，右键更多）",
                true,
            );

            // 子进程若自己退了（崩溃/被关停），让消息循环也结束，别留一个孤儿托盘
            {
                let sh = Arc::clone(&shared);
                std::thread::spawn(move || loop {
                    std::thread::sleep(Duration::from_millis(700));
                    let exited = {
                        let mut g = sh.child.lock().unwrap();
                        match g.as_mut().map(|c| c.try_wait()) {
                            Some(Ok(Some(_))) => true,
                            _ => false,
                        }
                    };
                    if exited {
                        log("子进程已退出，托盘跟着收工");
                        let h = *sh.hwnd.lock().unwrap();
                        if h != 0 {
                            PostMessageW(h, WM_CLOSE, 0, 0);
                        }
                        return;
                    }
                });
            }

            let mut msg: MSG = std::mem::zeroed();
            while GetMessageW(&mut msg, 0, 0, 0) > 0 {
                TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }

            tray_icon(hwnd, icon, "", false);
            DestroyWindow(hwnd);
        }
        // 消息循环结束（含"子进程已退出"那条腿）：确保子进程没被落下
        // ⚠️ 必须用块表达式把 MutexGuard 提前放掉：直接写 `shared.child.lock().unwrap().take()`
        // 会让那个临时 guard 活到语句结束，而 `shared` 是最后被 drop 的局部变量 ⇒ E0597。
        let leftover = { shared.child.lock().unwrap().take() };
        if let Some(mut c) = leftover {
            if !wait_exit(&mut c, Duration::from_secs(2)) {
                kill_tree(c.id());
                let _ = c.wait();
            }
        }
    }

    /// 32 字节十六进制令牌。用系统时间 + 进程 id + 栈地址混合 ——
    /// **够用即可**：它只在"本机 + 本次会话"内有效，且端点还卡着 loopback。
    fn new_token() -> String {
        let t = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let stack = &t as *const _ as usize;
        let mut x = t as u64
            ^ ((t >> 64) as u64).rotate_left(17)
            ^ (std::process::id() as u64).rotate_left(33)
            ^ (stack as u64);
        let mut s = String::with_capacity(32);
        for _ in 0..4 {
            // xorshift64*
            x ^= x >> 12;
            x ^= x << 25;
            x ^= x >> 27;
            s.push_str(&format!("{:016x}", x.wrapping_mul(0x2545_F491_4F6C_DD1D)));
        }
        s
    }

    fn keep_tail(tail: &Arc<Mutex<Vec<String>>>, line: &str) {
        let mut t = tail.lock().unwrap();
        if t.len() >= 40 {
            t.remove(0);
        }
        t.push(line.to_string());
    }

    fn tail_text(tail: &Arc<Mutex<Vec<String>>>) -> String {
        tail.lock().unwrap().join("\n")
    }

    /// 弹窗里只放最后几行 —— 整段输出塞进 MessageBox 会很难看
    fn short_tail(s: &str) -> String {
        let lines: Vec<&str> = s.lines().filter(|l| !l.trim().is_empty()).collect();
        let n = lines.len();
        lines[n.saturating_sub(8)..].join("\n")
    }
}

// ============================================================================
// Linux 托盘：StatusNotifierItem（ksni）+ 薄启动器（2026-12-21）
// ============================================================================
//
// 行为对齐 Windows 的 win 模块：
//   双击 / 桌面项启动 → 拉起同目录 yekitrim server --local-no-auth --open
//   托盘左键开网页 / 右键（SNI 菜单）· 实际地址（灰显）/ 打开网页 / 退出
//   退出 = 摘图标 → POST /api/shutdown（令牌走 env）→ 等收尾 → 超时杀进程组
//
// ⚠️ 同样刻意不 use 任何 yekitrim-* crate（见文件头）。所以数据目录、
// 跨进程契约、日志等规则在本模块里也各有一份字面量/实现 —— 改一处要一起改：
//   · 数据目录：YEKITRIM_DATA_DIR ?? <exe>/data（docs/file-layout.md）
//   · 关停令牌 env / header、stdout 地址标记（与 yekitrim-server 的 auth.rs 互钉）
//
// ⚠️ Linux 没有 Job Object 那种“父进程无论如何死亡都会带走整棵进程树”的机制。
// 这里用两条腿尽量逼近：
//   ① 子进程 pre_exec 里设 PR_SET_PDEATHSIG=SIGTERM（托盘被强杀 ⇒ server 收到 SIGTERM 优雅关停）
//   ② 子进程 setpgid(0,0) 自成一个进程组；正常退出超时 / 需要强杀时 kill(-pgid, SIGKILL)
//      —— 收掉 server 及其同组子进程。⚠️ server 的渲染子进程（render_proc）会自己
//      setpgid 到独立进程组，不在这条 kill 的范围里，由 server 侧的取消/清理负责。
// 强杀托盘时只保证 server 进程收到 SIGTERM；若 server 自己在优雅关停前还留着忙任务，
// 那是 server 侧的收尾问题（不是托盘能跨进程解决的）。

#[cfg(target_os = "linux")]
mod linux {
    use std::io::{BufRead, BufReader, Read, Write};
    use std::net::TcpStream;
    use std::os::unix::process::CommandExt;
    use std::path::PathBuf;
    use std::process::{Child, Command, Stdio};
    use std::sync::{Arc, Condvar, LazyLock, Mutex};
    use std::time::{Duration, Instant};

    use ksni::blocking::TrayMethods;

    // ---------------------------------------------------------------- 跨进程契约
    /// ⚠️ 必须与 yekitrim-server 的 auth::SHUTDOWN_TOKEN_ENV 逐字一致。
    const SHUTDOWN_TOKEN_ENV: &str = "YEKITRIM_SHUTDOWN_TOKEN";
    /// ⚠️ 必须与 yekitrim-server 的 auth::SHUTDOWN_TOKEN_HEADER 逐字一致。
    const SHUTDOWN_TOKEN_HEADER: &str = "x-yekitrim-shutdown-token";
    /// 子进程启动日志里的实际地址前缀（契约之二）。
    const URL_MARKER: &str = "WebUI: http://";
    /// “已经有一个在跑”时 server 打的那句。
    const ALREADY_RUNNING_MARKER: &str = "已有一个 YekiTrim";

    /// 等子进程把监听地址打出来的上限（与 Windows 侧同值）。
    const READY_TIMEOUT: Duration = Duration::from_secs(45);
    /// 发出关停请求后等子进程自己收尾的上限（server 侧还有 3 秒优雅时限）。
    const EXIT_TIMEOUT: Duration = Duration::from_secs(10);

    /// 托盘内嵌图标（由 assets/yekitrim.ico 的 64px 帧导出；改图标要一起改）。
    static ICON: LazyLock<Option<ksni::Icon>> = LazyLock::new(|| {
        let icon = decode_png_argb(include_bytes!("../assets/yekitrim-64.png"));
        if icon.is_none() {
            log("托盘图标解码失败，退回 icon_name（主题里可能没有 yekitrim 图标）");
        }
        icon
    });

    /// 托盘与主线程共享的状态（ksni 回调在线程里跑，所以全用 Arc<Shared>）。
    struct Shared {
        /// 子进程 stdout 里抓到的实际地址（端口被占时 server 会换端口）。
        url: Mutex<Option<String>>,
        child: Mutex<Option<Child>>,
        token: String,
        stopping: Mutex<bool>,
        stop: Mutex<bool>,
        stop_cv: Condvar,
    }

    impl Shared {
        fn open(&self) {
            match self.url.lock().unwrap().clone() {
                Some(u) => open_url(&u),
                None => notify_user(
                    "YekiTrim",
                    "服务还在启动中（或启动失败）。\n详情见数据目录 logs/ 下的日志。",
                ),
            }
        }

        fn signal_stop(&self) {
            let mut stopped = self.stop.lock().unwrap();
            *stopped = true;
            self.stop_cv.notify_all();
        }

        /// 菜单“退出”只做标记 + 唤醒主线程；真正的关停在主线程里做（不能阻塞菜单回调）。
        fn request_quit(&self) {
            let mut stopping = self.stopping.lock().unwrap();
            if *stopping {
                return;
            }
            *stopping = true;
            drop(stopping);
            self.signal_stop();
        }

        fn wait_stop(&self) {
            let mut stopped = self.stop.lock().unwrap();
            while !*stopped {
                stopped = self.stop_cv.wait(stopped).unwrap();
            }
        }
    }

    /// ksni 的 Tray 实现：图标 + 菜单 + 左键激活。
    struct TrayItem {
        shared: Arc<Shared>,
    }

    impl ksni::Tray for TrayItem {
        fn id(&self) -> String {
            "yekitrim".into()
        }

        fn title(&self) -> String {
            "YekiTrim".into()
        }

        fn icon_name(&self) -> String {
            // 主题里可能有同名的安装图标；内嵌 pixmap 仍然是主来源。
            "yekitrim".into()
        }

        fn icon_pixmap(&self) -> Vec<ksni::Icon> {
            ICON.iter().cloned().collect()
        }

        fn tool_tip(&self) -> ksni::ToolTip {
            ksni::ToolTip {
                icon_name: "yekitrim".into(),
                icon_pixmap: self.icon_pixmap(),
                title: "YekiTrim".into(),
                description: "切片工作台（左键开网页，右键更多）".into(),
            }
        }

        fn activate(&mut self, _x: i32, _y: i32) {
            self.shared.open();
        }

        fn menu(&self) -> Vec<ksni::MenuItem<Self>> {
            use ksni::menu::StandardItem;

            let addr = self
                .shared
                .url
                .lock()
                .unwrap()
                .clone()
                .unwrap_or_else(|| "启动中…".to_string());
            vec![
                StandardItem {
                    label: addr,
                    enabled: false,
                    ..Default::default()
                }
                .into(),
                ksni::MenuItem::Separator,
                StandardItem {
                    label: "打开网页".into(),
                    activate: Box::new(|t: &mut TrayItem| t.shared.open()),
                    ..Default::default()
                }
                .into(),
                ksni::MenuItem::Separator,
                StandardItem {
                    label: "退出".into(),
                    activate: Box::new(|t: &mut TrayItem| t.shared.request_quit()),
                    ..Default::default()
                }
                .into(),
            ]
        }

        /// 覆盖默认实现（默认只设 NO_ABOUT_TO_SHOW、不刷新）：
        /// 菜单打开前刷新一次，避免“启动中…”在地址就绪后还一直挂着。
        fn menu_about_to_show(&mut self) {}

        fn watcher_offline(&self, reason: ksni::OfflineReason) -> bool {
            log(format!(
                "StatusNotifierWatcher 离线（{reason:?}）：GNOME 需要 AppIndicator 扩展；等待其恢复"
            ));
            true
        }

        fn watcher_online(&self) {
            log("StatusNotifierWatcher 已恢复，托盘图标应已出现");
        }
    }

    // ---------------------------------------------------------------- 小工具
    fn crate_dir() -> Option<PathBuf> {
        std::env::current_exe()
            .ok()
            .and_then(|p| p.parent().map(|d| d.to_path_buf()))
    }

    /// 数据目录。⚠️ 这里是 yekitrim_core::path::data_dir() 规则的第二份实现
    /// （YEKITRIM_DATA_DIR ?? <exe>/data），只为放 <data>/logs/tray.log。
    fn data_dir() -> PathBuf {
        std::env::var_os("YEKITRIM_DATA_DIR")
            .map(PathBuf::from)
            .filter(|p| !p.as_os_str().is_empty())
            .or_else(|| crate_dir().map(|d| d.join("data")))
            .unwrap_or_else(|| PathBuf::from("."))
    }

    fn log(msg: impl AsRef<str>) {
        let dir = data_dir().join("logs");
        let _ = std::fs::create_dir_all(&dir);
        if let Ok(mut f) = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(dir.join("tray.log"))
        {
            let ts = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_secs())
                .unwrap_or(0);
            let _ = writeln!(f, "[{ts}] {}", msg.as_ref());
        }
    }

    /// 失败要让人看得见（桌面项启动时没有终端）。优先 notify-send，失败才落 stderr。
    fn notify_user(title: &str, body: &str) {
        log(format!("{title}：{}", body.replace('\n', " / ")));
        let ok = Command::new("notify-send")
            .args(["--app-name=YekiTrim", title, body])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .map(|s| s.success())
            .unwrap_or(false);
        if !ok {
            eprintln!("{title}\n{body}");
        }
    }

    /// 开浏览器（xdg-open 在子线程里等，别卡住托盘回调）。
    fn open_url(url: &str) {
        let url = url.to_string();
        std::thread::spawn(move || {
            match Command::new("xdg-open")
                .arg(&url)
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status()
            {
                Ok(st) if st.success() => {}
                Ok(st) => log(format!("xdg-open 打开 {url} 失败（{st}）")),
                Err(e) => log(format!("无法调用 xdg-open 打开 {url}：{e}")),
            }
        });
    }

    // ---------------------------------------------------------------- 保证子进程是最新的
    /// 工作区里最新的源码修改时间（crates/*/src/** + 各 Cargo.toml + Cargo.lock）。
    fn newest_source_mtime(root: &std::path::Path) -> Option<std::time::SystemTime> {
        let mut newest: Option<std::time::SystemTime> = None;
        let mut bump = |p: &std::path::Path| {
            if let Some(t) = std::fs::metadata(p).ok().and_then(|m| m.modified().ok()) {
                if newest.is_none_or(|cur| t > cur) {
                    newest = Some(t);
                }
            }
        };
        for f in ["Cargo.toml", "Cargo.lock"] {
            bump(&root.join(f));
        }
        let crates = root.join("crates");
        let Ok(rd) = std::fs::read_dir(&crates) else {
            return newest;
        };
        for entry in rd.flatten() {
            let cdir = entry.path();
            if !cdir.is_dir() {
                continue;
            }
            bump(&cdir.join("Cargo.toml"));
            let mut stack = vec![cdir.join("src")];
            while let Some(d) = stack.pop() {
                let Ok(rd) = std::fs::read_dir(&d) else {
                    continue;
                };
                for e in rd.flatten() {
                    let p = e.path();
                    if p.is_dir() {
                        stack.push(p);
                    } else {
                        bump(&p);
                    }
                }
            }
        }
        newest
    }

    /// 开发时：cargo run --bin yekitrim-tray 只编 tray，不连带编同目录的 yekitrim。
    /// 发行包目录里没有 crates/，所以这里天然 no-op。失败只警告不拦启动。
    fn ensure_server_binary() {
        let Some(dir) = crate_dir() else { return };
        let exe = dir.join("yekitrim");
        let Some(root) = dir.parent().and_then(|p| p.parent()) else {
            return;
        };
        if !root
            .join("crates")
            .join("yekitrim-cli")
            .join("src")
            .join("main.rs")
            .is_file()
        {
            return;
        }
        let stale = match std::fs::metadata(&exe) {
            Ok(m) => match m.modified().ok() {
                Some(exe_t) => newest_source_mtime(&root).is_none_or(|src_t| src_t > exe_t),
                None => false,
            },
            Err(_) => true,
        };
        if !stale {
            return;
        }
        log("检测到 yekitrim 过期，正在编译…");
        let mut cmd = Command::new("cargo");
        cmd.args(["build", "--bin", "yekitrim"]);
        // target/release 下启动的托盘要编 release，否则更新的是 target/debug 里那份。
        if dir.file_name().and_then(|n| n.to_str()) == Some("release") {
            cmd.arg("--release");
        }
        cmd.current_dir(&root)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        match cmd.status() {
            Ok(st) if st.success() => log("yekitrim 已重编"),
            Ok(st) => log(format!("编译 yekitrim 失败（{st}），将用现有二进制启动")),
            Err(e) => log(format!("无法调用 cargo 编译 yekitrim：{e}，将用现有二进制启动")),
        }
    }

    // ---------------------------------------------------------------- 起子进程
    fn spawn_server(token: &str) -> std::io::Result<Child> {
        let exe = crate_dir()
            .map(|d| d.join("yekitrim"))
            .filter(|p| p.is_file())
            .ok_or_else(|| {
                std::io::Error::new(std::io::ErrorKind::NotFound, "同目录找不到 yekitrim")
            })?;
        let mut cmd = Command::new(exe);
        cmd.arg("server")
            // 桌面单机形态：免登录（服务端还有两道闸，见 server 侧 api 卡）
            .arg("--local-no-auth");
        // 端口覆盖：只认 YEKITRIM_PORT；不设就交给 server 自己的权威常量。
        if let Ok(p) = std::env::var("YEKITRIM_PORT") {
            if !p.trim().is_empty() {
                cmd.arg("--port").arg(p.trim());
            }
        }
        cmd.arg("--open")
            .env(SHUTDOWN_TOKEN_ENV, token)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        let parent_pid = unsafe { libc::getpid() };
        // ⚠️ pre_exec 在 fork 后、exec 前运行：只能做 async-signal-safe 的 libc 调用。
        unsafe {
            cmd.pre_exec(move || {
                // 托盘死（哪怕是 SIGKILL）⇒ server 收到 SIGTERM（走 server 的优雅关停）。
                if libc::prctl(libc::PR_SET_PDEATHSIG, libc::SIGTERM) != 0 {
                    return Err(std::io::Error::last_os_error());
                }
                // 自成进程组：正常退出超时 / 强制清理时可以 kill(-pgid) 收掉 server 及其同组子进程。
                // （server 自己把渲染子进程 setpgid 到独立组的那些由 render_proc 负责。）
                if libc::setpgid(0, 0) != 0 {
                    return Err(std::io::Error::last_os_error());
                }
                // fork 与 prctl 之间父进程已经没了的竞态：直接失败，别留孤儿。
                if libc::getppid() != parent_pid {
                    return Err(std::io::Error::other("tray parent exited before exec"));
                }
                Ok(())
            });
        }
        cmd.spawn()
    }

    /// 持续读一个子进程输出流，逐行交给 on_line（必须读到 EOF，否则管道满了子进程卡死）。
    fn pump<R: Read + Send + 'static>(r: R, on_line: Arc<dyn Fn(&str) + Send + Sync>) {
        std::thread::spawn(move || {
            for line in BufReader::new(r).lines().map_while(Result::ok) {
                on_line(&line);
            }
        });
    }

    // ---------------------------------------------------------------- 关停请求
    /// 往控制端点发一次 POST /api/shutdown（手写 HTTP，本进程不链接 HTTP 栈）。
    fn post_shutdown(url: &str, token: &str) -> bool {
        let Some(rest) = url.strip_prefix("http://") else {
            return false;
        };
        let hostport = rest.split('/').next().unwrap_or(rest);
        let addr = if hostport.contains(':') {
            hostport.to_string()
        } else {
            format!("{hostport}:80")
        };
        let Ok(sa) = addr.parse() else { return false };
        let Ok(mut s) = TcpStream::connect_timeout(&sa, Duration::from_secs(3)) else {
            return false;
        };
        let _ = s.set_read_timeout(Some(Duration::from_secs(5)));
        let req = format!(
            "POST /api/shutdown HTTP/1.0\r\nHost: {hostport}\r\n{SHUTDOWN_TOKEN_HEADER}: {token}\r\nContent-Length: 0\r\n\r\n"
        );
        if s.write_all(req.as_bytes()).is_err() {
            return false;
        }
        let mut resp = String::new();
        let _ = s.read_to_string(&mut resp);
        resp.lines()
            .next()
            .map(|l| l.contains(" 200"))
            .unwrap_or(false)
    }

    fn wait_exit(ch: &mut Child, timeout: Duration) -> bool {
        let deadline = Instant::now() + timeout;
        while Instant::now() < deadline {
            match ch.try_wait() {
                Ok(Some(_)) => return true,
                Ok(None) => std::thread::sleep(Duration::from_millis(150)),
                Err(_) => return false,
            }
        }
        false
    }

    /// 杀整个进程组（子进程 setpgid(0,0) 自成一组的正理由见 spawn_server）。
    fn kill_group(pid: u32) {
        unsafe {
            libc::kill(-(pid as i32), libc::SIGKILL);
            libc::kill(pid as i32, libc::SIGKILL);
        }
    }

    // ---------------------------------------------------------------- 图标
    /// 把 PNG 解码成 SNI 的 ARGB32（网络字节序：A,R,G,B），不引入 image 全家桶。
    fn decode_png_argb(bytes: &[u8]) -> Option<ksni::Icon> {
        let mut dec = png::Decoder::new(std::io::Cursor::new(bytes));
        dec.set_transformations(
            png::Transformations::EXPAND
                | png::Transformations::ALPHA
                | png::Transformations::STRIP_16,
        );
        let mut reader = dec.read_info().ok()?;
        let mut buf = vec![0u8; reader.output_buffer_size()?];
        let info = reader.next_frame(&mut buf).ok()?;
        let (w, h) = (info.width as usize, info.height as usize);
        let bpp = match info.color_type {
            png::ColorType::Rgba => 4,
            png::ColorType::Rgb => 3,
            png::ColorType::GrayscaleAlpha => 2,
            png::ColorType::Grayscale => 1,
            png::ColorType::Indexed => return None,
        };
        let mut data = Vec::with_capacity(w.saturating_mul(h).saturating_mul(4));
        let line = info.line_size;
        if line < w * bpp || buf.len() < line * h {
            return None;
        }
        for y in 0..h {
            let row = &buf[y * line..y * line + w * bpp];
            for p in row.chunks_exact(bpp) {
                match info.color_type {
                    png::ColorType::Rgba => data.extend_from_slice(&[p[3], p[0], p[1], p[2]]),
                    png::ColorType::Rgb => data.extend_from_slice(&[0xff, p[0], p[1], p[2]]),
                    png::ColorType::GrayscaleAlpha => {
                        data.extend_from_slice(&[p[1], p[0], p[0], p[0]])
                    }
                    png::ColorType::Grayscale => data.extend_from_slice(&[0xff, p[0], p[0], p[0]]),
                    png::ColorType::Indexed => return None,
                }
            }
        }
        Some(ksni::Icon {
            width: w as i32,
            height: h as i32,
            data,
        })
    }

    // ---------------------------------------------------------------- 主流程
    pub fn main_impl() {
        let token = new_token();
        ensure_server_binary();

        let mut child = match spawn_server(&token) {
            Ok(c) => c,
            Err(e) => {
                notify_user(
                    "YekiTrim 启动失败",
                    &format!(
                        "无法启动同目录的 yekitrim：{e}\n\n托盘需要和 yekitrim 放在同一个目录里。"
                    ),
                );
                return;
            }
        };
        log(format!("已起子进程 pid={}", child.id()));

        let shared = Arc::new(Shared {
            url: Mutex::new(None),
            child: Mutex::new(None),
            token: token.clone(),
            stopping: Mutex::new(false),
            stop: Mutex::new(false),
            stop_cv: Condvar::new(),
        });
        let tail: Arc<Mutex<Vec<String>>> = Arc::new(Mutex::new(Vec::new()));

        // stdout：抓实际地址；两个流都必须持续排空。
        if let Some(out) = child.stdout.take() {
            let sh = Arc::clone(&shared);
            let tl = Arc::clone(&tail);
            pump(
                out,
                Arc::new(move |line: &str| {
                    if let Some(i) = line.find(URL_MARKER) {
                        let addr = line[i + URL_MARKER.len()..]
                            .split_whitespace()
                            .next()
                            .unwrap_or("")
                            .trim_end_matches('/');
                        if !addr.is_empty() {
                            let url = format!("http://{addr}");
                            let mut g = sh.url.lock().unwrap();
                            if g.is_none() {
                                log(format!("实际地址 = {url}"));
                            }
                            *g = Some(url);
                        }
                    }
                    keep_tail(&tl, line);
                }),
            );
        }
        if let Some(err) = child.stderr.take() {
            let tl = Arc::clone(&tail);
            pump(
                err,
                Arc::new(move |line: &str| {
                    keep_tail(&tl, line);
                }),
            );
        }
        *shared.child.lock().unwrap() = Some(child);

        // 等“就绪 / 已在运行 / 失败”三者之一。
        let deadline = Instant::now() + READY_TIMEOUT;
        loop {
            if shared.url.lock().unwrap().is_some() {
                break;
            }
            let exited = {
                let mut g = shared.child.lock().unwrap();
                match g.as_mut().map(|c| c.try_wait()) {
                    Some(Ok(Some(st))) => Some(st.code()),
                    Some(Err(_)) => Some(None),
                    _ => None,
                }
            };
            if let Some(code) = exited {
                let out = tail_text(&tail);
                if code == Some(0) && out.contains(ALREADY_RUNNING_MARKER) {
                    log("已有实例在跑，已打开它的页面，托盘退出");
                    return;
                }
                notify_user(
                    "YekiTrim 启动失败",
                    &format!(
                        "子进程退出（code={code:?}）。\n\n最近输出：\n{}",
                        short_tail(&out)
                    ),
                );
                return;
            }
            if Instant::now() >= deadline {
                log("等待就绪超时");
                if let Some(mut c) = shared.child.lock().unwrap().take() {
                    kill_group(c.id());
                    let _ = c.wait();
                }
                notify_user(
                    "YekiTrim 启动超时",
                    &format!(
                        "等了 {} 秒还没看到服务就绪。\n\n最近输出：\n{}",
                        READY_TIMEOUT.as_secs(),
                        short_tail(&tail_text(&tail))
                    ),
                );
                return;
            }
            std::thread::sleep(Duration::from_millis(200));
        }

        // 子进程若自己退了（崩溃 / 被 /api/shutdown 停止），让托盘也收工。
        {
            let sh = Arc::clone(&shared);
            std::thread::spawn(move || loop {
                std::thread::sleep(Duration::from_millis(700));
                if *sh.stopping.lock().unwrap() {
                    return;
                }
                let exited = {
                    let mut g = sh.child.lock().unwrap();
                    match g.as_mut().map(|c| c.try_wait()) {
                        Some(Ok(Some(_))) => true,
                        _ => false,
                    }
                };
                if exited {
                    log("子进程已退出，托盘跟着收工");
                    sh.signal_stop();
                    return;
                }
            });
        }

        // 建 SNI 托盘。assume_sni_available(true)：桌面刚起/扩展稍后才加载时
        // watcher 暂时不在也继续等，watcher_offline 会记日志。
        let handle = match (TrayItem {
            shared: Arc::clone(&shared),
        })
        .assume_sni_available(true)
        .spawn()
        {
            Ok(h) => h,
            Err(e) => {
                // 没有可用的 SNI（例如无 D-Bus / 无桌面）。服务已启动且页面已打开：
                // 不杀它，保持进程存活（否则 PDEATHSIG 会把 server 一起收走）。
                log(format!("托盘创建失败：{e}"));
                notify_user(
                    "YekiTrim 托盘不可用",
                    &format!(
                        "无法创建系统托盘：{e}\n\n服务与页面仍可用；需要退出时结束 yekitrim-tray 进程。"
                    ),
                );
                shared.wait_stop();
                return;
            }
        };
        log("系统托盘已注册（StatusNotifierItem）");

        // 菜单“退出”或子进程自己退出都会走到这里。
        shared.wait_stop();
        // 先摘图标：server 侧收尾最多 10 秒，图标还挂着用户会以为“退出没反应”。
        handle.shutdown().wait();

        let leftover = { shared.child.lock().unwrap().take() };
        if let Some(mut c) = leftover {
            if let Some(url) = shared.url.lock().unwrap().clone() {
                let sent = post_shutdown(&url, &shared.token);
                log(format!("关停请求已发出={sent}（{url}）"));
                if wait_exit(&mut c, EXIT_TIMEOUT) {
                    log("子进程已正常退出");
                    return;
                }
                log("等超时，强制结束子进程组");
            } else {
                log("没有拿到实际地址，直接结束子进程组");
            }
            kill_group(c.id());
            let _ = c.wait();
        }
    }

    /// 32 字节十六进制令牌（与 Windows 侧同算法；只在本次会话 + loopback 上有效）。
    fn new_token() -> String {
        let t = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let stack = &t as *const _ as usize;
        let mut x = t as u64
            ^ ((t >> 64) as u64).rotate_left(17)
            ^ (std::process::id() as u64).rotate_left(33)
            ^ (stack as u64);
        let mut s = String::with_capacity(32);
        for _ in 0..4 {
            x ^= x >> 12;
            x ^= x << 25;
            x ^= x >> 27;
            s.push_str(&format!("{:016x}", x.wrapping_mul(0x2545_F491_4F6C_DD1D)));
        }
        s
    }

    fn keep_tail(tail: &Arc<Mutex<Vec<String>>>, line: &str) {
        let mut t = tail.lock().unwrap();
        if t.len() >= 40 {
            t.remove(0);
        }
        t.push(line.to_string());
    }

    fn tail_text(tail: &Arc<Mutex<Vec<String>>>) -> String {
        tail.lock().unwrap().join("\n")
    }

    fn short_tail(s: &str) -> String {
        let lines: Vec<&str> = s.lines().filter(|l| !l.trim().is_empty()).collect();
        let n = lines.len();
        lines[n.saturating_sub(8)..].join("\n")
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        /// 内嵌图标必须真的能解出 ARGB32：解码失败是静默退回 icon_name，
        /// 主题里没有 yekitrim 时托盘就会没图标。
        #[test]
        fn embedded_tray_icon_decodes_to_argb() {
            let icon = decode_png_argb(include_bytes!("../assets/yekitrim-64.png"))
                .expect("embedded tray icon must decode");
            assert_eq!((icon.width, icon.height), (64, 64));
            assert_eq!(icon.data.len(), 64 * 64 * 4);
            assert!(
                icon.data.chunks_exact(4).any(|p| p[0] != 0),
                "icon must have at least one non-transparent pixel"
            );
        }

        /// 菜单“退出”的回调只置位 + 唤醒主线程；别让它阻塞在 D-Bus 回调里。
        #[test]
        fn request_quit_wakes_wait_stop() {
            let shared = Arc::new(Shared {
                url: Mutex::new(None),
                child: Mutex::new(None),
                token: String::new(),
                stopping: Mutex::new(false),
                stop: Mutex::new(false),
                stop_cv: Condvar::new(),
            });
            let waiter = {
                let s = Arc::clone(&shared);
                std::thread::spawn(move || {
                    s.wait_stop();
                    true
                })
            };
            shared.request_quit();
            assert!(waiter.join().unwrap());
            assert!(*shared.stopping.lock().unwrap());
            // 重复点击“退出”不能把信号搞乱（stop 必须保持置位）。
            shared.request_quit();
            assert!(*shared.stop.lock().unwrap());
        }
    }
}
