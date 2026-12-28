# Kitquen Canvas privacy and data

This notice describes the desktop application built from the [public Canvas repository](https://github.com/KITQUEN/Kitquen-Canvas), maintained by [KITQUEN](https://github.com/KITQUEN). Canvas works without a Canvas account. The Kitquen ID button does not start a sign-in process.

## What stays on your computer

Canvas stores settings, recent project paths, board layouts, conversations, room memory, notes and attachments in your application profile. Find its location in **Settings → Data**. Graph indexes Markdown files in your project and linked folders. Excerpts used as context may remain in conversations.

Canvas uses Electron's safeStorage and the operating system to protect keys saved in the integration secret store. Chat history, project files and screenshots can contain sensitive information. Keep passwords and keys out of prompts.

## When data leaves your device

| Feature | What the recipient may receive |
| --- | --- |
| AI agents | Your chosen provider may receive prompts, session history, attached images, file excerpts, instructions and tool results. In Agent Room, messages and reports may reach several providers. Ollama uses the configured server address. |
| AI review | The additional model selected for the project receives the task, proposed action, any associated code and information about the target and folder. Manual approval is the default. |
| Web and browser | DuckDuckGo receives search queries. Sites you visit see your IP address and may set cookies. Browser cards share a persistent profile. Agent Web windows use separate temporary sessions. Page text and scheduled check results may reach the model. |
| Screen | After you select a window or screen and approve access, the model may receive a screenshot or the names and positions of controls. A monitor screenshot can include other apps and notifications. Hide private information before sharing. |
| Apps, MCP and CLI tools | Selected services and programs receive the data they need to carry out requests. Their own configuration may give them access to other files, accounts and networks. |
| Updates and models | Canvas contacts GitHub when you configure updates. Voice model downloads connect to Hugging Face. Installing tools may contact package registries. |

## Managing and deleting data

- Select **Revoke** to stop screen sharing. Turn off **AI review** to restore manual approval for subsequent Canvas actions.
- Closing a card keeps its conversation. In **Sessions**, right-click a session and select **Delete session** to remove its local history. Shared room messages, separate attachments, project files and provider records may remain.
- Disconnecting a folder in Graph leaves its files on disk. To clear a profile, verify its path in Settings, quit Canvas, back up anything you need and delete only that profile folder. Uninstalling Canvas may leave the folder in place.
- External services apply their own deletion policies. Check each provider's settings and retention periods before sending confidential material.

## Media, Grok and shared rooms

The media player reads local files. When you chat with Grok, Canvas sends xAI the current prompt, selected context and images, and up to 16 previous messages. Canvas sets `store=false`. The provider's processing terms apply. Electron protects the saved API key using operating system encryption. Child processes may inherit keys supplied through environment variables.

Card connections apply to all current and future room members during conversations in that room. Replies can contain information from a shared window. Check recipients and model providers before sending a message.

A one-time screen read requires you to choose a window or monitor unless the session already has a shared target. Approval covers one read and grants no control. The screenshot or description of controls goes into chat history and to the selected provider. Internet access requests follow the project's approval settings.

## GitHub and MCP authorization

Browser sign-in to GitHub uses a device code. Canvas encrypts the token locally. Disconnecting removes the local entry. You can also revoke access on GitHub.

GitHub MCP uses separate OAuth authorization. It requests `public_repo` by default and optionally `repo`, which can include write access. Canvas encrypts the token on the computer and passes it to launched Codex and Claude clients through their process environment. Enable this connection only for trusted sessions. Revoking consent on GitHub invalidates the authorization. Other services may use the local `mcp-remote` token store outside the Canvas folder.

## Background activity

By default, Canvas keeps running after you close its window. Agents and scheduled tasks can continue using services and incurring charges. To stop Canvas, select **Quit Kitquen Canvas** from the system tray menu or enable full shutdown in **Settings → Background**.

## Contact and scope

Ask code questions in [GitHub Issues](https://github.com/KITQUEN/Kitquen-Canvas/issues). Reports are public. Keep personal information, keys and full application profiles out of reports. See [GitHub's privacy statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement) for its own data practices.

This notice covers the local build from public source. Organizations deploying Canvas, running a server, collecting data or handling private reports should separately identify the data controller, contact details, purposes, legal bases, recipients, retention periods and how users can exercise their rights.
