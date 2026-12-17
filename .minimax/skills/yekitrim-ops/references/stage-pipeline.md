# 阶段二 · 管线：转写 → 检测 → 剪切（+ LLM 订正）

> 本文对应权威源：`crates/yekitrim-core/src/pipeline/stage.rs`、`crates/yekitrim-cli/src/cli.rs`（`extract`/`transcribe`/`correct`/`detect`/`cut`/`process` 分支）与 `crates/yekitrim-server/src/api/project_data/events.rs`。
> **命令面或路由变更后必须回来核本文**（本 skill 未配机器门禁，见 SKILL.md 的「本 skill 的漂移风险」一节）。

本阶段产出：**`output/events.json`**（检测到的事件）+ **`output/clips/`**（切好的片段）。

---

## 一、状态机（硬约束）

四个阶段编号固定：

| 编号 | 阶段 | 阶段名 |
|---|---|---|
| 1 | 抽音频 | `AudioExtractor` |
| 2 | 语音转文字 | `Transcriber` |
| 3 | 事件检测 | `EventDetector` |
| 4 | 剪切 | `Cutter` |

**规则**：跑第 N 级要求 `current_stage >= N-1`。
- `stage > current + 1` → **拒绝**（不能跳过中间阶段）。
- `stage <= current` → 可重跑。

`current_stage` 不持久化，从输出文件存在性推导（表见 `references/stage-prepare.md`）。

⚠️ **`correct`（LLM 订正）没有状态机门槛**，可以独立运行。

⚠️ **外部输入能抬高状态机底线**（`ctx_stage_floor`）：用 `-t` / `-e` 显式喂进来的转写稿或 events 文件，会把底线抬到对应阶段 —— 所以「只有外部字幕、直接跑 `detect`」是合法的，**不会**被状态机拒。

⚠️ **每级开工前有磁盘预检**：输出盘可用空间必须 ≥ `[cutting] min_free_gb`（默认 **2 GB**，`0` = 关闭）。不达标就**整个阶段停下**（不是切一半写穿盘）。批量调用方能把这个错误识别出来停整批。

---

## 二、逐级操作

### Stage 1 · 抽音频

```bash
yekitrim extract [-i <input>] [-o <output>]
```

- 输出 `<output>/video.wav`（16 kHz mono），并把 `audio_file` 写回 `yekitrim.toml`。
- `-i` 默认取 `yekitrim.toml` 的 `input_file`。

HTTP：`POST /api/project-data/pipeline?project=<id>` body `{"stage":"extract"}`

### Stage 2 · 语音转文字

```bash
yekitrim transcribe [-i <input>] [-o <output>]
```

- 输出 `<output>/video.srt`（**UTF-8 带 BOM**）与 `<output>/transcript.json`，把 `transcript_file` 写回配置。
- 并行：CPU 核数 / 4（上限 4），每 chunk 的 ONNX intra-op threads = 2。
- 程序配置 `[asr]` 可调：`num_workers`（`0`=auto）、`chunk_duration`（默认 60 s）、`chunk_overlap`（默认 10 s）、`segment_gap`（默认 1 s）、`language`（默认 `"zh"`）。

HTTP：`{"stage":"transcribe"}`

⚠️ **HTTP 侧转写有额外限制**：该 ASR 模式已出过产物就不再提供重跑入口（回 **409**，文案是"该工程的转写已完成，不能再重跑；要换字幕请用素材列表里的那份"）。**CLI 没有这个限制** —— CLI 是转写中途崩掉、只留了半份产物时的逃生口。

### Stage 2.5 · LLM 订正（可选，但通常该做）

```bash
yekitrim correct [-t <transcript>]
```

- 自动发现优先级：`-t` > `yekitrim.toml` 的 `transcript_file` > `<output>/transcript.json`。
- 输出 `<output>/video_llm.srt`，并把 `transcript_file` 改指向这份订正稿。
- 需要 `<data>/users/<uid>/llm.toml` 已配 API key。

HTTP：`POST /api/project-data/correct?project=<id>`

⚠️ 订正稿是**普通条目**，不占 ASR 槽。

### Stage 3 · 事件检测

```bash
yekitrim detect [-t <transcript>]
```

- 自动发现：`-t` > `transcript_file` > `<output>/transcript.json` > `<output>/video.srt`。
- 输出 `<output>/events.json`（EventStore 格式），写入 `events_file`。
- 传播潜力：按「标题 + 概括」让 LLM 打分（预测点击率 / 有趣程度 / 爆点强度），与弹幕 / 字幕热度按 `detection.llm_score_weight` 加权，输出 `popularity`（0~1）+ `rank`。无弹幕时基础热度只用字幕密度。

HTTP：`{"stage":"detect"}`

⚠️⚠️ **没有 LLM key 时，`detect` 不报错，而是降级成「单个默认事件覆盖整段视频」。**
这是本阶段最危险的坑：命令成功退出、`events.json` 正常写出，但产物毫无价值。**每次 detect 后都要检查 `events.json` 里的事件条数**——只有 1 条且时长覆盖整段视频，就是降级了。补救：配好 `llm.toml` 后**用单级 `detect` 重跑**（别用 `process`，它会跳过）。

