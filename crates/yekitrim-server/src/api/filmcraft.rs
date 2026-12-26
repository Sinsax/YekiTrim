//! FilmCraft 并行线的 HTTP 入口（feature filmcraft-line，默认关）。
//!
//! 这一轮只有 capability；document / export / media 端点是 §13.2–13.4 的后续。


use std::sync::Arc;
use std::time::Duration;

use axum::body::Body;
use axum::extract::{Query, State};
use axum::http::{header, HeaderMap, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde::Deserialize;

use crate::filmcraft::doc::{DocumentError, DocumentStore};
use crate::jobs::{JobClass, JobSpec};
use crate::model::AppState;
use crate::scope::Scope;
use yekitrim_service::Workspace;

use super::{blocking, err, spawn_job, AppError};


/// GET /api/filmcraft/capability —— 前端据 compiled 显隐入口；不返回任何路径。
pub(crate) async fn capability() -> Json<serde_json::Value> {
    Json(serde_json::json!({
        "compiled": true,
        "version": "0.21.1",
        "schema_max": 19,
        "feature": "filmcraft-line",
    }))
}

#[cfg(test)]
mod tests {
    #[tokio::test]
    async fn capability_reports_pinned_version_and_schema() {
        let v = super::capability().await.0;
        assert_eq!(v["compiled"], true);
        assert_eq!(v["version"], "0.21.1");
        assert_eq!(v["schema_max"], 19);
    }
}
#[derive(Debug, Deserialize)]
pub(crate) struct ClipQuery {
    clip: String,
}

fn parse_if_match(raw: &str) -> Option<u64> {
    let t = raw.trim();
    let t = t.strip_prefix("W/").unwrap_or(t);
    let t = t.trim_matches('"');
    let t = t.strip_prefix("rev-").unwrap_or(t);
    t.parse::<u64>().ok()
}

fn conflict_error(current: u64) -> AppError {
    (
        StatusCode::CONFLICT,
        Json(serde_json::json!({
            "ok": false,
            "error": "filmcraft document revision 冲突",
            "current": current,
        })),
    )
}

fn doc_error(e: DocumentError) -> AppError {
    match e {
        DocumentError::Missing => err(StatusCode::NOT_FOUND, "filmcraft document 不存在"),
        DocumentError::InvalidJson
        | DocumentError::NotFilmCraftProject
        | DocumentError::UnsupportedSchema(_)
        | DocumentError::InvalidMediaPath(_) => err(StatusCode::BAD_REQUEST, e.to_string()),
        DocumentError::TooLarge { .. } => err(StatusCode::PAYLOAD_TOO_LARGE, e.to_string()),
        DocumentError::Conflict { current } => conflict_error(current),
        DocumentError::InvalidMeta(_) | DocumentError::Io(_) => {
            err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string())
        }
    }
}

fn store_for(ws: &Workspace, clip: &str) -> Result<DocumentStore, AppError> {
    let clip_dir = crate::api::project_data::clips::resolve_clip_dir(&ws.output_dir(), clip)?;
    if !clip_dir.is_dir() {
        return Err(err(StatusCode::NOT_FOUND, format!("片段 {clip} 不存在")));
    }
    Ok(DocumentStore::new(clip_dir.join("filmcraft")))
}

fn document_response(bytes: Vec<u8>, revision: u64) -> Response {
    let mut res = Response::new(Body::from(bytes));
    res.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/json"),
    );
    res.headers_mut().insert(
        header::ETAG,
        HeaderValue::from_str(&format!("\"rev-{revision}\"")).expect("etag is ascii"),
    );
    res.headers_mut().insert(
        "x-filmcraft-revision",
        HeaderValue::from_str(&revision.to_string()).expect("revision is ascii"),
    );
    res
}

