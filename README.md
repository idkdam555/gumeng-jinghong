# 故梦惊鸿 · 网页版多人实时剧本杀

基于你提供的《故梦惊鸿》完整剧本手册制作的 **6 人实时联机剧本杀**。一个房主建房，其余玩家用房间号加入，主持人(DM)按六幕流程推进，公共/私聊、搜证、投票、复盘一应俱全。AI 可担当主持人自由问答（可选）。

## 玩法

1. 一人点「创建房间」并填昵称，得到 5 位房间号。
2. 其余 5 人填昵称 + 房间号点「加入」。
3. 房主点「开始」，系统随机分配 6 个角色（林曼卿 / 陆清野 / 宋玉娇 / 沈怀瑾 / 周雪如 / 程慕远）。
4. 房主逐幕点「下一幕」推进：夜宴 → 惊变 → 搜证(上) → 搜证(下) → 圆桌 → 终章。
5. 搜证(上) 每人限搜 2 个公共点位；搜证(下) 自动下发各人专属线索。
6. 终章投票指认凶手，房主点「公布真相」播放完整复盘。

> 体验提示：建议用 6 个浏览器标签 / 6 台设备各开一个身份，最贴近线下。不足 6 人也能玩（空缺者作旁观）。

## 本地运行

```bash
cd gumeng-jinghong
npm install
npm start
# 打开 http://localhost:3000
```

冒烟测试（模拟两名客户端跑通建房→进房→开始→搜证→投票→复盘）：

```bash
npm run smoke
```

## 一键部署到公网（微信可转发链接）

本项目是「前端 + Node 后端」单体，含 WebSocket，需部署到支持 Node 的平台。以下推荐 **Koyeb**（免费、通常无需信用卡）和 **Render**（免费，但新账号需绑卡验证）。

### Koyeb（推荐 · 免绑卡）

1. 打开 https://www.koyeb.com/ 注册（可直接用 GitHub 账号登录）。
2. 创建新 App → 选择 **Deploy from GitHub** → 授权后选中 `gumeng-jinghong` 仓库。
3. 配置：
   - Builder / Runtime：自动识别为 **Node.js**
   - Start command：`npm start`
   - Plan：选 **Free**（每月 $5.50 免费额度，足够跑本服务）
   - Region：选离你最近的（如 `Singapore` 或 `Frankfurt`）
4. 点 **Deploy**，等待几分钟变成 healthy，即可获得 `https://xxx.koyeb.app/` 公网链接，转发微信即可跨设备游玩。

### Render（需信用卡验证）

> 注意：Render 目前对新账号要求先绑定信用卡（仅 1 美元临时预授权，免费计划不扣费）。如果你不想绑卡，请直接用上面的 Koyeb。

1. 把 `gumeng-jinghong` 整个文件夹推到你的 GitHub 仓库。
2. 打开 https://render.com → New → Web Service → 关联仓库。
3. 配置：
   - Build Command: `npm install`
   - Start Command: `npm start`
   - 环境变量（可选）：`PORT` 不用填（Render 自动注入）。
4. 创建后等待部署完成，点开生成的 URL 即可。

### Railway（备选）

1. https://railway.app → New Project → Deploy from GitHub repo。
2. 自动识别 Node，Start 用 `npm start`。
3. 生成的 `*.up.railway.app` 即公网链接。

> 免费套餐实例在无访问时会休眠，首次打开稍慢属正常。

## 可选：接入 AI 主持人（自由问答）

默认「问主持人」返回基于当前阶段的引导语。若想让主持人用大模型自由回答玩家提问，部署时设置环境变量：

| 变量 | 说明 | 默认 |
|------|------|------|
| `LLM_API_KEY` | 任意 OpenAI 兼容接口的密钥；不填则走脚本引导 | 无 |
| `LLM_BASE_URL` | 接口地址（如 moonshot /  deepseek / 通义等兼容端点） | `https://api.openai.com/v1/chat/completions` |
| `LLM_MODEL` | 模型名 | `gpt-4o-mini` |

主持人被设定为**投票前绝不剧透真凶与核心诡计**，仅基于剧本事实引导推理。

## 文件结构

```
gumeng-jinghong/
├── server.js          # Express + Socket.IO 实时后端
├── data/script.js     # 剧本结构化数据（角色/流程/线索/复盘）
├── public/            # 前端（index.html / style.css / app.js）
├── test/smoke.js      # 冒烟测试
├── package.json
└── README.md
```

## 说明与边界

- 剧本叙事文本均来自你提供的手册，仅做拆分排版，未改动原意。
- 真凶、诡计、情感反转等关键信息严格按手册实现；复盘台词完整保留。
- 当前版本为实时联机骨架，未做账号/持久化；房间存于内存，服务重启即清空。
- 角色秘密仅下发到对应玩家客户端，未写入前端源码。
