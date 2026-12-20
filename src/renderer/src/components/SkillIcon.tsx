import { Sparkles, Gamepad2, ClipboardCheck, BookOpen, Bug, PenTool, ShieldCheck, Wand2, FlaskConical, Code2 } from 'lucide-react'

const MAP = { sparkles: Sparkles, gamepad: Gamepad2, review: ClipboardCheck, book: BookOpen, bug: Bug, pen: PenTool, shield: ShieldCheck, wand: Wand2, flask: FlaskConical, code: Code2 }

export function SkillIcon({ name, size = 14 }: { name?: string; size?: number }) {
  const I = MAP[(name ?? 'sparkles') as keyof typeof MAP] ?? Sparkles
  return <I size={size} aria-hidden="true" />
}
