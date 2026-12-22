# Kitquen Canvas

A desktop workspace for agent sessions, notes, terminals and browser cards. Built with Electron, React and TypeScript for Windows x64.

**0.1.23 · Windows x64 · [Download installer](https://github.com/KITQUEN/Kitquen-Canvas/releases/download/v0.1.23/Kitquen-Canvas-Setup-0.1.23-x64.exe)** — [Build locally](#development) · [Apache 2.0](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md) · [Prywatność](docs/PRIVACY-PL.md) · [Warunki](docs/TERMS-PL.md)

Canvas can run programs and edit files with your Windows account. Start with a test folder and manual approval. Check [security and permission limits](SECURITY.md) before connecting agents.

## Kitquen Flow

Flow is a local audio studio inside the private edition of Canvas. It turns text into speech, transcribes recordings and translates text. You can save voice profiles, generate music and sound effects with Scendet, and play or export WAV files from the recording library. The `@Flow` command brings these tools into agent conversations.

**Public release is on hold for security reasons.** Voice samples and recordings can contain sensitive personal information. Before releasing Flow, we want to review how these files are stored and how agents can access them. The public edition of Canvas excludes Flow, its source code and its models. There is no announced release date.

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


### Canvas 0.1.13

Double-click an MP3 or MP4 in the project explorer to open the built-in player. Select any part of a reply and press Ctrl+C or right-click to copy. Type `@` for agents, app connections, files and notes, or `$` for skills and available tools. Use arrows, Enter or Tab, and Escape.

Connect an Agent Room output to a note, browser or terminal input. All current and future members can request use during room turns until you remove the edge. For Web or Screen, choose a member next to the model selector. A shared response may be visible to other room members.

Grok uses the xAI Responses API. Enter an API key in Providers or configure XAI_API_KEY. Usage may incur charges. The client sends up to 16 previous messages and the current prompt with selected context. It requests store=false. Native MCP is unavailable for Grok.

For browser sign-in, choose + on a compatible remote MCP catalog entry. Requires Node and npx. The provider may require a key or additional registration instead. GitHub sign-in is built in. Developers can override KITQUEN_GITHUB_CLIENT_ID. No client secret is needed. Disconnecting removes the local grant. Revoke authorization separately on GitHub.

### Canvas 0.1.14

Agents in a chat or Agent Room can request a search, a web page or a single screen observation. Web requests follow project approval settings. If no target is already shared, a screen read requires you to choose a window or monitor. This selection is single-use and does not allow input. The separate Screen button can still grant ongoing access. A request expires after three minutes.

### Canvas 0.1.15

Click a local HTML link in chat or use Run HTML on a file card. The isolated browser preview loads local web assets inside the project. Network requests are blocked in this preview. For sites requiring a server or external libraries use the normal browser card with a local development server.

Closing the window hides Canvas in the system tray by default. Choose Settings → Background to quit on close, or right-click the tray icon and select Quit Kitquen Canvas. Agents, scheduled checks and the pinned island stay active while hidden.

### Canvas 0.1.17

In Marketplace → MCP, choose GitHub → Sign in with GitHub. Canvas includes a public GitHub Device Flow client ID. Each user approves access in their own browser. The device code is short-lived. Public repositories use public_repo. Opting into private repositories requests repo. Revoke the grant on GitHub to invalidate the authorization. Forgetting the OAuth sign-in only clears the local copy. Enable the server for selected agents after login.

Remote catalog entries and compatible custom HTTPS servers support browser authentication via npx mcp-remote. Depending on the server, client registration, admin approval or an API key may still be required.
