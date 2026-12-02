import type { TranslatedLocale } from "./locale";
import { messages as ar } from "./messages/ar/agent";
import { messages as de } from "./messages/de/agent";
import { messages as en } from "./messages/en/agent";
import { messages as es } from "./messages/es/agent";
import { messages as fr } from "./messages/fr/agent";
import { messages as he } from "./messages/he/agent";
import { messages as it } from "./messages/it/agent";
import { messages as ja } from "./messages/ja/agent";
import { messages as ko } from "./messages/ko/agent";
import { messages as nl } from "./messages/nl/agent";
import { messages as pl } from "./messages/pl/agent";
import { messages as pt } from "./messages/pt/agent";
import { messages as ru } from "./messages/ru/agent";
import { messages as tr } from "./messages/tr/agent";
import { messages as zh } from "./messages/zh/agent";

export type AgentSetupPurposeKey = Extract<keyof typeof en, `agent.setup.suggestion.${string}.purpose`>;

const catalogs = {
  ar,
  de,
  en,
  es,
  fr,
  he,
  it,
  ja,
  ko,
  nl,
  pl,
  pt,
  ru,
  tr,
  zh,
} satisfies Record<TranslatedLocale, Partial<Record<AgentSetupPurposeKey, string>>>;

export function matchesAgentSetupPurpose(purpose: string, key: AgentSetupPurposeKey): boolean {
  return Object.values(catalogs).some((catalog) => catalog[key] === purpose);
}
