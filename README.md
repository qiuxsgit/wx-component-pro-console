# 微信工作台

微信授权账号和工作空间的桌面管理入口。应用以 React、Vite 和 Ant Design 构建，通过同源 `/api/v1` 使用服务端会话。

## 本地体验

在本目录的 `.env.preview.local` 设置 `CONSOLE_API_ORIGIN` 为测试工作台的 HTTPS 来源地址。安装依赖后，在工作区根目录或本目录执行 `pnpm preview`，访问 [本地工作台](http://localhost:4173)。Vite 直接运行本地源码，支持热更新，无需构建。工作台接口与品牌配置通过同源代理访问 测试服务器。

首次访问请在 localhost 登录测试账号。保存会写入测试环境，推送和发布会调用关联的微信账号。仅需查看构建产物时使用 `pnpm preview:dist`。

## 本地后端开发

```bash
nvm use
npm ci
npm run dev
```

Vite 默认将 `/api/v1` 和品牌配置接口 `/api/public/v1/site` 代理至 `http://127.0.0.1:8080`，可通过 `CONSOLE_API_ORIGIN` 指定本地服务。使用工作区 Compose 时，工作台入口为 `http://localhost:8083`。真实微信授权和短信须在已配置的环境中验收。

检查命令包括 `npm run typecheck`、`npm run lint`、`npm test` 和 `npm run build`。部署可使用本仓 Dockerfile，Nginx 同源反代并支持刷新深链接，生产入口需提供 HTTPS。

公众号草稿编辑器在服务端配置 AI 模型后开放「AI 编辑」与 `/` 菜单的「AI 续写」。`/api/v1/tenants/:tid/authorizers/:appid/content/ai` 通过同源代理返回 NDJSON 流。若部署使用额外反向代理，此路径的响应应逐段转发。

## 接口文档入口

访问密钥页直达官网的 `/docs/api/authorizer-access-token/`。官网地址取自 `/api/public/v1/site` 返回的 `public_url`，对应服务端 `USER_AUTH_PUBLIC_ORIGINS` 的第一项，未配置时隐藏入口。

## 许可证

[AGPL-3.0-only](LICENSE)
