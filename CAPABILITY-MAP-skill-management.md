# Capability Map: Skill Management

状态：已确认
模块 ID：`skill-management`

| Module id                 | Responsibility                                                  | Depends on      |
| ------------------------- | --------------------------------------------------------------- | --------------- |
| `skill-catalog`           | 扫描两组技能根目录，读取有效技能元数据并按用户技能/应用技能分组 | —               |
| `skill-preferences`       | 保存每个技能的启用状态，并把变更应用到当前 Pi 会话的后续调用    | `skill-catalog` |
| `skill-directory-actions` | 提供两个打开技能根目录的桌面操作                                | `skill-catalog` |

构建顺序：`skill-catalog` → `skill-preferences`；`skill-directory-actions` 在目录访问契约确定后可并行开发。
