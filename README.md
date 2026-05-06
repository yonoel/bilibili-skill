# bibili-skill

把 Bilibili 视频字幕或 ASR 识别结果保存为 Markdown 对话脚本的轻量 CLI。

当前支持：

- 输入 Bilibili 普通视频链接或 `b23.tv` 短链。
- 优先读取 Bilibili 字幕接口，依次尝试 `x/player/wbi/v2`、`x/player/v2`、`x/v2/dm/view`。
- 内置字幕不可用时，尝试用 `yt-dlp` 导出字幕作为 fallback。
- 视频没有字幕时，可启用火山引擎 ASR，把音频识别成对话脚本。
- 火山 ASR 默认开启 `enable_speaker_info`，返回说话人信息时会在对话脚本中标注。
- 支持 `--comment` 把用户指定评论保留到同一个 Markdown 文件。

## 环境要求

- Node.js 20+
- 不需要安装 npm 第三方依赖
- 建议安装 `yt-dlp`
  - 用于 Bilibili 字幕 fallback
  - 用于从 Bilibili 视频提取或下载音频
  - 用于 ASR `flash` 模式自动下载音频

检查环境：

```bash
npm run doctor
```

运行测试：

```bash
npm test
```

## 快速使用

保存视频字幕到 `output` 目录：

```bash
node bin/bibili-skill.js 'https://www.bilibili.com/video/BV...' --out ./output
```

也可以传 `b23.tv` 短链：

```bash
node bin/bibili-skill.js 'https://b23.tv/F9jtR3O' --out ./output
```

附加评论：

```bash
node bin/bibili-skill.js 'https://www.bilibili.com/video/BV...' \
  --out ./output \
  --comment '这条评论需要保留'
```

## Cookie

部分视频、字幕或更高清音频可能需要登录态。可以通过环境变量提供：

```bash
export SESSDATA='...'
export bili_jct='...'
export buvid3='...'
export buvid4='...'

node bin/bibili-skill.js 'https://www.bilibili.com/video/BV...' --out ./output
```

也可以直接传完整 Cookie 头：

```bash
node bin/bibili-skill.js 'https://www.bilibili.com/video/BV...' \
  --out ./output \
  --cookie 'SESSDATA=...; bili_jct=...; buvid3=...'
```

更推荐把完整 Cookie 放到本地文件，避免出现在 shell 历史里：

```bash
printf '%s\n' 'SESSDATA=...; bili_jct=...; buvid3=...' > .cookie

node bin/bibili-skill.js 'https://www.bilibili.com/video/BV...' \
  --out ./output \
  --cookie-file .cookie
```

## ASR 使用方式

如果视频没有可用字幕，可以启用火山引擎 ASR：

```bash
node bin/bibili-skill.js 'https://www.bilibili.com/video/BV...' \
  --out ./output \
  --cookie-file .cookie \
  --asr
```

ASR fallback 顺序是：

1. 先尝试 `yt-dlp` 导出字幕。
2. 如果字幕 fallback 也失败，并且已启用或已配置 ASR 密钥，再调用火山引擎 ASR。
3. 对 Bilibili 视频页 URL，默认会本地下载音频到临时目录，提交给火山识别，拿到结果或失败后自动删除本地临时文件。

## 火山引擎密钥

密钥读取优先级：

```text
命令行参数 > 环境变量 > 项目根目录 .env > 项目根目录 task2.md
```

新版控制台的单 key 鉴权推荐配置：

```bash
export VOLCENGINE_ASR_API_KEY='...'
```

旧版双 header 鉴权也支持：

```bash
export VOLCENGINE_ASR_APP_KEY='...'
export VOLCENGINE_ASR_ACCESS_KEY='...'
```

`.env` 示例：

```bash
VOLCENGINE_ASR_API_KEY='...'
VOLCENGINE_ASR_APP_KEY='...'
VOLCENGINE_ASR_ACCESS_KEY='...'
VOLCENGINE_ASR_ENDPOINT='https://openspeech.bytedance.com/api/v3/auc/bigmodel'
```

