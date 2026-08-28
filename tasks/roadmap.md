阶段 1 （目前）
  1. 不要求显示效果的情况下，多轮对话正常。
  2. 多个task之间切换没有任何问题。
  3. 能够读取模型列表，然后可以选择模型。
  4. 基本能用用，对话功能正常。

阶段 2
  1. 设计设置页面（只做界面，使用mock，不实现功能）
    - 搜索框
    - 子类：User Interface
      - 常规
        - 语言
        - 
      - 行为
      - 外观
      - 主页
      - 侧栏
      - 对话页
    - 子类：模型
      - API
      - OAuth
      - 反向代理
    - 子类：能力 Power
      - 提示词
      - Pack 组合包（plugin）
        - Browser Use
        - Computer Use
        - Web search
        - Paper search
        - AST-Grep
        - 
      - MCP 
      - Skills 技能
      - 命令
      - 分析
    - 子类：环境
      - 存储
      - 环境完整性
      - 调试
      - 反馈
    - 引导：有任何问题？试试直接问AI？