### Stage 4 · 剪切

```bash
yekitrim cut [-i <input>] [-e <events>] [-o <output>]
```

- 事件自动发现：`-e` > `events_file` > `<output>/events.json`。
- 编码器自动检测顺序：`h264_nvenc` → `h264_qsv` → `h264_amf` → `libx264`。
- 字幕从原始 SRT 裁剪时间范围并偏移到 clip 起始时间。

HTTP：`{"stage":"cut"}`

**产物布局**：

```
<output>/
├── publish_config.json   # 发布索引（**在 output 根，不在 clips/ 里**）
└── clips/
    ├── index.json         # 片段索引（缓存）
    ├── clips_order.txt    # 按弹幕热度降序
    └── clip-01/
        ├── clip.mp4       # 片段视频
        ├── clip.srt       # 裁剪后的字幕（时间已偏移）
        ├── clip.dm.srt    # 弹幕字幕（有弹幕时才有）
        └── clip.json      # 片段元数据
```

⚠️ **`publish_config.json` 在 `output/` 根**（`cutting/mod.rs`），不在 `clips/` 下 —— `docs/cli-reference.md` 的目录树把它画在 `clips/` 里，**以代码为准**。

⚠️ **目录名不保证是 `clip-NN`**（新片段用标题 slug）。排序优先按 `clip.json` 的 `rank`，没有 rank 的老数据再试 `clip-NN`，最后按目录名兜底。**按目录名解析序号会错**。

⚠️ **剪切的收尾动作包含精修 init**：单条剪切与一键全切跑完都会调 `init_polish_for_events`（顺手预热响度曲线到 `<片段>/data/loudness.json`）。所以**切完就有 `polish.toml`**，不必再单独 `polish init`。

⚠️ **增量剪切会合并旧索引**（`PublishConfig::merge_from_disk`），不会把别的片段从发布索引里洗掉。

---

## 三、`process`（补齐模式）

```bash
yekitrim process [-i <input>] [-o <output>] [--dry-run]
```

- ⚠️ **没有 `--stages` 参数**（旧文档写过，clap 里不存在）。真实参数只有 `-i` / `-o` / `--dry-run`。
- `--dry-run` = 只跑到 EventDetector（Stage 3）为止，不剪切。
- 流程（每步都是"如未完成"）：① 抽音频 → ② 转写 → ③ **LLM 订正**（`asr.llm_correct = true` 且配了 LLM key、且事件尚未检测）→ ④ 检测 → ⑤ 剪切（`--dry-run` 跳过）。
- ⚠️ `-c` 指错文件会**在这一步就失败**（预检），不会静默落到全局默认值上继续跑。

⚠️⚠️ **`process` 只补齐未完成的阶段，不是"从头重跑"。**
改了 prompt / 模型 / 想换 ASR 模式重跑，**必须用单级命令**（`transcribe` / `detect` / `cut`）。用 `process` 重跑是**静默无效**的 —— 它会跳过已有产物的阶段。

HTTP 对应：`POST /api/project-data/pipeline?project=<id>` body `{"stages":["extract","transcribe","detect","cut"], "dry_run": false}`。
⚠️ HTTP 侧多一个 `resume` 字段：默认 `true`（断点续传），传 `"restart"` 才强制从头。

---

## 四、取消语义

⚠️ **取消 ≠ 立刻停。** 取消只在**批次 / 窗口边界**真正生效：

- **CLI**：靠 `ProgressReporter::cancelled()`，阶段边界由 `PipelineRunner` 查。
- **Web**：靠 `JobManager::cancel_token` 供给的 `AtomicBool`。批量 LLM 调用要把探针交给 `llm::Agent::with_cancel(probe)`（派发每个窗口前 + 每收一个窗口后查）。

所以：点了取消，任务状态会变成 `cancelled`，但**当前那一个 ffmpeg / LLM 批次可能还在跑完**。不要在取消后立刻重跑同一级 —— 那会撞上资源键排队，或撞上"已取消但协程没退出"仍占资源的窗口。

**别只查一次就当取消成功。**

---

## 五、常见坑

| 症状 | 原因 | 处置 |
|---|---|---|
| 跑第 3 级被拒 | `current_stage` 不够 | 先补 Stage 2 |
| `process` 跑完什么都没变 | 已有产物的阶段被跳过 | 改用单级命令 |
| `detect` 只有 1 个事件 | **无 LLM key ⇒ 降级** | 配 `llm.toml` 后单级 `detect` 重跑 |
| HTTP 转写回 409 | 该 ASR 模式已出过产物 | 换素材清单里那份；或走 CLI（逃生口） |
| `cut` 找不到事件 | `events.json` 不在预期位置 | 用 `-e` 显式指 |
| 取消后重跑卡住 | 上一个任务的协程还没退出 | 等资源释放再试 |
| 片段目录不是 `clip-NN` | 新片段用标题 slug | 按 `clip.json` 的 `rank` 或按接口返回的 `name` 取 |
