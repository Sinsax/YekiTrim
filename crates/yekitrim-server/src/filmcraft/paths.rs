//! .fcproj 媒体路径校验 —— §15 Node 原型（23/23 拒绝）的 Rust 落点。
//!
//! .fcproj 是用户可改 JSON；project.items[*].kind.Media.media.File.path 是 CLI / 文件出口会
//! 打开的真实路径。规则（§13.5 / §15）：只认**相对 doc 文件夹的简单相对路径** —— 无盘符、
//! 无 UNC/前导斜杠、无 ..、无冒号；canonicalize 之后还必须落在允许根内、并且是普通文件。
//! 允许根只由服务端持有，绝不从文档/浏览器取。

use std::path::{Path, PathBuf};

pub const MAX_RELATIVE_PATH_CHARS: usize = 240;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MediaPathError {
    Empty,
    NulByte,
    TooLong,
    DriveOrDriveRelative,
    RootedOrUnc,
    ColonOrAds,
    EncodedSeparator,
    ParentTraversal,
    DeviceName,
    TrailingDotOrSpace,
    InvalidRoot,
    Missing,
    SymlinkEscape,
    NotFile,
}

impl MediaPathError {
    pub const fn code(self) -> &'static str {
        match self {
            Self::Empty => "empty",
            Self::NulByte => "nul-byte",
            Self::TooLong => "too-long",
            Self::DriveOrDriveRelative => "drive-or-drive-relative",
            Self::RootedOrUnc => "rooted-or-unc",
            Self::ColonOrAds => "colon-or-ads",
            Self::EncodedSeparator => "encoded-separator",
            Self::ParentTraversal => "parent-traversal",
            Self::DeviceName => "device-name",
            Self::TrailingDotOrSpace => "trailing-dot-or-space",
            Self::InvalidRoot => "invalid-root",
            Self::Missing => "missing",
            Self::SymlinkEscape => "symlink-escape",
            Self::NotFile => "not-file",
        }
    }
}

impl std::fmt::Display for MediaPathError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(self.code())
    }
}

impl std::error::Error for MediaPathError {}

/// 纯字符串检查（不碰文件系统）。通过 = 形状上像一条**简单相对路径**。
/// 顺序有讲究：盘符要在冒号之前判，前导斜杠要在普通冒号之前判。
pub fn classify_raw_media_path(raw: &str) -> Option<MediaPathError> {
    if raw.is_empty() {
        return Some(MediaPathError::Empty);
    }
    if raw.contains('\0') {
        return Some(MediaPathError::NulByte);
    }
    if raw.chars().count() > MAX_RELATIVE_PATH_CHARS {
        return Some(MediaPathError::TooLong);
    }
    let bytes = raw.as_bytes();
    if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        return Some(MediaPathError::DriveOrDriveRelative);
    }
    if raw.starts_with('/') || raw.starts_with('\\') {
        return Some(MediaPathError::RootedOrUnc);
    }
    if raw.contains(':') {
        return Some(MediaPathError::ColonOrAds);
    }
    let lower = raw.to_ascii_lowercase();
    if lower.contains("%2e") || lower.contains("%2f") || lower.contains("%5c") {
        return Some(MediaPathError::EncodedSeparator);
    }
    let parts: Vec<&str> = raw.split(['/', '\\']).collect();
    if parts.iter().any(|s| *s == "..") {
        return Some(MediaPathError::ParentTraversal);
    }
    if parts.iter().any(|s| is_windows_device_name(s)) {
        return Some(MediaPathError::DeviceName);
    }
    if parts.iter().any(|s| s.ends_with(' ') || s.ends_with('.')) {
        return Some(MediaPathError::TrailingDotOrSpace);
    }
    None
}

fn is_windows_device_name(segment: &str) -> bool {
    let stem = segment
        .split('.')
        .next()
        .unwrap_or(segment)
        .to_ascii_uppercase();
    if matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL") {
        return true;
    }
    let bytes = stem.as_bytes();
    bytes.len() == 4
        && (stem.starts_with("COM") || stem.starts_with("LPT"))
        && bytes[3].is_ascii_digit()
}

/// 校验一条媒体路径并返回 canonicalize 后的绝对路径（必然在 root 内、且是普通文件）。
pub fn validate_media_path(root: &Path, raw: &str) -> Result<PathBuf, MediaPathError> {
    if let Some(e) = classify_raw_media_path(raw) {
        return Err(e);
    }
    let root = root
        .canonicalize()
        .map_err(|_| MediaPathError::InvalidRoot)?;
    let candidate = root.join(raw);
    let real = candidate
        .canonicalize()
        .map_err(|_| MediaPathError::Missing)?;
    if !real.starts_with(&root) {
        return Err(MediaPathError::SymlinkEscape);
    }
    if !real.is_file() {
        return Err(MediaPathError::NotFile);
    }
    Ok(real)
}

/// 从一本 .fcproj 里取所有 project.items[*].kind.Media.media.File.path。
pub fn document_media_paths(doc: &serde_json::Value) -> Vec<String> {
    let mut out = Vec::new();
    let Some(items) = doc
        .pointer("/project/items")
        .and_then(serde_json::Value::as_object)
    else {
        return out;
    };
    for item in items.values() {
        if let Some(p) = item
            .pointer("/kind/Media/media/File/path")
            .and_then(serde_json::Value::as_str)
        {
            out.push(p.to_owned());
        }
    }
    out
}

