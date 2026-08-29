# Capability Map: Node Core Architecture

状态：已批准

| Module id                | Responsibility                                                                                   | Depends on               |
| ------------------------ | ------------------------------------------------------------------------------------------------ | ------------------------ |
| `node-core-architecture` | Node 直接集成 Pi SDK，作为唯一业务权威，通过 HTTP/WebSocket 服务官方 Web 客户端，Qt 收缩为薄宿主 | —                        |
| `remote-access`          | 通过 VPN 网络提供远程可达性，增加本机确认的设备配对、撤销和远程绑定策略                          | `node-core-architecture` |

构建顺序：`node-core-architecture` → `remote-access`。

当前只为 `node-core-architecture` 编写规格和实施计划。`remote-access` 作为下游模块；当前架构必须保证官方 Web 客户端不依赖 Qt 业务协议，但不在本轮实现 VPN、设备管理或远程交互。
