# DepScout

DepScout 是一个轻量级的依赖健康检查工具（Dependency Health Scanner）。它会扫描项目的 `package.json` 与常见锁文件（`pnpm-lock.yaml`、`package-lock.json`、`yarn.lock`），自动识别并报告：

- 是否存在同一包的多个版本（可能导致重复打包或多份运行时副本）；
- 源码或测试中引用但未声明的“幽灵”依赖（会导致安装后运行时报错）；
- `dependencies` 与 `devDependencies` 的错放（例如把测试用包放到了 production 依赖）；
- 可选地调用 AI（OpenAI）生成自然语言的修复建议。
 - 可选地调用 AI（OpenAI）生成自然语言的修复建议。

运行方式（在仓库根目录）：

- 开发时运行：

  pnpm start

- 或直接用支持 ESM 的运行器运行源文件（示例使用 `esno`）：

  esno src/index.ts --format=pretty

命令行参数说明：

- --format=<json|pretty|md>  — 输出格式。`json`（默认）打印原始报告；`pretty` 打印彩色终端友好摘要；`md` 输出 Markdown 报告。
- --out=路径                 — 将报告写入文件而不是打印到 stdout。
- --ai                      — 同时向 AI 请求自然语言建议（需要在环境变量中设置 `OPENAI_API_KEY`）。
- --model=模型名            — 可选，传递给 AI 的模型名称（如果不指定则使用默认模型）。

报告字段说明：

- `duplicateVersions` — 在锁文件中出现多个版本的包列表，可能导致重复依赖或多实例问题。
- `ghostDependencies` — 源码或测试文件中被引用但未在 `package.json` 中声明的包（高风险，需要添加到 `dependencies` 或 `devDependencies`）。
- `duplicateDeclaredDeps` — 同时出现在 `dependencies` 与 `devDependencies` 的包。
- `suggestions` — 基于规则的修复建议（例如把包移到 devDependencies，或将运行时包声明为 dependencies）。
- `fixCommands` — 建议的 pnpm 命令列表（仅预览），例如 `pnpm add foo`、`pnpm remove bar`、`pnpm add -D baz`。工具不会自动修改 `package.json`。
- `integratedRecommendations` — 当使用 `--ai` 时，会生成一段综合性的建议文本，包含规则建议、推荐命令与 AI 的自然语言建议，便于保存或粘贴为 PR 注释。

安全与行为说明：

- 工具会尝试使用可选集成（比如 `depcheck`）来增强检测质量；如果没有以程序方式安装 `depcheck`，CLI 可能回退到使用 `npx depcheck`。
- `--ai` 将触发网络请求到配置的 OpenAI 兼容接口。请在环境中设置 `OPENAI_API_KEY` 来启用。AI 请求有超时保护以防止阻塞。
- 修复命令仅为建议。如果希望工具自动应用修改（preview -> confirm -> 修改 package.json -> 创建 git commit），可以请求我实现交互式 apply 功能（这是有破坏性的操作，需要明确确认）。

示例：

- 运行彩色可读报告并显示建议命令：

  esno src/index.ts --format=pretty

- 生成 Markdown 报告并保存到文件：

  esno src/index.ts --format=md --out=dependency-report.md

- 使用 AI 生成综合建议（需设置 `OPENAI_API_KEY`）：

  OPENAI_API_KEY=xxxx esno src/index.ts --format=pretty --ai --model=gpt-4o-mini

如需我把交互式 apply（预览 -> 确认 -> 自动修改 package.json 并提交）实现为可选命令，我可以继续实现。 

## :coffee:

[buy me a cup of coffee](https://github.com/Simon-He95/sponsor)

## License

[MIT](./license)

## Sponsors

<p align="center">
  <a href="https://cdn.jsdelivr.net/gh/Simon-He95/sponsor/sponsors.svg">
    <img src="https://cdn.jsdelivr.net/gh/Simon-He95/sponsor/sponsors.png"/>
  </a>
</p>
