import type { KeyBinding } from './keyPolicies'
import { api, ApiError, type ApiPath } from './api'

export type Credentials = { access_key: string; access_secret: string }
export type MessageGrants = { allow_subscribe_send: boolean; allow_oa_subscribe_send: boolean; allow_oa_template_send: boolean }
type PolicyConfig = { name: string; expires_at: string | null; bindings: KeyBinding[]; preview_version: string }
type Config = Partial<MessageGrants> & { name: string; appids: string[]; allow_unionid?: boolean; allow_code2session?: boolean; expires_at: string | null }

function base64(bytes: ArrayBuffer) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes)))
}

// 与服务端通过一次性 P-256 公钥协商，私钥不导出，AccessSecret 只在本地展示。
export async function createAccessKey(path: ApiPath, config: Config | PolicyConfig): Promise<Credentials> {
  const subtle = globalThis.crypto?.subtle
  if (!subtle) throw new ApiError('请通过 HTTPS 打开工作台并使用支持 Web Crypto 的浏览器。', 400)
  const algorithm = { name: 'ECDH', namedCurve: 'P-256' }
  const client = await subtle.generateKey(algorithm, false, ['deriveBits'])
  const publicKey = await subtle.exportKey('raw', client.publicKey)
  const { access_key, server_public_key } = await api<{ access_key: string; server_public_key: string }>(path, {
    method: 'POST', body: { ...config, client_public_key: base64(publicKey) },
  })
  try {
    const peer = await subtle.importKey('raw', Uint8Array.from(atob(server_public_key), c => c.charCodeAt(0)), algorithm, false, [])
    const shared = await subtle.deriveBits({ name: 'ECDH', public: peer }, client.privateKey, 256)
    const material = await subtle.importKey('raw', shared, 'HKDF', false, ['deriveBits'])
    const utf8 = new TextEncoder()
    const secret = await subtle.deriveBits({
      name: 'HKDF', hash: 'SHA-256', salt: utf8.encode(access_key), info: utf8.encode('wxcp-access-secret-v1'),
    }, material, 256)
    return { access_key, access_secret: base64(secret).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '') }
  } catch {
    throw new ApiError('密钥已创建，但本地生成 AccessSecret 失败。请刷新列表，吊销该密钥后重新创建。', 400)
  }
}