/// GET /api/filmcraft/document?project=<pid>&clip=<name> → .fcproj 原字节 + revision 头。
pub(crate) async fn document_get(scope: Scope, Query(q): Query<ClipQuery>) -> Response {
    let ws = scope.ws;
    let clip = q.clip;
    let loaded = blocking(move || {
        let store = store_for(&ws, &clip)?;
        store.load().map_err(doc_error)
    })
    .await;
    match loaded {
        Ok((bytes, revision)) => document_response(bytes, revision),
        Err(e) => e.into_response(),
    }
}

/// PUT /api/filmcraft/document?project=<pid>&clip=<name>，If-Match: <revision>（首次创建用 0）。
pub(crate) async fn document_put(
    scope: Scope,
    Query(q): Query<ClipQuery>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> Response {
    let Some(expected) = headers
        .get(header::IF_MATCH)
        .and_then(|v| v.to_str().ok())
        .and_then(parse_if_match)
    else {
        return err(
            StatusCode::PRECONDITION_REQUIRED,
            "缺少 If-Match: <revision>（首次创建用 0）",
        )
        .into_response();
    };
    let ws = scope.ws;
    let clip = q.clip;
    let bytes = body.to_vec();
    let prepared = blocking(move || -> Result<(DocumentStore, std::path::PathBuf), AppError> {
        let store = store_for(&ws, &clip)?;
        let lock_target = store.document_path();
        Ok((store, lock_target))
    })
    .await;
    let (store, lock_target) = match prepared {
        Ok(v) => v,
        Err(e) => return e.into_response(),
    };
    // 同一文档的 PUT 串行：并发两个都读到 rev N 时，后到者拿锁后重读 → 409 current=N。
    let _guard = yekitrim_core::filelock::lock_path(&lock_target).await;
    let result = blocking(move || match (expected, store.load()) {
        (0, Err(DocumentError::Missing)) => store
            .create(&bytes)
            .map(|rev| (rev, bytes.len()))
            .map_err(doc_error),
        (_, Err(DocumentError::Missing)) => Err(err(
            StatusCode::PRECONDITION_FAILED,
            "filmcraft document 不存在（首次创建用 If-Match: 0）",
        )),
        (_, Err(e)) => Err(doc_error(e)),
        (e, Ok((_, current))) if e == current => store
            .put(e, &bytes)
            .map(|rev| (rev, bytes.len()))
            .map_err(doc_error),
        (_, Ok((_, current))) => Err(conflict_error(current)),
    })
    .await;
    match result {
        Ok((revision, bytes_len)) => (
            StatusCode::OK,
            Json(serde_json::json!({ "ok": true, "revision": revision, "bytes": bytes_len })),
        )
            .into_response(),
        Err(e) => e.into_response(),
    }
}

#[derive(Debug, Deserialize)]
pub(crate) struct MediaQuery {
    clip: String,
    path: String,
}

/// GET /api/filmcraft/media?project=<pid>&clip=<name>&path=<rel>
/// 只允许 doc 目录（<clip>/filmcraft）内的文件；走 media::serve_file_from_headers（Range/304/gzip）。
pub(crate) async fn media_get(scope: Scope, Query(q): Query<MediaQuery>, headers: HeaderMap) -> Response {
    let ws = scope.ws;
    let clip = q.clip;
    let rel = q.path;
    let prepared = blocking(move || -> Result<(std::path::PathBuf, String), AppError> {
        let clip_dir = crate::api::project_data::clips::resolve_clip_dir(&ws.output_dir(), &clip)?;
        if !clip_dir.is_dir() {
            return Err(err(StatusCode::NOT_FOUND, format!("片段 {clip} 不存在")));
        }
        let doc_dir = clip_dir.join("filmcraft");
        let real = crate::filmcraft::paths::validate_media_path(&doc_dir, &rel).map_err(|e| match e {
            crate::filmcraft::paths::MediaPathError::Missing => {
                err(StatusCode::NOT_FOUND, "filmcraft 媒体不存在")
            }
            _ => err(StatusCode::BAD_REQUEST, e.to_string()),
        })?;
        let mime = mime_guess::from_path(&real).first_or_octet_stream().to_string();
        Ok((real, mime))
    })
    .await;
    match prepared {
        Ok((real, mime)) => crate::media::serve_file_from_headers(&real, &mime, &headers).await,
        Err(e) => e.into_response(),
    }
}

/// POST /api/filmcraft/export?project=<pid>&clip=<name> → 建 JobManager 任务（Heavy）。
pub(crate) async fn export_start(
    State(state): State<Arc<AppState>>,
    scope: Scope,
    Query(q): Query<ClipQuery>,
) -> Response {
    let pid = scope.project.id;
    let owner_id = scope.project.owner_id;
    let ws = scope.ws;
    let clip = q.clip;
    let prepared = blocking(move || -> Result<(std::path::PathBuf, std::path::PathBuf), AppError> {
        let clip_dir = crate::api::project_data::clips::resolve_clip_dir(&ws.output_dir(), &clip)?;
        if !clip_dir.is_dir() {
            return Err(err(StatusCode::NOT_FOUND, format!("片段 {clip} 不存在")));
        }
        let store = DocumentStore::new(clip_dir.join("filmcraft"));
        store.load().map_err(doc_error)?;
        let out = crate::filmcraft::export::numbered_output(&clip_dir.join("filmcraft"));
        Ok((clip_dir, out))
    })
    .await;
    let (clip_dir, out_path) = match prepared {
        Ok(v) => v,
        Err(e) => return e.into_response(),
    };
    let Some(cli) = crate::filmcraft::export::find_cli() else {
        return err(
            StatusCode::SERVICE_UNAVAILABLE,
            "找不到 filmcraft-cli（设置 YEKITRIM_FILMCRAFT_CLI 或放到 <data>/filmcraft/bin/）",
        )
        .into_response();
    };
    let clip_name = clip_dir
        .file_name()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| "clip".into());
    let spec = JobSpec::new(
        "filmcraft_export",
        format!("FilmCraft 导出 · {clip_name}"),
        vec![format!("filmcraft:{pid}:{clip_name}")],
        JobClass::Heavy,
    );
    let handle = state.jobs.create(owner_id, spec).await;
    let id = handle.id.clone();
    let queued = handle.queued;
    state.jobs.attach_project(&id, pid).await;

    let jobs = state.jobs.clone();
    let job_id = id.clone();
    let out_name = out_path.file_name().map(|s| s.to_string_lossy().into_owned());
    let out_path_for_job = out_path.clone();
    let doc_path = clip_dir.join("filmcraft").join(crate::filmcraft::doc::DOCUMENT_FILE);
    let script_path = clip_dir.join("filmcraft").join(format!(".export-{id}.jsonl"));
    spawn_job(jobs.clone(), job_id.clone(), move || async move {
        if handle.wait_start().await.is_err() {
            jobs.complete(&job_id).await;
            return;
        }
        let result = async {
            let script = crate::filmcraft::export::export_script(&out_path_for_job);
            std::fs::write(&script_path, script)?;
            run_export_child(&jobs, &job_id, &cli, &doc_path, &script_path, &out_path_for_job).await
        }
        .await;
        let _ = std::fs::remove_file(&script_path);
        if let Err(e) = result {
            jobs.fail(&job_id, format!("{e:#}")).await;
        } else {
            jobs.complete(&job_id).await;
        }
    });
    (
        StatusCode::OK,
        Json(serde_json::json!({
            "ok": true,
            "id": id,
            "queued": queued,
            "output": out_name,
        })),
    )
        .into_response()
}

