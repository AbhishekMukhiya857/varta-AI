import { Blocks, Calculator, Globe, ImagePlus, Mic, Terminal, Volume2, X } from "lucide-react";

interface CapabilitiesDialogProps {
  isOpen: boolean;
  onClose: () => void;
}

const CAPABILITIES = [
  {
    icon: Terminal,
    title: "CLI Agent · 2D/3D Game Engine, Sculpting & VFX",
    detail:
      "Switch to CLI Agent mode to build 2D Canvas games, 3D Three.js games, interactive 3D clay sculpting studios (with GLB export), character animations, particle/GLSL shader VFX, and Web Audio SFX.",
  },
  {
    icon: Blocks,
    title: "Unity 2022.3 LTS Autonomous Editor Bridge",
    detail:
      "Download VartaUnityAgent.cs into Assets/Editor/ and send natural-language commands to create GameObjects, C# scripts, URP/Standard materials, lights, ParticleSystem VFX, prefabs, and trigger Play mode inside your local Unity Editor.",
  },
  {
    icon: Calculator,
    title: "Step-by-Step Problem Solving",
    detail:
      "Switch to Step-by-Step mode and choose Balanced or Deep reasoning for math equations, coding bugs, logic puzzles, and structured decisions.",
  },
  {
    icon: ImagePlus,
    title: "Photo & Screenshot Analysis",
    detail:
      "Attach or paste any image of handwritten notes, textbook questions, diagrams, or error logs directly into the composer.",
  },
  {
    icon: Mic,
    title: "Voice Input & Spoken Replies",
    detail:
      "Speak in Hindi, Hinglish, or English using the microphone button, and click Listen or enable Auto-Speak to hear responses aloud.",
  },
  {
    icon: Globe,
    title: "Live Web Search Grounding",
    detail:
      "Select Web Search mode when asking about current events, live facts, or recent updates to receive answers with clickable source links.",
  },
];

export default function CapabilitiesDialog({
  isOpen,
  onClose,
}: CapabilitiesDialogProps) {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50"
      role="dialog"
      aria-modal="true"
      aria-labelledby="capabilities-title"
    >
      <div className="w-full max-w-xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2
            id="capabilities-title"
            className="text-lg font-semibold text-slate-900 dark:text-white font-display"
          >
            How Varta Helps You
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          {CAPABILITIES.map((cap) => {
            const Icon = cap.icon;
            return (
              <div key={cap.title} className="flex items-start gap-3.5">
                <div className="p-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-blue-700 dark:text-blue-400 shrink-0">
                  <Icon className="w-4 h-4" />
                </div>
                <div className="space-y-0.5">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    {cap.title}
                  </h3>
                  <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                    {cap.detail}
                  </p>
                </div>
              </div>
            );
          })}

          <div className="pt-2 flex items-center justify-between border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <Volume2 className="w-3.5 h-3.5" />
              <span>Conversations are saved locally in your browser.</span>
            </span>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-medium hover:opacity-90 cursor-pointer whitespace-nowrap shrink-0"
            >
              Got it
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
