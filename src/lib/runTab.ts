import { him } from './bridge';
import { runCommandForTab, type RunnableTab } from './runCommand';
import { toast } from '../store/toast';

export async function resolveTabRunCommand(tab: RunnableTab): Promise<string | null> {
  const direct = runCommandForTab(tab);
  if (direct) return direct;
  if (tab.language !== 'c' && tab.language !== 'cpp') return null;
  const result = await him.cpp.prepareRun(tab.path);
  if (!result.ok) {
    toast('error', result.error, 'Could not run file');
    return null;
  }
  return result.command;
}
