# WeChat Workbench

[中文](README.md) | English

This is the customer portal for [wx-component-pro](https://gitee.com/qiuxsgit/wx-component-pro-workspace). Members switch workspaces, manage teams, accounts, projects and access keys, and register and release Mini Programs. The React 19, Vite 7 and Ant Design 6 app uses provider sessions through the same-origin `/api/v1` API.

## Repository layout

| Entry point | Responsibility |
| --- | --- |
| [src/main.tsx](src/main.tsx) and [src/workspace.tsx](src/workspace.tsx) | Startup, session recovery and navigation under `/tenants/:tid/*` |
| [src/pages/](src/pages/) | Sign-in, dashboard, teams, accounts, Mini Programs, projects and access keys |
| [src/pages/OAEntry.tsx](src/pages/OAEntry.tsx) and [src/lib/oaEntry.ts](src/lib/oaEntry.ts) | Official Account handoff and destination parameters |
| [src/lib/api.ts](src/lib/api.ts) and [src/ui.tsx](src/ui.tsx) | Provider requests, branding and shared components |
| [vite.config.ts](vite.config.ts) and [docker/nginx.conf.template](docker/nginx.conf.template) | Development proxy, container proxy and SPA fallback |

Open the [Official Account Workbench](https://gitee.com/qiuxsgit/wx-component-pro-oa-web) from account details to edit articles, menus and automatic replies. This app handles `/oa-entry`. See [deployment instructions](https://gitee.com/qiuxsgit/wx-component-pro-workspace/blob/develop/docs/oa-deployment.md) for the required dedicated host. Content management opens `content/drafts`.

## Local preview

Use Node 24 and run `npm ci` in this repository. Set `CONSOLE_API_ORIGIN` in `.env.preview.local` to the HTTPS origin of the production Workbench. Run `pnpm preview` here or at the workspace root, then sign in at [localhost:4173](http://localhost:4173). Vite serves the source with hot reload. **Preview uses production data.** Saving changes updates live records. Sending or publishing content uses the connected WeChat account. Use `pnpm preview:dist` to inspect a build.

## Local backend development

```bash
nvm use
npm ci
npm run dev
```

Vite proxies `/api/v1` and `/api/public/v1/site` to `http://127.0.0.1:8080` by default. Override the target with `CONSOLE_API_ORIGIN`. Workspace Compose serves the Workbench at [localhost:8083](http://localhost:8083). WeChat authorization and SMS require configured services.

Run `npm run typecheck`, `npm run lint`, `npm test` and `npm run build`. The Docker image includes Nginx for same-origin API requests and deep links. Serve the production site over HTTPS.

## API documentation

The access keys page links to `/docs/api/authorizer-access-token/` on the public website. The link uses `public_url` from `/api/public/v1/site`, the first website origin in system settings. It is hidden when unset.

## License

[AGPL-3.0-only](LICENSE)
