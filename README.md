# 微信工作台

中文 | [English](README.en.md)

[微信服务商工作区](https://gitee.com/qiuxsgit/wx-component-pro-workspace)的客户入口。成员登录后可切换工作空间，管理团队、微信账号、项目和访问密钥，办理小程序注册、授权及发布。使用 React 19、Vite 7 和 Ant Design 6，通过同源 `/api/v1` 使用服务商会话。

## 目录结构

| 入口 | 职责 |
| --- | --- |
| [src/main.tsx](src/main.tsx) 与 [src/workspace.tsx](src/workspace.tsx) | 应用启动、会话恢复和 `/tenants/:tid/*` 工作空间导航 |
| [src/pages/](src/pages/) | 登录、工作台、团队、账号、小程序、项目与访问密钥页面 |
| [src/pages/OAEntry.tsx](src/pages/OAEntry.tsx) 与 [src/lib/oaEntry.ts](src/lib/oaEntry.ts) | 处理公众号工作台入口和账号、栏目参数 |
| [src/lib/api.ts](src/lib/api.ts) 与 [src/ui.tsx](src/ui.tsx) | 服务商接口请求、品牌和公共界面组件 |
| [vite.config.ts](vite.config.ts) 与 [docker/nginx.conf.template](docker/nginx.conf.template) | 本地代理、容器反代和 SPA 路由回退 |

公众号运营从账号详情进入[公众号工作台](https://gitee.com/qiuxsgit/wx-component-pro-oa-web)。`/oa-entry` 由本仓处理，图文编辑、菜单和自动回复由公众号工作台提供。内容管理直接进入 `content/drafts`，仅支持独立域名，详见[部署说明](https://gitee.com/qiuxsgit/wx-component-pro-workspace/blob/develop/docs/oa-deployment.md)。

## 本地体验

使用 Node 24，在本目录执行 `npm ci`。在本目录的 `.env.preview.local` 设置 `CONSOLE_API_ORIGIN` 为生产工作台的 HTTPS 来源地址。在工作区根目录或本目录执行 `pnpm preview`，访问 [本地工作台](http://localhost:4173)。Vite 直接运行本地源码，支持热更新，无需构建。工作台接口与品牌配置通过同源代理访问生产服务。

**本地预览连接生产环境。** 保存会修改线上数据，推送和发布会调用关联的微信账号。仅需查看构建产物时使用 `pnpm preview:dist`。

## 本地后端开发

```bash
nvm use
npm ci
npm run dev
```

Vite 默认将 `/api/v1` 和品牌配置接口 `/api/public/v1/site` 代理至 `http://127.0.0.1:8080`，可通过 `CONSOLE_API_ORIGIN` 指定本地服务。使用工作区 Compose 时，工作台入口为 `http://localhost:8083`。真实微信授权和短信须在已配置的环境中验收。

检查命令包括 `npm run typecheck`、`npm run lint`、`npm test` 和 `npm run build`。部署可使用本仓 Dockerfile，Nginx 同源反代并支持刷新深链接，生产入口需提供 HTTPS。

## 接口文档入口

访问密钥列表和创建成功弹窗展示可复制的服务商接口地址，来自管理端「系统设置」的 `integration_origin`，不回退到工作台域名。

访问密钥页直达官网的 `/docs/api/authorizer-access-token/`。官网地址取自 `/api/public/v1/site` 返回的 `public_url`，对应管理端系统设置「官网来源」的第一项，未配置时隐藏入口。

## 许可证

[AGPL-3.0-only](LICENSE)
