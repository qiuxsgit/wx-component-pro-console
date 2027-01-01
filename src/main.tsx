import { App, ConfigProvider } from 'antd'
import zhCN from 'antd/locale/zh_CN'
import 'dayjs/locale/zh-cn'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, RouterProvider } from 'react-router-dom'
import { WorkspaceApplication } from './workspace'
import { captureAuthorization } from './lib/authorization'
import { captureRegistrationReturn } from './lib/miniProgramRegistration'
import { BrandProvider } from './ui'
import 'antd/dist/reset.css'
import './styles.css'

const cleanURL = (path: string) => window.history.replaceState(window.history.state, '', path)
const callback = captureAuthorization(new URL(window.location.href), cleanURL)
const registrationReturn = captureRegistrationReturn(new URL(window.location.href), cleanURL)
const router = createBrowserRouter([{ path: '*', element: <WorkspaceApplication initialCallback={callback} initialRegistrationReturn={registrationReturn} /> }])
createRoot(document.getElementById('root')!).render(
  <ConfigProvider locale={zhCN} button={{ autoInsertSpace: false }} theme={{ cssVar: { key: 'workspace' }, token: { colorPrimary: '#365edf', colorText: '#202533', colorTextSecondary: '#60697a',
    colorBorderSecondary: '#e8eaf0', colorBgLayout: '#f7f8fa', borderRadius: 8, borderRadiusLG: 12, controlHeight: 34,
    fontFamily: '-apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", system-ui, sans-serif' } }}>
    <App><BrandProvider><RouterProvider router={router} /></BrandProvider></App>
  </ConfigProvider>,
)