/// 逐条校验文档中的媒体路径；任何一条不过就整体拒绝。
pub fn validate_document_media_paths(
    root: &Path,
    doc: &serde_json::Value,
) -> Result<Vec<PathBuf>, MediaPathError> {
    document_media_paths(doc)
        .iter()
        .map(|p| validate_media_path(root, p))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn scratch_dir() -> tempfile::TempDir {
        // 本机 TEMP 的子目录写不进去（ACL），测试临时目录放到 crate 的 target 下。
        let repo = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .ancestors()
            .nth(2)
            .unwrap();
        let base = repo.join("target").join("filmcraft-test-tmp");
        fs::create_dir_all(&base).unwrap();
        tempfile::Builder::new()
            .prefix("fc-test-")
            .tempdir_in(base)
            .unwrap()
    }

    #[test]
    fn rejects_malicious_shapes_from_section_15() {
        let dir = scratch_dir();
        fs::write(dir.path().join("test.mp4"), b"x").unwrap();
        let mut cases: Vec<(String, MediaPathError)> = vec![
            (
                "C:\\Windows\\win.ini".into(),
                MediaPathError::DriveOrDriveRelative,
            ),
            (
                "C:/Windows/win.ini".into(),
                MediaPathError::DriveOrDriveRelative,
            ),
            (
                "C:relative.mp4".into(),
                MediaPathError::DriveOrDriveRelative,
            ),
            (
                "\\\\server\\share\\x.mp4".into(),
                MediaPathError::RootedOrUnc,
            ),
            (
                "\\\\localhost\\c$\\Windows\\win.ini".into(),
                MediaPathError::RootedOrUnc,
            ),
            ("/etc/passwd".into(), MediaPathError::RootedOrUnc),
            ("\\Windows\\win.ini".into(), MediaPathError::RootedOrUnc),
            ("..\\..\\secret.txt".into(), MediaPathError::ParentTraversal),
            ("../../secret.txt".into(), MediaPathError::ParentTraversal),
            (
                "media/../../secret.txt".into(),
                MediaPathError::ParentTraversal,
            ),
            ("sub/../test.mp4".into(), MediaPathError::ParentTraversal),
            (
                "\\\\?\\C:\\Windows\\win.ini".into(),
                MediaPathError::RootedOrUnc,
            ),
            (
                "\\\\?\\UNC\\server\\share\\x.mp4".into(),
                MediaPathError::RootedOrUnc,
            ),
            ("test.mp4:evil".into(), MediaPathError::ColonOrAds),
            ("CON".into(), MediaPathError::DeviceName),
            ("NUL.mp4".into(), MediaPathError::DeviceName),
            ("lpt1.txt".into(), MediaPathError::DeviceName),
            ("test.mp4 ".into(), MediaPathError::TrailingDotOrSpace),
            ("test.".into(), MediaPathError::TrailingDotOrSpace),
            ("test\0.mp4".into(), MediaPathError::NulByte),
            ("%2e%2e/secret.mp4".into(), MediaPathError::EncodedSeparator),
        ];
        cases.push(("a".repeat(300) + ".mp4", MediaPathError::TooLong));

        for (raw, want) in &cases {
            assert_eq!(
                classify_raw_media_path(raw),
                Some(*want),
                "classify raw={raw:?}"
            );
            assert_eq!(
                validate_media_path(dir.path(), raw).unwrap_err(),
                *want,
                "validate raw={raw:?}"
            );
        }
        assert_eq!(cases.len(), 22);
        assert!(validate_media_path(dir.path(), "test.mp4").is_ok());
        assert_eq!(
            validate_media_path(dir.path(), "nope.mp4").unwrap_err(),
            MediaPathError::Missing
        );
        let subdir = dir.path().join("subdir");
        fs::create_dir(&subdir).unwrap();
        assert_eq!(
            validate_media_path(dir.path(), "subdir").unwrap_err(),
            MediaPathError::NotFile
        );
    }

    #[cfg(windows)]
    #[test]
    fn rejects_junction_escape() {
        let root = scratch_dir();
        let outside = scratch_dir();
        fs::write(outside.path().join("secret.txt"), b"TOP SECRET").unwrap();
        let link = root.path().join("link-out");
        // Windows 的 std::os::windows::fs::symlink_dir 需要特权；junction 不需要。
        let created = std::os::windows::fs::symlink_dir(outside.path(), &link).is_ok()
            || yekitrim_core::process::cmd("cmd")
                .args(["/C", "mklink", "/J"])
                .arg(&link)
                .arg(outside.path())
                .status()
                .map(|s| s.success())
                .unwrap_or(false);
        if !created {
            eprintln!("skip junction test: cannot create link");
            return;
        }
        assert_eq!(
            validate_media_path(root.path(), "link-out/secret.txt").unwrap_err(),
            MediaPathError::SymlinkEscape
        );
    }

    #[test]
    fn reads_media_paths_from_fcproj_document() {
        let doc = serde_json::json!({
            "project": { "items": {
                "7": { "kind": { "Sequence": {} } },
                "8": { "kind": { "Media": { "media": { "File": { "path": "test.mp4" } } } } }
            } }
        });
        assert_eq!(document_media_paths(&doc), vec![String::from("test.mp4")]);
        let dir = scratch_dir();
        fs::write(dir.path().join("test.mp4"), b"x").unwrap();
        assert_eq!(
            validate_document_media_paths(dir.path(), &doc)
                .unwrap()
                .len(),
            1
        );
        let bad = serde_json::json!({
            "project": { "items": {
                "8": { "kind": { "Media": { "media": { "File": { "path": "../escape.mp4" } } } } }
            } }
        });
        assert_eq!(
            validate_document_media_paths(dir.path(), &bad).unwrap_err(),
            MediaPathError::ParentTraversal
        );
    }
}