async fn run_export_child(
    jobs: &Arc<crate::jobs::JobManager>,
    job_id: &str,
    cli: &std::path::Path,
    doc_path: &std::path::Path,
    script_path: &std::path::Path,
    out_path: &std::path::Path,
) -> anyhow::Result<()> {
    use std::process::Stdio;
    use std::sync::atomic::Ordering;

    let log_path = crate::render_proc::log_file(job_id);
    if let Some(p) = log_path.parent() {
        let _ = std::fs::create_dir_all(p);
    }
    let file = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&log_path)?;
    let err_file = file.try_clone()?;

    let mut cmd = tokio::process::Command::new(cli);
    yekitrim_core::process::hide_console_window(cmd.as_std_mut());
    cmd.arg("--project")
        .arg(doc_path)
        .arg("run")
        .arg(script_path)
        .arg("--compact")
        .stdin(Stdio::null())
        .stdout(Stdio::from(file))
        .stderr(Stdio::from(err_file));
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        cmd.as_std_mut().process_group(0);
    }
    let mut child = cmd
        .spawn()
        .map_err(|e| anyhow::anyhow!("filmcraft-cli 启动失败: {e}"))?;
    let pid = child.id().unwrap_or(0);
    if pid != 0 {
        crate::render_proc::register(job_id, pid);
    }
    jobs.log(job_id, "info", format!("filmcraft-cli 已启动（pid {pid}）")).await;
    let cancel = jobs.cancel_token(job_id).await;
    let deadline = tokio::time::Instant::now()
        + Duration::from_secs(crate::filmcraft::export::EXPORT_TIMEOUT_SECS);
    let mut cancelled = false;
    let mut timed_out = false;
    let status = loop {
        match tokio::time::timeout(Duration::from_millis(250), child.wait()).await {
            Ok(Ok(st)) => break Some(st),
            Ok(Err(e)) => {
                crate::render_proc::unregister(job_id);
                return Err(anyhow::anyhow!("等待 filmcraft-cli 失败: {e}"));
            }
            Err(_) => {
                let c = cancel
                    .as_ref()
                    .map(|f| f.load(Ordering::SeqCst))
                    .unwrap_or(false);
                if c {
                    cancelled = true;
                    crate::render_proc::kill_tree(pid);
                } else if tokio::time::Instant::now() >= deadline {
                    timed_out = true;
                    crate::render_proc::kill_tree(pid);
                }
                if cancelled || timed_out {
                    let _ = child.wait().await;
                    break None;
                }
            }
        }
    };
    crate::render_proc::unregister(job_id);
    if cancelled {
        anyhow::bail!("已取消");
    }
    if timed_out {
        anyhow::bail!(
            "filmcraft-cli 超时（{}s）",
            crate::filmcraft::export::EXPORT_TIMEOUT_SECS
        );
    }
    let status = status.expect("non-cancelled child wait returned a status");
    let log = std::fs::read_to_string(&log_path).unwrap_or_default();
    if !status.success() {
        let tail: Vec<&str> = log.lines().rev().take(8).collect();
        anyhow::bail!(
            "filmcraft-cli 退出码 {:?}\n{}",
            status.code(),
            tail.into_iter().rev().collect::<Vec<_>>().join("\n")
        );
    }
    let out = crate::filmcraft::export::parse_export_log(&log).map_err(|e| anyhow::anyhow!(e))?;
    if out.frames == 0 || out.bytes == 0 {
        anyhow::bail!("导出结果缺 frames/bytes");
    }
    let meta = std::fs::metadata(out_path)
        .map_err(|e| anyhow::anyhow!("导出报告称成功但产物不存在: {e}"))?;
    if meta.len() != out.bytes {
        anyhow::bail!("产物大小 {} 与报告 {} 不一致", meta.len(), out.bytes);
    }
    jobs.log(
        job_id,
        "info",
        format!("导出成功：{} 帧，{} 字节，encoder {}", out.frames, out.bytes, out.encoder),
    )
    .await;
    Ok(())
}

