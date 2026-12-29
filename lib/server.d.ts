/**
 * A2A HTTP 服务器：把 TaskStore + 任意 TaskRunner 暴露为标准 A2A 端点。
 *
 * 端点（默认 http://host:port/）：
 * - `GET  /.well-known/agent-card.json`（0.3.x）与 `/.well-known/agent.json`
 *   （0.2.x 兼容）：返回 Agent Card；
 * - `POST /` JSON-RPC 2.0：
 *   - `message/send`        同步执行一轮，返回完结后的 Task；
 *   - `message/stream`      SSE 流：status-update / artifact-update 实时推送；
 *   - `tasks/get`           查询任务快照；
 *   - `tasks/cancel`        取消进行中的任务；
 *   - `tasks/resubscribe`   SSE 回放缓冲事件并继续实时跟随；
 *   - `agent/authenticatedExtendedCard`（启用鉴权时）返回扩展卡片；
 *   - `tasks/pushNotificationConfig/*` → -32003（未实现推送通知）。
 *
 * 传输细节：
 * - 所有响应带 `A2A-Version` 头；请求带 `X-A2A-Version`/`A2A-Version` 且
 *   主版本不一致时返回 400（0.3 版本协商）；
 * - 可选 Bearer 鉴权（card 中同步宣告 securitySchemes）；
 * - 安全闸（0.2.2 起）：Host 必须是回环主机名 / publicUrl 主机 / allowedHosts
 *   （阻挡 DNS 重绑定）；浏览器 Origin 必须是回环来源或 allowedOrigins（默认
 *   仅本机回环来源，任意端口——DSH GUI 运维面板从这些源直连），不再发 `*`；
 *   JSON-RPC 只接受 `Content-Type: application/json`（拒绝 text/plain 等
 *   免预检的"简单请求"形态，CSRF 纵深防御）；
 * - 单轮执行有 turnTimeoutMs 上限，超时任务置 failed；
 * - 已完结任务由 TaskStore 按 TTL 回收。
 *
 * 本模块零 DSH 依赖：TaskRunner 是唯一扩展点（bridge.ts 提供
 * echo/llm/agent 三种实现）。
 *
 * @module dsh-a2a/server
 */
import type { A2aMessage, AgentCard } from './protocol.ts';
import type { TaskController } from './store.ts';
/** 默认放行 Host / Origin 的回环主机名（本机网页面板直连的场景）。 */
export declare const LOOPBACK_HOSTNAMES: readonly string[];
/**
 * 从 Host 头取小写主机名（去端口；IPv6 保留方括号形式以便与 `URL().hostname`
 * 对齐）。空串或畸形值返回 undefined。
 */
export declare function hostnameOfHostHeader(host: string): string | undefined;
export declare function isLoopbackHostname(hostname: string): boolean;
/**
 * 规范化浏览器 Origin（`scheme://host[:port]`）：小写、去尾斜杠与路径；
 * `'null'`（file://、沙箱 iframe）、非 http(s) 与无法解析的值返回 undefined。
 */
