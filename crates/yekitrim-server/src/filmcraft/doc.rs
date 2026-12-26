//! .fcproj 文档 store（§13.2）—— feature filmcraft-line。
//!
//! 文件形态：<dir>/project.fcproj + <dir>/meta.json（revision 仅在 meta）。
//! 语义：create 得到 revision 1；put 必须带 expected revision，不等 → Conflict { current }；
//! 写入前过 schema=19 / 16 MiB / 媒体路径校验；写用同目录 temp + rename。
//! 允许根 = 文档所在目录（相对路径从 doc 文件夹起算，与官方 doc_path 口径一致）。
//! 还没做的：HTTP 端点、锁层（跨进程并发）、崩溃恢复（doc/meta 两次写之间）。

use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::paths::{MediaPathError, validate_document_media_paths};

pub const DOCUMENT_FILE: &str = "project.fcproj";
pub const META_FILE: &str = "meta.json";
pub const SCHEMA_VERSION: u32 = 19;
pub const MAX_DOCUMENT_BYTES: usize = 16 * 1024 * 1024;

#[derive(Debug)]
pub enum DocumentError {
    Io(std::io::Error),
    Missing,
    InvalidJson,
    NotFilmCraftProject,
    UnsupportedSchema(u64),
    TooLarge { bytes: usize, limit: usize },
    InvalidMeta(String),
    InvalidMediaPath(MediaPathError),
    Conflict { current: u64 },
}

impl DocumentError {
    pub const fn code(&self) -> &'static str {
        match self {
            Self::Io(_) => "io",
            Self::Missing => "missing",
            Self::InvalidJson => "invalid-json",
            Self::NotFilmCraftProject => "not-filmcraft-project",
            Self::UnsupportedSchema(_) => "unsupported-schema",
            Self::TooLarge { .. } => "too-large",
            Self::InvalidMeta(_) => "invalid-meta",
            Self::InvalidMediaPath(_) => "invalid-media-path",
            Self::Conflict { .. } => "conflict",
        }
    }
}

impl std::fmt::Display for DocumentError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Io(e) => write!(f, "io: {e}"),
            Self::Missing => f.write_str("missing"),
            Self::InvalidJson => f.write_str("invalid-json"),
            Self::NotFilmCraftProject => f.write_str("not-filmcraft-project"),
            Self::UnsupportedSchema(n) => write!(f, "unsupported-schema: {n}"),
            Self::TooLarge { bytes, limit } => write!(f, "too-large: {bytes} > {limit}"),
            Self::InvalidMeta(m) => write!(f, "invalid-meta: {m}"),
            Self::InvalidMediaPath(e) => write!(f, "invalid-media-path: {e}"),
            Self::Conflict { current } => write!(f, "conflict: current={current}"),
        }
    }
}

impl std::error::Error for DocumentError {}

