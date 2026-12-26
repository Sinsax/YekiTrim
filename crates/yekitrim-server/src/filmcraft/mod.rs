//! FilmCraft 并行线（filmcraft-line feature，默认关）—— 见 docs/plan/filmcraft-parallel-line.md §13。
//!
//! §12 已实测 v0.21.1 的 host 桥与媒体通路；这里先落 §15 的**路径校验**（Node 原型 23/23 的 Rust 落点）。
//! 文档 store / media bridge / 导出 Job / 端点还没写（§13.2–13.4 的设计）。

pub mod doc;
pub mod export;
pub mod paths;

pub use doc::{DocumentError, DocumentMeta, DocumentStore};
pub use export::{export_script, find_cli, numbered_output, parse_export_log, ExportOutcome};
pub use paths::{
    MAX_RELATIVE_PATH_CHARS, MediaPathError, document_media_paths, validate_document_media_paths,
    validate_media_path,
};