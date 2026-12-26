# yekitrim-server/src/filmcraft — FilmCraft 并行线适配器（feature filmcraft-line，默认关）

> 范围：`crates/yekitrim-server/src/filmcraft`/** ｜ 上游：`lib.rs`（`#[cfg(feature = "filmcraft-line")]`）、后续 `api/routes.rs` ｜ 验证：`cargo test -p yekitrim-server --features filmcraft-line`

## 职责

FilmCraft v0.21.1 并行线的 server 侧模块（`docs/plan/filmcraft-parallel-line.md` §13）。**不共享 Dhampir/Dev 文档格式**、不转译 `polish.toml`。

当前有 `paths.rs`（§15 Node 原型 23/23 的 Rust 落点）+ `doc.rs`（§13.2 的文档 store：schema 19 / 16 MiB / revision 1 起 / put 的 expected-revision 冲突 / 原子写）。已有 capability / document GET+PUT / media 端点；**尚未实现**：导出 Job + export 端点、host 端桥（§13.3–13.4）。

## 入口

- `paths::validate_media_path(root, raw) -> Result<PathBuf, MediaPathError>`：形状检查 → root canonicalize → candidate canonicalize → 必须在 root 内 → 必须是普通文件。
- `paths::classify_raw_media_path(raw)`：纯字符串规则（无 IO）。
- `paths::document_media_paths(&Value)` / `validate_document_media_paths(root, &Value)`：取 / 校验 `project.items[*].kind.Media.media.File.path`。
- `doc::validate_document_bytes(bytes)`：≤16 MiB → JSON → `format==filmcraft.project` → `schema_version==19`。
- `doc::DocumentStore::new(<dir>)`：`create(bytes) -> revision 1` / `load() -> (bytes, revision)` / `put(expected, bytes) -> 新 revision`（不等 → `DocumentError::Conflict { current }`）；写前还过 `validate_document_media_paths(dir, doc)`；同目录 `.tmp` + rename。
- HTTP：`GET /api/filmcraft/capability`（→ `{compiled:true, version:"0.21.1", schema_max:19, feature:"filmcraft-line"}`，无路径）；`GET/PUT /api/filmcraft/document?project=<pid>&clip=<name>`（raw .fcproj + ETag `"rev-N"` / `X-Filmcraft-Revision`；PUT 必须 `If-Match`，0=首次创建，冲突 409 带 current）。`routes.rs` 的 `filmcraft_routes()` 在 feature 关时是空 Router，`protected` 链在 layers 之前 merge 它。clip 名走 `api::project_data::clips::resolve_clip_dir`（已提为 pub(crate)）。`GET /api/filmcraft/media?project=<pid>&clip=<name>&path=<rel>`：在 `<clip>/filmcraft` 内 `validate_media_path` 后走 `media::serve_file_from_headers`（Range/304/gzip）；目录外 400、缺失 404。`POST /api/filmcraft/export?project=<pid>&clip=<name>` → JobSpec Heavy（资源键 `filmcraft:<pid>:<clip>`）+ spawn_job：filmcraft-cli 导出、日志文件、取消杀树、600s 超时、parse_export_log 校验。

## 边界

- ⚠️ 整个模块只在 `filmcraft-line` feature 打开时编译（`lib.rs` 的 `#[cfg(feature = "filmcraft-line")] pub mod filmcraft;`）。默认产物不增代码路径。
- ⚠️ **只依赖 `yekitrim-core`/`yekitrim-service` 边界内的公共 API，不许 use `yekitrim-polish` / `yekitrim-render-core`** —— 那两条是 Dev 线，本线不共享文档/类型。
- ⚠️ 路径规则不能放宽：盘符（含 `C:relative`）、前导 `/` 或 `\`（含 UNC、`\\?\`）、冒号（ADS）、`..`、Windows 设备名、尾部点/空格、NUL、>240 字符、percent 编码穿越全拒；**不要只靠 `Path::is_absolute()`**（Windows 上挡不住 `/etc/x`）。
- ⚠️ canonicalize 之后必须 `starts_with(root)` 且 `is_file()`：符号链接/junction 逃逸由这一步挡（§15 原型有 junction 例）。
- ⚠️ 允许根只由服务端持有，绝不从 `.fcproj` / 浏览器参数读。

> 改动只允许落在本目录；跨模块改动先读对方卡，并跑两条门禁。

## 验证

```bash
cargo test -p yekitrim-server --features filmcraft-line
cargo check -p yekitrim-server --features filmcraft-line
```

`paths.rs` 的 tests：§15 的 22 条纯字符串恶意形状 + `test.mp4` 正样本 + missing/not-file + Windows junction 逃逸 + document 路径抽取。