#[cfg(test)]
mod query_tests {
    #[test]
    fn parses_if_match_revision() {
        use super::parse_if_match;
        assert_eq!(parse_if_match("3"), Some(3));
        assert_eq!(parse_if_match("\"3\""), Some(3));
        assert_eq!(parse_if_match("W/\"rev-3\""), Some(3));
        assert_eq!(parse_if_match("rev-12"), Some(12));
        assert_eq!(parse_if_match("*"), None);
        assert_eq!(parse_if_match("abc"), None);
    }
}
#[cfg(test)]
mod http_tests {
    use axum::body::Body;
    use axum::http::{header, StatusCode};
    use axum::response::Response;

    use crate::api::test_support::{body_json, project_ids, test_app, TestApp};

    fn doc_bytes(name: &str) -> Vec<u8> {
        serde_json::to_vec(&serde_json::json!({
            "format": "filmcraft.project",
            "schema_version": 19,
            "project": { "name": name, "items": {} }
        }))
        .unwrap()
    }

    async fn call_with_if_match(t: &TestApp, method: &str, uri: &str, tag: Option<&str>, body: Vec<u8>) -> Response {
        let mut b = t.req(method, uri).header(header::CONTENT_TYPE, "application/json");
        if let Some(tag) = tag {
            b = b.header(header::IF_MATCH, tag);
        }
        t.call(b.body(Body::from(body)).unwrap()).await
    }