impl From<std::io::Error> for DocumentError {
    fn from(e: std::io::Error) -> Self {
        if e.kind() == std::io::ErrorKind::NotFound {
            Self::Missing
        } else {
            Self::Io(e)
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct DocumentMeta {
    pub schema: u32,
    pub revision: u64,
    pub updated_at: String,
}

/// 校验一份 .fcproj 的字节：大小 → JSON → format 字段 → schema_version。
pub fn validate_document_bytes(bytes: &[u8]) -> Result<Value, DocumentError> {
    if bytes.len() > MAX_DOCUMENT_BYTES {
        return Err(DocumentError::TooLarge {
            bytes: bytes.len(),
            limit: MAX_DOCUMENT_BYTES,
        });
    }
    let doc: Value = serde_json::from_slice(bytes).map_err(|_| DocumentError::InvalidJson)?;
    if doc.get("format").and_then(Value::as_str) != Some("filmcraft.project") {
        return Err(DocumentError::NotFilmCraftProject);
    }
    match doc.get("schema_version").and_then(Value::as_u64) {
        Some(n) if n == u64::from(SCHEMA_VERSION) => Ok(doc),
        Some(n) => Err(DocumentError::UnsupportedSchema(n)),
        None => Err(DocumentError::UnsupportedSchema(0)),
    }
}

/// <clip>/filmcraft/ 文档 store。dir 就是 .fcproj 的所在目录，也是媒体相对路径的根。
#[derive(Debug, Clone)]
pub struct DocumentStore {
    dir: PathBuf,
}

impl DocumentStore {
    pub fn new(dir: impl Into<PathBuf>) -> Self {
        Self { dir: dir.into() }
    }

    pub fn dir(&self) -> &Path {
        &self.dir
    }

    pub fn document_path(&self) -> PathBuf {
        self.dir.join(DOCUMENT_FILE)
    }

    pub fn meta_path(&self) -> PathBuf {
        self.dir.join(META_FILE)
    }

    pub fn exists(&self) -> bool {
        self.document_path().is_file()
    }

    fn read_meta(&self) -> Result<DocumentMeta, DocumentError> {
        let raw = fs::read(self.meta_path())?;
        serde_json::from_slice(&raw).map_err(|e| DocumentError::InvalidMeta(e.to_string()))
    }

    fn write_atomic(&self, path: &Path, bytes: &[u8]) -> Result<(), DocumentError> {
        let mut tmp = path.as_os_str().to_owned();
        tmp.push(".tmp");
        let tmp = PathBuf::from(tmp);
        fs::write(&tmp, bytes)?;
        if let Err(e) = fs::rename(&tmp, path) {
            let _ = fs::remove_file(&tmp);
            return Err(DocumentError::Io(e));
        }
        Ok(())
    }

    fn check_and_write(&self, bytes: &[u8]) -> Result<Value, DocumentError> {
        let doc = validate_document_bytes(bytes)?;
        validate_document_media_paths(&self.dir, &doc).map_err(DocumentError::InvalidMediaPath)?;
        self.write_atomic(&self.document_path(), bytes)?;
        Ok(doc)
    }

    /// 新建文档，revision = 1。已存在 → Conflict { current }。
    pub fn create(&self, bytes: &[u8]) -> Result<u64, DocumentError> {
        if self.exists() {
            let current = self.read_meta().map(|m| m.revision).unwrap_or(0);
            return Err(DocumentError::Conflict { current });
        }
        fs::create_dir_all(&self.dir)?;
        self.check_and_write(bytes)?;
        let meta = DocumentMeta {
            schema: SCHEMA_VERSION,
            revision: 1,
            updated_at: chrono::Utc::now().to_rfc3339(),
        };
        let meta_bytes = serde_json::to_vec_pretty(&meta).map_err(std::io::Error::other)?;
        self.write_atomic(&self.meta_path(), &meta_bytes)?;
        Ok(1)
    }

    /// 读当前文档字节与 revision。
    pub fn load(&self) -> Result<(Vec<u8>, u64), DocumentError> {
        let bytes = fs::read(self.document_path())?;
        let meta = self.read_meta()?;
        Ok((bytes, meta.revision))
    }

    /// 带 expected revision 的保存：不等 → Conflict { current }；成功 → 新 revision。
    pub fn put(&self, expected: u64, bytes: &[u8]) -> Result<u64, DocumentError> {
        let current = self.read_meta()?.revision;
        if expected != current {
            return Err(DocumentError::Conflict { current });
        }
        let _ = self.check_and_write(bytes)?;
        let next = current + 1;
        let meta = DocumentMeta {
            schema: SCHEMA_VERSION,
            revision: next,
            updated_at: chrono::Utc::now().to_rfc3339(),
        };
        let meta_bytes = serde_json::to_vec_pretty(&meta).map_err(std::io::Error::other)?;
        self.write_atomic(&self.meta_path(), &meta_bytes)?;
        Ok(next)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn scratch_dir() -> tempfile::TempDir {
        let repo = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .ancestors()
            .nth(2)
            .unwrap();
        let base = repo.join("target").join("filmcraft-test-tmp");
        fs::create_dir_all(&base).unwrap();
        tempfile::Builder::new()
            .prefix("fc-doc-")
            .tempdir_in(base)
            .unwrap()
    }

    fn sample() -> Value {
        json!({
            "format": "filmcraft.project",
            "schema_version": 19,
            "generator": "FilmCraft 0.21.1",
            "project": { "items": {} }
        })
    }

    #[test]
    fn create_load_and_revision_conflict() {
        let tmp = scratch_dir();
        let store = DocumentStore::new(tmp.path());
        let b1 = serde_json::to_vec(&sample()).unwrap();
        assert_eq!(store.create(&b1).unwrap(), 1);
        assert_eq!(store.load().unwrap().1, 1);
        assert!(matches!(
            store.create(&b1).unwrap_err(),
            DocumentError::Conflict { current: 1 }
        ));

        let mut next = sample();
        next["project"]["name"] = json!("v2");
        let b2 = serde_json::to_vec(&next).unwrap();
        assert_eq!(store.put(1, &b2).unwrap(), 2);
        let (loaded, rev) = store.load().unwrap();
        assert_eq!(rev, 2);
        assert_eq!(loaded, b2);
        assert!(matches!(
            store.put(1, &b2).unwrap_err(),
            DocumentError::Conflict { current: 2 }
        ));
        assert!(!tmp.path().join("project.fcproj.tmp").exists());
        assert!(!tmp.path().join("meta.json.tmp").exists());
    }

    #[test]
    fn rejects_invalid_documents() {
        let tmp = scratch_dir();
        let store = DocumentStore::new(tmp.path());
        assert!(matches!(
            store.create(b"not json").unwrap_err(),
            DocumentError::InvalidJson
        ));
        assert!(matches!(
            store
                .create(b"{\"format\":\"other\",\"schema_version\":19}")
                .unwrap_err(),
            DocumentError::NotFilmCraftProject
        ));
        let mut newer = sample();
        newer["schema_version"] = json!(22);
        assert!(matches!(
            store
                .create(&serde_json::to_vec(&newer).unwrap())
                .unwrap_err(),
            DocumentError::UnsupportedSchema(22)
        ));
        let big = vec![b' '; MAX_DOCUMENT_BYTES + 1];
        assert!(matches!(
            store.create(&big).unwrap_err(),
            DocumentError::TooLarge { .. }
        ));
        assert!(!store.exists());
    }

    #[test]
    fn rejects_media_path_escape() {
        let tmp = scratch_dir();
        let store = DocumentStore::new(tmp.path());
        let mut doc = sample();
        doc["project"]["items"]["8"] = json!({
            "kind": { "Media": { "media": { "File": { "path": "../escape.mp4" } } } }
        });
        let bytes = serde_json::to_vec(&doc).unwrap();
        assert!(matches!(
            store.create(&bytes).unwrap_err(),
            DocumentError::InvalidMediaPath(MediaPathError::ParentTraversal)
        ));
        // 合法相对路径需要文件真实存在（store dir 是允许根）
        fs::write(tmp.path().join("test.mp4"), b"x").unwrap();
        doc["project"]["items"]["8"] = json!({
            "kind": { "Media": { "media": { "File": { "path": "test.mp4" } } } }
        });
        let bytes = serde_json::to_vec(&doc).unwrap();
        assert_eq!(store.create(&bytes).unwrap(), 1);
    }

    #[test]
    fn load_missing_is_typed() {
        let tmp = scratch_dir();
        let store = DocumentStore::new(tmp.path().join("nope"));
        assert!(matches!(store.load().unwrap_err(), DocumentError::Missing));
    }
}
