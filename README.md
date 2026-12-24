# 南京林业大学科研导师硬指标筛查器

面向**保研选导师**场景：从南京林业大学教师主页（teacher.njfu.edu.cn）抓取全校教师数据，
自动提取「可量化、可核验」的科研硬指标，排序筛选出值得联系的导师。

本目录是独立项目，与南信大版本（`../nuist-advisor-finder`）互不干扰。

## 数据来源与抓取方式

- 名录：`POST https://teacher.njfu.edu.cn/_wp3services/generalQuery?queryObj=teacherHome`
  （苏迪平台检索接口），全校约 **2539** 位教师，字段含姓名、职称、单位、院系、访问量、主页地址
- 详情：逐人抓教师主页 HTML，解析
  - **导师资格**：页面 `news_text p1`，取值如 `学博导师`、`专硕导师`、`学硕导师、专硕导师`、`无` 等
  - **招生专业**：`zyinfo` 列表，如 `055101 英语笔译`
  - 个人简介 / 研究方向 / 教学情况 / 科研项目 / 研究成果（发表论文等）/ 获奖情况
  - 邮箱、所在单位

### 导师资格判定规则

| 字段 | 规则 |
|---|---|
| 博士生导师 `isDoctor` | 导师资格含 `学博导师` 或 `专博导师`（含兼职/一次学博招生资格） |
| 硕士生导师 `isMaster` | 导师资格含 `学硕导师` 或 `专硕导师` |
| 明确招生 `hasQuota` | 页面列出招生专业，或具备导师资格 |

## 本地预览

```bash
cd njfu-advisor-finder
node src/server.js --port=5173
# 浏览器打开 http://127.0.0.1:5173
```

项目已附带全校数据（`public/data/teachers.json`），启动即可用。

也可以直接静态托管 `public/` 目录（无需 Node 服务）：
```bash
cd public && python -m http.server 8080
```

## 数据更新

```bash
# 全量重抓（约 1 分钟，并发 10）→ 校验 → 生成 meta → 生成 slim/details
node src/scrape.js --detail
node scripts/verify-data.js
node scripts/write-meta.js
node scripts/build-slim.js
```

非交互可一条：`npm run update`

**推荐在本机（国内网络）更新**：抓取完成后 `git push`，GitHub Actions 的 `deploy-pages.yml` 会自动把 `public/` 部署到 Cloudflare Pages。

> 关于自动抓取：GitHub 托管 runner 在境外，访问 teacher.njfu.edu.cn 可能超时（实测 ETIMEDOUT）。
> `update-data.yml` 每天定时任务里带连通性预检，**连不上时会跳过并保留现有数据，不会破坏线上**。
> 所以数据更新以本机 `npm run update && git push` 为准。

## 硬指标评分（满分 100）

| 维度 | 满分 | 计算方式 |
|---|---|---|
| 科研项目 | 35 | 最高层级 × 2.2 + 国家级数量 × 1.6（上限 5）+ 主持加成 + 项目总量 |
| 论文质量 | 25 | 最高层级 × 3.4 + 高水平论文数 × 1.1（上限 8）+ 论文总数 |
| 招生信号 | 20 | 有招生专业 / 导师资格 +12，名额明确额外加分 |
| 导师身份 | 12 | 博导 +7 / 硕导 +4.5，叠加职称分 |
| 团队影响 | 8 | 学生数 + 人才称号 + 主页访问量（对数） |

### 项目层级（level 1–10）

| level | 层级 |
|---|---|
| 10 | 国家重点研发计划 |
| 9 | 国家自然科学基金重大项目 |
| 8 | 国家自然科学基金重点项目 |
| 7 | 国家自然科学基金面上项目 |
| 6 | 国家自然科学基金青年/优青 |
| 5 | 国家自然科学基金联合/区域/重点支持 |
| 4 | 国家级其它（国家社科基金/863/973/杰青等） |
| 3 | 省部级重点项目 |
| 2 | 省部级一般项目（省自然科学基金/省高校自然科学基金/教育厅等） |
| 1 | 厅局级/校级/横向 |

### 论文层级（tier 1–5）

- **5** 顶刊/顶会：Nature/Science/Cell 及其子刊、PNAS、Angew Chem、Advanced Materials 等
- **4** 一区：Bioresource Technology、Forest Ecology and Management、Tree Physiology、Carbohydrate Polymers、Industrial Crops and Products、Chemical Engineering Journal 等
- **3** 二区：Science of the Total Environment、Cellulose、Wood Science and Technology、Fuel、Plant Cell Reports 等
- **2** 中文核心：林业科学、南京林业大学学报、生态学报、化工学报、中国造纸等
- **1** 一般期刊/会议

> 论文层级为按刊名/正文关键词的合理推断，最终以学校/学院认定为准。

## 文件结构

```
njfu-advisor-finder/
├── .github/workflows/update-data.yml  每天自动重抓 + 校验 + 提交
├── scripts/
│   ├── verify-data.js  抓取完整性校验
│   ├── write-meta.js   生成 meta.json
│   └── build-slim.js   生成 slim/details
├── src/
│   ├── fetcher.js      列表接口 + 主页解析
│   ├── scoring.js      硬指标判定与评分引擎
│   ├── scrape.js       抓取主程序
│   └── server.js       本地预览服务
└── public/             ← 静态站点根目录，可直接部署到 Cloudflare Pages
    ├── index.html
    ├── styles.css
    ├── app.js
    ├── config.js
    ├── _headers
    └── data/
        ├── teachers.json       完整数据（约 21MB）
        ├── teachers.slim.json  首屏精简数据
        ├── details.json        按需加载的详情
        └── meta.json           轻量元信息
```

## 在线部署（Cloudflare Pages）

1. Cloudflare Dashboard → Workers & Pages → Create → Pages → Connect to Git（或直接上传）
2. 选择本仓库，**Build output directory** 填 `public`
3. 部署后得到 `https://<项目名>.pages.dev`

也可以命令行直接上传：
```bash
npx wrangler pages deploy public --project-name=njfu-advisor
```