命令行传密钥：

```bash
node bin/bibili-skill.js 'https://www.bilibili.com/video/BV...' \
  --out ./output \
  --asr \
  --asr-api-key '...'
```

旧版双 key：

```bash
node bin/bibili-skill.js 'https://www.bilibili.com/video/BV...' \
  --out ./output \
  --asr \
  --asr-app-key '...' \
  --asr-access-key '...'
```

如果 `task2.md` 中包含 `X-Api-Key`，或包含新版控制台导出的 `X-Api-App-Key: api-key-...` 与 `X-Api-Access-Key`，程序会自动识别为新版 `X-Api-Key` 鉴权。

## ASR 模式

默认策略：

- Bilibili 视频页 URL：默认本地下载音频，走 `flash`/base64 提交，完成后清理临时文件。
- 显式传 `--asr-audio-url`：默认走 `standard`，把公网音频 URL 提交给火山，由火山服务端拉取音频。
- 显式传 `--asr-audio-file`：默认走 `flash`，读取本地音频文件后提交。

处理 Bilibili 长视频时，推荐直接这样跑：

```bash
node bin/bibili-skill.js 'https://www.bilibili.com/video/BV...' \
  --out ./output \
  --cookie-file .cookie \
  --asr
```

火山 ASR 请求默认包含说话人分离相关参数：

```json
{
  "show_utterances": true,
  "enable_speaker_info": true,
  "ssd_version": "200"
}
```

也可以手动说明内容类型和说话人数：

```bash
# 单人解说：关闭说话人分离，仍保留 utterances
node bin/bibili-skill.js 'https://www.bilibili.com/video/BV...' \
  --out ./output \
  --asr \
  --asr-content-type narration \
  --asr-speakers single

# 多人访谈：开启说话人分离
node bin/bibili-skill.js 'https://www.bilibili.com/video/BV...' \
  --out ./output \
  --asr \
  --asr-content-type interview \
  --asr-speakers multiple
```

映射规则：

- `--asr-speakers multiple` 或 `--asr-content-type interview`：`enable_speaker_info: true`，并设置 `ssd_version: "200"`。
- `--asr-speakers single` 或 `--asr-content-type narration`：`enable_speaker_info: false`。
- 如果同时传两者，`--asr-speakers` 优先级更高。

如果你已经有稳定公网音频地址，可以传 `--asr-audio-url`，让火山服务端拉取：

```bash
node bin/bibili-skill.js 'https://www.bilibili.com/video/BV...' \
  --out ./output \
  --asr \
  --asr-audio-url 'https://example.com/audio.m4a'
```

如果你已经有本地音频文件，可以传 `--asr-audio-file`，本地音频文件会转成 base64 直接提交：

```bash
node bin/bibili-skill.js 'https://www.bilibili.com/video/BV...' \
  --out ./output \
  --asr \
  --asr-audio-file './audio.m4a'
```

也可以显式指定 `flash` 模式：

```bash
node bin/bibili-skill.js 'https://www.bilibili.com/video/BV...' \
  --out ./output \
  --cookie-file .cookie \
  --asr \
  --asr-mode flash
```

自定义火山网关、资源 ID、轮询次数和轮询间隔：

```bash
node bin/bibili-skill.js 'https://www.bilibili.com/video/BV...' \
  --out ./output \
  --asr \
  --asr-endpoint 'https://openspeech.bytedance.com/api/v3/auc/bigmodel' \
  --asr-resource-id 'volc.bigasr.auc' \
  --asr-max-attempts 120 \
  --asr-poll-interval-ms 5000
```

## ASR 验证

独立验证火山密钥、音频输入和返回结构：

```bash
npm run verify:asr -- --audio-url 'https://example.com/audio.m4a' --format m4a
```

