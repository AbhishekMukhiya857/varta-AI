import { ArrowUpRight, Box, Calculator, Gamepad2, MessageCircle } from "lucide-react";
import type { AssistantMode } from "../types";

interface EmptyWorkspaceProps {
  onSelectStarter: (prompt: string, mode: AssistantMode) => void;
}

const STARTERS: Array<{
  title: string;
  subtitle: string;
  prompt: string;
  mode: AssistantMode;
  icon: typeof MessageCircle;
}> = [
  {
    title: "3D Game, Animation & VFX",
    subtitle: "CLI Agent · Three.js + Shaders + SFX",
    prompt:
      "Build a playable 3D arena action demo using varta-engine: include an articulated character rig with walk/run/jump/attack animations, glowing portal VFX, burst particles, and Web Audio SFX.",
    mode: "agent",
    icon: Gamepad2,
  },
  {
    title: "3D Model Sculpting Studio",
    subtitle: "CLI Agent · Clay brushes & GLB export",
    prompt:
      "Create an interactive 3D Clay Sculpting Studio using varta-engine SculptToolkit with Inflate, Carve, Pinch, Smooth, Symmetry toggle, material presets, and Export GLB button.",
    mode: "agent",
    icon: Box,
  },
  {
    title: "Hinglish Conversation",
    subtitle: "Natural everyday guidance",
    prompt: "Yaar, mujhe daily focus aur time management improve karne ke 5 practical tarike batao.",
    mode: "chat",
    icon: MessageCircle,
  },
  {
    title: "Step-by-Step Math & Logic",
    subtitle: "Detailed equation breakdown",
    prompt: "Solve step by step: A train travels 180 km in 2.5 hours, then 120 km in 1.5 hours. Find its average speed.",
    mode: "solve",
    icon: Calculator,
  },
];

export default function EmptyWorkspace({ onSelectStarter }: EmptyWorkspaceProps) {
  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 pt-10 pb-8 flex flex-col justify-center min-h-[calc(100vh-260px)]">
      <div className="space-y-3 mb-8">
        <p className="text-xs font-medium text-blue-700 dark:text-blue-400">
          Hindi · Hinglish · English
        </p>
        <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-slate-900 dark:text-white font-display text-balance">
          Aap kya puchna ya solve karna chahte hain?
        </h1>
        <p className="text-[15px] leading-relaxed text-slate-600 dark:text-slate-400 max-w-2xl">
          Talk naturally, ask questions, attach a photo of a math or coding problem, or use your
          microphone. Varta reasons step by step and can read answers aloud.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        {STARTERS.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.title}
              type="button"
              onClick={() => onSelectStarter(item.prompt, item.mode)}
              className="group text-left p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-600/50 dark:hover:border-blue-500/50 transition-colors cursor-pointer flex flex-col justify-between gap-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                    <Icon className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0" />
                    <span>{item.title}</span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{item.subtitle}</p>
                </div>
                <ArrowUpRight className="w-4 h-4 text-slate-400 group-hover:text-blue-700 dark:group-hover:text-blue-400 transition-colors shrink-0" />
              </div>
              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300 line-clamp-2">
                {item.prompt}
              </p>
            </button>
          );
        })}
      </div>
    </div>
  );
}
