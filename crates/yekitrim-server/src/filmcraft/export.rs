//! FilmCraft CLI 导出的纯基础件（§13.4）—— feature filmcraft-line。
//!
//! 固定命令（不接受浏览器传 command id）：一行 JSONL 的 file.exportMedia。
//! 还没接 JobManager（下一步 api::filmcraft::export）。

use std::path::{Path, PathBuf};

use serde_json::Value;

pub const CLI_ENV: &str = "YEKITRIM_FILMCRAFT_CLI";
pub const CLI_EXE: &str = if cfg!(windows) { "filmcraft-cli.exe" } else { "filmcraft-cli" };
pub const EXPORT_TIMEOUT_SECS: u64 = 600;

#[derive(Debug, Clone, PartialEq)]
pub struct ExportOutcome {
    pub frames: u64,
    pub bytes: u64,
    pub seconds: Option<f64>,
    pub encoder: String,
}

/// 唯一白名单导出命令的 JSONL（带换行）。
pub fn export_script(out_path: &Path) -> String {
    let v = serde_json::json!({
        "id": "file.exportMedia",
        "params": { "path": out_path.to_string_lossy(), "format": "h264", "wait": true }
    });
    format!("{v}\n")
}

/// 找 filmcraft-cli：环境变量 YEKITRIM_FILMCRAFT_CLI 优先，其次 <data>/filmcraft/bin/。
pub fn find_cli() -> Option<PathBuf> {
    if let Some(v) = std::env::var_os(CLI_ENV) {
        let p = PathBuf::from(v);
        return p.is_file().then_some(p);
    }
    let p = yekitrim_core::path::data_dir().join("filmcraft").join("bin").join(CLI_EXE);
    p.is_file().then_some(p)
}

/// 不覆盖已有产物：filmcraft.mp4 → filmcraft_1.mp4 → …
pub fn numbered_output(dir: &Path) -> PathBuf {
    let first = dir.join("filmcraft.mp4");
    if !first.exists() {
        return first;
    }
    for i in 1..1000u32 {
        let p = dir.join(format!("filmcraft_{i}.mp4"));
        if !p.exists() {
            return p;
        }
    }
    dir.join(format!("filmcraft-{}.mp4", std::process::id()))
}

/// 从 CLI 的 run --compact 输出（stdout/stderr 同文件）里取 file.exportMedia 那一行。
/// 找不到任何该行 → Err("no file.exportMedia result line")。
pub fn parse_export_log(log: &str) -> Result<ExportOutcome, String> {
    let mut last: Option<Value> = None;
    for line in log.lines() {
        let line = line.trim();
        if !line.starts_with('{') {
            continue;
        }
        if let Ok(v) = serde_json::from_str::<Value>(line) {
            if v.get("id").and_then(Value::as_str) == Some("file.exportMedia") {
                last = Some(v);
            }
        }
    }
    let v = last.ok_or_else(|| "no file.exportMedia result line".to_string())?;
    if v.get("ok").and_then(Value::as_bool) != Some(true) {
        return Err(v
            .get("error")
            .and_then(Value::as_str)
            .unwrap_or("file.exportMedia failed")
            .to_string());
    }
    let r = v.get("result").cloned().unwrap_or(Value::Null);
    let offline = r.get("offlineMedia").and_then(Value::as_array).map(|a| a.len()).unwrap_or(usize::MAX);
    if offline != 0 {
        return Err(format!("offlineMedia count = {offline}"));
    }
    let res = r.get("result").cloned().unwrap_or(Value::Null);
    Ok(ExportOutcome {
        frames: res.get("frames").and_then(Value::as_u64).unwrap_or(0),
        bytes: res.get("bytes").and_then(Value::as_u64).unwrap_or(0),
        seconds: res.get("seconds").and_then(Value::as_f64),
        encoder: res.get("encoder").and_then(Value::as_str).unwrap_or("").to_string(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn script_is_the_single_whitelisted_export_command() {
        let s = export_script(Path::new("C:\\tmp\\o u t.mp4"));
        let v: Value = serde_json::from_str(s.trim()).unwrap();
        assert_eq!(v["id"], "file.exportMedia");
        assert_eq!(v["params"]["format"], "h264");
        assert_eq!(v["params"]["wait"], true);
        assert_eq!(v["params"]["path"], "C:\\tmp\\o u t.mp4");
        assert_eq!(s.lines().count(), 1);
    }

    #[test]
    fn parses_success_without_offline_media() {
        let line = r#"{"id":"file.exportMedia","line":1,"ok":true,"result":{"job":1,"offlineMedia":[],"path":"o.mp4","result":{"bytes":152427732,"encoder":"software","frames":1800,"path":"o.mp4","render_fps":83.8,"seconds":21.5},"warnings":[]}}"#;
        let out = parse_export_log(&format!("noise\n{line}\nmore noise")).unwrap();
        assert_eq!(out.frames, 1800);
        assert_eq!(out.bytes, 152427732);
        assert_eq!(out.encoder, "software");
        assert_eq!(out.seconds, Some(21.5));
    }

    #[test]
    fn rejects_offline_media_and_failed_lines() {
        let off = r#"{"id":"file.exportMedia","ok":true,"result":{"offlineMedia":["x.mp4"],"result":{"frames":10,"bytes":1}}}"#;
        assert!(parse_export_log(off).is_err());
        let fail = r#"{"id":"file.exportMedia","ok":false,"error":"boom"}"#;
        assert_eq!(parse_export_log(fail).unwrap_err(), "boom");
        assert!(parse_export_log("nothing").is_err());
    }

    #[test]
    fn numbered_output_does_not_overwrite() {
        let tmp = tempfile::tempdir().unwrap();
        let d = tmp.path();
        assert_eq!(numbered_output(d), d.join("filmcraft.mp4"));
        std::fs::write(d.join("filmcraft.mp4"), b"x").unwrap();
        assert_eq!(numbered_output(d), d.join("filmcraft_1.mp4"));
        std::fs::write(d.join("filmcraft_1.mp4"), b"x").unwrap();
        assert_eq!(numbered_output(d), d.join("filmcraft_2.mp4"));
    }
}