验证 Bilibili 视频页 URL 时，verifier 会先用 `yt-dlp` 下载音频，再走 `flash`/base64 识别，避免火山服务端直接拉取 Bilibili 临时音频链接失败：

```bash
npm run verify:asr -- --audio-url 'https://www.bilibili.com/video/BV...' --format m4a
```

验证本地音频文件：

```bash
npm run verify:asr -- --audio-file './audio.m4a' --mode flash --format m4a
```

验证 ASR 参数映射：

```bash
npm run verify:asr -- --audio-url 'https://www.bilibili.com/video/BV...' --content-type interview --speakers multiple
```

如果必须走 `HTTP_PROXY` / `HTTPS_PROXY`，Node 运行时需要显式启用环境代理：

```bash
NODE_OPTIONS=--use-env-proxy npm run verify:asr -- --audio-url 'https://example.com/audio.m4a' --format m4a
NODE_OPTIONS=--use-env-proxy npm run verify:e2e -- 'https://b23.tv/F9jtR3O' output --asr --asr-mode flash
```

## 端到端验证

验证普通字幕链路：

```bash
npm run verify:e2e -- 'https://b23.tv/F9jtR3O' output
```

验证 ASR 链路。对 Bilibili 视频，默认会本地下载音频、提交火山、最后清理临时文件：

```bash
npm run verify:e2e -- 'https://b23.tv/F9jtR3O' output --asr
```

## 输出格式

输出文件名：

```text
<BVID>-<slug-title>.md
```

输出内容示例：

```markdown
---
title: "视频标题"
source: "https://www.bilibili.com/video/BV..."
bvid: "BV..."
cid: "..."
transcript_source: "bilibili-api"
create_date: "2026-05-06"
update_date: "2026-05-06"
---

# 视频标题

Source: https://www.bilibili.com/video/BV...
BVID: BV...
CID: ...

## Dialogue Script

[00:00:00] 第一行字幕
[00:00:02] 第二行字幕
[00:00:05] Speaker 1: 如果火山返回说话人信息，会这样标注

## Selected Comments

- 这条评论需要保留
```

如果 `cid` 与 `transcript_source` 相同，输出会省略 `cid`，只保留 `transcript_source`。

`transcript_source` 可能是：

- `bilibili-api`：来自 Bilibili 字幕接口。
- `yt-dlp`：来自 `yt-dlp` 导出的字幕。
- `volcengine-asr`：来自火山引擎 ASR。

## 常见问题

`missing Volcengine ASR credentials`

没有找到火山 ASR 密钥。配置 `VOLCENGINE_ASR_API_KEY`，或传 `--asr-api-key`。

`Volcengine ASR submit failed with code 45000010: Unauthorized`

通常是鉴权 header 与密钥类型不匹配。新版控制台优先使用 `VOLCENGINE_ASR_API_KEY` 或 `--asr-api-key`。

`Volcengine ASR query failed with code 45000006`

submit 已成功，但识别任务失败。常见原因是火山服务端无法拉取音频 URL。对 Bilibili 视频，当前默认会本地下载音频后提交；如果你显式传了 `--asr-audio-url`，请确认该 URL 是火山服务端可访问的稳定公网地址。

`yt-dlp audio download failed`

本机 `yt-dlp` 未安装、版本过旧、视频需要 Cookie，或当前网络无法访问 Bilibili。先运行 `npm run doctor`，必要时传 `--cookie-file .cookie`。

## 当前限制

- 标准 ASR 模式要求火山服务端能访问音频 URL。
- Bilibili 默认 ASR 路径会下载音频到本地临时目录，并在识别结束或失败后删除临时文件。
- `flash` 模式会把音频读入内存后提交，长视频可能受本机内存和火山接口文件大小限制影响。
- 项目没有内置对象存储上传；如果要走标准 ASR 且火山无法拉取原始音频 URL，需要自行提供公网可访问的音频地址。
