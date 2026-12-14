# 声屿 Sonora

纯前端的近超声波聊天实验项目。所有通信使用扬声器和麦克风。Web 服务器只负责安装、资源更新和初次访问，无聊天后台、在线字体、远程依赖、WebSocket、WebRTC 或蓝牙功能。

**验证边界**　已做软件验证，未在实体 iPhone、Android 或三台手机间完成验收，未部署到你的服务器。浏览器允许使用麦克风，不代表手机的扬声器、麦克风和系统音频处理能传递 20 kHz 以上的信号。先下载到主屏幕，再按 [手机测试单](TESTING.md) 逐对测试。

## Debian 服务器上的宝塔部署

下面以独立域名、宝塔 Nginx 和已有可用 HTTPS 证书为例。带有子路径的纯静态目录也能使用，访问地址须以 / 结尾。不要用旧的全站 Service Worker 覆盖该路径。

1. 把准备用于本应用的域名解析到服务器公网地址，确认站点可通过 443 访问。若已有站点，请另建站点或独立目录，避免覆盖原文件。
2. 在宝塔「网站」添加站点，选择纯静态，不用数据库或 PHP。记下实际站点根目录，例如 /www/wwwroot/chat.example.com/。面板不同版本的选项名称可能有差别。
3. 在「文件」进入站点根目录，上传 **sonora-deploy.zip** 并解压，或直接上传仓库 dist/ 内的所有文件。确认 index.html、lab.html、sw.js、audio-worklet.js、app.webmanifest 与其他资源直接位于同一目录。若面板解压出了同名子目录，可将站点运行目录设到该层。使用源码包时，只发布 dist/ 内的文件。不要将源码、测试脚本或压缩包留在公开目录。
4. 设置默认文档 index.html，使用静态文件模式，无需反向代理或伪静态。关闭对本项目 JS 的合并、注入、重写和强缓存。不要把未找到的 JS 返回为 HTML。
5. 在站点 SSL 设置中安装域名匹配、手机信任、证书链完整的 TLS 证书，测试通过后启用强制 HTTPS。直接使用手机访问普通 HTTP 的服务器 IP 或局域网 IP，麦克风、AudioWorklet 和离线功能可能不可用。相关要求见 [MDN 麦克风](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia)、[AudioWorklet](https://developer.mozilla.org/en-US/docs/Web/API/AudioWorklet) 和 [Service Worker](https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API/Using_Service_Workers)。
6. Nginx 通常已有 JS、CSS 类型映射。请检查 .js 返回 text/javascript 或 application/javascript，.css 为 text/css，.webmanifest 为 application/manifest+json。若现有配置缺少映射或缓存过久，参考下方可选片段。不得设置禁止本域麦克风的 Permissions-Policy。用系统浏览器直接访问，不嵌入第三方页面。
7. 在手机打开 https://你的域名/ 和 https://你的域名/lab.html 。桌面查看左下角，手机展开左上角菜单，测试页查看底部。两页均应显示「离线资源已就绪」。点「开启监听」并授予权限。测试安装、断网冷启动和音频收发后再认定部署可用。

### 可选 Nginx 片段

仅限应用在域名根目录的独立站点。放在现有 server 块内，避免重复定义相同 location。保留宝塔生成的证书、验证和其他配置。子目录部署必须为每个路径加上对应前缀。保存前用宝塔检查配置语法，成功后重载。

```nginx
location = /sw.js {
    types { application/javascript js; }
    add_header Cache-Control "no-cache" always;
    try_files $uri =404;
}
location = /app.webmanifest {
    types { application/manifest+json webmanifest; }
    add_header Cache-Control "no-cache" always;
    try_files $uri =404;
}
```

可在部署后用以下命令抽查响应。把示例域名替换为自己的域名。

```sh
curl -I https://chat.example.com/
curl -I https://chat.example.com/sw.js
curl -I https://chat.example.com/audio-worklet.js
curl -I https://chat.example.com/app.webmanifest
```

### 更新与回滚

完整保留上一版静态包。每次修改 src/ 或 worker.template 后重新构建。发布时先更换其他文件，最后上传新 sw.js，避免半套资源被缓存。联网打开一次，关闭同一站点的所有标签页和主屏幕窗口，再打开查看缓存状态。回滚同样发布整套文件。不要为了更新清除站点数据，否则聊天记录和本机 ID 也会消失。更换域名、目录、浏览器或独立安装环境后，不应假设能访问原记录。

## 本地构建与运行

使用 Node.js 22.14+ 或 24，无需 npm install。进入源码根目录。

```sh
npm test
npm run build
npm start
```

访问 http://127.0.0.1:4173/ ，测试页为 http://127.0.0.1:4173/lab.html 。开发服务器只绑定回环地址，按 Ctrl+C 停止。不支持双击 HTML 文件。build.js 将 src/ 的平铺文件复制到 dist/，按内容散列生成 sw.js 版本及缓存清单；如自行删除过源文件，请使用全新的空构建目录以免残留旧文件。icons.js 可在项目根目录用 node icons.js 重新生成图标，项目已附 PNG。

可选运行 `npm run test:browser`。需要安装 Chromium 系浏览器。Windows 默认查找标准安装路径的 Chrome，其他位置可设置 CHROME 环境变量为可执行文件的绝对路径。该测试启动本地临时站点、独立浏览器配置、静音输出和合成 WAV 虚拟输入。脚本会关闭临时站点和浏览器，调试截图、合成 WAV 和临时配置留在终端打印的系统临时目录中。测试不需要实际麦克风。

## 安装与日常使用

- iPhone 用 Safari 打开 HTTPS 页面，通过共享菜单添加到主屏幕，如有「作为网页 App 打开」则启用。见 [Apple 安装说明](https://support.apple.com/zh-cn/guide/iphone/iphea86e5236/27/ios/27)。
- Android 用 Chrome 打开页面，从菜单选择安装应用或添加到主屏幕。见 [Chrome 安装说明](https://support.google.com/chrome/answer/9658361?hl=zh-Hans&co=GENIE.Platform%3DAndroid)。
- **安装后仍保持联网**，从主屏幕图标打开，确认缓存就绪，在此环境中设置昵称并允许麦克风。手机通过左上角菜单进入设置和会话。清理网站数据、无痕模式或系统回收存储可能使缓存、设备 ID 和历史消失。
- 先用声学测试页选出共同频段，双方应用相同起始频率和符号时长。切换页面、保存设置会中断收发。每台手机只开一个窗口，保持前台亮屏。返回聊天室重新点「开启监听」，这会主动发送一次发现包，收到发现请求也会自动回应。低音量开始，勿贴耳、勿戴耳机。
- 公共聊天室直接发送。侧栏点「发现」可再次广播，点设备昵称进入私聊。列表保留历史设备，「最近听到」只表示近三分钟收到过该设备的有效包。消息与设备 ID 保存在本机 IndexedDB。
- 「每片均有回执」表示每片至少有一台设备回复，回复者可能不同，不代表全员收到。「对方已确认」表示私聊目标逐片回复。回执不代表已读。中断或未确认可点消息下方状态重发。请优先发送短句。
- **没有加密或身份认证**。私聊用目标 ID 筛选，附近其他接收器仍可能解码。不要传输敏感信息。设备短码仅显示随机 ID 的末四位。

## 源码导航

| 文件 | 用途 |
| --- | --- |
| src/index.html、chat.js、style.css | 聊天、历史、通讯录和移动端抽屉 |
| src/lab.html、lab.js、lab-core.js | 频谱、单频、扫频、双向推荐、测试统计 |
| src/common.js、db.js、offline.js | 设置、IndexedDB、离线状态 |
| src/audio.js、audio-worklet.js、synth.js | 麦克风、音频上下文、采样和发射包络 |
| src/modem.js、protocol.js | 调制解调、纠错、分片、队列、ACK、退避 |
| worker.template、build.js | 缓存清单、版本管理、构建和本地开发服务 |
| tests/ | 数字链路、协议单测、浏览器虚拟麦克风验证 |

## 空中协议 v1

8-MFSK，默认 19000 Hz 起始，间隔 250 Hz，最高 20750 Hz。已保存的设置会保留。如需切换到新默认值，请在通信设置中点「恢复通信默认值」并保存。起始频率 16000–21250 Hz，受音频上下文奈奎斯特频率再减 250 Hz 限制。每个符号携带 3 个编码位，可选 8、12、16、20、24、32、40 ms，默认 12 ms，数字峰值默认 12%，硬上限 35%。每个符号两端使用升余弦包络。应用请求 48000 Hz、关闭 AGC、回声消除和降噪，实际以浏览器音轨报告为准。音频上下文可能重采样，无法由网页保证物理硬件频响。

AudioWorklet 在采样时钟上合成音频，监听时分批送出单声道 PCM。主线程以 1/4 符号步进，用加窗 Goertzel 检测 8 个载波，匹配 16 符号的同步序列并选择采样相位。若同步期间只有一个载波明显衰减，尝试依据静音槽判决该载波。CRC 不通过的消息不会显示。长帧期间使用固定符号时钟，强多径、漂移、移动或丢采样仍可能失败。

每帧由同步序列、受保护包头和可选受保护载荷组成。包头和载荷分别附加 CRC-16/CCITT-FALSE，再按字节低半字节在先做 Hamming(7,4)，每三组码字按位交织成七个符号，末组补零。包头共 18 字节，多字节字段大端序。

| 字节偏移 | 字段 |
| --- | --- |
| 0 | 高 4 位版本 1，低 4 位 CHAT=1、HELLO=2、HERE=3、ACK=4、TEST=5 |
| 1–4、5–8 | 随机源 ID、目标 ID，目标 0 为广播 |
| 9–12 | 随机消息 ID |
| 13、14、15 | 从 0 开始的片号、总片数、载荷字节数 |
| 16–17 | 包头 CRC |
| 18 起 | 最多 36 字节载荷，非空时再附 2 字节 CRC。ACK 无载荷 |

聊天先将整条消息编码为 UTF-8，再切分为最多 64 片，收齐后才解码。接收端按源 ID 和消息 ID 去重，未完成分片暂存内存，最多 128 组，30 分钟过期。完全关闭页面后未完成的接收会丢失，需发送端重发。已完成记录本地持久化。

默认半双工，发送期间不向解调器提供输入，结束后留 180 ms 保护间隔。载波连续占优、已锁定帧或本机发射时推迟发送，采用随机退避。分片使用停等确认，每片首发加最多两次重传。群聊随机选择三个应答时隙之一，听到同片 ACK 后取消未发的重复应答。多台同时抢发或隐藏终端仍可能碰撞。测试页发包不执行 ACK 和重传，便于观察原始链路。

默认每个 ACK 空中时间约 1.20 秒，「你好」单片约 1.70 秒，满 36 字节单片约 3.38 秒。总耗时另含排队、发现、回执、保护时间和可能的重传。输入区估算只计净发射时间。
