/**
 * dsh-a2a 安全闸实测（对正在运行的服务器；零副作用）。
 *
 * 只发 GET / OPTIONS / 无效 JSON-RPC 方法——不会触发 agent、不会创建任务。
 * 用于确认某实例已升级到 0.2.2+（默认三道闸生效）：
 *
 *   node tests/live-check.mjs                      # 默认 http://127.0.0.1:7310/
 *   node tests/live-check.mjs http://127.0.0.1:7310/
 *
 * 全部通过退出码 0；任何一项不符退出码 1（该实例仍是 0.2.1 或更早，
 * 或配置了 allowedOrigins: ['*'] / allowedHosts 放宽——按输出自行判断）。
 */

import { request } from 'node:http'

const base = process.argv[2] ?? 'http://127.0.0.1:7310/'
const target = new URL(base)
if (target.protocol !== 'http:') {
  console.error('live-check 只支持 http:// 目标（https 反代请在前端自行验证）')
  process.exit(2)
}
const CARD = '/.well-known/agent-card.json'

function raw({ method = 'GET', path = '/', headers = {} }) {
  return new Promise((resolve, reject) => {
    const req = request({ host: target.hostname, port: target.port || 80, method, path, headers }, (res) => {
      const chunks = []
      res.on('data', (c) => chunks.push(c))
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers }))
    })
    req.on('error', reject)
    req.end()
  })
}

const acao = (r) => r.headers['access-control-allow-origin']
const checks = [
  ['外域 Origin 读卡片 → 403 且不带 ACAO', async () => {
    const r = await raw({ path: CARD, headers: { Origin: 'https://evil.example' } })
    return r.status === 403 && acao(r) === undefined
  }],
  ['外域 Origin 预检 OPTIONS → 403', async () => {
    const r = await raw({ method: 'OPTIONS', path: '/', headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' } })
    return r.status === 403
  }],
  ['外域 Origin 读 /admin/tasks → 403', async () => {
    const r = await raw({ path: '/admin/tasks?limit=1', headers: { Origin: 'https://evil.example' } })
    return r.status === 403
  }],
  ['伪造 Host（DNS 重绑定形态）→ 403', async () => {
    const r = await raw({ path: CARD, headers: { Host: `attacker.example:${target.port || 80}` } })
    return r.status === 403
  }],
  ['text/plain POST（无效方法，不触发 agent）→ 415', async () => {
    // 415 在读请求体之前就返回，无需 body；旧版会读到空体后回 200 + 解析错误
    const r = await raw({ method: 'POST', path: '/', headers: { 'Content-Type': 'text/plain', Origin: 'http://127.0.0.1:50542' } })
    return r.status === 415
  }],
  ['回环 Origin 读卡片 → 200 且 ACAO 回显具体 Origin', async () => {
    const r = await raw({ path: CARD, headers: { Origin: 'http://127.0.0.1:50542' } })
    return r.status === 200 && acao(r) === 'http://127.0.0.1:50542' && r.headers.vary === 'Origin'
  }],
  ['无 Origin（curl/SDK）读卡片 → 200 且无 ACAO', async () => {
    const r = await raw({ path: CARD })
    return r.status === 200 && acao(r) === undefined && r.headers['a2a-version'] !== undefined
  }],
]

let failed = 0
console.log(`目标：${base}`)
for (const [name, fn] of checks) {
  try {
    const ok = await fn()
    console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${name}`)
    if (!ok) failed += 1
  } catch (error) {
    failed += 1
    console.log(`  FAIL  ${name}（请求失败：${error instanceof Error ? error.message : String(error)}）`)
  }
}
console.log(failed === 0 ? '\n全部通过：该实例已启用安全闸（0.2.2+）' : `\n${failed} 项未通过：该实例很可能是 0.2.1 或更早，或主动放宽了安全闸`)
process.exit(failed === 0 ? 0 : 1)
