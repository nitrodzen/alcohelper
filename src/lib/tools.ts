import { normalizeText } from "./inventory";

export function isBlockingTool(name: string): boolean {
  return /блендер|blender|сифон|siphon|коптиль|smoking gun|центрифуг|centrifuge/.test(normalizeText(name));
}
