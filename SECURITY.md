# Security Policy

## Supported versions

| Version | Supported |
|---|---|
| 0.2.2+ | ✅ |
| < 0.2.2 | ❌（0.2.1 及更早存在本机 CORS/CSRF 问题，见下） |

## Reporting a vulnerability

请使用 GitHub 仓库 **Security → Report a vulnerability**（Private vulnerability reporting），
或发邮件给 npm 维护者（`npm owner npm @zyfgood/dsh-a2a`）。不要在公开 issue 中披露细节。

我们会在 **7 天内**确认收到、**30 天内**给出修复或处置方案；修复发布后会在 GitHub Security
Advisory 公开并致谢报告者（可按要求署名）。请在 Advisory 发布前保持细节私密。

## Scope

本插件在本机起一个 A2A HTTP 服务器（默认 `127.0.0.1:7310`）。以下属于安全边界：

- 任何未经授权即可从**浏览器网页**（跨域 / DNS 重绑定）调用 `message/send`、读取 `/admin/*`
  或任务 `history` 的问题；
- 绕过 `bearerToken` 鉴权；
- 出站工具 `a2a_*` 对 `clientAllowPatterns` 白名单的绕过。

不属于安全问题的：用户主动把 `host` 改为 `0.0.0.0` 且不配置 `bearerToken`、
`allowedOrigins: ['*']`、profile 权限预设允许免审批执行工具——这些是配置选择，文档已提示风险。

## 0.2.2 的安全闸（报告者：F1Security Team HLML，2026-12）

0.2.1 及更早版本对浏览器来源的请求没有任何校验：CORS 一律 `Access-Control-Allow-Origin: *`、
不检查 Host / Origin / Content-Type，`bearerToken` 缺省不鉴权。用户在浏览器打开恶意网页即可
用 `text/plain` 简单请求驱动 agent、跨域读取任务列表与 history，Host 不校验还可 DNS 重绑定。

0.2.2 起默认：Host 白名单（回环名 / `publicUrl` 主机 / `allowedHosts`）、Origin 白名单
（默认仅回环来源，回显具体 Origin）、JSON-RPC 只接受 `application/json`、`Vary: Origin`、
`X-Content-Type-Options: nosniff`、Bearer 比较改为定长时间。详见 README「安全模型」。
