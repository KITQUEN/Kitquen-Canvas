# Kitquen Canvas

A desktop workspace for agent sessions, notes, terminals and browser cards. Built with Electron, React and TypeScript for Windows x64.

**0.1.12 · Windows x64 · Source release** — [Build locally](#development) · [Apache 2.0](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md) · [Prywatność](docs/PRIVACY-PL.md) · [Warunki](docs/TERMS-PL.md)

Canvas can run programs and edit files with your Windows account. Start with a test folder and manual approval. Check [security and permission limits](SECURITY.md) before connecting agents.

## Getting started

Open a project folder and select a provider in Providers. Canvas uses your installed Codex, Claude Code, Antigravity, Gemini CLI or Ollama. External providers use their own accounts and may charge for usage.

In **Agent Room → + Add chats**, click any provider repeatedly, choose a model for each chat, or select saved project sessions. Confirm the batch to add participants without creating separate cards. Use the mention chips to address individual agents.

Choose the crown next to a participant to make them the **Manager**. Send the project request to the room. The manager assigns work by handle, developers use the project's root folder, and the manager gets their reports. Writers sharing a folder work in sequence. Check the room log for confirmed Canvas saves, observed changes, and failures.

Right-click a conversation under **Sessions** and choose **Delete session** to remove its local history, cards, links and room membership. Stop active conversations before deleting. Shared room messages, provider-side conversations, attachments and project files remain.

Drag from one agent to another and select Team to delegate tasks. Use the Manager selector to change who coordinates the team.

Projects stay on your computer. Prompts, attached context and tool results can be sent to the selected provider. Review requests before approving them. PowerShell and external CLIs use their own permissions and can affect files outside the project.

## Projects and agent access

Use **+** in the title bar to create, open or close a project and add boards. Closing a card keeps its conversation. Use **Sessions** or **+ → Reopen session** to bring it back. Reconnect tools as needed. A CLI may require a new provider conversation if the original provider session expired.

Graf indexes Markdown from the project folder and any additional vaults. Search filenames or titles, choose a file to preview it, or use Refresh Markdown. Disconnecting a folder leaves its files on disk.

Use **Web** for the next search, `!search:keywords` for a public DuckDuckGo query, or `!site:example.org` to open a page. An interactive web window is isolated per session. A website may require manual verification. Daily checks use a separate read-only visit.

**Screen** lets you select a window for observation and input, or a monitor for viewing only. The agent can request clicks, scrolling, navigation keys and replacement of accessible edit fields. The target must be visible and restored. Only image-capable models can read screenshots. The chat can retain screenshots, control names and page excerpts. Use **Revoke** to stop the session and remove its screen grant.

In **Settings → Approvals**, choose a reviewer and allowed actions per project. The default is manual. AI review shares the task, destination and action details with the selected model. Reviewers can make mistakes. Unselected scopes and ambiguous or failed reviews block the step. This applies to Canvas tool actions and team delegation. Native CLI tools, MCP and operating system prompts have separate permissions.

## Updates

In Settings → Updates enter `KITQUEN/Kitquen-Canvas` and choose Save and check. Canvas checks public GitHub releases at startup and verifies the Windows installer's SHA-256 digest before launching it on request.

## Development

Use Node.js 24 and npm on Windows x64 with the .NET Framework 4.x C# compiler for the desktop helper. Run `npm ci`, then `npm run dev`. Run `npm run typecheck` and `npm test` to verify the project. The filesystem test creates a temporary Windows directory junction.

Build an installer with `npm run dist`. The output is in `dist/`. The build command does not publish releases.

