# 思途 · 习思想刷题

一个只给自己用的「习近平新时代中国特色社会主义思想概论」刷题 App。装到手机主屏幕后可以像普通 App 一样打开，第一次在线加载后支持离线刷题；学习记录只保存在本机，不上传服务器。

- 线上地址：https://qier124.github.io/xisixiang-app/
- 源码仓库：https://github.com/QIER124/xisixiang-app

## 它是什么

| 你想做的事 | 实现 |
| --- | --- |
| 手机刷题，像 App | 可安装 PWA；五个标签：首页 / 题库 / 错题 / 统计 / 我的 |
| 按章节、题型刷 | 17 个章节筛选；单选、多选、判断、简答/论述四类；顺序或随机 20 题 |
| 多选专项 | 全部多选单独抽出来，共 147 题；错选会标出漏选/多选 |
| 错题本 | 答错自动收进；连续答对 2 次自动移出；也能手动移除 |
| 收藏 | 刷题页右上角星标；错题页可切到收藏 |
| 简答/论述 | 看答案后按要点、记忆钩子、高亮关键词自评「记住了 / 没记住」 |
| 统计 | 已做、正确率、错题、连续天数、14 天柱状图、章节进度、题型正确率 |
| 考前速记 | 11 组数字清单、3 类多选陷阱、5 条考场提醒 |
| 数据在手 | 学习记录导出/导入 JSON；本地存储；不登录、不上传 |
| 离线 | Service Worker 预缓存页面与题库；断网仍可刷 |

## 题库

最终题库 488 题：单选 240、多选 147、判断 66、简答/论述 35。

- 以用户提供的 习思想刷题_v5(2).html 中的 425 题为富字段主干（解析、简答要点、记忆钩子、关键词等）。
- 以《习思想_题库合集_全17章.txt》《习思想_多选专项.txt》补回 v5 漏收的题，共新增 63 题：第九章 +27、第十五章 +27、第十章 +3 判断、第十六章 +5 判断、第四章 +1 多选。
- 源文件开头写「约 473 题」，与 v5 的 425 题、源文件实际清点出的 488 题存在口径差异；逐章对账见 reports/bank-report.md。
- 源文件把第三、十七章合在一起，暂按「第三章 + 第十七章」一个合并章展示，不强行拆题。
- 新增题的解析只由正确选项文本拼成，不编造内容；原 v5 解析保持不变。
- 新题 ID 由「章节 + 题型 + 规范化题干」哈希生成；后续增删题不会改变已有题目的 ID。

题库为静态文件 data/bank.json，浏览器通过 fetch 读取；Service Worker 缓存。

## 使用

打开线上地址，按系统操作：

- iPhone / iPad：用 Safari 打开 -> 分享 -> 添加到主屏幕。
- 安卓：用 Chrome 或 Edge 打开 -> 右上角菜单 -> 安装应用 / 添加到主屏幕。
- 微信里打开的：先点右上角「…」选择「在浏览器打开」，再按上面操作。

安装后第一次在线打开等页面和题库加载完，之后断网也能使用。

## 本地运行与检查

项目不需要打包，没有第三方依赖，直接用 Node 启动静态服务器：

    npm start

然后打开 http://127.0.0.1:8765/ 。

检查命令：

    npm run check:bank
    npm test
    npm run check:layout
    npm run smoke

- check:bank：题库 schema、答案范围、重复题、章节完整性。
- test：判分、错题连对移出、连续天数、统计、筛选、会话、导入校验。
- check:layout：无头 Edge 在 390×844 / 360×800 下检查横向溢出、底栏遮挡、刷题页/简答页布局。
- smoke：真实浏览器主链路，含单选/多选/判断/简答、错题、收藏、统计、必背、深色模式、返回、Service Worker 与离线重载。

浏览器检查需要本机 Edge；在受限沙箱里启动浏览器需要更高权限。

## 目录

    index.html             页面骨架与五标签底栏
    manifest.webmanifest   PWA 清单
    sw.js                  Service Worker（版本 situ-vX.Y.Z）
    assets/app.js          界面与交互
    assets/app.css         样式（浅色/深色）
    assets/core/logic.js   纯逻辑（可在 Node 单测）
    assets/core/store.js   localStorage 读写
    data/bank.json         题库（488 题）
    data/recite.json       必背速记内容
    icons/                 安装图标
    tools/                 构建、测试、本地服务器、发布脚本
    reports/               题库构建报告与审计 JSON

## 重新生成题库

需要原始的 v5 HTML、题库合集 TXT、多选专项 TXT。默认读取本机微信文件目录；可用环境变量覆盖：

    XSX_V5=... XSX_BANK=... XSX_MULTI=... node tools/build-bank.mjs

会重写 data/bank.json、reports/bank-report.md、reports/bank-audit.json。

## 发布到 GitHub Pages

仓库：git@github.com:QIER124/xisixiang-app.git，发布分支 main 与 gh-pages 保持同一份静态文件。

首次或后续发布：

    powershell -NoProfile -ExecutionPolicy Bypass -File tools/deploy.ps1

脚本会自动把 sw.js 的 situ-v 版本补丁号 +1、提交、推送 main 和 gh-pages，然后提示线上地址。本机的 SSH 密钥与 known_hosts 在 E:/AI/keys 下，仅配置到当前仓库的 core.sshCommand，不会打印私钥。

GitHub Pages 的 Source 选 gh-pages；如果 Pages 没自动开启，到仓库 Settings → Pages 手动开启。改名或改主题色后建议发一次新版本，避免手机继续吃旧缓存。

## 数据与隐私

- 学习记录键：localStorage 的 situ.v1。
- 导出的 JSON 包含历史、错题、收藏、每日统计、设置和未完成会话。
- 导入会先校验版本和结构，再二次确认替换；清空学习记录保留收藏与设置。
- 本 App 与词途同在一个 GitHub Pages 域名下；它的 Service Worker 只清理 situ- 前缀缓存，不碰词途的 citu-。

## 说明

题目与解析来自用户提供的课程资料，仅供个人复习参考；第 9、15 章已按源文件补齐。答案以老师和教材为准。