    #[tokio::test]
    async fn document_requires_auth_and_known_project() {
        let t = test_app().await;
        // 未登录 → 401（全局认证兜底）
        let res = t
            .call(
                axum::http::Request::builder()
                    .method("GET")
                    .uri("/filmcraft/document?project=1&clip=clip-01")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await;
        assert_eq!(res.status(), StatusCode::UNAUTHORIZED);
        // 已登录但未知项目 → 404（Scope / project_scope）
        let res = t
            .call(t.req("GET", "/filmcraft/document?project=999999&clip=clip-01").body(Body::empty()).unwrap())
            .await;
        assert_eq!(res.status(), StatusCode::NOT_FOUND);
    }

    #[tokio::test]
    async fn document_roundtrip_revision_and_conflict() {
        let t = test_app().await;
        let pid = project_ids(&t).await[0];
        std::fs::create_dir_all(t.root.join("output/clips/clip-01")).unwrap();
        let uri = format!("/filmcraft/document?project={pid}&clip=clip-01");

        // 还没有 document → 404
        let res = t.call(t.req("GET", &uri).body(Body::empty()).unwrap()).await;
        assert_eq!(res.status(), StatusCode::NOT_FOUND);

        let b1 = doc_bytes("v1");
        // 缺 If-Match → 428
        let res = call_with_if_match(&t, "PUT", &uri, None, b1.clone()).await;
        assert_eq!(res.status(), StatusCode::PRECONDITION_REQUIRED);

        // If-Match: 0 → 首次创建
        let res = call_with_if_match(&t, "PUT", &uri, Some("0"), b1.clone()).await;
        assert_eq!(res.status(), StatusCode::OK);
        let j = body_json(res).await;
        assert_eq!(j["revision"], 1);
        assert_eq!(j["bytes"], b1.len() as i64);

        // GET → 原字节 + ETag + revision 头
        let res = t.call(t.req("GET", &uri).body(Body::empty()).unwrap()).await;
        assert_eq!(res.status(), StatusCode::OK);
        assert_eq!(res.headers().get(header::ETAG).unwrap(), "\"rev-1\"");
        assert_eq!(res.headers().get("x-filmcraft-revision").unwrap(), "1");
        let bytes = axum::body::to_bytes(res.into_body(), 1_000_000).await.unwrap();
        assert_eq!(bytes.as_ref(), b1.as_slice());

        // If-Match: 1 → revision 2
        let b2 = doc_bytes("v2");
        let res = call_with_if_match(&t, "PUT", &uri, Some("1"), b2.clone()).await;
        assert_eq!(res.status(), StatusCode::OK);
        assert_eq!(body_json(res).await["revision"], 2);

        // stale If-Match → 409 且带 current
        let res = call_with_if_match(&t, "PUT", &uri, Some("1"), b2.clone()).await;
        assert_eq!(res.status(), StatusCode::CONFLICT);
        assert_eq!(body_json(res).await["current"], 2);

        // 非法 JSON（当前 rev=2）→ 400，且不能覆盖
        let res = call_with_if_match(&t, "PUT", &uri, Some("2"), b"not json".to_vec()).await;
        assert_eq!(res.status(), StatusCode::BAD_REQUEST);

        let res = t.call(t.req("GET", &uri).body(Body::empty()).unwrap()).await;
        assert_eq!(res.status(), StatusCode::OK);
        assert_eq!(res.headers().get("x-filmcraft-revision").unwrap(), "2");
        let bytes = axum::body::to_bytes(res.into_body(), 1_000_000).await.unwrap();
        assert_eq!(bytes.as_ref(), b2.as_slice());

        // 合法 schema 但媒体路径逃逸 → 400（validate_document_media_paths），不覆盖
        let bad_doc = serde_json::json!({
            "format": "filmcraft.project",
            "schema_version": 19,
            "project": { "items": { "8": { "kind": { "Media": { "media": { "File": { "path": "../escape.mp4" } } } } } } }
        });
        let res = call_with_if_match(&t, "PUT", &uri, Some("2"), serde_json::to_vec(&bad_doc).unwrap()).await;
        assert_eq!(res.status(), StatusCode::BAD_REQUEST);

        // 未知 clip → 404
        let res = t
            .call(t.req("GET", &format!("/filmcraft/document?project={pid}&clip=nope")).body(Body::empty()).unwrap())
            .await;
        assert_eq!(res.status(), StatusCode::NOT_FOUND);
    }


    #[tokio::test]
    async fn concurrent_puts_with_same_revision_only_one_wins() {
        let t = test_app().await;
        let pid = project_ids(&t).await[0];
        std::fs::create_dir_all(t.root.join("output/clips/clip-01")).unwrap();
        let uri = format!("/filmcraft/document?project={pid}&clip=clip-01");
        let res = call_with_if_match(&t, "PUT", &uri, Some("0"), doc_bytes("v1")).await;
        assert_eq!(res.status(), StatusCode::OK);

        let b2 = doc_bytes("v2");
        let mk = |t: &TestApp| {
            t.req("PUT", &uri)
                .header(header::IF_MATCH, "1")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(b2.clone()))
                .unwrap()
        };
        let (a, b) = tokio::join!(t.call(mk(&t)), t.call(mk(&t)));
        let ok = [a.status(), b.status()].iter().filter(|s| **s == StatusCode::OK).count();
        let conflict = [a.status(), b.status()].iter().filter(|s| **s == StatusCode::CONFLICT).count();
        assert_eq!((ok, conflict), (1, 1), "expected exactly one 200 and one 409");
        let res = t.call(t.req("GET", &uri).body(Body::empty()).unwrap()).await;
        assert_eq!(res.headers().get("x-filmcraft-revision").unwrap(), "2");
    }


