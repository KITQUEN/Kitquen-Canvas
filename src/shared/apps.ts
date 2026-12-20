export const apps = [
  { id: 'telegram', name: 'Telegram', group: 'Messaging', description: 'Send a bot message to a chat', credential: 'Bot token', example: { operation:'send', target:'chat ID', text:'message' } },
  { id: 'discord', name: 'Discord', group: 'Messaging', description: 'Post to a channel with your bot', credential: 'Bot token', example: { operation:'send', target:'channel ID', text:'message' } },
  { id: 'meshy', name: 'Meshy', group: 'Creative tools', description: 'Generate 3D models from text', credential: 'API key', example: { operation:'generate', text:'3D prompt' } },
  { id: 'higgsfield', name: 'Higgsfield', group: 'Creative tools', description: 'Generate a 5-second Seedance video', credential: 'API key (key ID and secret joined by a colon)', example: { operation:'generate', text:'video prompt' } },
  { id: 'github', name: 'GitHub', group: 'Development', description: 'Read open issues and pull requests', credential: 'Personal access token', example: { operation:'issues', target:'owner/repo' } }
] as const
export type Connection = { id:string; sessions:string[] }

