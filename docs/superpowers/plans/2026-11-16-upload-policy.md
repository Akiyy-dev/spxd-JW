# 全站上传设置实现计划

> **For agentic workers:** Use superpowers:subagent-driven-development to implement the independent tasks below.

**Goal:** 开放默认 1 GiB 视频上传，提供 Admin 独占全站设置，并修复取消文件选择关闭编辑页。

**Architecture:** 前后端共享受支持格式、策略类型与校验规则。SQLite settings 保存带版本策略；服务器负责授权与最终校验，客户端展示实时限制。

**Tech Stack:** React、TypeScript、Fastify、SQLite、腾讯云 COS；沿用现有组件与 CSS。

**Spec:** `docs/superpowers/specs/2026-11-16-upload-policy.md`

## Global Constraints

- 仅 `super_admin` 读写后台；全站一致；视频 1024 MiB，普通文件 20 MiB，附件数 5 默认。
- 不改动真实数据库和凭据，不新增支付或外部预览服务，不取消原业务授权。
- 历史附件保留；各上传阶段使用当前策略；头像和班级照片继续图片专用。

## Review Focus

- 上传中切换权限或禁用格式必须阻止确认/新绑定。
- 降低数量后不能阻止仅保留或移除历史附件。
- 多个提交文件字段必须合计计数。
- 原图允许但裁剪输出格式被禁用时不能默默上传失败。
- 文件选择取消与对话框本身 Escape 必须区别处理。

## Tasks

- [x] 共享策略与后端：新增 `shared/upload-policy.ts`、`server/upload-policy.ts`，接入 app/files/tasks/catalog/finance；先添加失败用例，再实现策略、视频校验和动态数量。
- [x] 前端：新增后台页面与导航，统一上传和头像读取策略；保留冲突草稿、成功/失败反馈，检查桌面和移动端布局。
- [x] 弹窗：针对冒泡 cancel 编写回归测试，修复共用 Modal；浏览器派发相同冒泡事件验证内容保留，真实 Escape 正常关闭。自动化工具拦截原生选择器，系统取消按钮人工补验限制见验收记录。
- [x] 集成：246 项测试与生产构建通过，独立代码复核完成，README/API/验收记录已更新；按既有授权提交并推送仓库。
