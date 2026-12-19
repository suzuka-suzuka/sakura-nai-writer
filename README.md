# Sakura Writer

一款本地保存稿件的中文小说编辑器，参照 [NovelAI Stories](https://novelai.net/stories) 的写作流程独立实现。支持小说专用 Sakura Key、NovelAI 官方 Key 和自定义 NovelAI 原生接口。静态部署即可使用，手动写作、编辑分支和本地分词都无需密钥。

![Sakura Writer 桌面写作界面](docs/workspace.png)

[手机界面](docs/mobile.png) · [设定集界面](docs/lorebook.png) · [接口、文件和脚本兼容范围](docs/compatibility.md) · [原创封面与生成提示词](docs/artwork.md)

## 在本机开始写

用 Node.js 22.18 和 npm 验证过以下命令。第一次安装依赖时需要联网。

```powershell
npm ci
npm run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

打开 [本机写作页](http://127.0.0.1:5173/)。初次使用时，书库会放入三篇中文示例，方便直接体验记忆、作者注、设定和文字冒险。可新建空白故事，也可以导入自己的文件。

1. 在左下角打开 **API 连接**。手机上先点左上角的书库按钮，或从屏幕左边缘向右滑动。
2. 展开[密钥类型](docs/key-types.png)，选择相应的连接方式。
   - **[Sakura Key](docs/sakura-key.png)** 自动填写服务地址。粘贴 `skr_` 开头的小说专用密钥。若拿到的是兑换码，请先[兑换小说密钥](https://redeem.tenshimomone.com/)。绘图密钥不能用于续写。
   - **NovelAI 官方 Key** 使用官方地址。粘贴已有的 Persistent API Token，或在 NovelAI 用户设置的 **Account → Get Persistent API Token** 获取。重新生成会使旧密钥失效。详见 [NovelAI 账户说明](https://docs.novelai.net/en/text/usersettings/account/)。
   - **自定义接口** 填写可信服务的根地址及其签发的小说 Key。支持带路径前缀的地址，例如 `https://relay.example.com/nai`。更改地址会清空输入框内的密钥。
3. 核对显示的服务地址。多数情况下可以保留默认值。需要指定协议或输入编码时，展开 **高级连接设置**。
4. 点 **测试连接** 查看[模型分组](docs/api-connection.png)。即使接口只列出 GLM-4.6 和 Xialong，你仍能选择内置的 Kayra 和 Erato。测试不会发起续写，只开放生成接口的服务可跳过测试。
5. 点 **保存连接** 后，在右侧「故事 → AI 模型」中打开[模型选择菜单](docs/model-picker.png)。点击模型，或输入模型名的前几个字母定位，用方向键浏览，按 **Enter** 确认。按 **Esc** 可取消选择。
6. 写一段开头，按 **Ctrl + Enter** 续写。

默认模型是 GLM-4.6。模型实际可用性、上下文和生成长度由所用服务及账号决定。如果服务只提供 `/ai/generate` 类接口，请把请求协议改为「NovelAI 原生生成」。如果它仅支持非流式请求，在「参数」中关闭「流式续写」。

## 写作时可以怎么用

| 目标 | 操作 |
| --- | --- |
| 管理长篇 | 使用多级书架、收藏、全文搜索、封面、简介、复制、回收站和整库备份。在编辑器中可查看统计与段落导航，按章节标题跳转。 |
| 控制下一段 | 把长期事实放进「记忆」，把近期文风或剧情方向放进「作者注」。用「高级」查看将发送的上下文、上次请求、条目位置和 Token 预算。 |
| 修改一小段 | 选中文字或悬停在段落边缘打开工具箱，改写、变换风格、扩写、精简或自行输入指令。可比较多次结果再应用。 |
| 尝试其他发展 | 用重试生成另一条分支，在「历史与分支」查看旧版本、切换路径或加书签。流式生成中按停止会保留已经收到的文字。 |
| 管理人物和世界 | 在设定集添加分类与条目。可用关键词、正则、组合条件、级联触发、分类子上下文、相对位置、临时上下文和短语偏好。 |
| 调整生成 | 在「参数」中管理预设、输出长度、采样器顺序和重复惩罚。在「高级」中编辑禁用词、停止序列、系统提示和助手预填。可选返回候选词概率，实际支持情况随模型变化。 |
| 途中换模型 | 点「AI 模型」旁的[智能保留](docs/model-strategies.png)选择切换方式。默认沿用本篇的输出长度、上下文上限、系统提示和助手预填，恢复目标模型的采样参数。GLM-4.6 和夏龙共用个人预设。 |
| 玩文字冒险 | 选择文字冒险模式，用行动、对话、正文和指令输入。试试 `l` 环顾四周、`i` 检查随身物品、`x 箱子` 查看物件。 |
| 阅读与分享 | 可用浏览器朗读或所选服务的语音接口，导出文本、Markdown、故事、场景模板和分页长图。读者点评默认关闭，开启自动点评会额外发起文本请求。 |
| 调整界面 | 桌面双侧栏、手机抽屉、专注模式、打字机滚动、正文来源着色、对话高亮、字体行距、快捷键和主题配色均可调整。 |

常用键位参考 [NovelAI 编辑器](https://docs.novelai.net/en/text/editor/)。可在「用户设置 → 快捷键」自定义，macOS 可以用 ⌘ 代替 Ctrl。

| 快捷键 | 操作 | 快捷键 | 操作 |
| --- | --- | --- | --- |
| Ctrl + Enter | 续写或发送 | Ctrl + Shift + Enter | 从光标处续写 |
| Alt + R | 重试 | Esc | 停止生成或退出当前浮层 |
| Ctrl + Z / Ctrl + Y | 撤销 / 重做 | Alt + Shift + Y | 历史与分支 |
| Alt + Q / Alt + E | 左右侧栏 | Alt + W | 专注模式 |
| Alt + L | 设定集 | Alt + K | 上下文 |
| Alt + T | 分词器 | Alt + X | 用户脚本 |
| Ctrl + F | 查找与替换 | Ctrl + S | 保存当前故事 |

## 稿件、密钥和备份

- 稿件和历史自动保存在当前站点的 IndexedDB。`localhost`、`127.0.0.1`、不同端口和不同域名分别使用各自的书库。不会自动同步到 NovelAI 账号。在多个标签页同时修改同一篇时，冲突的一份稿件会另存为「本页副本」。
- **换浏览器、端口或域名前，请先在「用户设置 → 本地数据」下载整库备份。** 恢复时从「导入文件」打开 ZIP，会创建副本，附带脚本默认停用。备份和故事文件可能包含历史分支、隐藏设定及脚本存储，请妥善保管。导出纯正文适合对外分享。
- 三种连接分别保存配置。切换类型时可找回当前弹窗里各自未保存的输入，点击「保存连接」只保存所选类型。密钥默认保留在当前标签页会话。可选在设备上记住，使用 Web Crypto 和不可导出的设备密钥加密保存。密钥不会写入稿件或备份。此机制无法防止同源恶意代码读取内容，请使用可信部署和服务。可在「API 连接」清除所有密钥。
- 生成会向所选服务发送组装后的上下文。隐藏设定仅从预览中隐去，触发时仍会发给模型。远程朗读会提交待朗读文本。打开上下文预览和切换模型均在本机分词。

## 构建与部署

```powershell
npm run bundle
```

上传 `dist/` 中的文件，或解压 `release/sakura-nai-writer-web.zip` 到静态站点。让 `index.html` 位于站点根目录或带结尾斜线的子目录。请通过 HTTPS 或本机 HTTP 访问，直接双击本地 HTML 无法加载全部资源。服务端应正确提供 JS、CSS、WebP、`.bin` 词表和 `application/wasm`，并允许同源加载 Worker。

[public/connection.config.json](public/connection.config.json) 与 Sakura NAI Web 使用相同的 `sakura.url` 字段。部署后可直接编辑 `index.html` 同目录的 `connection.config.json`，刷新页面生效，无需重新构建。**这是公开文件，只填服务地址，切勿写入密钥。** 站点应直接返回 JSON，或仅在同源地址间跳转。离线缓存不包含此文件。

书库打开时会在后台读取配置。首次使用优先选择 Sakura Key，加载期间可以写作，也可以切到官方或自定义接口。如果看到「Sakura 接口配置不可用」，检查提示里的原因，网络恢复后可点 **重新加载**，无需刷新稿件。配置恢复时会保留你已填写的其他密钥。详见[重试与配置迁移说明](docs/compatibility.md#接口选择)。

生产版首次在线加载并完成静态缓存后，可以离线打开书库、写作、查看上下文及导出文件。生成和远程语音仍需联网。更新时建议对 `sw.js` 和 `index.html` 使用再验证缓存策略，关闭旧标签页后重新打开。部署包只包含运行资源和依赖许可。

## 开发与验证

```powershell
npm run check
npm run test:dist
npm run test:e2e
```

- `check` 执行 ESLint、Node 单元测试、TypeScript 检查和生产构建。
- `test:dist` 使用上一步的 `dist/`，在 `127.0.0.1:4173/writer/` 临时启动生产预览。覆盖子目录、离线访问、编辑器、文件、脚本和接口。`test:e2e` 在开发服务执行，生产离线用例会跳过。浏览器测试默认调用已安装的 Google Chrome，可用 `WRITER_BROWSER` 指定其他 Chromium 通道。
- 测试使用合成稿件、本机 HTTP 流和模拟接口，不消耗真实订阅额度。实际账号的模型权限、上游结果与语音播放仍需在目标环境确认。
- 源码按职责分为 `src/core`、`src/files`、`src/scripts`、`src/ui`。`src/studio.ts` 协调编辑、保存与生成。开发和构建直接使用已打包词表，无需额外下载。
- 词表源自 [NovelAI/nai-js-tokenizer](https://github.com/NovelAI/nai-js-tokenizer/tree/31555452cd29f1e2a531039aeb7dc2a92319ba2d/tokenizer_files)，保留其许可。需要重建时，将该版本的 `tokenizer_files` 目录作为参数传给 `node scripts/pack-tokenizers.mjs`。其他前端依赖许可随构建输出到 `THIRD-PARTY-LICENSES.md`。