    #[tokio::test]
    async fn media_endpoint_serves_only_within_document_dir() {
        let t = test_app().await;
        let pid = project_ids(&t).await[0];
        let doc_dir = t.root.join("output/clips/clip-01/filmcraft");
        std::fs::create_dir_all(doc_dir.join("media")).unwrap();
        std::fs::write(doc_dir.join("media/test.bin"), b"hello-movie").unwrap();
        std::fs::write(t.root.join("output/clips/clip-01/secret.txt"), b"SECRET").unwrap();

        let uri = format!("/filmcraft/media?project={pid}&clip=clip-01&path=media/test.bin");
        let res = t.call(t.req("GET", &uri).body(Body::empty()).unwrap()).await;
        assert_eq!(res.status(), StatusCode::OK);
        let bytes = axum::body::to_bytes(res.into_body(), 1_000_000).await.unwrap();
        assert_eq!(bytes.as_ref(), b"hello-movie");

        // 未登录 → 401
        let res = t
            .call(
                axum::http::Request::builder()
                    .method("GET")
                    .uri(&uri)
                    .body(Body::empty())
                    .unwrap(),
            )
            .await;
        assert_eq!(res.status(), StatusCode::UNAUTHORIZED);

        // 文档目录外 → 400（validate_media_path 拒 ..）
        let bad = format!("/filmcraft/media?project={pid}&clip=clip-01&path=../secret.txt");
        let res = t.call(t.req("GET", &bad).body(Body::empty()).unwrap()).await;
        assert_eq!(res.status(), StatusCode::BAD_REQUEST);

        // 不存在 → 404
        let missing = format!("/filmcraft/media?project={pid}&clip=clip-01&path=media/nope.bin");
        let res = t.call(t.req("GET", &missing).body(Body::empty()).unwrap()).await;
        assert_eq!(res.status(), StatusCode::NOT_FOUND);
    }


