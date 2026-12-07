export type AssistantMode = "chat" | "solve" | "web" | "agent";

export type ThinkingDepth = "low" | "medium" | "high";

export type VoiceName = "Kore" | "Zephyr" | "Puck" | "Charon" | "Fenrir";

export interface ImageAttachment {
  mimeType: string;
  data: string; // base64 without data URL prefix
  previewUrl: string;
  name: string;
}

export interface GroundingSource {
  title: string;
  url: string;
}

export interface AgentStep {
  id: string;
  tool: string;
  summary: string;
  status: "running" | "done" | "error";
  output?: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "model";
  text: string;
  createdAt: number;
  image?: {
    mimeType: string;
    data: string;
    name?: string;
  };
  sources?: GroundingSource[];
  agentSteps?: AgentStep[];
  previewEntry?: string;
  mode?: AssistantMode;
  error?: string;
}

export interface Conversation {
  id: string;
  title: string;
  updatedAt: number;
  mode: AssistantMode;
  messages: ChatMessage[];
}

export interface WorkspaceFileInfo {
  path: string;
  name: string;
  size: number;
  updatedAt: number;
}

export interface UnityVec3 {
  x: number;
  y: number;
  z: number;
}

export interface UnityInspectorProperty {
  name: string;
  value: string;
  type: string;
}

export interface UnityComponentDetails {
  name: string;
  enabled: boolean;
  properties: UnityInspectorProperty[];
}

export interface UnitySelectedObjectDetails {
  id: number;
  name: string;
  path: string;
  active: boolean;
  tag: string;
  layer: string;
  isStatic: boolean;
  position: UnityVec3;
  rotation: UnityVec3;
  scale: UnityVec3;
  components: UnityComponentDetails[];
}

export interface UnitySceneNode {
  id: number;
  name: string;
  path: string;
  active: boolean;
  tag: string;
  layer: string;
  isStatic: boolean;
  position: UnityVec3;
  rotation: UnityVec3;
  scale: UnityVec3;
  components: string[];
  children: UnitySceneNode[];
}

export type UnityDocsScope = "2022.3" | "all";

export interface UnityDocsSource {
  title: string;
  url: string;
  isOfficialUnity: boolean;
}

export interface UnityDocsResult {
  query: string;
  scope: UnityDocsScope;
  answer: string;
  sources: UnityDocsSource[];
  searchedAt: number;
}

