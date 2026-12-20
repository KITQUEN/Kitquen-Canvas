# Security and permissions

Kitquen Canvas 0.1.12 is an experimental desktop application. Use a disposable working folder for initial tests. Keep backups. Review the project, tools and model configuration before using private code.

## Trust boundaries

- Project file tools check the chosen working folder. The optional whole-computer permission expands file access. Shell commands and native provider tools run with their own permissions and can affect resources outside the project.
- Manual review is the default for Canvas actions. AI review can make mistakes and shares the proposed action and task with another model. A selected window can receive real input. Revoke access after use.
- Canvas approvals do not cover every native CLI or MCP call. In particular, Ollama can call tools from attached MCP servers without a separate confirmation per operation. Only connect trusted servers with the least permissions required.
- Treat web pages, local notes and tool results as untrusted. A site can contain instructions intended to manipulate an agent. Avoid unattended checks on untrusted pages. The Antigravity adapter uses its default mode for scheduled prompts and does not enforce a tools-off mode.
- Check the origin of any update repository. A digest check does not authenticate the publisher. This repository publishes source code. Verify any separately distributed executable before running it.

## Reporting

If GitHub offers **Report a vulnerability** in this repository's Security tab, use that private channel. Otherwise, request a private contact through a public issue without including exploit details, logs, credentials or sensitive files. Revoke exposed credentials at their provider.