    #[tokio::test]
    #[ignore = "需要 FC_E2E_DOC + 真 filmcraft-cli；手动用 env 跑"]
    async fn export_end_to_end_with_real_cli() {
        let doc_src = std::path::PathBuf::from(std::env::var("FC_E2E_DOC").expect("FC_E2E_DOC"));
        let media_src = doc_src.parent().unwrap().join("test.mp4");
        assert!(doc_src.is_file(), "FC_E2E_DOC 不存在");
        let t = test_app().await;
        let pid = project_ids(&t).await[0];
        let doc_dir = t.root.join("output/clips/clip-01/filmcraft");
        std::fs::create_dir_all(&doc_dir).unwrap();
        let doc_bytes = std::fs::read(&doc_src).unwrap();
        std::fs::copy(&media_src, doc_dir.join("test.mp4")).unwrap();
        crate::filmcraft::doc::DocumentStore::new(&doc_dir).create(&doc_bytes).unwrap();

        let uri = format!("/filmcraft/export?project={pid}&clip=clip-01");
        let res = t.call(t.req("POST", &uri).body(Body::empty()).unwrap()).await;
        if res.status() != StatusCode::OK {
            let st = res.status();
            let b = axum::body::to_bytes(res.into_body(), 65536).await.unwrap();
            panic!("export POST → {st} body={}", String::from_utf8_lossy(&b));
        }
        let j = body_json(res).await;
        let id = j["id"].as_str().unwrap().to_string();
        let out_name = j["output"].as_str().unwrap().to_string();
        assert_eq!(out_name, "filmcraft.mp4");

        let mut done = false;
        for _ in 0..800 {
            tokio::time::sleep(std::time::Duration::from_millis(250)).await;
            if let Some(job) = t.state.jobs.get(&id).await {
                if job.status == "succeeded" {
                    done = true;
                    break;
                }
                if job.status == "failed" || job.status == "cancelled" {
                    panic!("export job {} → {} : {:?}", job.status, job.message, job.error);
                }
            }
        }
        assert!(done, "export job 未在 200s 内完成");
        let file = doc_dir.join(&out_name);
        let meta = std::fs::metadata(&file).expect("导出产物不存在");
        assert!(meta.len() > 0, "导出产物为空");
        eprintln!("E2E export ok: {} ({} bytes)", file.display(), meta.len());
    }


    #[tokio::test]
    async fn other_account_gets_404_on_filmcraft_document_media_and_export() {
        let t = test_app().await;
        let pid = project_ids(&t).await[0];
        let clip_dir = t.root.join("output/clips/clip-01/filmcraft");
        std::fs::create_dir_all(clip_dir.join("media")).unwrap();
        std::fs::write(clip_dir.join("media/test.bin"), b"x").unwrap();
        let doc_uri = format!("/filmcraft/document?project={pid}&clip=clip-01");
        let res = call_with_if_match(&t, "PUT", &doc_uri, Some("0"), doc_bytes("owned")).await;
        assert_eq!(res.status(), StatusCode::OK);

        let hash = yekitrim_service::auth::hash_password("pass-12345678").unwrap();
        t.auth.db().create_user("other_fc", &hash, "user", false, 0).unwrap();
        let b = t.auth.login("other_fc", "pass-12345678", None, None).unwrap();

        let res = t
            .call(t.req_as(&b.session_id, &b.csrf, "GET", &doc_uri).body(Body::empty()).unwrap())
            .await;
        assert_eq!(res.status(), StatusCode::NOT_FOUND, "other account GET document");
        let media_uri = format!("/filmcraft/media?project={pid}&clip=clip-01&path=media/test.bin");
        let res = t
            .call(t.req_as(&b.session_id, &b.csrf, "GET", &media_uri).body(Body::empty()).unwrap())
            .await;
        assert_eq!(res.status(), StatusCode::NOT_FOUND, "other account GET media");
        let export_uri = format!("/filmcraft/export?project={pid}&clip=clip-01");
        let res = t
            .call(t.req_as(&b.session_id, &b.csrf, "POST", &export_uri).body(Body::empty()).unwrap())
            .await;
        assert_eq!(res.status(), StatusCode::NOT_FOUND, "other account POST export");
    }