export declare function normalizeOrigin(origin: string): string | undefined;
export declare function isLoopbackOrigin(origin: string): boolean;
/** JSON-RPC 请求体必须是 `application/json`（允许 `; charset=utf-8` 等参数）。 */
export declare function isJsonContentType(value: string | string[] | undefined): boolean;
/** 任务 runner 入参：controller 驱动状态机，message 为本轮用户消息。 */
export interface RunnerInput {
    readonly controller: TaskController;
    readonly message: A2aMessage;
    /** 本任务已积累的全部消息（含本次 user 消息，按时间序）。 */
    readonly history: readonly A2aMessage[];
}
/** 任务执行器：实现方负责调用 controller 推进状态并产出 artifact。 */
export interface A2aRunner {
    run(input: RunnerInput): Promise<void>;
}
/** 最小日志接口（cordis logger 满足之；测试可用静默实现）。 */
export interface A2aLogger {
    debug(...args: unknown[]): void;
    info(...args: unknown[]): void;
    warn(...args: unknown[]): void;
    error(...args: unknown[]): void;
}
export declare const silentLogger: A2aLogger;
export interface A2aServerOptions {
    host: string;
    port: number;
    /** 写入 Agent Card 的绝对 URL（公网部署时与监听地址不同）。 */
    publicUrl: string;
    card: AgentCard;
    runner: A2aRunner;
    logger?: A2aLogger;
    /** Bearer 令牌；不配置则不鉴权。 */
    bearerToken?: string;
    /**
     * 允许跨域访问（浏览器 CORS）的来源列表，如 `https://a2a.example.com`。
     * 默认只放行本机回环来源（任意端口）；`'*'` 恢复对任意来源放开（仅受控环境）。
     */
    allowedOrigins?: readonly string[];
    /**
     * 额外允许的 Host 头主机名；默认允许回环主机名与 publicUrl 的主机名。
     * 反代改写 Host 时把实际主机名加进来。
     */
    allowedHosts?: readonly string[];
    /** 单轮执行上限（ms）；默认 10 分钟。 */
    turnTimeoutMs?: number;
    /** 已完结任务保留时长（ms）；默认 1 小时。 */
    taskTtlMs?: number;
    /** 运维面板展示的运行模式（agent/llm/echo）；仅用于 /admin/status 展示。 */
    mode?: string;
}
export declare class A2aServer {
    private readonly options;
    private readonly store;
    private readonly http;
    private readonly logger;
    private readonly turnTimeoutMs;
    private readonly taskTtlMs;
    private readonly allowedOrigins;
    private readonly allowAnyOrigin;
    private readonly allowedHosts;
    private readonly sseSessions;
    private gcTimer;
    private started;
    constructor(options: A2aServerOptions);
    /** 实际监听端口（port=0 时为系统分配值）。 */
    get address(): string;
    start(): Promise<void>;
    stop(): Promise<void>;
    private handle;
    /** POST 目标路径：'/' 以及 publicUrl 指定的路径（公网反代常见 /a2a 前缀）。 */
    private isRpcPath;
    private setCommonHeaders;
    /**
     * CORS 响应头：只为通过来源校验的浏览器请求回显其 Origin（不发 `*`）；
     * `allowedOrigins: ['*']` 时才发 `*`。无 Origin 头（非浏览器客户端）不发 CORS 头。
     */
    private corsHeaders;
    /** Host 头主机名 ∈ 回环名 ∪ allowedHosts ∪ publicUrl 主机。 */
    private checkHost;
    /** Origin 校验：无 Origin 放行；`'null'`/畸形/多值拒绝；回环来源或白名单放行。 */
    private checkOrigin;
    private serveCard;
    /** /admin/status 与 /admin/tasks：运维面板数据源（Bearer 门禁同 RPC）。 */
    private serveAdmin;
    private handleRpc;
    private checkAuth;
    private readBody;
    /** 非流式方法的统一分发。 */
    private dispatch;
    private handleSend;
    /**
     * 解析/创建任务：
     * - 无 taskId：新任务（缺省 contextId 时生成）；
     * - 有 taskId：必须是存在的 input-required 任务（多轮续答）；
     *   否则 TaskNotFound / UnsupportedOperation。
     */
    private prepareTask;
    /** 执行一轮：working → runner → 补终态；覆盖取消/超时/异常。 */
    private executeTurn;
    /** 造一条 role=agent 的状态说明消息（放入 status.message，供客户端展示）。 */
    private agentNote;
    private handleGetTask;
    private handleCancel;
    /**
     * 任务 id 参数：A2A 规范（0.3）用 `params.id`，部分客户端与本插件旧约定
     * 用 `params.taskId`——两者都接受，优先规范写法。
     */
    private taskIdParam;
    private stringParam;
    private handleStream;
    private handleResubscribe;
    private openSse;
}
//# sourceMappingURL=server.d.ts.map