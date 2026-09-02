# ADR-014: Kiss 产品标识与 beta 存储根

## Status

Accepted; current implementation

## Date

2026-09-01

## Context

项目同时包含 Node Core、Qt 宿主、官方 Web 客户端、共享 protocol 和 Pi extension。它们此前使用多套产品、包、运行时和存储标识，导致发布物、环境变量、缓存键、Cookie、MCP 事件以及文档之间难以保持一致。

本轮需要统一产品身份，同时保留版本 `0.1.0`。由于这是同一版本内的明确 breaking change，不能让新实现意外读取或修改既有应用数据。

## Decision

1. 用户可见产品名统一为 `Kiss`。
2. workspace 包使用 `@kiss/*`；运行时、环境变量、Cookie、MCP、PWA 和 Qt 标识使用 `kiss`/`KISS` 前缀。
3. GitHub 仓库使用 `Ckrvxr/kiss`。
4. 应用默认配置根目录为 `~/.config/kiss_beta`，默认数据根目录为 `~/.local/share/kiss_beta`。
5. 新版本不回退、不探测、不读取、不迁移既有应用目录或旧命名的凭据、缓存和会话。既有数据原样保留；用户需要在新目录中重新完成配置。
6. 版本继续保持 `0.1.0`，不增加兼容别名、迁移层或旧环境变量回退逻辑。

## Alternatives Considered

### 保留旧标识作为兼容别名

- 优点：既有脚本和配置可能继续工作。
- 拒绝：这会扩大身份边界，并可能使新版本重新读取不应访问的既有数据；本轮明确接受 breaking change。

### 只修改用户可见名称

- 优点：代码改动较少。
- 拒绝：包 scope、运行时键、Qt target、Cookie、MCP 和存储根仍会产生混用，无法保证应用隔离和发布一致性。

## Consequences

- 新安装和新启动默认使用 `kiss_beta` 两套应用根目录，旧目录不会受到影响。
- 使用旧环境变量、包名或运行时键的外部脚本需要同步更新。
- keyring service、Cookie、MCP 事件和内部工具名改变后，旧运行态不会与新运行态互通。
- 由于版本号不变，发布说明必须明确这是一次身份和数据边界的破坏式变更。