    #[tokio::test]
    #[ignore = "需要 FC_E2E_DOC60 + 真 filmcraft-cli；手工 env 跑"]
    async fn export_cancel_kills_child_and_reaches_cancelled() {
        let doc_src = std::path::PathBuf::from(std::env::var("FC_E2E_DOC60").expect("FC_E2E_DOC60"));
        let media_src = doc_src.parent().unwrap().join("sample60.mp4");
        assert!(doc_src.is_file(), "FC_E2E_DOC60 不存在");
        assert!(media_src.is_file(), "sample60.mp4 不存在");
        let t = test_app().await;
        let pid = project_ids(&t).await[0];
        let doc_dir = t.root.join("output/clips/clip-01/filmcraft");
        std::fs::create_dir_all(&doc_dir).unwrap();
        std::fs::copy(&media_src, doc_dir.join("sample60.mp4")).unwrap();
        let doc_bytes = std::fs::read(&doc_src).unwrap();
        crate::filmcraft::doc::DocumentStore::new(&doc_dir).create(&doc_bytes).unwrap();

        let uri = format!("/filmcraft/export?project={pid}&clip=clip-01");
        let res = t.call(t.req("POST", &uri).body(Body::empty()).unwrap()).await;
        assert_eq!(res.status(), StatusCode::OK);
        let j = body_json(res).await;
        let id = j["id"].as_str().unwrap().to_string();

        let mut running = false;
        for _ in 0..200 {
            tokio::time::sleep(std::time::Duration::from_millis(100)).await;
            if let Some(job) = t.state.jobs.get(&id).await {
                if job.status == "running" {
                    running = true;
                    break;
                }
                if job.status == "failed" || job.status == "cancelled" || job.status == "succeeded" {
                    panic!("job ended unexpectedly before cancel: {} {:?}", job.status, job.error);
                }
            }
        }
        assert!(running, "job never reached running");

        let log_path = crate::render_proc::log_file(&id);
        let mut has_log = false;
        for _ in 0..200 {
            if std::fs::metadata(&log_path).is_ok() {
                has_log = true;
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(100)).await;
        }
        assert!(has_log, "filmcraft-cli log 未出现（CLI 没启动？）");

        let cres = t
            .call(t.req("POST", &format!("/jobs/{id}/cancel")).body(Body::empty()).unwrap())
            .await;
        assert_eq!(cres.status(), StatusCode::OK, "cancel endpoint");

        let mut cancelled = false;
        for _ in 0..200 {
            tokio::time::sleep(std::time::Duration::from_millis(100)).await;
            if let Some(job) = t.state.jobs.get(&id).await {
                if job.status == "cancelled" {
                    cancelled = true;
                    break;
                }
                if job.status == "failed" || job.status == "succeeded" {
                    panic!("job ended as {} after cancel: {:?}", job.status, job.error);
                }
            }
        }
        assert!(cancelled, "job not cancelled within 20s");

        tokio::time::sleep(std::time::Duration::from_millis(500)).await;
        let out = yekitrim_core::process::cmd("tasklist")
            .args(["/FI", "IMAGENAME eq filmcraft-cli.exe"])
            .output()
            .unwrap();
        let text = String::from_utf8_lossy(&out.stdout).to_string();
        assert!(!text.contains("filmcraft-cli.exe"), "filmcraft-cli 残留进程: {text}");
    }
}