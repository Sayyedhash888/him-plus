import * as vscode from 'vscode';
import type { HimStandaloneSettings } from './himConfig';

/** Everything the extension reads from the `him.*` settings, in one place. */
export interface HimSettings {
  configPath: string;
  apiKey: string;
  desktopPath: string;
  autocomplete: boolean;
  openOnStartup: boolean;
  stream: boolean;
  systemPrompt: string;
  standalone: HimStandaloneSettings;
}

export function readSettings(): HimSettings {
  const config = vscode.workspace.getConfiguration('him');
  return {
    configPath: config.get<string>('configPath', ''),
    apiKey: config.get<string>('apiKey', ''),
    desktopPath: config.get<string>('desktopPath', ''),
    autocomplete: config.get<boolean>('autocomplete.enabled', true),
    openOnStartup: config.get<boolean>('chat.openOnStartup', true),
    stream: config.get<boolean>('chat.stream', true),
    systemPrompt: config.get<string>('chat.systemPrompt', ''),
    standalone: {
      baseUrl: config.get<string>('provider.baseUrl', ''),
      apiKey: config.get<string>('provider.apiKey', ''),
      model: config.get<string>('provider.model', ''),
      name: config.get<string>('provider.name', ''),
    },
  };
}

/** Writes the standalone provider from the panel's setup form. */
export async function saveStandaloneProvider(values: {
  baseUrl: string;
  apiKey: string;
  model: string;
  name: string;
}): Promise<void> {
  const config = vscode.workspace.getConfiguration('him');
  const target = vscode.ConfigurationTarget.Global;
  await config.update('provider.baseUrl', values.baseUrl.trim(), target);
  await config.update('provider.apiKey', values.apiKey.trim(), target);
  await config.update('provider.model', values.model.trim(), target);
  await config.update('provider.name', values.name.trim(), target);
}
